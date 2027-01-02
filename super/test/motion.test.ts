import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Manifest } from '../src/athlete/kit.ts';
import { BONES, BONE_COUNT } from '../src/contract.ts';
import type { Bone, Skeleton } from '../src/contract.ts';
import { Choreographer, defaultSkeleton, loadMotion } from '../src/motion/index.ts';
import { Body } from '../src/motion/body.ts';
import { J, JOINTS } from '../src/motion/db.ts';
import { wrap } from '../src/motion/math.ts';
import { audit } from '../tools/motion/view/audit.ts';
import { Gauge, odd, percentile } from '../tools/motion/view/gauge.ts';
import { SCENES } from '../tools/motion/view/scenes.ts';
import { Stage } from '../tools/motion/view/stage.ts';

registerHooks({ resolve: (s, context, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, context) });
const { girthOf, readLod } = await import('../src/athlete/kit.ts');

const read = (at: string): ArrayBuffer => { const f = readFileSync(new URL(at, import.meta.url)); return f.buffer.slice(f.byteOffset, f.byteOffset + f.length) as ArrayBuffer; };
const db = loadMotion(read('../assets/motion.bin'));
const manifest = JSON.parse(readFileSync(new URL('../assets/athletes/athletes.json', import.meta.url), 'utf8')) as Manifest, bin = read('../assets/athletes/athletes.bin');
const roster: readonly Skeleton[] = manifest.builds.map((b, i) => ({ rest: new Float32Array(b.rest), height: b.height, girth: girthOf(manifest, i, readLod(bin, manifest, i, 1)) }));
const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;

function run(name: string, seed: number, skel: (i: number) => Skeleton) {
  const { stage, length } = SCENES[name](), skels = stage.men.map((_, i) => skel(i));
  const gauge = new Gauge(new Choreographer(db, skels, seed), skels), was = new Set<number>(), fresh: [number, number, number][] = [];
  while (stage.view.time < length) {
    stage.step(1 / 60);
    const poses = gauge.step(stage.view, 1 / 60, name);
    const striker = stage.men.find((m) => m.act === 'strike' && m.raider);
    for (const [by, on, slot] of fresh.splice(0)) gauge.tag(by, on, gauge.troupe.actors[by].limb, poses, slot);
    stage.men.forEach((m, i) => { if (!m.touched || was.has(i)) return; was.add(i); if (striker) fresh.push([striker.id, i, gauge.tag(striker.id, i, gauge.troupe.actors[striker.id].limb, poses)]); });
  }
  return gauge;
}

const runs = Object.keys(SCENES).flatMap((name) => [run(name, 1, () => defaultSkeleton(1.8)), run(name, 2, odd), run(name, 3, (i) => roster[i % roster.length])]);
const all = (f: (g: Gauge) => number[]) => runs.flatMap(f);

test('no foot skips ahead in a running clip', () => {
  const b = new Body(db, defaultSkeleton(1.8)), rot = new Float64Array(JOINTS * 4);
  const step = (at: number, f: number, j: number) => { rot.set(db.rot.subarray((at + f) * JOINTS * 4, (at + f + 1) * JOINTS * 4)); b.fk(rot, 0, 0, 0); return [0, 1, 2].map((k) => b.p[j * 3 + k]); };
  for (const c of db.clips) for (const j of c.act === 'loco' ? [J.toeL, J.toeR] : []) {
    const at = Array.from({ length: c.n }, (_, f) => step(c.at, f, j));
    for (let f = 2; f < c.n - 1; f++) {
      const skip = Math.hypot(...[0, 1, 2].map((k) => (3 * (at[f][k] - at[f - 1][k]) - (at[f + 1][k] - at[f - 2][k])) / 2));
      assert.ok(skip < 0.3, `${c.take} frame ${f}: ${skip.toFixed(2)} m`);
    }
  }
});

