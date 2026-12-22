import { BONES } from '../../../src/contract.ts';
import type { Bone, Skeleton } from '../../../src/contract.ts';
import type { Ball } from './raster.ts';

const I = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;

export interface Palette { shirt: number; skin: number; shorts: number }
export const PALETTES: readonly Palette[] = [
  { shirt: 0xf0752a, skin: 0xc98f68, shorts: 0x30303a },
  { shirt: 0x2f9fd0, skin: 0xb98058, shorts: 0x20304a },
];

/** World rotations are rebuilt from local ones, so a bad parent chain shows up as a broken figure. */
export function mannequin(skel: Skeleton, rot: Float32Array, world: Float32Array, pal: Palette, out: Ball[]) {
  const n = BONES.length;
  const g = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const p = BONES[i][1];
    const [bx, by, bz, bw] = rot.subarray(i * 4, i * 4 + 4);
    if (p === null) { g.set([bx, by, bz, bw], 0); continue; }
    const [ax, ay, az, aw] = g.subarray(I[p] * 4, I[p] * 4 + 4);
    g.set([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], i * 4);
  }
  const at = (b: Bone, x = 0, y = 0, z = 0): number[] => {
    const [qx, qy, qz, qw] = g.subarray(I[b] * 4, I[b] * 4 + 4);
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    const o = I[b] * 3;
    return [world[o] + x + qw * tx + qy * tz - qz * ty, world[o + 1] + y + qw * ty + qz * tx - qx * tz, world[o + 2] + z + qw * tz + qx * ty - qy * tx];
  };
  const limb = (a: number[], b: number[], ra: number, rb: number, color: number) => {
    const len = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const k = Math.max(2, Math.ceil(len / (Math.min(ra, rb) * 0.22)));
    for (let i = 0; i <= k; i++) {
      const t = i / k;
      out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, r: ra + (rb - ra) * t, color });
    }
  };
  const k = skel.height / 1.8;
  const dark = (c: number, f: number) => (Math.round(((c >> 16) & 255) * f) << 16) | (Math.round(((c >> 8) & 255) * f) << 8) | Math.round((c & 255) * f);
  limb(at('hips', -0.075 * k, -0.02 * k), at('hips', 0.075 * k, -0.02 * k), 0.105 * k, 0.105 * k, pal.shorts);
  limb(at('hips', -0.05 * k, 0.05 * k), at('spine2', -0.05 * k), 0.1 * k, 0.1 * k, pal.shirt);
  limb(at('hips', 0.05 * k, 0.05 * k), at('spine2', 0.05 * k), 0.1 * k, 0.1 * k, pal.shirt);
  limb(at('spine2', -0.05 * k), at('chest', -0.085 * k, 0.05 * k), 0.1 * k, 0.115 * k, pal.shirt);
  limb(at('spine2', 0.05 * k), at('chest', 0.085 * k, 0.05 * k), 0.1 * k, 0.115 * k, pal.shirt);
  limb(at('chest', -0.05 * k, 0.05 * k, 0.095 * k), at('chest', 0.05 * k, 0.05 * k, 0.095 * k), 0.04 * k, 0.04 * k, 0xffffff);
  limb(at('neck', 0, -0.03 * k), at('head', 0, 0.02 * k), 0.058 * k, 0.055 * k, pal.skin);
  limb(at('head', 0, 0.05 * k, 0.03 * k), at('head', 0, 0.09 * k, 0), 0.078 * k, 0.094 * k, pal.skin);
  limb(at('head', 0, 0.11 * k, -0.02 * k), at('head', 0, 0.115 * k, 0.005 * k), 0.092 * k, 0.09 * k, 0x1c1612);
  limb(at('head', 0, 0.06 * k, 0.105 * k), at('head', 0, 0.035 * k, 0.115 * k), 0.012 * k, 0.018 * k, dark(pal.skin, 1.1));
  for (const x of [-0.033, 0.033]) limb(at('head', x * k, 0.075 * k, 0.088 * k), at('head', x * k, 0.075 * k, 0.09 * k), 0.016 * k, 0.016 * k, 0x101010);
  for (const s of ['L', 'R'] as const) {
    const m = s === 'L' ? 1 : -1;
    const f = s === 'L' ? 1 : 0.8;
    const skin = dark(pal.skin, f);
    limb(at(`clav${s}`), at(`upperArm${s}`), 0.07 * k, 0.068 * k, dark(pal.shirt, f));
    limb(at(`upperArm${s}`), at(`foreArm${s}`), 0.06 * k, 0.043 * k, skin);
    limb(at(`upperArm${s}`), at(`upperArm${s}`, m * 0.12 * k), 0.066 * k, 0.06 * k, dark(pal.shirt, f));
    limb(at(`foreArm${s}`), at(`hand${s}`), 0.044 * k, 0.029 * k, skin);
    limb(at(`hand${s}`, m * 0.03 * k, 0, 0.018 * k), at(`index1${s}`), 0.024 * k, 0.02 * k, skin);
    limb(at(`hand${s}`, m * 0.03 * k, 0, -0.015 * k), at(`fingers1${s}`, 0, 0, -0.018 * k), 0.024 * k, 0.018 * k, skin);
    limb(at(`index1${s}`), at(`index2${s}`), 0.013 * k, 0.012 * k, skin);
    limb(at(`index2${s}`), at(`index2${s}`, m * 0.04 * k), 0.012 * k, 0.009 * k, skin);
    limb(at(`fingers1${s}`), at(`fingers2${s}`), 0.018 * k, 0.017 * k, skin);
    limb(at(`fingers1${s}`, 0, 0, -0.02 * k), at(`fingers2${s}`, 0, 0, -0.02 * k), 0.018 * k, 0.015 * k, skin);
    limb(at(`fingers2${s}`), at(`fingers2${s}`, m * 0.045 * k), 0.017 * k, 0.012 * k, skin);
    limb(at(`thumb1${s}`), at(`thumb2${s}`), 0.017 * k, 0.014 * k, skin);
    limb(at(`thumb2${s}`), at(`thumb2${s}`, m * 0.025 * k, 0, 0.015 * k), 0.014 * k, 0.011 * k, skin);
    limb(at(`thigh${s}`), at(`calf${s}`), 0.095 * k, 0.058 * k, skin);
    limb(at(`thigh${s}`), at(`thighTwist${s}`, 0, -0.03 * k), 0.102 * k, 0.088 * k, dark(pal.shorts, f));
    limb(at(`calf${s}`, 0, 0, 0.012 * k), at(`calf${s}`, 0, 0, 0.022 * k), 0.054 * k, 0.05 * k, dark(pal.skin, f * 0.8));
    limb(at(`calf${s}`), at(`foot${s}`), 0.056 * k, 0.036 * k, skin);
    limb(at(`calf${s}`, 0, -0.12 * k, -0.018 * k), at(`calf${s}`, 0, -0.17 * k, -0.018 * k), 0.054 * k, 0.05 * k, skin);
    const shoe = s === 'L' ? 0xf4f4f4 : 0xb8b8b8;
    limb(at(`foot${s}`, 0, -0.045 * k, -0.035 * k), at(`toe${s}`, 0, 0.012 * k), 0.036 * k, 0.032 * k, shoe);
    limb(at(`toe${s}`, 0, 0.01 * k), at(`toe${s}`, 0, 0.005 * k, 0.06 * k), 0.032 * k, 0.026 * k, shoe);
  }
}
