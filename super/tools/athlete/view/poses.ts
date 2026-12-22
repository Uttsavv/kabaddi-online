import * as THREE from 'three';
import { BONES, ROLES } from '../../../src/contract.ts';
import type { Act, Bone, PlayerView, Pose, Skeleton } from '../../../src/contract.ts';

type Turn = readonly [x: number, y: number, z: number];
type Stance = Partial<Record<Bone, Turn>>;

const relaxed: Stance = {
  upperArmL: [0, -14, -68], upperArmR: [0, 14, 68], foreArmL: [0, -26, 0], foreArmR: [0, 26, 0], clavL: [0, 0, -4], clavR: [0, 0, 4],
  thighL: [0, 6, 5], thighR: [0, -6, -5], footL: [0, 6, -3], footR: [0, -6, 3],
};

/** Local turns in degrees, applied roll, pitch, then yaw. */
export const STANCES: Record<string, Stance> = {
  bind: {},
  stand: relaxed,
  hero: {
    ...relaxed, hips: [0, 14, 0], chest: [-4, -8, 0], neck: [6, -4, 0], thighL: [-6, 14, 9], calfL: [10, 0, 0], thighR: [4, -16, -10], calfR: [4, 0, 0],
    upperArmL: [0, -22, -52], foreArmL: [0, -62, 0], upperArmR: [0, 16, 56], foreArmR: [0, 48, 0], footL: [-4, 6, -8], footR: [-8, -8, 10],
  },
  guard: {
    hips: [38, 0, 0], spine1: [4, 0, 0], spine2: [4, 0, 0], chest: [-4, 0, 0], neck: [-20, 0, 0], head: [-16, 0, 0],
    thighL: [-108, 34, 0], thighR: [-112, -34, 0], calfL: [98, 0, 0], calfR: [102, 0, 0], footL: [-28, 0, -6], footR: [-28, 0, 6],
    upperArmL: [0, -38, -28], upperArmR: [0, 38, 28], foreArmL: [0, -58, 14], foreArmR: [0, 58, -14], handL: [0, 0, 24], handR: [0, 0, -24],
  },
  lunge: {
    hips: [24, 24, 0], spine2: [6, 8, 0], chest: [6, 12, 0], neck: [-14, -20, 0], head: [-12, -14, 0], thighL: [-104, 6, 0], calfL: [82, 0, 0], footL: [-4, 0, 0],
    thighR: [30, -22, -8], calfR: [22, 0, 0], footR: [-18, 0, 0], toeR: [-34, 0, 0], clavL: [0, -14, 6], upperArmL: [0, -84, 6], foreArmL: [0, -8, 0], handL: [0, -6, 14],
    upperArmR: [0, -14, 34], foreArmR: [0, 62, 0],
  },
  dive: {
    hips: [84, 0, 0], spine1: [-8, 0, 0], spine2: [-10, 0, 0], chest: [-12, 0, 0], neck: [-30, 0, 0], head: [-26, 0, 0], thighL: [10, 8, 6], calfL: [32, 0, 0], thighR: [-28, -10, -6], calfR: [58, 0, 0],
    footL: [48, 0, 0], footR: [36, 0, 0], clavL: [0, -10, 18], clavR: [0, 10, -18], upperArmL: [0, -42, 58], upperArmR: [0, 42, -58], foreArmL: [0, -18, 0], foreArmR: [0, 18, 0],
  },
  overhead: {
    ...relaxed, chest: [-10, 0, 0], neck: [-10, 0, 0], clavL: [0, 0, 22], clavR: [0, 0, -22], upperArmL: [0, -14, 58], upperArmR: [0, 14, -58], foreArmL: [0, -22, 0], foreArmR: [0, 22, 0],
  },
  run: {
    hips: [16, -10, 0], chest: [4, 24, 0], neck: [-8, -8, 0], head: [-8, -6, 0], thighL: [-84, 2, 0], calfL: [92, 0, 0], footL: [-6, 0, 0], thighR: [22, 0, 0], calfR: [34, 0, 0], footR: [22, 0, 0], toeR: [-30, 0, 0],
    upperArmL: [0, 42, -58], foreArmL: [0, -92, 0], upperArmR: [0, 58, 54], foreArmR: [0, 96, 0],
  },
  lineup: {
    ...relaxed, upperArmL: [0, -10, -64], upperArmR: [0, 10, 64], foreArmL: [0, -18, 0], foreArmR: [0, 18, 0], thighL: [0, 8, 3], thighR: [0, -8, -3], footL: [0, 6, -3], footR: [0, -6, 3],
  },
  back: { ...relaxed, thighL: [0, 10, 10], thighR: [0, -10, -10], upperArmL: [0, 0, -52], upperArmR: [0, 0, 52], foreArmL: [0, -40, 0], foreArmR: [0, 40, 0] },
};

const E = new THREE.Euler(), Q = new THREE.Quaternion(), V = new THREE.Vector3();
const PARENT = BONES.map(([, p]) => BONES.findIndex(([n]) => n === p));

export function setPose(pose: Pose, skeleton: Skeleton, stance: Stance, x: number, z: number, yaw: number, lift = 0): void {
  const world = BONES.map(() => new THREE.Quaternion());
  BONES.forEach(([name], i) => {
    let t = stance[name] ?? [0, 0, 0];
    const side = name.endsWith('L') ? -1 : 1;
    if (/^(index|fingers)/.test(name) && stance !== STANCES.bind) t = [0, 0, side * (name.includes('1') ? 24 : 34)];
    if (/^thumb/.test(name) && stance !== STANCES.bind) t = [0, side * -8, side * 12];
    Q.setFromEuler(E.set(...(t.map((d) => (d * Math.PI) / 180) as [number, number, number]), 'YXZ'));
    if (i === 0) Q.premultiply(new THREE.Quaternion().setFromAxisAngle(V.set(0, 1, 0), yaw));
    Q.toArray(pose.rot, i * 4);
    const p = PARENT[i];
    if (p < 0) {
      world[i].copy(Q);
      pose.world.set([x, 0, z], 0);
      return;
    }
    world[i].copy(world[p]).multiply(Q);
    V.fromArray(skeleton.rest, i * 3).sub(new THREE.Vector3().fromArray(skeleton.rest, p * 3)).applyQuaternion(world[p]);
    for (let k = 0; k < 3; k++) pose.world[i * 3 + k] = pose.world[p * 3 + k] + V.getComponent(k);
  });
  let low = Infinity;
  BONES.forEach(([n], i) => {
    const pad = n.startsWith('toe') ? 0.025 : n.startsWith('foot') ? 0.085 : n.startsWith('calf') ? 0.06 : 0.04;
    low = Math.min(low, pose.world[i * 3 + 1] - pad);
  });
  for (let i = 0; i < BONES.length; i++) pose.world[i * 3 + 1] += lift - low;
  pose.hips.set(pose.world.subarray(0, 3));
}

export const emptyPose = (): Pose => ({ rot: new Float32Array(BONES.length * 4), hips: new Float32Array(3), world: new Float32Array(BONES.length * 3) });

export const player = (id: number, side: 0 | 1, act: Act, over: Partial<PlayerView> = {}): PlayerView => ({
  id, side, slot: id % 7, role: ROLES[id % 7], link: -1, raider: false, human: false, onMat: true, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, act, actTime: 0, actSpan: 0, actHit: 0, dirX: 0, dirZ: 0, target: -1,
  limb: 'handR', tackle: 'waist', aura: 0, intent: 0, stamina: 1, ...over,
});
