import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

type Kit = typeof import('../src/stage/director') & typeof import('../src/stage/particles') & typeof import('../src/stage/ribbons') & typeof import('../src/stage/shades')
  & typeof import('../src/stage/shared') & typeof import('../src/stage/arena') & typeof import('../src/stage/effects') & typeof import('../tools/stage/view/script');

const root = fileURLToPath(new URL('..', import.meta.url));
const assets = join(root, 'assets/stage');
const out = mkdtempSync(join(tmpdir(), 'stage-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['director', 'particles', 'ribbons', 'shades', 'shared', 'arena', 'effects'].map((f) => `export * from './src/stage/${f}';`).concat(`export * from './tools/stage/view/script';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'kit.mjs'), logLevel: 'error',
});
const kit = (await import(pathToFileURL(join(out, 'kit.mjs')).href)) as Kit;
const DT = 1 / 60;

test('stage assets stay inside the download budget', () => {
  const files = readdirSync(assets);
  const total = files.reduce((n, f) => n + statSync(join(assets, f)).size, 0);
  assert.ok(total < 6 * 1024 * 1024, `${total} bytes`);
  for (const f of files) assert.ok(statSync(join(assets, f)).size < 2 * 1024 * 1024, f);
  for (const f of kit.TEXTURE_FILES) assert.ok(files.includes(`${f}.webp`), f);
});

