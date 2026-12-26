import type { PlayerView, Temper } from '../contract.ts';
import type { Body } from './body.ts';
import { J, JOINTS } from './db.ts';
import { clamp, damp, qaxis, qrot, smooth } from './math.ts';

const q = new Float64Array(4);
const ahead = new Float64Array(3);

interface Manner {
  /** Metres the hips slide onto one leg, and radians the trunk leans back over it. */
  hip: number;
  /** Radians: trunk forward, chin down, head cocked to a shoulder, shoulders squared against the hips. */
  stoop: number;
  chin: number;
  cock: number;
  square: number;
  /** Metres and beats a second of the sway from foot to foot. */
  sway: number;
  pace: number;
  /** Radians the head and shoulders ride on the beat. */
  nod: number;
  roll: number;
  /** How far the fingers close when nothing is going on, 0 to 1. */
  fist: number;
  /** Seconds between habits: a neck roll, a stare, a shoulder shake. */
  every: number;
}

export const MANNERS: Record<Temper, Manner> = {
  locked: { hip: 0, stoop: 0.015, chin: 0.1, cock: 0, square: 0, sway: 0.012, pace: 0.5, nod: 0, roll: 0.02, fist: 0.75, every: 11 },
  serious: { hip: 0.008, stoop: 0.01, chin: 0.03, cock: 0, square: 0.1, sway: 0.006, pace: 0.25, nod: 0, roll: 0.008, fist: 0.5, every: 16 },
  loose: { hip: 0.045, stoop: 0.015, chin: -0.05, cock: 0.05, square: 0.14, sway: 0.02, pace: 0.22, nod: 0.02, roll: 0.03, fist: 0.12, every: 9 },
  joker: { hip: 0.03, stoop: 0.015, chin: -0.02, cock: 0.04, square: -0.12, sway: 0.03, pace: 1.7, nod: 0.05, roll: 0.075, fist: 0.2, every: 6 },
};

/** How a man carries himself between the moments that need all of him. */
export class Bearing {
  /** 0 while he fights to 1 at rest. */
  weight = 0;
  readonly manner: Manner;
  private readonly temper: Temper;
  private readonly lead: number;
  private clock: number;

  constructor(temper: Temper, seed: number) {
    this.temper = temper;
    this.manner = MANNERS[temper];
    this.lead = seed < 0.5 ? 1 : -1;
    this.clock = seed * 40;
  }

  update(p: PlayerView, tension: number, speed: number, dt: number): void {
    this.clock += dt;
    const calm = p.act === 'ready' || p.act === 'watch' || p.act === 'bench' ? 1 : p.act === 'move' ? 1 - 0.75 * tension : p.act === 'celebrate' ? 0.4 : p.act === 'dejected' ? 0.35 : 0;
    const goal = calm * (1 - smooth(speed, 0.8, 3));
    this.weight += (goal - this.weight) * damp(goal < this.weight ? 0.05 : 0.16, dt);
  }

  /** 0 to 1 while his habit runs, about two seconds long. */
  private habit(): number {
    const t = this.clock % this.manner.every;
    return t < 2.2 ? Math.sin((Math.PI * t) / 2.2) ** 2 : 0;
  }

  body(b: Body, theta: number): void {
    const w = this.weight, m = this.manner;
    if (w < 0.02) return;
    const sx = Math.cos(theta), sz = -Math.sin(theta), fx = -sz, fz = sx, beat = this.clock * m.pace * 2 * Math.PI;
    const side = (this.lead * m.hip * Math.cos(this.clock * 0.13) + m.sway * Math.sin(beat * 0.5)) * w, shake = this.temper === 'joker' ? this.habit() : 0;
    b.shift(0, JOINTS, sx * side, -Math.abs(side) * 0.25 - (0.5 + 0.5 * Math.cos(beat)) * m.nod * 0.12 * w, sz * side);
    qaxis(q, 0, fx, 0, fz, side * 1.9 + m.roll * Math.sin(beat * 0.5 + 0.7) * w + shake * 0.05 * Math.sin(this.clock * 17));
    b.swing(J.spine2, J.thighL, q);
    qaxis(q, 0, sx, 0, sz, m.stoop * w);
    b.swing(J.spine1, J.thighL, q);
    qaxis(q, 0, 0, 1, 0, (this.lead * m.square + shake * 0.16 * Math.sin(this.clock * 17)) * w);
    b.swing(J.spine2, J.thighL, q);
  }

  head(b: Body, theta: number): void {
    const w = this.weight, m = this.manner;
    if (w < 0.02) return;
    const sx = Math.cos(theta), sz = -Math.sin(theta), h = this.habit(), t = (this.clock % m.every) / 2.2, beat = this.clock * m.pace * 2 * Math.PI;
    qrot(ahead, 0, b.g, J.head * 4, 0, 0, 1);
    qaxis(q, 0, sx, 0, sz, clamp(Math.asin(clamp(ahead[1], -1, 1)), -0.6, 0.1) * 0.75 * w);
    b.swing(J.neck, J.clavL, q);
    const roll = this.temper === 'loose' || this.temper === 'locked' ? h : 0;
    qaxis(q, 0, sx, 0, sz, (m.chin - m.stoop + m.nod * Math.sin(beat) + 0.16 * roll * Math.sin(t * Math.PI)) * w);
    b.swing(J.neck, J.clavL, q);
    qaxis(q, 0, -sz, 0, sx, (this.lead * m.cock + 0.34 * roll * Math.cos(t * Math.PI)) * w);
    b.swing(J.neck, J.clavL, q);
  }
}
