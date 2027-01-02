import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PerspectiveCamera } from 'three';

type Kit = typeof import('../src/stage/director') & typeof import('../src/stage/particles') & typeof import('../src/stage/ribbons') & typeof import('../src/stage/shades')
  & typeof import('../src/stage/shared') & typeof import('../src/stage/arena') & typeof import('../src/stage/effects') & typeof import('../src/stage/pace') & typeof import('../src/stage/floor') & typeof import('../src/stage/ghosts') & typeof import('../src/sim') & typeof import('../tools/stage/view/script');

const root = fileURLToPath(new URL('..', import.meta.url));
const assets = join(root, 'assets/stage');
const out = mkdtempSync(join(tmpdir(), 'stage-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['director', 'particles', 'ribbons', 'shades', 'shared', 'arena', 'effects', 'pace', 'floor', 'ghosts'].map((f) => `export * from './src/stage/${f}';`).concat(`export * from './src/sim';`, `export * from './tools/stage/view/script';`).join('\n'), resolveDir: root, loader: 'ts' },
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
  assert.ok(a.index.every((i) => i < a.position.length / 4));
  assert.ok([...a.heads].every(Number.isFinite));
  const kinds = new Set(a.position.filter((_, i) => i % 4 === 3));
  assert.deepEqual([...kinds].sort(), kit.SHELL.map((_, i) => i));
});

const fakeTextures = () => Object.fromEntries(kit.TEXTURE_FILES.map((f) => [f, null])) as unknown as import('../src/stage/shared').StageTextures;

test('pools never grow, whatever the raid throws at them', () => {
  const shared = kit.makeShared(), tex = fakeTextures(), cap = kit.TIERS.low.particles;
  const p = new kit.Particles(cap, tex, shared), r = new kit.Ribbons(tex), s = new kit.Shades(tex, shared), g = new kit.Ghosts(4, shared), floor = new kit.Floor(shared), fx = new kit.Effects(p, r, s, g, shared);
  const script = new kit.Script(), rng = noise(5);
  const poses = script.raid.players.map(() => ({ rot: new Float32Array(41 * 4), hips: new Float32Array(3), world: new Float32Array(41 * 3).map(() => rng() * 2) }));
  let peak = 0;
  for (let i = 0; i < 60 * 15; i++) {
    script.step(DT);
    shared.time.value += DT;
    shared.worldTime.value += DT * script.raid.flow;
    fx.update(script.raid, [...script.events, ...(i % 7 ? [] : script.events)], poses, DT);
    r.update(shared.worldTime.value);
    floor.update(script.raid, script.events, poses, DT);
    g.update();
    p.flush();
    peak = Math.max(peak, p.alive());
    assert.ok(fx.shocks.length === 3 && r.pool.length === kit.RIBBONS && s.pool.length === kit.SHADES && floor.count <= kit.MARKS);
  }
  assert.ok(peak > 60 && peak <= cap, `peak ${peak}`);
});

