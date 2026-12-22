// What a kabaddi player's body does in each moment. Pure data and functions of time: metres and radians in his own space.
// Authored for a man leading with his left side. `mirror` gives the other one.
export const KEYS = [
  'hx', 'hy', 'hz', 'hp', 'hw', 'hr', // hips: place, pitch forward, turn left, roll
  'cp', 'cw', 'cr', 'nod', // chest pitch, turn, roll, and the head's own tilt
  'lx', 'ly', 'lz', 'le', 'lp', 'lc', // left hand from the shoulder line, elbow out, palm (0 down, 1 ahead, 2 inward), finger curl
  'rx', 'ry', 'rz', 're', 'rp', 'rc',
  'sw', 'sl', 'toe', // stance half-width, left foot forward, toes out
  'ff', // 0 the feet walk the ground, 1 they go where the pose says
  'ax', 'ay', 'az', 'ap', 'bx', 'by', 'bz', 'bp', // left foot, right foot and their pitch
];
export const STAND = {
  hx: 0, hy: 0.93, hz: 0, hp: 0.04, hw: 0, hr: 0, cp: 0.02, cw: 0, cr: 0, nod: 0,
  lx: 0.3, ly: -0.47, lz: 0.06, le: 0.35, lp: 2, lc: 0.35, rx: -0.3, ry: -0.47, rz: 0.06, re: 0.35, rp: 2, rc: 0.35,
  sw: 0.14, sl: 0.04, toe: 0.2, ff: 0, ax: 0.14, ay: 0.08, az: 0, ap: 0, bx: -0.14, by: 0.08, bz: 0, bp: 0,
};
const pose = (o) => ({ ...STAND, ...o });
const PAIRS = KEYS.filter((k) => /^[la]/.test(k)).map((k) => [k, { l: 'r', a: 'b' }[k[0]] + k.slice(1)]).filter(([, r]) => KEYS.includes(r));
export function mirror(p) {
  const o = { ...p };
  for (const [l, r] of PAIRS) { const x = /x$/.test(l) ? -1 : 1; o[l] = x * p[r]; o[r] = x * p[l]; }
  for (const k of ['hx', 'hw', 'hr', 'cw', 'cr', 'sl']) o[k] = -p[k];
  return o;
}
export const mix = (a, b, k) => { const o = {}; for (const n of KEYS) o[n] = a[n] + (b[n] - a[n]) * k; return o; };
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const ease = (v) => { const u = clamp01(v); return u * u * (3 - 2 * u); };
/** Rises over a..b, falls over c..d. */
export const pulse = (t, a, b, c, d) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)));
const { sin, cos, PI } = Math;

// ---- ready stances
export const PROWL = pose({
  hy: 0.79, hz: -0.05, hp: 0.36, cp: 0.42, cw: -0.3, hw: -0.16, nod: -0.05,
  lx: 0.36, ly: -0.1, lz: 0.46, le: 0.5, lp: 0.5, lc: 0.08, rx: -0.5, ry: -0.2, rz: 0.12, re: 0.75, rp: 0.35, rc: 0.1,
  sw: 0.24, sl: 0.2, toe: 0.3,
});
export const GUARD = pose({
  hy: 0.71, hz: -0.1, hp: 0.5, cp: 0.55, nod: -0.05,
  lx: 0.52, ly: -0.26, lz: 0.32, le: 0.7, lp: 0.8, lc: 0.12, rx: -0.52, ry: -0.26, rz: 0.32, re: 0.7, rp: 0.8, rc: 0.12,
  sw: 0.33, sl: 0.08, toe: 0.42,
});
const RUN = pose({ hy: 0.86, hz: 0.02, hp: 0.3, cp: 0.34, sw: 0.09, sl: 0, toe: 0.04, lc: 0.55, rc: 0.55, le: 0.35, re: 0.35, lp: 2, rp: 2 });

/** Arms drive against the legs. `swing` is the left leg's place, -1 behind to 1 ahead. */
export function run(swing, k) {
  const l = -swing, r = swing;
  const arm = (s) => ({ y: -0.27 + 0.16 * Math.max(0, s) - 0.02 * s, z: 0.1 + 0.27 * s });
  const a = arm(l), b = arm(r);
  return mix(PROWL, { ...RUN, cw: -0.26 * swing, hw: 0.14 * swing, lx: 0.27 - 0.08 * Math.max(0, l), ly: a.y, lz: a.z, rx: -0.27 + 0.08 * Math.max(0, r), ry: b.y, rz: b.z }, k);
}

