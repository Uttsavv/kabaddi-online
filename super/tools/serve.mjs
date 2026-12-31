import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg' };

/** Serves the folder `root` to this machine only. */
export async function serve(root) {
  const server = createServer(async (q, r) => {
    const { pathname } = new URL(q.url, 'http://x'), path = pathname === '/' ? 'index.html' : pathname;
    try { const body = await readFile(join(root, path)); r.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream').end(body); } catch { r.writeHead(404).end(); }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