function noise(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

type Raid = import('../src/contract').RaidView;
type Spot = { yaw: number; x: number; y: number; z: number };
function check(d: InstanceType<Kit['Director']>, raid: Raid, last: Spot | null, dt: number): Spot {
  const R = kit.RULES, p = d.position;
  assert.ok([p.x, p.y, p.z, d.fov, d.roll, d.yaw, d.controlYaw, d.quaternion.x, d.quaternion.w].every(Number.isFinite));
  assert.ok(p.y >= R.minHeight && Math.abs(p.x) <= R.boundX && Math.abs(p.z) <= R.boundZ, `lens left the hall: ${p.x} ${p.y} ${p.z}`);
  assert.ok(d.fov >= 30 && d.fov <= 74);
  assert.ok(Math.abs(kit.wrap(d.yaw - d.baseYaw)) <= R.maxSwing + 1e-6 && Math.abs(kit.wrap(d.controlYaw - d.baseYaw)) <= R.maxSwing + 0.01, 'the view swung out of its cone');
  raid.players.forEach((b, i) => {
    if (b.raider && d.staged !== 'hero') assert.equal(d.veil[i], 0, 'the raider is never dissolved');
    else if (d.staged !== 'hero' && d.staged !== 'clinch' && Math.hypot(p.x - b.x, p.z - b.z, Math.max(0, p.y - b.y - 0.4)) < R.clearance) assert.ok(d.veil[i]! > 0.99, `player ${b.id} fills the lens`);
  });
  if (last && !d.cut) {
    assert.ok(Math.abs(kit.wrap(d.yaw - last.yaw)) <= R.maxYawRate * dt + 1e-9, 'yaw rate');
    const step = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
    assert.ok(step < 0.8 + Math.max(0, dt - DT) * 14, `jumped ${step} in ${d.staged}`);
  }
  return { yaw: d.yaw, x: p.x, y: p.y, z: p.z };
}

/** Where a world point lands on the screen, -1 to 1 each way, or null behind the lens. */
function seen(d: InstanceType<Kit['Director']>, x: number, y: number, z: number): [number, number] | null {
  const v = d.position.clone().set(x, y, z).sub(d.position).applyQuaternion(d.quaternion.clone().invert());
  if (v.z > -0.1) return null;
  const k = 1 / (Math.tan((d.fov * Math.PI) / 360) * -v.z);
  return [(v.x * k) / d.aspect, v.y * k];
}
const inFrame = (p: [number, number] | null, m = 1): boolean => p !== null && Math.abs(p[0]) <= m && Math.abs(p[1]) <= m;

test('camera obeys its rules through the scripted raid', () => {
  const s = new kit.Script(), d = new kit.Director(), shots = new Set<string | null>();
  let last: Spot | null = null;
  for (let i = 0; i < 60 * 16; i++) {
    s.step(DT);
    d.update(s.raid, s.events, DT);
    last = check(d, s.raid, last, DT);
    shots.add(d.staged);
  }
  for (const k of ['awaken', 'hero']) assert.ok(shots.has(k), `${k} never played`);
});

test('camera obeys its rules through random crowded raids', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rng = noise(seed * 7919), s = new kit.Script(), d = new kit.Director(), P = s.raid.players;
    s.raid.players.forEach((p) => { p.x = rng() * 12 - 6; p.z = rng() * 9 - 4.5; });
    let last: Spot | null = null;
    for (let i = 0; i < 400; i++) {
      const dt = i % 50 === 0 ? 0.06 : DT;
      if (i % 25 === 0) P.forEach((p) => { p.vx = rng() * 14 - 7; p.vz = rng() * 14 - 7; p.act = (['move', 'feint', 'struggle', 'dodge', 'strike'] as const)[Math.floor(rng() * 5)]!; });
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

const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));

test('in real raids the raider is always in view, and so are the line and the chasers on the way home', () => {
  const tally = { home: 0, line: 0, chasers: 0, near: 0 };
  for (let seed = 1; seed <= 300; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: (['easy', 'normal', 'hard'] as const)[seed % 3]!, humanSide: -1, humanSlot: 0, mode: 'raid', defenders: 7 });
    const d = new kit.Director(), v = raid.view;
    d.aspect = [844 / 390, 16 / 9, 932 / 430][seed % 3]!;
    let last: Spot | null = null, yaw = 0;
    for (let i = 0; i < 60 * 40 && v.phase !== 'over'; i++) {
      raid.step({ moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false });
      const before = d.controlYaw;
      d.update(v, raid.events, DT);
      last = check(d, v, last, DT);
      if (v.phase !== 'raid') continue;
      const r = v.players[v.raider]!, moving = Math.hypot(r.vx, r.vz) > 1;
      if (moving) yaw = Math.max(yaw, Math.abs(kit.wrap(d.controlYaw - before)));
      if (d.staged === 'awaken') continue;
      for (const y of d.staged === 'clinch' ? [0.1, 1.2 - 0.7 * v.low] : [0.1, 1.2, 1.7]) assert.ok(inFrame(seen(d, r.x, r.y + y, r.z), 1.02), `seed ${seed} tick ${v.tick} ${d.staged}: raider off screen at ${y}: ${seen(d, r.x, r.y + y, r.z)}`);
      const attack = v.raidingSide ? -1 : 1, depth = r.x * attack;
      if (d.homeward > 0.95 && r.vx * attack < -2 && depth < 3.4) {
        tally.home++;
        if ([-3, -1.5, 0, 1.5, 3].some((z) => inFrame(seen(d, 0, 0, r.z + z)))) tally.line++;
        const chase = v.players.filter((p) => p.side !== r.side && p.onMat && Math.hypot(p.x - r.x, p.z - r.z) < 4 && p.x * attack > depth);
        tally.near += chase.length;
        tally.chasers += chase.filter((p) => inFrame(seen(d, p.x, 1, p.z), 1.1)).length;
      }
    }
    assert.ok(yaw < 0.09, `stick frame turned ${yaw} in a tick`);
    raid.dispose();
  }
  assert.ok(tally.home > 200, `only ${tally.home} ticks of running home`);
  assert.ok(tally.line / tally.home > 0.85, `line in view ${tally.line / tally.home}`);
  assert.ok(tally.chasers / Math.max(1, tally.near) > 0.85, `chasers in view ${tally.chasers / tally.near}`);
});