// ---- raider
export function tag(t, reach) {
  const k = pulse(t, 0.0, 0.13, 0.25, 0.46), back = pulse(t, 0, 0.05, 0.06, 0.12);
  return mix(PROWL, pose({
    hy: 0.7, hz: 0.1, hp: 0.42, cp: 0.62, cw: -0.75, hw: -0.4, cr: 0.1, lx: 0.16, ly: -0.02 - 0.12 * (1 - reach), lz: 0.68, le: 0.3, lp: 0, lc: 0,
    rx: -0.62, ry: 0.02, rz: -0.28, re: 0.8, rp: 0, rc: 0.1, sw: 0.22, sl: 0.34,
  }), k - 0.25 * back);
}
export function kick(t) {
  const load = pulse(t, 0, 0.1, 0.1, 0.2), k = pulse(t, 0.08, 0.2, 0.32, 0.6);
  const cock = { ...PROWL, hy: 0.74, hz: -0.06, ff: 1, ax: 0.12, az: 0.02, bx: -0.12, by: 0.42, bz: 0.02, bp: 0.6, cw: 0.35 };
  const out = pose({
    hy: 0.86, hz: 0, hp: -0.42, hw: 0.55, cp: -0.38, cw: 0.2, cr: 0.12, nod: 0.35, ff: 1, ax: 0.04, ay: 0.08, az: -0.04, bx: -0.1, by: 0.78, bz: 0.92, bp: -0.5,
    lx: 0.6, ly: 0.02, lz: 0.1, le: 0.8, lp: 0, rx: -0.52, ry: -0.12, rz: -0.3, re: 0.8, rp: 0,
  });
  return mix(mix(PROWL, cock, Math.max(load, k)), out, k);
}
/** Dubki: folds under the joined hands with a hand near the mat and drives out the other side. */
export function duck(t) {
  return mix(PROWL, pose({
    hy: 0.43, hz: -0.12, hp: 1.0, cp: 1.22, cw: 0.25, nod: -0.5, lx: 0.3, ly: -0.38, lz: 0.3, le: 0.6, lp: 0, lc: 0.1, rx: -0.42, ry: -0.3, rz: 0.1, re: 0.7, rp: 0,
    sw: 0.27, sl: 0.42, toe: 0.4,
  }), pulse(t, 0, 0.11, 0.3, 0.5));
}
/** Frog jump: both knees come up and the chase goes under. */
export function jump(t) {
  const u = clamp01(t / 0.4), air = 4 * u * (1 - u), k = pulse(t, 0, 0.08, 0.32, 0.46), y = 0.62 * air;
  return mix(PROWL, pose({
    hy: 0.8 + y, hz: 0, hp: 0.5, cp: 0.62, nod: -0.3, ff: 1, ax: 0.2, ay: 0.09 + y + 0.24 * air, az: 0.05, ap: 0.55 * air, bx: -0.2, by: 0.09 + y + 0.2 * air, bz: -0.12, bp: 0.75 * air,
    lx: 0.55, ly: 0.12, lz: 0.3, le: 0.8, lp: 0, rx: -0.55, ry: 0.12, rz: 0.2, re: 0.8, rp: 0,
  }), k);
}
/** Side step: the hips go first and the chest stays behind. `s` is 1 to his left. */
export function sidestep(t, s) {
  const p = mix(PROWL, pose({
    hy: 0.68, hx: 0.12, hp: 0.35, hr: -0.24, cp: 0.4, cr: 0.36, cw: 0.35, lx: 0.52, ly: -0.12, lz: 0.2, le: 0.8, lp: 1, rx: -0.5, ry: 0.14, rz: 0.2, re: 0.9, rp: 1, sw: 0.34, sl: 0,
  }), pulse(t, 0, 0.09, 0.26, 0.5));
  return s > 0 ? p : mirror(p);
}
/** Held: every muscle pulls for the line. `free` is the tug, 0 pinned to 1 loose. */
export function held(t, free, low) {
  const f = 1 - free, w = sin(t * 13), v = sin(t * 8.1 + 1);
  return pose({
    hy: 0.78 - 0.24 * f - (low ? 0.08 : 0) + 0.02 * w, hz: 0.06, hp: 0.62 + 0.3 * f, hr: 0.09 * v, hw: 0.16 * w, cp: 0.8 + 0.36 * f + 0.05 * w, cw: -0.4 + 0.24 * v, cr: 0.12 * w, nod: -0.5,
    lx: 0.16, ly: 0.02 + 0.06 * w, lz: 0.62, le: 0.4, lp: 0, lc: 0.15 + 0.2 * w, rx: -0.44, ry: -0.16 - 0.08 * v, rz: 0.26 + 0.14 * w, re: 0.9, rp: 0, rc: 0.4,
    sw: 0.27, sl: 0.3, toe: 0.3,
  });
}
export const PRONE = pose({
  hy: 0.2, hz: -0.1, hp: 1.42, cp: 1.36, cw: 0.12, nod: -0.75, lx: 0.24, ly: -0.05, lz: 0.5, le: 0.8, lp: 0, lc: 0.2, rx: -0.4, ry: -0.08, rz: 0.24, re: 0.9, rp: 0, rc: 0.3,
  ff: 1, ax: 0.18, ay: 0.1, az: -0.9, ap: 1.35, bx: -0.17, by: 0.1, bz: -0.86, bp: 1.35,
});
/** He gets a hand to the line with the pile still on his back. */
export const STRETCH = { ...PRONE, cp: 1.2, cw: -0.5, nod: -0.7, lx: 0.12, ly: -0.02, lz: 0.72, le: 0.3, lc: 0 };
/** The raider's mark of respect: a hand to the mat, then to the forehead. */
export function respect(t) {
  const down = pulse(t, 0.25, 0.62, 0.8, 1.15), head = pulse(t, 0.85, 1.15, 1.35, 1.7);
  const p = mix(STAND, pose({ hy: 0.44, hz: -0.14, hp: 0.86, cp: 1.12, nod: 0.1, sl: 0.32, sw: 0.2, lx: 0.12, ly: -0.52, lz: 0.2, lp: 0, lc: 0, rx: -0.3, ry: -0.3, rz: 0.24, re: 0.8 }), down);
  return mix(p, { ...p, lx: 0.05, ly: 0.12, lz: 0.2, le: 0.9, lp: 2, nod: 0.25 }, head);
}

