import { BONES, BONE_COUNT } from '../contract.ts';
import type { Bone, Pose, Skeleton } from '../contract.ts';
import { J, JOINTS, overRoll, PARENT } from './db.ts';
import type { MotionDb } from './db.ts';
import { rangeOf } from './range.ts';
import type { Range } from './range.ts';
import { clamp, qaxis, qbetween, qcopy, qdiv, qlog, qmul, qnorm, qrot, qset, smooth, wrap } from './math.ts';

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

/** Radians a thumb lies in toward the fingers when the hand is not spread. */
const BESIDE = 0.8;

export interface Hand { curl: number; spread: number; thumb: number; point?: number }

/** One athlete's proportions and scratch pose. Globals are on the capture skeleton's axes; output is corrected to the athlete's own rest directions. */
export class Body {
  readonly off = new Float64Array(JOINTS * 3);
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
  private readonly past = new Float64Array(12);
  roll = 9;
  private readonly range: Range;
  private readonly boneOff = new Float32Array(BONE_COUNT * 3);
  private readonly fix = new Float64Array(JOINTS * 4);
  private readonly out = new Float64Array(BONE_COUNT * 4);

  constructor(db: MotionDb, skel: Skeleton) {
    const r = skel.rest;
    this.range = rangeOf(db);
    for (let b = 0; b < BONE_COUNT; b++) for (let k = 0; k < 3; k++) this.boneOff[b * 3 + k] = r[b * 3 + k] - (BONE_PARENT[b] < 0 ? 0 : r[BONE_PARENT[b] * 3 + k]);
    for (let j = 0; j < JOINTS; j++) {
      this.fix[j * 4 + 3] = 1;
      for (let k = 0; k < 3; k++) this.off[j * 3 + k] = PARENT[j] < 0 ? 0 : r[CAPTURED[j] * 3 + k] - r[CAPTURED[PARENT[j]] * 3 + k];
    }
    const len = (a: number) => Math.hypot(this.off[a * 3], this.off[a * 3 + 1], this.off[a * 3 + 2]);
    const ref = (j: number, k: number) => db.rest[j * 3 + k] - db.rest[PARENT[j] * 3 + k];
    const refLen = (j: number) => Math.hypot(ref(j, 0), ref(j, 1), ref(j, 2));
    for (const [j, child] of ALIGN) {
      qbetween(this.fix, j * 4, this.off[child * 3], this.off[child * 3 + 1], this.off[child * 3 + 2], ref(child, 0), ref(child, 1), ref(child, 2));
      const k = len(child) / refLen(child);
      for (let i = 0; i < 3; i++) this.off[child * 3 + i] = ref(child, i) * k;
    }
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
    const { g, p } = this, x = p[j * 3], y = p[j * 3 + 1], z = p[j * 3 + 2];
    for (let i = j; i < end; i++) {
      qmul(g, i * 4, q, 0, g, i * 4);
      if (i === j) continue;
      qrot(v0, 0, q, 0, p[i * 3] - x, p[i * 3 + 1] - y, p[i * 3 + 2] - z);
      p[i * 3] = x + v0[0]; p[i * 3 + 1] = y + v0[1]; p[i * 3 + 2] = z + v0[2];
    }
  }

  shift(from: number, end: number, x: number, y: number, z: number) {
    for (let i = from; i < end; i++) { this.p[i * 3] += x; this.p[i * 3 + 1] += y; this.p[i * 3 + 2] += z; }
  }

