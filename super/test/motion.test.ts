import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BONES, BONE_COUNT } from '../src/contract.ts';
import type { Bone, Skeleton } from '../src/contract.ts';
import { Choreographer, defaultSkeleton, loadMotion } from '../src/motion/index.ts';
import { audit, rehearse } from '../tools/motion/view/audit.ts';
import { cost } from '../tools/motion/view/cost.ts';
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
  const gauge = new Gauge(new Choreographer(db, skels, seed), skels), was = stage.men.map((m) => m.act), fresh: [number, number, number][] = [];
  while (stage.view.time < length) {
    stage.step(1 / 60);
    const poses = gauge.step(stage.view, 1 / 60, name);
    const striker = stage.men.find((m) => m.act === 'strike' && m.raider);
    for (const [by, on, slot] of fresh.splice(0)) gauge.tag(by, on, gauge.troupe.actors[by].limb, poses, slot);
    stage.men.forEach((m, i) => { if (striker && m.act === 'touched' && was[i] !== 'touched') fresh.push([striker.id, i, gauge.tag(striker.id, i, gauge.troupe.actors[striker.id].limb, poses)]); was[i] = m.act; });
  }
  return gauge;
}

const runs = Object.keys(SCENES).flatMap((name) => [run(name, 1, () => defaultSkeleton(1.8)), run(name, 2, odd)]);
const all = (f: (g: Gauge) => number[]) => runs.flatMap(f);

test('every pose is finite', () => assert.equal(runs.reduce((n, g) => n + g.bad, 0), 0));

test('planted feet do not slide', () => {
  for (const act of ['move', 'touched', 'windup', 'struggle', 'hold', 'dodge', 'slide', 'strike', 'feint', 'ready', 'dejected']) {
    const speeds = all((g) => g.byAct[act] ?? []);
    assert.ok(speeds.length > 30, `${act}: ${speeds.length} planted frames`);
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
  assert.ok(percentile(touch, 0.5) < 0.17 && percentile(touch, 0.95) < 0.32, `touch ${touch.map((x) => x.toFixed(2))}`);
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
  const c = cost();
  assert.ok(c.median < 1 && c.p95 < 2, `${c.median.toFixed(2)} ms, p95 ${c.p95.toFixed(2)}`);
  assert.equal(BONE_COUNT * 4, runs[0].troupe.actors[0].body.pose.rot.length);
});

const real = await audit(Array.from({ length: 12 }, (_, i) => i + 1)), staged = rehearse([1, 2, 3, 4, 5, 6]);
const under = (what: string, list: readonly number[] | undefined, q: number, most: number) => {
  assert.ok(list && list.length > 30, `${what}: ${list?.length ?? 0} samples`);
  const v = percentile(list as number[], q);
  assert.ok(v < most, `${what}: p${q * 100} ${v.toFixed(3)}, at most ${most}`);
};

/** One slip in one raid is a twentieth of a short list, so a short one is held to less. */
test('feet on the mat stay put in every act', () => {
  const most: Record<string, number> = { rise: 0.4, pinned: 0.35, down: 0.3 };
  for (const a of [real, staged]) for (const [act, list] of Object.entries(a.skate)) if (list.length > 30) under(`skate ${act}`, list, list.length > 100 ? 0.95 : 0.85, most[act] ?? 0.05);
});

test('real raids: no joint turns faster than a smear frame can carry', () => {
  for (const [act, list] of Object.entries(real.spin)) if (list.length > 300) under(`spin ${act}`, list, 0.995, 85);
});

test('real raids: a pile is bodies round a body', () => {
  for (const [who, list] of Object.entries(real.pile)) if (list.length > 200) under(who, list, 0.95, 0.15);
});

test('real raids: limbs stay out of their own body', () => {
  for (const a of [real, staged]) for (const [act, list] of Object.entries(a.self)) if (list.length > 300) under(`self ${act}`, list, 0.95, act === 'strike' || act === 'struggle' || act === 'whiff' || act === 'dodge' ? 0.1 : 0.07);
});

test('real raids: near the enemy nobody stands up or stands still', () => {
  under('raider height', real.tall.raider, 0.5, 0.82);
  under('raider height', real.tall.raider, 0.95, 0.93);
  under('defender height', real.tall.defender, 0.95, 0.88);
  for (const who of ['raider', 'defender']) assert.ok(percentile(real.life[who], 0.1) > 0.3, `${who} hands ${percentile(real.life[who], 0.1)} m/s`);
});

test('partners hold hands', () => under('wrist to wrist', real.clasp, 0.95, 0.2));

test('palms rest on the man they hold', () => {
  for (const a of [real, staged]) for (const [style, list] of Object.entries(a.palm)) if (list.length > 200) under(`palm ${style}`, list, 0.95, 0.07);
});

test('nobody walks through anybody', () => { for (const a of [real, staged]) for (const [who, list] of Object.entries(a.bump)) under(`bump ${who}`, list, 0.95, 0.16); });

/** Joint heights and places of the raider at the most telling frame of a scene. */
function moment(name: string, best: (at: (b: Bone) => number, stage: Stage) => number) {
  const { stage, length } = SCENES[name](), c = new Choreographer(db, stage.men.map(() => defaultSkeleton(1.8)), 1);
  let most = -Infinity;
  while (stage.view.time < length) { stage.step(1 / 60); const w = c.update(stage.view, 1 / 60)[0].world; most = Math.max(most, best((b) => w[at[b] * 3 + 1], stage)); }
  return most;
}

test('each move has its shape', () => {
  assert.ok(moment('dubki', (y, s) => (s.men[0].act === 'slide' ? -y('head') : -9)) > -1.05, 'dubki passes under joined hands');
  assert.ok(moment('hop', (y, s) => (s.men[0].act === 'leap' ? Math.min(y('toeL'), y('toeR')) : 0)) > 0.4, 'both feet clear a diving man');
  assert.ok(moment('bonus', (y) => Math.abs(y('toeL') - y('toeR'))) > 0.22, 'one foot is down and one in the air');
  assert.ok(moment('toe', (y, s) => (s.men[0].act === 'strike' ? -y('hips') : -9)) > -0.72, 'the standing leg bends for a toe touch');
});

test('acts have variety', () => {
  const least: Record<string, number> = { strike: 14, blown: 4, celebrate: 4, dejected: 5 };
  for (const [act, n] of Object.entries(least)) assert.ok(new Set(db.byAct.get(act)!.map((c) => c.id)).size >= n, `${act}: ${db.byAct.get(act)!.length}`);
});
