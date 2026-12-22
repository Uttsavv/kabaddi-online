import * as THREE from 'three';
import { BONES, BONE_COUNT, type Pose } from '../../../src/contract';
import { TEAM } from '../../../src/stage/shared';

export interface BodyData { rest: number[]; pos: number[]; idx: number[]; si: number[]; sw: number[]; reg: number[] }
const I = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<string, number>;
const PARENT = BONES.map(([, p]) => (p ? I[p]! : -1));
const DIRS = ['upperArmL', 'foreArmL', 'upperArmR', 'foreArmR', 'thighL', 'calfL', 'thighR', 'calfR'] as const;
const NEXT: Record<string, string> = { upperArmL: 'foreArmL', foreArmL: 'handL', upperArmR: 'foreArmR', foreArmR: 'handR', thighL: 'calfL', calfL: 'footL', thighR: 'calfR', calfR: 'footR' };

/** lean, roll, twist, head, sink, then eight limb directions with x left, y up, z forward. */
export type Stance = number[];
const st = (lean: number, roll: number, twist: number, head: number, sink: number, ...d: number[]): Stance => [lean, roll, twist, head, sink, ...d];

export const STANCES: Record<string, Stance> = {
  idle: st(0.05, 0, 0, 0, 0, 0.35, -1, 0, 0.2, -1, 0.3, -0.35, -1, 0, -0.2, -1, 0.3, 0.15, -1, 0, 0.05, -1, 0, -0.15, -1, 0, -0.05, -1, 0),
  guard: st(0.5, 0, 0, -0.35, 0, 0.9, -0.5, 0.5, 0.6, 0.1, 0.8, -0.9, -0.5, 0.5, -0.6, 0.1, 0.8, 0.6, -0.75, 0.6, 0.15, -1, -0.45, -0.6, -0.75, 0.6, -0.15, -1, -0.45),
  charge: st(0.62, 0, 0.35, -0.5, 0, 0.7, -0.6, -0.55, 0.3, -0.7, 0.5, -0.7, -0.5, -0.8, -0.5, -0.8, -0.1, 0.55, -0.62, 0.8, 0.2, -1, -0.6, -0.5, -0.9, -0.35, -0.15, -0.55, -0.8),
  lunge: st(0.75, 0, 0.55, -0.55, 0, 0.6, -0.4, -0.8, 0.5, 0.2, -0.8, -0.25, 0.12, 1, -0.1, 0.12, 1, 0.25, -0.55, 0.95, 0.05, -1, -0.15, -0.25, -0.75, -0.85, -0.1, -0.45, -0.95),
  kick: st(-0.45, 0.1, -0.3, 0.25, 0, 0.9, 0.1, -0.3, 0.7, 0.3, 0.5, -0.8, 0.0, -0.5, -0.6, -0.5, 0.5, 0.05, -1, 0.15, 0.05, -1, -0.35, -0.12, 0.12, 1, -0.05, 0.10, 1),
  dodge: st(-0.25, 0.65, -0.5, 0, 0, 0.9, 0.3, 0.1, 0.5, 0.8, 0.3, -0.8, -0.2, 0.5, -0.5, 0.5, 0.6, 0.75, -0.7, 0.25, 0.4, -1, -0.25, -0.35, -0.85, 0.55, -0.1, -1, -0.5),
  dive: st(1.25, 0, 0, -0.9, 0, 0.3, 0.05, 1, 0.12, 0.0, 1, -0.3, 0.05, 1, -0.12, 0.0, 1, 0.2, -0.35, -0.9, 0.1, -0.3, -0.95, -0.2, -0.6, 0.3, -0.1, -0.7, -0.75),
  hold: st(0.95, 0, 0, -0.4, 0, 0.35, -0.1, 0.9, -0.5, 0.1, 0.8, -0.35, -0.1, 0.9, 0.5, 0.1, 0.8, 0.4, -0.6, 0.6, 0.1, -0.8, -0.7, -0.35, -0.6, -0.6, -0.1, -0.4, -0.9),
  blown: st(-0.85, 0.25, 0.3, 0.6, 0, 0.9, 0.4, 0.6, 0.7, 0.3, 0.9, -0.8, 0.7, 0.4, -0.6, 0.6, 0.8, 0.35, -0.2, 1, 0.2, -0.55, 0.8, -0.3, 0.05, 1, -0.2, -0.7, 0.7),
  down: st(-1.5, 0, 0, 0.3, 0, 0.9, 0.0, 0.4, 0.8, 0.0, 0.5, -0.9, 0.0, 0.3, -0.6, 0.0, 0.8, 0.3, 0.25, 1, 0.15, -0.4, 0.9, -0.3, 0.02, 1, -0.1, 0.0, 1),
  struggle: st(0.85, 0.1, 0.2, -0.6, 0, 0.3, 0.05, 1, 0.1, 0.2, 1, -0.7, -0.3, 0.6, -0.3, 0.2, 0.9, 0.3, -0.7, 0.7, 0.1, -1, -0.3, -0.35, -0.7, -0.75, -0.1, -0.5, -0.9),
  roar: st(-0.3, 0, 0, -0.45, 0, 0.75, -0.6, 0.05, 0.6, -0.1, 0.75, -0.75, -0.6, 0.05, -0.6, -0.1, 0.75, 0.5, -0.85, 0.35, 0.25, -1, -0.25, -0.5, -0.85, 0.35, -0.25, -1, -0.25),
  hero: st(-0.12, 0, 0.1, -0.2, 0, 0.55, 0.85, 0.05, -0.1, 1, 0.15, -0.6, -0.8, 0.2, 0.3, -0.5, 0.8, 0.28, -1, 0.1, 0.12, -1, -0.05, -0.28, -1, 0.1, -0.12, -1, -0.05),
};

