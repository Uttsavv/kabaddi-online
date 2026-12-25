import type { Temper } from '../contract.ts';
import type { Body } from './body.ts';
import { J, JOINTS } from './db.ts';
import { clamp, damp, lerp, qaxis, qcopy, qexp, qlog, qmul, qnorm, qrot, qset } from './math.ts';

type Triple = readonly [number, number, number];
type Hold = 'hang' | 'hip' | 'fold' | 'under' | 'crown' | 'thigh';
type Turned = 'hips' | 'spine1' | 'chest' | 'neck' | 'thighL' | 'calfL' | 'thighR' | 'calfR';

export interface Stance {
  readonly temper: Temper;
  /** Degrees about x, y and z from standing to attention. The feet are laid flat, turned out by `out`. */
  readonly turns: Readonly<Partial<Record<Turned, Triple>>>;
  readonly out: readonly [number, number];
  readonly hands: readonly [Hold, Hold];
  readonly fist: number;
}

/** How each kind of man waits, his own way and not a neighbour's. */
export const STANCES: readonly Stance[] = [
  { temper: 'locked', turns: { hips: [15, 0, 0], spine1: [5, 0, 0], neck: [-6, 0, 0], thighL: [-36, 10, 9], calfL: [30, 0, 0], thighR: [-32, -10, -9], calfR: [26, 0, 0] }, out: [14, 14], hands: ['hang', 'hang'], fist: 0.8 },
  { temper: 'locked', turns: { hips: [24, 0, 0], spine1: [10, 0, 0], neck: [-24, 0, 0], thighL: [-64, 12, 10], calfL: [58, 0, 0], thighR: [-60, -12, -10], calfR: [54, 0, 0] }, out: [16, 16], hands: ['thigh', 'thigh'], fist: 0.25 },
  { temper: 'serious', turns: { hips: [0, 4, 0], thighL: [-3, 4, 6], calfL: [5, 0, 0], thighR: [-4, -4, -6], calfR: [6, 0, 0] }, out: [12, 12], hands: ['under', 'fold'], fist: 0.3 },
  { temper: 'serious', turns: { hips: [2, -8, 0], chest: [0, 6, 0], thighL: [-12, 6, 7], calfL: [12, 0, 0], thighR: [4, -8, -6], calfR: [4, 0, 0] }, out: [10, 20], hands: ['hip', 'hip'], fist: 0.45 },
  { temper: 'loose', turns: { hips: [-2, 0, 6], spine1: [2, 0, -6], chest: [2, 4, -4], neck: [0, -6, 4], thighL: [2, 2, -4], calfL: [2, 0, 0], thighR: [-22, -14, -14], calfR: [30, 0, 0] }, out: [6, 28], hands: ['hang', 'hip'], fist: 0.2 },
  { temper: 'loose', turns: { hips: [-3, 0, -5], spine1: [2, 0, 5], chest: [4, -8, 4], neck: [2, 8, -3], thighL: [-16, 12, 12], calfL: [24, 0, 0], thighR: [3, 0, 3], calfR: [2, 0, 0] }, out: [26, 6], hands: ['hang', 'hang'], fist: 0.15 },
  { temper: 'joker', turns: { hips: [-2, -12, -4], spine1: [0, 8, 4], chest: [-4, 14, 3], neck: [2, -8, 4], thighL: [-20, 14, 10], calfL: [26, 0, 0], thighR: [3, -4, 1], calfR: [3, 0, 0] }, out: [24, 10], hands: ['hang', 'hip'], fist: 0.35 },
  { temper: 'joker', turns: { hips: [-3, 6, 4], spine1: [-3, 0, -4], chest: [-6, -6, -2], neck: [4, 4, 0], thighL: [2, 4, 0], calfL: [2, 0, 0], thighR: [-14, -12, -12], calfR: [20, 0, 0] }, out: [10, 24], hands: ['crown', 'crown'], fist: 0.3 },
];

const DEG = Math.PI / 180;
const q = new Float64Array(4), r = new Float64Array(4), want = new Float64Array(4);
const v = new Float64Array(3), at = new Float64Array(3);

function turned(out: Float64Array, [x, y, z]: Triple): void {
  qaxis(out, 0, 1, 0, 0, x * DEG);
  qaxis(r, 0, 0, 1, 0, y * DEG); qmul(out, 0, r, 0, out, 0);
  qaxis(r, 0, 0, 0, 1, z * DEG); qmul(out, 0, r, 0, out, 0);
}

