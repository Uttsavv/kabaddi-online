import * as THREE from 'three';
import { COURT, LIMBS, type GameEvent, type Limb, type PlayerView, type Pose, type RaidView, type Side } from '../contract';
import type { Ghosts } from './ghosts';
import { CELL, FACE, FADE, SLOT, look, type Look, type Particles } from './particles';
import type { Ribbon, Ribbons } from './ribbons';
import type { Shades } from './shades';
import { JOINT, PHANTOM, clamp, damp, hash, ramp, type Ramp, type Shared } from './shared';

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
/** Seconds of play between two perfect dodges that turn the whole hall purple. The ones in between only light him. */
const RARE = 6;
/** Colour, height, half width and slant of the ink strokes behind a man who has earned them. */
const STROKES = [[0, 1.05, 0.26, 0.42], [1, 1.2, 0.2, 0.36], [1, 0.85, 0.15, -0.3]] as const;
/** What the simulation may add to the shared view: he goes out if the raider gets home. */
type Guard = PlayerView & { readonly touched?: boolean };

export interface Earned {
  /** The man who earned it, or -1 until the camera has chosen him. */
  id: number;
  side: Side;
  age: number;
}

const K = {
  ring: look({ cell: CELL.ring, face: FACE.ground, heat: 0.4, real: 1 }),
  ringUp: look({ cell: CELL.ring, bright: 1.5, grow: 3.8, real: 1, behind: 0.8 }),
  dustA: look({ cell: CELL.dustA, drag: 3.6, grow: 2.4, add: 0 }),
  dustB: look({ cell: CELL.dustB, drag: 3.6, grow: 2.4, add: 0 }),
  needle: look({ cell: CELL.needle, face: FACE.velocity, drag: 2.6, gravity: 7, stretch: 3.4, bright: 5, heat: 0.7 }),
  sweat: look({ cell: CELL.drops, face: FACE.velocity, drag: 1.4, gravity: 9, stretch: 0.6, bright: 0.85, add: 0.55, heat: 0.8 }),
  brush: look({ cell: CELL.brush, face: FACE.velocity, drag: 7, grow: 1.35, stretch: 3, bright: 2.2, heat: 0.45, real: 1 }),
  brushBack: look({ cell: CELL.brush, face: FACE.velocity, drag: 7, grow: 1.35, stretch: 3, bright: 3, heat: 0.45, real: 1, behind: 0.7 }),
  streakSoft: look({ cell: CELL.brush, face: FACE.ground, bright: 1.4, heat: 0.3, fade: FADE.soft }),
  star: look({ cell: CELL.star, grow: 1.35, bright: 2.2, heat: 0.4, real: 1, behind: 0.75 }),
  spark: look({ cell: CELL.star, grow: 1.5, bright: 5, heat: 1, real: 1 }),
  crack: look({ cell: CELL.crack, face: FACE.ground, bright: 2.6, heat: 0.9, fade: FADE.reveal }),
  brushBig: look({ cell: CELL.brush, grow: 1.2, stretch: 6.5, bright: 1.1, add: 0.2, heat: 0.2, fade: FADE.soft, behind: 1.4 }),
  scar: look({ cell: CELL.crack, face: FACE.ground, add: 0, opacity: 0.6, fade: FADE.reveal }),
  mote: look({ cell: CELL.shard, bright: 2.2, real: 1, fade: FADE.soft }),
  chip: look({ cell: CELL.shard, add: 0, gravity: 9.8, fade: FADE.soft }),
  confetti: look({ cell: CELL.shard, add: 0, stretch: 0.5, bright: 2.4, fade: FADE.soft, real: 1 }),
  rise: look({ cell: CELL.needle, face: FACE.velocity, drag: 0.7, stretch: 3.8, bright: 4, heat: 0.7, real: 1 }),
  ripple: look({ cell: CELL.ripple, face: FACE.ground, drag: 1.6, stretch: 4.2, grow: 1.5, heat: 0.7 }),
  jump: look({ cell: CELL.needle, face: FACE.velocity, drag: 1.5, stretch: 4, heat: 0.6 }),
  skid: look({ cell: CELL.skid, face: FACE.ground, add: 0, opacity: 0.55, stretch: 1.9, fade: FADE.soft }),
  step: look({ cell: CELL.arc, face: FACE.ground, grow: 2.2, bright: 0.4 }),
} as const;

