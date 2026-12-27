import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

// Local convenience: read WEATHER_API_KEY from .env. Real environment variables (Docker/Dokploy) always win,
// and a missing file is fine.
try {
  process.loadEnvFile();
} catch {
  /* no .env file */
}

const root = fileURLToPath(new URL('../dist', import.meta.url));
const port = Number(process.env.PORT) || 3000;
const key = process.env.WEATHER_API_KEY?.trim();

if (!key) {
  console.warn('[skycast] WEATHER_API_KEY is not set: pages will load but /api will answer 500 until it is.');
}

const server = createServer(createApp({ root, key }));
server.listen(port, '0.0.0.0', () => console.log(`[skycast] listening on port ${port}`));

// Docker sends SIGTERM when stopping or redeploying: finish open requests, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
