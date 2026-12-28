import * as THREE from 'three';
import { BONES, COURT, LIMBS, type GameEvent, type Limb, type PlayerView, type Pose, type RaidView, type Side } from '../contract';
import type { Ghosts } from './ghosts';
import { CELL, FACE, FADE, SLOT, look, type Look, type Particles } from './particles';
import type { Ribbon, Ribbons } from './ribbons';
import { JOINT, type Shades } from './shades';
import { WAVES, PHANTOM, clamp, damp, hash, ramp, type Ramp, type Shared } from './shared';

export interface Shock {
  x: number; y: number; z: number;
  age: number; span: number; reach: number; amp: number;
}

/** What the picture does on contact: 0 nothing, 1 dark ink on white, 2 light ink on black, 3 the world drops away behind the bodies. */
export type Ink = 0 | 1 | 2 | 3;

const INK = new THREE.Color(0.012, 0.01, 0.018);
const WHITE = new THREE.Color(1, 0.97, 0.92);
const DUST = new THREE.Color(0.30, 0.29, 0.31);
const SWEAT = new THREE.Color(0.75, 0.85, 1);
const LIGHT = new THREE.Color();
const FRAME = 1 / 60;
/** How long the picture of a beaten man holds. */
const STILL = 5 * FRAME;
/** From the head joint to just outside each eye, in the head's own axes. */
const EYES = [new THREE.Vector3(0.062, 0.075, 0.085), new THREE.Vector3(-0.062, 0.075, 0.085)] as const;
const SPINE = (['hips', 'spine1', 'spine2', 'chest', 'neck', 'head'] as const).map((n) => BONES.findIndex(([b]) => b === n) * 4);
const EYE = new THREE.Vector3(), HEAD = new THREE.Quaternion(), TURN = new THREE.Quaternion();

const K = {
  ring: look({ cell: CELL.ring, face: FACE.ground, heat: 0.4, real: 1 }),
  ringUp: look({ cell: CELL.ring, bright: 1.5, grow: 3.8, real: 1, behind: 0.8 }),
  dustA: look({ cell: CELL.dustA, drag: 3.6, grow: 2.4, add: 0, behind: 0.6 }),
  dustB: look({ cell: CELL.dustB, drag: 3.6, grow: 2.4, add: 0, behind: 0.6 }),
  needle: look({ cell: CELL.needle, face: FACE.velocity, drag: 2.6, gravity: 7, stretch: 3.4, bright: 5, heat: 0.7 }),
  sweat: look({ cell: CELL.drops, face: FACE.velocity, drag: 1.4, gravity: 9, stretch: 0.6, bright: 0.85, add: 0.55, heat: 0.8 }),
  brush: look({ cell: CELL.brush, face: FACE.velocity, drag: 7, grow: 1.35, stretch: 3, bright: 2.2, heat: 0.45, real: 1 }),
  brushBack: look({ cell: CELL.brush, face: FACE.velocity, drag: 7, grow: 1.35, stretch: 3, bright: 3, heat: 0.45, real: 1, behind: 0.7 }),
  streak: look({ cell: CELL.brush, face: FACE.ground, bright: 1.8, heat: 0.3 }),
  streakSoft: look({ cell: CELL.brush, face: FACE.ground, bright: 1.4, heat: 0.3, fade: FADE.soft }),
  splat: look({ cell: CELL.splat, grow: 1.5, add: 0, opacity: 0.94, real: 1, behind: 0.9 }),
  star: look({ cell: CELL.star, grow: 1.35, bright: 2.2, heat: 0.4, real: 1, behind: 0.75 }),
  spark: look({ cell: CELL.star, grow: 1.5, bright: 5, heat: 1, real: 1 }),
  halo: look({ cell: CELL.glow, grow: 1.2, bright: 0.45, fade: FADE.soft, real: 1, behind: 1 }),
  crack: look({ cell: CELL.crack, face: FACE.ground, bright: 2.6, heat: 0.9, fade: FADE.reveal }),
  scar: look({ cell: CELL.crack, face: FACE.ground, add: 0, opacity: 0.6, fade: FADE.reveal }),
  arcUp: look({ cell: CELL.arc, grow: 1.7, bright: 0.7, heat: 0.2, real: 1, behind: 0.6 }),
  mote: look({ cell: CELL.shard, bright: 2.2, real: 1, fade: FADE.soft }),
  chip: look({ cell: CELL.shard, add: 0, gravity: 9.8, fade: FADE.soft }),
  grit: look({ cell: CELL.shard, add: 0, fade: FADE.soft, real: 1 }),
  confetti: look({ cell: CELL.shard, add: 0, stretch: 0.5, bright: 2.4, fade: FADE.soft, real: 1 }),
  rise: look({ cell: CELL.needle, face: FACE.velocity, drag: 0.7, stretch: 3.8, bright: 4, heat: 0.7, real: 1 }),
  ripple: look({ cell: CELL.ripple, face: FACE.ground, drag: 1.6, stretch: 4.2, grow: 1.5, heat: 0.7 }),
  jump: look({ cell: CELL.needle, face: FACE.velocity, drag: 1.5, stretch: 4, heat: 0.6 }),
  skid: look({ cell: CELL.skid, face: FACE.ground, add: 0, opacity: 0.55, stretch: 1.9, fade: FADE.soft }),
  step: look({ cell: CELL.arc, face: FACE.ground, grow: 2.2, bright: 0.4 }),
} as const;

