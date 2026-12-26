import { BONES } from '../contract.ts';
import type { Bone, Pose } from '../contract.ts';

/** The bones the skin hangs on: the first of the contract's, then helpers at the shoulders, elbows, hips and knees. */
export const PALETTE = 49, SKINNED = 41;
const index = (b: Bone): number => BONES.findIndex(([n]) => n === b);
const PARENT = BONES.map(([, p]) => (p === null ? -1 : index(p)));
export const HIPS = index('hips');
const ARMS = (['clavL', 'clavR'] as const).map(index);
const THIGHS = (['thighL', 'thighR'] as const).map(index);
export const JOINTS = { arms: ARMS.map((c) => [c + 1, c + 3] as const), legs: THIGHS.map((t) => [t, t + 2] as const) };
export const HEAD = index('head');
export const CHEST = index('chest');

const G = new Float32Array((BONES.length + PALETTE - SKINNED) * 4);
const Q = new Float32Array(4);
const T = new Float32Array(4);

export const worldRotations: Readonly<Float32Array> = G;

function mul(out: Float32Array, o: number, a: Float32Array, i: number, b: Float32Array, j: number): void {
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** The part of G[from]⁻¹ G[to] that turns about one local axis. */
function twist(from: number, to: number, axis: number, invert: boolean): void {
  const a = from * 4, b = to * 4;
  const ax = -G[a], ay = -G[a + 1], az = -G[a + 2], aw = G[a + 3], bx = G[b], by = G[b + 1], bz = G[b + 2], bw = G[b + 3];
  const w = aw * bw - ax * bx - ay * by - az * bz;
  const v = axis === 0 ? aw * bx + ax * bw + ay * bz - az * by : aw * by - ax * bz + ay * bw + az * bx;
  const n = Math.hypot(v, w) || 1;
  T.fill(0);
  T[axis] = (invert ? -v : v) / n;
  T[3] = w / n;
}

function halfway(o: number, a: number, b: number): void {
  let s = 0;
  for (let k = 0; k < 4; k++) s += G[a * 4 + k] * G[b * 4 + k];
  s = s < 0 ? -1 : 1;
  let n = 0;
  for (let k = 0; k < 4; k++) n += (Q[k] = G[a * 4 + k] + s * G[b * 4 + k]) ** 2;
  n = Math.sqrt(n) || 1;
  for (let k = 0; k < 4; k++) G[o * 4 + k] = Q[k] / n;
}

/** Fills `out` with 49 three-row matrices taking rest space to the world: the contract's bones, then shoulder, elbow, hip and knee helpers for each side. */
export function solvePalette(pose: Pose, rest: Float32Array, out: Float32Array): void {
  for (let i = 0; i < PARENT.length; i++) {
    const p = PARENT[i];
    if (p < 0) for (let k = 0; k < 4; k++) G[k] = pose.rot[k];
    else mul(G, i * 4, G, p * 4, pose.rot, i * 4);
  }
  for (let s = 0; s < 2; s++) {
    const clav = ARMS[s], upper = clav + 1, upperTwist = clav + 2, fore = clav + 3, foreTwist = clav + 4, hand = clav + 5;
    const thigh = THIGHS[s], thighTwist = thigh + 1, calf = thigh + 2, helper = BONES.length + s * 4;
    twist(clav, upper, 0, true);
    mul(G, upperTwist * 4, G, upper * 4, T, 0);
    twist(upper, fore, 0, true);
    mul(G, fore * 4, G, fore * 4, T, 0);
    twist(fore, hand, 0, false);
    mul(G, foreTwist * 4, G, fore * 4, T, 0);
    twist(HIPS, thigh, 1, true);
    mul(G, thighTwist * 4, G, thigh * 4, T, 0);
    halfway(helper, clav, upperTwist);
    halfway(helper + 1, upper, fore);
    halfway(helper + 2, HIPS, thighTwist);
    halfway(helper + 3, thigh, calf);
  }
  for (let i = 0; i < PALETTE; i++) row(i, i < SKINNED ? i : i - SKINNED + BONES.length, JOINT[i], pose.world, rest, out);
}

const JOINT = Array.from({ length: PALETTE }, (_, i) => {
  if (i < SKINNED) return BONES[i][0].includes('Twist') ? PARENT[i] : i;
  const side = i < SKINNED + 4 ? 0 : 1;
  return [ARMS[side] + 1, ARMS[side] + 3, THIGHS[side], THIGHS[side] + 2][(i - SKINNED) % 4];
});

function row(i: number, turn: number, joint: number, world: Float32Array, rest: Float32Array, out: Float32Array): void {
  const q = turn * 4, o = i * 12, j = joint * 3;
  const x = G[q], y = G[q + 1], z = G[q + 2], w = G[q + 3];
  const rx = rest[j], ry = rest[j + 1], rz = rest[j + 2];
  out[o] = 1 - 2 * (y * y + z * z); out[o + 1] = 2 * (x * y - w * z); out[o + 2] = 2 * (x * z + w * y);
  out[o + 4] = 2 * (x * y + w * z); out[o + 5] = 1 - 2 * (x * x + z * z); out[o + 6] = 2 * (y * z - w * x);
  out[o + 8] = 2 * (x * z - w * y); out[o + 9] = 2 * (y * z + w * x); out[o + 10] = 1 - 2 * (x * x + y * y);
  for (let k = 0; k < 3; k++) out[o + k * 4 + 3] = world[j + k] - out[o + k * 4] * rx - out[o + k * 4 + 1] * ry - out[o + k * 4 + 2] * rz;
}
