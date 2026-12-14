// Sequencer: pure evaluation of replay sequences (camera cuts, actor clips,
// time warp). No DOM or three.js here so the game can share it and node can test it.

export const XFADE = 0.2;
const MIN_RATE = 0.05;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (u) => u * u * (3 - 2 * u);

// Index of the last key with key.t <= t (keys sorted by t), or -1.
export function keyIndex(keys, t) {
  let lo = 0, hi = keys.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (keys[m].t <= t) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}

// Cubic Hermite through keyed vectors with Catmull-Rom tangents that respect
// uneven key spacing. End tangents are zero so moves ease in and out of the first and last key.
function tangent(keys, i, get) {
  if (i <= 0 || i >= keys.length - 1) return null;
  const a = get(keys[i - 1]), b = get(keys[i + 1]), dt = keys[i + 1].t - keys[i - 1].t || 1;
  return a.map((v, j) => (b[j] - v) / dt);
}
export function hermite(keys, t, get) {
  const n = keys.length;
  if (!n) return null;
  if (n === 1 || t <= keys[0].t) return get(keys[0]).slice();
  if (t >= keys[n - 1].t) return get(keys[n - 1]).slice();
  const i = keyIndex(keys, t), k0 = keys[i], k1 = keys[i + 1];
  const h = k1.t - k0.t || 1e-6, u = (t - k0.t) / h;
  const p0 = get(k0), p1 = get(k1), m0 = tangent(keys, i, get), m1 = tangent(keys, i + 1, get);
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  return p0.map((v, j) => h00 * v + h10 * h * (m0 ? m0[j] : 0) + h01 * p1[j] + h11 * h * (m1 ? m1[j] : 0));
}
function lerpKey(keys, t, get) {
  const n = keys.length;
  if (t <= keys[0].t) return get(keys[0]);
  if (t >= keys[n - 1].t) return get(keys[n - 1]);
  const i = keyIndex(keys, t), a = keys[i], b = keys[i + 1], u = (t - a.t) / ((b.t - a.t) || 1e-6);
  return get(a) + (get(b) - get(a)) * u;
}

const getPos = (k) => k.pos, getTarget = (k) => k.target, getFov = (k) => k.fov;
export function sampleCamera(cam, t) {
  const K = cam?.keys || [];
  if (!K.length) return null;
  return { pos: hermite(K, t, getPos), target: hermite(K, t, getTarget), fov: lerpKey(K, t, getFov) };
}

// cuts: [{t, cam}] where cam is a camera index or name. Before the first cut the first cut's camera shows.
export function camIndex(seq, cam) {
  if (typeof cam === 'number') return cam >= 0 && cam < (seq.cameras || []).length ? cam : -1;
  return (seq.cameras || []).findIndex((c) => c.name === cam);
}
export function activeCut(seq, t) {
  const C = seq.cuts || [];
  if (!C.length) return { i: -1, cam: (seq.cameras || []).length ? 0 : -1 };
  const i = Math.max(0, keyIndex(C, t));
  return { i, cam: camIndex(seq, C[i].cam) };
}
export function sampleShot(seq, t) {
  const { cam } = activeCut(seq, t);
  const c = (seq.cameras || [])[cam];
  const s = c && sampleCamera(c, t);
  return s ? { ...s, cam } : null;
}

