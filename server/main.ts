import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Api, openStore } from './api';
import { loadKeys } from './keys';

/** The whole game on one small server: the built page and the leaderboard. */
loadKeys();
const root = resolve(process.env.BIKLE_DIST ?? 'dist');
const port = Number(process.env.PORT ?? 8080);
const api = new Api(openStore(process.env.BIKLE_DB ?? 'data/bikle.db'));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

createServer((req, res) => {
  if (req.url?.startsWith('/api/')) return void api.handle(req, res);
  let path = '/';
  try {
    path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
  } catch {
    // Badly encoded address: show the front page
  }
  let file = join(root, path);
  if (!(file + sep).startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' });
  createReadStream(file).pipe(res);
}).listen(port, () => console.log(`Bikle is on http://localhost:${port}`));
