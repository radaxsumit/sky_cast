import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

const opened = vi.hoisted(() => []);
vi.mock('node:fs', async (importActual) => {
  const fs = await importActual();
  return {
    ...fs,
    createReadStream: (...args) => {
      const stream = fs.createReadStream(...args);
      opened.push(stream);
      return stream;
    },
  };
});

const { createApp } = await import('../../server/app.js');
let dist;
let server;

beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'skycast-abort-'));
  writeFileSync(join(dist, 'big.webp'), Buffer.alloc(20_000_000));
  writeFileSync(join(dist, 'big.js'), Array.from({ length: 600_000 }, () => Math.random()).join('\n'));
  server = createServer(createApp({ root: dist }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  for (const s of opened) s.destroy();
  rmSync(dist, { recursive: true, force: true, maxRetries: 5 });
});

test.each(['/big.webp', '/big.js'])('%s is closed when the visitor leaves mid-download', async (path) => {
  opened.length = 0;
  await new Promise((resolve) => {
    const req = get({ port: server.address().port, host: '127.0.0.1', path, headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
      res.once('data', () => {
        req.destroy();
        resolve();
      });
    });
    req.on('error', () => {});
  });
  expect(opened).toHaveLength(1);
  await vi.waitFor(() => expect(opened[0].destroyed).toBe(true), { timeout: 1500 });
});
