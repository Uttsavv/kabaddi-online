import test from 'node:test';
import assert from 'node:assert/strict';
import { weights1D, weights2D, spaceWeights, createRuntime, step, fire, validate, defaultGraphs, mergeEntries } from '../workbench/src/engine/animgraph.js';
import { readFileSync } from 'node:fs';

// data.js imports JSON without attributes, so read the slot table from its source.
const SRC = readFileSync(new URL('../workbench/src/data.js', import.meta.url), 'utf8');
const SLOTS = [...SRC.matchAll(/^\s*S\('(\w+)', '\w+', (?:'[^']*'|"[^"]*"), '([^']+)'/gm)].map((m) => ({ id: m[1], clip: m[2] }));
const defaults = () => ({ slots: Object.fromEntries(SLOTS.map((s) => [s.id, { clip: s.clip }])) });

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const sumW = (es) => es.reduce((s, e) => s + e.w, 0);
const DUR = { idle: 2, walk: 1, run: 0.8, sprint: 0.6, touch: 1.2, escape: 1.5, a: 1, b: 1, c: 1, d: 1 };
const dur = (n) => DUR[n] ?? 1;
const run = (rt, g, params, secs, dt = 1 / 60) => { let out = []; for (let t = 0; t < secs - 1e-9; t += dt) out = step(rt, g, params, dt, dur); return out; };

function graph() {
  return {
    name: 'test',
    params: { speed: { min: 0, max: 6, value: 0 }, triggers: ['touch', 'free'] },
    blendSpaces: { loco: { axes: ['speed'], samples: [{ clip: 'idle', at: [0] }, { clip: 'walk', at: [1.5] }, { clip: 'run', at: [3.5] }, { clip: 'sprint', at: [6] }] } },
    states: {
      stance: { name: 'Stance', kind: 'clip', clip: 'idle', loop: true, speed: 1, pos: [0, 0] },
      loco: { name: 'Locomotion', kind: 'blend', space: 'loco', loop: true, speed: 1, pos: [0, 0] },
      touch: { name: 'Hand touch', kind: 'clip', clip: 'touch', loop: false, speed: 1, pos: [0, 0] },
      escape: { name: 'Escape', kind: 'clip', clip: 'escape', loop: true, speed: 1, pos: [0, 0] },
    },
    transitions: [
      { from: 'stance', to: 'loco', when: [{ param: 'speed', op: '>', value: 0.3 }], blend: 0.2 },
      { from: 'loco', to: 'stance', when: [{ param: 'speed', op: '<', value: 0.1 }], blend: 0.2 },
      { from: 'loco', to: 'touch', when: [{ param: 'touch', op: 'trigger' }], blend: 0.1 },
      { from: 'touch', to: 'escape', when: 'end', blend: 0.3 },
    ],
    entry: 'stance',
  };
}

test('1D blend space: linear between neighbours, clamped, sums to 1', () => {
  const s = [{ at: [3.5] }, { at: [0] }, { at: [1.5] }];
  assert.deepEqual(weights1D(s, -1), [0, 1, 0]);
  assert.deepEqual(weights1D(s, 9), [1, 0, 0]);
  const w = weights1D(s, 2.5);
  near(w[2], 0.5); near(w[0], 0.5); near(w[1], 0);
  for (let x = -1; x < 5; x += 0.07) near(weights1D(s, x).reduce((a, b) => a + b, 0), 1);
  assert.deepEqual(weights1D([], 1), []);
  assert.deepEqual(weights1D(s, 1.5), [0, 0, 1]);
});

test('2D blend space: exact hits win, weights sum to 1, nearer samples weigh more', () => {
  const s = [{ at: [-1, 0] }, { at: [1, 0] }, { at: [0, 6] }, { at: [0, 0] }];
  const R = [[-1, 1], [0, 6]];
  assert.deepEqual(weights2D(s, [1, 0], R), [0, 1, 0, 0]);
  for (const p of [[0.3, 1], [-0.9, 5], [0, 3], [5, 50]]) {
    const w = weights2D(s, p, R);
    near(w.reduce((a, b) => a + b, 0), 1);
    assert.ok(w.every((x) => x >= 0));
  }
  const w = weights2D(s, [0.8, 0.2], R);
  assert.ok(w[1] > w[0] && w[1] > w[2]);
  const g = { params: { dirX: { min: -1, max: 1, value: 0 }, speed: { min: 0, max: 6, value: 6 } } };
  assert.deepEqual(spaceWeights(g, { axes: ['dirX', 'speed'], samples: s }, {}), [0, 0, 1, 0]);
});

test('runtime starts at the entry and plays a clip state by its speed', () => {
  const g = graph(); g.states.stance.speed = 0.5;
  const rt = createRuntime(g);
  assert.equal(rt.state, 'stance');
  const out = run(rt, g, { speed: 0 }, 1);
  assert.equal(out.length, 1); assert.equal(out[0].clip, 'idle'); near(out[0].w, 1);
  near(out[0].time, 0.5, 0.02);
  run(rt, g, { speed: 0 }, 4);
  assert.ok(rt.time < DUR.idle, 'looping clip wraps');
});

test('missing entry falls back to the first state; empty graph gives no pose', () => {
  const g = graph(); g.entry = 'nope';
  assert.equal(createRuntime(g).state, 'stance');
  const rt = createRuntime({ states: {} });
  assert.deepEqual(step(rt, { states: {} }, {}, 0.1, dur), []);
});

test('crossfade: weights move from the old state to the new one over the blend time and always sum to 1', () => {
  const g = graph(); const rt = createRuntime(g);
  run(rt, g, { speed: 0 }, 0.5);
  let out = step(rt, g, { speed: 2 }, 1 / 60, dur);
  assert.equal(rt.state, 'loco');
  assert.ok(rt.debug.transition && rt.debug.progress < 0.2);
  const ws = [];
  for (let i = 0; i < 20; i++) { out = step(rt, g, { speed: 2 }, 0.01, dur); near(sumW(out), 1); ws.push(rt.debug.progress); }
  for (let i = 1; i < ws.length; i++) assert.ok(ws[i] >= ws[i - 1]);
  run(rt, g, { speed: 2 }, 0.3);
  assert.equal(rt.debug.transition, null); near(rt.debug.progress, 1);
  out = step(rt, g, { speed: 2 }, 0.01, dur);
  const by = Object.fromEntries(out.map((e) => [e.clip, e.w]));
  near(by.walk, 0.75); near(by.run, 0.25);
});

test('blend space samples stay synced by normalised time', () => {
  const g = graph(); const rt = createRuntime(g);
  run(rt, g, { speed: 2.5 }, 1.37);
  const out = step(rt, g, { speed: 2.5 }, 0.01, dur);
  const walk = out.find((e) => e.clip === 'walk'), runE = out.find((e) => e.clip === 'run');
  near(walk.time / DUR.walk, runE.time / DUR.run, 1e-9);
  near(walk.w + runE.w, 1);
});

test('blend cycle length follows the weighted sample durations', () => {
  const g = graph(); const rt = createRuntime(g);
  run(rt, g, { speed: 1.5 }, 1);
  const p0 = rt.phase;
  step(rt, g, { speed: 1.5 }, 0.25, dur);
  near(((rt.phase - p0 + 1) % 1), 0.25 / DUR.walk, 1e-6);
});

test('triggers fire a transition once and are consumed', () => {
  const g = graph(); g.transitions.push({ from: 'escape', to: 'touch', when: [{ param: 'touch', op: 'trigger' }], blend: 0.1 });
  const rt = createRuntime(g);
  run(rt, g, { speed: 3 }, 0.5);
  assert.equal(rt.state, 'loco');
  fire(rt, 'touch');
  step(rt, g, { speed: 3 }, 1 / 60, dur);
  assert.equal(rt.state, 'touch');
  assert.equal(rt.pending.touch, undefined, 'consumed');
  run(rt, g, { speed: 3 }, 1.5);
  assert.equal(rt.state, 'escape', 'end transition, not a second touch');
  run(rt, g, { speed: 3 }, 0.5);
  assert.equal(rt.state, 'escape');
});

test('triggers fired through params work and expire if nothing uses them', () => {
  const g = graph(); const rt = createRuntime(g);
  step(rt, g, { speed: 0, triggers: ['touch'] }, 1 / 60, dur);
  assert.equal(rt.state, 'stance');
  assert.ok(rt.pending.touch > 0);
  run(rt, g, { speed: 0 }, 1);
  assert.equal(rt.pending.touch, undefined);
  run(rt, g, { speed: 3 }, 0.5);
  assert.equal(rt.state, 'loco', 'stale trigger did not fire later');
});

test('end transition: fires as a non-looping clip finishes so the fade lands on its last frame', () => {
  const g = graph(); const rt = createRuntime(g);
  run(rt, g, { speed: 3 }, 0.5); fire(rt, 'touch'); step(rt, g, { speed: 3 }, 1 / 60, dur);
  assert.equal(rt.state, 'touch');
  let t = 0; while (rt.state === 'touch' && t < 5) { step(rt, g, { speed: 3 }, 1 / 120, dur); t += 1 / 120; }
  assert.equal(rt.state, 'escape');
  near(t, DUR.touch - 0.3, 0.03);
  const out = step(rt, g, { speed: 3 }, 1 / 120, dur);
  const touch = out.find((e) => e.clip === 'touch');
  assert.ok(touch && touch.w > 0.9); near(sumW(out), 1);
  run(rt, g, { speed: 3 }, 0.4);
  const last = step(rt, g, { speed: 3 }, 0.01, dur);
  assert.deepEqual(last.map((e) => e.clip), ['escape']);
});

test('non-looping clip without an end transition holds its last frame', () => {
  const g = graph(); g.transitions = g.transitions.filter((t) => t.when !== 'end');
  const rt = createRuntime(g);
  run(rt, g, { speed: 3 }, 0.5); fire(rt, 'touch'); run(rt, g, { speed: 3 }, 3);
  const out = step(rt, g, { speed: 3 }, 0.1, dur);
  near(out[0].time, DUR.touch); assert.equal(rt.state, 'touch');
});

test('interrupting a transition keeps the blended pose and still sums to 1', () => {
  const g = graph(); const rt = createRuntime(g);
  run(rt, g, { speed: 0 }, 0.3);
  step(rt, g, { speed: 2 }, 0.1, dur);
  assert.equal(rt.state, 'loco');
  const out = step(rt, g, { speed: 0 }, 0.01, dur);
  assert.equal(rt.state, 'stance');
  near(sumW(out), 1);
  assert.ok(rt.from.some((l) => l.state === 'loco'), 'outgoing locomotion still fading');
  for (let i = 0; i < 50; i++) near(sumW(step(rt, g, { speed: 0 }, 0.01, dur)), 1);
});

test('any-state transitions (first in list wins), unknown targets and conditions combine with AND', () => {
  const g = graph();
  g.transitions.unshift({ from: '*', to: 'escape', when: [{ param: 'free', op: 'trigger' }, { param: 'speed', op: '>', value: 4 }], blend: 0 });
  g.transitions.push({ from: 'stance', to: 'ghost', when: [{ param: 'speed', op: '==', value: 0 }], blend: 0 });
  const rt = createRuntime(g);
  step(rt, g, { speed: 0, triggers: ['free'] }, 0.01, dur);
  assert.equal(rt.state, 'stance');
  step(rt, g, { speed: 5, triggers: ['free'] }, 0.01, dur);
  assert.equal(rt.state, 'escape');
  const out = step(rt, g, { speed: 5 }, 0.01, dur);
  assert.deepEqual(out.map((e) => e.clip), ['escape'], 'zero blend snaps');
});

test('deleting the active state resets to the entry', () => {
  const g = graph(); const rt = createRuntime(g);
  run(rt, g, { speed: 3 }, 0.5); delete g.states.loco;
  step(rt, g, { speed: 3 }, 0.01, dur);
  assert.equal(rt.state, 'stance');
});

test('mergeEntries keeps one entry per clip', () => {
  const m = mergeEntries([{ clip: 'a', time: 0.1, w: 0.2 }, { clip: 'a', time: 0.5, w: 0.5 }, { clip: 'b', time: 0, w: 0.3 }]);
  assert.equal(m.length, 2); near(m[0].w, 0.7); near(m[0].time, 0.5); near(sumW(m), 1);
});

test('validate reports missing clips, spaces, params, states and unreachable nodes', () => {
  const clips = ['idle', 'walk', 'run', 'sprint', 'touch', 'escape'];
  assert.deepEqual(validate(graph(), clips), []);
  assert.deepEqual(validate(graph(), new Set(clips)), []);
  const g = graph();
  g.states.touch.clip = 'gone';
  g.blendSpaces.loco.samples.push({ clip: 'nope', at: [1, 2] });
  g.blendSpaces.loco.axes = ['speed'];
  g.states.lonely = { name: 'Lonely', kind: 'blend', space: 'none', pos: [0, 0] };
  g.transitions.push({ from: 'stance', to: 'nowhere', when: [{ param: 'x', op: '>', value: 1 }], blend: 0.1 });
  g.transitions.push({ from: 'escape', to: 'stance', when: 'end', blend: 0.1 });
  g.transitions.push({ from: 'escape', to: 'stance', when: [{ param: 'boom', op: 'trigger' }], blend: 0.1 });
  const msgs = validate(g, clips).map((p) => p.msg).join('\n');
  for (const s of ['Missing clip "gone"', 'Missing clip "nope"', 'needs 1 coordinate', 'missing blend space', 'unknown state "nowhere"', 'unknown parameter "x"', 'loops', 'unknown trigger "boom"', 'can\'t be reached']) assert.ok(msgs.includes(s), s);
  assert.equal(validate({ states: {} }, clips)[0].level, 'error');
});

test('default raider and defender graphs use only slot clips and validate clean', () => {
  assert.ok(SLOTS.length > 30 && SLOTS.some((s) => s.id === 'raider_walkin'), 'slot table parsed');
  const slots = defaults().slots;
  const clips = SLOTS.map((s) => s.clip);
  const G = defaultGraphs(slots);
  assert.deepEqual(Object.keys(G), ['raider', 'defender']);
  for (const g of Object.values(G)) {
    assert.deepEqual(validate(g, clips), [], g.name);
    for (const st of Object.values(g.states)) assert.equal(st.pos.length, 2);
  }
  assert.ok(Object.values(G.raider.states).some((s) => s.kind === 'blend'));
});

test('default raider graph plays a full raid', () => {
  const G = defaultGraphs(defaults().slots); const g = G.raider; const rt = createRuntime(g);
  const go = (p, s) => { for (let t = 0; t < s; t += 1 / 30) { const out = step(rt, g, p, 1 / 30, () => 1.2); near(sumW(out), 1); } };
  go({ speed: 0 }, 0.5); assert.equal(rt.state, 'walkin');
  go({ speed: 0, triggers: ['baulk'] }, 0.1); go({ speed: 0 }, 0.5); assert.equal(rt.state, 'stance');
  go({ speed: 4 }, 0.5); assert.equal(rt.state, 'loco');
  go({ speed: 4, triggers: ['toeTouch'] }, 0.1); assert.equal(rt.state, 'toe');
  go({ speed: 4 }, 1.5); assert.equal(rt.state, 'escape');
  go({ speed: 4, triggers: ['breakFree'] }, 0.5); assert.equal(rt.state, 'ret');
  go({ speed: 0, triggers: ['nextRaid'] }, 1); assert.equal(rt.state, 'walkin');
});
