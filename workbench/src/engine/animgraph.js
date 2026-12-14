// Animation graph: a UE5-style state machine with blend spaces, evaluated without THREE.
// step() returns pose entries [{ clip, time, w }] for Actor.pose(); weights always sum to 1.

const EPS = 1e-6;
const TRIGGER_LIFE = 0.5; // seconds an unconsumed trigger waits for a transition that wants it

const has = (names, n) => (names instanceof Set ? names.has(n) : Array.isArray(names) ? names.includes(n) : !!names && n in names);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ------------------------------------------------------------- blend spaces --

// Linear between the two samples either side of x; clamped at the ends.
export function weights1D(samples, x) {
  const s = samples.map((p, i) => ({ i, x: +p.at[0] })).sort((a, b) => a.x - b.x);
  const w = new Array(samples.length).fill(0);
  if (!s.length) return w;
  if (x <= s[0].x) { w[s[0].i] = 1; return w; }
  if (x >= s[s.length - 1].x) { w[s[s.length - 1].i] = 1; return w; }
  for (let k = 0; k < s.length - 1; k++) {
    const a = s[k], b = s[k + 1];
    if (x >= a.x && x <= b.x) {
      const span = b.x - a.x;
      const t = span < EPS ? 0 : (x - a.x) / span;
      w[a.i] += 1 - t; w[b.i] += t; return w;
    }
  }
  return w;
}

// Inverse-distance (power 2) in axis-normalised space, so metres and -1..1 directions weigh alike.
// An exact hit on a sample gives that sample all the weight.
export function weights2D(samples, p, ranges = [[0, 1], [0, 1]]) {
  const w = new Array(samples.length).fill(0);
  if (!samples.length) return w;
  const n = (v, k) => { const [a, b] = ranges[k] || [0, 1]; return (v - a) / Math.max(EPS, b - a); };
  const q = [n(p[0], 0), n(p[1], 1)];
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const dx = n(+samples[i].at[0], 0) - q[0], dy = n(+samples[i].at[1], 1) - q[1];
    const d2 = dx * dx + dy * dy;
    if (d2 < 1e-10) { w.fill(0); w[i] = 1; return w; }
    w[i] = 1 / d2; sum += w[i];
  }
  for (let i = 0; i < w.length; i++) w[i] /= sum;
  return w;
}

const axisRange = (graph, name) => { const p = graph.params?.[name]; return p && typeof p === 'object' ? [+p.min || 0, +(p.max ?? 1)] : [0, 1]; };

export function spaceWeights(graph, space, values) {
  const axes = space.axes || [];
  const val = (a) => { const v = values?.[a]; if (typeof v === 'number') return v; const p = graph.params?.[a]; return p && typeof p === 'object' ? +p.value || 0 : 0; };
  if (axes.length >= 2) return weights2D(space.samples || [], [val(axes[0]), val(axes[1])], [axisRange(graph, axes[0]), axisRange(graph, axes[1])]);
  return weights1D(space.samples || [], val(axes[0]));
}

// ------------------------------------------------------------------ runtime --

export function createRuntime(graph) {
  const ids = Object.keys(graph?.states || {});
  const state = graph?.states?.[graph.entry] ? graph.entry : ids[0] ?? null;
  return { state, time: 0, phase: 0, age: 0, from: [], fade: null, pending: {}, last: null, debug: null };
}

export function fire(rt, name) { rt.pending[name] = TRIGGER_LIFE; }

// Seconds of one cycle of a state at speed 1 (a blend state: weighted mix of its samples).
function cycleLen(graph, st, values, dur) {
  if (!st) return 1;
  if (st.kind === 'blend') {
    const sp = graph.blendSpaces?.[st.space]; if (!sp?.samples?.length) return 1;
    const w = spaceWeights(graph, sp, values);
    let L = 0; sp.samples.forEach((s, i) => { L += w[i] * Math.max(EPS, dur(s.clip)); });
    return Math.max(EPS, L);
  }
  return Math.max(EPS, dur(st.clip));
}

const isLoop = (st) => st?.loop !== false;

// Advance one layer (the active state or an outgoing one). Normalised phase keeps blend-space samples in step.
function advance(layer, graph, values, dt, dur) {
  const st = graph.states[layer.state]; if (!st) return;
  const L = cycleLen(graph, st, values, dur);
  const before = layer.phase;
  let ph = layer.phase + (dt * (st.speed ?? 1)) / L;
  layer.wrapped = false;
  if (isLoop(st)) { if (ph >= 1) layer.wrapped = true; ph = ((ph % 1) + 1) % 1; } else ph = clamp(ph, 0, 1);
  layer.phase = ph; layer.time = ph * L; layer.len = L; layer.prevPhase = before;
}

