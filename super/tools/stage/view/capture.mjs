// NODE_PATH=$(npm root -g) node capture.mjs <out> [--size 844x390] [--dpr 1] [--quality medium] [--end super|home|caught|superTackle] seconds ...: films the acted raid with the real athletes, without the simulation.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

const { values: o, positionals: [out, ...times] } = parseArgs({ allowPositionals: true, options: { size: { type: 'string', default: '844x390' }, dpr: { type: 'string', default: '1' }, quality: { type: 'string', default: 'medium' }, end: { type: 'string', default: 'super' } } });
const here = import.meta.dirname, assets = join(here, '../../../assets'), [width, height] = o.size.split('x').map(Number);
const { outputFiles: [bundle] } = await build({ entryPoints: [join(here, 'main.ts')], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp' };
const server = createServer(async (q, s) => {
  const path = new URL(q.url, 'http://x').pathname;
  try {
    const body = path === '/' ? await readFile(join(here, 'index.html')) : path === '/main.js' ? bundle.contents : await readFile(join(assets, path.replace('/assets/', '')));
    s.setHeader('content-type', types[extname(path === '/' ? 'x.html' : path)] ?? 'application/octet-stream').end(body);
  } catch { s.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const browser = await createRequire(import.meta.url)('playwright').chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log(e.stack));
  await page.goto(`http://127.0.0.1:${server.address().port}/?dpr=${o.dpr}&q=${o.quality}&end=${o.end}`);
  await page.waitForFunction(() => globalThis.viewer, null, { timeout: 120_000 });
  await mkdir(out, { recursive: true });
  let at = 0;
  for (const t of times.map(Number).sort((a, b) => a - b)) {
    const to = Math.round(t * 60), url = await page.evaluate((n) => { globalThis.viewer.step(n); return globalThis.viewer.draw(); }, to - at);
    at = to;
    await writeFile(join(out, `${String(to).padStart(5, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    console.log(t, JSON.stringify(await page.evaluate(() => ({ shot: globalThis.viewer.stage.director.staged, ...globalThis.viewer.stage.stats }))));
  }
} finally {
  await browser.close();
  server.close();
}