// ---- defender
const LUNGE = { // from the wind-up into each hold
  ankle: pose({ hy: 0.42, hz: -0.1, hp: 1.15, cp: 1.3, nod: -0.7, lx: 0.2, ly: -0.36, lz: 0.5, lp: 2, rx: -0.2, ry: -0.36, rz: 0.5, rp: 2, le: 0.6, re: 0.6, lc: 0.2, rc: 0.2, sw: 0.24, sl: 0.4 }),
  thigh: pose({ hy: 0.55, hz: -0.06, hp: 0.85, cp: 1.0, nod: -0.6, lx: 0.3, ly: -0.26, lz: 0.5, lp: 2, rx: -0.3, ry: -0.26, rz: 0.5, rp: 2, le: 0.7, re: 0.7, sw: 0.24, sl: 0.4 }),
  waist: pose({ hy: 0.72, hz: 0, hp: 0.5, cp: 0.62, nod: -0.35, lx: 0.34, ly: -0.2, lz: 0.5, lp: 2, rx: -0.34, ry: -0.2, rz: 0.5, rp: 2, le: 0.8, re: 0.8, sw: 0.2, sl: 0.3 }),
  push: pose({ hy: 0.74, hz: 0.04, hp: 0.44, cp: 0.5, nod: -0.3, lx: 0.2, ly: -0.06, lz: 0.58, lp: 1, rx: -0.2, ry: -0.06, rz: 0.58, rp: 1, le: 0.6, re: 0.6, lc: 0, rc: 0, sw: 0.18, sl: 0.4 }),
};
/** Flat out in the air, arms first. `u` runs over the flight. */
export function dive(u) {
  const y = 0.66 - 0.42 * u * u;
  return pose({
    hy: y, hz: -0.12, hp: 1.2 + 0.22 * u, cp: 1.25 + 0.1 * u, nod: -0.85, lx: 0.2, ly: -0.12, lz: 0.62, le: 0.6, lp: 2, lc: 0.1, rx: -0.2, ry: -0.12, rz: 0.62, re: 0.6, rp: 2, rc: 0.1,
    ff: ease(u * 5), ax: 0.12, ay: y - 0.05 + 0.12 * (1 - u), az: -0.95, ap: 1.3, bx: -0.14, by: y - 0.12, bz: -0.8, bp: 1.4,
  });
}
export function tackle(kind, t, wind, live) {
  const coil = { ...GUARD, hy: 0.6, hz: -0.16, cp: 0.72, lx: 0.44, lz: 0.16, rx: -0.44, rz: 0.16 };
  if (t < wind) return mix(GUARD, coil, ease(t / (wind * 0.7)));
  const u = (t - wind) / live;
  return kind === 'dive' ? mix(coil, dive(u), ease(u * 4)) : mix(coil, LUNGE[kind] ?? LUNGE.waist, ease(u * 3));
}
export function hold(kind, t) {
  const w = 0.02 * sin(t * 15);
  const kneel = { ff: 1, ay: 0.1, az: -0.52, ap: 1.0, ax: 0.2, bx: -0.24, by: 0.1, bz: -0.66, bp: 1.1 };
  switch (kind) {
    case 'ankle': return { ...LUNGE.ankle, ...kneel, hy: 0.34 + w, hz: -0.26, hp: 1.2, cp: 1.34, nod: -0.35, lc: 0.85, rc: 0.85 };
    case 'dive': return { ...PRONE, hy: 0.2 + w, hz: -0.42, az: -1.2, bz: -1.12, cp: 1.3, nod: -0.4, lx: 0.12, lz: 0.6, rx: -0.12, rz: 0.6, ry: -0.05, lc: 0.85, rc: 0.85, lp: 2, rp: 2, re: 0.7 };
    case 'thigh': return { ...LUNGE.thigh, hy: 0.52 + w, hz: -0.12, hp: 0.95, cp: 1.12, cw: 0.2, nod: -0.25, lc: 0.7, rc: 0.7 };
    default: return { ...LUNGE.waist, hy: 0.68 + w, hz: -0.06, hp: 0.62, cp: 0.74, cw: 0.16, nod: -0.1, lc: 0.7, rc: 0.7 };
  }
}
export function hop(t) {
  const y = 0.2 * pulse(t, 0, 0.12, 0.12, 0.28);
  return mix(GUARD, { ...GUARD, hy: 0.76 + y, hz: -0.06, hp: 0.16, cp: 0.12, ff: 1, ax: 0.3, ay: 0.09 + y * 1.1, az: 0.14, ap: 0.3, bx: -0.3, by: 0.09 + y * 0.9, bz: 0.05, bp: 0.3, lx: 0.56, ly: 0, lz: 0.02, rx: -0.56, ry: 0, rz: 0.02 }, pulse(t, 0, 0.08, 0.2, 0.42));
}
/** On the mat after a miss, then one knee and up. */
export function down(kind, t, wind) {
  const up = ease((t - wind * 0.45) / (wind * 0.55));
  const lie = kind === 'torn' ? pose({
    hy: 0.24, hz: -0.1, hp: -0.75, cp: -0.35, nod: 0.5, lx: 0.44, ly: -0.42, lz: -0.3, le: 0.5, lp: 0, rx: -0.44, ry: -0.42, rz: -0.3, re: 0.5, rp: 0, ff: 1, ax: 0.22, ay: 0.09, az: 0.5, ap: -0.2, bx: -0.22, by: 0.09, bz: 0.34, bp: 0,
  }) : { ...PRONE, nod: -0.5, lz: 0.62 - 0.3 * ease(t * 3), ly: -0.12 };
  const knee = pose({ hy: 0.5, hz: -0.1, hp: 0.5, cp: 0.6, nod: -0.3, ff: 1, ax: 0.18, ay: 0.08, az: 0.22, bx: -0.18, by: 0.1, bz: -0.5, bp: 1.1, lx: 0.3, ly: -0.36, lz: 0.3, rx: -0.3, ry: -0.42, rz: 0.2, lp: 0, rp: 0 });
  return up < 0.5 ? mix(lie, knee, ease(up * 2)) : mix(knee, GUARD, ease(up * 2 - 1));
}
export function stumble(t, wind) {
  const k = 1 - ease(t / wind), s = sin(t * 17);
  return mix(GUARD, pose({ hy: 0.78, hp: -0.1, hr: 0.16 * s, cp: -0.12, cr: -0.3 * s, cw: 0.5, nod: 0.1, lx: 0.6, ly: 0.12 + 0.12 * s, lz: 0.1, le: 0.8, lp: 0, rx: -0.55, ry: 0.02 - 0.14 * s, rz: -0.1, re: 0.8, rp: 0, sw: 0.26, sl: -0.2 }), k);
}

