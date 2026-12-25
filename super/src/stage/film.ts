import type { Act, RaidView } from '../contract';
import { clamp, smooth, wrap } from './shared';

const MEN = 14, FIELDS = 4;
const LYING: ReadonlySet<Act> = new Set<Act>(['down', 'pinned', 'rise']);
/** Holds the man this far left of the middle, clear of the play button, as a share of his distance. */
const ASIDE = 0.1;
/** Ticks of the path averaged to either side, so the lens glides where the men jerk. */
const GLIDE = 14;
const BEARINGS = 40, STRIDE = 4;

/** Where everyone was on every tick of a raid that has already been played. */
export class Track {
  private readonly data: Float32Array;
  length = 0;

  constructor(private readonly most: number) {
    this.data = new Float32Array(most * MEN * FIELDS);
  }

  /** False once the track is full. */
  add(raid: RaidView): boolean {
    if (this.length >= this.most) return false;
    let at = this.length++ * MEN * FIELDS;
    for (const p of raid.players) {
      this.data[at] = p.x; this.data[at + 1] = p.z; this.data[at + 2] = p.yaw;
      this.data[at + 3] = p.onMat ? (LYING.has(p.act) ? 0.5 : 1.85) : 0;
      at += FIELDS;
    }
    return true;
  }

  private read(tick: number, man: number, field: number): number {
    return this.data[(clamp(tick, 0, this.length - 1) * MEN + man) * FIELDS + field]!;
  }
  x(tick: number, man: number): number { return this.read(tick, man, 0); }
  z(tick: number, man: number): number { return this.read(tick, man, 1); }
  yaw(tick: number, man: number): number { return this.read(tick, man, 2); }
  /** 0 for a man who is not on the mat. */
  tall(tick: number, man: number): number { return this.read(tick, man, 3); }
}

export interface Framing {
  /** How far round from the man's own face the lens may stand, in radians. */
  readonly round: readonly [near: number, far: number];
  readonly distance: readonly [from: number, to: number];
  readonly height: readonly [from: number, to: number];
  readonly look: readonly [from: number, to: number];
  readonly lens: number;
  /** Radians the lens drifts round him over the shot. */
  readonly orbit: number;
  readonly roll: number;
  /** How much of the picture belongs to the other man, 0 to 1. */
  readonly share: number;
}

export interface Take {
  readonly from: number;
  readonly to: number;
  readonly star: number;
  /** The man he is up against, or -1. */
  readonly foe: number;
}

export interface Lens { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number; roll: number }

/** The middle of the play over a take, averaged over `glide` ticks to either side, as x and z in turn. */
function follow(track: Track, { from, to, star, foe }: Take, share: number, glide: number): Float32Array {
  const path = new Float32Array((to - from + 1) * 2), other = foe < 0 ? star : foe;
  for (let i = 0; i <= to - from; i++) {
    let x = 0, z = 0, sum = 0;
    for (let k = -glide; k <= glide; k++) {
      const w = 1 + Math.cos((Math.PI * k) / (glide + 1)), t = from + i + k;
      x += w * (track.x(t, star) * (1 - share) + track.x(t, other) * share);
      z += w * (track.z(t, star) * (1 - share) + track.z(t, other) * share);
      sum += w;
    }
    path[i * 2] = x / sum;
    path[i * 2 + 1] = z / sum;
  }
  return path;
}

/** A shot that knows the whole take before it starts. */
export interface Shot {
  readonly take: Take;
  /** Shows the hall as well as the men, everything sharp. */
  readonly wide: boolean;
  /** As a television camera saw it: no rings, trails or painted flashes. */
  readonly plain: boolean;
  at(tick: number, out: Lens): Lens;
}

/** The main match camera: on its tripod up in the stand, level with the midline, panning with the raid on a long lens. */
const TRIPOD = { y: 7.6, z: 15.2, look: 0.6, glide: 40, share: 0.35, lens: [23, 18], lead: 0.95 } as const;
export class Broadcast implements Shot {
  readonly wide = true;
  readonly plain = true;
  private readonly path: Float32Array;

