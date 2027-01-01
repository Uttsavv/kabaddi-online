import { clamp, hypot, lerp, smooth } from './math.ts';

/** What one foot is asked for in a frame. */
export interface Ask {
  /** Where the clip has the foot now, and how high over the mat. */
  x: number; z: number; lift: number;
  /** The clip has the foot in the air, and the seconds until it puts it down. */
  air: boolean; down: number;
  /** Metres from hip to the spot the foot stands on over the length of the leg. */
  taut: number;
  /** It stands on a man who has gone down. */
  trod: boolean;
}

/** Where the hips are and which way they go. */
export interface Going { x: number; z: number; ux: number; uz: number }

/** Metres a swinging foot may be behind the hips as it leaves the mat, and once its knee has come through, by which share of the step. */
const TRAILS = 0.75, LEADS = -0.05, KNEED = 0.6;
/** Seconds a foot bears him at least before the clip may lift it again. */
const STANDS = 0.1;
/** Seconds a foot stays on somebody at the most. */
const TROD = 0.12;
/** Seconds left at least to a foot that is late, and the shortest whole step. */
const HURRIES = 0.05, BRISK = 0.17;
/** Seconds a foot is in the air when the clip does not say, standing and running. */
const EASY = 0.27, QUICK = 0.24;
/** Metres a foot may stand from where the clip has it, standing and for each metre a second. */
const SLACK = 0.165, GIVES = 0.045;
/** The share of a step by which the foot has come clear of the mat, and by which it is over its spot. */
const OFF = 0.1;
export const ON = 0.8;
/** Metres a second a foot may swing at when he stands. */
const SWINGS = 4;
/** Seconds both feet may be off the mat in a full run, and the speeds between which that comes. */
const FLOATS = [0.09, 2, 6] as const;
/** The share of the other foot's step that may be left at most. */
const SWAPS = 0.38;
/** How much quicker the lower foot comes down when a man who cuts away has neither on the mat. */
const LANDS = 1.85;
/** Seconds a step is cut by for each second the other foot has to wait for it. */
const WAITED = 2;
/** Metres over the mat under which the lower of two feet takes his weight at once. */
const TAKES = 0.14;
/** Metres a second squared at which a leg can throw its foot about. */
const THROWS = 300;
/** Speed from which both feet may be off the mat at once. */
const RUNS = 2;
/** How far past the reach of the leg a foot is that leaves the mat although the other one is still in the air. */
const FLIES = 1.16;
/** The same once the other foot is down, or when he cuts away. */
const DRAGS = 1.06;
/** Share of his leg at which the foot behind a braking step is pulled off the mat. */
const TRAILED = 1.3;

/** Metres a second squared of slowing, and the speed, from which a man puts a foot out in front to stop. */
const STOPS = 7, MOVES = 2.2;
/** Metres in front of the hips the braking foot goes down, the seconds it takes at most, and how long it then bears him. */
export const PLANTS = 0.36;
const SLAMS = 0.07, THROUGH = 0.13, BEARS = 0.26, FOLLOWS = 0.1;
/** The share of a step up to which the back foot goes down again for a man who stops. */
const RETURNS = 0.35;

/** Two feet that either stand still on the mat or travel through the air to the next spot. */
export class Steps {
  /** World x, height over the mat, and z of each foot. */
  readonly at = new Float64Array(6);
  /** Progress through the air, 1 when standing. */
  readonly done: [number, number] = [1, 1];
  private readonly span = [EASY, EASY];
  private readonly stood = [0, 0];
  private readonly rest = [0, 0];
  private readonly far = new Float64Array(2);