interface Track {
  stepAt: number;
  ghostAt: number;
  skidAt: number;
  riseAt: number;
}

/** Turns what happens in the raid into light, ink and dust. Shapes stand behind the bodies; only sparks cross in front, at the point of contact. */
export class Effects {
  readonly shocks: Shock[] = Array.from({ length: 3 }, () => ({ x: 0, y: 0, z: 0, age: 1, span: 1, reach: 1, amp: 0 }));
  ink: Ink = 0;
  flash = 0;
  /** Drives the radial blur. Only dashes, hits and blasts raise it. */
  rip = 0;
  excite = 0.25;
  phantom = 0;
  earned: Earned | null = null;
  /** 0 to 1, how far the raider's run of good moves has lit him up. The game sets it. */
  heat = 0;
  private glow = 0;
  readonly inkColor = new THREE.Color();
  readonly inkAt = new THREE.Vector3();
  private phantomOn = false;
  private phantomFor = 0;
  private phantomRest = RARE + 1;
  private phantomDeep = 0;
  private inkT = 1;
  private inkSpan = 0;
  private inkFull = false;
  private seed = 1;
  private readonly tracks: Track[] = Array.from({ length: 16 }, () => ({ stepAt: 0, ghostAt: 0, skidAt: 0, riseAt: 0 }));

  constructor(private readonly p: Particles, private readonly ribbons: Ribbons, private readonly shades: Shades, private readonly ghosts: Ghosts, private readonly shared: Shared) {}

