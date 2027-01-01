import type { PlayerView, RaidView } from '../contract.ts';
import type { Body } from './body.ts';
import { J, JOINTS } from './db.ts';
import { clamp, damp, hypot, lerp, qaxis, qlog, qexp, qbetween, qrot, smooth } from './math.ts';
import type { Random } from './math.ts';

const q = new Float64Array(4);
const v = new Float64Array(3);
const GONE: ReadonlySet<string> = new Set(['blown', 'down', 'bench', 'dejected', 'rise']);

const SETTLING: ReadonlySet<string> = new Set(['strike', 'whiff', 'awaken', 'dodge', 'rise', 'burst']);

/** How far a tackler's open hands come up in front while he loads. */
const LOADS = 0.75;
/** Metres a second a blow gives the hips for each point of its power, and the half life of getting them back. */
const ROCKS = 0.35, RECOVERS = 0.09;
/** The lowest a feint takes the hips, in metres for a man of 1.8 m: his knees stay off the mat. */
const KNEELS = 0.62;
/** Seconds a touched man stays thrown open. */
const REELS = 0.17;
/** How low a waiting defender carries his head, how far his hands go out, apart and down in arm's lengths, how much higher his leading hand is, and how he bounces. */
const GUARDS = [
  { head: 0.725, out: 0.43, wide: 0.32, drop: 0.55, skew: 0, bounce: 1 },
  { head: 0.785, out: 0.5, wide: 0.1, drop: 0.24, skew: 0.06, bounce: 1.5 },
  { head: 0.675, out: 0.3, wide: 0.62, drop: 0.5, skew: 0, bounce: 0.5 },
  { head: 0.75, out: 0.44, wide: 0.26, drop: 0.42, skew: 0.3, bounce: 0.9 },
  { head: 0.7, out: 0.32, wide: 0.04, drop: 0.84, skew: 0.05, bounce: 0.3 },
] as const;

/** What fear and readiness do to a body that is not going anywhere: it sinks, bounces, feints, probes with the hands and flinches. */
export class Nerve {
  /** 0 at ease to 1 within reach of the enemy. */
  tension = 0;
  /** How much of the prowl shows: tension, less when running or busy. */
  weight = 0;
  /** Counts his feints so that those watching can bite. */
  feints = 0;
  /** Metres the head must come down to be low enough. */
  duck = 0;
  readonly heel = new Float64Array(2);
  /** Where the feint has carried him from his place: metres to his left and ahead. */
  aside = 0;
  ahead = 0;
  private readonly rng: Random;
  private readonly phase: number;
  private beat = 0;
  private feintIn = 0.4;
  private feintSide = 1;
  private seen = 0;
  /** Twist and tilt of the shoulders, shift of the hips, and their speeds. */
  private readonly turn = new Float64Array(4);
  private readonly turnVel = new Float64Array(4);
  /** Rotation vector thrown into the trunk by a blow, a bump or a fright, then the head's. */
  private readonly jolt = new Float64Array(6);
  private readonly joltVel = new Float64Array(6);
  private readonly stab = new Float64Array(2);
  private lead = 0;
  private guard = 0;
  /** How far his hands are busy with something other than his guard, 0..1. */
  eased = 0;
  /** How far a feinting hand is out, and which one. */
  show = 0;
  private selling = false;
  hand = 0;

  private readonly own: (typeof GUARDS)[number];
  /** A team mate goes for the raider: he sinks and his hands come up, 1 fading to 0. */
  private brace = 0;
  private bracesIn = -1;

  constructor(rng: Random, phase: number, index: number) { this.rng = rng; this.phase = phase; this.beat = phase * 7; this.own = GUARDS[index % GUARDS.length]!; }

  update(raid: RaidView, p: PlayerView, watching: Nerve | undefined, dt: number, speed: number) {
    const near = this.senses(raid, p, dt);
    this.sells(p, dt, speed);
    this.feigns(p, watching, near, dt);
    this.settles(dt);
  }

  /** How near the danger is, and how tense that makes him. */
  private senses(raid: RaidView, p: PlayerView, dt: number): number {
    let near = 99;
    for (const o of raid.players) if (o.side !== p.side && o.onMat && (p.raider || o.raider) && !GONE.has(o.act)) near = Math.min(near, hypot(o.x - p.x, o.z - p.z));
    const live = raid.phase === 'raid' && p.onMat;
    if (!p.raider && this.bracesIn < 0 && raid.players.some((o) => o !== p && o.side === p.side && o.act === 'tackle' && o.actTime < 0.05)) this.bracesIn = this.rng.range(0.03, 0.2);
    if (this.bracesIn >= 0) { this.bracesIn -= dt; if (this.bracesIn < 0) { this.brace = 1; this.feintIn = Math.min(this.feintIn, 0.05); } }
    this.brace *= 1 - damp(0.3, dt);
    const goal = !live ? 0 : p.raider ? Math.max(1 - smooth(near, 3.4, 5.6), raid.danger) : near < 90 ? Math.max(0.55, 1 - smooth(near, 3.2, 5.5)) : 0;
    this.tension += (goal - this.tension) * damp(0.14, dt);
    return near;
  }

