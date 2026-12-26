import { BONES, BONE_COUNT } from '../contract.ts';
import type { Bone, Skeleton } from '../contract.ts';

const REST: Partial<Record<Bone, readonly [number, number, number]>> = {
  hips: [0, 0.96, 0], spine1: [0, 1.06, -0.005], spine2: [0, 1.18, -0.01], chest: [0, 1.3, -0.015], neck: [0, 1.52, -0.02], head: [0, 1.61, 0], jaw: [0, 1.625, 0.025],
  clavL: [0.025, 1.46, 0.01], upperArmL: [0.185, 1.455, -0.02], upperTwistL: [0.33, 1.455, -0.02], foreArmL: [0.475, 1.455, -0.02], foreTwistL: [0.605, 1.455, -0.02], handL: [0.735, 1.455, -0.02],
  thumb1L: [0.765, 1.445, 0.015], thumb2L: [0.8, 1.44, 0.035], index1L: [0.825, 1.455, 0.012], index2L: [0.868, 1.455, 0.014], fingers1L: [0.822, 1.455, -0.022], fingers2L: [0.864, 1.455, -0.022],
  thumb3L: [0.826, 1.428, 0.057], index3L: [0.894, 1.454, 0.012], fingers3L: [0.893, 1.454, -0.026], ring1L: [0.815, 1.453, -0.042], ring2L: [0.855, 1.451, -0.053], ring3L: [0.882, 1.45, -0.06], little1L: [0.804, 1.447, -0.062], little2L: [0.835, 1.445, -0.071], little3L: [0.856, 1.444, -0.078],
  thighL: [0.095, 0.925, 0], thighTwistL: [0.095, 0.712, 0.002], calfL: [0.095, 0.5, 0.005], footL: [0.095, 0.085, -0.02], toeL: [0.095, 0.025, 0.115],
};

/** The proportions the motion database is stored on, scaled to a standing height. */
export function defaultSkeleton(height = 1.8): Skeleton {
  const rest = new Float32Array(BONE_COUNT * 3);
  const k = height / 1.8;
  BONES.forEach(([name], i) => {
    const mirrored = name.endsWith('R');
    const p = REST[(mirrored ? `${name.slice(0, -1)}L` : name) as Bone];
    if (!p) throw new Error(name);
    rest[i * 3] = (mirrored ? -p[0] : p[0]) * k;
    rest[i * 3 + 1] = p[1] * k;
    rest[i * 3 + 2] = p[2] * k;
  });
  return { rest, height };
}
