import { clamp, lerp, smooth } from './math.ts';

/** What one foot is asked for in a frame. */
export interface Ask {
  /** Where the clip has the foot now, and how high over the mat. */
  x: number; z: number; lift: number;
  /** The clip has the foot in the air, and the seconds until it puts it down. */
  air: boolean; down: number;
  /** Metres from hip to the spot the foot stands on over the length of the leg. */
  taut: number;
}

/** Seconds a foot is in the air when the clip does not say, standing and running. */
const EASY = 0.27, QUICK = 0.24;
/** Metres a foot may stand from where the clip has it, standing and for each metre a second. */
const SLACK = 0.13, GIVES = 0.045;
/** The share of a step by which the foot has come clear of the mat, and by which it is over its spot. */
const OFF = 0.1;
export const ON = 0.9;
/** Metres a second a foot may swing at when he stands. */
const SWINGS = 4;
/** How far through its step the other foot is before this one may leave. */
const PASSES = 0.5;
/** Speed from which both feet may be off the mat at once. */
const RUNS = 3.2;

/** Two feet that either stand still on the mat or travel through the air to the next spot. */
export class Steps {
  /** World x, height over the mat, and z of each foot. */
  readonly at = new Float64Array(6);
  /** Progress through the air, 1 when standing. */
  readonly done: [number, number] = [1, 1];
  private readonly span = [EASY, EASY];
  private readonly stood = [0, 0];
  private readonly rest = [0, 0];

  /** Takes over feet that something else has been moving. */
  adopt(feet: ArrayLike<number>, floor: number): void {
    for (let e = 0; e < 2; e++) {
      for (let k = 0; k < 3; k++) this.at[e * 3 + k] = feet[e * 3 + k] - (k === 1 ? floor : 0);
      this.done[e] = this.at[e * 3 + 1] < 0.01 ? 1 : 0;
      this.span[e] = 0.2; this.stood[e] = 0; this.rest[e] = this.at[e * 3 + 1]; this.clear[e] = 0.06;
    }
  }

  /** `land` gives the spot foot `e` will be wanted on after so many seconds. */
  update(asks: readonly [Ask, Ask], speed: number, dt: number, land: (e: number, seconds: number, out: { x: number; z: number }) => void): void {
    const far = asks.map((a, e) => Math.hypot(a.x - this.at[e * 3], a.z - this.at[e * 3 + 2])), most = SLACK + GIVES * speed;
    for (const e of far[0] > far[1] ? [0, 1] : [1, 0]) {
      const a = asks[e], other = 1 - e;
      if (this.done[e] < 1) continue;
      this.stood[e] += dt;
      const due = (a.air && far[e] > 0.05 && this.stood[e] > 0.07) || far[e] > most || a.taut > 1.03;
      if (!due || !((this.done[other] === 1 && this.stood[other] > 0.03) || (this.done[other] > PASSES && (speed > RUNS || far[e] > most * 2.2 || a.taut > 1.12)))) continue;
      const usual = lerp(EASY, QUICK, smooth(speed, 0.5, 4.5));
      this.span[e] = a.air ? clamp(a.down, usual * 0.8, 0.42) : usual;
      this.done[e] = 0; this.rest[e] = this.at[e * 3 + 1];
      land(e, this.span[e], spot);
      this.clear[e] = clamp(0.025 + 0.13 * Math.hypot(spot.x - this.at[e * 3], spot.z - this.at[e * 3 + 2]), 0.03, 0.12);
    }
    for (let e = 0; e < 2; e++) {
      const o = e * 3;
      if (this.done[e] === 1) { this.rest[e] *= Math.exp(-dt * 40); this.at[o + 1] = this.rest[e]; continue; }
      const from = this.done[e], to = Math.min(1, from + dt / this.span[e]);
      land(e, (1 - to) * this.span[e], spot);
      const dx = spot.x - this.at[o], dz = spot.z - this.at[o + 2], most = (SWINGS + speed * 2.4) * dt;
      const k = from >= ON ? 0 : Math.min(to >= ON ? 1 : 1 - (1 - smooth(to, OFF, ON)) / Math.max(1e-6, 1 - smooth(from, OFF, ON)), most / (Math.hypot(dx, dz) || 1));
      this.at[o] += dx * k; this.at[o + 2] += dz * k;
      const arch = Math.sin(Math.PI * to);
      this.at[o + 1] = Math.max(this.clear[e] * Math.pow(arch, 0.6), asks[e].lift * Math.sqrt(arch)) + this.rest[e] * (1 - to) ** 3;
      this.done[e] = to;
      if (to === 1) { this.stood[e] = 0; this.rest[e] = 0; this.at[o + 1] = 0; }
    }
  }
  private readonly clear = [0, 0];
}

const spot = { x: 0, z: 0 };
