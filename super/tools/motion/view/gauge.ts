import { BONES, BONE_COUNT } from '../../../src/contract.ts';
import type { Bone, Limb, PlayerView, Pose, RaidView, Skeleton } from '../../../src/contract.ts';
import type { Choreographer } from '../../../src/motion/index.ts';
import { defaultSkeleton } from '../../../src/motion/index.ts';

const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;
const FLESH: readonly (readonly [Bone, Bone, number])[] = [
  ['hips', 'chest', 0.15], ['chest', 'neck', 0.15], ['neck', 'head', 0.1], ['upperArmL', 'foreArmL', 0.055], ['foreArmL', 'handL', 0.045], ['upperArmR', 'foreArmR', 0.055], ['foreArmR', 'handR', 0.045],
  ['thighL', 'calfL', 0.085], ['calfL', 'footL', 0.06], ['thighR', 'calfR', 0.085], ['calfR', 'footR', 0.06], ['handL', 'handL', 0.07], ['handR', 'handR', 0.07], ['head', 'head', 0.13],
];
const MAJOR: readonly Bone[] = ['hips', 'spine1', 'chest', 'head', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR', 'thighL', 'calfL', 'thighR', 'calfR'];

export const percentile = (list: number[], p: number) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

/** Gap from a joint to the surface of another body. */
export function gap(pose: Pose, joint: Bone, other: Pose) {
  const o = at[joint] * 3, x = pose.world[o], y = pose.world[o + 1], z = pose.world[o + 2];
  let best = Infinity;
  for (const [a, b, r] of FLESH) {
    const i = at[a] * 3, k = at[b] * 3, w = other.world, dx = w[k] - w[i], dy = w[k + 1] - w[i + 1], dz = w[k + 2] - w[i + 2], l = dx * dx + dy * dy + dz * dz;
    const t = l > 0 ? Math.max(0, Math.min(1, ((x - w[i]) * dx + (y - w[i + 1]) * dy + (z - w[i + 2]) * dz) / l)) : 0;
    best = Math.min(best, Math.hypot(x - w[i] - dx * t, y - w[i + 1] - dy * t, z - w[i + 2] - dz * t) - r);
  }
  return best;
}

/** Long legs, short arms, and shoulders of another width than the capture. */
export function odd(i: number): Skeleton {
  const s = defaultSkeleton(1.7 + (i % 4) * 0.06), leg = 1 + ((i % 3) - 1) * 0.07, arm = 1 + ((i % 5) - 2) * 0.05, lift = 0.88 * (leg - 1);
  BONES.forEach(([name], b) => {
    const o = b * 3, low = /thigh|calf|foot|toe/.test(name);
    s.rest[o + 1] = low ? s.rest[o + 1] * leg : s.rest[o + 1] + lift;
    if (/Arm|Twist[LR]|hand|thumb|index|fingers|ring|little/.test(name) && !low) { s.rest[o] *= arm; s.rest[o + 1] -= Math.abs(s.rest[o]) * 0.12; }
  });
  return s;
}

export class Gauge {
  readonly slide: number[] = [];
  readonly byAct: Record<string, number[]> = {};
  readonly jolt: number[] = [];
  readonly change: number[] = [];
  readonly touch: number[] = [];
  readonly grip: number[] = [];
  readonly sink: number[] = [];
  readonly cost: number[] = [];
  readonly worst: { size: number; what: string }[] = [];
  readonly knee: [number, number] = [9, -9];
  readonly elbow: [number, number] = [9, -9];
  wrist = 0;
  bad = 0;
  private readonly last: { rot: Float32Array; world: Float32Array; vel: Float32Array; act: string; x: number; z: number; since: number; hit: boolean; dt: number }[];
  readonly troupe: Choreographer;
  private readonly skels: readonly Skeleton[];

  constructor(troupe: Choreographer, skels: readonly Skeleton[]) {
    this.troupe = troupe; this.skels = skels;
    this.last = skels.map(() => ({ rot: new Float32Array(BONE_COUNT * 4), world: new Float32Array(BONE_COUNT * 3), vel: new Float32Array(BONE_COUNT * 3), act: '', x: 1e9, z: 0, since: 0, hit: false, dt: 1 }));
  }

  /** `dt` in dilated seconds. */
  step(raid: RaidView, dt: number, label = '') {
    const t0 = performance.now(), poses = this.troupe.update(raid, dt);
    this.cost.push(performance.now() - t0);
    raid.players.forEach((p, i) => this.one(p, poses, i, this.troupe.actors[i].tick, label));
    return poses;
  }

  private one(p: PlayerView, poses: readonly Pose[], i: number, dt: number, label: string) {
    const pose = poses[i], was = this.last[i], skel = this.skels[i], w = pose.world;
    for (const v of pose.rot) if (!Number.isFinite(v)) this.bad++;
    const jumped = Math.hypot(p.x - was.x, p.z - was.z) > 0.6;
    was.since = p.act === was.act && !jumped ? was.since + 1 : 0;
    if (!jumped && dt > 0.004) {
      for (const toe of ['toeL', 'toeR'] as const) {
        const o = at[toe] * 3, floor = skel.rest[o + 1] + 0.012;
        if (w[o + 1] < floor && was.world[o + 1] < floor && p.act !== 'blown' && p.act !== 'down') {
          const v = Math.hypot(w[o] - was.world[o], w[o + 2] - was.world[o + 2]) / dt;
          this.slide.push(v);
          (this.byAct[p.act] ??= []).push(v);
        }
      }
      for (const b of MAJOR) {
        const o = at[b] * 4, r = pose.rot, q = was.rot;
        const s = q[o] * r[o] + q[o + 1] * r[o + 1] + q[o + 2] * r[o + 2] + q[o + 3] * r[o + 3] < 0 ? -1 : 1;
        const vx = 2 * s * (-r[o + 3] * q[o] + r[o] * q[o + 3] - r[o + 1] * q[o + 2] + r[o + 2] * q[o + 1]) / dt;
        const vy = 2 * s * (-r[o + 3] * q[o + 1] + r[o + 1] * q[o + 3] - r[o + 2] * q[o] + r[o] * q[o + 2]) / dt;
        const vz = 2 * s * (-r[o + 3] * q[o + 2] + r[o + 2] * q[o + 3] - r[o] * q[o + 1] + r[o + 1] * q[o]) / dt;
        const k = at[b] * 3, d = Math.hypot(vx - was.vel[k], vy - was.vel[k + 1], vz - was.vel[k + 2]) * dt;
        was.vel[k] = vx; was.vel[k + 1] = vy; was.vel[k + 2] = vz;
        if (Math.abs(dt / was.dt - 1) > 0.4) continue;
        if (was.since === 0 || was.since > 1e6) { this.change.push(d); if (d > 0.55) this.worst.push({ size: d + 10, what: `change ${label} ${i} ${was.act}>${p.act} ${b} ${this.troupe.actors[i].clip.take}:${this.troupe.actors[i].time.toFixed(0)}` }); } else this.jolt.push(d);
        if (d > 0.3) this.worst.push({ size: d, what: `${label} ${i} ${was.act}>${p.act} ${b} ${p.actTime.toFixed(2)} ${this.troupe.actors[i].clip.take}:${this.troupe.actors[i].time.toFixed(0)}` });
      }
    }
    for (const e of ['L', 'R'] as const) {
      const k = this.angle(pose, `calf${e}`, 0), a = this.angle(pose, `foreArm${e}`, 1) * (e === 'L' ? -1 : 1), h = at[`hand${e}`] * 4;
      this.knee[0] = Math.min(this.knee[0], k); this.knee[1] = Math.max(this.knee[1], k);
      this.elbow[0] = Math.min(this.elbow[0], a); this.elbow[1] = Math.max(this.elbow[1], a);
      this.wrist = Math.max(this.wrist, 2 * Math.acos(Math.min(1, Math.abs(pose.rot[h + 3]))));
    }
    let low = 0;
    for (const b of MAJOR) low = Math.max(low, 0.03 - w[at[b] * 3 + 1]);
    this.sink.push(low);
    if (low > 0.015) this.worst.push({ size: low, what: `sink ${label} ${i} ${p.act} ${p.actTime.toFixed(2)} ${this.troupe.actors[i].clip.take}` });
    if (p.act !== was.act) was.hit = false;
    if (p.act === 'hold' && p.actTime > 0.25 && p.target >= 0) for (const h of ['handL', 'handR'] as const) this.grip.push(gap(pose, h, poses[p.target]));
    was.rot.set(pose.rot); was.world.set(w); was.act = p.act; was.dt = dt; was.x = p.x; was.z = p.z;
  }

  private angle(pose: Pose, b: Bone, axis: number) {
    const o = at[b] * 4, w = pose.rot[o + 3];
    return 2 * Math.atan2(pose.rot[o + axis] * (w < 0 ? -1 : 1), Math.abs(w));
  }

  /** Call on the frame of a blow and on the next: the hit stop holds the picture on the second. Returns the slot to pass then. */
  tag(actor: number, target: number, limb: Limb, poses: readonly Pose[], slot = this.touch.length) {
    limb = poses[actor].limb ?? limb;
    this.touch[slot] = Math.min(this.touch[slot] ?? Infinity, gap(poses[actor], limb.startsWith('foot') ? (limb.replace('foot', 'toe') as Bone) : limb, poses[target]));
    return slot;
  }
}
