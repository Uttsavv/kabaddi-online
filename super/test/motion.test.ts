import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BONES, BONE_COUNT } from '../src/contract.ts';
import type { Bone, Skeleton } from '../src/contract.ts';
import { Choreographer, defaultSkeleton, loadMotion } from '../src/motion/index.ts';
import { Gauge, percentile } from '../tools/motion/view/gauge.ts';
import { SCENES } from '../tools/motion/view/scenes.ts';
import { Stage } from '../tools/motion/view/stage.ts';

const file = readFileSync(new URL('../assets/motion.bin', import.meta.url));
const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;

/** Long legs, short arms, and shoulders of another width than the capture. */
function odd(i: number): Skeleton {
  const s = defaultSkeleton(1.7 + (i % 4) * 0.06), leg = 1 + ((i % 3) - 1) * 0.07, arm = 1 + ((i % 5) - 2) * 0.05, lift = 0.88 * (leg - 1);
  BONES.forEach(([name], b) => {
    const o = b * 3, low = /thigh|calf|foot|toe/.test(name);
    s.rest[o + 1] = low ? s.rest[o + 1] * leg : s.rest[o + 1] + lift;
    if (/Arm|Twist[LR]|hand|thumb|index|fingers/.test(name) && !low) { s.rest[o] *= arm; s.rest[o + 1] -= Math.abs(s.rest[o]) * 0.12; }
  });
  return s;
}

function run(name: string, seed: number, skel: (i: number) => Skeleton) {
  const { stage, length } = SCENES[name](), skels = stage.men.map((_, i) => skel(i));
  const gauge = new Gauge(new Choreographer(db, skels, seed), skels), was = stage.men.map((m) => m.act);
  while (stage.view.time < length) {
    stage.step(1 / 60);
    const poses = gauge.step(stage.view, 1 / 60, name);
    const striker = stage.men.find((m) => m.act === 'strike' && m.raider);
    stage.men.forEach((m, i) => { if (striker && m.act === 'blown' && was[i] !== 'blown') gauge.tag(striker.id, i, gauge.troupe.actors[striker.id].limb, poses); was[i] = m.act; });
  }
  return gauge;
}

const runs = Object.keys(SCENES).flatMap((name) => [run(name, 1, () => defaultSkeleton(1.8)), run(name, 2, odd)]);
const all = (f: (g: Gauge) => number[]) => runs.flatMap(f);

test('every pose is finite', () => assert.equal(runs.reduce((n, g) => n + g.bad, 0), 0));

test('planted feet do not slide', () => {
  for (const act of ['move', 'charge', 'windup', 'struggle', 'hold', 'dodge', 'strike', 'ready', 'dejected']) {
    const speeds = all((g) => g.byAct[act] ?? []);
    assert.ok(speeds.length > 50, `${act}: ${speeds.length} planted frames`);
    assert.ok(percentile(speeds, 0.95) < 0.05, `${act}: ${percentile(speeds, 0.95).toFixed(3)} m/s`);
  }
});

test('knees and elbows never bend backwards or fold through', () => {
  for (const g of runs) {
    assert.ok(g.knee[0] > -0.02 && g.knee[1] < 2.75, `knee ${g.knee}`);
    assert.ok(g.elbow[0] > -0.02 && g.elbow[1] < 2.85, `elbow ${g.elbow}`);
    assert.ok(g.wrist < 1.9, `wrist ${g.wrist}`);
  }
});

test('changing act does not pop', () => {
  assert.ok(percentile(all((g) => g.change), 0.99) < 0.9, `p99 ${percentile(all((g) => g.change), 0.99)}`);
  assert.ok(percentile(all((g) => g.jolt), 0.999) < 0.8, `p99.9 ${percentile(all((g) => g.jolt), 0.999)}`);
});

test('strikes touch and holders hold', () => {
  const touch = all((g) => g.touch), grip = all((g) => g.grip);
  assert.ok(touch.length >= 10);
  assert.ok(percentile(touch, 0.5) < 0.15 && percentile(touch, 0.95) < 0.32, `touch ${touch.map((x) => x.toFixed(2))}`);
  assert.ok(percentile(grip, 0.95) < 0.09, `grip ${percentile(grip, 0.95)}`);
});

test('nobody sinks into the mat', () => assert.ok(percentile(all((g) => g.sink), 0.999) < 0.02, `${percentile(all((g) => g.sink), 0.999)}`));

test('the same seed gives the same performance', () => {
  const pose = () => { const s = SCENES.pile().stage, c = new Choreographer(db, s.men.map(() => defaultSkeleton()), 4); let p = c.update(s.view, 1 / 60); for (let i = 0; i < 90; i++) { s.step(1 / 60); p = c.update(s.view, 1 / 60); } return Array.from(p[0].rot); };
  assert.deepEqual(pose(), pose());
});

test('a strike is never the same twice in a row', () => {
  const s = new Stage(), r = s.add(0, 0, 0, true), f = s.add(1.6, 0, Math.PI), c = new Choreographer(db, s.men.map(() => defaultSkeleton()));
  let last = '';
  for (let n = 0; n < 12; n++) {
    r.x = r.z = 0; f.x = 1.6; f.z = 0; s.begin(f, 'move'); s.strike(r, f, 'handR');
    for (let i = 0; i < 40; i++) {
      s.step(1 / 60); c.update(s.view, 1 / 60);
      if (i === 3) { const now = `${c.actors[0].clip.id}/${c.actors[0].mirror}`; assert.notEqual(now, last); last = now; }
    }
  }
});

test('fourteen athletes cost little', () => {
  const s = new Stage();
  for (let i = 0; i < 14; i++) { const m = s.add((i % 7) - 3, i < 7 ? -2 : 2, i, i === 0); m.face = null; m.mind = (o, st) => { o.stickX = Math.cos(st.view.time * 1.7 + i); o.stickZ = Math.sin(st.view.time * 2.3 + i * 2); }; }
  const skels = s.men.map((_, i) => odd(i)), g = new Gauge(new Choreographer(db, skels), skels);
  for (let i = 0; i < 900; i++) { s.step(1 / 60); g.step(s.view, 1 / 60); }
  const ms = percentile(g.cost.slice(300), 0.5);
  assert.ok(ms < 1.2, `${ms.toFixed(2)} ms`);
  assert.equal(g.bad, 0);
  assert.equal(BONE_COUNT * 4, g.troupe.actors[0].body.pose.rot.length);
});