  reset(): void {
    this.phantomOn = false;
    this.inkT = 1;
    this.inkSpan = 0;
    this.earned = null;
    this.heat = this.glow = 0;
    this.p.clear();
    this.flash = this.rip = 0;
    this.excite = 0.4;
    this.ghosts.clear();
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

  private ring(x: number, z: number, c: THREE.Color, size: number, grow: number, life: number, bright: number, delay = 0): void {
    const o = this.p.emit(K.ring, c, x, 0.02, z, size, life, 0, 0, 0, this.r(0, 6.28), 0.7, bright), d = this.p.data;
    d[o + SLOT.grow] = grow;
    d[o + SLOT.delay] = d[o + SLOT.delay]! + delay;
  }

  private dust(x: number, z: number, n: number, speed: number, size: number, dx = 0, dz = 0, opacity = 0.3): void {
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

  private streak(k: Readonly<Look>, x: number, z: number, dx: number, dz: number, long: number, wide: number, c: THREE.Color, life: number, bright: number): void {
    const o = this.p.emit(k, c, x + dx * long * 0.5, 0.015, z + dz * long * 0.5, wide, life, 0, 0, 0, Math.atan2(dz, dx), 0, bright);
    this.p.data[o + SLOT.stretch] = long / wide / 2;
  }

  private crack(x: number, z: number, size: number, life: number, c: THREE.Color, bright: number): void {
    this.p.emit(K.crack, c, x, 0.018, z, size, life, 0, 0, 0, this.r(0, 6), 0, bright);
  }

  /** Full ink is only for the moments that end a raid in glory, two light frames for the rest. */
  private punch(full: boolean, c: THREE.Color, x: number, y: number, z: number): void {
    this.inkFull = full;
    this.inkT = 0;
    this.inkSpan = this.inkFull ? 4 * FRAME : 2 * FRAME;
    this.inkColor.copy(c);
    this.inkAt.set(x, y, z);
  }

  private light(c: THREE.Color, k: number, x: number, y: number, z: number): void {
    const s = this.shared;
    s.hitFlash.value = Math.max(s.hitFlash.value, k);
    s.hitColor.value.copy(c);
    s.hitPoint.value.set(x, y, z);
  }

  private strikeTrail(p: PlayerView, limb: Limb, w: Float32Array, c: Ramp, width: number, now: number, ink = 0.8, bright = 1.4, span = 0.2): void {
    const b: Ribbon = this.ribbons.take(p.id, limb);
    const j = limb === 'handL' ? JOINT.fingers1L : limb === 'handR' ? JOINT.fingers1R : limb === 'footL' ? JOINT.toeL : JOINT.toeR;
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
      case 'strike': this.dust(e.x, e.z, 3, 1.4, 0.2, -ax, -az); break;
      case 'tag': {
        const k = 0.5 + 0.2 * this.heat, { x, y, z, dirX: dx, dirZ: dz } = e;
        this.punch(false, c.main, x, y, z);
        p.emit(K.star, c.main, x, y, z, 0.6 * k, 0.14, 0, 0, 0, this.r(0, 6), 0.6, 0.8);
        p.emit(K.spark, WHITE, x, y, z, 0.09, 0.08, 0, 0, 0, this.r(0, 6), 0, 0.6);
        for (let i = -1; i < 2; i++) p.emit(K.brushBack, i ? c.main : c.hot, x + dx * 0.2, y + i * 0.16, z + dz * 0.2, 0.15 * k * this.r(0.8, 1.2), 0.36, dx * 4, i * 1.3 + 0.4, dz * 4, 0, 0, 2);
        this.spray(K.needle, c.hot, x, y, z, dx, dz, Math.round(6 + 10 * this.heat), 5.5, 0.045, 0.42);
        this.spray(K.sweat, SWEAT, x, y, z, dx, dz, 5, 3.6, 0.09, 0.55);
        this.dust(x, z, 3, 1.8, 0.24, dx * 1.2, dz * 1.2);
        this.shock(x, y, z, 0.38, 0.5, 0.45 + 0.35 * this.heat);
        this.light(c.hot, 0.4, x, y, z);
        this.flash = Math.max(this.flash, 0.1);
        this.excite = Math.min(1.1, this.excite + 0.3 + 0.1 * e.combo);
        break;
      }
      case 'perfect':
        this.phantomOn = true;
        this.phantomDeep = this.phantomRest > RARE ? 0.35 : 0.1;
        this.phantomRest = 0;
        this.phantomFor = 0;
        this.ring(e.x, e.z, PHANTOM.main, 0.3, 2.2, 0.4, 0.35);
        for (let i = 0; i < 14; i++) p.emit(K.mote, PHANTOM.hot, e.x + this.r(-0.8, 0.8), this.r(0.2, 1.8), e.z + this.r(-0.8, 0.8), this.r(0.015, 0.04), 1.3, this.r(-0.3, 0.3), this.r(0.1, 0.5), this.r(-0.3, 0.3), 0, this.r(-2, 2));
        this.shock(e.x, 1, e.z, 0.7, 0.9, 0.7);
        this.flash = Math.max(this.flash, 0.12);
        this.excite = Math.min(1.1, this.excite + 0.3);
        break;
      case 'dodge':
        this.ghosts.spawn(at, c, 0.22, actor?.raider ? 0.45 : 0.3, true);
        this.dust(e.x, e.z, 4, 1.8, 0.24, -ax * 1.5, -az * 1.5);
        break;
      case 'dubki':
      case 'leapOver':
        this.ghosts.spawn(at, c, 0.24, 0.45, true);
        this.dust(e.x, e.z, 3, 1.8, 0.22, 0, 0, 0.18);
        break;
      case 'burst': {
        this.ghosts.spawn(at, c, 0.3, 0.6);
        this.dust(e.x, e.z, 7, 2.6, 0.28, -ax * 2.4, -az * 2.4);
        for (let i = -1; i < 2; i++) this.streak(K.streakSoft, e.x - az * i * 0.3, e.z + ax * i * 0.3, ax, az, 2.6 - 0.5 * Math.abs(i), i ? 0.07 : 0.13, i ? c.main : c.hot, 0.45, 1.5);
        this.ring(e.x, e.z, c.main, 0.25, 2.4, 0.3, 0.8);
        this.rip = Math.max(this.rip, 0.45);
        break;
      }
      case 'awaken':
        this.punch(false, c.main, e.x, 0.9, e.z);
        for (let i = 0; i < 3; i++) this.ring(e.x, e.z, i === 1 ? c.hot : c.main, 0.4, 5 + 2 * i, 0.5 + 0.1 * i, 1 - 0.25 * i, i * 0.06);
        this.crack(e.x, e.z, 1.9, 2.4, c.main, 2.2);
        for (let i = 0; i < 34; i++) {
          const a = this.r(0, 6.283), d = this.r(0.5, 1.5);
          p.emit(K.rise, c.hot, e.x + Math.cos(a) * d, 0.04, e.z + Math.sin(a) * d, this.r(0.03, 0.06), this.r(0.5, 1.1), 0, this.r(2.5, 6), 0);
        }
        this.dust(e.x, e.z, 10, 4.5, 0.4);
        this.shock(e.x, 0.9, e.z, 0.6, 1.2, 1.3);
        this.light(c.hot, 0.6, e.x, 0.9, e.z);
        this.flash = Math.max(this.flash, 0.16);
        this.rip = 0.6;
        this.excite = 1.1;
        break;
      case 'crossedMidline': this.lineRipple(0, e.z, c.main, c.hot, 1.4); break;
      case 'baulk': this.lineRipple(Math.sign(e.x) * COURT.baulk, e.z, c.main, c.hot, 0.8); break;
      case 'bonus':
        this.lineRipple(Math.sign(e.x) * COURT.bonus, e.z, c.hot, c.hot, 1.6);
        this.excite = Math.min(1.1, this.excite + 0.2);
        break;
      case 'telegraph': {
        let t: PlayerView | null = null;
        for (const q of P) if (q.id === e.target) t = q;
        if (!t || !actor) break;
        const dx = t.x - e.x, dz = t.z - e.z, d = Math.hypot(dx, dz) || 1;
        this.streak(K.streakSoft, e.x, e.z, dx / d, dz / d, Math.min(d, 2.6), 0.22, c.main, 0.42, 1.4);
        if (world) p.emit(K.spark, c.hot, world[JOINT.head]!, world[JOINT.head + 1]! + 0.09, world[JOINT.head + 2]!, 0.1, 0.18, 0, 0, 0, 0.6, 0.7);
        break;
      }
      case 'tackleMiss':
        this.dust(e.x, e.z, 3, 1.4, 0.22, ax * 2, az * 2, 0.16);
        p.emit(K.brush, WHITE, e.x, 0.5, e.z, 0.12, 0.3, ax * 5, 0.1, az * 5, 0, 0, 0.6);
        break;
      case 'grab': {
        const { x, y, z } = e;
        // The first hold is a blow. After it the eye needs the bodies and nothing else.
        const first = e.holders < 2;
        if (first) this.punch(false, c.main, x, y, z);
        p.emit(K.spark, WHITE, x, y, z, 0.1, 0.09, 0, 0, 0, this.r(0, 6), 0, 0.7);
        this.spray(K.needle, c.hot, x, y, z, ax, az, first ? 10 : 4, 5.5, 0.04, 0.3);
        this.dust(x, z, first ? 3 : 1, 1.6, 0.2, 0, 0, 0.16);
        if (first) this.shock(x, y, z, 0.35, 0.5, 0.7);
        this.light(c.hot, 0.35, x, y, z);
        this.flash = Math.max(this.flash, 0.1);
        this.excite = Math.min(1.1, this.excite + 0.25);
        break;
      }
      case 'breakFree': {
        const { x, z } = e;
        this.punch(false, c.main, x, 0.9, z);
        for (let i = 0; i < 3; i++) this.ring(x, z, i === 1 ? c.hot : c.main, 0.4, 5 + i * 1.6, 0.4 + i * 0.1, 1.0 - i * 0.25, i * 0.05);
        this.crack(x, z, 1.7, 2.2, c.main, 2.2);
        p.emit(K.star, c.main, x, 0.9, z, 1.5, 0.18, 0, 0, 0, this.r(0, 6), 0, 0.7);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * 6.283 + this.r(-0.2, 0.2), dx = Math.cos(a), dz = Math.sin(a);
          p.emit(K.brushBack, i % 3 ? c.main : c.hot, x + dx * 0.5, this.r(0.4, 1.4), z + dz * 0.5, this.r(0.14, 0.24), 0.45, dx * 7, 0.12, dz * 7, 0, 0, 1.8);
          p.emit(K.chip, DUST, x + dx * 0.6, 0.1, z + dz * 0.6, this.r(0.02, 0.055), 1.3, dx * this.r(2, 5), this.r(2, 5), dz * this.r(2, 5), 0, this.r(-9, 9));
        }
        for (let i = 0; i < 4; i++) this.spray(K.needle, c.hot, x, 0.9, z, Math.cos(i * 1.57), Math.sin(i * 1.57), 9, 10, 0.06, 0.55);
        this.dust(x, z, 13, 5, 0.42);
        this.shock(x, 0.9, z, 0.6, 1.2, 1.5);
        this.light(c.hot, 0.6, x, 0.9, z);
        this.flash = 0.18;
        this.rip = 0.7;
        this.excite = 1.1;
        break;
      }
      case 'land': {
        const f = clamp(e.force, 0, 1);
        this.dust(e.x, e.z, 2 + Math.round(3 * f), 1.2 + 2.4 * f, 0.2 + 0.08 * f, 0, 0, 0.18);
        if (f > 0.35) {
          p.emit(K.scar, INK, e.x, 0.016, e.z, 0.5 + 0.7 * f, 1.6, 0, 0, 0, this.r(0, 6));
        }
        break;
      }
      case 'raidEnd': {
        const home = e.result === 'escape', swept = home && P.every((q: Guard) => q.side === raid.raidingSide || !q.onMat || (q.touched ?? q.act === 'touched'));
        this.excite = Math.min(1.1, this.excite + (e.points > 0 || e.result === 'caught' ? 0.8 : 0.2));
        this.phantomOn = false;
        if (e.superRaid || e.superTackle || swept) this.earned = { id: -1, side: (e.superTackle ? 1 - raid.raidingSide : raid.raidingSide) as Side, age: 0 };
        for (const q of P) if (q.raider && home) this.arrive(q, e.points, this.earned !== null);
        break;
      }
      default:
    }
  }

