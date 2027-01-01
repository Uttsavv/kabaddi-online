import type { Act } from '../contract.ts';
import { hypot, qaxis, qmul, qrot, TAU, wrap } from './math.ts';
import type { Nums } from './math.ts';
import { SORROWS, STANCES, stood } from './stances.ts';
import type { Stance } from './stances.ts';

/** The captured joints, parents first. The contract's twist, jaw and finger bones are solved at runtime. */
export const J = {
  hips: 0, spine1: 1, spine2: 2, chest: 3, neck: 4, head: 5, clavL: 6, upperArmL: 7, foreArmL: 8, handL: 9, clavR: 10, upperArmR: 11, foreArmR: 12, handR: 13,
  thighL: 14, calfL: 15, footL: 16, toeL: 17, thighR: 18, calfR: 19, footR: 20, toeR: 21,
} as const;
export const JOINTS = 22;
export const PARENT: readonly number[] = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];
export const MIRROR: readonly number[] = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 6, 7, 8, 9, 18, 19, 20, 21, 14, 15, 16, 17];
export const LOW_JOINTS = [J.toeL, J.footL, J.toeR, J.footR] as const;

export interface Clip {
  readonly act: Act | 'loco' | 'gait' | 'fall' | 'crawl' | 'grapple';
  readonly group: string;
  readonly style: string;
  readonly take: string;
  readonly loop: boolean;
  readonly limb: string;
  readonly dir: number;
  readonly axis: number;
  readonly hit: number;
  readonly lie: string;
  readonly reach: readonly number[];
  readonly at: number;
  readonly n: number;
  readonly id: number;
  readonly stance?: Stance;
}

/** Frames each authored stance is held for, enough to blend across. */
const STOOD = 4;
export const DIMS = 26;
const HORIZON = [6, 12, 20] as const;
const BLOCK = 16;
export const GROUPS = ['run', 'court', 'guard', 'stance', 'PendulumHands', 'OnToesCrouched', 'sad', 'prowl', 'spar'] as const;

export interface Match { frame: number; mirror: number; cost: number }

/** Part of a take in which a man on guard keeps to one spot. */
export interface Stretch { clip: Clip; from: number; to: number }
/** Metres between the feet of a man who is ready to go either way. */
const WIDE = 0.34;
const WATCHFUL: ReadonlySet<string> = new Set(['stance', 'prowl']);

const DEG = Math.PI / 180;
/** How far a shoulder rolls the arm inward, and outward with the arm level; one hanging straight down rolls outward less by LOWERED. */
const INWARD = 82 * DEG, OUTWARD = 78 * DEG, LOWERED = 18 * DEG;

/** Radians an upper arm is rolled about its length, 0 being the shortest swing from the T pose. */
export const rollOf = (q: Nums, i: number) => wrap(2 * Math.atan2(q[i], q[i + 3]));

/** Radians by which an upper arm rolled by `roll` is past what a shoulder allows: above 0 is inward, below 0 outward. */
export function overRoll(q: Nums, i: number, right: boolean, roll = rollOf(q, i)): number {
  const up = 2 * (q[i] * q[i + 1] + q[i + 2] * q[i + 3]) * (right ? -1 : 1);
  return Math.max(0, roll - INWARD) + Math.min(0, roll + OUTWARD + LOWERED * Math.min(0, up));
}

export class MotionDb {
  readonly rest: Float32Array;
  readonly fps: number;
  readonly clips: readonly Clip[];
  readonly byAct: ReadonlyMap<string, readonly Clip[]>;
  readonly rot: Float32Array;
  readonly hips: Float32Array;
  /** Root velocity in the root frame, metres a second, and turn rate. */
  readonly vel: Float32Array;
  readonly contact: Uint8Array;
  /** Where each foot is in the root frame, left then right. */
  readonly toes: Float32Array;
  readonly stands: readonly Stretch[];
  readonly clipOf: Uint16Array;
  readonly frames: number;
  readonly features: Float32Array;
  readonly scale = new Float32Array(DIMS);
  private readonly rows: number;
  private readonly rowFrame: Uint32Array;
  private readonly rowGroup: Uint8Array;
  /** The group all rows of a block share, or 255. */
  private readonly blockGroup: Uint8Array;
  private readonly lo: Float32Array;
  private readonly hi: Float32Array;

