import type { Body } from './body.ts';
import { J } from './db.ts';
import { clamp, len2, qrot } from './math.ts';

/** Capsules between joints: how far the flesh sits in front of the bones, its radius at 1.8 m, and whether it counts as trunk. */
const PARTS: readonly (readonly [number, number, number, number, boolean])[] = [
  [J.hips, J.hips, 0.01, 0.145, true], [J.spine1, J.spine2, 0.055, 0.135, true], [J.spine2, J.chest, 0.06, 0.14, true], [J.head, J.head, 0.02, 0.11, true],
  [J.clavL, J.upperArmL, -0.02, 0.075, true], [J.clavR, J.upperArmR, -0.02, 0.075, true],
  [J.thighL, J.calfL, 0, 0.082, false], [J.thighR, J.calfR, 0, 0.082, false], [J.calfL, J.footL, 0, 0.05, false], [J.calfR, J.footR, 0, 0.05, false],
  [J.upperArmL, J.foreArmL, 0, 0.05, false], [J.upperArmR, J.foreArmR, 0, 0.05, false],
];
const COUNT = PARTS.length;
const v = new Float64Array(3);
const gap = new Float64Array(4);

/** Vector from the nearest point of segment q to the nearest point of segment p, into `gap`, then its length. */
function between(p: Float64Array, a: number, q: Float64Array, b: number) {
  const ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = q[b + 3] - q[b], vy = q[b + 4] - q[b + 1], vz = q[b + 5] - q[b + 2];
  const wx = p[a] - q[b], wy = p[a + 1] - q[b + 1], wz = p[a + 2] - q[b + 2];
  const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz, uw = ux * wx + uy * wy + uz * wz, vw = vx * wx + vy * wy + vz * wz;
  const den = uu * vv - uv * uv;
  let s = den > 1e-9 ? clamp((uv * vw - vv * uw) / den, 0, 1) : 0;
  const t = vv > 1e-9 ? clamp((uv * s + vw) / vv, 0, 1) : 0;
  s = uu > 1e-9 ? clamp((uv * t - uw) / uu, 0, 1) : 0;
  gap[0] = wx + ux * s - vx * t; gap[1] = wy + uy * s - vy * t; gap[2] = wz + uz * s - vz * t;
  gap[3] = Math.sqrt(gap[0] * gap[0] + gap[1] * gap[1] + gap[2] * gap[2]);
}

export class Flesh {
  private readonly ends = new Float64Array(COUNT * 6);
  /** Middle and half length of each capsule, with its radius. */
  private readonly ball = new Float64Array(COUNT * 4);
  private readonly scale: number;
  constructor(scale: number) { this.scale = scale; }

  wrap(b: Body) {
    const { p, g } = b;
    for (let i = 0; i < COUNT; i++) {
      const [a, c, ahead] = PARTS[i], o = i * 6;
      v.fill(0);
      if (ahead) qrot(v, 0, g, (i === 0 ? J.hips : i === 3 ? J.head : i === 1 ? J.spine1 : J.chest) * 4, 0, 0, ahead * this.scale);
      for (let k = 0; k < 3; k++) { this.ends[o + k] = p[a * 3 + k] + v[k]; this.ends[o + 3 + k] = p[c * 3 + k] + v[k]; this.ball[i * 4 + k] = (this.ends[o + k] + this.ends[o + 3 + k]) / 2; }
      const { ends } = this;
      this.ball[i * 4 + 3] = Math.sqrt((ends[o + 3] - ends[o]) ** 2 + (ends[o + 4] - ends[o + 1]) ** 2 + (ends[o + 5] - ends[o + 2]) ** 2) / 2 + PARTS[i][3] * this.scale;
    }
  }

  /** Adds to `push` (x, z) the level shift that would bring this body out of `other`; returns the depth. */
  press(other: Flesh, push: Float64Array, slack: number) {
    let deep = 0, x = 0, z = 0;
    for (let i = 0; i < COUNT; i++) for (let j = 0; j < COUNT; j++) {
      const p = this.ball, q = other.ball, a = i * 4, b = j * 4, x0 = p[a] - q[b], y0 = p[a + 1] - q[b + 1], z0 = p[a + 2] - q[b + 2], far = p[a + 3] + q[b + 3] - slack;
      if (x0 * x0 + y0 * y0 + z0 * z0 > far * far || (!PARTS[i][4] && !PARTS[j][4] && (i > 9 || j > 9))) continue;
      between(this.ends, i * 6, other.ends, j * 6);
      const d = PARTS[i][3] * this.scale + PARTS[j][3] * other.scale - slack - gap[3];
      if (d <= 0) continue;
      const flat = len2(gap[0], gap[2]);
      if (flat < 1e-4) continue;
      x += (gap[0] / flat) * d * d; z += (gap[2] / flat) * d * d;
      if (d > deep) deep = d;
    }
    const l = len2(x, z);
    if (l > 1e-9) { push[0] += (x / l) * deep; push[1] += (z / l) * deep; }
    return deep;
  }

  /** Moves the point at `i` of `at` to the skin of the trunk or a leg, `out` metres off it, and leaves the way out in `normal`. */
  skin(at: Float64Array, i: number, out: number, normal: Float64Array) {
    let deep = -Infinity;
    for (let k = 0; k < 3; k++) probe[k] = probe[k + 3] = at[i + k];
    for (let q = 0; q < 10; q++) {
      if (q === 3) continue;
      between(probe, 0, this.ends, q * 6);
      const l = gap[3], d = PARTS[q][3] * this.scale + out - l;
      if (d > deep && l > 1e-4) { deep = d; normal[0] = gap[0] / l; normal[1] = gap[1] / l; normal[2] = gap[2] / l; }
    }
    for (let k = 0; k < 3; k++) at[i + k] += normal[k] * deep;
  }

  /** How deep a ball at (x, y, z) sits in the trunk or head, or with `legs` in a thigh, with the way out left in `out`. */
  sink(x: number, y: number, z: number, r: number, out: Float64Array, legs = false) {
    let deep = 0;
    probe[0] = probe[3] = x; probe[1] = probe[4] = y; probe[2] = probe[5] = z;
    for (let i = 0; i < (legs ? 8 : 4); i++) {
      if (i === 4 || i === 5) continue;
      between(probe, 0, this.ends, i * 6);
      const l = gap[3], d = PARTS[i][3] * this.scale * (i === 3 ? 0.95 : 0.92) + r - l;
      if (d > deep && l > 1e-4) { deep = d; out[0] = gap[0] / l; out[1] = gap[1] / l; out[2] = gap[2] / l; }
    }
    return deep;
  }
}
const probe = new Float64Array(6);