  /** Home over the line with points on him: the line throws light, more of it the more he brings. */
  private arrive(q: PlayerView, points: number, great: boolean): void {
    const c = ramp(q.side), k = Math.min(1, 0.4 + 0.2 * points);
    if (great) this.punch(true, c.main, q.x, 0.9, q.z);
    this.lineRipple(0, q.z, c.main, c.hot, 1.6 + k);
    this.ring(q.x, q.z, c.main, 0.4, 5 * k, 0.5, 1);
    this.shock(q.x, 0.9, q.z, 0.55, 0.9, 0.5 + 0.7 * k);
    this.light(c.hot, 0.5 * k, q.x, 0.9, q.z);
    this.flash = Math.max(this.flash, 0.12 + 0.14 * k);
    for (let i = 0; i < 10 + 14 * k; i++) this.p.emit(K.rise, c.hot, q.x + this.r(-1, 1), 0.05, q.z + this.r(-1.6, 1.6), this.r(0.03, 0.06), this.r(0.5, 1.1), 0, this.r(2, 5), 0);
  }

  private celebrate(x: number, z: number, side: Side, lens: THREE.Vector3): void {
    const c = ramp(side), l = Math.hypot(x - lens.x, z - lens.z) || 1, bx = (x - lens.x) / l, bz = (z - lens.z) / l;
    for (const [k, y, wide, tilt] of STROKES) this.p.emit(K.brushBig, k ? c.main : c.deep, x + bx * 0.5, y, z + bz * 0.5, wide, 2.6 + 0.3 * k, 0, 0.02, 0, tilt);
    for (let i = 0; i < 150; i++)
      this.p.emit(K.confetti, i % 3 ? c.main : i % 2 ? c.hot : WHITE, x + this.r(-4.5, 4.5), this.r(2.6, 9), z + this.r(-4.5, 4.5), this.r(0.05, 0.08), this.r(4, 7), this.r(-0.6, 0.6), -this.r(0.7, 1.3), this.r(-0.6, 0.6), this.r(0, 6), this.r(-7, 7));
  }

