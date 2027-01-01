import { BONES, BONE_COUNT } from '../contract.ts';
import type { Bone, Girth, Pose, Skeleton } from '../contract.ts';
import { J, JOINTS, overRoll, PARENT } from './db.ts';
import type { MotionDb } from './db.ts';
import { PART_COUNT, spare, sunk, THIGH_PARTS, TRUNK } from './girth.ts';
import { rangeOf } from './range.ts';
import type { Range } from './range.ts';
import { clamp, hypot, qaxis, qbetween, qcopy, qdiv, qlog, qmix, qmul, qnorm, qrot, qset, qturn, smooth, wrap } from './math.ts';

const BONE = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;
const CAPTURED: readonly number[] = (Object.keys(J) as (keyof typeof J)[]).map((n) => BONE[n]);
const BONE_PARENT: readonly number[] = BONES.map(([, p]) => (p === null ? -1 : BONE[p]));
const ALIGN: readonly (readonly [number, number])[] = [
  [J.upperArmL, J.foreArmL], [J.foreArmL, J.handL], [J.upperArmR, J.foreArmR], [J.foreArmR, J.handR],
  [J.thighL, J.calfL], [J.calfL, J.footL], [J.thighR, J.calfR], [J.calfR, J.footR],
];

const q0 = new Float64Array(4);
const q1 = new Float64Array(4);
const v0 = new Float64Array(3);
const v1 = new Float64Array(3);
const thumbs = new Float64Array(12);
const bent = new Float64Array(12);
const fanned = new Float64Array(4);

type Turn = readonly [x: number, y: number, z: number, degrees: number];
const FINGERS = ['index', 'fingers', 'ring', 'little'] as const;
const hinged = (turns: readonly Turn[]) => turns.map(([x, y, z, d]) => { const l = hypot(x, y, z); return [x / l, y / l, z / l, d * Math.PI / 180] as const; });
/** How each finger of a left hand closes into a fist, knuckle to tip: the hinge of each joint and the degrees it turns; then how far it runs ahead of the others on the way, and the radians it fans out. */
const CLOSE = {
  index: { turns: hinged([[-0.05, 0.18, -0.98, 70], [-0.07, 0.13, -0.99, 90], [-0.12, 0.1, -0.99, 60]]), ahead: -0.32, fan: -0.13 },
  fingers: { turns: hinged([[-0.11, 0.11, -0.99, 75], [-0.12, 0.08, -0.99, 95], [-0.13, 0.01, -0.99, 70]]), ahead: -0.06, fan: -0.02 },
  ring: { turns: hinged([[-0.26, 0.02, -0.97, 75], [-0.26, -0.05, -0.96, 95], [-0.21, -0.06, -0.98, 75]]), ahead: 0.16, fan: 0.09 },
  little: { turns: hinged([[-0.27, -0.12, -0.96, 70], [-0.35, -0.19, -0.92, 92], [-0.26, -0.19, -0.95, 65]]), ahead: 0.34, fan: 0.2 },
} as const;
/** The curl that makes a fist. */
const FIST = 1.55;
/** A left thumb, root to tip: beside the forefinger, stretched away, round something held, and over a fist. */
const THUMB = {
  beside: thumbed([0.86, -0.46, 0.27], 14, 16), wide: thumbed([0.71, -0.43, 0.56], -4, -8), grip: thumbed([0.62, -0.78, 0.2], 24, 28),
  over: Float64Array.of(0.3055, -0.0777, -0.1357, 0.9393, 0.1323, 0.4668, -0.0004, 0.8744, 0.1634, 0.3652, 0.0683, 0.9139),
} as const;
function thumbed([x, y, z]: readonly [number, number, number], middle: number, tip: number): Float64Array {
  const q = new Float64Array(12);
  qbetween(q, 0, 0.75, -0.5, 0.44, x, y, z);
  hinged([[0.44, 0.9, -0.05, middle], [0.42, 0.89, 0.16, tip]]).forEach((t, i) => qaxis(q, i * 4 + 4, ...t));
  return q;
}
const JOINTED = (['L', 'R'] as const).map((s) => ({ thumb: ([1, 2, 3] as const).map((i) => BONE[`thumb${i}${s}`]), fingers: FINGERS.map((f) => ([1, 2, 3] as const).map((i) => BONE[`${f}${i}${s}`])) }));

/** Bones whose turns come out of `close`, which leaves them normal. */
const DIGITS = Array.from({ length: BONE_COUNT }, (_, b) => JOINTED.some((h) => h.thumb.includes(b) || h.fingers.some((f) => f.includes(b))));
/** How far a hand may open or close, in radians, before its fingers are worked out again: too little to see. */
const STILL = 0.003;

export interface Hand { curl: number; spread: number; thumb: number; point?: number }

/** How many times a frame's turn the way round a shoulder's limit may cost before the arm waits where it is. */
const FLIPS = 1.5;

/** One athlete's proportions and scratch pose. Globals are on the capture skeleton's axes; output is corrected to the athlete's own rest directions. */
/** Radians a joint may always turn back by, and the share of its last turn it may turn back by past that. */
const TREMBLES = 0.05, CALMS = 0.3;
const step = new Float64Array(3);
/** Leaves in `step` how far and about what axis `q` is turned from the rotation at `from`. */
function turned4(from: ArrayLike<number>, o: number, q: ArrayLike<number>, flip: number) {
  const x = from[o] * flip, y = from[o + 1] * flip, z = from[o + 2] * flip, w = from[o + 3] * flip;
  step[0] = 2 * (q[0] * w - q[3] * x - q[1] * z + q[2] * y);
  step[1] = 2 * (q[1] * w - q[3] * y - q[2] * x + q[0] * z);
  step[2] = 2 * (q[2] * w - q[3] * z - q[0] * y + q[1] * x);
}

export class Body {
  readonly off = new Float64Array(JOINTS * 3);
  /** Metres from each joint's parent to it. */
  private readonly long = new Float64Array(JOINTS);
  readonly g = new Float64Array(JOINTS * 4);
  readonly p = new Float64Array(JOINTS * 3);
  readonly leg: number;
  readonly legScale: number;
  readonly arm: number;
  readonly scale: number;
  readonly ankle: number;
  /** How much further below the hips the legs hang than on the captured man. */
  private readonly drop: number;
  readonly toe: number;
  readonly ankleRef: number;
  readonly headRest: number;
  readonly pose: Pose = { rot: new Float32Array(BONE_COUNT * 4), hips: new Float32Array(3), world: new Float32Array(BONE_COUNT * 3) };
  /** Where each elbow and knee pointed last frame, and how far it may swing round its limb in this one. */
  readonly past = new Float64Array(12);
  /** Radians each limb was kept from rolling to where this picture wants it: the next solve of the same picture starts from there, or two solves pull it to and fro. */
  private readonly owed = new Float64Array(4);
  roll = 9;
  /** How far `gave` may move in one frame. */
  ease = 1;
  private readonly range: Range;
  private readonly lastNear = new Uint32Array(JOINTS);
  private readonly boneOff = new Float32Array(BONE_COUNT * 3);
  private readonly fix = new Float64Array(JOINTS * 4);
  readonly girth: Girth | undefined;
  /** Each joint as the athlete's own bones are turned. */
  readonly frame = new Float64Array(JOINTS * 4);
  /** From each wrist at rest: the root of the fingers, the root of the thumb, and the thumb from there joint by joint to its tip. */
  private readonly palm: readonly Float64Array[];
  private readonly out = new Float64Array(BONE_COUNT * 4);