  /** Takes over feet that something else has been moving. */
  adopt(feet: ArrayLike<number>, floor: number, upright: boolean): void {
    for (let e = 0; e < 2; e++) {
      for (let k = 0; k < 3; k++) this.at[e * 3 + k] = feet[e * 3 + k] - (k === 1 ? floor : 0);
      this.done[e] = this.at[e * 3 + 1] < 0.01 ? 1 : 0;
      this.span[e] = 0.2; this.stood[e] = 0; this.rest[e] = this.at[e * 3 + 1]; this.clear[e] = 0.06;
    }
    const low = this.at[1]! < this.at[4]! ? 0 : 1;
    if (upright && this.at[low * 3 + 1]! < TAKES) this.done[low] = 1;
  }

  /** The foot that stops him, or -1. */
  brake = -1;
  private braking(hips: Going, speed: number, slows: number): void {
    if (this.brake >= 0) { if (slows < 0) this.brake = -1; return; }
    if (slows < STOPS || speed < MOVES) return;
    const front = this.far;
    for (let e = 0; e < 2; e++) front[e] = (this.at[e * 3] - hips.x) * hips.ux + (this.at[e * 3 + 2] - hips.z) * hips.uz;
    const e = this.done[0] < 1 && this.done[1] < 1 ? (front[0] > front[1] ? 0 : 1) : this.done[0] < 1 ? 0 : this.done[1] < 1 ? 1 : front[0] < front[1] ? 0 : 1;
    if (this.done[e] === 1) { if (this.done[1 - e] < 1 || front[1 - e] > PLANTS * 0.6) return; this.done[e] = 0; this.rest[e] = 0; this.clear[e] = 0.05; this.span[e] = THROUGH; }
    this.brake = e;
    const back = 1 - e;
    if (this.done[back] < RETURNS && this.at[back * 3 + 1] < 0.16) { this.done[back] = 1; this.stood[back] = 0; this.rest[back] = this.at[back * 3 + 1]; }
  }