/** One frame of a stance on the captured man: a turn for every joint, and the hips where the lower foot stands flat. */
export function stood(s: Stance, rest: Float32Array, rot: Float32Array, hips: Float32Array): void {
  const local = new Float64Array(JOINTS * 4), leg = new Float64Array(4), feet = [0, 0], reach = [0, 0];
  for (let j = 0; j < JOINTS; j++) local[j * 4 + 3] = 1;
  for (const [name, t] of Object.entries(s.turns) as [Turned, Triple][]) { turned(q, t); qcopy(local, J[name] * 4, q, 0); }
  turned(q, [4, -10, -76]); qcopy(local, J.upperArmL * 4, q, 0);
  turned(q, [4, 10, 76]); qcopy(local, J.upperArmR * 4, q, 0);
  turned(q, [0, -18, 0]); qcopy(local, J.foreArmL * 4, q, 0);
  turned(q, [0, 18, 0]); qcopy(local, J.foreArmR * 4, q, 0);
  for (let e = 0; e < 2; e++) {
    const thigh = J.thighL + e * 4, ankle = thigh + 2;
    qcopy(leg, 0, local, 0);
    let x = 0, y = 0;
    for (let j = thigh; j <= ankle; j++) {
      const parent = j === thigh ? J.hips : j - 1;
      qrot(v, 0, leg, 0, rest[j * 3] - rest[parent * 3], rest[j * 3 + 1] - rest[parent * 3 + 1], rest[j * 3 + 2] - rest[parent * 3 + 2]);
      x += v[2]; y += v[1];
      if (j < ankle) qmul(leg, 0, leg, 0, local, j * 4);
    }
    qaxis(q, 0, 0, 1, 0, (e ? -1 : 1) * s.out[e] * DEG);
    qset(r, 0, -leg[0], -leg[1], -leg[2], leg[3]);
    qmul(local, ankle * 4, r, 0, q, 0);
    feet[e] = y; reach[e] = x;
  }
  rot.set(local);
  hips[0] = 0; hips[1] = rest[J.footL * 3 + 1] - Math.min(feet[0], feet[1]); hips[2] = -(reach[0] + reach[1]) / 2;
}

interface Grip { from: 'hips' | 'chest' | 'head'; at: Triple; fingers: Triple; palm: Triple; elbow: Triple }

/** Where the wrist of a left hand goes from a joint, in metres on a man of 1.80, and which way its fingers, palm and elbow point. */
const GRIPS: Readonly<Record<Exclude<Hold, 'hang' | 'thigh'>, Grip>> = {
  hip: { from: 'hips', at: [0.235, 0.12, -0.035], fingers: [-0.16, -0.42, 0.9], palm: [-1, -0.05, -0.2], elbow: [0.85, 0, -0.55] },
  fold: { from: 'chest', at: [-0.15, -0.07, 0.215], fingers: [-0.85, 0.3, -0.45], palm: [-0.4, -0.1, -1], elbow: [0.6, -0.8, 0.35] },
  under: { from: 'chest', at: [-0.13, -0.17, 0.115], fingers: [-0.95, 0.1, -0.3], palm: [-0.2, 0.1, -1], elbow: [0.5, -1, -0.1] },
  crown: { from: 'head', at: [0.1, 0.165, 0], fingers: [-0.95, 0.05, 0.1], palm: [-0.1, -1, 0], elbow: [1, 0.1, 0] },
};
const CLOSED: Readonly<Record<Hold, number>> = { hang: 0, thigh: 0.45, hip: 0.35, fold: 0.65, under: 0.35, crown: 0.25 };

/** The hands of a man standing in his own way: on his hips, folded, on his knees. */
export class Rest {
  readonly grip = [0, 0];
  private readonly weight = [0, 0];
  private readonly held: [Hold, Hold] = ['hang', 'hang'];