  constructor(buffer: ArrayBuffer) {
    const view = new DataView(buffer);
    if (view.getUint32(0, false) !== 0x4d4f5431) throw new Error('not a motion database');
    const size = view.getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size))) as {
      fps: number; rest: number[][]; frames: number; clips: (Partial<Clip> & Pick<Clip, 'act' | 'at' | 'n' | 'take'>)[];
    };
    const raw = new Uint16Array(buffer, 8 + size, head.frames * 73);
    this.fps = head.fps;
    this.rest = Float32Array.from(head.rest.flat());
    const held = [...STANCES.map((stance, i) => ({ act: 'bench' as const, take: `${stance.temper}-${i}`, style: stance.temper ?? '', stance })), ...SORROWS.map((stance, i) => ({ act: 'dejected' as const, take: `beaten-${i}`, stance }))];
    this.frames = head.frames + held.length * STOOD;
    const played = [...head.clips.filter((c) => c.act !== 'dejected'), ...held.map((c, i) => ({ ...c, at: head.frames + i * STOOD, n: STOOD, loop: true }))];
    this.clips = played.map((c, id) => ({ group: '', style: '', loop: false, limb: '', dir: 0, axis: 0, hit: 0, lie: '', reach: [0, 1, 0], ...c, id }));
    const byAct = new Map<string, Clip[]>();
    for (const c of this.clips) {
      const list = byAct.get(c.act);
      if (list) list.push(c); else byAct.set(c.act, [c]);
    }
    this.byAct = byAct;
    const n = this.frames;
    this.rot = new Float32Array(n * JOINTS * 4);
    this.hips = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.contact = new Uint8Array(n);
    this.clipOf = new Uint16Array(n);
    const origin = new Float32Array(n * 2), theta = new Float32Array(n);
    const signed = (v: number) => (v > 32767 ? v - 65536 : v);
    for (let f = 0; f < head.frames; f++) {
      const o = f * 73;
      for (let j = 0; j < JOINTS; j++) {
        const a = raw[o + j * 3], b = raw[o + j * 3 + 1], c = raw[o + j * 3 + 2];
        const big = (a >> 15) | ((b >> 15) << 1);
        const x = ((a & 32767) - 16384) / 16383 / Math.SQRT2, y = ((b & 32767) - 16384) / 16383 / Math.SQRT2, z = (c - 16384) / 16383 / Math.SQRT2;
        const w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
        const p = (f * JOINTS + j) * 4;
        this.rot[p] = big === 0 ? w : x;
        this.rot[p + 1] = big === 1 ? w : big === 0 ? x : y;
        this.rot[p + 2] = big === 2 ? w : big === 3 ? z : y;
        this.rot[p + 3] = big === 3 ? w : z;
      }
      for (let k = 0; k < 3; k++) this.hips[f * 3 + k] = signed(raw[o + 66 + k]) / 8000;
      origin[f * 2] = signed(raw[o + 69]) / 1000;
      origin[f * 2 + 1] = signed(raw[o + 70]) / 1000;
      theta[f] = (raw[o + 71] / 65535) * TAU - Math.PI;
      this.contact[f] = raw[o + 72];
    }
    for (const c of this.clips) if (c.stance) for (let f = c.at; f < c.at + c.n; f++) {
      stood(c.stance, this.rest, this.rot.subarray(f * JOINTS * 4, (f + 1) * JOINTS * 4), this.hips.subarray(f * 3, f * 3 + 3));
      this.contact[f] = 3;
    }
    for (const c of this.clips) for (let i = 0; i < c.n; i++) {
      const f = c.at + i, a = c.at + Math.max(0, i - 1), b = c.at + Math.min(c.n - 1, i + 1);
      const dt = Math.max(1, b - a) / this.fps;
      const dx = (origin[b * 2] - origin[a * 2]) / dt, dz = (origin[b * 2 + 1] - origin[a * 2 + 1]) / dt;
      const s = Math.sin(theta[f]), k = Math.cos(theta[f]);
      this.clipOf[f] = c.id;
      this.vel[f * 3] = dx * k - dz * s;
      this.vel[f * 3 + 1] = dx * s + dz * k;
      let turn = theta[b] - theta[a];
      turn -= TAU * Math.round(turn / TAU);
      this.vel[f * 3 + 2] = turn / dt;
    }

    this.seatShoulders();
    const toes = this.toes = this.plantFeet();
    this.stands = this.clips.filter((c) => c.act === 'loco' && WATCHFUL.has(c.group)).flatMap((clip) => this.still(clip));
    const loco = byAct.get('loco') ?? [];
    const kept = loco.map((c) => Math.max(0, c.n - 9));
    const half = kept.reduce((a, b) => a + b, 0);
    this.rows = half * 2;
    this.rowFrame = new Uint32Array(this.rows);
    this.rowGroup = new Uint8Array(this.rows);
    this.features = new Float32Array(this.rows * DIMS);
    let row = 0;
    loco.forEach((c, ci) => {
      for (let i = 0; i < kept[ci]; i++, row++) {
        const f = c.at + i, s = Math.sin(theta[f]), k = Math.cos(theta[f]), o = row * DIMS, x = this.features;
        this.rowFrame[row] = f;
        this.rowGroup[row] = GROUPS.indexOf(c.group as (typeof GROUPS)[number]);
        HORIZON.forEach((h, q) => {
          const t = Math.min(c.n - 1, i + h), g = c.at + t, extra = (i + h - t) / this.fps;
          let px = origin[g * 2] - origin[f * 2], pz = origin[g * 2 + 1] - origin[f * 2 + 1];
          const gs = Math.sin(theta[g]), gk = Math.cos(theta[g]);
          px += (this.vel[g * 3] * gk + this.vel[g * 3 + 1] * gs) * extra;
          pz += (this.vel[g * 3 + 1] * gk - this.vel[g * 3] * gs) * extra;
          x[o + q * 2] = px * k - pz * s;
          x[o + q * 2 + 1] = px * s + pz * k;
          x[o + 6 + q * 2] = Math.sin(theta[g] - theta[f]);
          x[o + 7 + q * 2] = Math.cos(theta[g] - theta[f]);
        });
        const a = c.at + Math.max(0, i - 1), b = c.at + Math.min(c.n - 1, i + 1), dt = (b - a) / this.fps;
        const turn = this.vel[f * 3 + 2];
        for (let e = 0; e < 2; e++) {
          const p = f * 6 + e * 3, tx = toes[p], tz = toes[p + 2];
          x[o + 12 + e * 3] = tx; x[o + 13 + e * 3] = toes[p + 1]; x[o + 14 + e * 3] = tz;
          x[o + 18 + e * 3] = (toes[b * 6 + e * 3] - toes[a * 6 + e * 3]) / dt + this.vel[f * 3] + turn * tz;
          x[o + 19 + e * 3] = (toes[b * 6 + e * 3 + 1] - toes[a * 6 + e * 3 + 1]) / dt;
          x[o + 20 + e * 3] = (toes[b * 6 + e * 3 + 2] - toes[a * 6 + e * 3 + 2]) / dt + this.vel[f * 3 + 1] - turn * tx;
        }
        x[o + 24] = this.hips[f * 3 + 1];
        x[o + 25] = this.pitch(f);
      }
    });
    for (let r = 0; r < half; r++) {
      const a = r * DIMS, b = (r + half) * DIMS, x = this.features;
      this.rowFrame[r + half] = this.rowFrame[r];
      this.rowGroup[r + half] = this.rowGroup[r];
      for (let q = 0; q < 6; q++) { x[b + q * 2] = -x[a + q * 2]; x[b + q * 2 + 1] = x[a + q * 2 + 1]; }
      for (let e = 0; e < 2; e++) for (let q = 0; q < 2; q++) {
        const from = a + 12 + q * 6 + (1 - e) * 3, to = b + 12 + q * 6 + e * 3;
        x[to] = -x[from]; x[to + 1] = x[from + 1]; x[to + 2] = x[from + 2];
      }
      x[b + 24] = x[a + 24]; x[b + 25] = x[a + 25];
    }
    const weight = (d: number) => {
      if (d < 6) return [5, 3.2, 2.2][d >> 1];
      if (d < 12) return [1.3, 1.5, 1.5][(d - 6) >> 1];
      if (d < 18) return 4;
      if (d < 24) return 0.8;
      return d === 24 ? 4 : 0.7;
    };
    for (let d = 0; d < DIMS; d++) {
      this.scale[d] = weight(d);
      for (let r = 0; r < this.rows; r++) this.features[r * DIMS + d] *= this.scale[d];
    }
    const blocks = Math.ceil(this.rows / BLOCK);
    this.lo = new Float32Array(blocks * DIMS).fill(Infinity);
    this.blockGroup = Uint8Array.from({ length: blocks }, (_, b) => { const g = this.rowGroup.subarray(b * BLOCK, (b + 1) * BLOCK); return g.every((x) => x === g[0]) ? g[0] : 255; });
    this.hi = new Float32Array(blocks * DIMS).fill(-Infinity);
    for (let r = 0; r < this.rows; r++) {
      const b = Math.floor(r / BLOCK) * DIMS;
      for (let d = 0; d < DIMS; d++) {
        const v = this.features[r * DIMS + d];
        if (v < this.lo[b + d]) this.lo[b + d] = v;
        if (v > this.hi[b + d]) this.hi[b + d] = v;
      }
    }
  }

  private spread(f: number) { const t = this.toes, o = f * 6; return hypot(t[o] - t[o + 3], t[o + 2] - t[o + 5]); }

  private still(clip: Clip): Stretch[] {
    const out: Stretch[] = [];
    let from = 0;
    for (let i = 0; i <= clip.n; i++) {
      const v = (clip.at + i) * 3;
      if (i < clip.n && hypot(this.vel[v], this.vel[v + 1]) < 0.45 && Math.abs(this.vel[v + 2]) < 1) continue;
      if (i - from > 40 && this.spread(clip.at + ((from + i) >> 1)) > WIDE) out.push({ clip, from, to: i - 2 });
      from = i + 1;
    }
    return out;
  }

  private pitch(f: number) {
    const o = f * JOINTS * 4, all = Float64Array.from(this.rot.subarray(o, o + 16)), q = all.slice(0, 4), v = new Float64Array(3);
    for (let j = 1; j <= 3; j++) qmul(q, 0, q, 0, all, j * 4);
    qrot(v, 0, q, 0, 0, 1, 0);
    return v[2];
  }

  private plantFeet() {
    const out = new Float32Array(this.frames * 6), q = new Float64Array(4), all = new Float64Array(JOINTS * 4), v = new Float64Array(3);
    const off = (j: number, k: number) => this.rest[j * 3 + k] - this.rest[PARENT[j] * 3 + k];
    for (let f = 0; f < this.frames; f++) for (let e = 0; e < 2; e++) {
      all.set(this.rot.subarray(f * JOINTS * 4, (f + 1) * JOINTS * 4));
      q.set(all.subarray(0, 4));
      let x = this.hips[f * 3], y = this.hips[f * 3 + 1], z = this.hips[f * 3 + 2];
      for (let i = 0; i < 4; i++) {
        const j = J.thighL + e * 4 + i;
        qrot(v, 0, q, 0, off(j, 0), off(j, 1), off(j, 2));
        x += v[0]; y += v[1]; z += v[2];
        qmul(q, 0, q, 0, all, j * 4);
      }
      out[f * 6 + e * 3] = x; out[f * 6 + e * 3 + 1] = y; out[f * 6 + e * 3 + 2] = z;
    }
    return out;
  }

  /** Nearest captured moment to a scaled query. `bias` is added per group; infinity excludes one. */
  search(query: Float32Array, bias: Float32Array, out: Match, limit: number) {
    const { features, rows, rowGroup, lo, hi } = this;
    let best = limit, at = -1, least = Infinity;
    for (let g = 0; g < bias.length; g++) least = Math.min(least, bias[g]);
    for (let b = 0, r0 = 0; r0 < rows; b += DIMS, r0 += BLOCK) {
      const g = this.blockGroup[b / DIMS];
      let c = g < 255 ? bias[g] : least;
      if (c >= best) continue;
      for (let d = 0; d < DIMS; d += 2) {
        const q = query[d], p = query[d + 1], e = Math.max(lo[b + d] - q, q - hi[b + d], 0), f = Math.max(lo[b + d + 1] - p, p - hi[b + d + 1], 0);
        c += e * e + f * f;
        if (c >= best) break;
      }
      if (c >= best) continue;
      const end = Math.min(rows, r0 + BLOCK);
      for (let r = r0; r < end; r++) {
        let s = bias[rowGroup[r]];
        const o = r * DIMS;
        for (let d = 0; d < 12 && s < best; d++) { const e = features[o + d] - query[d]; s += e * e; }
        if (s >= best) continue;
        for (let d = 12; d < DIMS; d++) { const e = features[o + d] - query[d]; s += e * e; }
        if (s < best) { best = s; at = r; }
      }
    }
    if (at < 0) { out.frame = -1; return; }
    out.frame = this.rowFrame[at];
    out.mirror = at >= rows / 2 ? 1 : 0;
    out.cost = best;
  }

  /** Cost of staying on a frame, or infinity past the searchable part of its clip. */
  cost(frame: number, mirror: number, query: Float32Array, bias: Float32Array) {
    const half = this.rows / 2;
    let a = 0, b = half - 1;
    while (a < b) { const m = (a + b) >> 1; if (this.rowFrame[m] < frame) a = m + 1; else b = m; }
    if (this.rowFrame[a] !== frame) return Infinity;
    const r = a + mirror * half;
    let s = bias[this.rowGroup[r]];
    for (let d = 0; d < DIMS; d++) { const e = this.features[r * DIMS + d] - query[d]; s += e * e; }
    return s;
  }

  /** The markers of an almost straight arm can read as an elbow bent the wrong way, with the shoulder rolled right round to suit. Rolls it back, and keeps only the bend a real elbow has. */
  private seatShoulders() {
    const R = this.rot, q = new Float64Array(4), t = new Float64Array(4), arm = new Float64Array(12);
    for (const c of this.clips) for (const a of [J.upperArmL, J.upperArmR]) {
      const right = a === J.upperArmR;
      let roll = 0;
      for (let i = 0; i < c.n; i++) {
        const u = ((c.at + i) * JOINTS + a) * 4, f = u + 4, h = u + 8;
        arm.set(R.subarray(u, u + 12));
        roll += wrap(rollOf(arm, 0) - roll);
        const over = overRoll(arm, 0, right, roll);
        if (over === 0) continue;
        qaxis(t, 0, 1, 0, 0, -over); qmul(q, 0, arm, 0, t, 0); R.set(q, u);
        qaxis(q, 0, 0, 1, 0, wrap(2 * Math.atan2(R[f + 1], R[f + 3])) * Math.max(0.1, Math.cos(over))); R.set(q, f);
        qaxis(t, 0, 1, 0, 0, over); qmul(q, 0, t, 0, arm, 8); R.set(q, h);
      }
    }
  }

  /** Writes a pose in the root frame between two captured frames. */
  sample(clip: Clip, time: number, mirror: number, rot: Float64Array, hips: Float64Array) {
    const t = Math.min(Math.max(time, 0), clip.n - 1.001), i = Math.floor(t), u = t - i;
    const a = (clip.at + i) * JOINTS * 4, b = Math.min(clip.at + clip.n - 1, clip.at + i + 1) * JOINTS * 4, R = this.rot;
    const m = mirror ? -1 : 1;
    for (let j = 0; j < JOINTS; j++) {
      const s = (mirror ? MIRROR[j] : j) * 4, p = a + s, q = b + s, o = j * 4;
      const v = R[p] * R[q] + R[p + 1] * R[q + 1] + R[p + 2] * R[q + 2] + R[p + 3] * R[q + 3] < 0 ? -u : u, w = 1 - u;
      const x = R[p] * w + R[q] * v, y = (R[p + 1] * w + R[q + 1] * v) * m, z = (R[p + 2] * w + R[q + 2] * v) * m, k = R[p + 3] * w + R[q + 3] * v;
      const l = 1 / Math.sqrt(x * x + y * y + z * z + k * k);
      rot[o] = x * l; rot[o + 1] = y * l; rot[o + 2] = z * l; rot[o + 3] = k * l;
    }
    const h = (clip.at + i) * 3, g = Math.min(clip.at + clip.n - 1, clip.at + i + 1) * 3;
    hips[0] = (this.hips[h] * (1 - u) + this.hips[g] * u) * m;
    hips[1] = this.hips[h + 1] * (1 - u) + this.hips[g + 1] * u;
    hips[2] = this.hips[h + 2] * (1 - u) + this.hips[g + 2] * u;
  }
}

export function loadMotion(buffer: ArrayBuffer): MotionDb {
  return new MotionDb(buffer);
}