  /** The world comes back all at once: air slams outward and the colour with it. */
  private snap(p: PlayerView): void {
    const c = ramp(p.side), v = Math.hypot(p.vx, p.vz) || 1, dx = p.vx / v, dz = p.vz / v;
    this.shock(p.x, 0.9, p.z, 0.35, 1.0, 0.8);
    this.ring(p.x, p.z, c.hot, 0.4, 5, 0.3, 1);
    this.dust(p.x, p.z, 6, 3, 0.26, -dx * 2, -dz * 2);
    this.rip = Math.max(this.rip, 0.6);
  }

  private lineRipple(x: number, z: number, main: THREE.Color, hot: THREE.Color, bright: number): void {
    const d = this.p.data;
    for (let s = -1; s < 2; s += 2)
      for (let i = 0; i < 2; i++) {
        const o = this.p.emit(K.ripple, i ? hot : main, x, 0.02, z + s * 0.1, 0.3, 0.7, 0, 0, s * (3.4 + i * 1.4), Math.PI / 2, 0, bright);
        d[o + SLOT.delay] = d[o + SLOT.delay]! + i * 0.05;
      }
    for (let i = 0; i < 12; i++) this.p.emit(K.jump, hot, x + this.r(-0.04, 0.04), 0.03, z + this.r(-1.7, 1.7), 0.035, this.r(0.3, 0.6), 0, this.r(0.8, 2.6), 0, 0, 0, bright * 1.3);
  }