test('the man a player defends with stays the same until the next raid', () => {
  let endings = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: 'normal', humanSide: 1, humanSlot: 3, mode: 'match', defenders: 7 }), v = raid.view;
    let mine = raid.controlled;
    for (let i = 0; i < 60 * 60 && v.phase !== 'over'; i++) {
      const me = v.players[mine]!, foe = v.players[v.raider]!, chase = me.side !== foe.side;
      const x = foe.x - me.x, z = foe.z - me.z, far = Math.hypot(x, z) || 1;
      raid.step({ moveX: chase ? x / far : 0, moveZ: chase ? z / far : 0, attack: chase && far < 1.2 && i % 30 < 2, evade: false, awaken: false });
      if (v.phase === 'result' && v.raidingSide === 0) {
        assert.equal(raid.controlled, mine, `seed ${seed} tick ${v.tick}`);
        endings++;
      }
      mine = raid.controlled;
    }
    raid.dispose();
  }
  assert.ok(endings > 1000, `only ${endings} ticks of endings`);
});

test('the stick frame holds through a run home', () => {
  const s = new kit.Script(), d = new kit.Director(), r = s.raid.players[0]!;
  s.raid.tags = 1;
  r.x = 6;
  for (let i = 0; i < 30; i++) d.update(s.raid, [], DT);
  const start = d.controlYaw;
  r.vx = -6;
  for (let i = 0; i < 56; i++) {
    r.x += r.vx * DT;
    d.update(s.raid, [], DT);
    assert.ok(Math.abs(kit.wrap(d.controlYaw - start)) < 0.35, `stick frame drifted ${kit.wrap(d.controlYaw - start)}`);
  }
  assert.ok(d.homeward > 0.9);
});

test('the struggle is seen from the side the tackler has his face on', () => {
  for (const face of [1, -1]) {
    const s = new kit.Script(), d = new kit.Director(), P = s.raid.players, r = P[0]!, q = P.find((p) => p.side !== r.side)!;
    for (const p of P) if (p !== r && p !== q) p.onMat = false;
    Object.assign(r, { x: 3, z: 0, act: 'struggle' });
    Object.assign(q, { x: 3.5, z: 0, act: 'hold' });
    d.heads.set([3, 0]);
    d.heads.set([3.05, 0.3 * face], P.indexOf(q) * 2);
    for (let i = 0; i < 40; i++) d.update(s.raid, [], DT);
    assert.equal(d.staged, 'clinch');
    assert.equal(Math.sign(d.position.z), face);
    d.heads[P.indexOf(q) * 2 + 1] = -0.3 * face;
    for (let i = 0; i < 120; i++) d.update(s.raid, [], DT);
    assert.equal(Math.sign(d.position.z), face, 'crossed to the other side in the middle of a hold');
  }
});

test('the lens looks over a back that covers the held man', () => {
  const s = new kit.Script(), d = new kit.Director(), P = s.raid.players, r = P[0]!, q = P.find((p) => p.side !== r.side)!;
  for (const p of P) if (p !== r && p !== q) p.onMat = false;
  Object.assign(r, { x: 3, z: 0, act: 'struggle' });
  Object.assign(q, { x: 3.5, z: 0, act: 'hold' });
  for (let i = 0; i < 60; i++) d.update(s.raid, [], DT);
  const open = d.position.y;
  s.raid.low = 1;
  Object.assign(q, { x: 3, z: 0.5 * Math.sign(d.position.z) });
  for (let i = 0; i < 90; i++) d.update(s.raid, [], DT);
  assert.ok(d.position.y > open + 0.5, `${open} to ${d.position.y}`);
});

test('a raid opens in the play view and stays there', () => {
  const s = new kit.Script(), d = new kit.Director();
  s.raid.phase = 'intro';
  for (const p of s.raid.players) p.act = 'ready';
  d.update(s.raid, [], DT);
  const start = d.position.clone();
  for (let i = 0; i < 60; i++) d.update(s.raid, [], DT);
  assert.equal(d.staged, null);
  assert.ok(start.distanceTo(d.position) < 0.6, `${start.distanceTo(d.position)} m`);
});

