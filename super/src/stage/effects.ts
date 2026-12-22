import * as THREE from 'three';
import { COURT, LIMBS, type GameEvent, type Limb, type PlayerView, type Pose, type RaidView } from '../contract';
import { CELL, FACE, FADE, type Particles, type Spark } from './particles';
import type { Ribbon, Ribbons } from './ribbons';
import { JOINT, type Shades } from './shades';
import { PHANTOM, clamp, damp, hash, ramp, type Ramp, type Shared } from './shared';

export interface Shock {
  x: number; y: number; z: number;
  age: number; span: number; reach: number; amp: number;
}

const INK = new THREE.Color(0.012, 0.01, 0.018);
const WHITE = new THREE.Color(1, 0.97, 0.92);
const DUST = new THREE.Color(0.30, 0.29, 0.31);
const SWEAT = new THREE.Color(0.75, 0.85, 1);
const FOOT: readonly Limb[] = ['footL', 'footR'];

interface Track {
  id: number;
  act: string;
  charge: number;
  stepAt: number;
  ghostAt: number;
  skidAt: number;
  riseAt: number;
  crack: number;
  airborne: boolean;
}

/** Turns what happens in the raid into light, ink and dust. */
export class Effects {
  readonly shocks: Shock[] = Array.from({ length: 3 }, () => ({ x: 0, y: 0, z: 0, age: 1, span: 1, reach: 1, amp: 0 }));
  ink = 0;
  flash = 0;
  excite = 0.25;
  phantom = 0;
  readonly inkColor = new THREE.Color();
  readonly inkAt = new THREE.Vector3();
  private phantomOn = false;
  private phantomFor = 0;
  private inkT = 1;
  private inkSpan = 0;
  private seed = 1;
  private readonly tracks = new Map<number, Track>();

  constructor(private readonly p: Particles, private readonly ribbons: Ribbons, private readonly shades: Shades, private readonly shared: Shared) {}

  private r(lo = 0, hi = 1): number {
    this.seed = (this.seed + 1) % 65536;
    return lo + (hi - lo) * hash(this.seed, 3);
  }

  private track(id: number): Track {
    let t = this.tracks.get(id);
    if (!t) {
      t = { id, act: '', charge: 0, stepAt: 0, ghostAt: 0, skidAt: 0, riseAt: 0, crack: 0, airborne: false };
      this.tracks.set(id, t);
    }
    return t;
  }

  private shock(x: number, y: number, z: number, span: number, reach: number, amp: number): void {
    let s = this.shocks[0]!;
    for (const q of this.shocks) if (q.age / q.span > s.age / s.span) s = q;
    Object.assign(s, { x, y, z, age: 0, span, reach, amp });
  }

  private ring(x: number, z: number, c: THREE.Color, size: number, grow: number, life: number, bright: number, real = 1, delay = 0): void {
    this.p.emit({ x, y: 0.02, z, cell: CELL.ring, face: FACE.ground, size, grow, life, color: c, bright, angle: this.r(0, 6.28), spin: 0.7, heat: 0.4, real, delay });
  }

  private dust(x: number, z: number, n: number, speed: number, size: number, dx = 0, dz = 0, opacity = 0.34): void {
    for (let i = 0; i < n; i++) {
      const a = this.r(0, 6.283), v = speed * this.r(0.4, 1);
      this.p.emit({
        x: x + Math.cos(a) * 0.12, y: 0.10, z: z + Math.sin(a) * 0.12, vx: Math.cos(a) * v + dx, vy: this.r(0.15, 0.7), vz: Math.sin(a) * v + dz, drag: 3.6, life: this.r(0.5, 1.05),
        size: size * this.r(0.6, 1.1), grow: 2.4, cell: this.r() < 0.5 ? CELL.dustA : CELL.dustB, color: DUST, add: 0, angle: this.r(0, 6.28), spin: this.r(-0.8, 0.8), opacity,
      });
    }
  }