test('nobody spins on his belly in a floor clip', () => {
  const b = new Body(db, defaultSkeleton(1.8)), rot = new Float64Array(JOINTS * 4), hips = new Float64Array(3);
  for (const c of db.clips) if (c.act === 'whiff' && c.style === 'flat') {
    const lies = Array.from({ length: c.n }, (_, f) => {
      db.sample(c, f, 0, rot, hips);
      b.fk(rot, 0, 0, 0);
      const x = b.p[J.head * 3], y = b.p[J.head * 3 + 1], z = b.p[J.head * 3 + 2];
      return hips[1] < 0.4 && Math.abs(y) < Math.hypot(x, z) ? Math.atan2(x, z) : NaN;
    });
    for (let f = 5; f < c.n; f++) {
      const turn = Math.abs(Math.atan2(Math.sin(lies[f] - lies[f - 5]), Math.cos(lies[f] - lies[f - 5])));
      assert.ok(!(turn > 0.4), `${c.take} frame ${f}: ${turn.toFixed(2)} rad`);
    }
  }
});

test('every pose is finite', () => assert.equal(runs.reduce((n, g) => n + g.bad, 0), 0));

test('planted feet do not slide', () => {
  for (const act of ['move', 'feint', 'windup', 'struggle', 'hold', 'dodge', 'strike', 'ready', 'dejected']) {
    const speeds = all((g) => g.byAct[act] ?? []);
    assert.ok(speeds.length > 20, `${act}: ${speeds.length} planted frames`);
    assert.ok(percentile(speeds, 0.95) < (act === 'dejected' ? 0.06 : 0.05), `${act}: ${percentile(speeds, 0.95).toFixed(3)} m/s`);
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
  assert.ok(percentile(touch, 0.5) < 0.17 && percentile(touch, 0.95) < 0.32, `touch ${touch.map((x) => x.toFixed(4))}`);
  assert.ok(percentile(grip, 0.5) < 0.03 && percentile(grip, 0.95) < 0.13, `grip ${percentile(grip, 0.95)}`);
});

test('nobody sinks into the mat', () => {
  const deepest = runs.flatMap((g) => g.worst).filter((w) => w.what.startsWith('sink')).sort((a, b) => b.size - a.size).slice(0, 6).map((w) => `${w.size.toFixed(3)} ${w.what}`);
  assert.ok(percentile(all((g) => g.sink), 0.999) < 0.02, deepest.join('; '));
});

test('the same seed gives the same performance', () => {
  const pose = () => { const s = SCENES.pile().stage, c = new Choreographer(db, s.men.map(() => defaultSkeleton()), 4); let p = c.update(s.view, 1 / 60); for (let i = 0; i < 90; i++) { s.step(1 / 60); p = c.update(s.view, 1 / 60); } return Array.from(p[0].rot); };
  assert.deepEqual(pose(), pose());
});

test('a new raid starts on fresh feet, not in the last pose', () => {
  const pose = (before: boolean) => {
    const s = SCENES.pile().stage, c = new Choreographer(db, s.men.map(() => defaultSkeleton()), 4);
    for (let i = 0; before && i < 100; i++) { s.step(1 / 60); c.update(s.view, 1 / 60); }
    s.view.phase = 'intro';
    for (const m of s.men) { m.vx = m.vz = m.x = m.z = 0; s.begin(m, 'ready'); }
    return c.update(s.view, 1 / 60)[0].world[at.head * 3 + 1];
  };
  assert.ok(Math.abs(pose(true) - pose(false)) < 0.12, `${pose(true)} then ${pose(false)}`);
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

test('a raider who dodges at a run comes down on a foot', () => {
  for (let way = 0; way < 8; way++) {
    const s = new Stage(), r = s.add(0, 0, 0, true), c = new Choreographer(db, [defaultSkeleton()], way), a = (way * Math.PI) / 4, floats: number[] = [0];
    r.stickX = 1;
    for (let i = 0; i < 90; i++) {
      if (i === 50) { r.stickX = Math.cos(a); r.stickZ = Math.sin(a); s.evade(r, 'dodge', r.stickX, r.stickZ); }
      s.step(1 / 60);
      const w = c.update(s.view, 1 / 60)[0].world, low = Math.min(w[at.toeL * 3 + 1], w[at.toeR * 3 + 1]);
      if (i >= 50 && i < 80) floats.push(low > 0.075 ? floats.at(-1)! + 1 : 0);
    }
    assert.ok(Math.max(...floats) <= 9, `${way * 45} degrees: ${Math.max(...floats)} pictures without a foot on the mat`);
  }
});

test('a leap is one arc', () => {
  for (let seed = 0; seed < 4; seed++) {
    const s = new Stage(), r = s.add(0, 0, 0, true), c = new Choreographer(db, [defaultSkeleton()], seed), hips: number[] = [];
    r.stickX = 1;
    for (let i = 0; i < 100; i++) {
      if (i === 40) s.evade(r, 'leap', 1, 0);
      s.step(1 / 60);
      const w = c.update(s.view, 1 / 60)[0].world;
      if (r.act === 'leap') hips.push(w[at.hips * 3 + 1]);
    }
    const top = hips.indexOf(Math.max(...hips)), falls = hips.slice(top);
    assert.ok(hips.length > 20 && hips[top] > 1.1, `he only gets up to ${hips[top]?.toFixed(2)} m`);
    hips.slice(1, top + 1).forEach((y, i) => { assert.ok(y - hips[i]! < 0.11, `his hips jump up ${(y - hips[i]!).toFixed(2)} m in a picture`); });
    falls.reduce((low, y) => { assert.ok(y < low + 0.03, `he rises again by ${(y - low).toFixed(2)} m on the way down`); return Math.min(low, y); });
  }
});

test('a man brought down past the line falls on his hands', () => {
  for (let seed = 0; seed < 4; seed++) {
    const s = new Stage(), r = s.add(-1.6, 0, -Math.PI / 2, true), h = s.add(-0.9, 0.1, -Math.PI / 2), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), seed);
    r.mind = h.mind = null;
    s.begin(r, 'struggle'); s.begin(h, 'hold');
    let w = c.update(s.view, 1 / 60)[0].world;
    for (let i = 0; i < 90; i++) { s.step(1 / 60); s.view.low = Math.min(1, i / 60); w = c.update(s.view, 1 / 60)[0].world; }
    for (const hand of [at.handL, at.handR]) {
      assert.ok(w[hand * 3 + 1] < 0.25, `a hand is ${w[hand * 3 + 1].toFixed(2)} m up`);
      assert.ok(w[at.hips * 3] - w[hand * 3] > 0.2, `a hand is ${(w[at.hips * 3] - w[hand * 3]).toFixed(2)} m ahead of his hips`);
    }
  }
});

test('a raider who bursts out from under a pile throws the men off with his arms', () => {
  for (let seed = 0; seed < 6; seed++) {
    const s = new Stage(), r = s.add(0, 0, 0, true), men = [0, 2, 4].map((a) => s.add(0.7 * Math.cos(a), 0.7 * Math.sin(a), a + Math.PI)), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), seed);
    for (const m of [r, ...men]) { m.mind = null; m.tackle = 'waist'; s.begin(m, m === r ? 'struggle' : 'hold'); }
    let high = 0, wide = 0;
    for (let i = 0; i < 105; i++) {
      if (i === 90) s.release(r, 1);
      s.step(1 / 60);
      s.view.low = i < 90 ? Math.min(1, i / 60) : 1;
      c.update(s.view, 1 / 60);
      const p = c.actors[r.id].body.p, [l, q] = [J.handL * 3, J.handR * 3];
      if (i >= 90) { high = Math.max(high, (p[l + 1] + p[q + 1]) / 2); wide = Math.max(wide, Math.hypot(p[l] - p[q], p[l + 2] - p[q + 2])); }
    }
    assert.ok(high > 0.6 && wide > 1.1, `hands ${high.toFixed(2)} m high, ${wide.toFixed(2)} m apart, seed ${seed}`);
  }
});

