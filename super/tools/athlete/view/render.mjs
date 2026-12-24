import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { ROSTER } from '../../../src/athlete/roster.ts';

const root = resolve(import.meta.dirname, '../../..');
const out = resolve(process.argv[2] ?? 'renders');
const want = process.argv.slice(3);
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return createRequire(join(process.env.NODE_PATH ?? '/usr/lib/node_modules', 'x.js'))('playwright'); } })();

const HEIGHT = ROSTER.map((p) => p.height), ALL = ROSTER.map((_, i) => i);
const face = (b, over = {}) => ({ figures: [{ man: b, stance: 'stand', act: 'move', yaw: 0.32, ...over }], eye: [0, HEIGHT[b] - 0.1, 1.35], at: [0, HEIGHT[b] - 0.13, 0], fov: 17, width: 620, height: 760, head: true });
const seven = (stance, yaw, side = 0) => ALL.slice(side * 7, side * 7 + 7).map((b, i) => ({ man: b, stance, x: (i - 3) * 0.98, yaw, act: 'ready' }));
const one = (b, team, stance, act, over = {}, cam = {}) => ({ figures: [{ man: b, team, stance, act, yaw: 0.5, ...over }], eye: [0, 1.15, 4.6], at: [0, 0.85, 0], fov: 27, width: 640, height: 700, ...cam });
const SHOTS = {
  ...Object.fromEntries(ALL.flatMap((b) => [[`face${b}`, face(b)], [`front${b}`, face(b, { yaw: 0 })], [`side${b}`, face(b, { yaw: 1.4 })]])),
  ...Object.fromEntries([0, 1].flatMap((side) => [['lineup', 'hero', 0.15, 'high'], ['backs', 'back', Math.PI - 0.2, 'high'], ['far-lineup', 'hero', 0.15, 'low'], ['far-backs', 'back', Math.PI - 0.2, 'low']]
    .map(([name, stance, yaw, quality]) => [`${name}${side}`, { figures: seven(stance, yaw, side), eye: [0, 1.35, 9], at: [0, 0.95, 0], fov: 14, width: 2000, height: 700, quality }]))),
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
  roar: face(0, { act: 'awaken', yaw: 0.45 }),
  shock: face(4, { act: 'blown', yaw: -0.4 }),
  strain: face(2, { act: 'hold', yaw: -0.4 }),
  pit: one(4, 0, 'overhead', 'celebrate', {}, { eye: [0, 1.4, 2.2], at: [0, 1.5, 0], fov: 24 }),
  chase: one(0, 0, 'guard', 'ready', { yaw: 3.0 }, { eye: [0.3, 1.9, 2.4], at: [0, 1.35, 0], fov: 32 }),
  rear: one(0, 0, 'hero', 'ready', { yaw: 3.0 }, { eye: [0.3, 1.7, 2.4], at: [0, 1.4, 0], fov: 22 }),
  pits: one(4, 0, 'overhead', 'celebrate', {}, { eye: [-1.6, 1.45, 0.5], at: [-0.1, 1.55, 0], fov: 24 }),
  pitb: one(4, 0, 'overhead', 'celebrate', {}, { eye: [-1.2, 1.5, -1.4], at: [-0.1, 1.5, 0], fov: 24 }),
  crotch: one(0, 0, 'hero', 'ready', { yaw: 0 }, { eye: [0, 0.9, 1.6], at: [0, 0.88, 0], fov: 20 }),
  ink: { ...one(0, 0, 'lunge', 'strike', { yaw: 1.0, view: { raider: true } }), ink: 1 },
  game: {
    figures: [
      { man: 0, stance: 'guard', x: -0.4, z: 1.6, yaw: Math.PI, act: 'move', view: { raider: true, aura: 0.4 } },
      { man: 7, stance: 'guard', x: -3.2, z: -2.2, yaw: 0.6, act: 'move' }, { man: 8, stance: 'guard', x: -1.7, z: -3.0, yaw: 0.3, act: 'windup' },
      { man: 10, stance: 'hero', x: -0.4, z: -3.5, yaw: 0, act: 'move' }, { man: 9, stance: 'guard', x: 0.9, z: -3.3, yaw: -0.1, act: 'move' },
      { man: 13, stance: 'lunge', x: 2.2, z: -2.6, yaw: -0.6, act: 'move' }, { man: 12, stance: 'guard', x: 3.3, z: -1.7, yaw: -0.8, act: 'move' }, { man: 11, stance: 'hero', x: 4.0, z: -0.4, yaw: -1.2, act: 'move' },
    ],
    eye: [0.5, 2.2, 5.3], at: [0, 0.75, -1.5], fov: 48, width: 844, height: 390,
  },
};

for (const f of want.filter((n) => n.endsWith('.json'))) Object.assign(SHOTS, JSON.parse(await readFile(f, 'utf8')));
const names = want.length ? want.flatMap((n) => (n.endsWith('.json') ? Object.keys(SHOTS).filter((k) => k.startsWith('raid-')) : n)) : Object.keys(SHOTS);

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
  for (const name of names) {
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
