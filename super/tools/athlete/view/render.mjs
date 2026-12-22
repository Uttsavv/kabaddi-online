import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '../../..');
const out = resolve(process.argv[2] ?? 'renders');
const want = process.argv.slice(3);
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return createRequire(join(process.env.NODE_PATH ?? '/usr/lib/node_modules', 'x.js'))('playwright'); } })();

const face = (b, over = {}) => ({ figures: [{ build: b, team: b % 2, stance: 'stand', act: 'move', yaw: 0.32, ...over }], eye: [0, 1.66, 1.35], at: [0, 1.6, 0], fov: 17, width: 620, height: 760, head: true });
const HEIGHT = [1.79, 1.79, 1.92, 1.72, 1.94];
const five = (stance, yaw) => [0, 1, 2, 3, 4].map((b) => ({ build: b, team: b % 2, stance, x: (b - 2) * 0.98, yaw, act: 'ready' }));
const one = (b, team, stance, act, over = {}, cam = {}) => ({ figures: [{ build: b, team, stance, act, yaw: 0.5, ...over }], eye: [0, 1.15, 4.6], at: [0, 0.85, 0], fov: 27, width: 640, height: 700, ...cam });
const SHOTS = {
  ...Object.fromEntries([0, 1, 2, 3, 4].map((b) => {
    const s = face(b), y = HEIGHT[b] - 0.12;
    return [`face${b}`, { ...s, eye: [0, y + 0.02, 1.35], at: [0, y - 0.03, 0] }];
  })),
  lineup: { figures: five('hero', 0.15), eye: [0, 1.35, 7.2], at: [0, 0.95, 0], fov: 21, width: 1600, height: 760 },
  backs: { figures: five('back', Math.PI - 0.2), eye: [0, 1.35, 7.2], at: [0, 0.95, 0], fov: 21, width: 1600, height: 760 },
  ...Object.fromEntries(['hero', 'back'].map((k) => [`far-${k}`, { figures: five(k, k === 'back' ? Math.PI - 0.2 : 0.15), eye: [0, 1.35, 7.2], at: [0, 0.95, 0], fov: 22.5, width: 1600, height: 760, quality: 'low' }])),
  guard: one(2, 1, 'guard', 'windup', { view: { intent: 0.8 } }),
  lunge: one(0, 0, 'lunge', 'strike', { yaw: 1.0, view: { raider: true } }),
  dive: one(3, 1, 'dive', 'tackle', { yaw: 1.2, lift: 0.35 }),
  overhead: one(4, 0, 'overhead', 'celebrate'),
  run: one(1, 0, 'run', 'move', { yaw: 0.9, view: { raider: true } }),
  charge: one(0, 0, 'guard', 'charge', { view: { raider: true, charge: 1, aura: 0.7 } }),
  awake: one(0, 0, 'hero', 'awaken', { view: { raider: true, awake: true, aura: 1 } }),
  turn0: one(0, 0, 'hero', 'ready', { yaw: 0 }, { at: [0, 0.92, 0] }),
  turn1: one(0, 0, 'hero', 'ready', { yaw: 1.57 }, { at: [0, 0.92, 0] }),
  turn2: one(0, 0, 'hero', 'ready', { yaw: 3.14 }, { at: [0, 0.92, 0] }),
  turn3: one(0, 0, 'hero', 'ready', { yaw: -1.2 }, { at: [0, 0.92, 0] }),
  roar: { ...face(0, { act: 'awaken', yaw: 0.45 }), eye: [0, 1.69, 1.35], at: [0, 1.64, 0] },
  shock: { ...face(4, { act: 'blown', yaw: -0.4 }), eye: [0, 1.84, 1.35], at: [0, 1.79, 0] },
  strain: { ...face(2, { act: 'hold', yaw: -0.4 }), eye: [0, 1.82, 1.35], at: [0, 1.77, 0] },
  pit: one(4, 0, 'overhead', 'celebrate', {}, { eye: [0, 1.4, 2.2], at: [0, 1.5, 0], fov: 24 }),
  chase: one(0, 0, 'guard', 'ready', { yaw: 3.0 }, { eye: [0.3, 1.9, 2.4], at: [0, 1.35, 0], fov: 32 }),
  rear: one(0, 0, 'hero', 'ready', { yaw: 3.0 }, { eye: [0.3, 1.7, 2.4], at: [0, 1.4, 0], fov: 22 }),
  pits: one(4, 0, 'overhead', 'celebrate', {}, { eye: [-1.6, 1.45, 0.5], at: [-0.1, 1.55, 0], fov: 24 }),
  pitb: one(4, 0, 'overhead', 'celebrate', {}, { eye: [-1.2, 1.5, -1.4], at: [-0.1, 1.5, 0], fov: 24 }),
  crotch: one(0, 0, 'hero', 'ready', { yaw: 0 }, { eye: [0, 0.9, 1.6], at: [0, 0.88, 0], fov: 20 }),
  ink: { ...one(0, 0, 'lunge', 'strike', { yaw: 1.0, view: { raider: true } }), ink: 1 },
  game: {
    figures: [
      { build: 0, team: 0, stance: 'guard', x: -0.4, z: 1.6, yaw: Math.PI, act: 'move', view: { raider: true, aura: 0.4 } },
      { build: 2, team: 1, stance: 'guard', x: -3.2, z: -2.2, yaw: 0.6, act: 'move' }, { build: 1, team: 1, stance: 'guard', x: -1.7, z: -3.0, yaw: 0.3, act: 'windup' },
      { build: 4, team: 1, stance: 'hero', x: -0.4, z: -3.5, yaw: 0, act: 'move' }, { build: 3, team: 1, stance: 'guard', x: 0.9, z: -3.3, yaw: -0.1, act: 'move' },
      { build: 2, team: 1, stance: 'lunge', x: 2.2, z: -2.6, yaw: -0.6, act: 'move' }, { build: 1, team: 1, stance: 'guard', x: 3.3, z: -1.7, yaw: -0.8, act: 'move' }, { build: 3, team: 1, stance: 'hero', x: 4.0, z: -0.4, yaw: -1.2, act: 'move' },
    ],
    eye: [0.5, 2.2, 5.3], at: [0, 0.75, -1.5], fov: 48, width: 844, height: 390,
  },
};