test('a man thrown off a raider onto his back does not hang by his hips', () => {
  const tips: number[] = [];
  for (let seed = 0; seed < 6; seed++) {
    const s = new Stage(), r = s.add(0, 0, 0, true), men = Array.from({ length: 6 }, (_, i) => s.add(0.7 * Math.cos(i), 0.7 * Math.sin(i), i + Math.PI)), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), seed);
    for (const [i, m] of [r, ...men].entries()) { m.mind = null; m.tackle = (['waist', 'thigh', 'ankle', 'dash'] as const)[(i + seed) % 4]; s.begin(m, m === r ? 'struggle' : 'hold'); }
    for (let i = 0; i < 100; i++) {
      if (i === 40) { s.begin(r, 'burst', 0.24); for (const [k, m] of men.entries()) { m.vx = 3 * Math.cos(k); m.vz = 3 * Math.sin(k); s.begin(m, 'rise', 1.1); } }
      s.step(1 / 60);
      s.view.low = i < 40 ? Math.min(0.4, i / 30) : 0;
      c.update(s.view, 1 / 60).forEach(({ world: w }, k) => { if (k && i > 60 && c.actors[k].clip.lie === 'supine') tips.push(w[at.hips * 3 + 1] - w[at.chest * 3 + 1]); });
    }
  }
  assert.ok(tips.length > 200, `${tips.length} looks`);
  assert.ok(Math.max(...tips) < 0.02, `his hips are ${Math.max(...tips).toFixed(3)} m over his chest`);
});