function layerEntries(layer, graph, values, dur, w) {
  const st = graph.states[layer.state]; if (!st || w <= 0) return [];
  if (st.kind === 'blend') {
    const sp = graph.blendSpaces?.[st.space]; if (!sp?.samples?.length) return [];
    const ws = spaceWeights(graph, sp, values);
    return sp.samples.map((s, i) => ({ clip: s.clip, time: layer.phase * dur(s.clip), w: ws[i] * w })).filter((e) => e.w > 1e-4);
  }
  return st.clip ? [{ clip: st.clip, time: layer.phase * dur(st.clip), w }] : [];
}

function condOk(c, values, pending) {
  if (c.op === 'trigger') return (pending[c.param] ?? 0) > 0;
  const v = values?.[c.param];
  if (typeof v !== 'number') return false;
  if (c.op === '>') return v > +c.value;
  if (c.op === '<') return v < +c.value;
  if (c.op === '>=') return v >= +c.value;
  if (c.op === '<=') return v <= +c.value;
  if (c.op === '==') return Math.abs(v - +c.value) < 1e-6;
  return false;
}

// 'end' fires when the remaining time of a non-looping state fits inside the blend, so the fade lands as the clip ends.
function ruleOk(tr, rt, graph, values) {
  if (tr.when === 'end') {
    const st = graph.states[rt.state]; if (isLoop(st)) return false;
    const remain = (1 - rt.phase) * (rt.len ?? 1) / Math.max(EPS, st.speed ?? 1);
    return rt.phase >= 1 - EPS || remain <= Math.max(0, +tr.blend || 0) + EPS;
  }
  const conds = Array.isArray(tr.when) ? tr.when : [];
  return conds.length > 0 && conds.every((c) => condOk(c, values, rt.pending));
}

function startTransition(rt, tr) {
  const a = rt.fade ? Math.min(1, rt.fade.el / Math.max(EPS, rt.fade.dur)) : 1;
  const from = rt.from.map((l) => ({ ...l, w: l.w * (1 - a) }));
  from.push({ state: rt.state, phase: rt.phase, time: rt.time, len: rt.len, w: a });
  const kept = from.filter((l) => l.w > 0.01);
  const tot = kept.reduce((s, l) => s + l.w, 0) || 1;
  rt.from = kept.map((l) => ({ ...l, w: l.w / tot }));
  const dur = Math.max(0, +tr.blend || 0);
  rt.fade = dur > EPS ? { el: 0, dur, from: tr.from, to: tr.to } : null;
  if (!rt.fade) rt.from = [];
  rt.state = tr.to; rt.phase = 0; rt.time = 0; rt.age = 0;
  rt.last = { from: tr.from, to: tr.to };
  if (Array.isArray(tr.when)) for (const c of tr.when) if (c.op === 'trigger') delete rt.pending[c.param];
}

// dur(clipName) -> seconds. params: { name: number, ..., triggers?: [names fired this frame] }.
export function step(rt, graph, params = {}, dt = 0, dur = () => 1) {
  const states = graph?.states || {};
  if (!states[rt.state]) { const fresh = createRuntime(graph); Object.assign(rt, fresh, { pending: rt.pending }); if (!rt.state) return []; }
  const values = {};
  for (const [k, p] of Object.entries(graph.params || {})) if (p && typeof p === 'object' && !Array.isArray(p)) values[k] = +p.value || 0;
  for (const [k, v] of Object.entries(params)) if (typeof v === 'number') values[k] = v;
  for (const t of params.triggers || []) fire(rt, t);
  const D = (n) => Math.max(EPS, +dur(n) || 1);

  advance(rt, graph, values, dt, D); rt.age += dt;
  for (const l of rt.from) advance(l, graph, values, dt, D);
  if (rt.fade) { rt.fade.el += dt; if (rt.fade.el >= rt.fade.dur) { rt.fade = null; rt.from = []; } }

  for (const tr of graph.transitions || []) {
    if (tr.from !== rt.state && !(tr.from === '*' && tr.to !== rt.state)) continue;
    if (!states[tr.to]) continue;
    if (ruleOk(tr, rt, graph, values)) {
      startTransition(rt, tr);
      advance(rt, graph, values, 0, D);
      break;
    }
  }
  for (const k of Object.keys(rt.pending)) { rt.pending[k] -= dt; if (rt.pending[k] <= 0) delete rt.pending[k]; }

  const a = rt.fade ? Math.min(1, rt.fade.el / Math.max(EPS, rt.fade.dur)) : 1;
  const raw = [...layerEntries(rt, graph, values, D, a)];
  for (const l of rt.from) raw.push(...layerEntries(l, graph, values, D, l.w * (1 - a)));
  const out = mergeEntries(raw);
  rt.debug = { state: rt.state, progress: rt.fade ? a : 1, transition: rt.fade ? { from: rt.fade.from, to: rt.fade.to } : null, phase: rt.phase, entries: out };
  return out;
}