/** A phone whose frame time is a fixed cost plus a cost per pixel, shown on a 60 Hz display. */
const phone = (fixed: number, pixels: number, cap = 1) => (scale: number, relief: number): number => Math.max(cap, Math.ceil((fixed - relief * 0.8 + pixels * scale * scale) / 16.667 - 1e-6)) * 16.667;

test('resolution falls within half a second when frames run long, then settles', () => {
  for (const [fixed, pixels] of [[4, 18], [6, 16], [8, 22], [5, 28]] as const) {
    const pace = new kit.Pacer(0.6), cost = phone(fixed, pixels), changes: number[] = [];
    let clock = 0, slow = 0, was = 1;
    for (let i = 0; i < 60 * 60 * 3; i++) {
      const ms = cost(pace.scale, pace.relief);
      clock += ms;
      if (clock > 3000 && ms > 17) slow += ms;
      pace.frame(ms);
      if (pace.scale !== was) { changes.push(clock); was = pace.scale; }
    }
    assert.ok(changes[0]! < 500, `first reacted after ${changes[0]}`);
    assert.ok(cost(pace.scale, pace.relief) < 17, `settled slow at ${pace.scale}`);
    assert.ok(changes.length < 26, `${changes.length} changes in three minutes`);
    assert.ok(slow / clock < 0.03, `slow for ${slow} ms`);
  }
});

test('resolution keeps still for a fast phone, a lone hitch or a display capped at 30', () => {
  const fast = new kit.Pacer(0.6);
  for (let i = 0; i < 6000; i++) { fast.frame(i % 90 === 0 ? 60 : 16.7 + (i % 3) * 0.4); assert.equal(fast.scale, 1); }
  const saver = new kit.Pacer(0.6), cost = phone(4, 6, 2);
  for (let i = 0; i < 600; i++) saver.frame(cost(saver.scale, saver.relief));
  assert.equal(saver.scale, 1);
  assert.equal(saver.relief, 0);
  for (let i = 0; i < 30; i++) saver.frame(50);
  assert.ok(saver.scale < 1, 'a capped display can still fall behind');
});

test('resolution comes back after a passing load', () => {
  const pace = new kit.Pacer(0.6), heavy = phone(6, 24), light = phone(4, 8);
  for (let i = 0; i < 300; i++) pace.frame(heavy(pace.scale, pace.relief));
  const low = pace.scale;
  assert.ok(low < 0.8);
  for (let i = 0; i < 60; i++) pace.frame(light(pace.scale, pace.relief));
  assert.ok(pace.scale === low, 'came back too soon');
  for (let i = 0; i < 60 * 90; i++) pace.frame(light(pace.scale, pace.relief));
  assert.equal(pace.scale, 1);
});

test('ink never covers a touch or a hold', () => {
  const shared = kit.makeShared(), tex = fakeTextures();
  const fx = new kit.Effects(new kit.Particles(400, tex, shared), new kit.Ribbons(tex), new kit.Shades(tex, shared), new kit.Ghosts(2, shared), shared), s = new kit.Script();
  const at = { actor: 0, target: 1, x: 1, y: 1, z: 0 };
  const inked = (e: import('../src/contract').GameEvent): boolean => {
    let any = false;
    for (let i = 0; i < 6; i++) {
      shared.time.value += DT;
      fx.update(s.raid, i ? [] : [e], [], DT);
      any ||= fx.ink > 0;
    }
    return any;
  };
  assert.ok(!inked({ kind: 'tag', ...at, limb: 'handR', power: 1, combo: 3, dirX: 1, dirZ: 0 }));
  assert.ok(!inked({ kind: 'grab', ...at, tackle: 'waist', holders: 1 }));
  assert.ok(inked({ kind: 'raidEnd', result: 'caught', points: 2, side: 1, superRaid: false, superTackle: true }));
});

