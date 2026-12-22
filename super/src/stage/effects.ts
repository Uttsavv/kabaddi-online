import * as THREE from 'three';
import type { GameEvent, PlayerView, Pose, RaidView, Side } from '../contract';
import { CELL, FACE, FADE, SLOT, look, type Particles } from './particles';
import { SETTINGS, type Setting } from './settings';
import { JOINT, clamp, damp, hash, ramp, type Shared } from './shared';

const WHITE = new THREE.Color(1, 0.96, 0.88);

const K = {
  dustA: look({ cell: CELL.dustA, drag: 3.6, grow: 2.4, add: 0 }),
  dustB: look({ cell: CELL.dustB, drag: 3.6, grow: 2.4, add: 0 }),
  spark: look({ cell: CELL.star, grow: 1.5, bright: 1.6, heat: 1 }),
  fleck: look({ cell: CELL.needle, face: FACE.velocity, drag: 3, gravity: 7, stretch: 2.4, bright: 1.6, heat: 0.8 }),
  skid: look({ cell: CELL.skid, face: FACE.ground, add: 0, opacity: 0.22, stretch: 1.9, fade: FADE.soft }),
  brush: look({ cell: CELL.brush, grow: 1.2, stretch: 6.5, bright: 0.8, add: 0.2, heat: 0.2, fade: FADE.soft, behind: 1.4 }),
  ember: look({ cell: CELL.ember, drag: 0.4, bright: 2.6, heat: 0.6, fade: FADE.soft }),
  confetti: look({ cell: CELL.shard, add: 0, stretch: 0.5, bright: 1.3, fade: FADE.soft }),
} as const;

/** Colour, height, half width and slant of the ink strokes behind him. */
const STROKES = [[0, 1.05, 0.26, 0.42], [1, 1.2, 0.2, 0.36], [1, 0.85, 0.15, -0.3]] as const;

/** What the simulation may add to the shared view: he goes out if the raider gets home. */
type Guard = PlayerView & { readonly touched?: boolean };

export interface Earned {
  /** The man who earned it. */
  id: number;
  side: Side;
  age: number;
}

/** Dust and one small spark during play. A super raid, a super tackle or an all out also earns embers, brush strokes and paper from the roof. */
export class Effects {
  earned: Earned | null = null;
  excite = 0.25;
  private seed = 1;
  private emberAt = 0;
  private readonly stepAt = new Float32Array(16);
  private readonly skidAt = new Float32Array(16);

  private is: Setting = SETTINGS.arena;
  private readonly powder = new THREE.Color(...SETTINGS.arena.dust.colour);
  private readonly ink = new THREE.Color(...SETTINGS.arena.skid);

  constructor(private readonly p: Particles, private readonly shared: Shared) {}

  /** What feet raise from the ground, and the marks they leave on it. */
  ground(is: Setting): void {
    this.is = is;
    this.powder.setRGB(...is.dust.colour);
    this.ink.setRGB(...is.skid);
  }

  reset(): void {
    this.p.clear();
    this.earned = null;
    this.excite = 0.4;
    this.stepAt.fill(0);
    this.skidAt.fill(0);
  }

  private r(lo = 0, hi = 1): number {
    this.seed = (this.seed + 1) % 65536;
    return lo + (hi - lo) * hash(this.seed, 3);
  }

  private cheer(k: number): void {
    this.excite = Math.min(1, this.excite + k);
  }

  private dust(x: number, z: number, n: number, speed: number, size: number, dx = 0, dz = 0): void {
    const { size: big, opacity } = this.is.dust;
    for (let i = 0; i < n; i++) {
      const a = this.r(0, 6.283), v = speed * this.r(0.4, 1), c = Math.cos(a), s = Math.sin(a);
      const o = this.p.emit(this.r() < 0.5 ? K.dustA : K.dustB, this.powder, x + c * 0.1, 0.07, z + s * 0.1, size * big * this.r(0.6, 1.1), big * this.r(0.35, 0.75), c * v + dx, this.r(0.05, 0.3), s * v + dz, this.r(0, 6.28), this.r(-0.8, 0.8));
      this.p.data[o + SLOT.opacity] = opacity;
    }
  }

  private spark(x: number, y: number, z: number, dx: number, dz: number, size: number): void {
    this.p.emit(K.spark, WHITE, x, y, z, size, 0.11, 0, 0, 0, this.r(0, 6));
    for (let i = 0; i < 5; i++) {
      const a = this.r(-1.1, 1.1), v = this.r(1.2, 2.8), c = Math.cos(a), s = Math.sin(a);
      this.p.emit(K.fleck, WHITE, x, y, z, 0.022, this.r(0.2, 0.35), (dx * c - dz * s) * v, this.r(0.2, 1.6), (dx * s + dz * c) * v);
    }
  }

