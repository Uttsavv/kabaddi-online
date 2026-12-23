import type { MotionDb } from './db.ts';
import { J, JOINTS, MIRROR } from './db.ts';
import type { Nums } from './math.ts';

/** Captured rotations closer together than this count as one. */
const GRAIN = Math.cos((11 * Math.PI) / 360);
const SKIP: ReadonlySet<number> = new Set([J.hips, J.foreArmL, J.foreArmR, J.calfL, J.calfR, J.toeL, J.toeR]);

/** Every way each joint was turned in the capture, which is every way it may turn in the game. */
export class Range {
  private readonly sets: readonly Float32Array[];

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
    this.sets = found.map((s) => Float32Array.from(s));
  }

  size(j: number): number { return this.sets[j].length / 4; }

  /** Radians from the rotation at q[i] to the nearest captured one, which `at` then names. */
  distance(j: number, q: Nums, i: number): number {
    const s = this.sets[j], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3];
    let best = 0;
    for (let k = 0; k < s.length; k += 4) {
      const d = Math.abs(s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w);
      if (d > best) { best = d; this.at = k; }
    }
    return s.length ? 2 * Math.acos(Math.min(1, best)) : 0;
  }
  private at = 0;

  /** Brings the rotation at q[i] to within `slack` radians of a captured one. */
  hold(j: number, q: Nums, i: number, slack: number): boolean {
    const far = this.distance(j, q, i);
    if (far <= slack) return false;
    const s = this.sets[j], k = this.at, h = far / 2, t = slack / far;
    const flip = s[k] * q[i] + s[k + 1] * q[i + 1] + s[k + 2] * q[i + 2] + s[k + 3] * q[i + 3] < 0 ? -1 : 1;
    const a = (Math.sin((1 - t) * h) / Math.sin(h)) * flip, b = Math.sin(t * h) / Math.sin(h);
    for (let n = 0; n < 4; n++) q[i + n] = s[k + n] * a + q[i + n] * b;
    return true;
  }
}


const ranges = new WeakMap<MotionDb, Range>();
export const rangeOf = (db: MotionDb): Range => {
  const had = ranges.get(db), r = had ?? new Range(db);
  if (!had) ranges.set(db, r);
  return r;
};
