import { BONES } from '../../../src/contract.ts';
import type { Bone, Pose } from '../../../src/contract.ts';

const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;

/** Capsules measured from the five real bodies at 1.8 m: two bones, how far in front of them the flesh sits, and its radius. */
const PARTS: readonly (readonly [Bone, Bone, number, number])[] = [
  ['hips', 'hips', 0.01, 0.145], ['spine1', 'spine2', 0.055, 0.135], ['spine2', 'chest', 0.06, 0.14], ['clavL', 'upperArmL', -0.02, 0.075], ['clavR', 'upperArmR', -0.02, 0.075], ['head', 'head', 0.01, 0.105],
  ['upperArmL', 'foreArmL', 0, 0.05], ['foreArmL', 'handL', 0, 0.042], ['upperArmR', 'foreArmR', 0, 0.05], ['foreArmR', 'handR', 0, 0.042],
  ['thighL', 'calfL', 0, 0.082], ['calfL', 'footL', 0, 0.05], ['thighR', 'calfR', 0, 0.082], ['calfR', 'footR', 0, 0.05],
];
const TRUNK = 6;
const SELF: readonly (readonly [number, number])[] = [[1, 7], [1, 9], [2, 7], [2, 9], [0, 7], [0, 9], [5, 7], [5, 9], [10, 12], [11, 13], [7, 10], [7, 12], [9, 10], [9, 12]];

export interface Flesh { ends: Float64Array; radius: Float64Array }

export function flesh(p: Pose, scale: number, out: Flesh = { ends: new Float64Array(PARTS.length * 6), radius: new Float64Array(PARTS.length) }): Flesh {
  const w = p.world, h = at.hips * 3, c = at.neck * 3, l = at.thighL * 3, r = at.thighR * 3;
  const ux = w[c] - w[h], uy = w[c + 1] - w[h + 1], uz = w[c + 2] - w[h + 2], sx = w[l] - w[r], sy = w[l + 1] - w[r + 1], sz = w[l + 2] - w[r + 2];
  let fx = sy * uz - sz * uy, fy = sz * ux - sx * uz, fz = sx * uy - sy * ux;
  const n = Math.hypot(fx, fy, fz) || 1;
  fx /= n; fy /= n; fz /= n;
  PARTS.forEach(([a, b, ahead, radius], i) => {
    const o = i * 6, p0 = at[a] * 3, p1 = at[b] * 3, k = ahead * scale;
    out.ends[o] = w[p0] + fx * k; out.ends[o + 1] = w[p0 + 1] + fy * k; out.ends[o + 2] = w[p0 + 2] + fz * k;
    out.ends[o + 3] = w[p1] + fx * k; out.ends[o + 4] = w[p1 + 1] + fy * k; out.ends[o + 5] = w[p1 + 2] + fz * k;
    out.radius[i] = radius * scale;
  });
  return out;
}

const unit = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function apart(p: Float64Array, a: number, q: Float64Array, b: number) {
  const ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = q[b + 3] - q[b], vy = q[b + 4] - q[b + 1], vz = q[b + 5] - q[b + 2];
  const wx = p[a] - q[b], wy = p[a + 1] - q[b + 1], wz = p[a + 2] - q[b + 2];
  const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz, uw = ux * wx + uy * wy + uz * wz, vw = vx * wx + vy * wy + vz * wz;
  const den = uu * vv - uv * uv;
  let s = den > 1e-9 ? unit((uv * vw - vv * uw) / den) : 0;
  const t = vv > 1e-9 ? unit((uv * s + vw) / vv) : 0;
  s = uu > 1e-9 ? unit((uv * t - uw) / uu) : 0;
  return Math.hypot(wx + ux * s - vx * t, wy + uy * s - vy * t, wz + uz * s - vz * t);
}

/** Deepest overlap of two bodies in metres. Without hands and forearms, which are meant to press into the other man. */
export function overlap(a: Flesh, b: Flesh): number {
  let deep = 0;
  for (let i = 0; i < PARTS.length; i++) for (let j = 0; j < PARTS.length; j++) {
    if (i === 7 || i === 9 || j === 7 || j === 9) continue;
    const both = i < TRUNK || j < TRUNK || (i >= 10 && j >= 10);
    if (both) deep = Math.max(deep, a.radius[i] + b.radius[j] - apart(a.ends, i * 6, b.ends, j * 6));
  }
  return deep;
}

export function selfOverlap(a: Flesh): number {
  let deep = 0;
  for (const [i, j] of SELF) deep = Math.max(deep, a.radius[i] + a.radius[j] - apart(a.ends, i * 6, a.ends, j * 6));
  return deep;
}

/** How deep the palm of a hand sits in the flesh of a body, negative when it is clear of it. */
export function depth(a: Flesh, pose: Pose, hand: 'handL' | 'handR'): number {
  const w = pose.world, h = at[hand] * 3, f = at[hand === 'handL' ? 'fingers1L' : 'fingers1R'] * 3, probe = new Float64Array(6);
  for (let k = 0; k < 3; k++) probe[k] = probe[k + 3] = (w[h + k] + w[f + k]) / 2;
  let deep = -Infinity;
  for (let i = 0; i < PARTS.length; i++) deep = Math.max(deep, a.radius[i] + 0.02 - apart(a.ends, i * 6, probe, 0));
  return deep;
}