  private event(e: GameEvent, raid: RaidView): void {
    switch (e.kind) {
      case 'tag':
        this.spark(e.x, e.y, e.z, e.dirX, e.dirZ, 0.17);
        this.dust(e.x, e.z, 2, 0.9, 0.16, e.dirX, e.dirZ);
        this.cheer(0.3 + 0.1 * e.combo);
        break;
      case 'grab':
        this.spark(e.x, e.y, e.z, 0, 0, 0.12);
        this.dust(e.x, e.z, 5, 1.3, 0.22);
        this.cheer(0.25);
        break;
      case 'dodge': case 'leapOver': case 'dubki': case 'breakFree': case 'tackleMiss':
        this.dust(e.x, e.z, 4, 1.3, 0.2);
        if (e.kind === 'breakFree') this.cheer(0.35);
        break;
      case 'perfect': this.cheer(0.4); break;
      case 'bonus': this.cheer(0.2); break;
      case 'land': this.dust(e.x, e.z, 3 + Math.round(4 * clamp(e.force, 0, 1)), 1 + 1.2 * clamp(e.force, 0, 1), 0.24); break;
      case 'raidEnd': {
        const home = e.result === 'escape';
        this.cheer(e.points > 0 || e.result === 'caught' ? 0.8 : 0.2);
        const swept = home && raid.players.every((p: Guard) => p.side === raid.raidingSide || !p.onMat || (p.touched ?? p.act === 'touched'));
        if (e.superRaid || e.superTackle || swept) this.earned = { id: -1, side: (e.superTackle ? 1 - raid.raidingSide : raid.raidingSide) as Side, age: 0 };
        break;
      }
      default:
    }
  }

  private celebrate(x: number, z: number, side: Side, lens: THREE.Vector3): void {
    const c = ramp(side), l = Math.hypot(x - lens.x, z - lens.z) || 1, bx = (x - lens.x) / l, bz = (z - lens.z) / l;
    for (const [k, y, wide, tilt] of STROKES) this.p.emit(K.brush, k ? c.main : c.deep, x + bx * 0.5, y, z + bz * 0.5, wide, 2.6 + 0.3 * k, 0, 0.02, 0, tilt);
    for (let i = 0; i < 110; i++)
      this.p.emit(K.confetti, i % 3 ? c.main : i % 2 ? c.hot : WHITE, x + this.r(-4.5, 4.5), this.r(3, 8.5), z + this.r(-4.5, 4.5), this.r(0.04, 0.07), this.r(3.5, 6), this.r(-0.4, 0.4), -this.r(0.8, 1.4), this.r(-0.4, 0.4), this.r(0, 6), this.r(-6, 6));
  }

  private feet(p: PlayerView, i: number, w: Float32Array): void {
    const k = i & 15, now = this.shared.worldTime.value, speed = Math.hypot(p.vx, p.vz);
    if (p.act === 'move' && speed > this.is.dust.from && now > this.stepAt[k]!) {
      const f = w[JOINT.footL + 1]! < w[JOINT.footR + 1]! ? JOINT.footL : JOINT.footR;
      if (w[f + 1]! < 0.13) {
        this.stepAt[k] = now + 0.2;
        this.dust(w[f]!, w[f + 2]!, 1, 0.4, 0.13, -p.vx * 0.12, -p.vz * 0.12);
      }
    } else if ((p.act === 'slide' || p.act === 'whiff') && w[JOINT.hips + 1]! < 0.6 && speed > 1.4 && now > this.skidAt[k]!) {
      this.skidAt[k] = now + 0.09;
      this.p.emit(K.skid, this.ink, p.x, 0.012, p.z, 0.2, 4, 0, 0, 0, Math.atan2(-p.vz, -p.vx));
      this.dust(p.x, p.z, 1, 0.6, 0.2, p.vx * 0.2, p.vz * 0.2);
    }
  }

  /** `star` is the man the camera closes on once play stops, or -1. */
  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], dt: number, star: number, lens: THREE.Vector3): void {
    for (const e of events) this.event(e, raid);
    const P = raid.players;
    for (let i = 0; i < P.length; i++) {
      const w = poses[i]?.world;
      if (w && P[i]!.act !== 'bench') this.feet(P[i]!, i, w);
    }
    const won = this.earned;
    if (won && star >= 0) {
      const at = P.findIndex((p) => p.id === star), w = poses[at]?.world, x = w ? w[0]! : P[at]!.x, z = w ? w[2]! : P[at]!.z;
      if (won.id < 0) this.celebrate(x, z, won.side, lens);
      won.id = star;
      won.age += dt;
      const now = this.shared.worldTime.value;
      if (won.age < 3 && (now > this.emberAt || now < this.emberAt - 1)) {
        this.emberAt = now + 0.03;
        const a = this.r(0, 6.283), d = this.r(0.3, 1.1);
        this.p.emit(K.ember, ramp(won.side).hot, x + Math.cos(a) * d, this.r(0, 0.5), z + Math.sin(a) * d, this.r(0.012, 0.03), this.r(0.8, 1.7), this.r(-0.3, 0.3), this.r(0.7, 2), this.r(-0.3, 0.3));
      }
    }
    const calm = 0.22 + 0.25 * raid.danger + 0.06 * raid.tags;
    this.excite = this.excite > calm ? Math.max(calm, this.excite - dt * (raid.phase === 'result' ? 0.04 : 0.16)) : damp(this.excite, calm, 1.5, dt);
    const s = this.shared.excitement;
    s.value = damp(s.value, this.excite, 5, dt);
  }
}