// One action per clip in the mixer: the same clip twice keeps the heavier layer's time and sums the weight.
export function mergeEntries(raw) {
  const by = new Map();
  for (const e of raw) {
    const o = by.get(e.clip);
    if (!o) by.set(e.clip, { ...e, top: e.w });
    else { if (e.w > o.top) { o.time = e.time; o.top = e.w; } o.w += e.w; }
  }
  const out = [...by.values()].map(({ clip, time, w }) => ({ clip, time, w }));
  const s = out.reduce((t, e) => t + e.w, 0);
  if (s > EPS) out.forEach((e) => { e.w /= s; });
  return out;
}

// ---------------------------------------------------------------- validate --

export function validate(graph, clipNames) {
  const P = [];
  const add = (level, where, msg) => P.push({ level, where, msg });
  const states = graph?.states || {};
  const ids = Object.keys(states);
  if (!ids.length) { add('error', 'graph', 'The graph has no states.'); return P; }
  if (!states[graph.entry]) add('error', 'graph', `Entry state "${graph.entry ?? ''}" does not exist.`);
  const params = graph.params || {};
  const triggers = new Set(params.triggers || []);
  const numeric = new Set(Object.keys(params).filter((k) => k !== 'triggers'));
  const clipOk = (c) => !!c && has(clipNames, c);
  for (const [id, sp] of Object.entries(graph.blendSpaces || {})) {
    const n = (sp.axes || []).length;
    if (n < 1 || n > 2) add('error', 'space:' + id, `Blend space "${id}" needs one or two axes.`);
    for (const a of sp.axes || []) if (!numeric.has(a)) add('error', 'space:' + id, `Blend space "${id}" axis "${a}" is not a parameter.`);
    if (!(sp.samples || []).length) add('error', 'space:' + id, `Blend space "${id}" has no samples.`);
    for (const s of sp.samples || []) {
      if (!clipOk(s.clip)) add('error', 'space:' + id, `Missing clip "${s.clip}" in blend space "${id}".`);
      if (!Array.isArray(s.at) || s.at.length !== n) add('error', 'space:' + id, `A sample in "${id}" needs ${n} coordinate${n === 1 ? '' : 's'}.`);
    }
  }
  for (const [id, st] of Object.entries(states)) {
    if (st.kind === 'blend') { if (!graph.blendSpaces?.[st.space]) add('error', id, `State "${st.name || id}" uses a missing blend space "${st.space}".`); }
    else if (!clipOk(st.clip)) add('error', id, `Missing clip "${st.clip ?? ''}" in state "${st.name || id}".`);
  }
  (graph.transitions || []).forEach((tr, i) => {
    const w = 'tr:' + i;
    if (tr.from !== '*' && !states[tr.from]) add('error', w, `Transition ${i + 1} starts at unknown state "${tr.from}".`);
    if (!states[tr.to]) add('error', w, `Transition ${i + 1} goes to unknown state "${tr.to}".`);
    if (tr.when === 'end') { if (states[tr.from] && isLoop(states[tr.from])) add('warn', w, `"${states[tr.from].name || tr.from}" loops, so its end transition never fires.`); }
    else if (!Array.isArray(tr.when) || !tr.when.length) add('warn', w, `Transition ${i + 1} has no condition and never fires.`);
    else for (const c of tr.when) {
      if (c.op === 'trigger') { if (!triggers.has(c.param)) add('error', w, `Transition ${i + 1} uses unknown trigger "${c.param}".`); }
      else if (!numeric.has(c.param)) add('error', w, `Transition ${i + 1} uses unknown parameter "${c.param}".`);
      else if (!['>', '<', '==', '>=', '<='].includes(c.op)) add('error', w, `Transition ${i + 1} has an unknown test "${c.op}".`);
    }
    if (!(+tr.blend >= 0)) add('warn', w, `Transition ${i + 1} has a negative or missing blend time.`);
  });
  if (states[graph.entry]) {
    const seen = new Set([graph.entry]), q = [graph.entry];
    const any = (graph.transitions || []).filter((t) => t.from === '*').map((t) => t.to);
    for (const t of any) if (states[t] && !seen.has(t)) { seen.add(t); q.push(t); }
    while (q.length) { const s = q.shift(); for (const t of graph.transitions || []) if (t.from === s && states[t.to] && !seen.has(t.to)) { seen.add(t.to); q.push(t.to); } }
    for (const id of ids) if (!seen.has(id)) add('warn', id, `"${states[id].name || id}" can't be reached from the entry state.`);
  }
  return P;
}

// ---------------------------------------------------------------- defaults --

