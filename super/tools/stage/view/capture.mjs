// node capture.mjs <out dir> [dpr=1] [quality=high] name=time[+frames[x stride]] ...
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const here = dirname(fileURLToPath(import.meta.url)), WORK = process.env.STAGE_WORK ?? '/home/user/lab/stage';
const [out, dpr = '1', quality = 'high', ...shots] = process.argv.slice(2);
const site = join(WORK, 'site'); mkdirSync(site, { recursive: true }); mkdirSync(out, { recursive: true });
await build({ entryPoints: [join(here, 'main.ts')], bundle: true, format: 'esm', target: 'es2022', outfile: join(site, 'main.js'), logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' } });
cpSync(join(here, 'index.html'), join(site, 'index.html')); cpSync(join(WORK, 'mannequin.json'), join(site, 'mannequin.json')); cpSync(join(here, '../../../assets/stage'), join(site, 'assets'), { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp' };
const server = createServer((q, s) => { try { const p = join(site, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html')); s.setHeader('content-type', types[extname(p)] ?? 'application/octet-stream'); s.end(readFileSync(p)); } catch { s.statusCode = 404; s.end(); } });
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: Number(dpr) });
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404') || /shader|THREE/i.test(m.text())) console.log(m.text().slice(0, 1500)); });
page.on('pageerror', (e) => console.log('PAGE', e.message));
await page.goto(`http://localhost:${server.address().port}/?manual&w=844&h=390&dpr=${dpr}&q=${quality}`);
await page.waitForFunction(() => globalThis.viewer?.ready, null, { timeout: 40000 });
const list = shots.map((s) => { const m = /^(\w+)=([\d.]+)(?:\+(\d+)(?:x(\d+))?)?$/.exec(s); return { name: m[1], t: Number(m[2]), n: Number(m[3] ?? 1), k: Number(m[4] ?? 1) }; }).sort((a, b) => a.t - b.t);
let frame = 0;
for (const s of list) {
  const files = [];
  for (let i = 0; i < s.n; i++) {
    const want = Math.round(s.t * 60) + i * s.k;
    const r = await page.evaluate((n) => { if (n > 0) globalThis.viewer.step(n); const info = globalThis.viewer.draw(); return { info, url: document.querySelector('canvas').toDataURL('image/png') }; }, want - frame);
    frame = Math.max(frame, want);
    const f = join(out, s.n > 1 ? `${s.name}_${String(i).padStart(2, '0')}.png` : `${s.name}.png`);
    writeFileSync(f, Buffer.from(r.url.split(',')[1], 'base64')); files.push(f);
    if (i === 0) console.log(s.name, JSON.stringify(r.info));
  }
  if (s.n > 1) { const cols = Math.min(4, s.n); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}]scale=640:-1[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${s.n}:layout=${files.map((_, i) => `${i % cols * 640}_${Math.floor(i / cols) * 296}`).join('|')}:fill=black`, '-frames:v', '1', join(out, `${s.name}.jpg`)]); }
}
await browser.close(); server.close();