  private body(p: PlayerView, i: number, w: Float32Array, raid: RaidView): void {
    const t = this.tracks[i & 15]!, c = ramp(p.side), now = this.shared.worldTime.value, real = this.shared.time.value;
    if (now < t.ghostAt - 1) t.ghostAt = t.stepAt = t.skidAt = 0;
    const speed = Math.hypot(p.vx, p.vz), hot = p.raider && raid.phase === 'raid' ? this.glow : 0;
    const won = this.earned?.id === p.id && this.earned.age < 5, free = p.act !== 'struggle' && p.act !== 'hold', awake = p.awake === true && raid.phase === 'raid';
    const aura = won ? 0.6 : awake ? (free ? 0.5 : 0.25) : 0.26 * hot;
    this.shades.aura(p.id, w, c, aura, awake ? 0.6 : 0.5 * hot * hot);
    if (aura > 0.08 && real > t.riseAt) {
      t.riseAt = real + 0.07 / (0.3 + aura);
      const a = this.r(0, 6.283), d = this.r(0.35, 0.95), ca = Math.cos(a), sa = Math.sin(a);
      this.p.emit(K.rise, c.hot, p.x + ca * d, 0.03, p.z + sa * d, this.r(0.02, 0.04), this.r(0.45, 0.9), -ca * 0.5 - sa * 0.9, this.r(1.4, 3.6) * (0.5 + aura), -sa * 0.5 + ca * 0.9, 0, 0, 3 * aura);
    }

    if (p.act === 'strike') {
      if (p.actTime <= p.actHit + 0.12) this.strikeTrail(p, p.limb, w, c, 0.075 + 0.04 * hot, now);
    } else if (p.act === 'feint') {
      this.strikeTrail(p, p.limb, w, c, 0.04, now, 0.6, 1.1, 0.16);
    } else if (p.act === 'dodge' || p.act === 'leap' || p.act === 'slide') {
      const k = this.phantomOn && p.raider ? PHANTOM : c;
      this.strikeTrail(p, 'footL', w, k, 0.045, now, 0.7, 1.4, 0.22);
      this.strikeTrail(p, 'footR', w, k, 0.045, now, 0.7, 1.4, 0.22);
      if (p.raider && now > t.ghostAt) {
        t.ghostAt = now + 0.1;
        this.ghosts.spawn(i, k, k === PHANTOM ? 0.2 : 0.25, k === PHANTOM ? 0.22 : 0.35, true);
      }
      if (p.act === 'slide' && now > t.skidAt) this.skid(p, t, now, 0.35);
    } else if (p.act === 'tackle') {
      this.strikeTrail(p, 'handL', w, c, 0.045, now, 0.8, 1.5, 0.16);
      this.strikeTrail(p, 'handR', w, c, 0.045, now, 0.8, 1.5, 0.16);
    } else if (p.act === 'whiff' && w[JOINT.hips + 1]! < 0.6 && speed > 1.4 && now > t.skidAt) {
      this.skid(p, t, now, 0.4);
      this.dust(p.x, p.z, 1, 0.8, 0.22, p.vx * 0.3, p.vz * 0.3);
    } else if ((hot > 0.35 || awake) && speed > 3) {
      for (const l of LIMBS) this.strikeTrail(p, l, w, c, l === 'handL' || l === 'handR' ? 0.035 : 0.025, now, 0.35, 1.3 * Math.max(hot, awake ? 0.8 : 0), 0.24);
    }
    if ((p.burst ?? 0) > 0 && now > t.ghostAt) {
      t.ghostAt = now + 0.07;
      this.ghosts.spawn(i, c, 0.2, 0.45, true);
    }
    if (hot > 0.7 && speed > 4 && now > t.ghostAt) {
      t.ghostAt = now + 0.13;
      this.ghosts.spawn(i, c, 0.28, 0.45);
    }

    if (p.act === 'move' && speed > 3.4 && now > t.stepAt) {
      const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR;
      if (w[f + 1]! < 0.13) {
        t.stepAt = now + 0.2;
        this.dust(w[f]!, w[f + 2]!, 1, 0.5, 0.11 + 0.012 * speed, -p.vx * 0.16, -p.vz * 0.16, 0.2);
      }
    }
  }