  /** How much of his guard and of his feint he shows. */
  private sells(p: PlayerView, dt: number, speed: number) {
    const slow = 1 - smooth(speed, 1.6, 3.8);
    const want = p.act === 'move' || p.act === 'feint' ? this.tension * slow * (1 - 0.25 * this.eased) : p.act === 'windup' ? 0.35 * this.tension : SETTLING.has(p.act) && p.actSpan > 0 ? 0.85 * this.tension * slow * smooth(p.actTime / p.actSpan, 0.45, 0.9) : 0;
    this.weight += (want - this.weight) * damp(want > this.weight ? 0.07 : 0.05, dt);
    this.guard += ((p.act === 'feint' || p.act === 'dodge' && !p.raider ? 1 : p.act === 'move' ? this.weight * (1 - this.eased) : p.act === 'windup' ? LOADS : 0) - this.guard) * damp(p.act === 'feint' ? 0.03 : 0.08, dt);
    if (p.act === 'feint') this.hand = p.limb.endsWith('L') ? 0 : 1;
    if (this.selling && p.act !== 'feint' && p.act !== 'strike') { const m = this.hand === 0 ? 1 : -1; this.turnVel[0] += m * 11 * this.show; this.turnVel[2] -= m * 2.6 * this.show; this.turnVel[3] -= 3.4 * this.show; }
    this.selling = p.act === 'feint';
    this.show += ((this.selling ? 0.7 + 0.3 * p.charge : 0) - this.show) * damp(this.selling ? 0.03 : 0.045, dt);
  }

  /** When he throws the next feint, and to which side. */
  private feigns(p: PlayerView, watching: Nerve | undefined, near: number, dt: number) {
    this.beat += dt * ((p.raider ? 14.5 : 13) + p.intent * 4 + this.phase * 1.6);
    this.feintIn -= dt * (0.4 + this.weight);
    if (watching && watching.feints !== this.seen) {
      this.seen = watching.feints;
      if (this.weight > 0.3 && near < 3.6 && this.rng.next() < 0.6) this.feintIn = Math.min(this.feintIn, this.rng.range(0.09, 0.2));
    }
    if (this.feintIn <= 0) {
      this.feintIn = this.rng.range(0.3, p.raider ? 0.85 : 1.3);
      if (this.weight > 0.25) {
        this.feintSide = this.rng.next() < 0.75 ? -this.feintSide : this.feintSide;
        const k = this.feintSide * this.weight * this.rng.range(0.6, 1.15) * (p.raider ? 1 : 0.75);
        this.turnVel[0] += 9.5 * k; this.turnVel[1] += 7 * k; this.turnVel[2] += 2.3 * k; this.turnVel[3] += 0.9 * this.weight;
        this.feints++;
        this.aside = this.feintSide * this.rng.range(0.09, 0.19);
        this.ahead = this.rng.range(-0.1, 0.1);
        this.lead = this.rng.next() < 0.6 ? (this.feintSide > 0 ? 0 : 1) : 1 - this.lead;
        this.stab[this.lead] = 1;
      }
    }
  }

  /** Lets every jolt ring out. */
  private settles(dt: number) {
    const y = 1.386 / 0.085, e = Math.exp(-y * dt);
    for (let i = 0; i < 4; i++) { const a = this.turn, b = this.turnVel, j = b[i] + a[i] * y; a[i] = e * (a[i] + j * dt); b[i] = e * (b[i] - j * y * dt); }
    for (let i = 0; i < 6; i++) {
      const w = i < 3 ? 17 : 21, a = this.jolt, b = this.joltVel;
      b[i] += -(w * w * a[i] + 0.9 * w * b[i]) * Math.min(dt, 0.02);
      a[i] = clamp(a[i] + b[i] * Math.min(dt, 0.02), -0.6, 0.6);
    }
    for (let e = 0; e < 2; e++) this.stab[e] *= 1 - damp(0.16, dt);
    this.stungFor += dt;
    const thrown = this.stungFor < REELS ? 1 : 0;
    this.reel += (thrown - this.reel) * damp(thrown ? 0.022 : 0.13, dt);
  }

  /** Seconds since he was touched, how far he is thrown by it, along what line, and which shoulder took it: 1 the left. */
  private stungFor = 9;
  private reel = 0;
  private readonly from = new Float64Array(2);
  private hurt = 1;

