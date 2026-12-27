// Production server for Docker (Dokploy, any container host): serves the built app from dist/ and the same
// /api routes the Vercel functions provide, so the WeatherAPI key stays on the server here too.
// No dependencies: Node's built-ins only.
import { createReadStream, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { createGzip } from 'node:zlib';
import { clientIp, createRateLimiter, handleProxy } from '../api/_lib/weatherapi.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg']);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

const sendJson = (res, status, body, headers = {}) =>
  send(res, status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8', ...headers });

function cacheControl(pathname) {
  if (pathname.startsWith('/assets/')) return 'public, max-age=31536000, immutable'; // filenames contain a content hash
  if (pathname === '/' || pathname.endsWith('.html')) return 'no-cache'; // always pick up a new deployment
  return 'public, max-age=3600';
}

// pipeline (unlike pipe) closes the file when the visitor disconnects mid-download.
const stream = (...parts) =>
  pipeline(...parts, (error) => {
    if (error && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[skycast] file stream failed:', error);
  });

function serveFile(req, res, file, pathname) {
  const ext = extname(file);
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': cacheControl(pathname),
  };
  const gzip = COMPRESSIBLE.has(ext);
  if (gzip) headers.Vary = 'Accept-Encoding';

  if (gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    stream(createReadStream(file), createGzip(), res);
    return undefined;
  }
  headers['Content-Length'] = statSync(file).size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  stream(createReadStream(file), res);
  return undefined;
}

/**
 * @param {{ root: string, key?: string, fetchImpl?: typeof fetch, limiter?: ReturnType<typeof createRateLimiter> }} options
 *   root: the built app (dist). key: WEATHER_API_KEY. fetchImpl and limiter exist so tests can replace them.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createApp({ root, key, fetchImpl = fetch, limiter = createRateLimiter({ limit: 60, windowMs: 60_000 }) }) {
  const dist = resolve(root);

  return async function app(req, res) {
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');

      if (pathname === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain; charset=utf-8' });

      if (pathname.startsWith('/api/')) {
        const kind = pathname === '/api/weather' ? 'weather' : pathname === '/api/search' ? 'search' : null;
        if (!kind) return sendJson(res, 404, { error: 'Not found' });
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET' });
        const result = await handleProxy(kind, Object.fromEntries(searchParams), key, {
          fetchImpl,
          headers: req.headers,
          ip: clientIp(req.headers, req.socket.remoteAddress),
          limiter,
        });
        return sendJson(res, result.status, result.body, result.headers);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
      }

      let decoded;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        return send(res, 400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (decoded.includes('\0')) return send(res, 400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' });

      // Resolve inside dist only: anything that climbs out of it is treated as missing.
      const file = decoded === '/' ? join(dist, 'index.html') : resolve(dist, `.${decoded}`);
      let isFile = false;
      if (file.startsWith(dist + sep)) {
        try {
          isFile = statSync(file).isFile();
        } catch {
          isFile = false;
        }
      }
      if (!isFile) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });

      return serveFile(req, res, file, decoded);
    } catch (error) {
      console.error('[skycast] unexpected error:', error);
      if (!res.headersSent) return sendJson(res, 500, { error: 'Internal server error' });
      res.destroy();
      return undefined;
    }
  };
}