  update(b: Body, stance: Stance | undefined, mirror: number, dt: number): void {
    for (let e = 0; e < 2; e++) {
      const next = stance?.hands[mirror ? 1 - e : e] ?? 'hang', on = next !== 'hang' && next === this.held[e];
      if (!on && this.weight[e] < 0.03) this.held[e] = next;
      this.weight[e] += ((on ? 1 : 0) - this.weight[e]) * damp(on ? 0.13 : 0.07, dt);
      const w = this.weight[e], hold = this.held[e];
      this.grip[e] = w * CLOSED[hold];
      if (hold !== 'hang' && w > 0.02) this.place(b, e, hold, w);
    }
  }

  private place(b: Body, e: number, hold: Exclude<Hold, 'hang'>, w: number): void {
    const m = e ? -1 : 1, a = J.upperArmL + e * 4, h = (a + 2) * 3, k = b.scale;
    let g: Omit<Grip, 'from'>, frame: number = J.hips;
    if (hold === 'thigh') {
      const t = J.thighL + e * 4;
      g = { at: [0.02, 0.1, 0.075], fingers: [-0.35, -0.75, 0.55], palm: [0, -0.62, -0.78], elbow: [0.8, 0.1, -0.5] };
      const o = (t + 1) * 3, x = b.p[t * 3] - b.p[o], y = b.p[t * 3 + 1] - b.p[o + 1], z = b.p[t * 3 + 2] - b.p[o + 2], l = Math.hypot(x, y, z);
      for (let i = 0; i < 3; i++) at[i] = b.p[o + i] + ([x, y, z][i] / l) * 0.13 * k;
      qrot(v, 0, b.g, t * 4, m * 0.012, 0, 0.082);
    } else {
      const grip = GRIPS[hold];
      g = grip; frame = J[grip.from];
      for (let i = 0; i < 3; i++) at[i] = b.p[frame * 3 + i];
      qrot(v, 0, b.g, frame * 4, m * g.at[0] * k, g.at[1] * k, g.at[2] * k);
    }
    for (let i = 0; i < 3; i++) at[i] += v[i];
    qrot(v, 0, b.g, frame * 4, m * g.elbow[0], g.elbow[1], g.elbow[2]);
    b.limb(a, lerp(b.p[h], at[0], w), lerp(b.p[h + 1], at[1], w), lerp(b.p[h + 2], at[2], w), v[0], v[1], v[2], w);
    basis(want, m, g.fingers, g.palm);
    qmul(want, 0, b.g, frame * 4, want, 0);
    const o = (a + 2) * 4;
    qset(r, 0, -b.g[o], -b.g[o + 1], -b.g[o + 2], b.g[o + 3]);
    qmul(q, 0, want, 0, r, 0);
    if (q[3] < 0) for (let i = 0; i < 4; i++) q[i] = -q[i];
    qlog(v, 0, q, 0);
    qexp(q, 0, v[0] * w, v[1] * w, v[2] * w);
    qmul(b.g, o, q, 0, b.g, o);
    qnorm(b.g, o);
  }
}

/** The turn that takes a hand from the T pose, fingers out and palm down, to these fingers and this palm; both are given for a left hand. */
function basis(out: Float64Array, m: number, fingers: Triple, palm: Triple): void {
  const fl = Math.hypot(...fingers), fx = (m * fingers[0]) / fl, fy = fingers[1] / fl, fz = fingers[2] / fl;
  const d = m * palm[0] * fx + palm[1] * fy + palm[2] * fz;
  let nx = m * palm[0] - fx * d, ny = palm[1] - fy * d, nz = palm[2] - fz * d;
  const nl = Math.hypot(nx, ny, nz);
  nx /= nl; ny /= nl; nz /= nl;
  const xx = m * fx, xy = m * fy, xz = m * fz, yx = -nx, yy = -ny, yz = -nz, zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx;
  const trace = xx + yy + zz, w = Math.sqrt(Math.max(0, 1 + trace)) / 2, sign = (s: number): number => (s < 0 ? -1 : 1);
  out[3] = w;
  out[0] = (Math.sqrt(Math.max(0, 1 + xx - yy - zz)) / 2) * sign(yz - zy);
  out[1] = (Math.sqrt(Math.max(0, 1 - xx + yy - zz)) / 2) * sign(zx - xz);
  out[2] = (Math.sqrt(Math.max(0, 1 - xx - yy + zz)) / 2) * sign(xy - yx);
  const l = clamp(Math.hypot(out[0], out[1], out[2], out[3]), 1e-6, 9);
  for (let i = 0; i < 4; i++) out[i] /= l;
}