// Time warp: rate keys [{t, rate}] in sequence time, linear between keys and
// held outside them. Scene time is the integral of the rate.
export function rateAt(seq, t) {
  const W = seq.timeWarp || [];
  if (!W.length) return 1;
  return Math.max(MIN_RATE, lerpKey(W, t, (k) => k.rate));
}
export function warpTime(seq, t) {
  const W = seq.timeWarp || [];
  if (!W.length) return t;
  if (t <= 0) return t * rateAt(seq, 0);
  // the rate is linear between breakpoints, so a trapezoid per segment is exact
  let s = 0, x0 = 0, r0 = rateAt(seq, 0);
  for (const k of W) {
    if (k.t <= x0) continue;
    const x1 = Math.min(k.t, t), r1 = rateAt(seq, x1);
    s += (x1 - x0) * (r0 + r1) / 2; x0 = x1; r0 = r1;
    if (x0 >= t) return s;
  }
  return s + (t - x0) * r0;
}
// Inverse of warpTime (scene time back to sequence time); warpTime is strictly increasing.
export function unwarpTime(seq, s) {
  if (!(seq.timeWarp || []).length) return s;
  if (s <= 0) return s / Math.max(MIN_RATE, seq.timeWarp[0].rate);
  let lo = 0, hi = Math.max(1, s / MIN_RATE);
  for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (warpTime(seq, m) < s) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// Actor clips: [{clip, start, speed, in, out, loop}] sorted by start, in scene time.
export function clipLen(c, dur) {
  const d = dur(c.clip) || 0, a = c.in ?? 0, b = c.out ?? d;
  return Math.max(1e-3, (b - a) / (c.speed || 1));
}
export function clipTime(c, t, dur) {
  const d = dur(c.clip) || 0, a = c.in ?? 0, b = Math.max(a + 1e-3, c.out ?? d);
  const x = a + (t - c.start) * (c.speed || 1);
  if (c.loop) { const L = b - a; return a + (((x - a) % L) + L) % L; }
  return clamp(x, a, b - 1e-4);
}

// Place a local root-motion delta [side, forward, turn] on top of {x, z, yaw}
// (yaw in degrees; yaw 0 faces +z, 90 faces +x), the same frame the Animations tab uses.
export function applyMotion(p, m) {
  const y = p.yaw * Math.PI / 180, c = Math.cos(y), s = Math.sin(y);
  return { x: p.x - c * m[0] + s * m[1], z: p.z + s * m[0] + c * m[1], yaw: p.yaw + m[2] };
}
function motionDelta(rm, c, time) {
  if (!rm || c.loop) return [0, 0, 0];
  const a = rm(c.clip, time), b = rm(c.clip, c.in ?? 0);
  if (!a) return [0, 0, 0];
  return b ? [a[0] - b[0], a[1] - b[1], a[2] - b[2]] : a;
}
const getXZ = (k) => [k.x, k.z];
export function samplePath(path, t) {
  if (!path?.length) return { x: 0, z: 0, yaw: 0 };
  const [x, z] = hermite(path, t, getXZ);
  return { x, z, yaw: lerpKey(path, t, (k) => k.yaw) };
}
const lerpAngle = (a, b, w) => { const d = ((((b - a) % 360) + 540) % 360) - 180; return a + d * w; };

// opts: { dur(clip) -> seconds, rootMotion(clip, time) -> [side, forward, turn] | null, xfade }
// Root motion of earlier clips carries forward so one clip picks up where the last one left the athlete.
export function sampleActor(actor, t, opts) {
  const dur = opts.dur, rm = opts.rootMotion, xf = opts.xfade ?? XFADE;
  const C = actor.clips || [];
  const base = samplePath(actor.path, t);
  if (!C.length) return { entries: [], ...base };
  const i = Math.max(0, keyIndex(C.map((c) => ({ t: c.start })), t));
  let carry = base;
  const placeOf = (k, time) => applyMotion(carry, motionDelta(rm, C[k], time));
  for (let k = 0; k < i - 1; k++) carry = placeOf(k, clipTime(C[k], Infinity, dur));
  let prevPlace = null, prevTime = 0;
  if (i > 0) { prevTime = clipTime(C[i - 1], t, dur); prevPlace = placeOf(i - 1, prevTime); carry = placeOf(i - 1, clipTime(C[i - 1], Infinity, dur)); }
  const cur = C[i], time = clipTime(cur, t, dur), place = placeOf(i, time);
  const fade = cur.blend ?? xf;
  const w = i > 0 && fade > 0 ? smooth(clamp((t - cur.start) / fade, 0, 1)) : 1;
  const entries = [{ clip: cur.clip, time, w }];
  if (w < 1) entries.push({ clip: C[i - 1].clip, time: prevTime, w: 1 - w });
  if (w >= 1 || !prevPlace) return { entries, ...place };
  return { entries, x: prevPlace.x + (place.x - prevPlace.x) * w, z: prevPlace.z + (place.z - prevPlace.z) * w, yaw: lerpAngle(prevPlace.yaw, place.yaw, w) };
}

export function sortSequence(seq) {
  const by = (a, b) => a.t - b.t;
  for (const c of seq.cameras || []) c.keys?.sort(by);
  seq.cuts?.sort(by); seq.timeWarp?.sort(by); seq.events?.sort(by);
  for (const a of seq.actors || []) { a.clips?.sort((x, y) => x.start - y.start); a.path?.sort(by); }
  return seq;
}
// Fill missing fields so old or hand-written sequences evaluate.
export function normalizeSequence(s) {
  const seq = { name: 'Sequence', duration: 5, fps: 30, cameras: [], cuts: [], actors: [], timeWarp: [], events: [], ...s };
  seq.actors = seq.actors.map((a) => ({ name: 'Actor', kit: { team: 0, player: 0 }, clips: [], path: [{ t: 0, x: 0, z: 0, yaw: 90 }], ...a }));
  seq.cameras = seq.cameras.map((c) => ({ name: 'Camera', keys: [], ...c }));
  return sortSequence(seq);
}

// Problems as plain sentences; empty when the sequence is ready for the game.
export function validate(seq, clipNames) {
  const have = clipNames instanceof Set ? clipNames : new Set(clipNames || []);
  const out = [];
  const sorted = (arr, f = (k) => k.t) => arr.every((k, i) => !i || f(arr[i - 1]) <= f(k));
  if (!(seq.duration > 0)) out.push('Duration must be above 0 s.');
  if (!(seq.fps > 0)) out.push('Frame rate must be above 0.');
  if (!(seq.cameras || []).length) out.push('Add at least one camera.');
  (seq.cameras || []).forEach((c, i) => {
    const n = c.name || 'Camera ' + (i + 1);
    if (!(c.keys || []).length) out.push(`${n} has no keys.`);
    else if (!sorted(c.keys)) out.push(`${n}: keys are out of order.`);
    for (const k of c.keys || []) if (!(k.fov > 1 && k.fov < 179)) { out.push(`${n}: field of view ${k.fov} at ${k.t} s is out of range.`); break; }
  });
  (seq.cuts || []).forEach((c) => { if (camIndex(seq, c.cam) < 0) out.push(`Cut at ${c.t} s shows a camera that does not exist (${c.cam}).`); });
  if (!sorted(seq.cuts || [])) out.push('Cuts are out of order.');
  (seq.actors || []).forEach((a, i) => {
    const n = a.name || 'Actor ' + (i + 1);
    for (const c of a.clips || []) {
      if (!have.has(c.clip)) out.push(`${n}: clip "${c.clip}" is not loaded.`);
      if (!(c.speed > 0)) out.push(`${n}: clip "${c.clip}" needs a speed above 0.`);
      if (c.in != null && c.out != null && !(c.out > c.in)) out.push(`${n}: clip "${c.clip}" ends before it starts.`);
    }
    if (!sorted(a.clips || [], (c) => c.start)) out.push(`${n}: clips are out of order.`);
    if (!sorted(a.path || [])) out.push(`${n}: path keys are out of order.`);
  });
  (seq.timeWarp || []).forEach((k) => { if (!(k.rate > 0)) out.push(`Time warp at ${k.t} s needs a rate above 0.`); });
  (seq.events || []).forEach((e) => { if (e.t < 0 || e.t > seq.duration) out.push(`Event "${e.name}" is outside the sequence.`); });
  return out;
}

// Compact JSON for the game: numbers rounded to the millisecond / millimetre.
export function exportSequence(seq) {
  const txt = JSON.stringify(seq, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v), 2);
  // keep [x, y, z] vectors on one line so the file reads like a shot list
  return txt.replace(/\[\s+(-?[\d.e+-]+(?:,\s+-?[\d.e+-]+)*)\s+\]/g, (m, body) => '[' + body.split(/,\s+/).join(', ') + ']');
}

