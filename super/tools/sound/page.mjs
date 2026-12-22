import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.wasm': 'application/wasm', '.json': 'application/json', '.mp3': 'audio/mpeg' };

/** Serves a folder, or a map of path to body, to one headless tab. */
export async function open(root, path = '/', extra = {}) {
  const server = createServer(async (q, r) => {
    const p = new URL(q.url, 'http://x').pathname, name = p === '/' ? '/index.html' : p;
    try { const body = extra[name] ?? (await readFile(join(root, name))); r.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream').end(body); } catch { r.writeHead(404).end(); }
  }).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const tab = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  tab.on('pageerror', (e) => console.log(e.stack));
  tab.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 800)); });
  await tab.goto(`http://127.0.0.1:${server.address().port}${path}`);
  return { tab, close: async () => { await browser.close(); server.close(); } };
}