test('a tackle bends the raider at once, also in slow motion', () => {
  for (const tackle of ['ankle', 'thigh', 'waist', 'block'] as const) {
    let turned = 0;
    for (let seed = 0; seed < 6; seed++) {
      const s = new Stage(), r = s.add(0, 0, Math.PI / 2, true), h = s.add(0.6, 0, -Math.PI / 2), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), seed), ways: number[][] = [];
      r.mind = h.mind = null;
      for (let i = 0; i < 43; i++) {
        if (i === 40) { h.tackle = tackle; h.dirX = -1; h.dirZ = 0; s.begin(r, 'struggle'); s.begin(h, 'hold'); }
        s.step((i < 40 ? 1 : 0.04) / 60);
        c.update(s.view, 1 / 60);
        const { p } = c.actors[0].body, d = [0, 1, 2].map((k) => p[J.chest * 3 + k] - p[k]), l = Math.hypot(...d);
        if (i > 38) ways.push(d.map((v) => v / l));
      }
      turned += Math.max(...ways.map((v) => Math.acos(Math.min(1, v[0] * ways[0][0] + v[1] * ways[0][1] + v[2] * ways[0][2])))) * 30 / Math.PI;
    }
    assert.ok(turned > 14, `${tackle}: his trunk turns ${turned.toFixed(1)} degrees in three pictures`);
  }
});

test('a man clipped by a leap is knocked aside', () => {
  const moves = (z: number) => {
    const s = new Stage(), r = s.add(0, 0, Math.PI / 2, true), f = s.add(1.6, z, -Math.PI / 2), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), 4), path: number[] = [];
    r.mind = f.mind = null;
    for (let i = 0; i < 80; i++) { if (i === 30) s.evade(r, 'leap', 1, 0); s.step(1 / 60); const w = c.update(s.view, 1 / 60)[1].world; if (i > 30) path.push(w[at.chest * 3 + 2]); }
    return Math.max(...path.map((v) => (v - path[0]) * Math.sign(z)));
  };
  assert.ok(moves(0.3) > 0.35, `his chest moved ${moves(0.3).toFixed(2)} m`);
  assert.ok(moves(1.5) < 0.15, `a man he never reached moved ${moves(1.5).toFixed(2)} m`);
});