const C = (t, pos, target, fov) => ({ t, pos, target, fov });
const clip = (name, start, extra = {}) => ({ clip: name, start, speed: 1, in: 0, ...extra });
const slotClip = (slots, id, fb) => slots?.[id]?.clip || fb;

// The two replays shown when D.sequences is empty. Clip names come from the
// game's slots where a slot exists; partner clips come straight from the move set.
export function defaultSequences(slots) {
  const S = (id, fb) => slotClip(slots, id, fb);
  const toe = {
    name: 'Toe touch replay', duration: 7.5, fps: 30,
    cameras: [
      { name: 'Broadcast wide', keys: [C(0, [1.2, 5.6, 6.8], [3.0, 0.7, -3.0], 40), C(7.5, [2.2, 4.8, 5.6], [3.2, 0.7, -3.2], 33)] },
      { name: 'Low close-up', keys: [C(1.8, [2.0, 0.5, -0.3], [3.0, 0.45, -3.2], 44), C(5.2, [3.5, 0.35, -0.6], [3.05, 0.4, -3.2], 36)] },
    ],
    cuts: [{ t: 0, cam: 0 }, { t: 1.9, cam: 1 }, { t: 5.3, cam: 0 }],
    actors: [
      { name: 'Raider', kit: { team: 0, player: 0 }, path: [{ t: 0, x: 2.4, z: -3.2, yaw: 90 }],
        clips: [clip(S('raider_idle', 'KB_idle_raider_prowl'), 0, { out: 1.2, loop: true }), clip(S('raider_toe_touch', 'KB_raid_toe_touch__raider'), 1.2), clip(S('cel_raid_point', 'KB_cel_fist_pump'), 3.4)] },
      { name: 'Left corner', kit: { team: 1, player: 2 }, path: [{ t: 0, x: 3.52, z: -3.2, yaw: -90 }],
        clips: [clip(S('def_ready', 'KB_idle_def_ready'), 0, { out: 1.2, loop: true }), clip('KB_raid_toe_touch__defender', 1.2), clip(S('def_ready', 'KB_idle_def_ready'), 3.4, { loop: true })] },
    ],
    timeWarp: [{ t: 1.6, rate: 1 }, { t: 2.0, rate: 0.35 }, { t: 4.4, rate: 0.35 }, { t: 4.9, rate: 1 }],
    events: [{ t: 0, name: 'Replay sting' }, { t: 3.2, name: 'Toe touch' }, { t: 5.4, name: 'Raid point' }],
  };
  const sup = {
    name: 'Super tackle replay', duration: 8, fps: 30,
    cameras: [
      { name: 'Behind raider', keys: [C(0, [0.3, 1.8, -1.5], [3.6, 0.8, 0], 46), C(2.2, [1.2, 1.4, -1.2], [3.4, 0.7, 0], 40)] },
      { name: 'Side close', keys: [C(1.9, [2.0, 1.7, 3.9], [2.8, 0.6, 0], 36), C(5.0, [3.7, 1.2, 3.4], [2.8, 0.5, 0], 31)] },
      { name: 'Crane top', keys: [C(4.6, [2.6, 6.8, 3.6], [2.8, 0, 0.1], 46), C(8, [5.2, 6.0, 3.0], [2.8, 0, 0], 50)] },
    ],
    cuts: [{ t: 0, cam: 0 }, { t: 2.0, cam: 1 }, { t: 4.8, cam: 2 }],
    actors: [
      { name: 'Raider', kit: { team: 0, player: 0 }, path: [{ t: 0, x: 3.0, z: 0, yaw: 90 }],
        clips: [clip(S('raider_idle', 'KB_idle_raider_prowl'), 0, { out: 0.8, loop: true }), clip('KB_def_chain_close__raider', 0.8), clip(S('react_tackled', 'KB_react_tackled'), 4.0)] },
      { name: 'Left cover', kit: { team: 1, player: 4 }, path: [{ t: 0, x: 4.0, z: -0.45, yaw: -90 }],
        clips: [clip(S('def_ready', 'KB_idle_def_ready'), 0, { out: 0.8, loop: true }), clip(S('def_chain_close', 'KB_def_chain_close__left_cover'), 0.8), clip(S('cel_super_tackle', 'KB_cel_super_tackle__defender_1'), 4.6)] },
      { name: 'Right cover', kit: { team: 1, player: 5 }, path: [{ t: 0, x: 4.0, z: 0.45, yaw: -90 }],
        clips: [clip(S('def_ready', 'KB_idle_def_ready'), 0, { out: 0.8, loop: true }), clip('KB_def_chain_close__right_cover', 0.8), clip('KB_cel_super_tackle__defender_2', 4.6)] },
      { name: 'Right corner', kit: { team: 1, player: 3 }, path: [{ t: 0, x: 0.85, z: 0.15, yaw: 90 }],
        clips: [clip(S('def_ready', 'KB_idle_def_ready'), 0, { out: 1.3, loop: true }), clip(S('def_thigh_dive', 'KB_def_thigh_dive__defender'), 1.3), clip('KB_cel_chest_thump', 4.6)] },
    ],
    timeWarp: [{ t: 1.6, rate: 1 }, { t: 2.0, rate: 0.4 }, { t: 4.0, rate: 0.4 }, { t: 4.6, rate: 1 }],
    events: [{ t: 0, name: 'Replay sting' }, { t: 2.4, name: 'Chain locks' }, { t: 4.2, name: 'Super tackle' }, { t: 5.6, name: 'Celebration' }],
  };
  return { toe_touch_replay: toe, super_tackle_replay: sup };
}
