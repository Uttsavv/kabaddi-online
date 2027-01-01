import type { MotionDb } from './db.ts';
import { J, JOINTS, MIRROR } from './db.ts';
import { hypot } from './math.ts';
import type { Nums } from './math.ts';

/** Captured rotations closer together than this count as one. */
const GRAIN = Math.cos((11 * Math.PI) / 360);
/** Radians over which the pull passes from one captured rotation to the next. */
const BLEND = 0.06;
const SKIP: ReadonlySet<number> = new Set([J.hips, J.foreArmL, J.foreArmR, J.calfL, J.calfR, J.toeL, J.toeR]);

/** How far under the closest a captured rotation still counts, in powers of e. */
const FADES = 5;
/** Numbers kept for a run of rotations, and the cosine of half the angle within which they are one run. */
const RUN = 8, TOGETHER = Math.cos(0.22);
function huddle(all: readonly number[]): { set: Float64Array; groups: Float64Array } {
  const set: number[] = [], groups: number[] = [], left = new Set(Array.from({ length: all.length / 4 }, (_, i) => i));
  for (const c of left) {
    const at = (i: number) => Math.abs(all[c * 4] * all[i * 4] + all[c * 4 + 1] * all[i * 4 + 1] + all[c * 4 + 2] * all[i * 4 + 2] + all[c * 4 + 3] * all[i * 4 + 3]);
    const start = set.length;
    let least = 1;
    for (const i of left) { const d = at(i); if (i !== c && d < TOGETHER) continue; left.delete(i); least = Math.min(least, d); set.push(...all.slice(i * 4, i * 4 + 4)); }
    groups.push(...all.slice(c * 4, c * 4 + 4), least, Math.sqrt(1 - least * least), start, set.length);
  }
  return { set: Float64Array.from(set), groups: Float64Array.from(groups) };
}

/** Every way each joint was turned in the capture, which is every way it may turn in the game. */
export class Range {
  private readonly sets: readonly Float64Array[];
  /** For each joint, runs of its rotations that lie together: the middle one, the cosine and sine of how far the others are from it, where the run starts and ends. */
  private readonly groups: readonly Float64Array[];
  /** The run each rotation belongs to. */
  private readonly runs: readonly Uint32Array[];
  /** The runs of the last search that could hold a rotation that counts. */
  private readonly open = new Uint32Array(1024);
  /** The closest that a rotation in each of them came. */
  private readonly peak = new Float64Array(1024);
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
    const sorted = found.map(huddle);
    this.sets = sorted.map((s) => s.set);
    this.groups = sorted.map((s) => s.groups);
    this.runs = sorted.map(({ set, groups }) => { const of = new Uint32Array(set.length / 4); for (let g = 0; g < groups.length; g += RUN) of.fill(g, groups[g + 6] / 4, groups[g + 7] / 4); return of; });
    this.near = new Float64Array(Math.max(...this.sets.map((s) => s.length / 4)));
  }

  size(j: number): number { return this.sets[j].length / 4; }

  /** Radians from the rotation at q[i] to the nearest captured one, or 0 once one is found within `slack`. `last` keeps, for one body, the one each joint was last close to, which it is usually still close to. */
  distance(j: number, q: Nums, i: number, slack = 0, last = new Uint32Array(JOINTS)): number {
    const s = this.sets[j], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], n = last[j], close = slack > 0 ? Math.cos(slack / 2) : Infinity;
    if (Math.abs(s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w) > close) return 0;
    const G = this.groups[j];
    let best = Math.abs(s[n] * x + s[n + 1] * y + s[n + 2] * z + s[n + 3] * w), beside = Math.sqrt(Math.max(0, 1 - best * best));
    for (let g = 0; g < G.length; g += RUN) {
      if (Math.abs(G[g] * x + G[g + 1] * y + G[g + 2] * z + G[g + 3] * w) < best * G[g + 4] - beside * G[g + 5] - 1e-9) continue;
      const had = best;
      for (let k = G[g + 6] | 0, end = G[g + 7] | 0; k < end; k += 4) {
        const d = Math.abs(s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w);
        if (d > close) { last[j] = k; return 0; }
        if (d > best) best = d;
      }
      if (best > had) beside = Math.sqrt(Math.max(0, 1 - best * best));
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
    const G = this.groups[j], { open, near, peak } = this, spread = FADES * blend / 2, home = this.runs[j][n >> 2], groups = G.length;
    let best = 0, count = 0;
    for (let k = G[home + 6] | 0, end = G[home + 7] | 0; k < end; k += 4) {
      const c = s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w, e = c < 0 ? -c : c;
      if (e > close) { last[j] = k; return false; }
      near[k >> 2] = c;
      if (e > best) { best = e; last[j] = k; }
    }
    const nearest = best;
    // A run is skipped when its middle lies further off than the closest rotation yet, the fade and its own width together.
    let under = Math.max(0, best - spread * Math.sqrt(1 - best * best) - 1e-9), beside = Math.sqrt(1 - under * under);
    for (let g = 0; g < groups; g += RUN) {
      if (g === home) { peak[count] = nearest; open[count++] = g; continue; }
      const m = G[g] * x + G[g + 1] * y + G[g + 2] * z + G[g + 3] * w, d = m < 0 ? -m : m;
      if (d < under * G[g + 4] - beside * G[g + 5] - 1e-9) continue;
      const had = best;
      let top = 0;
      for (let k = G[g + 6] | 0, end = G[g + 7] | 0; k < end; k += 4) {
        const c = s[k] * x + s[k + 1] * y + s[k + 2] * z + s[k + 3] * w, e = c < 0 ? -c : c;
        if (e > close) { last[j] = k; return false; }
        near[k >> 2] = c;
        if (e > top) { top = e; if (e > best) { best = e; last[j] = k; } }
      }
      peak[count] = top; open[count++] = g;
      if (best > had) { under = Math.max(0, best - spread * Math.sqrt(1 - best * best) - 1e-9); beside = Math.sqrt(1 - under * under); }
    }
    if (best === 0) return false;
    const far = 2 * Math.acos(best), sharp = 2 / (Math.sqrt(1 - best * best) * blend), least = best - FADES / sharp;
    let ax = 0, ay = 0, az = 0, aw = 0;
    for (let o = 0; o < count; o++) {
      if (peak[o] < least) continue;
      for (let k = G[open[o] + 6] | 0, end = G[open[o] + 7] | 0; k < end; k += 4) {
        const c = near[k >> 2], d = c < 0 ? -c : c;
        if (d < least) continue;
        const g = c < 0 ? -Math.exp((d - best) * sharp) : Math.exp((d - best) * sharp);
        ax += s[k] * g; ay += s[k + 1] * g; az += s[k + 2] * g; aw += s[k + 3] * g;
      }
    }
    const l = hypot(ax, ay, az, aw), c = Math.min(1 - 1e-9, (ax * x + ay * y + az * z + aw * w) / l), t = slack / far;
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
