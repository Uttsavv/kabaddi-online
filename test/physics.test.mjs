import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Physics, makeBody, place, GRAV } from '../raid/src/physics.js';
import { SPEC } from '../raid/src/cfg.js';

const P = Object.fromEntries(Object.entries(SPEC.Physics).map(([k, v]) => [k, v[0]]));
const body = (x, z, o = {}) => makeBody({ x, z, team: o.team ?? 0 }, { mass: 80, grip: 1000, ...o });
const run = (w, bodies, s, each) => { for (let i = 0; i < Math.round(s * 60); i++) { each?.(i); w.step(bodies, 1 / 60); } };
const momentum = (bs) => bs.reduce((m, p) => [m[0] + p.m * p.vx, m[1] + p.m * p.vz], [0, 0]);

test('legs can only accelerate as hard as the mat grips', () => {
  const w = new Physics(P), a = body(0, 0);
  a.wx = 9; a.effort = 1;
  run(w, [a], 0.25);
  const top = Math.min(P.muFoot, P.leanMax) * GRAV * 0.25;
  assert.ok(a.vx <= top + 1e-6, `${a.vx} > ${top}`);
  assert.ok(a.vx > 0.6 * P.muSlide * GRAV * 0.25, `${a.vx} barely moved`);
});

test('a collision conserves momentum and pushes the lighter body further', () => {
  const w = new Physics(P), a = body(0, 0, { mass: 95 }), b = body(0.5, 0, { mass: 65 });
  a.vx = 4; a.ux = 4; a.wx = 4; b.wx = 0;
  // no legs for one step: only the contact acts
  const ta = a.tau, before = momentum([a, b]);
  a.mode = b.mode = 'lying'; P.muBody = 0;
  w.step([a, b], 1 / 60);
  const after = momentum([a, b]);
  P.muBody = SPEC.Physics.muBody[0]; a.tau = ta;
  assert.ok(Math.abs(after[0] - before[0]) < 1e-6 && Math.abs(after[1] - before[1]) < 1e-6, `${before} → ${after}`);
  assert.ok(b.vx > a.vx, 'the light body leaves faster');
  assert.ok(w.events.some((e) => e.type === 'hit'));
});

test('a rope grip pulls both bodies, equal and opposite, and tears past its strength', () => {
  const w = new Physics(P), a = body(0, 0), b = body(0.7, 0);
  const g = w.grab(a, b, 'waist', { max: 600 });
  assert.ok(g, 'grab within reach of a standing body');
  b.wx = 6; b.effort = 1.2; a.wx = -2; a.effort = 1;
  let peak = 0;
  run(w, [a, b], 1.5, () => { peak = Math.max(peak, g.load); });
  assert.ok(peak > 0, 'the grip carried load');
  assert.ok(peak <= 600 + 1e-6, `load ${peak} beyond the grip`);
  assert.equal(g.on, false, 'a 600 N grip cannot hold an 80 kg sprinter');
  const strong = w.grab(a, b, 'waist', { max: 5000, len: Math.hypot(b.x - a.x, b.z - a.z) + 0.01 });
  if (strong) { run(w, [a, b], 0.6); assert.equal(strong.on, true, 'a 5 kN grip holds'); }
});

test('an ankle hold pins the feet and a driving raider topples forward', () => {
  const w = new Physics(P), raider = body(0, 0, { team: 1 }), holder = body(-0.5, 0);
  holder.mode = 'lying';
  const g = w.grab(holder, raider, 'ankle', { max: 4000 });
  assert.ok(g);
  raider.wx = 5; raider.effort = 1;
  run(w, [raider, holder], 1.5);
  const fell = w.events.find((e) => e.type === 'fall' && e.p === raider);
  assert.ok(fell, 'raider fell');
  assert.ok(fell.dx > 0.5, 'forward, over the held feet');
  assert.ok(fell.held);
});

test('a free raider shrugs off the same shove that floors a pinned one', () => {
  for (const pinned of [false, true]) {
    const w = new Physics(P), r = body(0, 0, { team: 1 }), d = body(-0.7, 0);
    if (pinned) { const h = body(0.4, 0); h.mode = 'lying'; w.grab(h, r, 'ankle', { max: 5000 }); r.effort = 1; run(w, [r, d, h], 0.05); }
    w.shove(d, r, 1400, 0.25);
    run(w, [r, d], 1);
    const fell = w.events.some((e) => e.type === 'fall' && e.p === r);
    assert.equal(fell, pinned, pinned ? 'held feet cannot step' : 'free feet step back under');
    assert.ok(d.vx <= 0 || pinned, 'the shove pushes the pusher back too');
  }
});

test('a hit to the legs sweeps them and tips the body the other way', () => {
  const w = new Physics(P), r = body(0, 0, { team: 1 }), diver = body(-0.8, 0);
  diver.mode = 'air'; diver.airT = 0.3; diver.vx = 7; diver.ux = 7;
  run(w, [r, diver], 0.8);
  const fell = w.events.find((e) => e.type === 'fall' && e.p === r);
  assert.ok(fell, 'legs swept');
  assert.ok(fell.dx < 0, 'falls back over the diver');
});

test('linked arms stop a jogger and burst for a sprinter; a dubki goes under', () => {
  for (const [speed, duck, expect] of [[2.2, false, 'linkHit'], [7.5, false, 'linkBreak'], [7.5, true, null]]) {
    const w = new Physics(P), A = body(0, -0.75), B = body(0, 0.75), r = body(-1, 0, { team: 1 });
    A.mode = B.mode = 'stand'; const g = w.grab(A, B, 'hand', { len: 1.5, max: 900 });
    assert.ok(g);
    r.vx = r.ux = r.wx = speed; r.duck = duck; r.effort = 1;
    const seen = [];
    run(w, [A, B, r], 0.6, () => { for (const e of w.events) seen.push(e.type); w.events.length = 0; });
    const got = seen.find((t) => t === 'linkHit' || t === 'linkBreak') ?? null;
    assert.equal(got, expect, `${speed} m/s duck=${duck}`);
    if (expect === 'linkHit') assert.ok(r.x < 0.1, 'the arms held him');
    if (!expect) assert.ok(r.x > 1, 'went under');
  }
});

test('a dragged body slides on kinetic friction and a lying body stops on its own', () => {
  const w = new Physics(P), p = body(0, 0);
  p.mode = 'lying'; p.vx = 4;
  run(w, [p], 2);
  assert.equal(p.vx, 0);
  const slide = 16 / (2 * P.muBody * GRAV);
  assert.ok(Math.abs(p.x - slide) < 0.08, `${p.x} vs ${slide}`);
});

test('place() resets a body to standing still over its feet', () => {
  const p = body(0, 0); p.vx = 3; p.mode = 'lying';
  place(p, 2, 1);
  assert.deepEqual([p.x, p.z, p.bx, p.bz, p.vx, p.mode], [2, 1, 2, 1, 0, 'stand']);
});