  constructor(db: MotionDb, skel: Skeleton) {
    const r = skel.rest;
    this.girth = skel.girth;
this.palm = [BONE.handL, BONE.handR].map((h) => Float64Array.from({ length: 15 }, (_, i) => { const at = (b: number) => r[b * 3 + (i % 3)]; return i < 3 ? at(h + 5) - at(h) : i < 6 ? at(h + 1) - at(h) : i < 9 ? at(h + 2) - at(h + 1) : (i < 12 ? 1 : 0.9) * (at(JOINTED[h === BONE.handL ? 0 : 1].thumb[2]) - at(h + 2)); }));
    this.range = rangeOf(db);
    for (let b = 0; b < BONE_COUNT; b++) for (let k = 0; k < 3; k++) this.boneOff[b * 3 + k] = r[b * 3 + k] - (BONE_PARENT[b] < 0 ? 0 : r[BONE_PARENT[b] * 3 + k]);
    for (let j = 0; j < JOINTS; j++) {
      this.fix[j * 4 + 3] = 1;
      for (let k = 0; k < 3; k++) this.off[j * 3 + k] = PARENT[j] < 0 ? 0 : r[CAPTURED[j] * 3 + k] - r[CAPTURED[PARENT[j]] * 3 + k];
    }
    const len = (a: number) => hypot(this.off[a * 3], this.off[a * 3 + 1], this.off[a * 3 + 2]);
    const ref = (j: number, k: number) => db.rest[j * 3 + k] - db.rest[PARENT[j] * 3 + k];
    const refLen = (j: number) => hypot(ref(j, 0), ref(j, 1), ref(j, 2));
    for (const [j, child] of ALIGN) {
      qbetween(this.fix, j * 4, this.off[child * 3], this.off[child * 3 + 1], this.off[child * 3 + 2], ref(child, 0), ref(child, 1), ref(child, 2));
      const k = len(child) / refLen(child);
      for (let i = 0; i < 3; i++) this.off[child * 3 + i] = ref(child, i) * k;
    }
    for (let j = 0; j < JOINTS; j++) this.long[j] = len(j);
    this.leg = len(J.calfL) + len(J.footL);
    this.legScale = this.leg / (refLen(J.calfL) + refLen(J.footL));
    this.arm = len(J.foreArmL) + len(J.handL);
    this.scale = skel.height / 1.8;
    this.ankle = r[BONE.footL * 3 + 1];
    this.toe = r[BONE.toeL * 3 + 1];
    this.headRest = r[BONE.head * 3 + 1];
    this.ankleRef = db.rest[J.footL * 3 + 1];
    this.drop = ref(J.thighL, 1) * this.legScale - this.off[J.thighL * 3 + 1];
  }

  /** Hips height for a captured hips height, keeping the soles where they were. */
  hipHeight(y: number) {
    return y * this.legScale + (this.ankle - this.ankleRef * this.legScale + this.drop) * clamp(y * 1.6 - 0.3, 0, 1);
  }

  fk(rot: Float64Array, hx: number, hy: number, hz: number) {
    const { g, p } = this;
    qcopy(g, 0, rot, 0);
    p[0] = hx; p[1] = hy; p[2] = hz;
    for (let j = 1; j < JOINTS; j++) this.child(rot, j);
  }

  private child(rot: Float64Array, j: number) {
    const { g, p, off } = this, a = PARENT[j];
    qrot(v0, 0, g, a * 4, off[j * 3], off[j * 3 + 1], off[j * 3 + 2]);
    p[j * 3] = p[a * 3] + v0[0]; p[j * 3 + 1] = p[a * 3 + 1] + v0[1]; p[j * 3 + 2] = p[a * 3 + 2] + v0[2];
    qmul(g, j * 4, g, a * 4, rot, j * 4);
  }

  /** Turns joint `j` and everything it carries (up to joint `end`) by the world rotation in `q`. */
  swing(j: number, end: number, q: Float64Array) {
    const { g, p } = this, x = p[j * 3], y = p[j * 3 + 1], z = p[j * 3 + 2], a = q[0], b = q[1], c = q[2], w = q[3];
    for (let i = j; i < end; i++) {
      const o = i * 4, k = i * 3, gx = g[o], gy = g[o + 1], gz = g[o + 2], gw = g[o + 3];
      g[o] = w * gx + a * gw + b * gz - c * gy;
      g[o + 1] = w * gy - a * gz + b * gw + c * gx;
      g[o + 2] = w * gz + a * gy - b * gx + c * gw;
      g[o + 3] = w * gw - a * gx - b * gy - c * gz;
      if (i === j) continue;
      const px = p[k] - x, py = p[k + 1] - y, pz = p[k + 2] - z, tx = 2 * (b * pz - c * py), ty = 2 * (c * px - a * pz), tz = 2 * (a * py - b * px);
      p[k] = x + (px + w * tx + b * tz - c * ty); p[k + 1] = y + (py + w * ty + c * tx - a * tz); p[k + 2] = z + (pz + w * tz + a * ty - b * tx);
    }
  }

  /** Turns everything above the legs about the line between the hip joints. */
  tip(q: Float64Array) {
    const { g, p } = this, a = J.thighL * 3, b = J.thighR * 3, mx = (p[a] + p[b]) / 2, my = (p[a + 1] + p[b + 1]) / 2, mz = (p[a + 2] + p[b + 2]) / 2;
    for (let i = 0; i < J.thighL; i++) {
      qmul(g, i * 4, q, 0, g, i * 4);
      qrot(v0, 0, q, 0, p[i * 3] - mx, p[i * 3 + 1] - my, p[i * 3 + 2] - mz);
      p[i * 3] = mx + v0[0]; p[i * 3 + 1] = my + v0[1]; p[i * 3 + 2] = mz + v0[2];
    }
  }

  /** Radians the chest is bent forward over the hips. */
  bow(): number {
    qdiv(q1, 0, this.g, 0, this.g, J.chest * 4);
    qrot(v0, 0, q1, 0, 0, 1, 0);
    return Math.atan2(v0[2], v0[1]);
  }

  /** Straightens his back until it is no rounder than `most` radians. */
  uncurl(most: number) {
    const over = this.bow() - most;
    if (over < 1e-3) return;
    qrot(v0, 0, this.g, 0, 1, 0, 0);
    qaxis(q0, 0, v0[0]!, v0[1]!, v0[2]!, -over);
    this.swing(J.spine1, J.thighL, q0);
  }