export function run(phase: number, speed: number): Stance {
  const k = Math.min(1, speed / 6), s = Math.sin(phase), arm = 0.9 * k;
  const leg = (p: number, side: number): number[] => {
    const f = Math.sin(p) * (0.35 + 0.75 * k), lift = Math.max(0, Math.cos(p)) * (0.4 + 0.9 * k);
    return [side * 0.12, -1, f + 0.1, side * 0.05, -1, f * 0.4 - lift * 1.3 - 0.12];
  };
  const sw = (v: number, side: number): number[] => [side * 0.45, -0.85, v * arm, side * -0.05, 0.1 + v * 0.45, 0.95 - Math.max(0, -v) * 0.35];
  return st(0.18 + 0.34 * k, 0, s * -0.3 * k, -0.2 - 0.12 * k, 0, ...sw(-s, 1), ...sw(s, -1), ...leg(phase, 1), ...leg(phase + Math.PI, -1));
}

export class Mannequin implements Pose {
  readonly rot = new Float32Array(BONE_COUNT * 4);
  readonly hips = new Float32Array(3);
  readonly world = new Float32Array(BONE_COUNT * 3);
  readonly object = new THREE.Group();
  readonly now = STANCES.idle!.slice();
  private readonly bones: THREE.Bone[];
  private readonly q = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion());

  constructor(private readonly d: BodyData, team: 0 | 1, tone: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(d.sw, 4));
    g.setIndex(d.idx);
    g.computeVertexNormals();
    const skin = new THREE.Color(0.36, 0.17, 0.09).multiplyScalar(tone), c = TEAM[team];
    const cloth = c.main.clone().multiplyScalar(0.62), shorts = new THREE.Color(0.02, 0.022, 0.03), hair = new THREE.Color(0.012, 0.01, 0.01), shoe = c.main.clone().multiplyScalar(0.35);
    const pal = [skin, cloth, shorts, hair, shoe], col: number[] = [], pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    d.reg.forEach((r, i) => {
      col.push(pal[r]!.r, pal[r]!.g, pal[r]!.b);
      const o = r === 1 ? 0.014 : r === 2 ? 0.02 : r === 3 ? 0.012 : 0;
      pos.setXYZ(i, pos.getX(i) + nor.getX(i) * o, pos.getY(i) + nor.getY(i) * o, pos.getZ(i) + nor.getZ(i) * o);
    });
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0 }));
    this.bones = BONES.map(([n], i) => {
      const b = new THREE.Bone(); b.name = n;
      const p = PARENT[i]!;
      b.position.set(...([0, 1, 2].map((k) => d.rest[i * 3 + k]! - (p >= 0 ? d.rest[p * 3 + k]! : 0)) as [number, number, number]));
      return b;
    });
    this.bones.forEach((b, i) => (PARENT[i]! >= 0 ? this.bones[PARENT[i]!]!.add(b) : this.object.add(b)));
    this.object.add(mesh);
    this.object.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(this.bones), new THREE.Matrix4());
  }

  solve(target: Stance, x: number, y: number, z: number, yaw: number, rate: number, dt: number): void {
    const s = this.now, k = 1 - Math.exp(-rate * dt);
    for (let i = 0; i < s.length; i++) s[i]! += (target[i]! - s[i]!) * k;
    const root = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - yaw);
    const eul = (a: number, b: number, c: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(a, b, c, 'YXZ'));
    const body = root.clone().multiply(eul(s[0]! * 0.45, s[2]! * 0.3, s[1]! * 0.6));
    const W = this.q, rest = this.d.rest, v = new THREE.Vector3(), t = new THREE.Vector3();
    W[I.hips!]!.copy(body);
    W[I.spine1!]!.copy(root).multiply(eul(s[0]! * 0.65, s[2]! * 0.5, s[1]! * 0.75));
    W[I.spine2!]!.copy(root).multiply(eul(s[0]! * 0.85, s[2]! * 0.75, s[1]! * 0.9));
    W[I.chest!]!.copy(root).multiply(eul(s[0]!, s[2]!, s[1]!));
    W[I.neck!]!.copy(root).multiply(eul(s[0]! * 0.6 + s[3]! * 0.5, s[2]! * 0.4, s[1]! * 0.4));
    W[I.head!]!.copy(root).multiply(eul(s[0]! * 0.45 + s[3]!, 0, 0));
    for (let i = 0; i < BONE_COUNT; i++) {
      const n = BONES[i]![0], di = DIRS.indexOf(n as (typeof DIRS)[number]), p = PARENT[i]!;
      if (di >= 0) {
        const j = I[NEXT[n]!]!;
        v.set(rest[j * 3]! - rest[i * 3]!, rest[j * 3 + 1]! - rest[i * 3 + 1]!, rest[j * 3 + 2]! - rest[i * 3 + 2]!).normalize().applyQuaternion(W[p]!);
        t.set(s[5 + di * 3]!, s[6 + di * 3]!, s[7 + di * 3]!).normalize().applyQuaternion(root);
        W[i]!.setFromUnitVectors(v, t).multiply(W[p]!);
      } else if (n === 'footL' || n === 'footR') W[i]!.copy(W[p]!).slerp(root, 0.6);
      else if (!['hips', 'spine1', 'spine2', 'chest', 'neck', 'head'].includes(n)) W[i]!.copy(W[p]!);
    }
    let low = 9;
    for (let i = 0; i < BONE_COUNT; i++) {
      const p = PARENT[i]!;
      if (p < 0) { this.world.set([0, 0, 0], 0); continue; }
      v.set(rest[i * 3]! - rest[p * 3]!, rest[i * 3 + 1]! - rest[p * 3 + 1]!, rest[i * 3 + 2]! - rest[p * 3 + 2]!).applyQuaternion(W[p]!);
      for (let a = 0; a < 3; a++) this.world[i * 3 + a] = this.world[p * 3 + a]! + v.getComponent(a);
      const fat = n0(i);
      low = Math.min(low, this.world[i * 3 + 1]! - fat);
    }
    this.hips.set([x, y - low, z]);
    for (let i = 0; i < BONE_COUNT; i++) {
      for (let a = 0; a < 3; a++) this.world[i * 3 + a]! += this.hips[a]!;
      const l = PARENT[i]! >= 0 ? W[PARENT[i]!]!.clone().invert().multiply(W[i]!) : W[i]!;
      l.toArray(this.rot, i * 4);
      this.bones[i]!.quaternion.copy(l);
    }
    this.bones[0]!.position.set(...(this.hips as unknown as [number, number, number]));
  }
}
const n0 = (i: number): number => { const n = BONES[i]![0]; return n.startsWith('toe') ? 0.02 : n.startsWith('foot') ? 0.07 : n === 'chest' || n === 'hips' ? 0.13 : n.startsWith('hand') || n.startsWith('fing') ? 0.03 : 0.06; };
