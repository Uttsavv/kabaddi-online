import { JOINTS } from './db.ts';
import type { Clip, MotionDb } from './db.ts';
import { clamp, damp, hypot, qmix, TAU } from './math.ts';

type Way = 'fwd' | 'left' | 'back' | 'right';
interface Loop { clip: Clip; mirror: 0 | 1; way: Way; pace: number; seconds: number; dirX: number; dirZ: number }

const WAYS: readonly Way[] = ['fwd', 'left', 'back', 'right'];
const HEADING: Record<Way, readonly [number, number]> = { fwd: [0, 1], left: [1, 0], back: [0, -1], right: [-1, 0] };
/** Seconds of halflife in which one way of running gives way to the next. */
const YIELDS = 0.07;
/** Phases at which a man who sets off looks for the stride nearest his feet. */
const TRIES = 24;

const rot = new Float64Array(JOINTS * 4);
const hips = new Float64Array(3);

const part = (x: number): number => x - Math.floor(x);

/** Whole strides, all in step with each other, mixed by where the body is going and how fast. The left foot lands at phase 0 and the right at a half. */
export class Gait {
  phase = 0;
  /** Strides a second, and how much longer than captured each one must be. */
  cadence = 0;
  stretch = 1;
  readonly weights: Float64Array;
  private readonly goal: Float64Array;
  private readonly db: MotionDb;
  private readonly loops: readonly Loop[];

  constructor(db: MotionDb) {
    this.db = db;
    this.loops = WAYS.flatMap((way) => (db.byAct.get('gait') ?? []).filter((c) => c.style === way || c.style === 'side' && (way === 'left' || way === 'right'))
      .map((clip): Loop => ({ clip, way, mirror: way === 'right' ? 1 : 0, pace: clip.axis, seconds: (clip.n - 1) / db.fps, dirX: HEADING[way][0], dirZ: HEADING[way][1] }))
      .sort((a, b) => a.pace - b.pace));
    this.weights = new Float64Array(this.loops.length);
    this.goal = new Float64Array(this.loops.length);
  }

  /** The loop that shows most. */
  get main(): Clip { return this.most.clip; }
  get frame(): number { return this.time(this.most, this.phase); }
  private get most(): Loop {
    const { weights } = this;
    let at = 0;
    for (let i = 1; i < weights.length; i++) if (weights[i] > weights[at]) at = i;
    return this.loops[at];
  }

  /** Sets off with the stride whose feet are nearest to `feet`, left x, z, right x, z about the body. */
  start(vx: number, vz: number, feet: ArrayLike<number>): void {
    this.mix(vx, vz);
    this.weights.set(this.goal);
    this.pace(vx, vz);
    let best = Infinity, at = 0;
    for (let i = 0; i < TRIES; i++) {
      let far = 0;
      for (let e = 0; e < 2; e++) { this.foot(e, i / TRIES, spot); far += (spot[0] - feet[e * 2]) ** 2 + (spot[2] - feet[e * 2 + 1]) ** 2; }
      if (far < best) { best = far; at = i / TRIES; }
    }
    this.phase = at;
  }

  update(vx: number, vz: number, dt: number): void {
    this.mix(vx, vz);
    const k = damp(YIELDS, dt);
    for (let i = 0; i < this.goal.length; i++) this.weights[i] += (this.goal[i] - this.weights[i]) * k;
    this.pace(vx, vz);
    this.phase = part(this.phase + this.cadence * dt);
  }

  private pace(vx: number, vz: number): void {
    const speed = hypot(vx, vz);
    let mx = 0, mz = 0, own = 0, beat = 0;
    for (let i = 0; i < this.loops.length; i++) { const l = this.loops[i], w = this.weights[i]; mx += w * l.dirX * l.pace; mz += w * l.dirZ * l.pace; own += w * l.pace; beat += w / l.seconds; }
    const rate = clamp(Math.pow(speed / Math.max(own, 0.1), 0.5), 0.7, 1.25);
    this.cadence = beat * rate;
    this.stretch = clamp(speed / Math.max(0.1, hypot(mx, mz) * rate), 0.3, 1.9);
  }

  private mix(vx: number, vz: number): void {
    const { goal, loops } = this, speed = hypot(vx, vz), turn = ((Math.atan2(vx, vz) + TAU) % TAU) / (TAU / 4), from = Math.floor(turn) % 4, u = turn - Math.floor(turn);
    goal.fill(0);
    for (const [way, share] of [[WAYS[from], 1 - u], [WAYS[(from + 1) % 4], u]] as const) {
      const first = loops.findIndex((l) => l.way === way);
      let i = first;
      while (i + 1 < loops.length && loops[i + 1].way === way && loops[i + 1].pace <= speed) i++;
      const next = i + 1 < loops.length && loops[i + 1].way === way ? clamp((speed - loops[i].pace) / (loops[i + 1].pace - loops[i].pace), 0, 1) : 0;
      goal[i] += share * (1 - next);
      if (next > 0) goal[i + 1] += share * next;
    }
  }

  private time(l: Loop, phase: number): number {
    const p = part(phase + l.mirror * 0.5 + 1), last = l.clip.n - 1;
    return p < 0.5 ? p * 2 * l.clip.hit : l.clip.hit + (p - 0.5) * 2 * (last - l.clip.hit);
  }

  /** The pose `ago` seconds back. */
  sample(ago: number, outRot: Float64Array, outHips: Float64Array): void {
    let sum = 0;
    const phase = this.phase - this.cadence * ago;
    for (let i = 0; i < this.loops.length; i++) {
      const l = this.loops[i], w = this.weights[i];
      if (w < 0.01) continue;
      const first = sum === 0;
      sum += w;
      this.db.sample(l.clip, this.time(l, phase), l.mirror, first ? outRot : rot, first ? outHips : hips);
      if (first) continue;
      const k = w / sum;
      for (let j = 0; j < JOINTS; j++) qmix(outRot, j * 4, outRot, j * 4, rot, j * 4, k);
      for (let d = 0; d < 3; d++) outHips[d] += (hips[d] - outHips[d]) * k;
    }
  }

  /** Where foot `e` is about the body at a phase. */
  foot(e: number, phase: number, out: Float64Array): void {
    out.fill(0);
    let sum = 0;
    for (let i = 0; i < this.loops.length; i++) {
      const l = this.loops[i], w = this.weights[i];
      if (w < 0.01) continue;
      const t = this.time(l, phase), f = Math.min(l.clip.n - 2, Math.floor(t)), u = t - f, a = (l.clip.at + f) * 6 + (l.mirror ? 1 - e : e) * 3, b = a + 6, toes = this.db.toes;
      sum += w;
      for (let d = 0; d < 3; d++) out[d] += w * (toes[a + d] * (1 - u) + toes[b + d] * u) * (d === 0 && l.mirror ? -1 : 1);
    }
    for (let d = 0; d < 3; d++) out[d] /= sum;
  }

  after(seconds: number): number { return part(this.phase + this.cadence * seconds); }

  /** Seconds until foot `e` stands on the mat, 0 while it does. */
  lands(e: number): number {
    const l = this.most, side = l.mirror ? 1 - e : e;
    for (let i = 0; i < 32; i++) {
      const f = Math.round(this.time(l, this.phase + i / 32)) % (l.clip.n - 1);
      if ((this.db.contact[l.clip.at + f] >> side) & 1) return i / 32 / this.cadence;
    }
    return 0;
  }
}

const spot = new Float64Array(3);