test('a lunging tackler drives a knee through in front of him', () => {
  const s = new Stage(), r = s.add(0, 0, Math.PI / 2, true), f = s.add(3, 0, -Math.PI / 2), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), 4), split: number[] = [];
  r.mind = f.mind = null;
  for (let i = 0; i < 60; i++) {
    if (i === 20) s.windup(f, 'dash', r);
    s.step(1 / 60);
    const w = c.update(s.view, 1 / 60)[1].world;
    if (f.act === 'tackle' && f.actTime > 0.06) split.push(Math.abs(w[at.toeL * 3] - w[at.toeR * 3]));
  }
  assert.ok(split.length > 4 && percentile(split, 0.5) > 0.45, `feet ${percentile(split, 0.5)?.toFixed(2)} m apart over ${split.length} pictures`);
});

test('a touch is felt by the man it lands on', () => {
  const head = (touched: boolean) => {
    const s = new Stage(), f = (s.add(0, 0, Math.PI / 2, true), s.add(1.1, 0, -Math.PI / 2)), c = new Choreographer(db, s.men.map(() => defaultSkeleton()), 4), path: number[] = [];
    f.mind = null;
    for (let i = 0; i < 60; i++) { if (i === 30) f.touched = touched; s.step(1 / 60); const w = c.update(s.view, 1 / 60)[1].world; if (i > 30) path.push(w[at.head * 3], w[at.head * 3 + 2]); }
    return path;
  };
  const calm = head(false), most = Math.max(...head(true).map((x, i) => Math.abs(x - calm[i])));
  assert.ok(most > 0.06 && most < 0.4, `his head moved ${most.toFixed(3)} m`);
});

const real = await audit([1, 2, 3, 4, 5, 6, 7, 8, 9]);
const under = (what: string, list: readonly number[] | undefined, q: number, most: number, least = 30) => {
  assert.ok(list && list.length > least, `${what}: ${list?.length ?? 0} samples`);
  const v = percentile(list as number[], q);
  assert.ok(v < most, `${what}: p${q * 100} ${v.toFixed(3)}, at most ${most}`);
};

test('real raids: feet on the mat stay put in every act', () => {
  const most: Record<string, number> = { move: 0.02, run: 0.3, hold: 0.05, struggle: 0.05, entry: 1.5, tackle: 0.3, strike: 0.25, dodge: 0.05, celebrate: 0.05, dejected: 0.05, watch: 0.03, pinned: 0.6, windup: 0.7 };
  for (const [act, v] of Object.entries(most)) { const brief = act === 'tackle' || act === 'strike' || act === 'run' || act === 'entry'; under(`skate ${act}`, real.skate[act], brief ? 0.9 : 0.95, v, brief ? 10 : 30); }
});

test('real raids: no shoe goes through the mat', () => {
  for (const [act, list] of Object.entries(real.sunk)) under(`metres a shoe is in the mat in ${act}`, list, 0.99, 0.03, 0);
});

test('real raids: nobody hangs in the air', () => {
  for (const [who, list] of Object.entries(real.aloft)) under(`seconds a ${who} is off the mat`, list, 1, 0.25);
});

test('real raids: a raider who cuts away does it off a foot that stands still', () => {
  under('slower foot in a dodge', real.skate.cut, 0.75, 0.1);
});

test('real raids: nobody on his feet has a hunched back', () => {
  for (const [act, list] of Object.entries(real.round)) if (act !== 'feint') under(`degrees the back is rounded in ${act}`, list, 0.99, 18);
});

test('real raids: men take whole steps and finish their moves', () => {
  const most = { stand: { clips: 1.2, steps: 3.5, air: 0.2 }, walk: { clips: 2.6, steps: 4.8, air: 0.28 }, run: { clips: 4, steps: 6.8, air: 0.62 } };
  for (const [pace, limit] of Object.entries(most)) {
    const g = real.gait[pace];
    assert.ok(g.time > 60, `${pace}: ${g.time} s`);
    for (const k of ['clips', 'steps', 'air'] as const) assert.ok(g[k] / g.time < limit[k], `${pace}: ${k} ${(g[k] / g.time).toFixed(2)} a second, at most ${limit[k]}`);
  }
});