  private spray(x: number, y: number, z: number, dx: number, dz: number, n: number, speed: number, c: THREE.Color, over: Partial<Spark> = {}): void {
    for (let i = 0; i < n; i++) {
      const a = this.r(-1, 1) * this.r(0.2, 1) * 1.25, e = this.r(-0.35, 1.0), v = speed * this.r(0.35, 1);
      const c1 = Math.cos(a), s1 = Math.sin(a), ce = Math.cos(e);
      this.p.emit({
        x, y, z, vx: (dx * c1 - dz * s1) * v * ce, vy: Math.sin(e) * v + 0.6, vz: (dx * s1 + dz * c1) * v * ce, drag: 2.6, gravity: 7, life: this.r(0.28, 0.75),
        size: this.r(0.045, 0.085), stretch: 3.4, cell: CELL.needle, face: FACE.velocity, color: c, bright: 5, heat: 0.7, ...over,
      });
    }
  }

  private brush(x: number, y: number, z: number, dx: number, dz: number, size: number, c: THREE.Color, over: Partial<Spark> = {}): void {
    this.p.emit({ x, y, z, vx: dx * 1.2, vy: 0.12, vz: dz * 1.2, drag: 7, life: 0.34, size, grow: 1.35, stretch: 3, cell: CELL.brush, face: FACE.velocity, color: c, bright: 2.2, heat: 0.45, real: 1, ...over });
  }

  private groundBrush(x: number, z: number, dx: number, dz: number, long: number, wide: number, c: THREE.Color, over: Partial<Spark> = {}): void {
    this.p.emit({ x: x + dx * long * 0.5, y: 0.015, z: z + dz * long * 0.5, size: wide, stretch: long / wide / 2, cell: CELL.brush, face: FACE.ground, angle: Math.atan2(dz, dx), color: c, life: 0.6, bright: 1.6, heat: 0.3, ...over });
  }

  private impactFrames(span: number, c: THREE.Color, x: number, y: number, z: number): void {
    this.inkT = 0;
    this.inkSpan = span;
    this.inkColor.copy(c);
    this.inkAt.set(x, y, z);
  }

  private strikeTrail(p: PlayerView, limb: Limb, w: Float32Array, c: Ramp, width: number, now: number, ink = 0.8, bright = 2.4, span = 0.2): void {
    const b: Ribbon = this.ribbons.take(p.id, limb);
    const j = JOINT[limb.startsWith('hand') ? (limb === 'handL' ? 'fingers1L' : 'fingers1R') : limb === 'footL' ? 'toeL' : 'toeR'];
    b.ramp = c; b.width = width; b.ink = ink; b.bright = bright; b.span = span; b.life = 1;
    b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
  }

