import { BONES } from '../contract.ts';
import type { Bone, Pose } from '../contract.ts';

export const PALETTE = 81;
export const FEATURES = 17;
const index = (b: Bone): number => BONES.findIndex(([n]) => n === b);
const PARENT = BONES.map(([, p]) => (p === null ? -1 : index(p)));
/** Bones that carry flesh: each moves in the frame of one bone as a fitted function of how the joint beside it is turned. */
export interface Muscles { wiring: readonly (readonly [frame: number, joint: number, driver: number, twist: number, axis: number])[]; coefficients: Float32Array }
export const HIPS = index('hips');
const ARMS = (['clavL', 'clavR'] as const).map(index);
const THIGHS = (['thighL', 'thighR'] as const).map(index);
export const JOINTS = { arms: ARMS.map((c) => [c + 1, c + 3] as const), legs: THIGHS.map((t) => [t, t + 2] as const) };
export const HEAD = index('head');
export const CHEST = index('chest');

const G = new Float32Array(PALETTE * 4);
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

const F = new Float64Array(FEATURES);
const D = new Float64Array(4);
const M = new Float64Array(12);
const C = new Float64Array(9);
/** The least of its volume that flesh keeps when a joint squeezes it. */
const FULL = 0.5;

/** G[from]⁻¹ G[to] into D. */
function turn(from: number, to: number): void {
  const a = from * 4, b = to * 4, ax = -G[a], ay = -G[a + 1], az = -G[a + 2], aw = G[a + 3], bx = G[b], by = G[b + 1], bz = G[b + 2], bw = G[b + 3];
  D[0] = aw * bx + ax * bw + ay * bz - az * by;
  D[1] = aw * by - ax * bz + ay * bw + az * bx;
  D[2] = aw * bz + ax * by - ay * bx + az * bw;
  D[3] = aw * bw - ax * bx - ay * by - az * bz;
}

function features(frame: number, driver: number, limb: number, axis: number): void {
  turn(frame, driver);
  const [x, y, z, w] = D;
  F[0] = 1;
  F[1] = 1 - 2 * (y * y + z * z); F[2] = 2 * (x * y - w * z); F[3] = 2 * (x * z + w * y);
  F[4] = 2 * (x * y + w * z); F[5] = 1 - 2 * (x * x + z * z); F[6] = 2 * (y * z - w * x);
  F[7] = 2 * (x * z - w * y); F[8] = 2 * (y * z + w * x); F[9] = 1 - 2 * (x * x + y * y);
  turn(driver, limb);
  const roll = 2 * Math.atan2(D[3] < 0 ? -D[axis] : D[axis], Math.abs(D[3]));
  F[10] = Math.sin(roll); F[11] = 1 - Math.cos(roll);
  const u = F[1 + axis], v = F[4 + axis], t = F[7 + axis];
  F[12] = u * u; F[13] = v * v; F[14] = u * v; F[15] = u * t; F[16] = v * t;
}

/** Flesh squeezed flat keeps some depth: the cofactors point along whichever way it has thinned, so adding them thickens only that. */
function plump(m: Float64Array): void {
  C[0] = m[5] * m[10] - m[6] * m[9]; C[1] = m[6] * m[8] - m[4] * m[10]; C[2] = m[4] * m[9] - m[5] * m[8];
  C[3] = m[2] * m[9] - m[1] * m[10]; C[4] = m[0] * m[10] - m[2] * m[8]; C[5] = m[1] * m[8] - m[0] * m[9];
  C[6] = m[1] * m[6] - m[2] * m[5]; C[7] = m[2] * m[4] - m[0] * m[6]; C[8] = m[0] * m[5] - m[1] * m[4];
  const thin = FULL - (m[0] * C[0] + m[1] * C[1] + m[2] * C[2]);
  if (thin <= 0) return;
  const by = thin / Math.hypot(...C);
  for (let i = 0; i < 9; i++) m[i + ((i / 3) | 0)] += by * C[i];
}