test('real raids: arms do not tremble', () => {
  for (const [act, list] of Object.entries(real.tremble)) {
    if (act === 'stagger' || act === 'whiff') continue;
    const share = list.reduce((a, x) => a + x, 0) / list.length;
    if (list.length > 300) assert.ok(share < (act === 'strike' ? 0.1 : act === 'hold' || act === 'feint' ? 0.02 : 0.01), `${act}: ${(share * 100).toFixed(2)}% of pictures`);
  }
});

test('real raids: no hand, foot or head jumps from one picture to the next', () => {
  for (const [end, most] of Object.entries({ head: 0.15, hand: 0.21, foot: 0.26 })) under(`${end} jumps`, real.jolt[end], 0.999, most, 100000);
});

test('real raids: no joint turns faster than a smear frame can carry', () => {
  for (const [act, list] of Object.entries(real.spin)) if (list.length > 300) under(`spin ${act}`, list, 0.995, 85);
});

test('real raids: every joint bends the way it did in the capture', () => {
  for (const joint of ['spine', 'neck', 'shoulder', 'wrist', 'hip', 'ankle']) under(`${joint} degrees`, real.bent[joint], joint === 'hip' ? 0.995 : 0.999, joint === 'wrist' ? 18 : 25);
});

test('real raids: no arm or leg ever bends the wrong way', () => {
  for (const joint of ['shoulder', 'elbow', 'hip', 'knee']) under(`${joint} degrees past what a body allows`, real.broken[joint], 1, 5);
  under('metres a holder reaches behind his shoulder', real.behind.hold, 0.99, 0.05);
});

test('real raids: a pile is bodies round a body', () => {
  for (const [who, list] of Object.entries(real.pile)) if (list.length > 200) under(who, list, 0.95, 0.155);
});

/** Share of the time that a forearm may be deep in a floored man's trunk. */
const PIERCED = 0.2;
test('real raids: arms lie on a floored man and not through him', () => {
  for (const [grip, list] of Object.entries(real.pierced)) {
    const through = list.filter((d) => d < 0.07).length / list.length;
    assert.ok(list.length > 300 && through <= PIERCED, `${grip}: ${(through * 100).toFixed(1)}% of ${list.length} forearms, at most ${PIERCED * 100}%`);
  }
});

test('real raids: heads stay on necks and beaten men stand on their legs', () => {
  for (const [name, most] of Object.entries({ 'watch side': 8, 'watch forward': 17, 'dejected side': 10, 'dejected forward': 36, 'celebrate side': 13, 'celebrate back': 28, 'move side': 12, 'move back': 32, 'ready back': 32, 'others side': 24 })) under(name, real.neck[name], 0.99, most);
  under('beaten knee', real.stance['dejected knee'], 0.75, 60);
});

test('real raids: men who run into each other stay out of each other', () => {
  under('foes', real.bump.foes, 0.95, 0.17);
  const deep = (real.bump.mates!.filter((d) => d > 0.12).length / real.ticks) * 1000;
  assert.ok(deep < 3.6, `mates deep in each other ${deep.toFixed(2)} times in a thousand ticks`);
  under('deepest between mates after the raid', real.after['deepest between mates'], 0.98, 0.1);
});

test('real raids: limbs stay out of their own body', () => {
  for (const [act, list] of Object.entries(real.self)) if (list.length > 300) under(`self ${act}`, list, 0.95, act === 'strike' || act === 'windup' ? 0.11 : act === 'struggle' || act === 'stagger' || act === 'whiff' || act === 'dodge' || act === 'feint' ? 0.1 : 0.07);
});

test('real raids: near the enemy nobody stands up or stands still', () => {
  under('raider height', real.tall.raider, 0.5, 0.82);
  under('raider height', real.tall.raider, 0.95, 0.93);
  under('defender height', real.tall.defender, 0.95, 0.88);
  for (const who of ['raider', 'defender']) assert.ok(percentile(real.life[who], 0.1) > 0.3, `${who} hands ${percentile(real.life[who], 0.1)} m/s`);
});

