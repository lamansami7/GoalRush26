import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { accountMiddleware } from './accounts.mjs';

const contentTypes = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
export function createGameServer(backend, options) {
  const api = accountMiddleware(backend, options);
  const server = createServer((req, res) => {
  void api(req, res, async () => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
        const path = new URL(req.url, 'http://localhost').pathname;
        const extension = /^\/assets\/[\w-]+(\.[a-z0-9]+)$/.exec(path)?.[1];
        if (path !== '/' && path !== '/index.html' && (!extension || !contentTypes[extension])) { res.writeHead(404).end(); return; }
        const page = path === '/' || path === '/index.html';
        const file = new URL(`../dist/${page ? 'index.html' : path.slice(1)}`, import.meta.url);
        const info = await stat(file);
        res.writeHead(200, {
          'Content-Type': page ? 'text/html; charset=utf-8' : contentTypes[extension],
          'Content-Length': info.size,
          'Cache-Control': page ? 'no-cache' : 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        });
        if (req.method === 'HEAD') res.end();
        else createReadStream(file).on('error', () => res.destroy()).pipe(res);
      } catch {
        if (!res.headersSent) res.writeHead(404).end();
        else res.destroy();
      }
    });
  });
  server.requestTimeout = 15000;
  return server;
}
