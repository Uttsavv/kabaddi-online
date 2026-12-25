import { BONES } from '../contract.ts';
import type { Bone, Skeleton } from '../contract.ts';

const at = (s: Skeleton, b: Bone): readonly number[] => { const i = BONES.findIndex(([n]) => n === b) * 3; return [s.rest[i], s.rest[i + 1], s.rest[i + 2]]; };
const apart = (s: Skeleton, a: Bone, b: Bone): number => (100 * Math.hypot(...at(s, a).map((v, k) => v - at(s, b)[k]))) / s.height;

/** Joint spacings as hundredths of standing height, with the middle 90% of 4,082 measured men (ANSUR II) and Winter's segment table. */
export const RULES: readonly (readonly [name: string, low: number, high: number, of: (s: Skeleton) => number])[] = [
  ['Shoulder to shoulder', 19, 22, (s) => apart(s, 'upperArmL', 'upperArmR')],
  ['Upper arm', 15.6, 17.6, (s) => apart(s, 'upperArmL', 'foreArmL')],
  ['Forearm', 14.2, 16.4, (s) => apart(s, 'foreArmL', 'handL')],
  ['Hip to hip', 8.8, 10.6, (s) => apart(s, 'thighL', 'thighR')],
  ['Thigh', 22.8, 25.4, (s) => apart(s, 'thighL', 'calfL')],
  ['Shin', 22.8, 25.6, (s) => apart(s, 'calfL', 'footL')],
];

export const claims = (men: readonly Skeleton[]): { name: string; low: number; high: number; values: number[] }[] => RULES.map(([name, low, high, of]) => ({ name, low, high, values: men.map(of) }));