test('the cut to a hold keeps men on their side of the picture and turns no further than it must', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  const rest = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false }, turns: number[] = [];
  let swaps = 0;
  for (let seed = 200; seed < 280; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: seed % 2 ? 'first' : 'easy', raiderSkill: 'basher', humanSide: -1, mode: 'match', raids: 6 }), d = new kit.Director(), v = raid.view;
    let was = { x: 0, z: 0, staged: null as string | null, phase: '' };
    while (v.phase !== 'over') {
      raid.step(rest);
      if (v.phase === 'intro' && was.phase !== 'intro') d.reset();
      d.update(v, raid.events, DT);
      const x = d.look.x - d.position.x, z = d.look.z - d.position.z, l = Math.hypot(x, z), now = { x: x / l, z: z / l, staged: d.staged, phase: v.phase };
      if (now.staged === 'clinch' && was.staged !== 'clinch') {
        const r = v.players[v.raider]!;
        turns.push((Math.acos(Math.min(1, now.x * was.x + now.z * was.z)) * 180) / Math.PI);
        if (v.players.some((p) => {
          const dx = p.x - r.x, dz = p.z - r.z, before = dz * was.x - dx * was.z, after = dz * now.x - dx * now.z;
          return p.act === 'hold' && Math.min(Math.abs(before), Math.abs(after)) > 0.12 && before * after < 0;
        })) swaps++;
      }
      was = now;
    }
    raid.dispose();
  }
  turns.sort((a, b) => a - b);
  const wide = turns[Math.floor(turns.length * 0.9)]!;
  assert.ok(turns.length > 120 && swaps <= turns.length * 0.04 && wide < 75, `${swaps} swaps and ${wide.toFixed(0)} degrees in ${turns.length} cuts`);
});

test('nobody blinks in or out of a staged shot: the pile stays, and a man who joins is seen coming', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  const rest = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
  let shots = 0, gone = 0, raiders = 0, joins = 0, sudden = 0;
  for (let seed = 300; seed < 390; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: 'first', raiderSkill: 'basher', humanSide: -1, mode: 'match', raids: 6 }), d = new kit.Director(), v = raid.view;
    let phase = '', staged: string | null = null;
    const was = v.players.map(() => 0), seen = v.players.map(() => 0), act = v.players.map(() => '');
    while (v.phase !== 'over') {
      raid.step(rest);
      if (v.phase === 'intro' && phase !== 'intro') d.reset();
      phase = v.phase;
      d.update(v, raid.events, DT);
      if (d.staged && d.staged !== staged) shots++;
      staged = d.staged;
      v.players.forEach((p, i) => {
        if (d.staged && !d.cut && p.onMat && was[i]! < 0.5 && d.veil[i]! >= 0.5) { gone++; if (p.raider && p.act === 'pinned') raiders++; }
        was[i] = d.veil[i]!;
        seen[i] = was[i]! < 0.5 ? seen[i]! + 1 : 0;
        if (d.staged === 'clinch' && phase === 'raid' && p.act === 'hold' && act[i] !== 'hold') { joins++; if (seen[i]! < 8) sudden++; }
        act[i] = p.act;
      });
    }
    raid.dispose();
  }
  assert.ok(shots > 100 && gone < shots * 0.3 && raiders === 0, `${gone} men, ${raiders} of them raiders, in ${shots} shots`);
  assert.ok(joins > 60 && sudden * 50 < joins, `${sudden} of ${joins} men appeared on him out of nowhere`);
});

test('a dive that misses close by and the pile after a catch stay in the picture', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  const rest = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
  const dives = { all: 0, under: 0 }, piles = { all: 0, under: 0 };
  for (let seed = 300; seed < 340; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: 'first', raiderSkill: 'basher', humanSide: -1, mode: 'match', raids: 6 }), d = new kit.Director(), v = raid.view;
    const under = (p: { x: number; z: number }): boolean => {
      const at = d.position.clone().set(p.x, 0.15, p.z).sub(d.position).applyQuaternion(d.quaternion.clone().invert());
      return at.z > 0 || at.y / -at.z < -Math.tan((d.fov * Math.PI) / 360);
    };
    const note = (tally: { all: number; under: number }, p: { x: number; z: number }): void => { tally.all++; if (under(p)) tally.under++; };
    let phase = '', missed = -1, since = 0;
    while (v.phase !== 'over') {
      raid.step(rest);
      if (v.phase === 'intro' && phase !== 'intro') d.reset();
      phase = v.phase;
      d.update(v, raid.events, DT);
      const r = v.players[v.raider]!;
      for (const e of raid.events) if (e.kind === 'tackleMiss' && Math.hypot(v.players[e.actor]!.x - r.x, v.players[e.actor]!.z - r.z) < 2.6) { missed = e.actor; since = 0; }
      if (missed >= 0 && !d.staged && phase === 'raid' && since++ < 20) note(dives, v.players[missed]!);
      else missed = -1;
      if (d.staged === 'hero' && phase === 'result') for (const p of v.players) if (p.onMat && (p.act === 'pinned' || p.act === 'hold')) note(piles, p);
    }
    raid.dispose();
  }
  assert.ok(dives.all > 500 && dives.under < dives.all * 0.25, `${dives.under} of ${dives.all} frames of a missed dive`);
  assert.ok(piles.all > 1000 && piles.under < piles.all * 0.1, `${piles.under} of ${piles.all} men in a pile`);
});

