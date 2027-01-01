import type { Body } from './body.ts';
import { J } from './db.ts';
import { clamp, hypot, qrot } from './math.ts';

/** Capsules between joints: how far the flesh sits in front of the bones, its radius at 1.8 m, and whether it counts as trunk. */
const PARTS: readonly (readonly [number, number, number, number, boolean])[] = [
  [J.hips, J.hips, 0.01, 0.145, true], [J.spine1, J.spine2, 0.055, 0.135, true], [J.spine2, J.chest, 0.06, 0.14, true], [J.head, J.head, 0.02, 0.11, true],
  [J.clavL, J.upperArmL, -0.02, 0.075, true], [J.clavR, J.upperArmR, -0.02, 0.075, true],
  [J.thighL, J.calfL, 0, 0.082, false], [J.thighR, J.calfR, 0, 0.082, false], [J.calfL, J.footL, 0, 0.05, false], [J.calfR, J.footR, 0, 0.05, false],
  [J.upperArmL, J.foreArmL, 0, 0.05, false], [J.upperArmR, J.foreArmR, 0, 0.05, false],
];
const COUNT = PARTS.length;
const v = new Float64Array(3);
const gap = new Float64Array(3);

/** Vector from the nearest point of segment q to the nearest point of segment p, into `gap`; returns its length. */
function between(p: Float64Array, a: number, q: Float64Array, b: number) {
  const ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = q[b + 3] - q[b], vy = q[b + 4] - q[b + 1], vz = q[b + 5] - q[b + 2];
  const wx = p[a] - q[b], wy = p[a + 1] - q[b + 1], wz = p[a + 2] - q[b + 2];
  const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz, uw = ux * wx + uy * wy + uz * wz, vw = vx * wx + vy * wy + vz * wz;
  const den = uu * vv - uv * uv;
  let s = den > 1e-9 ? clamp((uv * vw - vv * uw) / den, 0, 1) : 0;
  const t = vv > 1e-9 ? clamp((uv * s + vw) / vv, 0, 1) : 0;
  s = uu > 1e-9 ? clamp((uv * t - uw) / uu, 0, 1) : 0;
  gap[0] = wx + ux * s - vx * t; gap[1] = wy + uy * s - vy * t; gap[2] = wz + uz * s - vz * t;
  return Math.sqrt(gap[0] * gap[0] + gap[1] * gap[1] + gap[2] * gap[2]);
}

export class Flesh {
  private readonly ends = new Float64Array(COUNT * 6);
  /** Middle and half length of each capsule, with its radius. */
  private readonly ball = new Float64Array(COUNT * 4);
  private readonly scale: number;
  constructor(scale: number) { this.scale = scale; }

  wrap(b: Body) {
    const { p, g } = b;
    const { ends, ball } = this;
    for (let i = 0; i < COUNT; i++) {
      const part = PARTS[i], a = part[0] * 3, c = part[1] * 3, ahead = part[2], o = i * 6, m = i * 4;
      v[0] = v[1] = v[2] = 0;
      if (ahead) qrot(v, 0, g, (i === 0 ? J.hips : i === 3 ? J.head : i === 1 ? J.spine1 : J.chest) * 4, 0, 0, ahead * this.scale);
      const ax = p[a] + v[0], ay = p[a + 1] + v[1], az = p[a + 2] + v[2], cx = p[c] + v[0], cy = p[c + 1] + v[1], cz = p[c + 2] + v[2], x = cx - ax, y = cy - ay, z = cz - az;
      ends[o] = ax; ends[o + 1] = ay; ends[o + 2] = az; ends[o + 3] = cx; ends[o + 4] = cy; ends[o + 5] = cz;
      ball[m] = (ax + cx) / 2; ball[m + 1] = (ay + cy) / 2; ball[m + 2] = (az + cz) / 2;
      ball[m + 3] = Math.sqrt(x * x + y * y + z * z) / 2 + part[3] * this.scale;
    }
  }

  /** Adds to `push` (x, z) the level shift that would bring this body out of `other`; returns the depth. */
  press(other: Flesh, push: Float64Array, slack: number) {
    let deep = 0, x = 0, z = 0;
    for (let i = 0; i < COUNT; i++) for (let j = 0; j < COUNT; j++) {
      const p = this.ball, q = other.ball, a = i * 4, b = j * 4, x0 = p[a] - q[b], y0 = p[a + 1] - q[b + 1], z0 = p[a + 2] - q[b + 2], far = p[a + 3] + q[b + 3] - slack;
      if (x0 * x0 + y0 * y0 + z0 * z0 > far * far || (!PARTS[i][4] && !PARTS[j][4] && (i > 9 || j > 9))) continue;
      const d = PARTS[i][3] * this.scale + PARTS[j][3] * other.scale - slack - between(this.ends, i * 6, other.ends, j * 6);
      if (d <= 0) continue;
      const flat = hypot(gap[0], gap[2]);
      if (flat < 1e-4) continue;
      x += (gap[0] / flat) * d * d; z += (gap[2] / flat) * d * d;
      if (d > deep) deep = d;
    }
    const l = hypot(x, z);
    if (l > 1e-9) { push[0] += (x / l) * deep; push[1] += (z / l) * deep; }
    return deep;
  }

  /** How far (x, y, z) is off the skin below the head, with the way there left in `out`. */
  nearestTo(x: number, y: number, z: number, out: Float64Array) {
    let near = Infinity;
    probe[0] = probe[3] = x; probe[1] = probe[4] = y; probe[2] = probe[5] = z;
    for (let i = 0; i < COUNT; i++) {
      if (i === 3) continue;
      const l = between(probe, 0, this.ends, i * 6), d = l - PARTS[i][3] * this.scale;
      if (d < near && l > 1e-4) { near = d; out[0] = -gap[0] / l * d; out[1] = -gap[1] / l * d; out[2] = -gap[2] / l * d; }
    }
    return near;
  }

  /** How deep a ball at (x, y, z) sits in the trunk or head, with the way out left in `out`. */
  sink(x: number, y: number, z: number, r: number, out: Float64Array) {
    let deep = 0;
    probe[0] = probe[3] = x; probe[1] = probe[4] = y; probe[2] = probe[5] = z;
    for (let i = 0; i < 4; i++) {
      const l = between(probe, 0, this.ends, i * 6), d = PARTS[i][3] * this.scale * (i === 3 ? 0.95 : 0.92) + r - l;
      if (d > deep && l > 1e-4) { deep = d; out[0] = gap[0] / l; out[1] = gap[1] / l; out[2] = gap[2] / l; }
    }
    return deep;
  }
}
const probe = new Float64Array(6);
