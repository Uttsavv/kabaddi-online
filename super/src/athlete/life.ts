import * as THREE from 'three';
import type { Act, PlayerView, Pose, Temper } from '../contract.ts';
import { FACES } from './kit.ts';
import { HEAD, CHEST, HIPS, JOINTS, worldRotations } from './palette.ts';

/** Focus, strain, roar and shock for each act. */
const FACE: Record<Act, readonly [number, number, number, number]> = {
  move: [0.5, 0, 0, 0], feint: [0.5, 0.75, 0, 0], strike: [0.35, 0.3, 0.7, 0], dodge: [0.5, 0.35, 0, 0.1], leap: [0.3, 0.6, 0.35, 0],
  struggle: [0.2, 1, 0.2, 0], burst: [0.2, 0.2, 1, 0], windup: [0.7, 0.25, 0, 0], tackle: [0.3, 0.45, 0.6, 0],
  whiff: [0, 0.2, 0, 0.7], hold: [0.35, 0.95, 0, 0], blown: [0, 0.1, 0.1, 1], stagger: [0, 0.35, 0, 0.8], down: [0, 0.7, 0, 0.1], rise: [0.4, 0.45, 0, 0],
  pinned: [0, 0.9, 0.1, 0], awaken: [0.35, 0.2, 1, 0], celebrate: [0.25, 0.3, 0.88, 0], dejected: [0, 0.3, 0, 0], ready: [0.15, 0, 0, 0], bench: [0.1, 0, 0, 0], watch: [0.12, 0, 0, 0],
};
/** Pictures for which a touched man's face shows it. */
const SHOCKED = 40;
type Look = readonly [focus: number, strain: number, roar: number, shock: number, smirk: number, grin: number];
interface Nature {
  rest: Look;
  joy: Look;
  /** How far the lids hang, seconds between blinks, and how far the eyes wander. */
  lids: number;
  blink: number;
  wander: number;
}
const NATURE: Record<Temper, Nature> = {
  locked: { rest: [0.9, 0, 0, 0, 0, 0], joy: [0.5, 0, 0.85, 0, 0, 0], lids: 0.02, blink: 2.2, wander: 0.25 },
  serious: { rest: [0.88, 0.04, 0, 0, 0, 0], joy: [0.4, 0, 0.6, 0, 0, 0], lids: 0.05, blink: 1.4, wander: 0.5 },
  loose: { rest: [0.7, 0, 0, 0, 0.35, 0], joy: [0.45, 0.1, 0.5, 0, 0.08, 0.1], lids: 0.2, blink: 1.6, wander: 0.8 },
  joker: { rest: [0.85, 0, 0, 0, 0.4, 0], joy: [0.55, 0, 0.65, 0, 0, 0.12], lids: 0.16, blink: 0.8, wander: 1.5 },
};
const A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion();
const V = new THREE.Vector3();
const sat = (x: number): number => Math.min(1, Math.max(0, x));
/** Where the lids of a man of ordinary eyes rest, in eyeball radii above the middle of the eye, and how far each expression moves the lower and the upper one. */
const LIDS = { low: -0.33, high: 0.25, close: 0.64, lower: [0, 0.15, 0.22, 0.22, 0, 0.14, 0.07], upper: [0, -0.04, -0.05, -0.05, 0.25, -0.03, 0] } as const;
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

class Spring {
  readonly at = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private readonly stiffness: number;
  private readonly damping: number;
  private readonly gain: number;
  private readonly limit: number;
  constructor(stiffness: number, damping: number, gain: number, limit: number) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.gain = gain;
    this.limit = limit;
  }
  step(accel: THREE.Vector3, dt: number): void {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.speed.addScaledVector(this.at, -this.stiffness * h).addScaledVector(accel, -this.gain * h).multiplyScalar(Math.exp(-this.damping * h));
      this.at.addScaledVector(this.speed, h).clampLength(0, this.limit);
    }
  }
}

class Tracker {
  readonly speed = new THREE.Vector3();
  readonly accel = new THREE.Vector3();
  private readonly last = new THREE.Vector3(NaN, 0, 0);
  private readonly bone: number;
  constructor(bone: number) {
    this.bone = bone;
  }
  step(world: Float32Array, dt: number): void {
    A.fromArray(world, this.bone * 3);
    const jumped = !(A.distanceToSquared(this.last) < 1);
    B.copy(A).sub(this.last).divideScalar(dt);
    this.last.copy(A);
    if (jumped) {
      this.speed.set(0, 0, 0);
      this.accel.set(0, 0, 0);
      return;
    }
    const k = ease(30, dt);
    A.copy(this.speed);
    this.speed.lerp(B, k);
    this.accel.lerp(B.copy(this.speed).sub(A).divideScalar(dt), k).clampLength(0, 60);
  }
}

