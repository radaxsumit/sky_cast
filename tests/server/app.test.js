import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, test } from 'vitest';
import fixture from '../fixtures/forecast.json';
import { createRateLimiter } from '../../api/_lib/weatherapi.js';
import { createApp } from '../../server/app.js';

const KEY = 'TEST-KEY-123';
const JS = 'console.log("skycast");\n'.repeat(200);

let base;
let server;
let url;
let upstreamCalls;

const fakeWeatherApi = async (target) => {
  upstreamCalls.push(String(target));
  const body = String(target).includes('search.json')
    ? [{ id: 7, name: 'Pune', region: 'MH', country: 'India', lat: 18.5, lon: 73.9, url: 'pune' }]
    : fixture;
  return { ok: true, status: 200, json: async () => body };
};

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'skycast-server-'));
  const dist = join(base, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(join(base, 'dist-evil'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dist, 'assets', 'app-abc123.js'), JS);
  writeFileSync(join(dist, 'icon-192.png'), 'png');
  writeFileSync(join(base, 'secret.txt'), 'TOP SECRET');
  writeFileSync(join(base, 'dist-evil', 'x.txt'), 'EVIL');

  upstreamCalls = [];
  server = createServer(
    createApp({ root: dist, key: KEY, fetchImpl: fakeWeatherApi, limiter: createRateLimiter({ limit: 1000 }) }),
  );
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  rmSync(base, { recursive: true, force: true });
});

// Sends the path exactly as written (fetch would tidy up "/../").
const raw = (path) =>
  new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port: server.address().port, path }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });

test('health check for Docker/Dokploy', async () => {
  const res = await fetch(`${url}/healthz`);
  expect(res.status).toBe(200);
  expect(await res.text()).toBe('ok');
});

test('home page is served and never cached', async () => {
  const res = await fetch(`${url}/`);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(await res.text()).toContain('<div id="root">');
});

test('hashed assets are cached for a year with the right type', async () => {
  const res = await fetch(`${url}/assets/app-abc123.js`, { headers: { 'Accept-Encoding': 'identity' } });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/javascript');
  expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(await res.text()).toBe(JS);
});

test('text files are gzipped when the browser accepts it', async () => {
  const res = await new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port: server.address().port, path: '/assets/app-abc123.js', headers: { 'Accept-Encoding': 'gzip' } }, (r) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => resolve({ headers: r.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  expect(res.headers['content-encoding']).toBe('gzip');
  expect(res.headers.vary).toContain('Accept-Encoding');
  expect(gunzipSync(res.body).toString()).toBe(JS);
  expect(res.body.length).toBeLessThan(JS.length / 5);
});

test('a missing file is a 404, never the home page in disguise', async () => {
  for (const path of ['/assets/missing.js', '/nope', '/api/other']) {
    const res = await fetch(`${url}${path}`);
    expect(res.status, path).toBe(404);
    expect(await res.text()).not.toContain('<div id="root">');
  }
});

test('files outside the app folder can never be read', async () => {
  for (const path of ['/..%2fsecret.txt', '/..%2f..%2fsecret.txt', '/..%2fdist-evil%2fx.txt', '/%2e%2e/secret.txt']) {
    const res = await fetch(`${url}${path}`);
    expect(res.status, path).toBe(404);
    expect(await res.text(), path).not.toMatch(/SECRET|EVIL/);
  }
  for (const path of ['/../secret.txt', '/../../secret.txt', '/assets/../../secret.txt']) {
    const res = await raw(path);
    expect(res.body, path).not.toMatch(/SECRET/);
  }
  expect((await fetch(`${url}/%00`)).status).toBe(400);
  expect((await fetch(`${url}/%E0%A4%A`)).status).toBe(400);
});

test('only GET and HEAD are accepted for pages', async () => {
  const res = await fetch(`${url}/`, { method: 'POST' });
  expect(res.status).toBe(405);
  expect(res.headers.get('allow')).toBe('GET, HEAD');
});

test('security headers are set', async () => {
  const res = await fetch(`${url}/`);
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-frame-options')).toBe('DENY');
  expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
});

test('/api/weather returns the trimmed model and never the key', async () => {
  upstreamCalls.length = 0;
  const res = await fetch(`${url}/api/weather?q=Mumbai`, { headers: { Accept: 'application/json' } });
  const text = await res.text();
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/json');
  const model = JSON.parse(text);
  expect(model.location.tzId).toBe(fixture.location.tz_id);
  expect(model.days).toHaveLength(3);
  expect(text).not.toContain(KEY);
  expect(upstreamCalls[0]).toContain(`key=${KEY}`); // the key is used on the server only
});

test('/api/search returns places', async () => {
  const res = await fetch(`${url}/api/search?q=pune`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual([{ id: 7, name: 'Pune', region: 'MH', country: 'India', lat: 18.5, lon: 73.9 }]);
});

test('/api rejects other methods and unsafe input', async () => {
  expect((await fetch(`${url}/api/weather?q=Mumbai`, { method: 'POST' })).status).toBe(405);
  expect((await fetch(`${url}/api/weather?q=%3Cscript%3E`)).status).toBe(400);
  expect((await fetch(`${url}/api/weather`)).status).toBe(400);
});

test('cross-site requests to /api are refused', async () => {
  const res = await new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port: server.address().port, path: '/api/weather?q=Mumbai', headers: { 'Sec-Fetch-Site': 'cross-site' } }, (r) => {
      resolve(r.statusCode);
      r.resume();
    }).on('error', reject);
  });
  expect(res).toBe(403);
});

test('without a key the API says so plainly while pages still load', async () => {
  const bare = createServer(createApp({ root: join(base, 'dist'), key: undefined, fetchImpl: fakeWeatherApi }));
  await new Promise((r) => bare.listen(0, '127.0.0.1', r));
  const u = `http://127.0.0.1:${bare.address().port}`;
  const api = await fetch(`${u}/api/weather?q=Mumbai`);
  expect(api.status).toBe(500);
  expect(await api.json()).toEqual({ error: 'Weather service not configured' });
  expect((await fetch(`${u}/`)).status).toBe(200);
  await new Promise((r) => bare.close(r));
});

test('each visitor is rate limited on /api', async () => {
  const limited = createServer(
    createApp({ root: join(base, 'dist'), key: KEY, fetchImpl: fakeWeatherApi, limiter: createRateLimiter({ limit: 2 }) }),
  );
  await new Promise((r) => limited.listen(0, '127.0.0.1', r));
  const u = `http://127.0.0.1:${limited.address().port}`;
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await fetch(`${u}/api/search?q=pune`)).status);
  expect(statuses).toEqual([200, 200, 429]);
  await new Promise((r) => limited.close(r));
});