  /** A touch that costs him the raid: he is knocked open along (x, z), arms flung wide. */
  sting(x: number, z: number, hurt: number) { this.stungFor = 0; this.from[0] = x; this.from[1] = z; this.hurt = hurt; }

  /** Throws the trunk along (x, z); a fright moves the head first, a blow drags it behind. */
  hit(x: number, z: number, power: number, fright: boolean, twist = this.rng.next() - 0.5) {
    this.joltVel[0] += z * power * 5; this.joltVel[2] -= x * power * 5; this.joltVel[1] += twist * power * 4;
    const k = fright ? 7 : -5;
    this.joltVel[3] += z * power * k; this.joltVel[5] -= x * power * k;
  }

  /** A man's whole weight runs into him: the hips are knocked away over planted feet and sink, then he fights them back. */
  slam(x: number, z: number, power: number) {
    this.hit(x, z, power, false);
    this.rockVel[0] += x * power * ROCKS; this.rockVel[1] += z * power * ROCKS;
  }
  /** Forgets every blow and every scare. */
  steady() {
    this.duck = this.reel = this.show = this.weight = this.guard = 0; this.turn.fill(0); this.turnVel.fill(0);
    this.jolt.fill(0); this.joltVel.fill(0); this.rock.fill(0); this.rockVel.fill(0);
  }

  private readonly rock = new Float64Array(2);
  private readonly rockVel = new Float64Array(2);

  /** Sinks, bounces and feints. `theta` is the way he faces. */
  body(b: Body, p: PlayerView, theta: number, dt: number) {
    const w = this.weight, sx = Math.cos(theta), sz = -Math.sin(theta), fx = -sz, fz = sx;
    const stand = b.headRest, head = b.p[J.head * 3 + 1], to = p.raider ? 0.775 : this.own.head - 0.04 * this.brace;
    this.duck += (clamp(head - lerp(1.02, to, w) * stand, 0, 0.42) * smooth(w, 0, 0.35) - this.duck) * damp(0.09, dt);
    if (this.duck > 0.004) {
      b.shift(0, JOINTS, 0, -this.duck * 0.62, 0);
      qaxis(q, 0, sx, 0, sz, this.duck * 1.15);
      b.swing(J.spine1, J.thighL, q);
    }
    if (w > 0.02) {
      const slow = Math.sin(this.beat * 0.5), hop = 0.5 + 0.5 * Math.cos(this.beat), side = (slow * 0.05 + 0.02 * Math.sin(this.beat * 0.23 + this.phase * 9)) * w + this.turn[2];
      b.shift(0, JOINTS, sx * side + fx * this.turn[3] * 0.6, -hop * 0.03 * (p.raider ? 1 : this.own.bounce) * w, sz * side + fz * this.turn[3] * 0.6);
      qaxis(q, 0, fx, 0, fz, -side * 1.5 - this.turn[1]);
      b.swing(J.spine1, J.thighL, q);
      qaxis(q, 0, 0, 1, 0, this.turn[0] + slow * 0.07 * w);
      b.swing(J.spine2, J.thighL, q);
      for (let e = 0; e < 2; e++) this.heel[e] = w * (0.16 + 0.26 * Math.max(0, Math.sin(this.beat * 0.5 + e * Math.PI)));
    } else this.heel.fill(0);
    if (this.show > 0.02) {
      const m = this.hand === 0 ? 1 : -1, k = this.show;
      b.shift(0, JOINTS, (fx * 0.2 + sx * m * 0.34) * k, -clamp(b.p[1] - KNEELS * b.scale, 0, 0.2) * k, (fz * 0.2 + sz * m * 0.34) * k);
      qaxis(q, 0, sx, 0, sz, 0.12 * k);
      b.swing(J.spine1, J.thighL, q);
      qaxis(q, 0, 0, 1, 0, -m * 0.8 * k);
      b.swing(J.spine2, J.thighL, q);
    }
    if (this.reel > 0.01) {
      const k = this.reel, [x, z] = this.from;
      b.shift(0, JOINTS, x * 0.05 * k, -0.02 * k, z * 0.05 * k);
      qaxis(q, 0, z, 0, -x, 0.34 * k);
      b.swing(J.spine1, J.thighL, q);
      qaxis(q, 0, 0, 1, 0, this.hurt * 0.55 * k);
      b.swing(J.spine2, J.thighL, q);
    }
    for (let k = 0; k < 2; k++) { const y = 1.386 / RECOVERS, j = this.rockVel[k] + this.rock[k] * y, e = Math.exp(-y * dt); this.rock[k] = e * (this.rock[k] + j * dt); this.rockVel[k] = e * (this.rockVel[k] - j * y * dt); }
    const far = hypot(this.rock[0], this.rock[1]);
    if (far > 0.003) b.shift(0, JOINTS, this.rock[0], -1.2 * far, this.rock[1]);
    const { jolt } = this;
    if (Math.abs(jolt[0]) + Math.abs(jolt[1]) + Math.abs(jolt[2]) > 0.004) { qexp(q, 0, jolt[0], jolt[1], jolt[2]); b.swing(J.spine1, J.thighL, q); }
  }

