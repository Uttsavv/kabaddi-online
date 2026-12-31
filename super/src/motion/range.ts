import type { MotionDb } from './db.ts';
import { J, JOINTS, MIRROR } from './db.ts';
import { hypot } from './math.ts';
import type { Nums } from './math.ts';

/** Captured rotations closer together than this count as one. */
const GRAIN = Math.cos((11 * Math.PI) / 360);
/** Radians over which the pull passes from one captured rotation to the next. */
const BLEND = 0.06;
const SKIP: ReadonlySet<number> = new Set([J.hips, J.foreArmL, J.foreArmR, J.calfL, J.calfR, J.toeL, J.toeR]);

/** Every way each joint was turned in the capture, which is every way it may turn in the game. */
export class Range {
  private readonly sets: readonly Float64Array[];
  /** How close the last rotation measured came to each captured one, as a cosine of half the angle. */
  private readonly near: Float64Array;
  /** The captured rotation each joint was last close to, which it is usually still close to. */
  private readonly last = new Uint32Array(JOINTS);

  constructor(db: MotionDb, every = 5) {
    const found = Array.from({ length: JOINTS }, () => [] as number[]), R = db.rot;
    for (let f = 0; f < db.frames; f += every) for (let j = 0; j < JOINTS; j++) {
      if (SKIP.has(j) || MIRROR[j] < j) continue;
      for (let m = 0; m < 2; m++) {
        const s = (f * JOINTS + (m ? MIRROR[j] : j)) * 4, k = m ? -1 : 1;
        const x = R[s], y = R[s + 1] * k, z = R[s + 2] * k, w = R[s + 3], set = found[j];
        let near = false;
        for (let i = 0; i < set.length && !near; i += 4) near = Math.abs(set[i] * x + set[i + 1] * y + set[i + 2] * z + set[i + 3] * w) > GRAIN;
        if (!near) set.push(x, y, z, w);
      }
    }
    for (let j = 0; j < JOINTS; j++) if (MIRROR[j] < j) found[j] = found[MIRROR[j]].map((v, i) => (i % 4 === 1 || i % 4 === 2 ? -v : v));
    this.sets = found.map((s) => Float64Array.from(s));
    this.near = new Float64Array(Math.max(...this.sets.map((s) => s.length / 4)));
  }

  size(j: number): number { return this.sets[j].length / 4; }

  /** Radians from the rotation at q[i] to the nearest captured one, or 0 once one is found within `slack`. */
  distance(j: number, q: Nums, i: number, slack = 0): number {
    const s = this.sets[j], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], n = this.last[j], close = slack > 0 ? Math.cos(slack / 2) : Infinity;
    if (Math.abs(s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w) > close) return 0;
    let best = 0;
    for (let k = 0; k < s.length; k += 4) {
      const d = Math.abs(s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w);
      if (d > close) { this.last[j] = k; return 0; }
      if (d > best) best = d;
    }
    return s.length ? 2 * Math.acos(Math.min(1, best)) : 0;
  }

  /** Brings the rotation at q[i] toward the captured ones about it, blended so that a joint sliding past two of them never jumps from one to the other. */
  hold(j: number, q: Nums, i: number, slack: number, blend = BLEND): boolean {
    const s = this.sets[j], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], n = this.last[j];
    const close = Math.cos(slack / 2);
    if (Math.abs(s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w) > close) return false;
    let best = 0;
    for (let k = 0; k < s.length; k += 4) {
      const c = s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w, d = c < 0 ? -c : c;
      if (d > close) { this.last[j] = k; return false; }
      this.near[k >> 2] = c;
      if (d > best) best = d;
    }
    if (best === 0) return false;
    const far = 2 * Math.acos(best), sharp = 2 / (Math.sin(far / 2) * blend);
    let ax = 0, ay = 0, az = 0, aw = 0;
    for (let k = 0; k < s.length; k += 4) {
      const d = this.near[k >> 2], e = ((d < 0 ? -d : d) - best) * sharp;
      if (e < -5) continue;
      const g = d < 0 ? -Math.exp(e) : Math.exp(e);
      ax += s[k] * g; ay += s[k + 1] * g; az += s[k + 2] * g; aw += s[k + 3] * g;
    }
    const l = hypot(ax, ay, az, aw), h = Math.acos(Math.min(1 - 1e-9, (ax * x + ay * y + az * z + aw * w) / l)), t = slack / far;
    const a = Math.sin((1 - t) * h) / (Math.sin(h) * l), b = Math.sin(t * h) / Math.sin(h);
    q[i] = ax * a + x * b; q[i + 1] = ay * a + y * b; q[i + 2] = az * a + z * b; q[i + 3] = aw * a + w * b;
    return true;
  }
}


const ranges = new WeakMap<MotionDb, Range>();
export const rangeOf = (db: MotionDb): Range => {
  const had = ranges.get(db), r = had ?? new Range(db);
  if (!had) ranges.set(db, r);
  return r;
};