// ---- off the ball
export const SEATED = pose({
  hy: 0.17, hz: -0.1, hp: -0.06, cp: 0.24, nod: 0, ff: 1, ax: 0.12, ay: 0.09, az: 0.34, ap: 0.25, bx: -0.12, by: 0.09, bz: 0.28, bp: 0.25, lx: 0.3, ly: -0.34, lz: 0.26, le: 0.9, lp: 0, rx: -0.3, ry: -0.34, rz: 0.26, re: 0.9, rp: 0, toe: 0.9,
});
export function cheer(n, t) {
  const b = Math.abs(sin(t * 5.2)), s = sin(t * 10.4);
  switch (n % 4) {
    case 0: { // the thigh slap: one knee up, one hand down on it, the other to the crowd
      const u = (t * 1.25) % 1, slap = pulse(u, 0.16, 0.36, 0.44, 0.66);
      return mix(pose({ hy: 0.88, cp: -0.05, hp: 0, lx: 0.4, ly: 0.35, lz: 0.2, lp: 1, rx: -0.38, ry: 0.4, rz: 0.12, rp: 1, le: 0.7, re: 0.7 }),
        pose({ hy: 0.86, hp: 0.12, cp: 0.25, ff: 1, ax: 0.13, ay: 0.46, az: 0.34, ap: 0.5, bx: -0.1, lx: 0.16, ly: -0.38, lz: 0.34, lp: 0, lc: 0, le: 0.8, rx: -0.44, ry: 0.42, rz: 0.14, rp: 1, re: 0.6, nod: -0.2 }), slap);
    }
    case 1: return pose({ hy: 0.9 + 0.14 * b, hp: -0.06, cp: -0.16, nod: -0.25, ff: ease(b * 4), ay: 0.08 + 0.12 * b, by: 0.08 + 0.1 * b, ap: 0.4 * b, bp: 0.4 * b, bz: -0.08, lx: 0.26, ly: 0.42 + 0.06 * s, lz: 0.08, lp: 1, lc: 0.95, rx: -0.26, ry: 0.42 - 0.06 * s, rz: 0.08, rp: 1, rc: 0.95, le: 0.6, re: 0.6 });
    case 2: return pose({ hy: 0.8, hp: 0.2, cp: 0.12 + 0.06 * s, nod: -0.4, sw: 0.32, lx: 0.44, ly: -0.12 + 0.03 * s, lz: 0.24, lp: 2, lc: 1, rx: -0.44, ry: -0.12 + 0.03 * s, rz: 0.24, rp: 2, rc: 1, le: 1, re: 1 });
    default: return pose({ hy: 0.91, hp: -0.05, cp: -0.14, cw: 0.3 * sin(t * 2), nod: -0.2, lx: 0.62, ly: 0.1, lz: 0.12, lp: 1, lc: 0, rx: -0.62, ry: 0.1, rz: 0.12, rp: 1, rc: 0, sw: 0.24 });
  }
}
export function sad(n, t) {
  if (n % 2) return pose({ hy: 0.86, hp: 0.5, cp: 0.72, nod: 0.3 + 0.05 * sin(t * 3), sw: 0.2, lx: 0.22, ly: -0.42, lz: 0.1, lp: 0, le: 0.9, rx: -0.22, ry: -0.42, rz: 0.1, rp: 0, re: 0.9 });
  return pose({ hy: 0.92, hp: 0.02, cp: 0.1, nod: 0.45, lx: 0.25, ly: -0.42, lz: 0.02, le: 1.2, lp: 2, lc: 0.4, rx: -0.25, ry: -0.42, rz: 0.02, re: 1.2, rp: 2, rc: 0.4, sw: 0.17 });
}
export const breathe = (p, t, n, k = 1) => ({ ...p, hy: p.hy + 0.008 * k * sin(t * 2.4 + n), cp: p.cp + 0.02 * k * sin(t * 2.4 + n + 0.6), hx: p.hx + 0.015 * k * sin(t * 0.9 + n * 2), ly: p.ly + 0.012 * k * cos(t * 2.1 + n), ry: p.ry + 0.012 * k * sin(t * 1.9 + n) });
export const TAU = 2 * PI;