  /** A man on his feet hinges at the hips and holds his back flat: most of what would round his spine tips the pelvis instead. */
  hinge(share: number) {
    const { g } = this;
    const over = (this.bow() - FLAT) * (1 - ROUNDS) * share * smooth(1 - 2 * (g[0] * g[0] + g[2] * g[2]), 0.3, 0.7);
    if (over < 1e-3) return;
    qrot(v0, 0, g, 0, 1, 0, 0);
    const x = v0[0], y = v0[1], z = v0[2];
    qaxis(q0, 0, x, y, z, -over);
    this.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, x, y, z, over * TIPS);
    this.tip(q0);
    qaxis(q0, 0, x, y, z, over * (1 - TIPS));
    this.swing(J.head, J.clavL, q0);
  }

  /** Radians the trunk leans the way he faces, from the hips to the neck. */
  pitch(theta: number): number {
    const n = J.neck * 3, x = this.p[n] - this.p[0], z = this.p[n + 2] - this.p[2];
    return Math.atan2(x * Math.sin(theta) + z * Math.cos(theta), this.p[n + 1] - this.p[1]);
  }

  shift(from: number, end: number, x: number, y: number, z: number) {
    for (let i = from; i < end; i++) { this.p[i * 3] += x; this.p[i * 3 + 1] += y; this.p[i * 3 + 2] += z; }
  }

  /** Two-bone solve from joint `a`, keeping the present bend plane. The end joint keeps its world rotation. */
  limb(a: number, tx: number, ty: number, tz: number, poleX: number, poleY: number, poleZ: number, poleW: number, reach = 0.9985) {
    const { g, p, long } = this, b = a + 1, c = a + 2;
    const l1 = long[b], l2 = long[c];
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    let dx = tx - ax, dy = ty - ay, dz = tz - az;
    const raw = hypot(dx, dy, dz) || 1e-6;
    const ex = p[c * 3] - ax, ey = p[c * 3 + 1] - ay, ez = p[c * 3 + 2] - az, el = hypot(ex, ey, ez) || 1e-6;
    const near = Math.max(0, (l1 + l2) * 0.5 - raw) / el;
    if (near > 0) {
      dx += ex * near; dy += ey * near; dz += ez * near;
      const k = raw / (hypot(dx, dy, dz) || 1e-6);
      dx *= k; dy *= k; dz *= k;
    }
    let d = clamp(raw, Math.abs(l1 - l2) + (l1 + l2) * (a < J.thighL ? 0.32 : 0.273), (l1 + l2) * reach);
    if (a >= J.thighL) { const L = (l1 + l2) * reach, s = L * 0.03; if (raw > L - s) d = L - s * Math.exp(-(raw - (L - s)) / s); }
    dx /= raw; dy /= raw; dz /= raw;
    let bx = p[b * 3] - ax, by = p[b * 3 + 1] - ay, bz = p[b * 3 + 2] - az;
    qbetween(q0, 0, ex / el, ey / el, ez / el, dx, dy, dz);
    qrot(v1, 0, q0, 0, bx, by, bz);
    bx = v1[0]; by = v1[1]; bz = v1[2];
    let k = bx * dx + by * dy + bz * dz;
    bx -= dx * k; by -= dy * k; bz -= dz * k;
    const leg = a >= J.thighL;
    qrot(v1, 0, g, a * 4, leg ? 1 : 0, 0, leg ? 0 : -1);
    qrot(v1, 0, q0, 0, v1[0], v1[1], v1[2]);
    k = v1[0] * dx + v1[1] * dy + v1[2] * dz;
    let hx = leg ? dy * v1[2] - dz * v1[1] : v1[0] - dx * k, hy = leg ? dz * v1[0] - dx * v1[2] : v1[1] - dy * k, hz = leg ? dx * v1[1] - dy * v1[0] : v1[2] - dz * k;
    const hl = hypot(hx, hy, hz) || 1, owed = this.grips ? 0 : this.owed[LIMB_AT[a]];
    if (owed !== 0) {
      const c1 = Math.cos(owed), s1 = Math.sin(owed), bu = bx, bv = by, bw = bz, hu = hx, hv = hy, hw = hz;
      bx = bu * c1 + (dy * bw - dz * bv) * s1; by = bv * c1 + (dz * bu - dx * bw) * s1; bz = bw * c1 + (dx * bv - dy * bu) * s1;
      hx = hu * c1 + (dy * hw - dz * hv) * s1; hy = hv * c1 + (dz * hu - dx * hw) * s1; hz = hw * c1 + (dx * hv - dy * hu) * s1;
    }
    this.owed[LIMB_AT[a]] = 0;
    let bl = hypot(bx, by, bz) || 1e-6;
    const side = clamp((bx * hx + by * hy + bz * hz) / (hl * l1 * 0.08), 0, 1), m = (1 - side) / hl;
    bx = (bx / bl) * side + hx * m; by = (by / bl) * side + hy * m; bz = (bz / bl) * side + hz * m;
    k = poleX * dx + poleY * dy + poleZ * dz;
    const px = poleX - dx * k, py = poleY - dy * k, pz = poleZ - dz * k, pl = hypot(px, py, pz) || 1, w = poleW;
    bx = bx * (1 - w) + (px / pl) * w; by = by * (1 - w) + (py / pl) * w; bz = bz * (1 - w) + (pz / pl) * w;
    bl = hypot(bx, by, bz) || 1;
    bx /= bl; by /= bl; bz /= bl; bl = 1;
    const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
    if (a < J.thighL) {
      const turn = this.elbow(a, dx, dy, dz, bx, by, bz, ca, sa);
      if (turn !== 0) {
        const c1 = Math.cos(turn), s1 = Math.sin(turn), cx = dy * bz - dz * by, cy = dz * bx - dx * bz, cz = dx * by - dy * bx;
        bx = bx * c1 + cx * s1; by = by * c1 + cy * s1; bz = bz * c1 + cz * s1;
      }
    }
    const o = LIMB_AT[a] * 3, ps = this.past[o] * dx + this.past[o + 1] * dy + this.past[o + 2] * dz;
    const sx = this.past[o], sy = this.past[o + 1], sz = this.past[o + 2];
    let ox = leg ? dy * sz - dz * sy : sx - dx * ps, oy = leg ? dz * sx - dx * sz : sy - dy * ps, oz = leg ? dx * sy - dy * sx : sz - dz * ps;
    const ol = hypot(ox, oy, oz);
    if (ol > 0.35) {
      ox /= ol; oy /= ol; oz /= ol;
      const tx = dy * oz - dz * oy, ty = dz * ox - dx * oz, tz = dx * oy - dy * ox, turn = Math.atan2(bx * tx + by * ty + bz * tz, bx * ox + by * oy + bz * oz);
      if (Math.abs(turn) > this.roll) {
        const c1 = Math.cos(this.roll), s1 = Math.sin(this.roll) * Math.sign(turn);
        bx = ox * c1 + tx * s1; by = oy * c1 + ty * s1; bz = oz * c1 + tz * s1;
        this.owed[LIMB_AT[a]] = turn - this.roll * Math.sign(turn);
      }
    }
    const mx = ax + (dx * ca + (bx / bl) * sa) * l1, my = ay + (dy * ca + (by / bl) * sa) * l1, mz = az + (dz * ca + (bz / bl) * sa) * l1;
    const nx = ax + dx * d, ny = ay + dy * d, nz = az + dz * d;
    this.aim(a, b, mx - ax, my - ay, mz - az);
    p[b * 3] = mx; p[b * 3 + 1] = my; p[b * 3 + 2] = mz;
    this.aim(b, c, nx - mx, ny - my, nz - mz);
    p[c * 3] = nx; p[c * 3 + 1] = ny; p[c * 3 + 2] = nz;
    this.square(a, b, by * dz - bz * dy, bz * dx - bx * dz, bx * dy - by * dx);
  }

  /** How far to turn the elbow round the line from shoulder to hand so that the shoulder sits as it can in life. */
  private elbow(a: number, dx: number, dy: number, dz: number, bx: number, by: number, bz: number, ca: number, sa: number): number {
    const { g } = this, cx = dy * bz - dz * by, cy = dz * bx - dx * bz, cz = dx * by - dy * bx;
    const o = LIMB_AT[a] * 3, was = this.past;
    let best = 0, least = Infinity;
    qcopy(kept, 0, g, a * 4); qcopy(kept, 4, g, a * 4 + 4);
    for (const turn of TURNS) {
      if (Math.abs(turn) * 0.12 >= least) continue;
      const c1 = Math.cos(turn), s1 = Math.sin(turn), x = bx * c1 + cx * s1, y = by * c1 + cy * s1, z = bz * c1 + cz * s1;
      this.aim(a, a + 1, dx * ca + x * sa, dy * ca + y * sa, dz * ca + z * sa);
      this.square(a, a, y * dz - z * dy, z * dx - x * dz, x * dy - y * dx);
      qdiv(q1, 0, g, PARENT[a] * 4, g, a * 4);
      const cost = Math.max(0, this.range.distance(a, q1, 0, SLACK, this.lastNear) - SLACK) + Math.abs(turn) * 0.12, leaves = (this.lashes ? 0 : STAYS) * (1 - x * was[o] - y * was[o + 1] - z * was[o + 2]);
      qcopy(g, a * 4, kept, 0); qcopy(g, a * 4 + 4, kept, 4);
      if (cost + leaves < least) { least = cost + leaves; best = turn; }
      if (cost === 0) break;
    }
    return best;
  }

  /** What each joint's turn was when the capture last held it: one that has not turned since is held already. */
  private readonly heldAt = new Float64Array(JOINTS * 4);
  /** Brings the turn of joint j in q back to one the capture holds. */
  private holds(j: number, q: Float64Array): boolean {
    const { heldAt: h } = this, o = j * 4;
    if (Math.abs(q[0] * h[o] + q[1] * h[o + 1] + q[2] * h[o + 2] + q[3] * h[o + 3]) > SAME) return false;
    const bent = this.range.hold(j, q, 0, SLACK, this.lastNear);
    if (bent) qcopy(h, o, q, 0);
    return bent;
  }

  /** Brings joints `from` to `end` back to turns the capture holds, with everything they carry. */
  human(from: number, end: number) {
    const { g } = this;
    for (let j = from; j < end; j++) {
      const a = PARENT[j] * 4;
      qdiv(held, 0, g, a, g, j * 4);
      const bent = this.holds(j, held), back = (j === J.thighL || j === J.thighR) && forward(held, 0, -1, -0.5);
      if (!bent && !back) continue;
      qmul(held, 0, g, a, held, 0);
      qset(kept, 0, -g[j * 4], -g[j * 4 + 1], -g[j * 4 + 2], g[j * 4 + 3]);
      qmul(held, 0, held, 0, kept, 0);
      this.swing(j, j < J.neck ? J.thighL : j <= J.head ? J.clavL : j < J.clavR ? J.clavR : j < J.thighL ? J.thighL : j < J.thighR ? J.thighR : JOINTS, held);
    }
  }

  /** Takes the roll no shoulder allows out of an upper arm, and leaves its elbow where it is. */
  untwist(j: number) {
    const { g } = this, a = PARENT[j] * 4;
    qdiv(held, 0, g, a, g, j * 4);
    if (!unroll(held, j >= J.clavR)) return;
    qmul(held, 0, g, a, held, 0);
    qset(kept, 0, -g[j * 4], -g[j * 4 + 1], -g[j * 4 + 2], g[j * 4 + 3]);
    qmul(held, 0, held, 0, kept, 0);
    this.swing(j, j + 3, held);
  }

  /** The head goes where a neck can carry it, and neck and head share the bend. */
  carryHead(limit: Neck) {
    const { g } = this, c = J.chest * 4, n = J.neck * 4, h = J.head * 4;
    qdiv(held, 0, g, c, g, h);
    qrot(v0, 0, held, 0, 0, 1, 0);
    const pitch = Math.atan2(v0[2], v0[1]), side = Math.asin(clamp(v0[0], -1, 1));
    qbetween(q0, 0, 0, 1, 0, v0[0], v0[1], v0[2]);
    qdiv(q1, 0, q0, 0, held, 0);
    const yaw = 2 * Math.atan2(q1[3] < 0 ? -q1[1] : q1[1], Math.abs(q1[3]));
    const p = eased(pitch, limit[pitch < 0 ? 1 : 0] * DEG), s = eased(side, limit[2] * DEG), y = eased(yaw, limit[3] * DEG);
    if (Math.abs(p - pitch) + Math.abs(s - side) + Math.abs(y - yaw) < 1e-4) return;
    this.nod(J.neck, c, p * NECK_BENDS, s * NECK_BENDS, y * NECK_TURNS, n);
    this.nod(J.head, c, p, s, y, h);
  }

  private nod(j: number, chest: number, pitch: number, side: number, yaw: number, at: number) {
    const { g } = this;
    qbetween(q0, 0, 0, 1, 0, Math.sin(side), Math.cos(side) * Math.cos(pitch), Math.cos(side) * Math.sin(pitch));
    qaxis(q1, 0, 0, 1, 0, yaw);
    qmul(held, 0, q0, 0, q1, 0);
    qmul(held, 0, g, chest, held, 0);
    qset(kept, 0, -g[at], -g[at + 1], -g[at + 2], g[at + 3]);
    qmul(held, 0, held, 0, kept, 0);
    this.swing(j, J.clavL, held);
  }

  /** Turns foot `j` back to what an ankle allows. */
  ankleHold(j: number): boolean {
    const { g } = this, a = PARENT[j] * 4;
    qdiv(held, 0, g, a, g, j * 4);
    if (!this.range.hold(j, held, 0, SLACK, this.lastNear, 0.005)) return false;
    qmul(g, j * 4, g, a, held, 0);
    return true;
  }

  private aim(j: number, child: number, x: number, y: number, z: number) {
    const { g, off } = this;
    qrot(v0, 0, g, j * 4, off[child * 3], off[child * 3 + 1], off[child * 3 + 2]);
    qbetween(q0, 0, v0[0], v0[1], v0[2], x, y, z);
    qmul(g, j * 4, q0, 0, g, j * 4);
    qnorm(g, j * 4);
  }

  /** Rolls the upper bone so the joint below bends about its own hinge. */
  private square(a: number, last: number, nx: number, ny: number, nz: number) {
    const { g, off } = this, b = a + 1, c = a + 2, leg = a >= J.thighL, n = (hypot(nx, ny, nz) || 1) * (leg || a !== J.upperArmL ? 1 : -1);
    nx /= n; ny /= n; nz /= n;
    for (let j = a; j <= last; j++) {
      const k = j === a ? b : c;
      qrot(v0, 0, g, j * 4, leg ? 1 : 0, leg ? 0 : 1, 0);
      const ox = off[k * 3], oy = off[k * 3 + 1], oz = off[k * 3 + 2], ol = hypot(ox, oy, oz);
      qrot(v1, 0, g, j * 4, ox / ol, oy / ol, oz / ol);
      const c1 = v0[0] * nx + v0[1] * ny + v0[2] * nz;
      const s1 = (v0[1] * nz - v0[2] * ny) * v1[0] + (v0[2] * nx - v0[0] * nz) * v1[1] + (v0[0] * ny - v0[1] * nx) * v1[2];
      qturn(q0, 0, v1[0], v1[1], v1[2], c1, s1);
      qmul(g, j * 4, q0, 0, g, j * 4);
    }
  }

  private readonly rolled = new Float64Array(2);
  private readonly wrist = new Float64Array(2);
  private readonly shown = new Float64Array(JOINTS * 4);
  private started = false;

  /** Holds every joint to the turn a body can make in one frame, so the fastest moves pass through poses the eye can catch. */
  temper(share: number, limbs: number, legs: number, fresh: boolean, ribs: number) {
    const { g, p, shown } = this;
    this.owed.fill(0);
    if (fresh || !this.started) {
      this.started = true;
      for (let j = 0; j < JOINTS; j++) if (PARENT[j] < 0) qcopy(shown, 0, g, 0); else qdiv(shown, j * 4, g, PARENT[j] * 4, g, j * 4);
      return;
    }
    for (let j = 0; j < JOINTS; j++) {
      const o = j * 4, a = PARENT[j];
      if (a < 0) qcopy(local, 0, g, 0); else qdiv(local, 0, before4, a * 4, g, o);
      qcopy(before4, o, g, o);
      if (a >= 0 && j < J.thighL) this.holds(j, local);
      if (j === J.upperArmL || j === J.upperArmR) shoulder(local, j === J.upperArmR, ribs);
      if (j === J.thighL || j === J.thighR) forward(local, 0, -1, -0.5);
      if (j === J.foreArmL || j === J.foreArmR) hinge(local, j === J.foreArmL ? 1 : -1);
      const swings = (j === J.footL || j === J.footR) && this.loose[j === J.footL ? 0 : 1];
      if (swings) this.range.hold(j, local, 0, SLACK, this.lastNear, 0.005);
      let d = local[0] * shown[o] + local[1] * shown[o + 1] + local[2] * shown[o + 2] + local[3] * shown[o + 3];
      const past = local[3] * shown[o + 3] < 0 ? -1 : 1, flip = j === J.handL || j === J.handR ? past : d < 0 ? -1 : 1;
      d = clamp(d * flip, -0.9999, 1);
      const angle = 2 * Math.acos(d); let most = MOST[j] * share * (j >= J.upperArmL && j < J.thighL && j !== J.clavR ? limbs : j === J.thighL || j === J.thighR || j === J.calfL || j === J.calfR ? legs : 1);
      if (swings) most *= FLOPS;
      if ((j === J.handL || j === J.handR) && !this.grips && !this.lashes) most = Math.min(most, Math.max(STIRS, angle * EASES));
      if (this.binds || j > 0 && j < J.thighL || this.boots >= 0 && j - J.thighL >> 2 === this.boots) most = Math.min(most, this.gathers(j, flip, share));
      if (angle > Math.min(most, this.reverses(j, flip, angle, swings))) {
        most = Math.min(most, this.back);
        const t = most / angle, h = angle / 2, u = Math.sin((1 - t) * h) / Math.sin(h), w = (Math.sin(t * h) / Math.sin(h)) * flip;
        for (let k = 0; k < 4; k++) local[k] = shown[o + k] * u + local[k] * w;
        qnorm(local, 0);
        if ((j === J.upperArmL || j === J.upperArmR) && shoulder(local, j === J.upperArmR, ribs)) {
          const near = Math.abs(local[0] * shown[o] + local[1] * shown[o + 1] + local[2] * shown[o + 2] + local[3] * shown[o + 3]);
          if (2 * Math.acos(Math.min(1, near)) > most * FLIPS) qcopy(local, 0, shown, o);
        }
        if (j === J.foreArmL || j === J.foreArmR) hinge(local, j === J.foreArmL ? 1 : -1);
        if (j === J.thighL || j === J.thighR) forward(local, 0, -1, -0.5);
        if (swings) this.range.hold(j, local, 0, SLACK, this.lastNear, 0.005);
      }
      this.goes(j);
      qcopy(shown, o, local, 0);
      if (a < 0) { qcopy(g, 0, local, 0); continue; }
      qmul(g, o, g, a * 4, local, 0);
      qrot(v0, 0, g, a * 4, this.off[j * 3], this.off[j * 3 + 1], this.off[j * 3 + 2]);
      p[j * 3] = p[a * 3] + v0[0]; p[j * 3 + 1] = p[a * 3 + 1] + v0[1]; p[j * 3 + 2] = p[a * 3 + 2] + v0[2];
    }
  }

  /** How far joint `j` may turn when it was just turning the other way: no muscle throws an arm to and fro from one picture to the next. */
  private reverses(j: number, flip: number, angle: number, swings: boolean): number {
    this.back = Infinity;
    if (this.lashes || j >= J.thighL && !swings || j === 0) return Infinity;
    const { shown, went } = this, o = j * 4, k = j * 3, last = hypot(went[k], went[k + 1], went[k + 2]);
    if (last < TREMBLES || angle < TREMBLES) return Infinity;
    turned4(shown, o, local, flip);
    if (step[0] * went[k] + step[1] * went[k + 1] + step[2] * went[k + 2] < -0.3 * last * angle) this.back = Math.max(TREMBLES, last * CALMS * (this.grips ? CALMS : 1));
    return this.back;
  }
  /** How far joint `j` may turn when it has to get going first: a limb is thrown, it does not start at full speed. */
  private gathers(j: number, flip: number, share: number): number {
    const { shown, went } = this, k = j * 3;
    turned4(shown, j * 4, local, flip);
    const l = hypot(step[0], step[1], step[2]) || 1, last = (step[0] * went[k] + step[1] * went[k + 1] + step[2] * went[k + 2]) / l;
    return Math.max(0, last) + SPURS[j >= J.clavL ? 1 : 0] * share * (this.lashes && (j < J.clavL || j - J.clavL >> 2 === this.slaps) ? LASHES : 1);
  }
  private back = Infinity;
  /** A blow does go from drawn back to thrown at once. */
  lashes = false;
  /** He holds on to somebody or lies on the mat, so his feet need not stay where they are. */
  binds = false;
  /** The arm he strikes with. */
  slaps = -1;
  /** The leg he kicks with, or -1. */
  boots = -1;
  /** Which feet are off the mat. */
  readonly loose: [boolean, boolean] = [false, false];
  /** His hands hold on, so his elbows go where the grip sends them. */
  grips = false;
  /** How each joint turned in the last picture. */
  private readonly went = new Float64Array(JOINTS * 3);
  private goes(j: number) {
    const { shown, went } = this, o = j * 4, k = j * 3;
    turned4(shown, o, local, local[0] * shown[o] + local[1] * shown[o + 1] + local[2] * shown[o + 2] + local[3] * shown[o + 3] < 0 ? -1 : 1);
    went[k] = step[0]; went[k + 1] = step[1]; went[k + 2] = step[2];
  }

  /** Collar bones go with the arms: up as an arm rises past the ribs, back as it goes out or behind, forward as it reaches. The hands stay where they are, and shoulders pressed to the mat stay put. */
  private girdle() {
    const { g, p, off } = this, c = J.chest * 4;
    for (let e = 0; e < 2; e++) {
      const m = e ? -1 : 1, clav = J.clavL + e * 4, arm = clav + 1;
      qdiv(q1, 0, g, c, g, arm * 4);
      qrot(v0, 0, q1, 0, m, 0, 0);
      const free = Math.min(smooth(p[arm * 3 + 1], 0.08, 0.35), smooth(p[arm * 3 + 4], 0.05, 0.25)), rise = Math.acos(clamp(-v0[1], -1, 1)), up = 22 * smooth(rise, 30 * DEG, 150 * DEG), back = 14 * smooth(-v0[2], 0, 0.8) - 14 * smooth(v0[2], 0.2, 1) + 8 * smooth(rise, 60 * DEG, 150 * DEG);
      qaxis(q0, 0, 0, 0, 1, m * up * free * DEG);
      qaxis(q1, 0, 0, 1, 0, m * back * free * DEG);
      qmul(q1, 0, q0, 0, q1, 0);
      qmul(g, clav * 4, g, c, q1, 0);
      qrot(v0, 0, g, clav * 4, off[arm * 3], off[arm * 3 + 1], off[arm * 3 + 2]);
      const s = arm * 3, reach = hypot(p[s + 6] - p[s], p[s + 7] - p[s + 1], p[s + 8] - p[s + 2]);
      for (let k = 0; k < 3; k++) p[s + k] = p[clav * 3 + k] + v0[k];
      this.follow(arm, reach);
    }
  }

  /** Takes `frame` from the turns of the joints as they stand. */
  carry() { for (let j = 0; j < JOINTS; j++) qmul(this.frame, j * 4, this.g, j * 4, this.fix, j * 4); }

  /** The turns of a thumb, root to tip, into `thumbs`. It goes over the fingers once they have closed. */
  private thumb(e: number, f: Hand) {
    const m = e ? -1 : 1, grip = smooth(f.curl, 0.5, 1.05) * smooth(f.thumb, 0.1, 0.6), over = smooth(f.curl, 1.15, 1.5) * smooth(f.thumb, 0.2, 0.6), wide = clamp(f.spread * 1.15 - 0.15, 0, 1) * (1 - grip);
    for (let o = 0; o < 12; o += 4) {
      qmix(thumbs, o, THUMB.beside, o, THUMB.wide, o, wide);
      qmix(thumbs, o, thumbs, o, THUMB.grip, o, grip);
      qmix(thumbs, o, thumbs, o, THUMB.over, o, over);
      thumbs[o + 1] *= m; thumbs[o + 2] *= m;
    }
  }

  /** The turns of finger `n`, knuckle to tip, into `bent`. */
  private finger(e: number, f: Hand, n: number) {
    const m = e ? -1 : 1, k = Math.max(0, f.curl / FIST), { turns, ahead, fan } = CLOSE[FINGERS[n]];
    const c = Math.max(0, k + ahead * k * Math.max(0, 1 - k) * (1 - 0.6 * clamp(f.spread, 0, 1))) * (n ? 1 : 1 - (f.point ?? 0));
    for (let i = 0; i < 3; i++) { const t = turns[i]; qaxis(bent, i * 4, t[0], m * t[1], m * t[2], t[3] * c * (i < 2 ? 1 : 0.55 + 0.45 * Math.min(1, c))); }
    qaxis(fanned, 0, 0, 1, 0, m * fan * (f.spread - 0.35) * Math.max(0, 1 - k));
    qmul(bent, 0, fanned, 0, bent, 0);
  }

  /** The turns of the thumb and then of each finger of both hands, and the hands they were worked out for: most men hold theirs the same from one picture to the next. */
  private readonly closed = [new Float64Array(60), new Float64Array(60)] as const;
  private readonly closedFor = new Float64Array(8).fill(NaN);
  private close(e: number, f: Hand): Float64Array {
    const had = this.closedFor, o = e * 4, to = this.closed[e], point = f.point ?? 0;
    if (Math.abs(had[o] - f.curl) < STILL && Math.abs(had[o + 1] - f.spread) < STILL && Math.abs(had[o + 2] - f.thumb) < STILL && Math.abs(had[o + 3] - point) < STILL) return to;
    had[o] = f.curl; had[o + 1] = f.spread; had[o + 2] = f.thumb; had[o + 3] = point;
    this.thumb(e, f);
    to.set(thumbs);
    for (let n = 0; n < FINGERS.length; n++) { this.finger(e, f, n); to.set(bent, 12 + n * 12); }
    for (let i = 0; i < 60; i += 4) qnorm(to, i);
    return to;
  }

  private fingers(e: number, f: Hand) {
    const from = this.close(e, f), { thumb, fingers } = JOINTED[e];
    for (let i = 0; i < 3; i++) qcopy(this.out, thumb[i] * 4, from, i * 4);
    for (let n = 0; n < FINGERS.length; n++) for (let i = 0; i < 3; i++) qcopy(this.out, fingers[n][i] * 4, from, 12 + n * 12 + i * 4);
  }

  /** The tip of finger `n` from the wrist, in the hand's own frame, into v1. */
  private fingertip(e: number, f: Hand, n: number) {
    const { boneOff } = this, bones = JOINTED[e].fingers[n], from = this.close(e, f);
    for (let k = 0; k < 3; k++) v1[k] = 0.8 * boneOff[bones[2] * 3 + k];
    for (let i = 2; i >= 0; i--) {
      qrot(v1, 0, from, 12 + n * 12 + i * 4, v1[0], v1[1], v1[2]);
      for (let k = 0; k < 3; k++) v1[k] += boneOff[bones[i] * 3 + k];
    }
  }

  /** From 0 for a limb with a bend to give to 1 for one with none. */
  private straight(a: number): number {
    const { p } = this, s = a * 3, b = s + 3, h = s + 6;
    return smooth(hypot(p[h] - p[s], p[h + 1] - p[s + 1], p[h + 2] - p[s + 2]) / (this.long[b / 3] + this.long[h / 3]), 0.94, 0.995);
  }

  /** Legs pass each other: the knee gives way first, and the foot of a straight leg goes with it. */
  private astride(girth: Girth) {
    const { p } = this;
    for (let n = 0; n < 6; n++) {
      let moved = false;
      this.carry();
      for (let e = 0; e < 2; e++) {
        const a = J.thighL + e * 4, s = a * 3, b = s + 3, h = s + 6, straight = this.straight(a), lifted = smooth(Math.min(p[h + 4] - this.toe, p[h + 1] - this.ankle), 0.004, 0.03);
        let hit = false;
        for (const [t, r] of SHIN) for (let i = THIGH_PARTS[1 - e]; i < THIGH_PARTS[1 - e] + 3; i++) {
          const [o, q, u] = t < 1 ? [s, b, t] : t < 2 ? [b, h, t - 1] : [h, h + 3, t - 2], at = (k: number) => p[o + k] + (p[q + k] - p[o + k]) * u, d = sunk(this, girth, i, at(0), at(1), at(2), r * this.scale);
          if (d <= 0) continue;
          hit = moved = true;
          const knee = t < 1 ? 0.7 / t : 0.7 * Math.max(0, 2 - t), foot = (t < 1 ? straight : clamp(t - 1, straight, 1)) * 0.7 * lifted;
          if (t > 1) for (let k = 0; k < 3; k++) p[h + 3 + k] += [spare.x, Math.max(0, spare.y), spare.z][k] * d * foot;
          for (const [j, w] of [[b, knee], [h, foot]] as const) { p[j] += spare.x * d * w; p[j + 1] += (j === h ? Math.max(0, spare.y) : spare.y) * d * w; p[j + 2] += spare.z * d * w; }
        }
        if (hit) this.follow(a, hypot(p[h] - p[s], p[h + 1] - p[s + 1], p[h + 2] - p[s + 2]));
      }
      if (!moved) return;
    }
  }

  /** Metres each hand is pressed into what it rests on. */
  readonly press = [0, 0];

  /** Arms and hands lie on the ribs and the legs and never in them. */
  private apart(girth: Girth, hands: readonly [Hand, Hand]) {
    const { p, frame } = this;
    this.astride(girth);
    this.carry();
    qdiv(q0, 0, frame, J.hips * 4, frame, J.chest * 4);
    const bulge = 0.045 * smooth(2 * Math.abs(q0[0]), 0.2, 0.9);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, s = a * 3, b = s + 3, h = s + 6, o = this.palm[e], l = hypot(o[0], o[1], o[2]), curl = hands[e].curl * 1.2, fist = 0.02 * smooth(curl, 0.7, 1.4), m = 1 + (l * Math.cos(curl) * 0.9) / l;
      qrot(v0, 0, frame, (a + 2) * 4, o[0], o[1], o[2]);
      qrot(v1, 0, frame, (a + 2) * 4, o[0] * m, o[1] * m - l * Math.sin(curl) * 0.9, o[2] * m);
      reach.set(v0); reach.set(v1, 3);
      this.thumb(e, hands[e]);
      v1.fill(0);
      for (let i = 2; i >= 0; i--) qrot(v1, 0, thumbs, i * 4, v1[0] + o[6 + i * 3], v1[1] + o[7 + i * 3], v1[2] + o[8 + i * 3]);
      qrot(v0, 0, frame, (a + 2) * 4, o[3] + v1[0], o[4] + v1[1], o[5] + v1[2]);
      reach.set(v0, 6);
      for (const n of [2, 3]) { this.fingertip(e, hands[e], n); qrot(v0, 0, frame, (a + 2) * 4, v1[0], v1[1], v1[2]); reach.set(v0, 3 + n * 3); }
      for (let n = 0; n < 14; n++) {
        let moved = false;
        const straight = this.straight(a);
        for (const [t, far, r] of TOUCH) for (let i = 0; i < PART_COUNT; i++) {
          const at = (k: number) => p[b + k] + (p[h + k] - p[b + k]) * t + (far ? reach[(far - 1) * 3 + k] : 0), d = sunk(this, girth, i, at(0), at(1), at(2), (r + (far === 1 ? fist : 0) - (far ? this.press[e] : 0)) * this.scale) + (i < TRUNK ? bulge + 0.01 : 0.022);
          if (d <= 0) continue;
          moved = true;
          const up = far ? 0 : 1.6 * (1 - t), down = far ? 1 : Math.max(straight, 0.35 + 0.65 * t);
          for (const [q, w] of [[b, up], [h, down]] as const) { p[q] += spare.x * d * w; p[q + 1] += (p[q + 1] < 0.1 ? Math.max(0, spare.y) : spare.y) * d * w; p[q + 2] += spare.z * d * w; }
        }
        if (!moved) break;
        this.follow(a, hypot(p[h] - p[s], p[h + 1] - p[s + 1], p[h + 2] - p[s + 2]));
      }
    }
  }

  /** Takes what the body asked of each limb over a few frames, because a limb pushed anew in every frame shakes. */
  private give() {
    const { g, p, gave } = this;
    for (let i = 0; i < 4; i++) {
      const a = LIMBS[i], s = a * 3, o = i * 9;
      let most = 0;
      for (let k = 0; k < (i < 2 ? 6 : 9); k += 3) {
        const at = (n: number) => p[s + 3 + k + n] - bareP[s + 3 + k + n] - gave[o + k + n], w = Math.min(1, this.ease / (hypot(at(0), at(1), at(2)) || 1));
        for (let n = 0; n < 3; n++) { gave[o + k + n] += at(n) * w; most = Math.max(most, Math.abs(gave[o + k + n])); }
      }
      for (let k = a * 4; k < a * 4 + 8; k++) g[k] = bareG[k];
      for (let k = s + 3; k < s + (i < 2 ? 9 : 12); k++) p[k] = bareP[k] + (most > 1e-4 ? gave[o + k - s - 3] : 0);
      if (most > 1e-4) this.follow(a, hypot(p[s + 6] - p[s], p[s + 7] - p[s + 1], p[s + 8] - p[s + 2]));
    }
  }
  private readonly gave = new Float64Array(36);

  /** An arm re-hung from a shoulder that has moved a little: the hand and the plane of the elbow stay as near as they can. A straight arm stays straight, because taking up a finger's breadth would throw its elbow far out. */
  private follow(a: number, reach: number) {
    const { g, p, off } = this, s = a * 3, e = s + 3, h = s + 6, l1 = this.long[a + 1], l2 = this.long[a + 2];
    let x = p[h] - p[s], y = p[h + 1] - p[s + 1], z = p[h + 2] - p[s + 2];
    const far = hypot(x, y, z), d = clamp(far + (reach - far) * smooth(reach / (l1 + l2), 0.8, 0.94), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.9995);
    x /= far; y /= far; z /= far;
    let bx = p[e] - p[s], by = p[e + 1] - p[s + 1], bz = p[e + 2] - p[s + 2];
    const along = bx * x + by * y + bz * z;
    bx -= x * along; by -= y * along; bz -= z * along;
    qmul(q0, 0, g, a * 4, this.fix, a * 4);
    qrot(v0, 0, q0, 0, 0, 0, a >= J.thighL ? 1 : -1);
    const lean = v0[0] * x + v0[1] * y + v0[2] * z, px = v0[0] - x * lean, py = v0[1] - y * lean, pz = v0[2] - z * lean, side = hypot(px, py, pz) || 1;
    const given = 0.3 * hypot(bx, by, bz) + 1e-3 - (bx * px + by * py + bz * pz) / side;
    if (given > 0) { bx += px / side * given; by += py / side * given; bz += pz / side * given; }
    const l = (l1 * l1 + d * d - l2 * l2) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - l * l)) / (hypot(bx, by, bz) || 1);
    const ex = x * l + bx * out, ey = y * l + by * out, ez = z * l + bz * out, fx = x * d - ex, fy = y * d - ey, fz = z * d - ez;
    qrot(v0, 0, g, a * 4, off[e], off[e + 1], off[e + 2]);
    qbetween(q0, 0, v0[0] / l1, v0[1] / l1, v0[2] / l1, ex / l1, ey / l1, ez / l1);
    qmul(g, a * 4, q0, 0, g, a * 4);
    qrot(v0, 0, g, a * 4 + 4, off[h], off[h + 1], off[h + 2]);
    qbetween(q0, 0, v0[0] / l2, v0[1] / l2, v0[2] / l2, fx / l2, fy / l2, fz / l2);
    qmul(g, a * 4 + 4, q0, 0, g, a * 4 + 4);
    p[e] = p[s] + ex; p[e + 1] = p[s + 1] + ey; p[e + 2] = p[s + 2] + ez;
    p[h] = p[e] + fx; p[h + 1] = p[e + 1] + fy; p[h + 2] = p[e + 2] + fz;
  }

  write(hands: readonly [Hand, Hand], jaw: number, girdle = true) {
    const { g, p, out, pose, boneOff } = this, rot = pose.rot, world = pose.world;
    this.owed.fill(0);
    for (let i = 0; i < 4; i++) qrot(this.past, i * 3, g, LIMBS[i] * 4, i < 2 ? 0 : 1, 0, i < 2 ? -1 : 0);
    const first = J.clavL, end = JOINTS;
    for (let i = first * 4; i < end * 4; i++) keptG[i] = g[i];
    for (let i = first * 3; i < end * 3; i++) keptP[i] = p[i];
    if (girdle) this.girdle();
    if (this.girth) { for (let i = 0; i < g.length; i++) bareG[i] = g[i]; for (let i = 0; i < p.length; i++) bareP[i] = p[i]; this.apart(this.girth, hands); this.give(); }
    out.fill(0);
    for (let i = 3; i < out.length; i += 4) out[i] = 1;
    for (let j = 0; j < JOINTS; j++) {
      const o = CAPTURED[j] * 4;
      if (PARENT[j] < 0) qcopy(out, o, g, 0); else qdiv(out, o, g, PARENT[j] * 4, g, j * 4);
    }
    for (let e = 0; e < 2; e++) {
      const up = e === 0 ? BONE.upperArmL : BONE.upperArmR, fore = up + 2, hand = up + 4;
      qcopy(q0, 0, out, fore * 4);
      const t = Math.atan2(q0[0], q0[3]);
      qaxis(q1, 0, 1, 0, 0, 2 * t);
      qset(v4, 0, -q1[0], 0, 0, q1[3]);
      qmul(out, fore * 4, q0, 0, v4, 0);
      qmul(out, hand * 4, q1, 0, out, hand * 4);
      const h = hand * 4, had = this.rolled[e], tw = 2 * Math.atan2(out[h], out[h + 3]), near = wrap(wrap(tw) - this.wrist[e]) + this.wrist[e], roll = had + clamp(clamp(near, -1.5, 1.5) - had, -0.6, 0.6);
      this.rolled[e] = roll;
      this.wrist[e] = Math.abs(near) > Math.PI * 1.2 ? wrap(tw) : near;
      qaxis(q1, 0, 1, 0, 0, wrap(tw));
      qset(v4, 0, -q1[0], 0, 0, q1[3]);
      qmul(q0, 0, out, h, v4, 0);
      qlog(v0, 0, q0, 0);
      const n = hypot(v0[0], v0[1], v0[2]), k = n > 1.05 ? 1.05 / n : 1;
      qaxis(q0, 0, n > 1e-6 ? v0[0] / n : 1, n > 1e-6 ? v0[1] / n : 0, n > 1e-6 ? v0[2] / n : 0, n * k);
      qaxis(q1, 0, 1, 0, 0, roll);
      qmul(out, h, q0, 0, q1, 0);
      this.fingers(e, hands[e]);
    }
    qaxis(out, BONE.jaw * 4, 1, 0, 0, jaw);
    for (let j = 0; j < JOINTS; j++) {
      const o = CAPTURED[j] * 4, a = PARENT[j];
      if (a >= 0) { qset(q0, 0, -this.fix[a * 4], -this.fix[a * 4 + 1], -this.fix[a * 4 + 2], this.fix[a * 4 + 3]); qmul(out, o, q0, 0, out, o); }
      qmul(out, o, out, o, this.fix, j * 4);
    }
    for (let e = 0; e < 2; e++) {
      const arm = e ? BONE.upperArmR : BONE.upperArmL, thigh = e ? BONE.thighR : BONE.thighL;
      this.twist(arm + 1, arm, 0, -1);
      this.twist(arm + 3, arm + 4, 0, 1);
      this.twist(thigh + 1, thigh, 1, -1);
    }
    pose.hips[0] = p[0]; pose.hips[1] = p[1]; pose.hips[2] = p[2];
    for (let b = 0; b < BONE_COUNT; b++) {
      const o = b * 4, a = BONE_PARENT[b];
      if (!DIGITS[b]) qnorm(out, o);
      const bx = out[o], by = out[o + 1], bz = out[o + 2], bw = out[o + 3];
      rot[o] = bx; rot[o + 1] = by; rot[o + 2] = bz; rot[o + 3] = bw;
      if (a < 0) { world[0] = p[0]; world[1] = p[1]; world[2] = p[2]; qcopy(world4, 0, out, 0); continue; }
      const i = b * 3, k = a * 3, q = a * 4, ax = world4[q], ay = world4[q + 1], az = world4[q + 2], aw = world4[q + 3], x = boneOff[i], y = boneOff[i + 1], z = boneOff[i + 2];
      const tx = 2 * (ay * z - az * y), ty = 2 * (az * x - ax * z), tz = 2 * (ax * y - ay * x);
      world[i] = world[k] + (x + aw * tx + ay * tz - az * ty); world[i + 1] = world[k + 1] + (y + aw * ty + az * tx - ax * tz); world[i + 2] = world[k + 2] + (z + aw * tz + ax * ty - ay * tx);
      world4[o] = aw * bx + ax * bw + ay * bz - az * by; world4[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
      world4[o + 2] = aw * bz + ax * by - ay * bx + az * bw; world4[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
    }
    for (let i = first * 4; i < end * 4; i++) g[i] = keptG[i];
    for (let i = first * 3; i < end * 3; i++) p[i] = keptP[i];
  }

  /** Bone `b` takes the roll of bone `from` about its long axis: undone near the shoulder and hip, passed back along the forearm. */
  private twist(b: number, from: number, axis: number, sign: number) {
    const { out } = this, x = out[from * 4 + axis] * sign, w = out[from * 4 + 3], l = hypot(x, w) || 1;
    qset(out, b * 4, axis === 0 ? x / l : 0, axis === 1 ? x / l : 0, 0, w / l);
  }
}

/** Takes out of an upper arm at q any roll past what a shoulder allows. */
function unroll(q: Float64Array, right: boolean): boolean {
  const over = overRoll(q, 0, right), past = over - clamp(over, -GIVE, GIVE);
  if (past === 0) return false;
  qaxis(q0, 0, 1, 0, 0, -past);
  qmul(q, 0, q, 0, q0, 0);
  return true;
}

/** Swings a limb at q, which lies along (x, y, 0) at rest, forward until it points no further back than `least`. */
function forward(q: Float64Array, x: number, y: number, least: number): boolean {
  qrot(v0, 0, q, 0, x, y, 0);
  if (v0[2] >= least) return false;
  const flat = hypot(v0[0], v0[1]) || 1e-6, k = Math.sqrt(1 - least * least) / flat;
  qbetween(q0, 0, v0[0], v0[1], v0[2], v0[0] * k, v0[1] * k, least);
  qmul(q, 0, q0, 0, q, 0);
  return true;
}

/** An arm by the side goes further back than a raised one. */
function shoulder(q: Float64Array, right: boolean, ribs: number): boolean {
  const m = right ? -1 : 1;
  qrot(v0, 0, q, 0, m, 0, 0);
  const out = v0[0] * m, least = ribs < 0 ? ribs : ribs * (1 - smooth(v0[2], 0.25, 0.65)) * (1 - smooth(v0[1], -0.6, 0));
  const inside = out < least;
  if (inside) {
    const k = Math.sqrt(1 - least * least) / (hypot(v0[1], v0[2]) || 1e-6);
    qbetween(q0, 0, v0[0], v0[1], v0[2], least * m, v0[1] * k, v0[2] * k);
    qmul(q, 0, q0, 0, q, 0);
  }
  qrot(v0, 0, q, 0, m, 0, 0);
  const back = forward(q, m, 0, -0.72 + 0.25 * smooth(v0[1], -0.6, -0.1));
  return unroll(q, right) || back || inside;
}

/** Leaves an elbow at q its bend and the turn of the forearm about its own length, and nothing sideways. */
function hinge(q: Float64Array, m: number): boolean {
  qrot(v0, 0, q, 0, m, 0, 0);
  if (Math.abs(v0[1]) < 0.02 && v0[2] > -0.02) return false;
  qaxis(q0, 0, 0, 1, 0, -Math.atan2(v0[0] * m > 0 ? Math.max(0, v0[2]) : v0[2], v0[0] * m) * m);
  qdiv(q1, 0, q0, 0, q, 0);
  const l = hypot(q1[0], q1[3]) || 1;
  qset(q1, 0, q1[0] / l, 0, 0, q1[3] / l);
  qmul(q, 0, q0, 0, q1, 0);
  return true;
}

/** Where an arm is felt for: the share of the forearm, then the palm, the middle fingertip, the thumb, the ring or the little fingertip beyond it, and the thickness there at 1.80 m. */
const TOUCH: readonly (readonly [number, 0 | 1 | 2 | 3 | 4 | 5, number])[] = [[0, 0, 0.044], [0.2, 0, 0.048], [0.45, 0, 0.044], [0.7, 0, 0.042], [0.85, 0, 0.036], [1, 0, 0.028], [1, 1, 0.018], [1, 2, 0.026], [1, 3, 0.02], [1, 4, 0.016], [1, 5, 0.015]];
const reach = new Float64Array(15);
/** Where a leg is felt for: 0 at the hip, 1 at the knee, 2 at the ankle and 3 at the ball of the foot, and the thickness there. */
const SHIN: readonly (readonly [number, number])[] = [[0.35, 0.093], [0.55, 0.083], [0.8, 0.068], [1, 0.052], [1.3, 0.052], [1.6, 0.045], [1.95, 0.05], [2.5, 0.045], [2.9, 0.04]];
const DEG = Math.PI / 180;
/** How far past the capture a joint may turn. */
const SLACK = 9 * DEG;
/** The cosine of half the angle under which two turns are one. */
const SAME = 1 - 1e-12;
const GIVE = 4 * DEG;
/** How far a back bends before the hips take over, the share of any more it still rounds by, and the share the pelvis tips by. */
/** Degrees a head bends forward, back and to a side and turns on the chest. */
export type Neck = readonly [forward: number, back: number, side: number, turn: number];
/** The neck's share of the bend and of the turn. */
const NECK_BENDS = 0.7, NECK_TURNS = 0.3;
const eased = (x: number, most: number): number => {
  const a = Math.abs(x), free = 0.75 * most, soft = most - free;
  return a <= free ? x : Math.sign(x) * (free + soft * Math.tanh((a - free) / soft));
};
const FLAT = 1 * DEG, ROUNDS = 0.15, TIPS = 0.7;
/** What it costs an elbow to point the other way from where it last did, in radians out of its range. */
const STAYS = 0.2;
const TURNS: readonly number[] = [0, 15, -15, 30, -30, 45, -45, 65, -65, 90, -90, 120, -120].map((d) => d * DEG);
/** The limbs before the collar bones moved and they were put clear of one another, which is what the next frame goes on from. */
const bareG = new Float64Array(JOINTS * 4), bareP = new Float64Array(JOINTS * 3);
const keptG = new Float64Array(JOINTS * 4);
const keptP = new Float64Array(JOINTS * 3);
const kept = new Float64Array(8);
const held = new Float64Array(4);
/** The share of its most in one picture that a foot in the air turns. */
const FLOPS = 0.5;
/** The share of the way a free hand turns in one picture, and the radians it turns at once. */
const EASES = 0.5, STIRS = 0.03;
/** Radians a joint of the trunk, and of a limb, may turn further in one frame than in the last, and how much more in a blow. */
const SPURS = [0.08, 0.16] as const, LASHES = 1.5;
const MOST: readonly number[] = Array.from({ length: JOINTS }, (_, j) => DEG * (j === J.hips ? 32 : j < J.neck ? 20 : j <= J.head ? 26 : j === J.clavL || j === J.clavR ? 20 : j < J.thighL ? 42 : 46));
const local = new Float64Array(4);
const before4 = new Float64Array(JOINTS * 4);
const LIMBS: readonly number[] = [J.upperArmL, J.upperArmR, J.thighL, J.thighR];
const LIMB_AT: number[] = Array.from({ length: JOINTS }, (_, j) => LIMBS.indexOf(j));
const v4 = new Float64Array(4);
const world4 = new Float64Array(BONE_COUNT * 4);