test('the arena file parses into geometry a phone can draw', () => {
  const b = readFileSync(join(assets, 'arena.bin'));
  const a = kit.parseArena(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  assert.ok(a.index.length / 3 < 60000);
  assert.ok(a.seats.length / 4 > 4000 && a.seats.length / 4 < 9000);
  assert.ok(a.index.every((i) => i < a.position.length / 3));
  assert.ok([...a.heads].every(Number.isFinite));
});

const fakeTextures = () => Object.fromEntries(kit.TEXTURE_FILES.map((f) => [f, null])) as unknown as import('../src/stage/shared').StageTextures;

test('pools never grow, whatever the raid throws at them', () => {
  const shared = kit.makeShared(), tex = fakeTextures(), cap = kit.TIERS.low.particles;
  const p = new kit.Particles(cap, tex, shared), r = new kit.Ribbons(tex), s = new kit.Shades(tex, shared), fx = new kit.Effects(p, r, s, shared);
  const script = new kit.Script(), rng = noise(5);
  const poses = script.raid.players.map(() => ({ rot: new Float32Array(41 * 4), hips: new Float32Array(3), world: new Float32Array(41 * 3).map(() => rng() * 2) }));
  let peak = 0;
  for (let i = 0; i < 60 * 15; i++) {
    script.step(DT);
    shared.time.value += DT;
    shared.worldTime.value += DT * script.raid.flow;
    fx.update(script.raid, [...script.events, ...(i % 7 ? [] : script.events)], poses, DT);
    r.update(shared.worldTime.value);
    p.flush();
    peak = Math.max(peak, p.alive());
    assert.ok(fx.shocks.length === 3 && r.pool.length === kit.RIBBONS && s.pool.length === kit.SHADES);
  }
  assert.ok(peak > 60 && peak <= cap, `peak ${peak}`);
});

function noise(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function check(d: InstanceType<Kit['Director']>, raid: import('../src/contract').RaidView, last: { yaw: number; x: number; z: number; y: number } | null, dt: number): { yaw: number; x: number; y: number; z: number } {
  const R = kit.RULES, p = d.position;
  assert.ok([p.x, p.y, p.z, d.fov, d.roll, d.yaw, d.controlYaw, d.quaternion.x, d.quaternion.w].every(Number.isFinite));
  assert.ok(p.y >= R.minHeight, `below the mat: ${p.y}`);
  assert.ok(d.fov >= 34 && d.fov <= 74);
  for (const b of raid.players) if (p.y <= b.y + R.bodyTop) assert.ok(Math.hypot(p.x - b.x, p.z - b.z) >= R.bodyRadius - 1e-6, `inside player ${b.id}`);
  if (last && !d.cut) assert.ok(Math.abs(kit.wrap(d.yaw - last.yaw)) <= R.maxYawRate * dt + 1e-9, 'yaw rate');
  if (last && !d.cut && raid.tick) assert.ok(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) < 0.9, `jumped ${Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)} in ${d.staged}`);
  return { yaw: d.yaw, x: p.x, y: p.y, z: p.z };
}

test('camera obeys its rules through the scripted raid', () => {
  const s = new kit.Script(), d = new kit.Director(), seen = new Set<string | null>();
  let last: ReturnType<typeof check> | null = null;
  for (let i = 0; i < 60 * 16; i++) {
    s.step(DT);
    d.update(s.raid, s.events, DT);
    last = check(d, s.raid, last, DT);
    seen.add(d.staged);
  }
  for (const k of ['awaken', 'orbit', 'pile', 'line', 'hero']) assert.ok(seen.has(k), `${k} never played`);
});

test('camera obeys its rules through random crowded raids', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rng = noise(seed * 7919), s = new kit.Script(), d = new kit.Director(), P = s.raid.players;
    s.raid.players.forEach((p) => { p.x = rng() * 12 - 6; p.z = rng() * 9 - 4.5; });
    let last: ReturnType<typeof check> | null = null;
    for (let i = 0; i < 400; i++) {
      const dt = i % 50 === 0 ? 0.06 : DT;
      if (i % 25 === 0) P.forEach((p) => { p.vx = rng() * 14 - 7; p.vz = rng() * 14 - 7; p.act = (['move', 'charge', 'struggle', 'dodge', 'strike'] as const)[Math.floor(rng() * 5)]!; });
      P.forEach((p) => { p.x = Math.max(-6.5, Math.min(6.5, p.x + p.vx * dt)); p.z = Math.max(-5, Math.min(5, p.z + p.vz * dt)); });
      const r = P[0]!, ev: import('../src/contract').GameEvent[] = [];
      if (rng() < 0.02) ev.push({ kind: 'phantom', actor: 0, target: 1, x: r.x, z: r.z });
      if (rng() < 0.02) ev.push({ kind: 'grab', actor: 1, target: 0, tackle: 'waist', holders: 3, x: r.x, y: 1, z: r.z });
      if (rng() < 0.01) ev.push({ kind: 'awaken', actor: 0, x: r.x, z: r.z });
      if (rng() < 0.03) ev.push({ kind: 'tag', actor: 0, target: 1, limb: 'handR', power: 1, combo: 1, x: r.x, y: 1, z: r.z, dirX: 1, dirZ: 0 });
      d.update(s.raid, ev, dt);
      last = check(d, s.raid, last, dt);
    }
  }
});

test('the stick frame holds while the raider keeps a heading and the view swings home', () => {
  const s = new kit.Script(), d = new kit.Director(), r = s.raid.players[0]!;
  s.raid.tags = 1;
  r.x = 6;
  for (let i = 0; i < 30; i++) d.update(s.raid, [], DT);
  const start = d.controlYaw;
  r.vx = -6;
  for (let i = 0; i < 20; i++) { r.x += r.vx * DT; d.update(s.raid, [], DT); }
  const settled = d.controlYaw;
  for (let i = 0; i < 36; i++) { r.x += r.vx * DT; d.update(s.raid, [], DT); }
  assert.ok(Math.abs(kit.wrap(d.yaw - start)) > 0.7, `view swung ${kit.wrap(d.yaw - start)}`);
  assert.ok(Math.abs(kit.wrap(d.controlYaw - settled)) < 0.2, `stick frame drifted ${kit.wrap(d.controlYaw - settled)}`);
  r.vx = 0;
  for (let i = 0; i < 90; i++) d.update(s.raid, [], DT);
  assert.ok(Math.abs(kit.wrap(d.controlYaw - d.yaw)) < 0.25);
});