// Built from the animation slots so every clip is one the game already ships.
export function defaultGraphs(slots = {}) {
  const c = (id, fb) => slots[id]?.clip || fb;
  const T = (from, to, when, blend = 0.25) => ({ from, to, when, blend });
  const trig = (n) => [{ param: n, op: 'trigger' }];
  const raider = {
    name: 'Raider',
    params: { speed: { min: 0, max: 7, value: 0 }, triggers: ['baulk', 'handTouch', 'toeTouch', 'breakFree', 'nextRaid'] },
    blendSpaces: {
      locomotion: { axes: ['speed'], samples: [
        { clip: c('raider_idle', 'KB_idle_raider_prowl'), at: [0] }, { clip: c('raider_walk', 'Walk_Loop'), at: [1.4] },
        { clip: c('raider_run', 'Jog_Fwd_Loop'), at: [3.5] }, { clip: c('raider_sprint', 'Sprint_Loop'), at: [6.5] }] },
    },
    states: {
      walkin: { name: 'Walk in', kind: 'clip', clip: c('raider_walkin', 'KB_idle_raider_walkin'), loop: true, speed: 1, pos: [90, 60] },
      stance: { name: 'Stance', kind: 'clip', clip: c('raider_idle', 'KB_idle_raider_prowl'), loop: true, speed: 1, pos: [320, 60] },
      loco: { name: 'Locomotion', kind: 'blend', space: 'locomotion', loop: true, speed: 1, pos: [560, 60] },
      hand: { name: 'Hand touch', kind: 'clip', clip: c('raider_hand_touch', 'KB_raid_hand_touch__raider'), loop: false, speed: 1, pos: [440, 200] },
      toe: { name: 'Toe touch', kind: 'clip', clip: c('raider_toe_touch', 'KB_raid_toe_touch__raider'), loop: false, speed: 1, pos: [680, 200] },
      escape: { name: 'Escape', kind: 'clip', clip: c('raider_escape', 'KB_raid_escape_reach__raider'), loop: true, speed: 1, pos: [560, 330] },
      ret: { name: 'Return', kind: 'clip', clip: c('raider_sprint', 'Sprint_Loop'), loop: true, speed: 1, pos: [300, 330] },
    },
    transitions: [
      T('walkin', 'stance', trig('baulk'), 0.35),
      T('stance', 'loco', [{ param: 'speed', op: '>', value: 0.3 }], 0.3),
      T('loco', 'stance', [{ param: 'speed', op: '<', value: 0.15 }], 0.3),
      T('loco', 'hand', trig('handTouch'), 0.15), T('loco', 'toe', trig('toeTouch'), 0.15),
      T('hand', 'escape', 'end', 0.25), T('toe', 'escape', 'end', 0.25),
      T('escape', 'ret', trig('breakFree'), 0.3),
      T('ret', 'walkin', trig('nextRaid'), 0.5),
    ],
    entry: 'walkin',
  };
  const defender = {
    name: 'Defender',
    params: { speed: { min: 0, max: 3, value: 0 }, triggers: ['ankleHold', 'thighHold', 'dive'] },
    blendSpaces: {},
    states: {
      ready: { name: 'Ready', kind: 'clip', clip: c('def_ready', 'KB_idle_def_ready'), loop: true, speed: 1, pos: [100, 60] },
      shuffle: { name: 'Chain shuffle', kind: 'clip', clip: c('def_chain_shuffle', 'KB_def_chain_shuffle__left_corner'), loop: true, speed: 1, pos: [360, 60] },
      ankle: { name: 'Ankle hold', kind: 'clip', clip: c('def_ankle_hold', 'KB_def_ankle_hold__corner'), loop: false, speed: 1, pos: [160, 200] },
      thigh: { name: 'Thigh hold', kind: 'clip', clip: c('def_thigh_hold', 'KB_def_thigh_hold__cover'), loop: false, speed: 1, pos: [360, 200] },
      dive: { name: 'Dive', kind: 'clip', clip: c('def_thigh_dive', 'KB_def_thigh_dive__defender'), loop: false, speed: 1, pos: [560, 200] },
      tackle: { name: 'Tackle', kind: 'clip', clip: c('def_chain_close', 'KB_def_chain_close__left_cover'), loop: false, speed: 1, pos: [360, 330] },
    },
    transitions: [
      T('ready', 'shuffle', [{ param: 'speed', op: '>', value: 0.3 }], 0.3),
      T('shuffle', 'ready', [{ param: 'speed', op: '<', value: 0.15 }], 0.3),
      T('shuffle', 'ankle', trig('ankleHold'), 0.15), T('shuffle', 'thigh', trig('thighHold'), 0.15), T('shuffle', 'dive', trig('dive'), 0.12),
      T('ankle', 'tackle', 'end', 0.2), T('thigh', 'tackle', 'end', 0.2), T('dive', 'tackle', 'end', 0.2),
      T('tackle', 'ready', 'end', 0.4),
    ],
    entry: 'ready',
  };
  return { raider, defender };
}