/** Everything about an athlete that is not in the pose: face, eyes, cloth, hair, sweat and energy. */
export class Life {
  readonly face = new Float32Array(FACES);
  /** Sideways and upward turn of the eyes, radians. */
  readonly gaze = new THREE.Vector2();
  /** Edges of the lower and the upper lid, eyeball radii above the middle of the eye. */
  readonly slit = new THREE.Vector2(LIDS.low, LIDS.high);
  readonly hair = new Spring(520, 13, 0.55, 0.05);
  readonly hem = new Spring(260, 9, 0.7, 0.07);
  /** Forward crunch, arms raised, twist to the left and twist to the right, each 0 to 1. */
  readonly folds = new THREE.Vector4();
  /** How far the left and right elbows are bent and loaded, 0 to 1. */
  readonly arms = new THREE.Vector2();
  readonly target = new THREE.Vector3();
  gazing = false;
  /** In the middle of a blink. */
  get closing(): boolean {
    return this.shut > 0;
  }
  speed = 0;
  sweat = 0.3;
  /** Blood in the face, 1 when he has nothing left. */
  flush = 0;
  clock: number;
  private readonly head = new Tracker(HEAD);
  private readonly chest = new Tracker(CHEST);
  private blinkAt: number;
  private darted = 0;
  private readonly dart = new THREE.Vector2();

  private seed: number;
  private readonly lids: number;
  /** How wide his eyes are cut, 1 for ordinary. */
  private readonly cut: number;
  private squint = 0;
  private shut = 0;

  private readonly nature: Nature;

  constructor(seed: number, lids = 0, temper: Temper = 'serious', cut = 1) {
    this.nature = NATURE[temper];
    this.seed = seed;
    this.lids = lids;
    this.cut = cut;
    this.clock = (seed * 7) % 50;
    this.blinkAt = this.clock + 1 + 3 * this.random();
  }

  private random(): number {
    this.seed = (this.seed * 16807 + 11) % 2147483647;
    return this.seed / 2147483647;
  }

  step(pose: Pose, v: PlayerView, dt: number): void {
    this.clock += dt;
    if (dt > 0) {
      const h = Math.min(dt, 0.05);
      this.head.step(pose.world, dt);
      this.chest.step(pose.world, dt);
      this.hair.step(this.head.accel, h);
      this.hem.step(this.chest.accel, h);
      this.speed += (this.chest.speed.length() - this.speed) * ease(8, h);
      const spent = 1 - v.stamina;
      this.sweat = Math.max(this.sweat, this.sweat + (0.32 + 0.68 * spent - this.sweat) * ease(0.35, h));
      this.flush += (sat((spent - 0.35) / 0.55) - this.flush) * ease(0.8, h);
    }
    Q.fromArray(worldRotations as Float32Array, HEAD * 4);
    this.expression(v, dt);
    this.wrinkle(pose.world, dt);
    Q.fromArray(worldRotations as Float32Array, HEAD * 4);
    this.eyes(pose, v, dt);
    this.part(v);
  }

  private wrinkle(world: Float32Array, dt: number): void {
    Q.fromArray(worldRotations as Float32Array, HIPS * 4).conjugate();
    R.fromArray(worldRotations as Float32Array, CHEST * 4);
    A.set(0, 1, 0).applyQuaternion(R);
    let lift = 0;
    for (const [shoulder, elbow] of JOINTS.arms) lift += sat(0.45 + 1.1 * B.fromArray(world, elbow * 3).sub(V.fromArray(world, shoulder * 3)).normalize().dot(A)) * 0.5;
    JOINTS.arms.forEach(([shoulder, elbow], e) => {
      A.fromArray(world, elbow * 3);
      const bent = B.fromArray(world, shoulder * 3).sub(A).angleTo(V.fromArray(world, (elbow + 2) * 3).sub(A)), to = sat((Math.PI - bent) / 1.7);
      this.arms.setComponent(e, this.arms.getComponent(e) + (to - this.arms.getComponent(e)) * ease(12, dt));
    });
    A.set(0, 1, 0).applyQuaternion(R);
    let knees = 0;
    for (const [hip, knee] of JOINTS.legs) knees = Math.max(knees, B.fromArray(world, knee * 3).sub(V.fromArray(world, hip * 3)).normalize().applyQuaternion(Q).z);
    A.applyQuaternion(Q);
    B.set(0, 0, 1).applyQuaternion(R).applyQuaternion(Q);
    const bend = Math.atan2(A.z, A.y), twist = Math.atan2(B.x, B.z), k = ease(16, dt), f = this.folds;
    f.x += (sat(0.85 * bend + 0.55 * Math.max(0, knees)) - f.x) * k;
    f.y += (sat(lift) - f.y) * k;
    f.z += (sat(1.7 * twist) - f.z) * k;
    f.w += (sat(-1.7 * twist) - f.w) * k;
  }

  /** Frames since the raider's hand landed on him. */
  private stung = 99;