test('real raids: nobody is ever knocked off his feet', () => {
  assert.deepEqual(real.fly, {});
});

test('a held man never has his fingers on the line without being home', async () => {
  const close = await audit([2, 5], ['robot'], 520);
  assert.ok(percentile(close.past.struggle, 1) > -0.5, 'nobody was caught near the line');
  under('fingers past the line', close.past.struggle, 1, -0.05);
});

test('real raids: nobody twists a leg as he gets up', () => under('hip degrees', real.bent['rising hip'], 0.99, 25));

test('real raids: a beaten man stays where he was beaten', () => under('metres his hips have gone', real.beaten, 0.9, 0.3));

test('real raids: a fight on the mat comes in heaves, with rests between them', () => {
  const { heave, between } = real.fights;
  assert.ok(heave.length > 100 && between.length > 100, `${heave.length} looks at a heave, ${between.length} between`);
  const share = percentile(between, 0.5) / percentile(heave, 0.5);
  assert.ok(share < 0.9, `between heaves they move ${share.toFixed(2)} times as fast`);
});

test('two men who cheer a catch turn in to each other', () => {
  for (const [yaw, other] of [[0, 0], [1.5, -1.5], [-1.5, 2.6]]) {
    const s = new Stage(), caught = s.add(0, 3, 0, true), men = [s.add(0, 0, yaw), s.add(1.2, 0, other)], c = new Choreographer(db, s.men.map(() => defaultSkeleton(1.8)), 1);
    s.view.phase = 'result'; s.begin(caught, 'pinned');
    for (const m of men) { m.mind = null; s.begin(m, 'celebrate'); }
    while (s.view.time < 1.4) { s.step(1 / 60); c.update(s.view, 1 / 60); }
    for (const [i, m] of men.entries()) {
      const a = c.actors[m.id], o = c.actors[men[1 - i].id], off = Math.abs(wrap(Math.atan2(o.x - a.x, o.z - a.z) - a.theta)) * 180 / Math.PI;
      assert.ok(off < 35, `he looks ${off.toFixed(0)} degrees past the other man`);
    }
  }
});

test('a raider who got home never claps for himself', () => {
  for (let seed = 0; seed < 80; seed++) {
    const temper = (['locked', 'serious', 'loose', 'joker'] as const)[seed % 4];
    const s = new Stage(), r = s.add(0, 0, 0, true), c = new Choreographer(db, [{ ...defaultSkeleton(1.8), temper }], seed);
    s.view.phase = 'result'; r.mind = null; s.begin(r, 'celebrate');
    for (let i = 0; i < 20; i++) {
      s.step(1 / 60); c.update(s.view, 1 / 60);
      const { clip } = c.actors[r.id];
      assert.ok(clip.act !== 'celebrate' || clip.style !== 'clap', `${temper}, seed ${seed}, ${i} frames in`);
    }
  }
});

test('beaten men leave a raider who got home some floor', () => {
  for (const turn of [0, 1, 2, 3]) {
    const s = new Stage(), r = s.add(0, 0, 0, true), foe = s.add(0.5 * Math.cos(turn * 1.57), 0.5 * Math.sin(turn * 1.57), Math.PI), skels = s.men.map(() => defaultSkeleton(1.8)), troupe = new Choreographer(db, skels, turn);
    s.view.phase = 'result';
    while (s.view.time < 1.5) { s.step(1 / 60); troupe.update(s.view, 1 / 60); }
    const a = troupe.actors[r.id].body.p, b = troupe.actors[foe.id].body.p, far = Math.hypot(a[0] - b[0], a[2] - b[2]);
    assert.ok(far > 1, `${far.toFixed(2)} m from him, side ${turn}, ${r.act} and ${foe.act}`);
  }
});

test('real raids: the men on a beaten man come to rest', () => under('metres a second their hips move', real.rests, 0.5, 0.45));

test('real raids: a man under a pile lies on the mat', () => {
  for (const [act, list] of Object.entries(real.piled)) under(`${act} hips`, list, 0.9, act === 'pinned' ? 0.26 : 0.3);
});

