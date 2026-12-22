// node super/tools/film.mjs <out> [--shape phone|upright|desktop] [--seed n] [--quality q] [--scale 1] [--auto] [--lesson | --match | --drill] [--page] [--dist dir] [--script file.js] [--ground mud|hall|arena] from-to/step ...
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: o, positionals: [out = 'film', ...spans] } = parseArgs({
  allowPositionals: true,
  options: {
    shape: { type: 'string', default: 'phone' }, seed: { type: 'string', default: '5' }, quality: { type: 'string', default: 'medium' }, scale: { type: 'string', default: '1' },
    auto: { type: 'boolean', default: false }, lesson: { type: 'boolean', default: false }, match: { type: 'boolean', default: false }, drill: { type: 'boolean', default: false }, script: { type: 'string' }, page: { type: 'boolean', default: false }, dist: { type: 'string' }, ground: { type: 'string' },
  },
});
const SHAPES = { phone: [844, 390], upright: [390, 844], desktop: [1440, 900] };
const root = o.dist ? resolve(o.dist) : resolve(import.meta.dirname, '../dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg' };
const server = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname;
  try { const body = await readFile(join(root, path === '/' ? 'index.html' : path)); r.setHeader('content-type', TYPES[extname(path === '/' ? 'x.html' : path)] ?? 'application/octet-stream').end(body); } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const [width, height] = SHAPES[o.shape];
/** (view, tick, state) => { right, up, touch, dodge, swap } with the stick read against the camera. */
const pilot = o.script ? (await readFile(resolve(o.script), 'utf8')) : null;
try {
  const touch = o.shape !== 'desktop';
  const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(o.scale), hasTouch: touch, isMobile: touch });
  tab.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 1500)); });
  tab.on('pageerror', (e) => console.log(e.stack));
  await tab.goto(`http://127.0.0.1:${server.address().port}/?step&seed=${o.seed}&quality=${o.quality}${o.auto ? '&auto' : ''}`);
  await tab.waitForFunction(() => 'ready' in document.body.dataset, null, { timeout: 120_000 });
  await tab.evaluate(async ([code, start, ground]) => {
    const g = window.game;
    if (ground) await g.stage.ground(ground);
    g.stage.adaptive = false;
    window.log = [];
    window.now = 0;
    const steer = code ? (0, eval)(code) : null, state = {};
    if (steer) g.controls.read = (yaw) => {
      const c = steer(g.raid.view, window.now, state), i = g.controls.input, up = c.up ?? 0, right = c.right ?? 0;
      i.moveX = Math.cos(yaw) * up - Math.sin(yaw) * right;
      i.moveZ = Math.sin(yaw) * up + Math.cos(yaw) * right;
      i.touch = !!c.touch; i.dodge = !!c.dodge; i.swap = !!c.swap;
      return i;
    };
    let card = 0;
    window.run = (to) => { while (window.now < to) { window.now++; g.advance(1, false); if (g.screen === 'after' && ++card > 90) { card = 0; document.getElementById('next').click(); } for (const e of g.raid.events) window.log.push(`${window.now} ${e.kind}${e.target >= 0 ? ` ${e.actor}>${e.target}` : ''}${e.result ? ` ${e.result} ${e.points}` : ''}`); } };
    g[start]();
  }, [pilot, o.lesson ? 'teach' : o.match ? 'play' : o.drill ? 'practise' : 'five', o.ground ?? null]);
  await mkdir(out, { recursive: true });
  for (const span of spans) {
    const [, from, to = from, step = 1] = span.match(/^(\d+)(?:-(\d+))?(?:\/(\d+))?$/).map((v) => (v === undefined ? v : Number(v) || v));
    for (let t = from; t <= to; t += step) {
      await tab.evaluate((n) => { window.run(n); window.game.stage.render(); }, t);
      const file = join(out, `${String(t).padStart(5, '0')}.jpg`);
      if (o.page) await tab.screenshot({ path: file, type: 'jpeg', quality: 90 });
      else await writeFile(file, Buffer.from((await tab.evaluate(() => { window.game.stage.render(); return document.getElementById('view').toDataURL('image/jpeg', 0.9); })).split(',')[1], 'base64'));
    }
  }
  console.log((await tab.evaluate(() => window.log)).join('\n'));
  console.log(JSON.stringify(await tab.evaluate(() => window.game.stage.stats)));
} finally {
  await browser.close();
  server.close();
}