  private expression(v: PlayerView, dt: number): void {
    this.stung = v.touched ? this.stung + 1 : 0;
    const shocked = v.touched && this.stung < SHOCKED && !v.raider;
    const { rest, joy, lids: hang, blink } = this.nature, f: readonly number[] = shocked ? FACE.blown : v.act === 'celebrate' ? joy : FACE[v.act], k = shocked ? 0.3 : ease(v.act === 'move' || v.act === 'ready' ? 5 : 14, dt);
    const calm = 1 - Math.max(f[1], f[2], f[3], v.intent);
    const effort = v.act === 'move' ? 0.45 * sat((this.speed - 1.2) / 3.5) : 0, tired = Math.max(0.4 * effort, 0.45 * (1 - v.stamina));
    const pant = (0.05 + 0.13 * (1 - v.stamina)) * (0.6 + 0.4 * Math.sin(this.clock * (4 + 4 * (1 - v.stamina))));
    for (let i = 0; i < FACES - 1; i++) {
      let to = f[i] ?? 0;
      if (i === 0) to = Math.max(to, 0.9 * v.intent, 2 * effort) * (1 - 0.8 * Math.max(f[1], f[2]));
      if (i === 1) to = v.act === 'celebrate' ? 0 : Math.min(1, Math.max(to, 0.45 * f[2]) + tired);
      if (i === 2 && v.act !== 'celebrate') to = Math.max(to, pant);
      if (i === 2 && v.act === 'struggle') to += 0.35 * Math.max(0, Math.sin(this.clock * 5));
      this.face[i + 1] += (Math.min(1, Math.max(to, rest[i] * calm)) - this.face[i + 1]) * k;
    }
    const since = this.clock - this.blinkAt;
    if (since > 0.24) this.blinkAt = this.clock + (this.random() < 0.15 ? 0.05 : blink * (1 + 2 * this.random()));
    const lids = v.act === 'dejected' ? 0.35 : v.act === 'down' || v.act === 'pinned' ? 0.25 : 0;
const mouth = this.face[2] + this.face[3] + this.face[4] + this.face[5] + this.face[6];
    if (mouth > 1) for (let i = 2; i < FACES; i++) this.face[i] /= mouth;
    this.shut = since > 0 && since < 0.24 ? Math.min(1, Math.min(since / 0.07, (0.24 - since) / 0.12)) : 0;
    this.squint = Math.min(0.4, lids + this.lids * (1 + this.face[2]) + hang * calm + 0.12 * Math.max(this.face[3], this.face[6], this.face[2])) * (1 - 0.8 * this.face[4]);
  }

  private eyes(pose: Pose, v: PlayerView, dt: number): void {
    if (this.clock > this.darted) {
      this.darted = this.clock + (v.raider ? 0.35 : 0.8) + this.random() * (v.raider ? 0.7 : 1.8);
      this.dart.set((this.random() - 0.5) * (v.raider ? 0.5 : 0.22), (this.random() - 0.5) * 0.1).multiplyScalar(this.nature.wander);
    }
    let yaw = this.dart.x, pitch = this.dart.y;
    if (v.act === 'dejected') { A.set(0, 0, 0); pitch -= 0.16; }
    else if (v.act === 'celebrate') A.set(0, 0, 0);
    else if (this.gazing) A.copy(this.target).sub(B.fromArray(pose.world, HEAD * 3));
    else if (v.dirX * v.dirX + v.dirZ * v.dirZ > 0.1 && v.act !== 'move') A.set(v.dirX, -0.08, v.dirZ);
    else A.set(0, 0, 0);
    if (A.lengthSq() > 0) {
      A.applyQuaternion(Q.conjugate());
      Q.conjugate();
      const turn = Math.atan2(A.x, A.z), lift = Math.atan2(A.y, Math.hypot(A.x, A.z));
      if (Math.abs(turn) < 1.7) {
        yaw = THREE.MathUtils.clamp(turn, -0.48, 0.48) + yaw * 0.12;
        pitch = THREE.MathUtils.clamp(lift, -0.22, 0.24) + pitch * 0.12;
      }
    }
    const k = ease(38, dt);
    this.gaze.x += (yaw - this.gaze.x) * k;
    this.gaze.y += (pitch - this.gaze.y) * k;
  }

  /** Opens the lids about the eye: the upper one goes with the gaze, and the pupil always stays clear of both. */
  private part(v: PlayerView): void {
    const f = this.face, g = this.gaze, tired = v.act === 'dejected' || v.act === 'down' || v.act === 'pinned';
    let low = LIDS.low * this.cut, high = LIDS.high * this.cut;
    for (let i = 1; i < FACES; i++) {
      low += LIDS.lower[i] * f[i];
      high += LIDS.upper[i] * f[i];
    }
    const wide = (0.30 + 0.28 * this.cut) * (1 - 0.8 * this.squint) * (1 - 0.12 * Math.max(f[2], f[3])) + 0.12 * f[4];
    const open = Math.max(tired ? 0.38 : 0.44, wide);
    g.y = THREE.MathUtils.clamp(g.y, low + 0.18, low + open - 0.12);
    const top = Math.max(low + (tired ? 0.38 : 0.44), Math.min(low + open + 0.7 * Math.max(0, g.y), g.y + 0.30 + 0.2 * f[4])), close = LIDS.close * this.cut;
    const hang = THREE.MathUtils.clamp((high - top) / close, -0.59, 0.6);
    f[0] = hang + (1 - hang) * this.shut;
    this.slit.set(low, high - close * f[0]);
  }
}