  private skid(p: PlayerView, t: Track, now: number, size: number): void {
    t.skidAt = now + 0.09;
    this.p.emit(K.skid, INK, p.x, 0.012, p.z, size * 0.55, 5, 0, 0, 0, Math.atan2(-p.vz, -p.vx));
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], dt: number, star: number, lens: THREE.Vector3): void {
    this.inkT += dt;
    this.glow = damp(this.glow, this.heat, 5, dt);
    this.flash = Math.max(0, this.flash - dt * 4.6);
    this.rip = Math.max(0, this.rip - dt * 3.6);
    const s = this.shared;
    s.hitFlash.value = damp(s.hitFlash.value, 0, 13, dt);
    for (const q of this.shocks) q.age += dt;
    for (const e of events) this.event(e, raid, poses);
    const t = this.inkT;
    this.ink = t >= this.inkSpan ? 0 : !this.inkFull ? 3 : t < 1.5 * FRAME ? 1 : t < 2.5 * FRAME ? 2 : 3;
    s.impact.value = this.ink ? 1 : 0;

    this.phantomFor += dt;
    this.phantomRest += dt;
    if (this.phantomOn && this.phantomFor > 0.15 && raid.flow > 0.7) {
      this.phantomOn = false;
      for (const q of raid.players) if (q.raider && raid.phase === 'raid') this.snap(q);
    }
    this.phantom = damp(this.phantom, this.phantomOn ? this.phantomDeep : 0, this.phantomOn ? 20 : 26, dt);
    s.phantom.value = this.phantom;

    let energy = 0;
    const P = raid.players;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world;
      if (!w || p.act === 'bench') continue;
      this.body(p, i, w, raid);
      const e = p.raider && raid.phase === 'raid' ? 0.4 * this.glow : this.earned?.id === p.id && this.earned.age < 5 ? 0.45 : 0;
      if (e > energy) {
        energy = e;
        s.energyPoint.value.set(p.x, 0.9, p.z);
        s.energyColor.value.copy(ramp(p.side).main);
      }
    }
    const won = this.earned;
    if (won) {
      won.age += dt;
      if (won.id < 0 && star >= 0) {
        const at = P.findIndex((p) => p.id === star), w = poses[at]?.world;
        this.celebrate(w ? w[0]! : P[at]!.x, w ? w[2]! : P[at]!.z, won.side, lens);
        won.id = star;
      }
    }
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
