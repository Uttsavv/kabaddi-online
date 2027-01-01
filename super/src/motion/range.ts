import type { MotionDb } from './db.ts';
import { J, JOINTS, MIRROR } from './db.ts';
import { hypot } from './math.ts';
import type { Nums } from './math.ts';

/** Captured rotations closer together than this count as one. */
const GRAIN = Math.cos((11 * Math.PI) / 360);
/** Radians over which the pull passes from one captured rotation to the next. */
const BLEND = 0.06;
const SKIP: ReadonlySet<number> = new Set([J.hips, J.foreArmL, J.foreArmR, J.calfL, J.calfR, J.toeL, J.toeR]);

/** Radians that rounding may hide. */
const NEAR = 1e-5;
/** How far under the closest a captured rotation still counts, in powers of e. */
const FADES = 5;
/** For each rotation, all of them from the nearest to the furthest, and how far they are, in radians of half the angle. */
function neighbours(s: Float64Array) {
  const n = s.length / 4, who = new Uint16Array(n * n), far = new Float32Array(n * n), row = new Float64Array(n), FINE = 1e6;
  for (let a = 0, at = 0; a < n; a++) {
    for (let b = 0; b < n; b++) row[b] = Math.floor(Math.acos(Math.min(1, Math.abs(s[a * 4] * s[b * 4] + s[a * 4 + 1] * s[b * 4 + 1] + s[a * 4 + 2] * s[b * 4 + 2] + s[a * 4 + 3] * s[b * 4 + 3]))) * FINE) * n + (b === a ? -n * FINE : b);
    row.sort();
    who[at] = a * 4; far[at++] = 0;
    for (let k = 1; k < n; k++, at++) { who[at] = row[k] % n * 4; far[at] = Math.floor(row[k] / n) / FINE; }
  }
  return { who, far };
}

/** Every way each joint was turned in the capture, which is every way it may turn in the game. */
export class Range {
  private readonly sets: readonly Float64Array[];
  private readonly beside: readonly ReturnType<typeof neighbours>[];
  /** The slack last asked for, and the cosine of half of it. */
  private slack = NaN;
  private close = 1;
  /** How close the last rotation measured came to each captured one, as a cosine of half the angle. */
  private readonly near: Float64Array;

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
    this.sets = found.map((v) => Float64Array.from(v));
    const beside = this.sets.map((v, j) => (MIRROR[j] < j ? undefined : neighbours(v)));
    this.beside = beside.map((v, j) => v ?? beside[MIRROR[j]]!);
    this.near = new Float64Array(Math.max(...this.sets.map((v) => v.length / 4)));
  }

  size(j: number): number { return this.sets[j].length / 4; }

  /** Radians from the rotation at q[i] to the nearest captured one, or 0 once one is found within `slack`. `last` keeps, for one body, the one each joint was last close to, which it is usually still close to. */
  distance(j: number, q: Nums, i: number, slack = 0, last = new Uint32Array(JOINTS)): number {
    const s = this.sets[j], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], n = last[j], close = slack > 0 ? Math.cos(slack / 2) : Infinity;
    if (Math.abs(s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w) > close) return 0;
    const { who, far } = this.beside[j], row = n / 4 * s.length / 4;
    let best = Math.abs(s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w);
    const off = Math.acos(Math.min(1, best)) + NEAR;
    let reach = 2 * off;
    for (let o = row + 1, end = row + s.length / 4; o < end && far[o] <= reach; o++) {
      const k = who[o], d = Math.abs(s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w);
      if (d > close) { last[j] = k; return 0; }
      if (d > best) { best = d; reach = off + Math.acos(Math.min(1, best)); }
    }
    return s.length ? 2 * Math.acos(Math.min(1, best)) : 0;
  }

  /** Brings the rotation at q[i] toward the captured ones about it, blended so that a joint sliding past two of them never jumps from one to the other. */
  hold(j: number, q: Nums, i: number, slack: number, last: Uint32Array, blend = BLEND): boolean {
    const s = this.sets[j], n = last[j];
    if (!s.length) return false;
    if (slack !== this.slack) { this.slack = slack; this.close = Math.cos(slack / 2); }
    return Math.abs(s[n] * q[i] + s[n + 1] * q[i + 1] + s[n + 2] * q[i + 2] + s[n + 3] * q[i + 3]) <= this.close && this.seek(j, q, i, slack, last, blend);
  }

  private seek(j: number, q: Nums, i: number, slack: number, last: Uint32Array, blend: number): boolean {
    const s = this.sets[j], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], n = last[j], close = this.close;
    const { near } = this, { who, far } = this.beside[j], row = n / 4 * s.length / 4, end = row + s.length / 4, spread = FADES * blend / 2;
    near[0] = s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w;
    let best = Math.abs(near[0]), o = row + 1;
    const off = Math.acos(Math.min(1, best)) + spread + NEAR;
    let reach = off + off - spread;
    for (; o < end && far[o] <= reach; o++) {
      const k = who[o], c = s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w, e = c < 0 ? -c : c;
      if (e > close) { last[j] = k; return false; }
      near[o - row] = c;
      if (e > best) { best = e; last[j] = k; reach = off + Math.acos(best); }
    }
    if (best === 0) return false;
    const away = 2 * Math.acos(best), sharp = 2 / (Math.sqrt(1 - best * best) * blend), least = best - FADES / sharp;
    let ax = 0, ay = 0, az = 0, aw = 0;
    for (let m = row; m < o; m++) {
      const c = near[m - row], d = c < 0 ? -c : c;
      if (d < least) continue;
      const k = who[m], g = c < 0 ? -Math.exp((d - best) * sharp) : Math.exp((d - best) * sharp);
      ax += s[k] * g; ay += s[k + 1] * g; az += s[k + 2] * g; aw += s[k + 3] * g;
    }
    const l = hypot(ax, ay, az, aw), c = Math.min(1 - 1e-9, (ax * x + ay * y + az * z + aw * w) / l), t = slack / away;
    const sine = Math.sqrt(1 - c * c), part = Math.sin(t * Math.acos(c)), b = part / sine, a = (Math.sqrt(1 - part * part) - c * b) / l;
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