const page = '<!doctype html><title>athletes</title><body><script type="module" src="/main.js"></script>';
const bundle = await build({ entryPoints: [join(import.meta.dirname, 'main.ts')], bundle: true, write: false, format: 'esm', target: 'es2022' });
const TYPES = { '.webp': 'image/webp', '.json': 'application/json', '.bin': 'application/octet-stream' };
const server = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname;
  try {
    if (path === '/') r.setHeader('content-type', 'text/html').end(page);
    else if (path === '/main.js') r.setHeader('content-type', 'text/javascript').end(bundle.outputFiles[0].contents);
    else if (/^\/assets\/[\w./]+$/.test(path)) r.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream').end(await readFile(join(root, path)));
    else r.writeHead(404).end();
  } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const tab = await browser.newPage();
  tab.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) console.log(m.text().slice(0, 3000)); });
  tab.on('pageerror', (e) => console.log(e.message));
  await tab.goto(`http://127.0.0.1:${server.address().port}/`);
  await tab.waitForFunction(() => document.title === 'ready');
  await mkdir(out, { recursive: true });
  for (const name of want.length ? want : Object.keys(SHOTS)) {
    if (name.startsWith('match')) {
      const [, quality = 'high', seed = '5', ...marks] = name.split(':');
      await tab.evaluate(async ([q, s]) => { window.live = await window.startMatch(q, s, 844, 390, 1.5); }, [quality, Number(seed)]);
      let at = 0;
      for (const mark of marks.map(Number)) {
        const r = await tab.evaluate((n) => { const state = window.live.step(n), stats = window.live.draw(); return { state, stats, url: document.querySelector('canvas').toDataURL('image/png') }; }, mark - at);
        at = mark;
        await writeFile(join(out, `match-${seed}-${mark}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
        console.log(mark, JSON.stringify(r.state), JSON.stringify(r.stats));
      }
      continue;
    }
    const [id, quality] = name.split('@');
    const { info, url } = await tab.evaluate(async (s) => {
      const info = await window.shoot(s);
      return { info, url: document.querySelector('canvas').toDataURL('image/png') };
    }, quality ? { ...SHOTS[id], quality } : SHOTS[id]);
    await writeFile(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    console.log(name, JSON.stringify(info));
  }
} finally {
  await browser.close();
  server.close();
}