interface Track {
  id: number;
  act: string;
  stepAt: number;
  ghostAt: number;
  skidAt: number;
  riseAt: number;
  crack: number;
}

/** Turns what happens in the raid into light, ink and dust. Shapes stand behind the bodies; only sparks cross in front, at the point of contact. */
const HANDS = ['handL', 'handR'] as const, FEET = ['footL', 'footR'] as const;
/** A hand further than this from the touch is not the one that made it. */
const REACH = 1.2;
/** Metres a second from which a raider leaves a trail. */
const SPRINT = 3.6;
const TIP: Readonly<Record<Limb, number>> = { handL: JOINT.fingers1L, handR: JOINT.fingers1R, footL: JOINT.toeL, footR: JOINT.toeR };

export class Effects {
  readonly shocks: Shock[] = Array.from({ length: 3 }, () => ({ x: 0, y: 0, z: 0, age: 1, span: 1, reach: 1, amp: 0 }));
  ink: Ink = 0;
  flash = 0;
  /** Drives the radial blur. Only dashes, hits and blasts raise it. */
  rip = 0;
  excite = 0.25;
  phantom = 0;
  readonly inkColor = new THREE.Color();
  readonly inkAt = new THREE.Vector3();
  private phantomOn = false;
  private phantomFor = 0;
  private inkT = 1;
  private inkSpan = 0;
  /** The ink holds as a still picture instead of running through its frames. */
  private inkStill = false;
  private wasOpening = false;
  private seed = 1;
  private turn = 0;
  private readonly tracks: Track[] = Array.from({ length: 16 }, (_, id) => ({ id, act: '', stepAt: 0, ghostAt: 0, skidAt: 0, riseAt: 0, crack: 0 }));

  constructor(private readonly p: Particles, private readonly ribbons: Ribbons, private readonly shades: Shades, private readonly ghosts: Ghosts, private readonly shared: Shared) {}

  reset(): void {
    this.phantomOn = false;
    this.inkT = 1;
    this.inkSpan = 0;
    this.flash = this.rip = 0;
    this.excite = 0.4;
    this.ghosts.clear();
    for (const w of this.shared.waves.value) w.w = 0;
  }

  private r(lo = 0, hi = 1): number {
    this.seed = (this.seed + 1) % 65536;
    return lo + (hi - lo) * hash(this.seed, 3);
  }

  private shock(x: number, y: number, z: number, span: number, reach: number, amp: number): void {
    let s = this.shocks[0]!;
    for (const q of this.shocks) if (q.age / q.span > s.age / s.span) s = q;
    s.x = x; s.y = y; s.z = z; s.age = 0; s.span = span; s.reach = reach; s.amp = amp;
  }

  /** Sends a ring of light out through the seams of the mat. */
  private wave(x: number, z: number, c: THREE.Color, strength: number): void {
    const { waves, waveColors } = this.shared;
    this.turn = (this.turn + 1) % WAVES;
    waves.value[this.turn]!.set(x, z, 0, strength);
    waveColors.value[this.turn]!.copy(c);
  }