  head(b: Body) {
    const { jolt } = this;
    if (Math.abs(jolt[3]) + Math.abs(jolt[5]) < 0.004) return;
    qexp(q, 0, jolt[3], 0, jolt[5]);
    b.swing(J.neck, J.clavL, q);
  }

  /** Open hands up in front: the raider's reach and poke, a defender's hang wide and low like a net. */
  hands(b: Body, p: PlayerView, theta: number) {
    this.ward(b, p, theta);
    if (this.show > 0.02) this.counter(b, theta);
    if (this.reel > 0.02) this.fling(b, theta);
  }

  /** The arm that does not show the touch drives back against the lunge. */
  private counter(b: Body, theta: number) {
    const e = 1 - this.hand, a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, fx = Math.sin(theta), fz = Math.cos(theta), s = b.arm, k = this.show * 0.9;
    b.limb(a, lerp(b.p[h], b.p[a * 3] + (-fx * 0.5 + fz * m * 0.35) * s, k), lerp(b.p[h + 1], b.p[a * 3 + 1] - 0.45 * s, k), lerp(b.p[h + 2], b.p[a * 3 + 2] + (-fz * 0.5 - fx * m * 0.35) * s, k), -fx, 0, -fz, 0.5 * k, 0.97);
  }

  /** The arm that was hit whips back, the other flies up in front. */
  private fling(b: Body, theta: number) {
    const fx = Math.sin(theta), fz = Math.cos(theta), lx = fz, lz = -fx, s = b.arm, k = this.reel;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, hit = m === this.hurt, on = hit ? -0.4 : 0.12, up = hit ? -0.2 : 0.1, wide = hit ? 0.6 : 0.72;
      b.limb(a, lerp(b.p[h], b.p[a * 3] + (fx * on + lx * m * wide) * s, k), lerp(b.p[h + 1], b.p[a * 3 + 1] + up * s, k), lerp(b.p[h + 2], b.p[a * 3 + 2] + (fz * on + lz * m * wide) * s, k), lx * m * 0.5 - fx * 0.5, -0.8, lz * m * 0.5 - fz * 0.5, 0.5 * k, 0.97);
    }
  }

  private ward(b: Body, p: PlayerView, theta: number) {
    const w = this.guard;
    if (w < 0.02) return;
    const fx = Math.sin(theta), fz = Math.cos(theta), lx = fz, lz = -fx, s = b.arm, { own } = this;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, live = 0.5 + 0.5 * Math.sin(this.beat * 0.5 + e * 2.2 + this.phase * 5), shake = Math.sin(this.beat * 1.7 + e * 1.9) * 0.018;
      const shown = e === this.hand ? this.show : 0, poke = this.stab[e] * (1 - this.show), out = p.raider ? 0.5 + 0.12 * live + poke * 0.36 : own.out + 0.21 * live + poke * 0.2, wide = p.raider ? 0.22 - poke * 0.12 : own.wide + 0.16 * live;
      const drop = p.raider ? 0.2 + 0.1 * live - poke * 0.16 : own.drop - 0.2 * live - poke * 0.12 - (e === (this.phase < 0.5 ? 0 : 1) ? own.skew : -own.skew) - 0.2 * this.brace;
      const far = lerp(out, 0.8, shown), aside = lerp(wide, 0.5, shown), low = lerp(drop, 0.08, shown);
      const x = b.p[a * 3] + (fx * far + lx * m * aside) * s, y = b.p[a * 3 + 1] - (low + shake) * s, z = b.p[a * 3 + 2] + (fz * far + lz * m * aside) * s, k = w * lerp(0.62 + 0.3 * poke, 1, shown);
      b.limb(a, lerp(b.p[h], x, k), lerp(b.p[h + 1], y, k), lerp(b.p[h + 2], z, k), lx * m * 0.8 - fx * 0.3, -0.8, lz * m * 0.8 - fz * 0.3, 0.45 * w, 0.97);
      qrot(v, 0, b.g, (a + 2) * 4, m, 0, 0);
      qbetween(q, 0, v[0], v[1], v[2], fx + lx * m * 0.15, 0.55, fz + lz * m * 0.15);
      qlog(v, 0, q, 0);
      qexp(q, 0, v[0] * 0.55 * w, v[1] * 0.55 * w, v[2] * 0.55 * w);
      b.swing(a + 2, a + 3, q);
    }
  }
}