  /** Two-bone solve from joint `a`, keeping the present bend plane. The end joint keeps its world rotation. */
  limb(a: number, tx: number, ty: number, tz: number, poleX: number, poleY: number, poleZ: number, poleW: number, reach = 0.9985) {
    const { g, p, off } = this, b = a + 1, c = a + 2;
    const l1 = Math.hypot(off[b * 3], off[b * 3 + 1], off[b * 3 + 2]), l2 = Math.hypot(off[c * 3], off[c * 3 + 1], off[c * 3 + 2]);
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    let dx = tx - ax, dy = ty - ay, dz = tz - az;
    const raw = Math.hypot(dx, dy, dz) || 1e-6;
    const ex = p[c * 3] - ax, ey = p[c * 3 + 1] - ay, ez = p[c * 3 + 2] - az, el = Math.hypot(ex, ey, ez) || 1e-6;
    const near = Math.max(0, (l1 + l2) * 0.5 - raw) / el;
    if (near > 0) {
      dx += ex * near; dy += ey * near; dz += ez * near;
      const k = raw / (Math.hypot(dx, dy, dz) || 1e-6);
      dx *= k; dy *= k; dz *= k;
    }
    let d = clamp(raw, Math.abs(l1 - l2) + (l1 + l2) * 0.24, (l1 + l2) * reach);
    if (a >= J.thighL) { const L = (l1 + l2) * reach, s = L * 0.03; if (raw > L - s) d = L - s * Math.exp(-(raw - (L - s)) / s); }
    dx /= raw; dy /= raw; dz /= raw;
    let bx = p[b * 3] - ax, by = p[b * 3 + 1] - ay, bz = p[b * 3 + 2] - az;
    qbetween(q0, 0, ex / el, ey / el, ez / el, dx, dy, dz);
    qrot(v1, 0, q0, 0, bx, by, bz);
    bx = v1[0]; by = v1[1]; bz = v1[2];
    let k = bx * dx + by * dy + bz * dz;
    bx -= dx * k; by -= dy * k; bz -= dz * k;
    qrot(v1, 0, g, a * 4, 0, 0, a >= J.thighL ? 1 : -1);
    qrot(v1, 0, q0, 0, v1[0], v1[1], v1[2]);
    k = v1[0] * dx + v1[1] * dy + v1[2] * dz;
    const hx = v1[0] - dx * k, hy = v1[1] - dy * k, hz = v1[2] - dz * k, hl = Math.hypot(hx, hy, hz) || 1;
    let bl = Math.hypot(bx, by, bz) || 1e-6;
    const side = clamp((bx * hx + by * hy + bz * hz) / (hl * l1 * 0.08), 0, 1), m = (1 - side) / hl;
    bx = (bx / bl) * side + hx * m; by = (by / bl) * side + hy * m; bz = (bz / bl) * side + hz * m;
    k = poleX * dx + poleY * dy + poleZ * dz;
    const px = poleX - dx * k, py = poleY - dy * k, pz = poleZ - dz * k, pl = Math.hypot(px, py, pz) || 1, w = poleW;
    bx = bx * (1 - w) + (px / pl) * w; by = by * (1 - w) + (py / pl) * w; bz = bz * (1 - w) + (pz / pl) * w;
    bl = Math.hypot(bx, by, bz) || 1;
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
    let ox = this.past[o] - dx * ps, oy = this.past[o + 1] - dy * ps, oz = this.past[o + 2] - dz * ps;
    const ol = Math.hypot(ox, oy, oz);
    if (ol > 0.35) {
      ox /= ol; oy /= ol; oz /= ol;
      const tx = dy * oz - dz * oy, ty = dz * ox - dx * oz, tz = dx * oy - dy * ox, turn = Math.atan2(bx * tx + by * ty + bz * tz, bx * ox + by * oy + bz * oz);
      if (Math.abs(turn) > this.roll) {
        const c1 = Math.cos(this.roll), s1 = Math.sin(this.roll) * Math.sign(turn);
        bx = ox * c1 + tx * s1; by = oy * c1 + ty * s1; bz = oz * c1 + tz * s1;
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
    let best = 0, least = Infinity;
    qcopy(kept, 0, g, a * 4); qcopy(kept, 4, g, a * 4 + 4);
    for (const turn of TURNS) {
      const c1 = Math.cos(turn), s1 = Math.sin(turn), x = bx * c1 + cx * s1, y = by * c1 + cy * s1, z = bz * c1 + cz * s1;
      this.aim(a, a + 1, dx * ca + x * sa, dy * ca + y * sa, dz * ca + z * sa);
      this.square(a, a, y * dz - z * dy, z * dx - x * dz, x * dy - y * dx);
      qdiv(q1, 0, g, PARENT[a] * 4, g, a * 4);
      const cost = Math.max(0, this.range.distance(a, q1, 0) - SLACK) + Math.abs(turn) * 0.12;
      qcopy(g, a * 4, kept, 0); qcopy(g, a * 4 + 4, kept, 4);
      if (cost < least) { least = cost; best = turn; }
      if (cost === 0) break;
    }
    return best;
  }

  /** Brings joints `from` to `end` back to turns the capture holds, with everything they carry. */
  human(from: number, end: number) {
    const { g } = this;
    for (let j = from; j < end; j++) {
      const a = PARENT[j] * 4;
      qdiv(held, 0, g, a, g, j * 4);
      if (!this.range.hold(j, held, 0, SLACK)) continue;
      qmul(held, 0, g, a, held, 0);
      qset(kept, 0, -g[j * 4], -g[j * 4 + 1], -g[j * 4 + 2], g[j * 4 + 3]);
      qmul(held, 0, held, 0, kept, 0);
      this.swing(j, j < J.neck ? J.thighL : j <= J.head ? J.clavL : j < J.clavR ? J.clavR : j < J.thighL ? J.thighL : j < J.thighR ? J.thighR : JOINTS, held);
    }
  }

  /** Turns foot `j` back to what an ankle allows. */
  ankleHold(j: number): boolean {
    const { g } = this, a = PARENT[j] * 4;
    qdiv(held, 0, g, a, g, j * 4);
    if (!this.range.hold(j, held, 0, SLACK, 0.005)) return false;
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
    const { g, off } = this, b = a + 1, c = a + 2, leg = a >= J.thighL, n = (Math.hypot(nx, ny, nz) || 1) * (leg || a !== J.upperArmL ? 1 : -1);
    nx /= n; ny /= n; nz /= n;
    for (let j = a; j <= last; j++) {
      const k = j === a ? b : c;
      qrot(v0, 0, g, j * 4, leg ? 1 : 0, leg ? 0 : 1, 0);
      const ox = off[k * 3], oy = off[k * 3 + 1], oz = off[k * 3 + 2], ol = Math.hypot(ox, oy, oz);
      qrot(v1, 0, g, j * 4, ox / ol, oy / ol, oz / ol);
      const c1 = v0[0] * nx + v0[1] * ny + v0[2] * nz;
      const s1 = (v0[1] * nz - v0[2] * ny) * v1[0] + (v0[2] * nx - v0[0] * nz) * v1[1] + (v0[0] * ny - v0[1] * nx) * v1[2];
      qaxis(q0, 0, v1[0], v1[1], v1[2], Math.atan2(s1, c1));
      qmul(g, j * 4, q0, 0, g, j * 4);
    }
  }

  private readonly rolled = new Float64Array(2);
  private readonly wrist = new Float64Array(2);
  private readonly shown = new Float64Array(JOINTS * 4);
  private started = false;

  /** Holds every joint to the turn a body can make in one frame, so the fastest moves pass through poses the eye can catch. */
  temper(share: number, limbs: number, fresh: boolean, ribs: number) {
    const { g, p, shown } = this;
    if (fresh || !this.started) {
      this.started = true;
      for (let j = 0; j < JOINTS; j++) if (PARENT[j] < 0) qcopy(shown, 0, g, 0); else qdiv(shown, j * 4, g, PARENT[j] * 4, g, j * 4);
      return;
    }
    let moved = false;
    for (let j = 0; j < JOINTS; j++) {
      const o = j * 4, a = PARENT[j];
      if (a < 0) qcopy(local, 0, g, 0); else qdiv(local, 0, before4, a * 4, g, o);
      qcopy(before4, o, g, o);
      if (a >= 0 && j < J.thighL && this.range.hold(j, local, 0, SLACK)) moved = true;
      if ((j === J.upperArmL || j === J.upperArmR) && shoulder(local, j === J.upperArmR, ribs)) moved = true;
      if ((j === J.thighL || j === J.thighR) && forward(local, 0, -1, -0.5)) moved = true;
      if ((j === J.foreArmL || j === J.foreArmR) && hinge(local, j === J.foreArmL ? 1 : -1)) moved = true;
      let d = local[0] * shown[o] + local[1] * shown[o + 1] + local[2] * shown[o + 2] + local[3] * shown[o + 3];
      const past = local[3] * shown[o + 3] < 0 ? -1 : 1, flip = j === J.handL || j === J.handR ? past : d < 0 ? -1 : 1;
      d = clamp(d * flip, -0.9999, 1);
      const angle = 2 * Math.acos(d), most = MOST[j] * share * ((j >= J.upperArmL && j < J.thighL && j !== J.clavR) || (j >= J.thighL && limbs > 1) ? limbs : 1);
      if (angle > most) {
        const t = most / angle, h = angle / 2, u = Math.sin((1 - t) * h) / Math.sin(h), w = (Math.sin(t * h) / Math.sin(h)) * flip;
        for (let k = 0; k < 4; k++) local[k] = shown[o + k] * u + local[k] * w;
        qnorm(local, 0);
        if (j === J.upperArmL || j === J.upperArmR) shoulder(local, j === J.upperArmR, ribs);
        if (j === J.foreArmL || j === J.foreArmR) hinge(local, j === J.foreArmL ? 1 : -1);
        if (j === J.thighL || j === J.thighR) forward(local, 0, -1, -0.5);
        moved = true;
      }
      qcopy(shown, o, local, 0);
      if (!moved) continue;
      if (a < 0) { qcopy(g, 0, local, 0); continue; }
      qmul(g, o, g, a * 4, local, 0);
      qrot(v0, 0, g, a * 4, this.off[j * 3], this.off[j * 3 + 1], this.off[j * 3 + 2]);
      p[j * 3] = p[a * 3] + v0[0]; p[j * 3 + 1] = p[a * 3 + 1] + v0[1]; p[j * 3 + 2] = p[a * 3 + 2] + v0[2];
    }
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
      const s = arm * 3, reach = Math.hypot(p[s + 6] - p[s], p[s + 7] - p[s + 1], p[s + 8] - p[s + 2]);
      for (let k = 0; k < 3; k++) p[s + k] = p[clav * 3 + k] + v0[k];
      this.follow(arm, reach);
    }
  }

  /** An arm re-hung from a shoulder that has moved a little: the hand and the plane of the elbow stay as near as they can. A straight arm stays straight, because taking up a finger's breadth would throw its elbow far out. */
  private follow(a: number, reach: number) {
    const { g, p, off } = this, s = a * 3, e = s + 3, h = s + 6, l1 = Math.hypot(off[e], off[e + 1], off[e + 2]), l2 = Math.hypot(off[h], off[h + 1], off[h + 2]);
    let x = p[h] - p[s], y = p[h + 1] - p[s + 1], z = p[h + 2] - p[s + 2];
    const far = Math.hypot(x, y, z), d = clamp(far + (reach - far) * smooth(reach / (l1 + l2), 0.8, 0.94), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.9995);
    x /= far; y /= far; z /= far;
    let bx = p[e] - p[s], by = p[e + 1] - p[s + 1], bz = p[e + 2] - p[s + 2];
    const along = bx * x + by * y + bz * z;
    bx -= x * along; by -= y * along; bz -= z * along;
    const l = (l1 * l1 + d * d - l2 * l2) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - l * l)) / (Math.hypot(bx, by, bz) || 1);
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
    for (let i = 0; i < 4; i++) qrot(this.past, i * 3, g, LIMBS[i] * 4, 0, 0, i < 2 ? -1 : 1);
    const first = J.clavL, end = J.thighL;
    keptG.set(g.subarray(first * 4, end * 4)); keptP.set(p.subarray(first * 3, end * 3));
    if (girdle) this.girdle();
    for (let b = 0; b < BONE_COUNT; b++) qset(out, b * 4, 0, 0, 0, 1);
    for (let j = 0; j < JOINTS; j++) {
      const o = CAPTURED[j] * 4;
      if (PARENT[j] < 0) qcopy(out, o, g, 0); else qdiv(out, o, g, PARENT[j] * 4, g, j * 4);
    }
    for (let e = 0; e < 2; e++) {
      const m = e === 0 ? 1 : -1, up = e === 0 ? BONE.upperArmL : BONE.upperArmR, fore = up + 2, hand = up + 4;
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
      const n = Math.hypot(v0[0], v0[1], v0[2]), k = n > 1.05 ? 1.05 / n : 1;
      qaxis(q0, 0, n > 1e-6 ? v0[0] / n : 1, n > 1e-6 ? v0[1] / n : 0, n > 1e-6 ? v0[2] / n : 0, n * k);
      qaxis(q1, 0, 1, 0, 0, roll);
      qmul(out, h, q0, 0, q1, 0);
      const f = hands[e], c = -m * f.curl;
      qaxis(q0, 0, 0.35, m * 0.8, -m * 0.48, f.thumb);
      qaxis(q1, 0, 0, 1, 0, m * BESIDE * (1 - 0.8 * f.spread));
      qmul(out, (hand + 1) * 4, q1, 0, q0, 0);
      qaxis(out, (hand + 2) * 4, 0.35, m * 0.8, -m * 0.48, f.thumb * 0.7);
      const index = 0.85 * c * (1 - (f.point ?? 0));
      this.bend(hand + 3, index * 0.85, -m * f.spread * 0.16);
      this.bend(hand + 4, index * 1.15, 0);
      this.bend(hand + 5, c, m * f.spread * 0.12);
      this.bend(hand + 6, c * 1.25, 0);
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
      qnorm(out, o);
      rot[o] = out[o]; rot[o + 1] = out[o + 1]; rot[o + 2] = out[o + 2]; rot[o + 3] = out[o + 3];
      if (a < 0) { world[0] = p[0]; world[1] = p[1]; world[2] = p[2]; qcopy(world4, 0, out, 0); continue; }
      qrot(v0, 0, world4, a * 4, boneOff[b * 3], boneOff[b * 3 + 1], boneOff[b * 3 + 2]);
      world[b * 3] = world[a * 3] + v0[0]; world[b * 3 + 1] = world[a * 3 + 1] + v0[1]; world[b * 3 + 2] = world[a * 3 + 2] + v0[2];
      qmul(world4, o, world4, a * 4, out, o);
    }
    g.set(keptG, first * 4); p.set(keptP, first * 3);
  }

  /** Bone `b` takes the roll of bone `from` about its long axis: undone near the shoulder and hip, passed back along the forearm. */
  private twist(b: number, from: number, axis: number, sign: number) {
    const { out } = this, x = out[from * 4 + axis] * sign, w = out[from * 4 + 3], l = Math.hypot(x, w) || 1;
    qset(out, b * 4, axis === 0 ? x / l : 0, axis === 1 ? x / l : 0, 0, w / l);
  }

  private bend(b: number, curl: number, spread: number) {
    qaxis(q0, 0, 0, 0, 1, curl);
    qaxis(q1, 0, 0, 1, 0, spread);
    qmul(this.out, b * 4, q1, 0, q0, 0);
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
  const flat = Math.hypot(v0[0], v0[1]) || 1e-6, k = Math.sqrt(1 - least * least) / flat;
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
    const k = Math.sqrt(1 - least * least) / (Math.hypot(v0[1], v0[2]) || 1e-6);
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
  const l = Math.hypot(q1[0], q1[3]) || 1;
  qset(q1, 0, q1[0] / l, 0, 0, q1[3] / l);
  qmul(q, 0, q0, 0, q1, 0);
  return true;
}

