import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { courtKit, dressPlayer } from '../../../raid/src/courtKit.js';
import { correctiveRig, driveCorrectives } from '../../../raid/src/correctives.js';
import { BONES } from '../contract.ts';
import type { Bone, Pose, Side, Skeleton } from '../contract.ts';
import { ALPHA } from '../stage/shared.ts';

declare const OLD_SKIN: Record<string, number>;
const KIT = [{ jersey: '#ff7a1a', shorts: '#1b1b2a' }, { jersey: '#2f7bff', shorts: '#f2f2f2' }] as const;
const AT = new Map<string, number>(BONES.map(([n], i) => [n, i]));
const LIMB = ['clav', 'upperArm', 'foreArm', 'hand', 'thigh', 'calf', 'foot', 'toe'] as const;
const OLD = ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball'] as const;
type Pair = readonly [Bone, string, (readonly [Bone, string])?];
/** New bone, old bone, and the pair they point at when the two rest poses differ. */
const PAIRS: readonly Pair[] = [
  ['hips', 'pelvis'], ['spine1', 'spine_01'], ['spine2', 'spine_02'], ['chest', 'spine_03'], ['neck', 'neck_01'], ['head', 'Head'],
  ...(['L', 'R'] as const).flatMap((s) => LIMB.map((n, i): Pair => {
    const l = s.toLowerCase(), from = n === 'hand' ? 2 : i, aims = from < 3 || n === 'thigh';
    return [`${n}${s}`, `${OLD[i]}_${l}`, ...(aims && n !== 'clav' ? [[`${LIMB[from + 1]}${s}`, `${OLD[from + 1]}_${l}`] as const] as const : [] as const)];
  })),
];

const Q = new THREE.Quaternion(), P = new THREE.Quaternion(), V = new THREE.Vector3(), W = new THREE.Vector3();

/** A player as the game before this one drew him, standing in whatever pose the new one has. */
export class OldPlayer {
  readonly root: THREE.Group;
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly rest = new Map<string, THREE.Quaternion>();
  private readonly global = BONES.map(() => new THREE.Quaternion());
  private readonly rig: unknown;
  private readonly hipShare: number;

  constructor(scene: THREE.Object3D, spec: { full: string; number: number; team: Side }, slot: number, skeleton: Skeleton) {
    this.root = clone(scene) as THREE.Group;
    const player = dressPlayer(this.root, spec.full, slot), colors = { ...KIT[spec.team], skin: new THREE.Color().setHSL(0.07, 0.35, 0.36 + 0.3 * (OLD_SKIN[spec.full] ?? 0.5)).multiplyScalar(1.9) };
    this.root.traverse((o) => {
      if (o instanceof THREE.Bone) this.bones.set(o.name, o);
      if (!(o instanceof THREE.Mesh)) return;
      o.frustumCulled = false;
      if (o.name === 'SuperHero_Court') o.material = courtKit(o, 'prime', colors, spec.number, spec.full, player);
      o.castShadow = o.receiveShadow = true;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as THREE.Material[]) if (!m.transparent) Object.assign(m, {
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.ZeroFactor, blendAlpha: ALPHA.body,
      });
    });
    this.root.scale.setScalar(player?.height ?? 1);
    this.root.updateMatrixWorld(true);
    const place = (n: string): THREE.Vector3 => this.bones.get(n)!.getWorldPosition(new THREE.Vector3()), fresh = (n: Bone): THREE.Vector3 => new THREE.Vector3().fromArray(skeleton.rest, AT.get(n)! * 3);
    for (const [bone, old, aim] of PAIRS) {
      const q = this.bones.get(old)!.getWorldQuaternion(new THREE.Quaternion());
      const from = /^hand/.test(bone) ? [bone.replace('hand', 'foreArm') as Bone, old.replace('hand', 'lowerarm')] as const : [bone, old] as const;
      if (aim) q.premultiply(new THREE.Quaternion().setFromUnitVectors(place(aim[1]).sub(place(from[1])).normalize(), fresh(aim[0]).sub(fresh(from[0])).normalize()));
      this.rest.set(old, q);
    }
    this.hipShare = place('pelvis').y / skeleton.rest[1];
    this.rig = correctiveRig(this.root, Object.fromEntries(this.bones));
  }

  /** `dx, dz` is how far beside the new one he stands. */
  pose(p: Pose, dx: number, dz: number): void {
    BONES.forEach(([, parent], i) => {
      const g = this.global[i].fromArray(p.rot, i * 4);
      if (parent !== null) g.premultiply(this.global[AT.get(parent)!]);
    });
    for (const [bone, old] of PAIRS) {
      const b = this.bones.get(old)!;
      b.parent!.updateWorldMatrix(old === 'pelvis', false);
      b.parent!.getWorldQuaternion(P);
      b.quaternion.copy(P.invert().multiply(Q.copy(this.global[AT.get(bone)!]).multiply(this.rest.get(old)!)));
      if (old === 'pelvis') b.position.copy(b.parent!.worldToLocal(V.set(p.hips[0] + dx, p.hips[1] * this.hipShare, p.hips[2] + dz)));
      b.updateMatrixWorld();
    }
    driveCorrectives(this.rig);
    this.root.updateMatrixWorld(true);
    let low = Infinity;
    for (const n of ['ball_l', 'ball_r']) low = Math.min(low, this.bones.get(n)!.getWorldPosition(W).y);
    const hips = this.bones.get('pelvis')!;
    if (low < 0.02) { hips.position.copy(hips.parent!.worldToLocal(hips.getWorldPosition(V).add(W.set(0, 0.02 - low, 0)))); this.root.updateMatrixWorld(true); }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.Mesh && o.name === 'SuperHero_Court') (o.material as THREE.Material).dispose(); });
  }
}

let loading: Promise<THREE.Object3D> | null = null;
export const oldReady = (): boolean => loading !== null;
export const loadOld = (): Promise<THREE.Object3D> => (loading ??= (async () => {
  const r = await fetch('roster.bin');
  if (!r.ok) throw new Error(`roster.bin: ${r.status}`);
  return (await new GLTFLoader().parseAsync(await r.arrayBuffer(), '')).scene;
})().catch((e: unknown) => { loading = null; throw e; }));