  private event(e: GameEvent, raid: RaidView, poses: readonly Pose[]): void {
    const actor = 'actor' in e ? raid.players.find((q) => q.id === e.actor) : undefined;
    const c = ramp(actor?.side ?? raid.raidingSide);
    const world = actor ? poses[raid.players.indexOf(actor)]?.world : undefined;
    const now = this.shared.worldTime.value, real = this.shared.time.value;
    switch (e.kind) {
      case 'chargeStart':
        this.ring(e.x, e.z, c.main, 1.5, 0.35, 0.4, 1.6);
        this.dust(e.x, e.z, 5, 1.2, 0.26);
        break;
      case 'chargeFull':
        this.ring(e.x, e.z, c.hot, 0.5, 4.5, 0.42, 3.4);
        this.p.emit({ x: e.x, y: 1.0, z: e.z, cell: CELL.star, size: 0.55, grow: 1.6, life: 0.16, color: c.main, bright: 2.4, heat: 0.7, real: 1, angle: this.r(0, 6) });
        this.shock(e.x, 1, e.z, 0.4, 0.55, 0.8);
        this.flash = Math.max(this.flash, 0.22);
        break;
      case 'strike': {
        const d = Math.hypot(actor?.dirX ?? 1, actor?.dirZ ?? 0) || 1, dx = (actor?.dirX ?? 1) / d, dz = (actor?.dirZ ?? 0) / d;
        this.dust(e.x, e.z, 3 + Math.round(5 * e.power), 1.6, 0.24, -dx * 1.4, -dz * 1.4);
        if (e.power > 0.45) {
          this.groundBrush(e.x, e.z, dx, dz, 2.2 + 3.6 * e.power, 0.42, c.main, { life: 0.7, bright: 2.0 });
          this.ring(e.x, e.z, c.main, 0.4, 4.2, 0.4, 2.6);
          this.p.emit({ x: e.x, y: 0.018, z: e.z, cell: CELL.crack, face: FACE.ground, size: 1.0 + e.power, life: 1.8, color: c.main, bright: 2.6, heat: 0.9, fade: FADE.reveal, angle: this.r(0, 6) });
          for (let i = 0; i < 3; i++) this.brush(e.x + dx * i * 0.7, 0.55 + 0.4 * i, e.z + dz * i * 0.7, dx * 5, dz * 5, 0.13 + 0.05 * i, c.main, { delay: i * 0.02, bright: 2.8 });
          this.shock(e.x, 0.9, e.z, 0.35, 0.5, 0.7);
          this.flash = Math.max(this.flash, 0.3);
        }
        break;
      }
      case 'tag': {
        const k = 0.6 + 0.4 * e.power, { x, y, z, dirX: dx, dirZ: dz } = e;
        this.impactFrames(e.power > 0.5 ? 0.068 : 0.036, c.main, x, y, z);
        this.p.emit({ x, y, z, cell: CELL.splat, size: 0.95 * k, grow: 1.5, life: 0.30, color: INK, add: 0, opacity: 0.92, real: 1, angle: this.r(0, 6) });
        this.p.emit({ x, y, z, cell: CELL.star, size: 1.15 * k, grow: 1.35, life: 0.26, color: c.main, bright: 2.6, heat: 0.4, real: 1, angle: this.r(0, 6), spin: 0.6 });
        this.p.emit({ x, y, z, cell: CELL.star, size: 0.66 * k, grow: 1.7, life: 0.17, color: WHITE, bright: 5, heat: 1, real: 1, angle: this.r(0, 6) });
        this.p.emit({ x, y, z, cell: CELL.glow, size: 1.5 * k, grow: 1.2, life: 0.32, color: c.main, bright: 0.7, fade: FADE.soft, real: 1 });
        for (let i = 0; i < 3; i++) this.brush(x + dx * 0.25, y + (i - 1) * 0.16, z + dz * 0.25, dx * 4, dz * 4, 0.17 * k * this.r(0.8, 1.3), i === 1 ? c.hot : c.main, { vy: (i - 1) * 1.6 + 0.5, bright: 3.4, delay: i * 0.012, life: 0.42 });
        this.p.emit({ x, y, z, cell: CELL.ring, size: 0.24, grow: 3.8 * k, life: 0.24, color: c.main, bright: 1.5, real: 1, angle: this.r(0, 6), spin: 1.5 });
        this.ring(x, z, c.main, 0.4, 5.6 * k, 0.55, 1.7);
        this.ring(x, z, c.hot, 0.22, 3.6 * k, 0.30, 1.3, 1, 0.03);
        this.spray(x, y, z, dx, dz, Math.round(26 * k), 9.5 * k, c.hot);
        this.spray(x, y, z, dx, dz, 9, 5, SWEAT, { cell: CELL.drops, bright: 0.85, add: 0.55, stretch: 0.6, size: 0.12, life: 0.7, heat: 0.8, drag: 1.4, gravity: 9 });
        this.dust(x, z, 7, 2.6, 0.32, dx * 1.6, dz * 1.6);
        this.shock(x, y, z, 0.42, 0.75, 0.8 + 0.6 * e.power);
        this.shared.hitFlash.value = 1;
        this.shared.hitColor.value.copy(c.hot);
        this.shared.hitPoint.value.set(x, y, z);
        this.flash = 0.75 * k;
        this.excite = Math.min(1.1, this.excite + 0.3 + 0.1 * e.combo);
        break;
      }
      case 'phantom':
        this.phantomOn = true;
        this.phantomFor = 0;
        if (world) for (let i = 0; i < 3; i++) this.shades.ghost(e.actor, world, PHANTOM, real, 0.75 + 0.22 * i, 0.95 - 0.2 * i, -(actor?.dirX ?? 0) * 0.5 * i, -(actor?.dirZ ?? 0) * 0.5 * i);
        this.ring(e.x, e.z, PHANTOM.main, 0.35, 7, 0.9, 1.3);
        this.p.emit({ x: e.x, y: 1.0, z: e.z, cell: CELL.arc, size: 0.8, grow: 1.7, life: 0.42, color: PHANTOM.main, bright: 0.7, heat: 0.2, real: 1, angle: this.r(0, 6), spin: 4 });
        for (let i = 0; i < 16; i++) this.p.emit({ x: e.x + this.r(-0.8, 0.8), y: this.r(0.2, 1.8), z: e.z + this.r(-0.8, 0.8), vx: this.r(-0.3, 0.3), vy: this.r(0.1, 0.5), vz: this.r(-0.3, 0.3), cell: CELL.shard, size: this.r(0.015, 0.04), life: 1.3, color: PHANTOM.hot, bright: 2.2, real: 1, spin: this.r(-2, 2), fade: FADE.soft });
        this.shock(e.x, 1, e.z, 0.7, 1.1, 1.2);
        this.flash = 0.35;
        this.excite = Math.min(1.1, this.excite + 0.3);
        break;
      case 'dodge':
        if (world) this.shades.ghost(e.actor, world, c, now, 0.32, 0.7);
        this.p.emit({ x: e.x, y: 0.02, z: e.z, cell: CELL.arc, face: FACE.ground, size: 0.7, grow: 1.6, life: 0.36, color: c.main, bright: 1.6, angle: Math.atan2(actor?.dirZ ?? 0, actor?.dirX ?? 1), heat: 0.4 });
        this.dust(e.x, e.z, 5, 1.8, 0.24, -(actor?.dirX ?? 0) * 1.5, -(actor?.dirZ ?? 0) * 1.5);
        break;
      case 'leapOver':
        this.ring(e.x, e.z, c.main, 0.35, 3.4, 0.4, 2.0);
        this.dust(e.x, e.z, 8, 2.2, 0.28);
        break;
      case 'crossedMidline': this.lineRipple(0, e.z, c, 2.4); break;
      case 'baulk': this.lineRipple(Math.sign(e.x) * COURT.baulk, e.z, c, 1.4); break;
      case 'bonus':
        this.lineRipple(Math.sign(e.x) * COURT.bonus, e.z, { ...c, main: c.hot }, 2.8);
        this.excite = Math.min(1.1, this.excite + 0.2);
        break;
      case 'telegraph': {
        const t = raid.players.find((q) => q.id === e.target);
        if (!t || !actor) break;
        const dx = t.x - e.x, dz = t.z - e.z, d = Math.hypot(dx, dz) || 1;
        this.groundBrush(e.x, e.z, dx / d, dz / d, Math.min(d, 2.6), 0.26, c.main, { life: 0.42, bright: 1.5, fade: FADE.soft });
        if (world) this.p.emit({ x: world[JOINT.head]!, y: world[JOINT.head + 1]! + 0.09, z: world[JOINT.head + 2]!, cell: CELL.star, size: 0.17, grow: 1.7, life: 0.2, color: c.hot, bright: 5, heat: 1, angle: 0.6, spin: 3 });
        break;
      }
      case 'tackleMiss': {
        const dx = actor?.dirX ?? 1, dz = actor?.dirZ ?? 0;
        this.dust(e.x, e.z, 7, 1.6, 0.3, dx * 2, dz * 2);
        this.brush(e.x, 0.5, e.z, dx * 4, dz * 4, 0.12, WHITE, { bright: 0.7, life: 0.3 });
        break;
      }
      case 'grab': {
        const { x, y, z } = e;
        this.p.emit({ x, y, z, cell: CELL.splat, size: 0.62, grow: 1.5, life: 0.3, color: INK, add: 0, opacity: 0.9, real: 1, angle: this.r(0, 6) });
        this.p.emit({ x, y, z, cell: CELL.star, size: 0.6, grow: 1.6, life: 0.2, color: c.hot, bright: 5, heat: 0.9, real: 1, angle: this.r(0, 6) });
        this.ring(x, z, c.main, 0.4, 3.8, 0.45, 2.6);
        this.spray(x, y, z, actor?.dirX ?? 1, actor?.dirZ ?? 0, 12, 5.5, c.hot);
        this.dust(x, z, 9, 2, 0.32);
        this.shock(x, y, z, 0.35, 0.5, 0.8);
        this.impactFrames(0.034, c.main, x, y, z);
        this.shared.hitFlash.value = Math.max(this.shared.hitFlash.value, 0.7);
        this.shared.hitColor.value.copy(c.hot);
        this.shared.hitPoint.value.set(x, y, z);
        this.flash = Math.max(this.flash, 0.35);
        this.excite = Math.min(1.1, this.excite + 0.25);
        break;
      }
      case 'burst':
      case 'breakFree': {
        const { x, z } = e;
        this.impactFrames(0.068, c.main, x, 0.9, z);
        for (let i = 0; i < 3; i++) this.ring(x, z, i === 1 ? c.hot : c.main, 0.4, 5 + i * 1.6, 0.45 + i * 0.12, 1.5 - i * 0.35, 1, i * 0.05);
        this.p.emit({ x, y: 0.018, z, cell: CELL.crack, face: FACE.ground, size: 2.3, life: 2.4, color: c.main, bright: 3.4, heat: 1, fade: FADE.reveal, angle: this.r(0, 6) });
        this.p.emit({ x, y: 0.9, z, cell: CELL.star, size: 1.1, grow: 1.6, life: 0.24, color: c.main, bright: 2.6, heat: 0.6, real: 1, angle: this.r(0, 6) });
        this.p.emit({ x, y: 0.9, z, cell: CELL.glow, size: 2.3, grow: 1.3, life: 0.45, color: c.main, bright: 0.45, fade: FADE.soft, real: 1 });
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * 6.283 + this.r(-0.2, 0.2), dx = Math.cos(a), dz = Math.sin(a);
          this.brush(x + dx * 0.4, this.r(0.4, 1.4), z + dz * 0.4, dx * 6, dz * 6, this.r(0.14, 0.24), i % 3 ? c.main : c.hot, { bright: 1.9, life: 0.45 });
          this.p.emit({ x: x + dx * 0.6, y: 0.1, z: z + dz * 0.6, vx: dx * this.r(2, 5), vy: this.r(2, 5), vz: dz * this.r(2, 5), gravity: 9.8, life: 1.3, cell: CELL.shard, size: this.r(0.02, 0.055), color: DUST, add: 0, spin: this.r(-9, 9), fade: FADE.soft });
        }
        for (let i = 0; i < 4; i++) this.spray(x, 0.9, z, Math.cos(i * 1.57), Math.sin(i * 1.57), 11, 10, c.hot);
        this.dust(x, z, 16, 5, 0.46);
        this.shock(x, 0.9, z, 0.6, 1.2, 1.6);
        this.shared.hitFlash.value = 1;
        this.shared.hitColor.value.copy(c.hot);
        this.shared.hitPoint.value.set(x, 0.9, z);
        this.flash = 1;
        this.excite = 1.1;
        break;
      }
      case 'land': {
        const f = clamp(e.force, 0, 1);
        this.dust(e.x, e.z, 4 + Math.round(8 * f), 1.2 + 2.4 * f, 0.26 + 0.14 * f);
        if (f > 0.35) {
          this.ring(e.x, e.z, WHITE, 0.3, 3 + 2 * f, 0.38, 0.9 * f);
          this.p.emit({ x: e.x, y: 0.016, z: e.z, cell: CELL.crack, face: FACE.ground, size: 0.5 + 0.7 * f, life: 1.6, color: INK, add: 0, opacity: 0.75 * f, fade: FADE.reveal, angle: this.r(0, 6) });
        }
        break;
      }
      case 'awaken': {
        const { x, z } = e;
        this.impactFrames(0.068, c.main, x, 1, z);
        for (let i = 0; i < 4; i++) this.ring(x, z, i % 2 ? c.hot : c.main, 0.4, 3.4 + i * 1.3, 0.5 + i * 0.13, 1.4 - i * 0.25, 1, i * 0.09);
        this.p.emit({ x, y: 0.018, z, cell: CELL.crack, face: FACE.ground, size: 2.0, life: 3.2, color: c.main, bright: 3.6, heat: 1, fade: FADE.reveal, angle: this.r(0, 6) });
        for (let i = 0; i < 46; i++) {
          const a = this.r(0, 6.283), d = this.r(0.4, 2.0);
          this.p.emit({ x: x + Math.cos(a) * d, y: 0.05, z: z + Math.sin(a) * d, vx: -Math.sin(a) * 1.4, vy: this.r(2.2, 6), vz: Math.cos(a) * 1.4, drag: 0.8, life: this.r(0.5, 1.1), cell: CELL.needle, face: FACE.velocity, size: this.r(0.04, 0.08), stretch: 4, color: c.hot, bright: 4.5, heat: 0.7, real: 1 });
        }
        this.dust(x, z, 14, 4.2, 0.42);
        this.shock(x, 1, z, 0.7, 1.3, 1.5);
        this.shared.hitFlash.value = 0.8;
        this.shared.hitColor.value.copy(c.hot);
        this.shared.hitPoint.value.set(x, 0.6, z);
        this.flash = 1;
        this.excite = 1.1;
        break;
      }
      case 'raidEnd': {
        const won = e.result === 'escape';
        this.excite = won ? 1.2 : 1;
        this.phantomOn = false;
        if (e.points > 0 || e.superTackle) {
          const team = ramp(won ? e.side : ((1 - e.side) as 0 | 1));
          for (let i = 0; i < 90; i++) this.p.emit({ x: this.r(-5, 5), y: this.r(4.5, 9), z: this.r(-5, 5), vx: this.r(-0.6, 0.6), vy: -this.r(0.5, 1.1), vz: this.r(-0.6, 0.6), life: this.r(4, 7), cell: CELL.shard, stretch: 0.45, size: this.r(0.025, 0.045), color: i % 3 ? team.main : WHITE, bright: 0.8, add: 0, spin: this.r(-7, 7), fade: FADE.soft, real: 1 });
        }
        break;
      }
    }
  }

  private lineRipple(x: number, z: number, c: Ramp, bright: number): void {
    for (const s of [-1, 1])
      for (let i = 0; i < 2; i++)
        this.p.emit({ x, y: 0.02, z: z + s * 0.1, vz: s * (3.4 + i * 1.4), drag: 1.6, cell: CELL.ripple, face: FACE.ground, angle: Math.PI / 2, size: 0.34, stretch: 4.2, grow: 1.5, life: 0.75, color: i ? c.hot : c.main, bright, heat: 0.7, delay: i * 0.05 });
    for (let i = 0; i < 16; i++) this.p.emit({ x: x + this.r(-0.04, 0.04), y: 0.03, z: z + this.r(-1.7, 1.7), vy: this.r(0.8, 2.8), drag: 1.5, life: this.r(0.3, 0.7), cell: CELL.needle, face: FACE.velocity, size: 0.04, stretch: 4, color: c.hot, bright: bright * 1.4, heat: 0.6, delay: this.r(0, 0.12) });
    this.ring(x, z, c.main, 0.3, 3.4, 0.45, bright);
  }

  private body(p: PlayerView, w: Float32Array, raid: RaidView): void {
    const t = this.track(p.id), c = ramp(p.side), now = this.shared.worldTime.value, real = this.shared.time.value;
    const fresh = t.act !== p.act;
    t.act = p.act;
    const speed = Math.hypot(p.vx, p.vz);
    const charge = p.act === 'charge' ? p.charge : 0;
    const aura = Math.max(p.awake ? (raid.phase === 'raid' ? 0.8 : 0.4) : p.aura * 0.8, charge * 0.95);
    this.shades.aura(p.id, w, c, aura, p.awake ? 1 : p.side === 1 ? 0.7 * aura : charge * charge * 0.9);

    if (aura > 0.05 && real > t.riseAt) {
      t.riseAt = real + 0.045 / (0.3 + aura);
      const a = this.r(0, 6.283), d = this.r(0.25, 0.95);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      this.p.emit({ x, y: 0.03, z, vx: -Math.cos(a) * 0.5 - Math.sin(a) * 0.9, vy: this.r(1.4, 3.6) * (0.5 + aura), vz: -Math.sin(a) * 0.5 + Math.cos(a) * 0.9, drag: 0.6, life: this.r(0.45, 0.9), cell: CELL.needle, face: FACE.velocity, size: this.r(0.03, 0.06), stretch: 3.6, color: c.hot, bright: 4 * aura, heat: 0.7, real: 1 });
      if (charge > 0.3 && this.r() < 0.6) this.p.emit({ x: p.x + Math.cos(a) * (d + 0.3), y: 0.02, z: p.z + Math.sin(a) * (d + 0.3), vy: this.r(0.3, 1.0), life: this.r(0.8, 1.4), cell: CELL.shard, size: this.r(0.012, 0.042), color: DUST, add: 0, spin: this.r(-3, 3), fade: FADE.soft, real: 1 });
      if (this.r() < 0.25) this.p.emit({ x, y: 0.08, z, vx: Math.cos(a) * 1.4, vy: 0.12, vz: Math.sin(a) * 1.4, drag: 2.4, life: 0.8, cell: CELL.dustA, size: 0.24, grow: 2, color: DUST, add: 0, opacity: 0.22, angle: a, spin: 0.6 });
    }
    if (charge > 0) {
      const stage = charge > 0.97 ? 3 : charge > 0.6 ? 2 : charge > 0.22 ? 1 : 0;
      if (stage > t.crack) {
        this.p.emit({ x: p.x, y: 0.016 + stage * 0.001, z: p.z, cell: CELL.crack, face: FACE.ground, size: 0.65 + stage * 0.42, life: 2.2, color: c.main, bright: 1.6 + stage * 0.9, heat: 0.9, fade: FADE.reveal, angle: this.r(0, 6) });
        this.ring(p.x, p.z, c.main, 1.5 + stage * 0.3, 0.25, 0.35, 1.4);
      }
      t.crack = stage;
    } else t.crack = 0;

    if (p.act === 'strike') {
      this.strikeTrail(p, p.limb, w, c, 0.10 + 0.10 * p.charge, now);
      if (p.charge > 0.4 && now > t.ghostAt) {
        t.ghostAt = now + 0.045;
        this.shades.ghost(p.id, w, c, now, 0.26, 0.6);
      }
    } else if (p.act === 'dodge' || p.act === 'leap' || p.act === 'slide') {
      for (const f of FOOT) this.strikeTrail(p, f, w, this.phantomOn ? PHANTOM : c, 0.055, now, 0.7, 1.7, 0.22);
      if (now > t.ghostAt) {
        t.ghostAt = now + 0.07;
        this.shades.ghost(p.id, w, this.phantomOn ? PHANTOM : c, now, 0.3, 0.55);
      }
      if (p.act === 'slide' && now > t.skidAt) this.skid(p, t, now, 0.35);
    } else if (p.act === 'tackle') {
      for (const h of ['handL', 'handR'] as const) this.strikeTrail(p, h, w, c, 0.05, now, 0.8, 1.6, 0.16);
    } else if (p.act === 'blown') {
      const b = this.ribbons.take(p.id, 'core'), j = JOINT.chest;
      b.ramp = ramp((1 - p.side) as 0 | 1); b.width = 0.24; b.ink = 0.95; b.bright = 1.7; b.span = 0.34; b.life = 1;
      b.push(w[j]!, w[j + 1]!, w[j + 2]!, now);
      const low = w[JOINT.hips + 1]! < 0.55;
      if (low && speed > 1.5 && now > t.skidAt) {
        this.skid(p, t, now, 0.5);
        this.dust(p.x, p.z, 2, 0.8, 0.26, p.vx * 0.3, p.vz * 0.3);
      }
    } else if (p.awake && speed > 2) {
      for (const l of LIMBS) this.strikeTrail(p, l, w, c, l.startsWith('hand') ? 0.045 : 0.035, now, 0.35, 1.5, 0.26);
    }
    if (p.awake && speed > 4 && now > t.ghostAt) {
      t.ghostAt = now + 0.11;
      this.shades.ghost(p.id, w, c, now, 0.24, 0.4);
    }

    if (p.act === 'move' && speed > 3.4 && now > t.stepAt) {
      const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR;
      if (w[f + 1]! < 0.13) {
        t.stepAt = now + 0.17;
        this.dust(w[f]!, w[f + 2]!, 2, 0.5, 0.12 + 0.015 * speed, -p.vx * 0.16, -p.vz * 0.16, 0.26);
        if (p.raider && speed > 5.5) this.p.emit({ x: w[f]!, y: 0.015, z: w[f + 2]!, cell: CELL.arc, face: FACE.ground, angle: Math.atan2(-p.vz, -p.vx), size: 0.22, grow: 2.2, life: 0.3, color: WHITE, bright: 0.45 });
      }
    }
    if (fresh && p.act === 'windup' && !raid.players.some((q) => q.id === p.target && !q.raider)) t.skidAt = now;
  }

  private skid(p: PlayerView, t: Track, now: number, size: number): void {
    t.skidAt = now + 0.09;
    this.p.emit({ x: p.x, y: 0.012, z: p.z, cell: CELL.skid, face: FACE.ground, angle: Math.atan2(-p.vz, -p.vx), size: size * 0.55, stretch: 1.9, life: 5, color: INK, add: 0, opacity: 0.55, fade: FADE.soft });
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], dt: number): void {
    this.inkT += dt;
    this.ink = this.inkT < Math.min(0.036, this.inkSpan) ? 1 : this.inkT < this.inkSpan ? 2 : 0;
    if (this.inkSpan > 0 && this.inkSpan < 0.04 && this.ink) this.ink = 2;
    this.flash = Math.max(0, this.flash - dt * 4.2);
    const s = this.shared;
    s.hitFlash.value = damp(s.hitFlash.value, 0, 13, dt);
    s.impact.value = this.ink ? 1 : 0;
    for (const q of this.shocks) q.age += dt;
    for (const e of events) this.event(e, raid, poses);
    if (events.length && this.inkT === 0) this.ink = this.inkSpan > 0.04 ? 1 : 2;

    this.phantomFor += dt;
    if (this.phantomOn && this.phantomFor > 0.15 && raid.flow > 0.7) this.phantomOn = false;
    this.phantom = damp(this.phantom, this.phantomOn ? 1 : 0, this.phantomOn ? 16 : 6, dt);
    s.phantom.value = this.phantom;

    let energy = 0;
    raid.players.forEach((p, i) => {
      const w = poses[i]?.world;
      if (!w || p.act === 'bench') return;
      this.body(p, w, raid);
      const e = Math.max(p.awake ? (raid.phase === 'raid' ? 0.5 : 0.25) : 0, p.act === 'charge' ? p.charge : 0, p.aura * 0.7) * (p.raider ? 1 : 0.6);
      if (e > energy) {
        energy = e;
        s.energyPoint.value.set(p.x, 0.9, p.z);
        s.energyColor.value.copy(ramp(p.side).main);
      }
    });
    const flicker = 0.82 + 0.12 * Math.sin(s.time.value * 31) + 0.08 * Math.sin(s.time.value * 53);
    let want = energy * flicker;
    if (s.hitFlash.value > want) {
      want = s.hitFlash.value * 1.6;
      s.energyPoint.value.copy(s.hitPoint.value);
      s.energyColor.value.copy(s.hitColor.value);
    }
    s.energy.value = Math.max(want, damp(s.energy.value, want, 14, dt));
    const calm = raid.phase === 'intro' ? 0.5 : 0.24 + 0.22 * raid.danger + 0.05 * raid.tags;
    this.excite = this.excite > calm ? Math.max(calm, this.excite - dt * (raid.phase === 'result' ? 0.04 : 0.16)) : damp(this.excite, calm, 1.5, dt);
    s.excitement.value = damp(s.excitement.value, Math.min(1, this.excite), 7, dt);
  }
}
