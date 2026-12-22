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

const { ROSTER } = await import('../../../src/athlete/roster.ts');
const ALL = ROSTER.map((_, i) => i);
const face = (b, over = {}) => { const y = ROSTER[b].height - 0.125; return { figures: [{ build: b, stance: 'stand', act: 'move', yaw: 0.32, ...over }], eye: [0, y + 0.02, 1.35], at: [0, y - 0.025, 0], fov: 17, width: 560, height: 640, studio: true }; };
const rows = (stance, yaw) => ALL.map((b) => ({ build: b, stance, x: ((b % 7) - 3) * 1.0, z: b < 7 ? 0 : 0, yaw, act: 'ready' }));
const side = (stance, yaw, t) => ({ figures: rows(stance, yaw).slice(t * 7, t * 7 + 7), eye: [0, 1.25, 9.4], at: [0, 0.93, 0], fov: 13, width: 2000, height: 600, studio: true });
const kit = (i, b, yaw = 0) => ({ figures: [{ build: b, stance: 'lineup', yaw }], eye: [0, ROSTER[b].height * 0.62, 4.2], at: [0, ROSTER[b].height * 0.62, 0], fov: 16.5, width: 700, height: 920, studio: true });
const shoes = (t) => ({ figures: ALL.filter((b) => (b < 7) === (t === 0)).map((b, i) => ({ build: b, stance: 'stand', x: (i - 3) * 0.68, yaw: 1.15 })), eye: [0, 0.35, 9], at: [0, 0.13, 0], fov: 2.6, width: 2100, height: 170 * 1, studio: true });
const one = (b, team, stance, act, over = {}, cam = {}) => ({ figures: [{ build: b, team, stance, act, yaw: 0.5, ...over }], eye: [0, 1.15, 4.6], at: [0, 0.85, 0], fov: 27, width: 640, height: 700, ...cam });
const SHOTS = {
  ...Object.fromEntries(ALL.flatMap((b) => [[`face${b}`, face(b)], [`front${b}`, face(b, { yaw: 0 })], [`side${b}`, face(b, { yaw: 1.4 })]])),
  lineup0: side('lineup', 0, 0), lineup1: side('lineup', 0, 1), backs0: side('lineup', Math.PI, 0), backs1: side('lineup', Math.PI, 1),
  kit0: kit(0, 3), kit1: kit(1, 8, 0.45), kit2: kit(2, 6, Math.PI), shoes0: shoes(0), shoes1: shoes(1), shoe: { ...shoes(0), figures: [{ build: 3, stance: 'stand', yaw: 1.1 }], eye: [0, 0.35, 1.2], at: [0, 0.07, 0], fov: 22, width: 900, height: 600 },
  guard: one(7, 1, 'guard', 'windup', { view: { intent: 0.8 } }),
  lunge: one(3, 0, 'lunge', 'strike', { yaw: 1.0, view: { raider: true } }),
  dive: one(13, 1, 'dive', 'tackle', { yaw: 1.2, lift: 0.35 }),
  overhead: one(2, 0, 'overhead', 'celebrate'),
  run: one(3, 0, 'run', 'move', { yaw: 0.9, view: { raider: true } }),
  half: one(3, 0, 'hero', 'ready', {}, { eye: [0, 1.5, 3], at: [0, 1.3, 0], fov: 20 }),
  aura: one(3, 0, 'hero', 'ready', { view: { raider: true, aura: 1 } }),
  spent: face(3, { view: { stamina: 0 }, act: 'struggle' }),
  turn0: one(3, 0, 'hero', 'ready', { yaw: 0 }, { at: [0, 0.92, 0] }),
  turn1: one(3, 0, 'hero', 'ready', { yaw: 1.57 }, { at: [0, 0.92, 0] }),
  turn2: one(3, 0, 'hero', 'ready', { yaw: 3.14 }, { at: [0, 0.92, 0] }),
  turn3: one(3, 0, 'hero', 'ready', { yaw: -1.2 }, { at: [0, 0.92, 0] }),
  blink0: { ...face(0, { yaw: 0 }), face: [1, 0, 0, 0, 0] }, blink2: { ...face(2, { yaw: 0 }), face: [1, 0, 0, 0, 0] }, blink11: { ...face(11, { yaw: 0 }), face: [1, 0, 0, 0, 0] },
  roar: face(3, { act: 'celebrate', yaw: 0.45 }),
  shock: face(10, { act: 'blown', yaw: -0.4 }),
  strain: face(2, { act: 'hold', yaw: -0.4 }),
  pit: one(2, 0, 'overhead', 'celebrate', {}, { eye: [0, 1.4, 2.2], at: [0, 1.5, 0], fov: 24 }),
  chase: one(3, 0, 'guard', 'ready', { yaw: 3.0 }, { eye: [0.3, 1.9, 2.4], at: [0, 1.35, 0], fov: 32 }),
  rear: one(3, 0, 'hero', 'ready', { yaw: 3.0 }, { eye: [0.3, 1.7, 2.4], at: [0, 1.4, 0], fov: 22 }),
  pits: one(2, 0, 'overhead', 'celebrate', {}, { eye: [-1.6, 1.45, 0.5], at: [-0.1, 1.55, 0], fov: 24 }),
  pitb: one(2, 0, 'overhead', 'celebrate', {}, { eye: [-1.2, 1.5, -1.4], at: [-0.1, 1.5, 0], fov: 24 }),
  squat: one(7, 1, 'guard', 'windup', { yaw: 0 }, { eye: [0.7, 0.8, 1.6], at: [0, 0.65, 0], fov: 30 }),
  thighs: one(7, 1, 'guard', 'windup', { yaw: 0 }, { eye: [0.35, 1.5, 1.6], at: [-0.05, 0.62, 0.2], fov: 24 }),
  squatback: one(7, 1, 'guard', 'windup', { yaw: 0 }, { eye: [0.9, 0.9, -1.5], at: [0, 0.65, 0], fov: 30 }),
  crotch: one(3, 0, 'hero', 'ready', { yaw: 0 }, { eye: [0, 0.9, 1.6], at: [0, 0.88, 0], fov: 20 }),
  game: {
    figures: [
      { build: 3, stance: 'guard', x: 0.4, z: 0.6, yaw: Math.PI, act: 'move', view: { raider: true } },
      ...[['guard', -4.9, -4.4, 0.7], ['guard', -3.5, -3.6, 0.5], ['hero', -1.9, -3.4, 0.3], ['guard', 0.1, -4.6, 0], ['guard', 2.1, -3.2, -0.4], ['lunge', 3.6, -3.6, -0.5], ['guard', 4.9, -4.3, -0.8]].map(([stance, x, z, yaw], i) => ({ build: 7 + i, stance, x, z, yaw, act: 'move' })),
      ...[0, 1, 2, 4, 5, 6].map((b, i) => ({ build: b, stance: 'stand', x: (i - 2.5) * 1.7, z: 4.4, yaw: Math.PI, act: 'ready' })),
    ],
    eye: [0.3, 5.6, 10.6], at: [0.1, 0.5, -1.2], fov: 36, width: 844 * 2, height: 390 * 2, quality: 'medium',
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