test('a second man is not long in reaching a raider who is held', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  const rest = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false }, waits: number[] = [];
  for (let seed = 300; seed < 380; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: 'first', raiderSkill: 'basher', humanSide: -1, mode: 'match', raids: 6 }), v = raid.view;
    let held = 0;
    while (v.phase !== 'over') {
      raid.step(rest);
      const men = v.phase === 'raid' ? v.players.filter((p) => p.act === 'hold').length : 0;
      if (men > 1 && held > 0) { waits.push(held); held = -Infinity; }
      held = men ? held + 1 : 0;
    }
    raid.dispose();
  }
  waits.sort((a, b) => a - b);
  const slow = waits[Math.floor(waits.length * 0.9)]!;
  assert.ok(waits.length > 50 && slow < 125, `${slow} ticks in ${waits.length} holds`);
});

test('a pull in a hold nudges the lens, and a catch goes at once to the face of the man who made it', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  const rest = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false }, waits: number[] = [];
  let pulls = 0, felt = 0, widest = 0, backs = 0;
  for (let seed = 300; seed < 550; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: 'first', raiderSkill: 'basher', humanSide: -1, mode: 'match', raids: 6 }), d = new kit.Director(), v = raid.view;
    let phase = '', grip = 0, since = -1, due = 0;
    while (v.phase !== 'over') {
      raid.step(rest);
      if (v.phase === 'intro' && phase !== 'intro') { d.reset(); since = -1; }
      const held = d.staged === 'clinch' && v.phase === 'raid';
      d.update(v, raid.events, DT);
      if (raid.events.some((e) => e.kind === 'raidEnd') && v.players[v.raider]!.act === 'pinned') since = 0;
      else if (since >= 0) since++;
      if (since >= 0 && d.staged === 'hero') {
        waits.push(since);
        since = -1;
        const up = v.players.find((p) => p.act === 'rise');
        if (up && (d.position.x - up.x) * Math.cos(up.yaw) + (d.position.z - up.z) * Math.sin(up.yaw) < 0) backs++;
      }
      if (held && d.staged === 'clinch') {
        widest = Math.max(widest, Math.abs(d.fov - 46));
        if (due > 0 && --due === 0 && Math.abs(d.fov - 46) > 0.4) felt++;
        if (due === 0 && Math.abs(v.struggle - grip) >= 0.02) { pulls++; due = 4; }
      } else if (due > 0) { due = 0; pulls--; }
      grip = v.struggle;
      phase = v.phase;
    }
    raid.dispose();
  }
  assert.ok(pulls > 40 && felt > pulls * 0.9 && widest < 6, `${felt} of ${pulls} pulls felt, ${widest.toFixed(1)} degrees at most`);
  assert.ok(waits.length > 15 && Math.max(...waits) <= 40, `${waits}`);
  assert.ok(backs * 10 <= waits.length, `${backs} of ${waits.length} seen from behind`);
});

test('the black behind a star is always drawn before the star', () => {
  const shared = kit.makeShared(), p = new kit.Particles(64, fakeTextures(), shared), black = kit.ramp(0).main, back = kit.look({ fade: kit.FADE.star, add: 0 }), star = kit.look({ fade: kit.FADE.star, add: 0.1 });
  for (let i = 0; i < 200; i++) {
    const behind = p.emit(back, black, 0, 1, 0, 1, 1), front = p.emit(star, black, 0, 1, 0, 1, 1);
    assert.ok(behind < front, `pair ${i}`);
    if (i % 3 === 0) p.emit(star, black, 0, 1, 0, 1, 1);
  }
});

test('the fire over a pile burns on when another man comes to lie on top', () => {
  const s = new kit.Shades(fakeTextures(), kit.makeShared()), w = new Float32Array(66).fill(0.4), fire = kit.ramp(0), camera = new PerspectiveCamera();
  camera.position.set(0, 1, 6);
  camera.updateMatrixWorld();
  const burns = (owner: number): void => { s.aura(owner, w, fire, 1, 0); s.update(camera, DT, () => false, () => true, w); };
  for (let i = 0; i < 60; i++) burns(3);
  s.handOver(3, 5);
  burns(5);
  assert.deepEqual(s.pool.filter((q) => q.life > 0).map((q) => [q.owner, q.power > 0.9]), [[5, true]]);
});
