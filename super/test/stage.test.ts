import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

type Kit = typeof import('../src/stage/director') & typeof import('../src/stage/particles') & typeof import('../src/stage/shared') & typeof import('../src/stage/arena') & typeof import('../src/stage/effects') & typeof import('../src/stage/ribbons') & typeof import('../src/stage/shades') & typeof import('../src/stage/ghosts') & typeof import('../src/stage/pace') & typeof import('../src/stage/floor') & typeof import('../src/sim') & typeof import('../tools/stage/view/script');

const root = fileURLToPath(new URL('..', import.meta.url));
const assets = join(root, 'assets/stage');
const out = mkdtempSync(join(tmpdir(), 'stage-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['director', 'particles', 'shared', 'arena', 'effects', 'ribbons', 'shades', 'ghosts', 'pace', 'floor'].map((f) => `export * from './src/stage/${f}';`)
    .concat(`export * from './src/sim';`, `export * from './tools/stage/view/script';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'kit.mjs'), logLevel: 'error',
});
const kit = (await import(pathToFileURL(join(out, 'kit.mjs')).href)) as Kit;
const DT = 1 / 60;

test('stage assets stay inside the download budget', () => {
  const files = readdirSync(assets);
  const total = files.reduce((n, f) => n + statSync(join(assets, f)).size, 0);
  assert.ok(total < 4 * 1024 * 1024, `${total} bytes`);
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

const noise = (seed: number) => (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
type Rig = InstanceType<Kit['Director']>;
type Raid = import('../src/contract').RaidView;
const SCREENS = [[844, 390], [667, 375], [1440, 900]] as const;

/** Where a world point lands on the screen, -1 to 1 each way, or null behind the lens. */
function seen(d: Rig, x: number, y: number, z: number): [number, number] | null {
  const v = d.position.clone().set(x, y, z).sub(d.position).applyQuaternion(d.quaternion.clone().invert());
  if (v.z > -0.1) return null;
  const k = 1 / (Math.tan((d.fov * Math.PI) / 360) * -v.z);
  return [(v.x * k) / d.aspect, v.y * k];
}
const inFrame = (p: [number, number] | null, top = 0.92): boolean => p !== null && Math.abs(p[0]) <= 1 && p[1] >= -1 && p[1] <= top;
const settle = (d: Rig, raid: Raid): void => { d.reset(); for (let i = 0; i < 90; i++) d.update(raid, [], DT); };

test('from every spot on the court the player sees every man near him, the side line on his side and the way home', () => {
  for (const [w, h] of SCREENS) {
    const d = new kit.Director(), raid = kit.blank(), r = raid.players[0]!, size = { least: 1, most: 0 };
    d.aspect = w / h;
    for (let x = 0; x <= 8; x += 0.5)
      for (let z = -6; z <= 6; z += 1)
        for (const plan of ['shape', 'gate'] as const) {
          r.x = x; r.z = z;
          kit.SHAPE.forEach(([sx, sz], i) => {
            const p = raid.players[7 + i]!, chase = plan === 'gate' && (i === 0 || i === 1 || i === 4);
            p.x = chase ? Math.max(0.6, x - 1.8) : sx;
            p.z = chase ? sz * 0.7 : sz * 0.94 + z * 0.16;
          });
          settle(d, raid);
          const at = `${w}x${h} raider ${x},${z} ${plan}`, head = seen(d, x, 1.83, z), foot = seen(d, x, 0, z);
          assert.ok(inFrame(head) && inFrame(foot), `${at}: raider`);
          const tall = (head![1] - foot![1]) / 2;
          size.least = Math.min(size.least, tall); size.most = Math.max(size.most, tall);
          for (const s of [-1, 1]) if (x < 1.2 && Math.abs(z) < 2 || Math.abs(s * 6.2 - z) < 4) assert.ok(inFrame(seen(d, x, 0, s * 6.2)), `${at}: side line ${s}`);
          assert.ok(inFrame(seen(d, Math.max(-0.4, x - 2), 0, z)), `${at}: mat behind him`);
          for (let i = 7; i < 14; i++) { const p = raid.players[i]!; if (Math.abs(p.z - z) < 4) assert.ok(inFrame(seen(d, p.x, 0, p.z)) && inFrame(seen(d, p.x, 1.83, p.z)), `${at}: ${p.role}`); }
        }
    console.log(`${w}x${h}: raider ${(size.least * 100).toFixed(1)}-${(size.most * 100).toFixed(1)}% of the height`);
    if (w === 844) assert.ok(size.least > 0.2 && size.most < 0.45, `raider fills ${size.least} to ${size.most}`);
    else assert.ok(size.least > 0.15 && size.most < 0.4, `raider fills ${size.least} to ${size.most}`);
  }
});

test('in real raids the view keeps everybody in it while it moves', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm'))), tally = { men: 0, seen: 0, raider: 0, held: 0, tall: [] as number[] };
  for (let seed = 1; seed <= 24; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: (['easy', 'normal', 'hard'] as const)[seed % 3]!, humanSide: -1, humanSlot: 0, mode: 'raid' }), d = new kit.Director(), v = raid.view;
    d.aspect = SCREENS[seed % 3]![0] / SCREENS[seed % 3]![1];
    for (let i = 0; i < 60 * 40 && v.phase !== 'over'; i++) {
      raid.step({ moveX: 0, moveZ: 0, touch: false, dodge: false });
      d.update(v, raid.events, DT);
      if (v.phase !== 'raid') continue;
      const r = v.players[v.raider]!;
      assert.ok(inFrame(seen(d, r.x, 0, r.z), 1) && inFrame(seen(d, r.x, 1.8, r.z), 1), `seed ${seed} tick ${v.tick}: raider off screen`);
      if (r.act === 'struggle') { tally.held++; continue; }
      tally.raider++;
      if (seed % 3 === 0) tally.tall.push((seen(d, r.x, 1.83, r.z)![1] - seen(d, r.x, 0, r.z)![1]) / 2);
      for (const p of v.players) if (p.side !== r.side && p.onMat && !p.touched) { tally.men++; if (inFrame(seen(d, p.x, 0.9, p.z), 1)) tally.seen++; }
    }
    raid.dispose();
  }
  tally.tall.sort((a, b) => a - b);
  console.log(`defenders in view ${((100 * tally.seen) / tally.men).toFixed(2)}% of ${tally.raider} ticks; raider on a phone ${[0.02, 0.5, 0.98].map((k) => (100 * tally.tall[Math.floor(k * tally.tall.length)]!).toFixed(1)).join(' / ')}% tall`);
  assert.ok(tally.raider > 2000 && tally.seen / tally.men > 0.95);
});

test('played, the view stays behind his own man with the raider and the nearest men in it, and never turns or jumps', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  for (const guards of [true, false]) {
    const n = { ticks: 0, own: 0, raider: 0, clear: 0, near: 0, all: 0 };
    for (let seed = 1; seed <= 24; seed++) {
      const raid = new kit.Raid(sim, { seed, difficulty: 'normal', humanSide: 0, humanSlot: 3, raiderSlot: 3, mode: 'match', half: 60, raidingSide: guards ? 1 : 0 }), d = new kit.Director(), v = raid.view;
      d.aspect = SCREENS[seed % 3]![0] / SCREENS[seed % 3]![1];
      let last = d.position.clone(), yaw = NaN;
      for (let i = 0; i < 60 * 25 && v.phase !== 'result'; i++) {
        const own = v.players[v.me]!, r = v.players[v.raider]!, far = Math.hypot(own.x - r.x, own.z - r.z);
        const go = guards ? (far > 2.5 ? Math.sign(r.z - own.z) : 0) : Math.sin(i / 50);
        raid.step({ moveX: guards ? 0 : v.tags ? -1 : own.x < 3.4 ? 1 : 0, moveZ: go, touch: !guards && i % 40 < 3, dodge: guards ? far < 1.7 && i % 40 < 3 : i % 70 < 3 });
        d.update(v, raid.events, DT);
        if (v.phase !== 'raid') { last = d.position.clone(); yaw = d.yaw; continue; }
        assert.equal(d.yaw, yaw, 'turned');
        const me = v.players[v.me]!, at = seen(d, me.x, 1 + me.y, me.z), him = seen(d, r.x, 1.5, r.z);
        assert.ok(d.position.distanceTo(last) < 0.2, `seed ${seed} tick ${v.tick}: the view jumped ${d.position.distanceTo(last)}`);
        assert.ok(Math.abs(d.position.clone().set(1, 0, 0).applyQuaternion(d.quaternion).y) < 1e-4, 'rolled');
        last = d.position.clone();
        n.ticks++;
        if (at && Math.abs(at[0]) < 0.75 && Math.abs(at[1]) < 0.9) n.own++;
        if (inFrame(him, 1)) n.raider++;
        if (guards && at && him && Math.hypot(me.x - r.x, me.z - r.z) > 1.2 && me.act === 'move') { n.all++; if (Math.abs(at[0] - him[0]) > 0.09 || seen(d, r.x, 1.3, r.z)![1] > seen(d, me.x, 1.8, me.z)![1]) n.clear++; }
        if (!guards && r.act === 'move') for (const p of v.players) if (p.side !== r.side && p.onMat && !p.touched && Math.hypot(p.x - r.x, p.z - r.z) < 4.5 && p.x > r.x) { n.all++; if (inFrame(seen(d, p.x, 1, p.z), 1)) n.near++; }
      }
      raid.dispose();
    }
    const part = (k: number, of: number): string => `${((100 * k) / of).toFixed(1)}%`;
    console.log(`${guards ? 'defending' : 'raiding'}, ${n.ticks} ticks: own man ${part(n.own, n.ticks)}, raider ${part(n.raider, n.ticks)}, ${guards ? `raider clear of his back ${part(n.clear, n.all)}` : `men ahead ${part(n.near, n.all)}`}`);
    assert.ok(n.ticks > 1500 && n.own / n.ticks > 0.97 && n.raider / n.ticks > 0.97 && (guards ? n.clear : n.near) / n.all > 0.85);
  }
});

test('the midline comes into view by the time he is two thirds of the way home', () => {
  const d = new kit.Director(), raid = kit.blank(), r = raid.players[0]!;
  for (const x of [2.1, 1, 0.2]) { r.x = x; settle(d, raid); for (const z of [-3, 0, 3]) assert.ok(inFrame(seen(d, 0, 0, z)), `from ${x}`); }
});

test('nothing in a live raid turns, rolls, cuts or shakes the view', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rng = noise(seed * 7919), d = new kit.Director(), raid = kit.blank(), P = raid.players, to = new Float32Array(14), ev: import('../src/contract').GameEvent[] = [];
    let last = d.position.clone(), speed = 0;
    for (let i = 0; i < 600; i++) {
      if (i % 25 === 0) P.forEach((p, k) => { to[k] = rng() * 10 - 5; p.vz = rng() * 10 - 5; p.act = (['move', 'struggle', 'dodge', 'strike'] as const)[Math.floor(rng() * 4)]!; });
      // A man at full tilt needs about a third of a second to turn round.
      P.forEach((p, k) => { p.vx += Math.max(-0.5, Math.min(0.5, to[k]! - p.vx)); p.x = Math.max(-3, Math.min(8, p.x + p.vx * DT)); p.z = Math.max(-6.2, Math.min(6.2, p.z + p.vz * DT)); });
      ev.length = 0;
      if (rng() < 0.03) ev.push({ kind: 'perfect', actor: 0, target: 8, x: 1, z: 1 });
      if (rng() < 0.03) ev.push({ kind: 'grab', actor: 8, target: 0, tackle: 'waist', holders: 3, x: 1, y: 1, z: 1 });
      if (rng() < 0.03) ev.push({ kind: 'tag', actor: 0, target: 8, limb: 'handR', power: 1, combo: 1, x: 1, y: 1, z: 1, dirX: 1, dirZ: 0 });
      d.update(raid, ev, DT);
      assert.equal(d.staged, null);
      assert.equal(d.yaw, 0);
      const right = d.position.clone().set(1, 0, 0).applyQuaternion(d.quaternion);
      assert.ok(right.z > 0.9999, `turned or rolled: ${right.toArray()}`);
      const step = d.position.distanceTo(last) / DT;
      if (i) { assert.equal(d.cut, false); assert.ok(step < 13 && Math.abs(step - speed) < 2.5, `lurched from ${speed} to ${step} m/s`); }
      speed = i ? step : 0;
      last = d.position.clone();
    }
  }
});

test('the raider can be seen past whoever stands in front of him', () => {
  const d = new kit.Director(), raid = kit.blank(), r = raid.players[0]!, p = raid.players[9]!;
  r.x = 5; r.z = 0;
  for (const [gap, z] of [[0.5, 0], [0.8, 0.1], [1.4, 0], [2, 0]] as const) {
    p.x = r.x - gap; p.z = z;
    settle(d, raid);
    const head = seen(d, r.x, 1.5, r.z)!, over = seen(d, p.x, 1.85, p.z)!;
    assert.ok(over[1] < head[1] || d.veil[9]! > 0.35, `${gap} m in front: hidden`);
    assert.equal(d.veil[0], 0);
  }
});

test('a defender never loses sight of the raider he is about to grab, or of a teammate running in to help', () => {
  const raid = kit.blank(), r = raid.players[0]!, me = raid.players[9]!, mate = raid.players[10]!;
  raid.me = me.id;
  me.x = 4; me.z = 0;
  for (const gap of [1, 1.8, 2.6, 3.4]) for (const z of [-0.3, 0, 0.3]) for (const side of [1, -1]) {
    const d = new kit.Director();
    r.x = me.x + side * gap; r.z = z;
    mate.x = r.x - side * 1.2; mate.z = z;
    settle(d, raid);
    assert.ok(Math.max(d.veil[0]!, d.veil[10]!) < 0.05, `${side * gap} m away: ${d.veil[0]}, ${d.veil[10]}`);
  }
});

test('a hold eases the same view closer deep in their half, and near home keeps the line he has to reach in it', () => {
  const d = new kit.Director(), raid = kit.blank(), r = raid.players[0]!, tall = (): number => seen(d, r.x, 1.83, r.z)![1] - seen(d, r.x, 0, r.z)![1];
  for (const x of [2, 5.5]) {
    r.x = x; r.z = -3; r.act = 'move';
    settle(d, raid);
    const before = tall();
    r.act = 'struggle';
    for (let i = 0; i < 150; i++) d.update(raid, [], DT);
    if (x > 3) assert.ok(tall() > before * 1.2, `${before} to ${tall()}`);
    else assert.ok(inFrame(seen(d, 0, 0, r.z)), 'line in view');
  }
});

test('play ends on one or two composed shots, slow only when earned', () => {
  for (const end of ['super', 'home', 'caught', 'superTackle'] as const) {
    const s = new kit.Script(end), d = new kit.Director(), shots: string[] = [];
    let slow = 1, cuts = 0;
    for (let i = 0; i < 60 * 19; i++) {
      s.step(DT);
      d.update(s.raid, s.events, DT, s.events.some((e) => e.kind === 'raidEnd' && (e.superRaid || e.superTackle)));
      if (d.cut && i) cuts++;
      if (d.staged && shots.at(-1) !== d.staged) shots.push(d.staged);
      if (!d.staged) assert.equal(d.pace, 1);
      slow = Math.min(slow, d.pace);
      if (d.staged) {
        const who = s.raid.players.find((p) => p.id === d.star)!;
        assert.ok(inFrame(seen(d, who.x, who.act === 'down' ? 0.3 : 1.6, who.z), 0.98), `${end} ${d.staged}: nobody there`);
        assert.ok(Math.abs(d.position.x) <= kit.ROOM.x && Math.abs(d.position.z) <= kit.ROOM.z && d.position.y >= kit.ROOM.floor);
      }
    }
    const big = end === 'super' || end === 'superTackle';
    assert.deepEqual(shots, [big ? 'hero' : 'face', 'team']);
    assert.equal(cuts, 2);
    assert.equal(slow < 0.5, big);
  }
});

const poses = (raid: Raid, rng: () => number) => raid.players.map(() => ({ rot: new Float32Array(41 * 4), hips: new Float32Array(3), world: new Float32Array(41 * 3).map(() => rng() * 2) }));

const effects = (p: InstanceType<Kit['Particles']>, tex: ReturnType<typeof fakeTextures>, shared: ReturnType<Kit['makeShared']>) => new kit.Effects(p, new kit.Ribbons(tex), new kit.Shades(tex, shared), new kit.Ghosts(1, tex, shared), shared);

test('pools never grow, whatever the raid throws at them', () => {
  const shared = kit.makeShared(), tex = fakeTextures(), cap = kit.TIERS.low.particles, p = new kit.Particles(cap, tex, shared), floor = new kit.Floor(shared), fx = effects(p, tex, shared), d = new kit.Director();
  const s = new kit.Script(), body = poses(s.raid, noise(5));
  let calm = 0, peak = 0;
  for (let i = 0; i < 60 * 19; i++) {
    s.step(DT);
    shared.time.value += DT;
    shared.worldTime.value += DT * s.raid.flow;
    fx.update(s.raid, s.events, body, DT, d.star, d.position);
    d.update(s.raid, s.events, DT, fx.earned !== null);
    floor.update(s.raid, body, DT, d.staged !== null);
    p.flush();
    assert.ok(floor.count <= kit.MARKS);
    if (s.raid.phase === 'raid') calm = Math.max(calm, p.alive());
    peak = Math.max(peak, p.alive());
  }
  assert.ok(calm < 70, `${calm} particles in play`);
  assert.ok(peak > 90 && peak <= cap, `${peak} in an earned moment`);
});

test('the earned look is only for super raids, super tackles and all outs', () => {
  const shared = kit.makeShared(), run = (e: Partial<Extract<import('../src/contract').GameEvent, { kind: 'raidEnd' }>>, out = 0) => {
    const fx = effects(new kit.Particles(200, fakeTextures(), shared), fakeTextures(), shared), raid = kit.blank();
    raid.phase = 'result';
    for (let i = 0; i < out; i++) raid.players[7 + i]!.act = 'touched';
    fx.update(raid, [{ kind: 'raidEnd', result: 'escape', points: 1, side: 0, superRaid: false, superTackle: false, ...e }], [], DT, -1, new kit.Director().position);
    return fx.earned?.side ?? null;
  };
  assert.equal(run({}), null);
  assert.equal(run({ points: 2 }, 6), null);
  assert.equal(run({ superRaid: true }), 0);
  assert.equal(run({ result: 'caught', superTackle: true }), 1);
  assert.equal(run({}, 7), 0);
});

test('one man at a time is marked to touch, and never the one who is coming', () => {
  const floor = new kit.Floor(kit.makeShared()), raid = kit.blank(), r = raid.players[0]!, a = raid.players[8]!, b = raid.players[9]!, body = poses(raid, noise(3));
  r.x = 5; r.z = 2;
  a.x = 6; a.z = 2.4; b.x = 6.3; b.z = 1.4;
  floor.update(raid, body, DT, false);
  assert.equal(floor.aim, 8);
  a.act = 'touched';
  floor.update(raid, body, DT, false);
  assert.equal(floor.aim, 9);
  floor.update({ ...raid, mark: -1 } as Raid, body, DT, false);
  assert.equal(floor.aim, -1);
  floor.update(raid, body, DT, true);
  assert.equal(floor.aim, -1);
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