  /** `land` gives the spot foot `e` will be wanted on after so many seconds. */
  update(asks: readonly [Ask, Ask], hips: Going, speed: number, slows: number, dt: number, land: (e: number, seconds: number, out: { x: number; z: number }) => void): void {
    this.braking(hips, speed, slows);
    const { far } = this, most = (SLACK + GIVES * speed) * (1 + 3 * this.calm);
    for (let e = 0; e < 2; e++) far[e] = hypot(asks[e].x - this.at[e * 3], asks[e].z - this.at[e * 3 + 2]);
    for (const e of far[0] > far[1] ? [0, 1] : [1, 0]) {
      const a = asks[e], other = 1 - e;
      if (this.done[e] < 1) continue;
      this.stood[e] += dt;
      if (this.stood[e] < 0 && a.taut < 1.12 || this.brake === other && a.taut < TRAILED) continue;
      const due = (a.air && far[e] > 0.05 + 0.3 * this.calm && this.stood[e] > STANDS) || far[e] > most || a.taut > 1.03 || a.trod && this.stood[e] > TROD;
      const waits = this.done[other] === 1 && this.stood[other] > this.stood[e] && (asks[other].taut > 1 && asks[other].taut > a.taut || speed > 0.4 && this.stood[e] < 0.2 && far[e] < most * 1.8 && a.taut < 1.03);
      if (!due || waits) continue;
      const left = (1 - this.done[other]) * this.span[other]!, cuts = this.haste < 1, flight = Math.min(SWAPS * this.span[other]!, far[e]! > most * 2.2 || a.taut > 1.12 || cuts && speed > RUNS ? FLOATS[0] : cuts ? 0 : FLOATS[0] * smooth(speed, FLOATS[1], FLOATS[2]));
      if ((left > 0 ? left > flight : this.stood[other]! <= 0.03) && !(speed > RUNS && a.taut > (left > 0 && !cuts ? FLIES : DRAGS))) {
        if (left > 0 && speed > 1 && !cuts) this.span[other] = Math.max(BRISK * this.haste, this.span[other]! - WAITED * dt);
        continue;
      }
      const usual = lerp(EASY, QUICK, smooth(speed, 0.5, 4.5)) * this.haste;
      this.span[e] = a.air ? clamp(a.down, usual * 0.8, 0.42) : usual;
      this.done[e] = 0; this.rest[e] = this.at[e * 3 + 1];
      land(e, this.span[e], spot);
      this.clear[e] = clamp(0.025 + 0.13 * hypot(spot.x - this.at[e * 3], spot.z - this.at[e * 3 + 2]), 0.03, 0.12);
    }
    for (let e = 0; e < 2; e++) {
      const o = e * 3;
      if (this.done[e] === 1) { this.swing[e * 2] = this.swing[e * 2 + 1] = 0; this.rest[e] *= Math.exp(-dt * 40); this.at[o + 1] = this.rest[e]; continue; }
      const left = Math.max(HURRIES, asks[e].air ? asks[e].down : 0);
      if (speed > 2 && (1 - this.done[e]) * this.span[e] > left) this.span[e] = Math.max(BRISK * this.haste, left / (1 - this.done[e]));
      if (this.brake === e) this.span[e] = Math.min(this.span[e], (this.done[e] < KNEED ? THROUGH : SLAMS) / (1 - this.done[e]));
      const from = this.done[e], to = Math.min(1, from + dt * (this.haste < 1 && this.done[1 - e] < 1 && from >= this.done[1 - e] ? LANDS : 1) / this.span[e]);
      land(e, (1 - to) * this.span[e], spot);
      const dx = spot.x - this.at[o], dz = spot.z - this.at[o + 2], most = (SWINGS + speed * 3.2) * dt;
      const k = from >= ON ? 0 : Math.min(to >= ON ? 1 : 1 - (1 - smooth(to, OFF, ON)) / Math.max(1e-6, 1 - smooth(from, OFF, ON)), most / (hypot(dx, dz) || 1));
      const wasX = this.at[o], wasZ = this.at[o + 2];
      this.at[o] += dx * k; this.at[o + 2] += dz * k;
      const back = (hips.x - this.at[o]) * hips.ux + (hips.z - this.at[o + 2]) * hips.uz, late = Math.min(back - lerp(TRAILS, LEADS, smooth(to, OFF, KNEED)), Math.max(0, (spot.x - this.at[o]) * hips.ux + (spot.z - this.at[o + 2]) * hips.uz)) * smooth(speed, 1, 3);
      if (late > 0 && to < ON) { const pull = Math.min(late, most); this.at[o] += hips.ux * pull; this.at[o + 2] += hips.uz * pull; }
      if (dt > 1e-4) {
        const v = this.swing, w = e * 2, turnsX = (this.at[o] - wasX) / dt - v[w], turnsZ = (this.at[o + 2] - wasZ) / dt - v[w + 1], share = Math.min(1, (THROWS * dt) / (hypot(turnsX, turnsZ) || 1));
        v[w] += turnsX * share; v[w + 1] += turnsZ * share;
        this.at[o] = wasX + v[w] * dt; this.at[o + 2] = wasZ + v[w + 1] * dt;
      }
      const arch = Math.sin(Math.PI * to);
      this.at[o + 1] = Math.max(this.clear[e] * Math.pow(arch, 0.6), asks[e].lift * Math.sqrt(arch)) + this.rest[e] * (1 - to) ** 3;
      this.done[e] = to;
      if (to === 1) { this.stood[e] = this.brake === e ? -BEARS : 0; if (this.brake === e) { this.brake = -1; this.stood[1 - e] = Math.min(this.stood[1 - e], -FOLLOWS); } this.rest[e] = 0; this.at[o + 1] = 0; }
    }
  }
  /** 1 for a man bearing down on something with his hands: he keeps his feet until he has to move them. */
  calm = 0;
  /** Share of its usual time a foot spends in the air. */
  haste = 1;
  private readonly clear = [0, 0];
  /** Metres a second each foot swings at. */
  private readonly swing = [0, 0, 0, 0];
}

const spot = { x: 0, z: 0 };