test('real raids: whoever holds a man down lies on the mat himself', () => {
  for (const [tackle, list] of Object.entries(real.hung)) under(`${tackle} hips`, list, 0.5, 0.17);
});

test('real raids: whoever kneels over him has a knee on the mat and his hips over it', () => {
  assert.ok(real.knelt.hips.length > 100, `${real.knelt.hips.length} looks`);
  under('hips', real.knelt.hips, 0.95, 0.6);
  assert.ok(percentile(real.knelt.hips, 0.1) > 0.3, `hips at ${percentile(real.knelt.hips, 0.1)}`);
  under('lower knee', real.knelt.knee, 0.95, 0.18);
});

test('real raids: whoever has him by the shoulders does not sit on his head', () => {
  assert.ok(real.covers.high.length > 100, `${real.covers.high.length} looks`);
  assert.ok(percentile(real.covers.high, 0.1) > 0.2, `hips ${percentile(real.covers.high, 0.1)} m from his head`);
});

test('a man on the side puts his hands to his head for a moment, then calls to his team', () => {
  for (const seed of [1, 2, 3, 4]) {
    const s = new Stage(), r = s.add(0, 0, 0, true), h = s.add(0.6, 0, -Math.PI / 2), m = s.add(4, 0, -Math.PI / 2), c = new Choreographer(db, s.men.map((_, i) => roster[(i + seed) % roster.length]), seed), spells: number[] = [];
    r.act = 'struggle'; h.act = 'hold'; m.act = 'bench'; m.onMat = false;
    for (let t = 0, run = 0; t < 400; t++) {
      s.step(1 / 60); Object.assign(s.view, { struggle: 0.95 }); r.act = 'struggle'; m.act = 'bench'; c.update(s.view, 1 / 60);
      const w = c.actors[m.id].body.pose.world, up = Math.min(w[at.handL * 3 + 1], w[at.handR * 3 + 1]) > w[at.head * 3 + 1] + 0.05;
      run = up ? run + 1 / 60 : 0;
      spells.push(run);
    }
    const longest = Math.max(...spells);
    assert.ok(longest > 0.4 && longest < 1.8, `seed ${seed}: ${longest.toFixed(2)} s`);
  }
});

test('real raids: whoever lets go of him gets up from where he is, and his knees do not snap across', () => {
  assert.ok(real.freed.hips.length > 100, `${real.freed.hips.length} looks`);
  under('metres his hips move as he lets go', real.freed.hips, 1, 0.06);
  under('metres a knee moves in a picture', real.freed.knee, 0.999, 0.32);
});

test('real raids: no hand goes through the mat', () => {
  for (const [who, list] of Object.entries(real.buried)) under(`${who}, metres under`, list, 0.9999, 0.03);
});

test('real raids: no joint jumps out and back between two pictures', () => {
  for (const [act, list] of Object.entries(real.snapped)) under(`${act}, metres out and back`, list, 0.999, 0.2);
});

test('real raids: nobody dives head down', () => {
  for (const [act, list] of Object.entries(real.dived)) under(`${act} hips over head`, list, 1, 0.3);
});

test('real raids: linked men have hold of each other', () => {
  under('metres from hand to hand', real.hands.linked, 0.8, 0.16);
});

test('real raids: the raider\'s team mates stand easy, look at him and do not all stand alike', () => {
  assert.ok(percentile(real.wait.height, 0.5) > 0.9, `${percentile(real.wait.height, 0.5)} of standing height`);
  under('degrees from the raider', real.wait.look, 0.95, 15);
  under('share in the commonest pose', real.wait.alike, 0.5, 0.6);
});

test('acts have variety', () => {
  const least: Record<string, number> = { strike: 20, blown: 7, celebrate: 6, dejected: 5 };
  for (const [act, n] of Object.entries(least)) assert.ok(new Set(db.byAct.get(act)!.map((c) => c.id)).size >= n, `${act}: ${db.byAct.get(act)!.length}`);
});