  constructor(track: Track, readonly take: Take) {
    this.path = follow(track, take, TRIPOD.share, TRIPOD.glide);
  }

  at(tick: number, out: Lens): Lens {
    const { from, to } = this.take, t = clamp(tick, from, to) - from;
    out.x = 0; out.y = TRIPOD.y; out.z = TRIPOD.z;
    out.lx = this.path[t * 2]! * TRIPOD.lead; out.ly = TRIPOD.look; out.lz = this.path[t * 2 + 1]! * 0.8;
    out.fov = TRIPOD.lens[0] + (TRIPOD.lens[1] - TRIPOD.lens[0]) * smooth(0, 1, t / (to - from)); out.roll = 0;
    return out;
  }
}

/** One planned close shot. Everything that will happen is known, so the lens never has to react. */
export class Film implements Shot {
  readonly wide = false;
  /** What stands in the way over the whole shot: 0 is a clear view. */
  readonly cost: number;
  private readonly yaw: number;
  private readonly turn: number;
  private readonly path: Float32Array;

  constructor(track: Track, readonly take: Take, private readonly framing: Framing, readonly plain = false) {
    this.path = follow(track, take, framing.share, GLIDE);
    let cost = Infinity, yaw = 0, turn = 1;
    for (let i = 0; i < BEARINGS; i++) for (const side of [-1, 1]) {
      const a = (i / BEARINGS) * Math.PI * 2, c = this.price(track, a, side);
      if (c < cost) { cost = c; yaw = a; turn = side; }
    }
    this.cost = cost;
    this.yaw = yaw;
    this.turn = turn;
  }

  at(tick: number, out: Lens): Lens {
    return this.place(tick, this.yaw, this.turn, out);
  }

  private place(tick: number, yaw: number, turn: number, out: Lens): Lens {
    const { from, to } = this.take, f = this.framing, t = clamp(tick, from, to) - from, u = t / (to - from), e = smooth(0, 1, u);
    const mix = ([a, b]: readonly [number, number]): number => a + (b - a) * e;
    const a = yaw + turn * f.orbit * (u - 0.5), d = mix(f.distance), x = this.path[t * 2]!, z = this.path[t * 2 + 1]!;
    out.x = x + Math.cos(a) * d; out.z = z + Math.sin(a) * d; out.y = mix(f.height);
    out.lx = x + Math.sin(a) * d * ASIDE; out.lz = z - Math.cos(a) * d * ASIDE; out.ly = mix(f.look);
    out.fov = f.lens; out.roll = turn * f.roll;
    return out;
  }

  private price(track: Track, yaw: number, turn: number): number {
    const { from, to, star, foe } = this.take, { round } = this.framing, lens: Lens = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0, roll: 0 };
    let cost = 0, n = 0;
    for (let t = from; t <= to; t += STRIDE) {
      this.place(t, yaw, turn, lens);
      n++;
      const sx = track.x(t, star) - lens.x, sz = track.z(t, star) - lens.z, run = Math.hypot(sx, sz) || 1, ux = sx / run, uz = sz / run;
      const off = Math.abs(wrap(Math.atan2(-sz, -sx) - track.yaw(t, star)));
      cost += 0.5 * Math.max(0, round[0] - off, off - round[1]);
      cost += 4 * Math.max(0, Math.abs(lens.x) - 10.2, Math.abs(lens.z) - 8.8);
      for (let q = 0; q < MEN; q++) {
        const tall = track.tall(t, q);
        if (q === star || tall === 0) continue;
        const dx = track.x(t, q) - lens.x, dz = track.z(t, q) - lens.z, along = dx * ux + dz * uz, across = Math.abs(dx * uz - dz * ux);
        cost += 3 * smooth(1.5, 0.8, Math.hypot(dx, dz));
        if (along <= 0.2 || along >= run - 0.15) continue;
        const ray = lens.y + (1.1 - lens.y) * (along / run);
        if (ray < tall) cost += (q === foe ? 0.7 : 1.6) * smooth(0.7, 0.25, across);
      }
    }
    return cost / n;
  }
}