  private ring(x: number, z: number, c: THREE.Color, size: number, grow: number, life: number, bright: number, delay = 0): void {
    const o = this.p.emit(K.ring, c, x, 0.02, z, size, life, 0, 0, 0, this.r(0, 6.28), 0.7, bright), d = this.p.data;
    d[o + SLOT.grow] = grow;
    d[o + SLOT.delay] = d[o + SLOT.delay]! + delay;
  }

  private dust(x: number, z: number, n: number, speed: number, size: number, dx = 0, dz = 0, opacity = 0.22): void {
    for (let i = 0; i < n; i++) {
      const a = this.r(0, 6.283), v = speed * this.r(0.4, 1), c = Math.cos(a), s = Math.sin(a);
      const o = this.p.emit(this.r() < 0.5 ? K.dustA : K.dustB, DUST, x + c * 0.12, 0.1, z + s * 0.12, size * this.r(0.6, 1.1), this.r(0.45, 0.95), c * v + dx, this.r(0.1, 0.5), s * v + dz, this.r(0, 6.28), this.r(-0.8, 0.8));
      this.p.data[o + SLOT.opacity] = opacity;
    }
  }

  /** Droplets thrown along the blow, starting at the contact. */
  private spray(k: Readonly<Look>, c: THREE.Color, x: number, y: number, z: number, dx: number, dz: number, n: number, speed: number, size: number, life: number): void {
    for (let i = 0; i < n; i++) {
      const a = this.r(-1, 1) * this.r(0.2, 1) * 1.25, e = this.r(-0.35, 1.0), v = speed * this.r(0.35, 1);
      const c1 = Math.cos(a), s1 = Math.sin(a), ce = Math.cos(e);
      this.p.emit(k, c, x, y, z, size * this.r(0.7, 1.3), life * this.r(0.5, 1.2), (dx * c1 - dz * s1) * v * ce, Math.sin(e) * v + 0.6, (dx * s1 + dz * c1) * v * ce);
    }
  }

  private crack(x: number, z: number, size: number, life: number, c: THREE.Color, bright: number): void {
    this.p.emit(K.crack, c, x, 0.018, z, size, life, 0, 0, 0, this.r(0, 6), 0, bright);
  }

  private streak(k: Readonly<Look>, x: number, z: number, dx: number, dz: number, long: number, wide: number, c: THREE.Color, life: number, bright: number): void {
    const o = this.p.emit(k, c, x + dx * long * 0.5, 0.015, z + dz * long * 0.5, wide, life, 0, 0, 0, Math.atan2(dz, dx), 0, bright);
    this.p.data[o + SLOT.stretch] = long / wide / 2;
  }

  /** A few frames of ink, only for the moments that decide a raid. */
  private punch(c: THREE.Color, x: number, y: number, z: number): void {
    this.inkT = 0;
    this.inkSpan = 4 * FRAME;
    this.inkStill = false;
    this.inkColor.copy(c);
    this.inkAt.set(x, y, z);
  }

  private light(c: THREE.Color, k: number, x: number, y: number, z: number): void {
    const s = this.shared;
    s.hitFlash.value = Math.max(s.hitFlash.value, k);
    s.hitColor.value.copy(c);
    s.hitPoint.value.set(x, y, z);
  }

  private strikeTrail(p: PlayerView, limb: Limb, w: Float32Array, c: Ramp, width: number, now: number, ink = 0.8, bright = 2.4, span = 0.2): void {
    const b: Ribbon = this.ribbons.take(p.id, limb);
    const j = TIP[limb];
    b.ramp = c; b.width = width; b.ink = ink; b.bright = bright; b.span = span; b.life = 1;
    b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
  }