const DEG = Math.PI / 180;
/** How far past the capture a joint may turn. */
const SLACK = 9 * DEG;
const GIVE = 4 * DEG;
const TURNS: readonly number[] = [0, 15, -15, 30, -30, 45, -45, 65, -65, 90, -90, 120, -120].map((d) => d * DEG);
/** The arms before the collar bones moved, which is what the next frame goes on from. */
const keptG = new Float64Array((J.thighL - J.clavL) * 4);
const keptP = new Float64Array((J.thighL - J.clavL) * 3);
const kept = new Float64Array(8);
const held = new Float64Array(4);
const MOST: readonly number[] = Array.from({ length: JOINTS }, (_, j) => DEG * (j === J.hips ? 32 : j < J.neck ? 20 : j <= J.head ? 26 : j === J.clavL || j === J.clavR ? 20 : j < J.thighL ? 42 : 46));
const local = new Float64Array(4);
const before4 = new Float64Array(JOINTS * 4);
const LIMBS: readonly number[] = [J.upperArmL, J.upperArmR, J.thighL, J.thighR];
const LIMB_AT: number[] = Array.from({ length: JOINTS }, (_, j) => LIMBS.indexOf(j));
const v4 = new Float64Array(4);
const world4 = new Float64Array(BONE_COUNT * 4);