/** `size` is how much bigger the man is than the one the muscles were fitted on. */
function muscle(m: Muscles, i: number, world: Float32Array, rest: Float32Array, size: number, out: Float32Array): void {
  const [frame, joint, driver, limb, axis] = m.wiring[i], c = m.coefficients, at = i * FEATURES * 12, o = (BONES.length + i) * 12, q = frame * 4, j = joint * 3;
  features(frame, driver, limb, axis);
  M.fill(0);
  for (let f = 0; f < FEATURES; f++) for (let k = 0; k < 12; k++) M[k] += F[f] * c[at + f * 12 + k];
  plump(M);
  const x = G[q], y = G[q + 1], z = G[q + 2], w = G[q + 3];
  for (let k = 0; k < 4; k++) {
    const a = M[k], b = M[4 + k], d = M[8 + k];
    out[o + k] = (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - w * z) * b + 2 * (x * z + w * y) * d;
    out[o + 4 + k] = 2 * (x * y + w * z) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - w * x) * d;
    out[o + 8 + k] = 2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b + (1 - 2 * (x * x + y * y)) * d;
  }
  for (let r = 0; r < 3; r++) {
    const e = o + r * 4;
    out[e + 3] = world[j + r] + size * out[e + 3] - out[e] * rest[j] - out[e + 1] * rest[j + 1] - out[e + 2] * rest[j + 2];
  }
}

/** Fills `out` with three-row matrices taking rest space to the world: the contract's bones, then the muscles. */
export function solvePalette(pose: Pose, rest: Float32Array, muscles: Muscles, size: number, out: Float32Array): void {
  for (let i = 0; i < PARENT.length; i++) {
    const p = PARENT[i];
    if (p < 0) for (let k = 0; k < 4; k++) G[k] = pose.rot[k];
    else mul(G, i * 4, G, p * 4, pose.rot, i * 4);
  }
  for (let s = 0; s < 2; s++) {
    const clav = ARMS[s], upper = clav + 1, upperTwist = clav + 2, fore = clav + 3, foreTwist = clav + 4, hand = clav + 5;
    const thigh = THIGHS[s], thighTwist = thigh + 1;
    twist(clav, upper, 0, true);
    mul(G, upperTwist * 4, G, upper * 4, T, 0);
    twist(upper, fore, 0, true);
    mul(G, fore * 4, G, fore * 4, T, 0);
    twist(fore, hand, 0, false);
    mul(G, foreTwist * 4, G, fore * 4, T, 0);
    twist(HIPS, thigh, 1, true);
    mul(G, thighTwist * 4, G, thigh * 4, T, 0);
  }
  for (let i = 0; i < BONES.length; i++) row(i, JOINT[i], pose.world, rest, out);
  for (let i = 0; i < muscles.wiring.length; i++) muscle(muscles, i, pose.world, rest, size, out);
}

const JOINT = BONES.map(([n], i) => (n.includes('Twist') ? PARENT[i] : i));

function row(i: number, joint: number, world: Float32Array, rest: Float32Array, out: Float32Array): void {
  const q = i * 4, o = i * 12, j = joint * 3;
  const x = G[q], y = G[q + 1], z = G[q + 2], w = G[q + 3];
  const rx = rest[j], ry = rest[j + 1], rz = rest[j + 2];
  out[o] = 1 - 2 * (y * y + z * z); out[o + 1] = 2 * (x * y - w * z); out[o + 2] = 2 * (x * z + w * y);
  out[o + 4] = 2 * (x * y + w * z); out[o + 5] = 1 - 2 * (x * x + z * z); out[o + 6] = 2 * (y * z - w * x);
  out[o + 8] = 2 * (x * z - w * y); out[o + 9] = 2 * (y * z + w * x); out[o + 10] = 1 - 2 * (x * x + y * y);
  for (let k = 0; k < 3; k++) out[o + k * 4 + 3] = world[j + k] - out[o + k * 4] * rx - out[o + k * 4 + 1] * ry - out[o + k * 4 + 2] * rz;
}