  private event(e: GameEvent, raid: RaidView, poses: readonly Pose[]): void {
    const P = raid.players, id = 'actor' in e ? e.actor : -1;
    let at = -1;
    for (let i = 0; i < P.length; i++) if (P[i]!.id === id) at = i;
    const actor = at >= 0 ? P[at]! : null, world = at >= 0 ? poses[at]?.world : undefined;
    const c = ramp(actor?.side ?? raid.raidingSide), { p } = this;
    const l = Math.hypot(actor?.dirX ?? 1, actor?.dirZ ?? 0) || 1, ax = (actor?.dirX ?? 1) / l, az = (actor?.dirZ ?? 0) / l;
    switch (e.kind) {
      case 'feint':
        this.dust(e.x, e.z, 3, 1.0, 0.2);
        break;
      case 'bite':
        this.ring(e.x, e.z, PHANTOM.hot, 0.3, 2.4, 0.4, 1.4);
        break;
      case 'strike':
        this.dust(e.x, e.z, 3 + Math.round(4 * e.power), 1.6, 0.22, -ax * 1.4, -az * 1.4);
        if (e.power > 0.45) this.rip = Math.max(this.rip, 0.5 * e.power);
        break;
      case 'tag': {
        const k = 0.45 + 0.55 * e.power, { dirX: dx, dirZ: dz } = e, foot = e.limb.startsWith('foot');
        const j = TIP[e.limb], reached = world && Math.hypot(world[j]! - e.x, world[j + 2]! - e.z) < REACH;
        const x = reached ? world[j]! : e.x, y = reached ? world[j + 1]! : foot ? 0.35 : e.y, z = reached ? world[j + 2]! : e.z;
        p.emit(K.star, c.main, x, y, z, 0.6 * k, 0.2, 0, 0, 0, this.r(0, 6), 0.6, 1.7);
        p.emit(K.spark, WHITE, x, y, z, 0.11 + 0.08 * k, 0.12, 0, 0, 0, this.r(0, 6));
        for (let i = -1; i < 2; i++) p.emit(K.brushBack, i ? c.main : c.hot, x + dx * 0.25, y + i * 0.2, z + dz * 0.25, 0.17 * k * this.r(0.8, 1.3), 0.4, dx * 5, i * 1.6 + 0.5, dz * 5);
        this.spray(K.needle, c.hot, x, y, z, dx, dz, Math.round(8 + 12 * e.power), 5 + 4 * e.power, 0.05, 0.45);
        this.spray(K.sweat, SWEAT, x, y, z, dx, dz, 7, 4.5, 0.11, 0.65);
        this.dust(x, z, 3 + Math.round(4 * e.power), 2.4, 0.3, dx * 1.6, dz * 1.6);
        this.light(c.hot, 0.35 * k, x, y, z);
        this.wave(x, z, c.main, 0.6 + 0.6 * k);
        this.flash = Math.max(this.flash, 0.15 * k);
        this.rip = Math.max(this.rip, 0.3);
        this.excite = Math.min(1.1, this.excite + 0.3 + 0.1 * e.combo);
        break;
      }
      case 'phantom':
        this.phantomOn = actor?.raider === true;
        this.phantomFor = 0;
        this.ghosts.spawn(at, PHANTOM, 1.0, 1, true);
        this.ring(e.x, e.z, PHANTOM.main, 0.35, 5, 0.6, 0.35);
        p.emit(K.arcUp, PHANTOM.main, e.x, 1.4, e.z, 0.5, 0.42, 0, 0, 0, this.r(0, 6), 4);
        this.shock(e.x, 1, e.z, 0.7, 1.1, 1.1);
        this.wave(e.x, e.z, PHANTOM.main, 0.5);
        this.flash = Math.max(this.flash, 0.25);
        for (let i = 0; i < 14; i++) p.emit(K.mote, PHANTOM.hot, e.x + this.r(-0.8, 0.8), this.r(0.2, 1.8), e.z + this.r(-0.8, 0.8), this.r(0.015, 0.04), 1.3, this.r(-0.3, 0.3), this.r(0.1, 0.5), this.r(-0.3, 0.3), 0, this.r(-2, 2));
        this.excite = Math.min(1.1, this.excite + 0.3);
        break;
      case 'dodge':
        if (actor?.raider || actor?.human) this.ghosts.spawn(at, c, 0.32, actor.raider ? 0.8 : 0.4);
        if (actor?.raider) this.streak(K.streak, e.x, e.z, ax, az, 2.4, 0.26, c.main, 0.45, 1);
        this.dust(e.x, e.z, 4, 1.8, 0.24, -ax * 1.5, -az * 1.5);
        break;
      case 'leapOver':
        this.ring(e.x, e.z, c.main, 0.35, 3.4, 0.4, 1.8);
        this.dust(e.x, e.z, 7, 2.2, 0.28);
        break;
      case 'bonus':
        this.lineRipple(Math.sign(e.x) * COURT.bonus, e.z, c.hot, c.hot, 2.4);
        this.excite = Math.min(1.1, this.excite + 0.2);
        break;
      case 'broke': {
        const him = P.findIndex((q) => q.id === e.target), w = poses[him]?.world;
        this.punch(c.main, w?.[JOINT.chest] ?? e.x, w?.[JOINT.chest + 1] ?? 0.6, w?.[JOINT.chest + 2] ?? e.z);
        this.inkSpan = STILL;
        this.inkStill = true;
        this.ring(e.x, e.z, WHITE, 0.35, 3.6, 0.5, 1.2, STILL);
        this.dust(e.x, e.z, 10, 2.6, 0.36);
        this.excite = Math.min(1.1, this.excite + 0.4);
        break;
      }
      case 'stray': {
        const over = Math.abs(e.x) > COURT.halfLength - 0.3;
        this.lineRipple(over ? Math.sign(e.x) * COURT.halfLength : e.x, e.z, c.hot, c.hot, 2.4);
        break;
      }
      case 'telegraph': {
        const t = P.find((q) => q.id === e.target);
        if (!t || !actor) break;
        const dx = t.x - e.x, dz = t.z - e.z, d = Math.hypot(dx, dz) || 1;
        this.streak(K.streakSoft, e.x, e.z, dx / d, dz / d, Math.min(d, 2.6), 0.22, c.main, 0.42, 1.4);
        break;
      }
      case 'tackleMiss':
        this.dust(e.x, e.z, 6, 1.6, 0.3, ax * 2, az * 2);
        p.emit(K.brush, WHITE, e.x, 0.5, e.z, 0.12, 0.3, ax * 5, 0.1, az * 5, 0, 0, 0.6);
        break;
      case 'grab': {
        const { x, y, z } = e;
        this.spray(K.sweat, SWEAT, x, y, z, ax, az, 6, 3.5, 0.1, 0.5);
        this.dust(x, z, 12, 2.6, 0.36);
        this.shock(x, y, z, 0.3, 0.4, 0.4);
        this.wave(x, z, c.main, 1);
        p.emit(K.star, WHITE, x, y, z, 0.4, 0.14, 0, 0, 0, this.r(0, 6), 0, 2);
        this.excite = Math.min(1.1, this.excite + 0.25);
        break;
      }
      case 'burst':
      case 'breakFree': {
        const { x, z } = e;
        this.punch(c.main, x, 0.9, z);
        for (let i = 0; i < 3; i++) this.ring(x, z, i === 1 ? c.hot : c.main, 0.4, 4 + i * 1.4, 0.4 + i * 0.1, 1.0 - i * 0.25, i * 0.05);
        p.emit(K.star, c.main, x, 0.9, z, 0.7, 0.2, 0, 0, 0, this.r(0, 6), 0, 2.2);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * 6.283 + this.r(-0.2, 0.2), dx = Math.cos(a), dz = Math.sin(a);
          p.emit(K.brushBack, i % 3 ? c.main : c.hot, x + dx * 0.5, this.r(0.4, 1.4), z + dz * 0.5, this.r(0.12, 0.2), 0.42, dx * 6, 0.12, dz * 6, 0, 0, 1.6);
        }
        this.shock(x, 0.9, z, 0.55, 1, 1.1);
        this.wave(x, z, c.main, 1.4);
        for (let i = 0; i < 4; i++) this.spray(K.sweat, SWEAT, x, 0.9, z, Math.cos(i * 1.57), Math.sin(i * 1.57), 5, 5, 0.1, 0.6);
        this.dust(x, z, 13, 5, 0.42);
        this.light(c.hot, 0.6, x, 0.9, z);
        this.flash = 0.5;
        this.rip = Math.max(this.rip, 0.7);
        this.excite = 1.1;
        break;
      }
      case 'land': {
        const f = clamp(e.force, 0, 1);
        this.dust(e.x, e.z, 3 + Math.round(6 * f), 1.2 + 2.4 * f, 0.24 + 0.14 * f);
        if (f > 0.35) {
          this.ring(e.x, e.z, WHITE, 0.3, 3 + 2 * f, 0.38, 0.8 * f);
          p.emit(K.scar, INK, e.x, 0.016, e.z, 0.5 + 0.7 * f, 1.6, 0, 0, 0, this.r(0, 6));
        }
        break;
      }
      case 'awaken': {
        const { x, z } = e;
        this.punch(c.main, x, 1, z);
        for (let i = 0; i < 4; i++) this.ring(x, z, i % 2 ? c.hot : c.main, 0.4, 3.4 + i * 1.3, 0.5 + i * 0.13, 1.3 - i * 0.25, i * 0.09);
        this.crack(x, z, 2.0, 3.2, c.main, 3.4);
        for (let i = 0; i < 40; i++) {
          const a = this.r(0, 6.283), d = this.r(0.5, 2.0);
          p.emit(K.rise, c.hot, x + Math.cos(a) * d, 0.05, z + Math.sin(a) * d, this.r(0.04, 0.08), this.r(0.5, 1.1), -Math.sin(a) * 1.4, this.r(2.2, 6), Math.cos(a) * 1.4);
        }
        this.dust(x, z, 11, 4.2, 0.4);
        this.shock(x, 1, z, 0.7, 1.3, 1.4);
        this.wave(x, z, c.hot, 1.6);
        this.light(c.hot, 0.8, x, 0.6, z);
        this.flash = 0.8;
        this.rip = 0.7;
        this.excite = 1.1;
        break;
      }
      case 'raidEnd': {
        const won = e.result === 'escape';
        this.excite = won ? 1.2 : 1;
        this.phantomOn = false;
        if (e.superTackle) {
          for (const q of P) if (q.raider) this.punch(ramp((1 - q.side) as Side).main, q.x, 0.9, q.z);
          this.rip = 0.8;
        }
        if (e.points > 0 || e.superTackle) {
          const team = ramp(won ? e.side : ((1 - e.side) as Side));
          let cx = 0, cz = 0;
          for (const q of P) if (q.raider) { cx = q.x; cz = q.z; }
          this.wave(cx, cz, team.main, 1.6);
          for (let i = 0; i < 190; i++) p.emit(K.confetti, i % 3 ? team.main : i % 2 ? team.hot : WHITE, cx + this.r(-4.5, 4.5), this.r(2.6, 9), cz + this.r(-4.5, 4.5), this.r(0.05, 0.09), this.r(4.5, 7.5), this.r(-0.6, 0.6), -this.r(0.6, 1.2), this.r(-0.6, 0.6), this.r(0, 6), this.r(-7, 7));
        }
        break;
      }
    }
  }

  private lineRipple(x: number, z: number, main: THREE.Color, hot: THREE.Color, bright: number): void {
    const d = this.p.data;
    for (let s = -1; s < 2; s += 2)
      for (let i = 0; i < 2; i++) {
        const o = this.p.emit(K.ripple, i ? hot : main, x, 0.02, z + s * 0.1, 0.3, 0.45, 0, 0, s * (2 + i * 0.8), Math.PI / 2, 0, bright);
        d[o + SLOT.delay] = d[o + SLOT.delay]! + i * 0.05;
      }
    for (let i = 0; i < 12; i++) this.p.emit(K.jump, hot, x + this.r(-0.04, 0.04), 0.03, z + this.r(-1.7, 1.7), 0.035, this.r(0.3, 0.6), 0, this.r(0.8, 2.6), 0, 0, 0, bright * 1.3);
  }

  private body(p: PlayerView, i: number, w: Float32Array, raid: RaidView): void {
    const t = this.tracks[i & 15]!, c = ramp(p.side), now = this.shared.worldTime.value, real = this.shared.time.value;
    if (now < t.ghostAt - 1) t.ghostAt = t.stepAt = t.skidAt = 0;
    t.act = p.act;
    const speed = Math.hypot(p.vx, p.vz);
    const live = raid.phase === 'raid';
    const aura = live ? (p.awake ? (raid.zone > 0 ? 0.2 : 0.5) : 0) : 0;
    this.shades.aura(p.id, w, c, aura, p.awake ? (live ? 0.8 : 0) : 0);

    if (aura > 0.05 && real > t.riseAt) {
      t.riseAt = real + 0.05 / (0.3 + aura);
      const a = this.r(0, 6.283), d = this.r(0.35, 0.95), ca = Math.cos(a), sa = Math.sin(a);
      this.p.emit(K.rise, c.hot, p.x + ca * d, 0.03, p.z + sa * d, this.r(0.025, 0.05), this.r(0.45, 0.9), -ca * 0.5 - sa * 0.9, this.r(1.4, 3.6) * (0.5 + aura), -sa * 0.5 + ca * 0.9, 0, 0, 3.6 * aura);
      if (this.r() < 0.2) this.dust(p.x + ca * d, p.z + sa * d, 1, 1.4, 0.24, ca, sa, 0.2);
    }
    if (p.act === 'strike') {
      this.strikeTrail(p, p.limb, w, c, 0.08 + 0.10 * p.charge, now);
      if (p.charge > 0.4 && now > t.ghostAt) {
        t.ghostAt = now + 0.05;
        this.ghosts.spawn(i, c, 0.28, 0.85);
      }
    } else if ((p.act === 'dodge' || p.act === 'leap') && (p.raider || p.human)) {
      const k = this.phantomOn && p.raider ? PHANTOM : c;
      for (const l of FEET) this.strikeTrail(p, l, w, k, 0.05, now, 0.7, 1.6, 0.22);
      if (now > t.ghostAt) {
        t.ghostAt = now + 0.08;
        this.ghosts.spawn(i, k, 0.3, 0.65);
      }
    } else if (p.act === 'tackle') {
      for (const l of HANDS) this.strikeTrail(p, l, w, c, 0.045, now, 0.8, 1.6, 0.16);
    } else if (p.raider && live && !p.awake && speed > SPRINT) {
      const k = clamp((speed - SPRINT) / 2, 0.35, 1);
      for (const l of FEET) this.strikeTrail(p, l, w, c, 0.04, now, 0.6 * k, 1.5 * k, 0.24);
      if (speed > SPRINT + 1 && now > t.ghostAt) {
        t.ghostAt = now + 0.12;
        this.ghosts.spawn(i, c, 0.26, 0.4);
      }
    } else if (p.act === 'blown') {
      const b = this.ribbons.take(p.id, 'core'), j = JOINT.chest;
      b.ramp = ramp((1 - p.side) as Side); b.width = 0.15; b.ink = 0.95; b.bright = 1.3; b.span = 0.3; b.life = 1;
      b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
      if (w[JOINT.hips + 1]! < 0.55 && speed > 1.5 && now > t.skidAt) {
        this.skid(p, t, now, 0.5);
        this.dust(p.x, p.z, 2, 0.8, 0.24, p.vx * 0.3, p.vz * 0.3);
      }
    } else if (p.awake && speed > 2 && raid.zone === 0) {
      for (const l of LIMBS) this.strikeTrail(p, l, w, c, l === 'handL' || l === 'handR' ? 0.04 : 0.03, now, 0.35, 1.4, 0.26);
    }
    if (p.awake && speed > 4 && now > t.ghostAt) {
      t.ghostAt = now + 0.1;
      this.ghosts.spawn(i, c, 0.3, 0.6);
    }

    if (p.act === 'move' && speed > 3.4 && now > t.stepAt) {
      const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR;
      if (w[f + 1]! < 0.13) {
        t.stepAt = now + 0.17;
        this.dust(w[f]!, w[f + 2]!, p.raider ? 2 : 1, 0.5, 0.11 + 0.014 * speed, -p.vx * 0.16, -p.vz * 0.16, 0.12);
        if (p.raider && speed > 5.5) this.p.emit(K.step, WHITE, w[f]!, 0.015, w[f + 2]!, 0.2, 0.3, 0, 0, 0, Math.atan2(-p.vz, -p.vx));
      }
    }
  }

  /** Two thin lines of light that hang where his eyes have been. */
  private eyes(p: PlayerView, pose: Pose, now: number, flow: number): void {
    HEAD.identity();
    for (const o of SPINE) HEAD.multiply(TURN.fromArray(pose.rot, o));
    EYES.forEach((at, i) => {
      EYE.copy(at).applyQuaternion(HEAD);
      const b = this.ribbons.take(p.id, i ? 'eyeR' : 'eyeL'), j = JOINT.head;
      b.ramp = ramp(p.side); b.width = 0.026; b.ink = 0; b.bright = 4.5; b.life = 1;
      b.span = 0.34 * clamp(flow, 0.05, 1);
      b.push(pose.world[j]! + EYE.x, pose.world[j + 1]! + EYE.y, pose.world[j + 2]! + EYE.z, now);
    });
  }

  /** The hall comes back all at once. */
  private slam(r: PlayerView): void {
    const c = ramp(r.side);
    this.shock(r.x, 1.2, r.z, 0.7, 1.3, 1.4);
    this.light(c.hot, 0.8, r.x, 1.2, r.z);
    for (let i = 0; i < 2; i++) this.ring(r.x, r.z, i ? c.hot : c.main, 0.4, 5 + i * 1.6, 0.5 + i * 0.12, 1.2 - i * 0.3, i * 0.06);
    for (let i = 0; i < 24; i++) {
      const a = this.r(0, 6.283), d = this.r(0.4, 1.7);
      this.p.emit(K.rise, c.hot, r.x + Math.cos(a) * d, 0.05, r.z + Math.sin(a) * d, this.r(0.03, 0.06), this.r(0.4, 0.9), -Math.sin(a) * 1.2, this.r(2, 5), Math.cos(a) * 1.2);
    }
    this.flash = 0.7;
    this.rip = 0.9;
    this.excite = 1.1;
  }

  private skid(p: PlayerView, t: Track, now: number, size: number): void {
    t.skidAt = now + 0.09;
    this.p.emit(K.skid, INK, p.x, 0.012, p.z, size * 0.55, 5, 0, 0, 0, Math.atan2(-p.vz, -p.vx));
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], dt: number): void {
    this.inkT += dt;
    this.flash = Math.max(0, this.flash - dt * 4.6);
    this.rip = Math.max(0, this.rip - dt * 3.6);
    const s = this.shared;
    s.hitFlash.value = damp(s.hitFlash.value, 0, 13, dt);
    for (const q of this.shocks) q.age += dt;
    for (const e of events) this.event(e, raid, poses);
    const t = this.inkT;
    this.ink = t >= this.inkSpan ? 0 : this.inkStill ? 2 : t < 1.5 * FRAME ? 1 : t < 2.5 * FRAME ? 2 : 3;
    s.impact.value = this.ink ? 1 : 0;

    this.phantomFor += dt;
    if (this.phantomOn && this.phantomFor > 0.15 && raid.flow > 0.7) this.phantomOn = false;
    this.phantom = damp(this.phantom, this.phantomOn ? 1 : 0, this.phantomOn ? 16 : 6, dt);
    s.phantom.value = this.phantom;

    let energy = 0;
    const P = raid.players;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world;
      if (!w || p.act === 'bench') continue;
      this.body(p, i, w, raid);
      if (p.raider && raid.zone > 0 && raid.opening === 0) this.eyes(p, poses[i]!, s.worldTime.value, raid.flow);
      if (p.raider && this.wasOpening && raid.opening === 0 && raid.zone > 0) this.slam(p);
      const e = (raid.phase === 'raid' ? 1 : 0) * (p.awake ? 0.45 : 0);
      if (e > energy) {
        energy = e;
        s.energyPoint.value.set(p.x, 0.9, p.z);
        s.energyColor.value.copy(ramp(p.side).main);
      }
      if (p.act === 'blown' && p.actTime < 0.25) this.rip = Math.max(this.rip, 0.35);
    }
    for (const w of s.waves.value) { w.z += dt * 9; w.w = damp(w.w, 0, 2.4, dt); }
    this.wasOpening = raid.opening > 0;
    const flicker = 0.82 + 0.12 * Math.sin(s.time.value * 31) + 0.08 * Math.sin(s.time.value * 53);
    let want = energy * flicker;
    if (s.hitFlash.value > want) {
      want = s.hitFlash.value;
      s.energyPoint.value.copy(s.hitPoint.value);
      s.energyColor.value.copy(LIGHT.copy(s.hitColor.value));
    }
    s.energy.value = Math.max(want, damp(s.energy.value, want, 14, dt));
    const calm = raid.phase === 'intro' ? 0.5 : 0.24 + 0.22 * raid.danger + 0.05 * raid.tags;
    this.excite = this.excite > calm ? Math.max(calm, this.excite - dt * (raid.phase === 'result' ? 0.04 : 0.16)) : damp(this.excite, calm, 1.5, dt);
    s.excitement.value = damp(s.excitement.value, Math.min(1, this.excite), 7, dt);
  }
}
