import { COURT, headingOf } from '../contract.ts';
import type { Act, Limb, PlayerView, RaidView, Skeleton } from '../contract.ts';
import { Body } from './body.ts';
import type { Hand } from './body.ts';
import { DIMS, GROUPS, J, JOINTS, PARENT } from './db.ts';
import type { Clip, Match, MotionDb } from './db.ts';
import { Flesh } from './flesh.ts';
import { concede, dare, gesture, GESTURES } from './gesture.ts';
import type { Links } from './links.ts';
import { Nerve } from './nerve.ts';
import { STAND } from './pile.ts';
import type { Role } from './pile.ts';
import { clamp, damp, len2, len3, lerp, qaxis, qbetween, qdiv, qexp, qexpv, qlog, qmix, qmul, qnorm, qrot, qset, Random, smooth, wrap } from './math.ts';

const FPS = 30;
const RUN = 6.3;
/** How much better another take must fit before the one that is playing is cut short. */
const STAY = 0.62;
/** A jump in the speed of a held man, in m/s, that is a heave and not a drift. */
const HEAVE = 0.5;
const LYING: ReadonlySet<Act> = new Set(['blown', 'down', 'rise', 'pinned']);
/** Acts whose arms may whip. */
const QUICK: ReadonlySet<Act> = new Set(['strike', 'feint', 'blown', 'tackle']);
const STANDING: ReadonlySet<Act> = new Set(['move', 'windup', 'celebrate', 'dejected', 'ready', 'touched', 'feint', 'strike', 'dodge', 'stagger', 'whiff']);

const q0 = new Float64Array(4);
const q1 = new Float64Array(4);
const q2 = new Float64Array(4);
const v0 = new Float64Array(3);
const v1 = new Float64Array(3);
const out2 = new Float64Array(2);
const match: Match = { frame: -1, mirror: 0, cost: 0 };
const query = new Float32Array(DIMS);
const bias = new Float32Array(GROUPS.length);
const upRot = new Float64Array(JOINTS * 4);
const upHips = new Float64Array(3);
const oldRot = new Float64Array(JOINTS * 4);
const oldHips = new Float64Array(3);
const grip = new Float64Array(6);

/** The same spring on `n` values from `at`. */
const springs = (x: Float64Array, v: Float64Array, at: number, n: number, halflife: number, dt: number) => {
  const y = (2 * 0.6931) / halflife, e = Math.exp(-y * dt);
  for (let i = at; i < at + n; i++) {
    const j = v[i] + x[i] * y;
    x[i] = e * (x[i] + j * dt);
    v[i] = e * (v[i] - j * y * dt);
  }
};

const spring = (x: Float64Array, v: Float64Array, i: number, halflife: number, dt: number) => {
  const y = (2 * 0.6931) / halflife, j = v[i] + x[i] * y, e = Math.exp(-y * dt);
  x[i] = e * (x[i] + j * dt);
  v[i] = e * (v[i] - j * y * dt);
};

const put = (i: number, x: number, y: number, z: number) => { grip[i * 3] = x; grip[i * 3 + 1] = Math.max(0.05, y); grip[i * 3 + 2] = z; };

/** Which knock-downs suit a shove and a full throw; lower is likelier. */
const BLOWN = [{ flat: 0.2, stumble: 0, roll: 0.4 }, { flat: 0.5, stumble: 1.8, roll: 0.5 }] as const;
/** Height of a knocked-out body: thrown low and hard, it meets the mat, skips once and is down when the simulation says so. */
const flight = (s: number, span: number) => {
  const at = landing(span), top = Math.min(0.36, 0.06 + span * span * 0.36);
  if (s < at) { const u = s / at; return top * 4 * u * (1 - u); }
  const u = (s - at) / (1 - at + 1e-6);
  return at < 1 ? top * 0.42 * 4 * u * (1 - u) : 0;
};
/** Frame of the stumble at which the legs give out. */
const FALLING = 54;
/** Share of a flight after which the body first meets the mat. */
const landing = (span: number) => (span > 0.62 ? 0.58 : 1);

/** Pose searches left in this frame; the rest wait their turn. */
export const budget = { searches: 0 };

export class Actor {
  readonly body: Body;
  readonly index: number;
  private readonly db: MotionDb;
  private readonly rng: Random;
  private readonly seed: number;

  act: Act = 'ready';
  private actTime = 1e9;
  private fresh = true;
  clip: Clip;
  mirror = 0;
  /** Frames into the clip. */
  time = 0;
  private overlay: Clip;
  private overlayTime = 0;
  private overlayMirror = 0;
  private overlayWeight = 0;
  private overlayGoal = 0;
  private readonly used: Float32Array;
  private uses = 1;

  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;
  private ax = 0;
  private az = 0;
  private theta = 0;
  private turn = 0;
  facing = 0;
  private facingFree = 0;
  private searchIn = 0;
  private rate = 1;
  private stride = 1;
  private skew = 0;

  private readonly want = new Float64Array(JOINTS * 4);
  private readonly wantHips = new Float64Array(3);
  readonly now = new Float64Array(JOINTS * 4);
  readonly nowHips = new Float64Array(3);
  private readonly before = new Float64Array(JOINTS * 4);
  private readonly beforeHips = new Float64Array(3);
  private beforeDt = 0;
  private readonly offRot = new Float64Array(JOINTS * 3);
  private readonly offRotVel = new Float64Array(JOINTS * 3);
  private readonly offHips = new Float64Array(3);
  private readonly offHipsVel = new Float64Array(3);
  private halflife = 0.1;

  private readonly locked = new Uint8Array(2);
  private readonly barred = new Uint8Array(2);
  /** Planted feet that the leg can no longer reach. */
  private readonly strained = new Uint8Array(2);
  private readonly lock = new Float64Array(4);
  /** Where the clip alone had the feet last frame. */
  private readonly bare = new Float64Array(4);
  private readonly slip = new Float64Array(6);
  private readonly slipVel = new Float64Array(6);
  private readonly foot = new Float64Array(6);
  private readonly footOlder = new Float64Array(6);
  private readonly footBefore = new Float64Array(6);
  private readonly step = new Float64Array(2);

  /** Everyone on the mat, by index. */
  private troupe: readonly Actor[] = [];

  readonly nerve: Nerve;
  readonly flesh: Flesh;
  /** This holder's grip in the pile, and his place round the raider as an angle in the court plane. */
  role: Role | null = null;
  /** The man he has hold of, or -1. */
  holds = -1;
  ring = 0;
  private readonly press = new Float64Array(2);
  /** How far a held hand draws him toward his partner. */
  readonly tug = new Float64Array(2);
  /** How far the body stands from where the simulation has it: a planted hand or foot, or a place in the pile, outranks the root. */
  private driftX = 0;
  private driftZ = 0;
  private strayX = 0;
  private strayZ = 0;
  private rootX = 0;
  private rootZ = 0;
  private prop = -1;
  private readonly anchor = new Float64Array(2);
  /** Where the eyes are, when `gazing`. */
  readonly gaze = new Float32Array(3);
  gazing = false;

  private leanX = 0;
  private leanZ = 0;
  private coil = 0;
  /** The limb that is striking, which stays the one the act began with if the simulation only changes sides. */
  get limb(): Limb { return this.strikeFoot ? (this.strikeSide ? 'footR' : 'footL') : this.strikeSide ? 'handR' : 'handL'; }

  private lookYaw = 0;
  private lookPitch = 0;
  private lookPower = 0.92;
  private lookAt = -1;
  private lookFor = 0;
  private lookWeight = 1;
  private breathing = 0;
  private clock = 0;
  /** This athlete's flow of time against everyone's: a phantom step runs at full speed while the rest crawl. */
  private haste = 1;
  /** Seconds this athlete lived through in the last update. */
  tick = 0;

  private strikePart = -1;
  private readonly strikePoint = new Float64Array(3);
  private strikeWeight = 0;
  private strikeFrozen = 0;
  private strikeSide = 0;
  private strikeFoot = false;
  private readonly holdWeight = new Float64Array(2);
  private holdSide = 1;
  private readonly hands: [Hand, Hand] = [{ curl: 0.4, spread: 0.3, thumb: 0.2 }, { curl: 0.4, spread: 0.3, thumb: 0.2 }];

  constructor(db: MotionDb, skel: Skeleton, index: number, seed: number) {
    this.db = db;
    this.index = index;
    this.body = new Body(db, skel);
    this.rng = new Random(index + 11 + seed * 131);
    this.seed = this.rng.next();
    this.nerve = new Nerve(this.rng, this.seed);
    this.flesh = new Flesh(this.body.scale);
    this.used = new Float32Array(db.clips.length);
    this.clip = db.byAct.get('ready')![0];
    this.overlay = this.clip;
    this.breathing = this.rng.next() * 6;
    this.mirror = this.rng.next() < 0.5 ? 1 : 0;
    this.time = this.rng.next() * 100;
  }

  private clips(act: string) { return this.db.byAct.get(act) ?? []; }

  private pick(act: string, score: (c: Clip, mirror: number) => number): Clip {
    let best = Infinity, clip = this.clip, side = 0;
    for (const c of this.clips(act)) for (let m = 0; m < 2; m++) {
      const recent = this.used[c.id] ? 1.6 / (1 + (this.uses - this.used[c.id]) * 0.8) : 0;
      const s = score(c, m) + recent + this.rng.next() * 0.5;
      if (s < best) { best = s; clip = c; side = m; }
    }
    this.used[clip.id] = this.uses++;
    this.mirror = side;
    return clip;
  }

  private play(clip: Clip, time: number, halflife: number) {
    this.clip = clip;
    this.time = time;
    this.halflife = halflife;
    this.fresh = true;
  }

  private bearing(p: PlayerView) { return Math.atan2(p.dirX, p.dirZ); }

  update(raid: RaidView, p: PlayerView, others: readonly Actor[], links: Links, leader: number, shared: number) {
    this.troupe = others;
    this.gripping.fill(0);
    const gone = p.actTime - this.actTime, dt = p.act === this.act && p.actTime > 0 && gone >= 0 && gone < 0.1 ? gone : shared * this.haste;
    this.tick = dt;
    if (shared > 1e-4 && p.act === this.act && gone > 0) this.haste = clamp(dt / shared, 0.02, 30);
    const rootTheta = Math.PI / 2 - p.yaw;
    const jumped = len2(p.x - this.rootX, p.z - this.rootZ) > 1.5 || this.actTime === 1e9;
    this.rootX = p.x; this.rootZ = p.z;
    if (jumped) this.driftX = this.driftZ = 0;
    this.clock += dt;
    if (jumped) { this.vx = p.vx; this.vz = p.vz; this.theta = rootTheta; this.facing = rootTheta; this.locked.fill(0); this.slip.fill(0); this.slipVel.fill(0); }
    if (dt > 1e-5) {
      const k = damp(0.035, dt);
      this.ax += ((p.vx - this.vx) / dt - this.ax) * k;
      this.az += ((p.vz - this.vz) / dt - this.az) * k;
      this.turn += (wrap(rootTheta - this.theta) / dt - this.turn) * damp(0.05, dt);
    }
    if (p.act === 'struggle' && this.act === 'struggle') {
      const jx = p.vx - this.vx, jz = p.vz - this.vz, jerk = len2(jx, jz);
      if (jerk > HEAVE) this.nerve.hit(jx / jerk, jz / jerk, 1.6, false);
    }
    this.vx = p.vx; this.vz = p.vz; this.theta = rootTheta;

    const changed = p.act !== this.act || p.actTime < this.actTime - 0.03 || (p.act === 'strike' && this.strikeFoot !== p.limb.startsWith('foot') && this.strikeWeight < 0.3);
    const was = this.act;
    if (changed || jumped) {
      this.act = p.act;
      this.switched = this.reseat = true;
      this.enter(raid, p, others, was);
    }
    this.actTime = p.actTime;
    this.settleRoot(p, others, dt);
    const watched = p.raider || leader < 0 ? undefined : others[leader].nerve;
    this.nerve.update(raid, p, watched, dt, len2(p.vx, p.vz));
    this.frights(raid, p, dt);
    this.advance(raid, p, dt);

    this.db.sample(this.clip, this.time, this.mirror, this.want, this.wantHips);
    this.blendOverlay(dt);
    this.toWorld();
    this.inertialise(dt, jumped);
    this.solve(raid, p, others, links, dt, jumped, shared);
  }

  /** Where the body stands: the simulated root, plus what the pile or a planted limb asks for. */
  private settleRoot(p: PlayerView, others: readonly Actor[], dt: number) {
    const r = p.act === 'hold' && this.holds >= 0 ? others[this.holds] : undefined;
    if (r && this.role) {
      const far = STAND[this.role] * (this.body.scale + r.body.scale) * 0.5, k = damp(p.actTime < 0.3 ? 0.03 : 0.05, dt);
      const tx = r.x + Math.cos(this.ring) * far + this.press[0], tz = r.z + Math.sin(this.ring) * far + this.press[1];
      this.driftX += (tx - p.x - this.driftX) * k; this.driftZ += (tz - p.z - this.driftZ) * k;
      this.theta = Math.atan2(r.x - p.x - this.driftX, r.z - p.z - this.driftZ);
    } else {
      const w = this.nerve.weight, side = this.nerve.aside * w, on = this.nerve.ahead * w, s = Math.sin(this.theta), c = Math.cos(this.theta);
      const dx = this.press[0] + this.tug[0] + c * side + s * on - this.driftX, dz = this.press[1] + this.tug[1] - s * side + c * on - this.driftZ, l = len2(dx, dz), fromX = this.driftX, fromZ = this.driftZ;
      if (l > 1e-6 && !(LYING.has(p.act) && this.prop >= 0)) {
        const k = Math.min(1, ((p.act === 'blown' ? 5 : 0.35 + 0.4 * len2(p.vx, p.vz) + l + w * Math.min(1, l * 9) + 5 * len2(this.press[0], this.press[1])) * dt) / l);
        this.driftX += dx * k; this.driftZ += dz * k;
      }
      if (dt > 1e-4) { const f = damp(0.03, dt); this.strayX += ((this.driftX - fromX) / dt - this.strayX) * f; this.strayZ += ((this.driftZ - fromZ) / dt - this.strayZ) * f; }
    }
    this.x = p.x + this.driftX; this.z = p.z + this.driftZ;
  }

  /** Blows, bumps and near misses that reach this body in this frame. */
  private frights(raid: RaidView, p: PlayerView, dt: number) {
    if (dt <= 0 || !p.onMat || raid.phase !== 'raid') return;
    for (const o of raid.players) {
      if (o.id === p.id || !o.onMat) continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = len2(dx, dz) || 1;
      if (d > 2.4) continue;
      const fresh = o.actTime < dt * 1.5, foe = o.side !== p.side;
      if (foe && (o.act === 'strike' || o.act === 'feint') && o.actTime >= Math.max(0.06, o.actHit) && o.actTime - dt < Math.max(0.06, o.actHit) && p.act === 'move') this.nerve.hit(dx / d, dz / d, 1.5 * smooth(d, 2.4, 0.9), true);
      else if (foe && o.act === 'whiff' && fresh && p.act !== 'struggle') this.nerve.hit(dx / d, dz / d, 1.6 * smooth(d, 2.2, 0.7), true);
      else if (o.act === 'hold' && (p.act === 'struggle' || p.act === 'pinned') && fresh) this.nerve.hit(o.dirX, o.dirZ, 2.4, false);
      else if (d < 0.75 && p.act === 'move') {
        const close = ((o.vx - p.vx) * dx + (o.vz - p.vz) * dz) / d;
        if (close > 1.2) this.nerve.hit(dx / d, dz / d, Math.min(1.2, close * 0.25) * dt * 12, false);
      }
    }
  }

  private enter(raid: RaidView, p: PlayerView, others: readonly Actor[], was: Act) {
    this.overlayGoal = 0;
    this.strikePart = -1;
    this.strikeFrozen = 0;
    const speed = len2(p.vx, p.vz);
    const target = p.target >= 0 && p.target < others.length ? p.target : -1;
    this.facingFree = 0;
    switch (p.act) {
      case 'move':
        this.searchIn = 0;
        this.halflife = 0.1;
        break;
      case 'ready': {
        const c = this.pick('ready', () => 0);
        this.play(c, this.rng.range(0, c.n * 0.7), 0.15);
        break;
      }
      case 'touched':
        this.searchIn = 0;
        this.halflife = 0.12;
        break;
      case 'windup': {
        const side = this.mirror, c = this.pick(p.act, () => 0);
        this.overlay = c; this.overlayMirror = this.mirror; this.overlayTime = Math.max(0, c.hit - 8);
        this.overlayGoal = 1;
        if (speed < 0.6) this.play(c, Math.max(0, c.hit - 9), 0.07); else { this.mirror = side; this.searchIn = 0; }
        break;
      }
      case 'strike': this.enterStrike(raid, p, target); break;
      case 'feint':
        this.enterStrike(raid, p, -1);
        this.strikePart = -1;
        this.nerve.fake(wrap(this.bearing(p) - this.theta) >= 0 ? 1 : -1);
        break;
      case 'dodge': {
        const a = wrap(this.bearing(p) - this.theta);
        const c = this.pick('dodge', (k, m) => Math.abs(wrap(a - (m ? -k.dir : k.dir))) * 1.6);
        const own = this.mirror ? -c.dir : c.dir;
        this.facing = this.theta + clamp(wrap(a - own), -0.9, 0.9);
        this.facingFree = 1;
        this.play(c, Math.max(0, c.hit - 7), 0.06);
        break;
      }
      case 'leap': {
        this.heading(p, 0);
        const c = this.pick('leap', () => 0);
        this.play(c, Math.max(0, c.hit - 9), 0.06);
        break;
      }
      case 'slide': {
        this.heading(p, 0);
        const c = this.pick('slide', () => 0);
        this.play(c, 2, 0.06);
        break;
      }
      case 'tackle': {
        const c = this.pick('tackle', (k) => (k.style === p.tackle ? 0 : 50));
        this.heading(p, 0);
        this.play(c, Math.max(0, c.hit - 6), 0.05);
        break;
      }
      case 'whiff': {
        const style = p.tackle === 'ankle' ? 'low' : p.tackle === 'block' ? 'high' : p.tackle === 'thigh' ? 'low' : 'mid';
        const last = this.clip;
        const c = this.pick('whiff', (k) => (k.take === last.take ? -3 : k.style === style ? 0 : 2.5));
        this.heading(p, 0);
        this.play(c, c.take === last.take ? Math.min(4, c.hit) : Math.max(0, c.hit - 9), 0.09);
        break;
      }
      case 'hold': {
        const style = this.role ?? 'waist';
        const c = this.pick('hold', (k) => (k.style === style ? 0 : 50));
        this.play(c, this.rng.range(0, c.n * 0.5), 0.09);
        this.holdSide = this.rng.next() < 0.5 ? -1 : 1;
        break;
      }
      case 'struggle': {
        const c = this.pick('struggle', () => 0);
        this.play(c, this.rng.range(0, c.n * 0.4), 0.09);
        break;
      }
      case 'blown': {
        this.fall(p, others);
        break;
      }
      case 'stagger': {
        const a = wrap((len2(p.dirX, p.dirZ) > 0.1 ? this.bearing(p) : Math.atan2(p.vx, p.vz)) - this.theta);
        const c = this.pick('stagger', (k, m) => Math.abs(wrap(a - (m ? -k.dir : k.dir))));
        this.play(c, Math.max(0, c.hit - 4), 0.05);
        break;
      }
      case 'down':
        if (was === 'blown') { this.facingFree = 1; break; }
        if (this.body.p[1] > 0.55 * this.body.scale) this.fall(p, others); else this.lie('down', this.supine());
        break;
      case 'rise': this.lie('rise', this.supine()); break;
      case 'pinned': this.lie('pinned', false); break;
      default: {
        if (p.act === 'dejected' && speed > 0.3) { this.searchIn = 0; break; }
        const mate = p.act === 'celebrate' && !p.raider && raid.players.some((o) => o.id !== p.id && o.side === p.side && o.onMat && o.act === 'celebrate' && len2(o.x - p.x, o.z - p.z) < 1.7);
        const c = this.pick(p.act, (k) => (k.style === 'five' ? (mate ? -1 : 9) : k.style === 'twirl' && p.raider ? -0.6 : 0));
        this.play(c, c.loop ? this.rng.range(0, c.n * 0.6) : 0, 0.18);
      }
    }
  }

  private enterStrike(raid: RaidView, p: PlayerView, target: number) {
    this.strikeSide = p.limb.endsWith('L') ? 0 : 1;
    this.strikeFoot = p.limb.startsWith('foot');
    const t = target >= 0 ? raid.players[target] : undefined;
    const gap = t ? len2(t.x - p.x, t.z - p.z) : 1.6;
    const bearing = t ? Math.atan2(t.x - p.x, t.z - p.z) : len2(p.dirX, p.dirZ) > 0.1 ? this.bearing(p) : this.theta;
    const behind = Math.abs(wrap(bearing - this.theta)) > 1.4;
    const low = t !== undefined && (t.act === 'whiff' || t.act === 'down' || t.act === 'rise');
    const c = this.pick('strike', (k, m) => {
      const limb = m ? (k.limb.endsWith('L') ? `${k.limb.slice(0, -1)}R` : `${k.limb.slice(0, -1)}L`) : k.limb, st = k.style;
      let s = limb === p.limb ? 0 : 50;
      if (low !== st.startsWith('low')) s += low ? 1.2 : 0.4;
      if (behind !== (st === 'turn')) s += behind ? 0.8 : 1.2;
      if (gap > 1.3 && !st.startsWith('lunge')) s += this.strikeFoot ? 0 : 0.7;
      return s;
    });
    this.facingFree = 1;
    this.play(c, Math.max(0, c.hit - 8), 0.07);
    this.strikePart = 0;
    this.strikeJoint = -1;
    this.strikeOn = target;
  }

  /** Goes down the way he is thrown or, thrown nowhere, the way he moves. */
  private fall(p: PlayerView, others: readonly Actor[]) {
    const power = clamp((p.actSpan - 0.4) / 0.6, 0, 1), like = BLOWN[power > 0.45 ? 1 : 0], thrown = len2(p.dirX, p.dirZ) > 0.1 && p.act === 'blown', speed = len2(p.vx, p.vz);
    const c = this.pick('blown', (k) => (p.act === 'down' && k.style === 'stumble' ? 5 : like[k.style as keyof typeof like]) + (others.some((o) => o !== this && o.clip === k) ? 3 : 0));
    const x = thrown ? p.dirX : p.vx, z = thrown ? p.dirZ : p.vz;
    this.facing = thrown || speed > 0.5 ? Math.atan2(x, z) - (this.mirror ? -c.dir : c.dir) : this.theta;
    this.facingFree = 1;
    this.play(c, 1, p.act === 'down' ? 0.09 : 0.045);
    if (thrown) this.nerve.hit(x, z, 1.6, false);
  }

  private heading(p: PlayerView, own: number) {
    this.facingFree = 1;
    this.facing = len2(p.dirX, p.dirZ) > 0.1 ? this.bearing(p) - own : this.theta;
  }

  private supine() {
    qrot(v0, 0, this.body.g, J.chest * 4, 0, 0, 1);
    return v0[1] > 0;
  }

  /** Starts a floor clip along the line the body already lies on. */
  private lie(act: string, supine: boolean) {
    const g = this.body.p;
    const along = Math.atan2(g[J.head * 3] - g[0], g[J.head * 3 + 2] - g[2]);
    const c = this.pick(act, (k) => (k.lie === (supine ? 'supine' : 'prone') ? 0 : 20));
    this.facing = along - (this.mirror ? -c.axis : c.axis);
    this.facingFree = 1;
    this.play(c, 0, act === 'rise' ? 0.1 : 0.14);
  }

  private locomotion(p: PlayerView, dt: number, sad: boolean) {
    const db = this.db, s = Math.sin(this.theta), c = Math.cos(this.theta);
    const vx = p.vx + this.strayX, vz = p.vz + this.strayZ, lvx = vx * c - vz * s, lvz = vx * s + vz * c, speed = len2(lvx, lvz);
    const lax = this.ax * c - this.az * s, laz = this.ax * s + this.az * c;
    this.searchIn -= dt;
    const inLoco = this.clip.act === 'loco';
    const frame = this.clip.at + Math.min(this.clip.n - 1, Math.round(this.time));
    const m = this.mirror ? -1 : 1;
    let cx = inLoco ? db.vel[frame * 3] * m : 0, cz = inLoco ? db.vel[frame * 3 + 1] : 0;
    const off = len2(cx * this.rate * this.stride - lvx, cz * this.rate * this.stride - lvz);
    if (inLoco && off > 1.4 + speed * 0.12) this.searchIn = Math.min(this.searchIn, 0.03);
    if (!inLoco || (this.searchIn <= 0 && budget.searches > 0) || this.time > this.clip.n - 4) {
      budget.searches--;
      this.searchIn = lerp(0.5, 0.2, smooth(speed, 0.3, 1.5)) + this.rng.next() * 0.12;
      const limit = Math.min(1, 5.3 / Math.max(0.1, speed));
      const boost = speed > 2.2 && Math.abs(Math.atan2(lvx, lvz)) > 0.9 ? 2.6 / speed : 1;
      const scale = Math.min(limit, boost < 1 ? boost * 1.15 : 1);
      for (let h = 0; h < 3; h++) {
        const t = h === 0 ? 0.2 : h === 1 ? 0.4 : 0.667, k = 0.11, g = k * (t - k * (1 - Math.exp(-t / k)));
        let px = lvx * t + lax * g * 0.8, pz = lvz * t + laz * g * 0.8;
        const far = len2(px, pz), cap = 6.9 * t;
        if (far > cap) { px *= cap / far; pz *= cap / far; }
        const a = this.turn * 0.16 * (1 - Math.exp(-t / 0.16));
        query[h * 2] = px * scale; query[h * 2 + 1] = pz * scale;
        query[6 + h * 2] = Math.sin(a); query[7 + h * 2] = Math.cos(a);
      }
      const hx = this.x, hz = this.z, b = this.body;
      for (let e = 0; e < 2; e++) {
        const o = e * 3, fx = this.foot[o] - hx, fz = this.foot[o + 2] - hz;
        query[12 + o] = (fx * c - fz * s) / b.legScale; query[13 + o] = this.foot[o + 1]; query[14 + o] = (fx * s + fz * c) / b.legScale;
        const d = this.beforeDt > 1e-4 ? 1 / this.beforeDt : 0;
        const wx = clamp((this.foot[o] - this.footBefore[o]) * d, -9, 9), wz = clamp((this.foot[o + 2] - this.footBefore[o + 2]) * d, -9, 9);
        query[18 + o] = wx * c - wz * s; query[19 + o] = clamp((this.foot[o + 1] - this.footBefore[o + 1]) * d, -4, 4); query[20 + o] = wx * s + wz * c;
      }
      const easy = p.act === 'touched', tense = easy ? 0 : Math.max(this.nerve.tension, p.raider ? 0.2 : 0.4 + p.intent * 0.5);
      query[24] = lerp(sad || easy ? 0.95 : lerp(0.86, 0.7, tense), 0.86, smooth(speed, 1.8, 5));
      query[25] = sad || easy ? 0.1 : lerp(lerp(0.36, 0.58, tense), 0.42, smooth(speed, 1.8, 5));
      for (let d = 0; d < DIMS; d++) query[d] *= db.scale[d];
      if (sad) { bias.fill(Infinity); bias[6] = 0; } else {
        bias[0] = speed < 1.2 ? 1.2 : 0; bias[1] = 0; bias[2] = p.raider ? 0.35 : -0.6; bias[3] = speed < 0.5 ? -0.5 : 0;
        bias[4] = p.raider ? 0.3 : 0; bias[5] = p.raider ? 0 : 0.5; bias[6] = Infinity;
        const t = this.nerve.tension * (1 - smooth(speed, 2, 4));
        bias[9] = p.raider ? 0.7 : -0.8 * (1 - smooth(speed, 1.6, 2.6));
        bias[7] = p.raider ? 0.6 - 2.6 * t : 0.6 - 1.2 * t; bias[8] = p.raider ? 0.6 - 1.5 * t : 1 - 0.9 * t; bias[3] += t * 1.2;
      }
      const stay = inLoco && this.time < this.clip.n - 6 ? db.cost(frame, this.mirror, query, bias) : Infinity;
      db.search(query, bias, match, Math.min(1e9, stay * STAY - 0.3));
      if (match.frame >= 0) {
        const next = db.clips[db.clipOf[match.frame]], t = match.frame - next.at;
        if (!(next === this.clip && match.mirror === this.mirror && Math.abs(t - this.time) < 5)) {
          const hl = inLoco ? 0.085 : this.halflife;
          this.play(next, t, hl);
          this.mirror = match.mirror;
        }
      }
      const f = this.clip.at + Math.min(this.clip.n - 1, Math.round(this.time)), q = this.mirror ? -1 : 1;
      cx = db.vel[f * 3] * q; cz = db.vel[f * 3 + 1];
    }
    const cs = len2(cx, cz), live = smooth(Math.min(cs, speed), 0.2, 0.7);
    const w = cs > 0.15 ? speed / cs : 1;
    const rate = lerp(1, clamp(Math.pow(w, 0.55), 0.7, 1.55), live), stride = lerp(1, clamp(w / rate, 0.5, 1.65), live);
    const skew = clamp(wrap(Math.atan2(lvx, lvz) - Math.atan2(cx, cz)), -0.75, 0.75) * live;
    const k = this.fresh && !inLoco ? 1 : damp(0.045, dt);
    this.rate += (rate - this.rate) * k; this.stride += (stride - this.stride) * k; this.skew += (skew - this.skew) * k;
    this.time += dt * FPS * this.rate * (0.98 + this.seed * 0.04);
    if (this.time > this.clip.n - 1) this.time = this.clip.n - 1.01;
    this.facing = this.theta;
  }

  private advance(raid: RaidView, p: PlayerView, dt: number) {
    const c = this.clip, t = p.actTime, speed = len2(p.vx, p.vz);
    switch (p.act) {
      case 'move': case 'touched': this.locomotion(p, dt, false); return;
      case 'windup':
        if (speed > 0.6 || this.clip.act === 'loco') { this.locomotion(p, dt, false); this.overlayTime = Math.min(this.overlay.n - 2, this.overlayTime + dt * FPS); return; }
        this.settle(dt); this.cycle(dt, 1); this.overlayTime = this.time; return;
      case 'dejected':
        if (speed > 0.3 || this.clip.act === 'loco') { this.locomotion(p, dt, true); return; }
        this.settle(dt); this.cycle(dt); return;
      case 'strike': {
        this.settle(dt);
        const hit = Math.max(p.actHit, 0.07);
        if (t < hit) this.until(t, dt, c.hit, hit, 3);
        else if (t < hit + 0.05) this.time += clamp(c.hit + 1.2 - this.time, 0, 1) * dt * 14;
        else this.until(t, dt, c.n - 2, Math.max(p.actSpan, hit + 0.2), 1.5);
        const target = p.target >= 0 ? raid.players[p.target] : undefined;
        const aim = target && this.strikeFrozen <= 0 ? Math.atan2(target.x - p.x, target.z - p.z) : len2(p.dirX, p.dirZ) > 0.1 && t > p.actHit ? this.bearing(p) : this.theta;
        this.facing += clamp(wrap(aim - this.facing) * damp(0.025, dt), -24 * dt, 24 * dt);
        return;
      }
      case 'feint': {
        this.settle(dt);
        const hit = Math.max(p.actHit, 0.12);
        if (t < hit) this.until(t, dt, c.hit - 1, hit, 3); else this.time = Math.max(c.hit - 9, 0, this.time - dt * FPS * (this.strikeFoot ? 1.05 : 1.7));
        this.facing += clamp(wrap((t < hit && len2(p.dirX, p.dirZ) > 0.1 ? this.bearing(p) : this.theta) - this.facing) * damp(0.04, dt), -12 * dt, 12 * dt);
        return;
      }
      case 'dodge': this.settle(dt); this.until(t, dt, c.n - 1, p.actSpan * 1.25); this.facing += wrap(this.theta - this.facing) * smooth(t / p.actSpan, 0.4, 1) * damp(0.08, dt); return;
      case 'leap': this.settle(dt); if (t < p.actSpan * 0.5) this.until(t, dt, c.hit, p.actSpan * 0.5); else this.until(t, dt, c.n - 1, p.actSpan * 1.08); return;
      case 'slide': {
        this.settle(dt);
        if (t < p.actSpan * 0.3) this.until(t, dt, c.hit, p.actSpan * 0.3, 2.8); else if (t < p.actSpan * 0.6) this.time += dt * 9; else this.until(t, dt, c.n - 1, p.actSpan * 1.05, 2.6);
        return;
      }
      case 'tackle': this.settle(dt); if (t < p.actSpan * 0.7) this.until(t, dt, c.hit, p.actSpan * 0.7, 2.6); else this.time = Math.min(Math.max(this.time, Math.min(c.n - 1, c.hit + 2)), this.time + dt * FPS * 0.8); return;
      case 'whiff': case 'stagger': this.settle(dt); this.until(t, dt, c.n - 1, Math.max(p.actSpan, 0.2), 2.2); this.turnHome(t, p.actSpan, dt); return;
      case 'rise': this.settle(dt); this.until(t, dt, c.n - 1, p.actSpan * 0.97, 3.2); this.turnHome(t, p.actSpan, dt); return;
      case 'blown': {
        const first = p.actSpan * landing(p.actSpan);
        if (c.style === 'stumble') { const k = damp(0.03, dt); this.rate += (1.7 - this.rate) * k; this.stride += (clamp(speed / 3.6, 0.8, 1.65) - this.stride) * k; } else this.settle(dt);
        if (c.style === 'stumble') {
          if (this.time < FALLING) {
            this.until(t, dt, FALLING - 24, p.actSpan * 0.6, 2.6);
            if (t > p.actSpan * 0.6) this.play(c, FALLING, 0.09);
          } else this.time = Math.min(c.n - 1.05, this.time + dt * FPS * 1.7);
          return;
        }
        if (t < first) { this.until(t, dt, c.hit, first, 3.2); } else this.until(t, dt, c.n - 1.05, Math.max(p.actSpan, first + 0.35), 1.7);
        return;
      }
      case 'down':
        this.settle(dt);
        if (c.act !== 'blown') this.cycle(dt, 0.7);
        else if (this.time < c.hit) this.time += dt * FPS * 1.6;
        else if (this.time < c.n - 1.1) this.time = Math.min(c.n - 1.05, this.time + dt * FPS * 1.25);
        else this.lie('down', this.supine());
        return;
      case 'hold': case 'struggle': {
        const v = speed;
        this.stride += (clamp(v / 0.8, 0.7, 1.4) - this.stride) * damp(0.05, dt); this.rate = 1; this.skew -= this.skew * damp(0.05, dt);
        this.cycle(dt, clamp((p.act === 'struggle' ? 1 : 0.75) + v * 0.6, 0.75, 1.9));
        this.facing = this.theta;
        return;
      }
      default: this.settle(dt); this.cycle(dt); if (!LYING.has(p.act)) this.facing = this.theta;
    }
  }

  private settle(dt: number) {
    const k = damp(0.05, dt);
    this.rate += (1 - this.rate) * k; this.stride += (1 - this.stride) * k; this.skew -= this.skew * k;
  }

  /** Plays toward `frame` so as to be there at `at`, no faster than `fast` times life. */
  private until(t: number, dt: number, frame: number, at: number, fast = 3.4) {
    this.time += clamp((frame - this.time) / Math.max(at - t + dt, 1e-3), 0, FPS * fast) * dt;
  }

  private cycle(dt: number, rate = 1) {
    const c = this.clip;
    this.time += dt * FPS * rate;
    if (this.time < c.n - 1.05) return;
    if (c.loop && c.n - c.hit > 9) this.play(c, Math.min(c.n - 2, c.hit + this.rng.range(0, (c.n - c.hit) * 0.3)), 0.16); else this.time = c.n - 1.05;
  }

  private turnHome(t: number, span: number, dt: number) {
    if (span > 0 && t > span * 0.45) this.facing += wrap(this.theta - this.facing) * damp(span * 0.14, dt);
  }

  private blendOverlay(dt: number) {
    this.overlayWeight += (this.overlayGoal - this.overlayWeight) * damp(0.055, dt);
    if (this.overlayWeight < 0.01 || this.overlay === this.clip) return;
    this.db.sample(this.overlay, this.overlayTime, this.overlayMirror, upRot, upHips);
    const w = this.overlayWeight * 0.85;
    for (let j = 1; j <= J.handR; j++) qmix(this.want, j * 4, this.want, j * 4, upRot, j * 4, w);
  }

  /** From the clip's root frame to world axes about the player's position. */
  private toWorld() {
    if (!this.facingFree) this.facing = this.theta;
    const h = this.wantHips, s = Math.sin(this.facing), c = Math.cos(this.facing), k = this.body.legScale;
    const x = h[0] * k, z = h[2] * k;
    h[0] = x * c + z * s; h[2] = z * c - x * s;
    h[1] = this.body.hipHeight(this.act === 'blown' ? Math.min(h[1], lerp(1, 0.74, smooth(this.actTime, 0.02, 0.16))) : h[1]);
    qaxis(q0, 0, 0, 1, 0, this.facing);
    qmul(this.want, 0, q0, 0, this.want, 0);
  }

  private inertialise(dt: number, jumped: boolean) {
    const { now, want, nowHips, wantHips, offRot, offRotVel, offHips, offHipsVel, before, beforeHips } = this;
    if (jumped) {
      offRot.fill(0); offRotVel.fill(0); offHips.fill(0); offHipsVel.fill(0);
      before.set(want); beforeHips.set(wantHips); now.set(want); nowHips.set(wantHips);
      this.fresh = false;
      this.beforeDt = 0;
    }
    if (this.fresh) {
      this.fresh = false;
      const clip = this.clip, back = 0.5;
      this.db.sample(clip, Math.max(0, this.time - back), this.mirror, oldRot, oldHips);
      this.db.sample(clip, Math.max(0, this.time - back) + back, this.mirror, upRot, upHips);
      const cd = (FPS / back) * this.rate, pd = this.beforeDt > 1e-4 ? 1 / this.beforeDt : 0;
      for (let j = 0; j < JOINTS; j++) {
        const o = j * 4, r = j * 3;
        qset(q0, 0, -want[o], -want[o + 1], -want[o + 2], want[o + 3]);
        qmul(q1, 0, now, o, q0, 0);
        qlog(offRot, r, q1, 0);
        qset(q0, 0, -before[o], -before[o + 1], -before[o + 2], before[o + 3]);
        qmul(q1, 0, now, o, q0, 0);
        qlog(v0, 0, q1, 0);
        const px = v0[0] * pd, py = v0[1] * pd, pz = v0[2] * pd;
        qset(q0, 0, -oldRot[o], -oldRot[o + 1], -oldRot[o + 2], oldRot[o + 3]);
        qmul(q1, 0, upRot, o, q0, 0);
        qlog(v0, 0, q1, 0);
        const cap = 14;
        offRotVel[r] = clamp(px - v0[0] * cd, -cap, cap); offRotVel[r + 1] = clamp(py - v0[1] * cd, -cap, cap); offRotVel[r + 2] = clamp(pz - v0[2] * cd, -cap, cap);
        if (j === 0) { offRotVel[0] *= 0.5; offRotVel[1] *= 0.5; offRotVel[2] *= 0.5; }
      }
      for (let k = 0; k < 3; k++) {
        offHips[k] = nowHips[k] - wantHips[k];
        const cv = k === 1 ? (upHips[1] - oldHips[1]) * cd : 0;
        offHipsVel[k] = clamp((nowHips[k] - beforeHips[k]) * pd - cv, -3, 3);
      }
    }
    before.set(now); beforeHips.set(nowHips);
    if (dt > 1e-5) this.beforeDt = dt;
    springs(offRot, offRotVel, 0, 3, this.halflife * 1.2, dt); springs(offRot, offRotVel, 3, 9, this.halflife * 1.1, dt); springs(offRot, offRotVel, 12, JOINTS * 3 - 12, this.halflife, dt);
    for (let j = 0; j < JOINTS; j++) {
      const o = j * 4;
      qexpv(q0, 0, offRot, j * 3);
      qmul(now, o, q0, 0, want, o);
      qnorm(now, o);
    }
    for (let e = 0; e < 2; e++) {
      const c = (J.calfL + e * 4) * 4, a = (J.foreArmL + e * 4) * 4;
      const knee = clamp(wrap(2 * Math.atan2(now[c], now[c + 3])), 0.04, 2.6);
      qset(now, c, Math.sin(knee / 2), 0, 0, Math.cos(knee / 2));
      const m = e === 0 ? -1 : 1, bend = wrap(2 * Math.atan2(now[a + 1], now[a + 3])) * m, fix = clamp(bend, 0.04, 2.6) - bend;
      if (fix !== 0) { qaxis(q0, 0, 0, 1, 0, fix * m); qmul(now, a, q0, 0, now, a); }
    }
    springs(offHips, offHipsVel, 0, 3, this.halflife * 1.2, dt);
    for (let k = 0; k < 3; k++) { nowHips[k] = wantHips[k] + offHips[k]; }
  }

  private planted(side: number) {
    const f = this.db.contact[this.clip.at + Math.min(this.clip.n - 1, Math.round(this.time))];
    return (f >> (this.mirror ? 1 - side : side)) & 1;
  }

  private solve(raid: RaidView, p: PlayerView, others: readonly Actor[], links: Links, dt: number, jumped: boolean, shared: number) {
    const b = this.body, act = p.act, lying = LYING.has(act), speed = len2(p.vx, p.vz);
    b.roll = jumped ? 9 : 0.06 + dt * 24;
    const holding = act === 'hold' && this.holds >= 0;
    const reel = act === 'blown' && this.clip.style === 'stumble';
    const grounded = (!lying || act === 'rise' || reel) && act !== 'leap' && !(act === 'whiff' && this.clip.style === 'low') && !(act === 'tackle' && p.tackle === 'ankle') && !(act === 'hold' && this.role === 'ankle');

    const coilGoal = act === 'windup' ? 1.9 : act === 'dodge' ? 1.1 : act === 'move' ? p.intent * 0.5 * (p.raider ? 0 : 1) + (p.raider ? 0.12 : 0.15) * (1 - smooth(speed, 2, 5)) : 0;
    this.coil += (coilGoal - this.coil) * damp(act === 'windup' ? 0.04 : 0.06, dt);

    const lk = damp(0.05, dt), free = grounded && !holding && act !== 'struggle' ? 1 : 0;
    const run = speed / RUN;
    let gx = clamp(this.ax * 0.011, -0.3, 0.3) * free, gz = clamp(this.az * 0.011, -0.3, 0.3) * free;
    if (act === 'move' && speed > 2) { gx += (p.vx / RUN) * 0.09 * run; gz += (p.vz / RUN) * 0.09 * run; }
    this.leanX += (gx - this.leanX) * lk; this.leanZ += (gz - this.leanZ) * lk;

    let hx = this.x + this.nowHips[0], hy = this.nowHips[1], hz = this.z + this.nowHips[2];
    const lean = len2(this.leanX, this.leanZ);
    b.fk(this.now, hx, hy, hz);
    this.lean(p, dt, jumped);

    const kicking = (act === 'strike' || act === 'feint') && this.strikeFoot, reachT = kicking ? smooth(p.actTime, 0, Math.max(0.12, p.actHit * 0.8)) * (1 - smooth(p.actTime, p.actHit + 0.12, Math.max(p.actHit + 0.3, p.actSpan))) : 0;
    this.squat += (reachT - this.squat) * damp(0.03, dt);
    const drop = (this.coil * 0.11 * (this.clip.act === 'loco' ? 1 : 0.9) + (this.strikeFoot ? 0 : 0.1 * this.strikeWeight) + 0.26 * this.squat) * b.scale;
    if (lean > 1e-4 || drop > 1e-4) {
      qaxis(q0, 0, this.leanZ / (lean || 1), 0, -this.leanX / (lean || 1), lean);
      for (let j = 0; j < J.thighL; j++) {
        qrot(v0, 0, q0, 0, b.p[j * 3] - this.x, b.p[j * 3 + 1], b.p[j * 3 + 2] - this.z);
        b.p[j * 3] = this.x + v0[0]; b.p[j * 3 + 1] = v0[1] - drop; b.p[j * 3 + 2] = this.z + v0[2];
        qmul(b.g, j * 4, q0, 0, b.g, j * 4);
      }
      for (let e = 0; e < 2; e++) {
        const t = J.thighL + e * 4;
        qrot(v0, 0, b.g, 0, b.off[t * 3], b.off[t * 3 + 1], b.off[t * 3 + 2]);
        const dx = b.p[0] + v0[0] - b.p[t * 3], dy = b.p[1] + v0[1] - b.p[t * 3 + 1], dz = b.p[2] + v0[2] - b.p[t * 3 + 2];
        b.p[t * 3] += dx; b.p[t * 3 + 1] += dy; b.p[t * 3 + 2] += dz;
      }
    }

    if (this.coil > 0.02) {
      qrot(v0, 0, b.g, 0, 1, 0, 0);
      const f = len2(v0[0], v0[2]) || 1;
      qaxis(q0, 0, v0[0] / f, 0, v0[2] / f, this.coil * (this.clip.act === 'loco' ? 0.28 : 0.12));
      b.swing(J.spine1, J.thighL, q0);
    }
    const idle = act === 'ready' ? 1 : 0;
    this.sway += (idle - this.sway) * damp(0.12, dt);
    if (this.sway > 0.02) {
      const side = Math.sin(this.clock * 4.1 + this.seed * 9) * 0.03 * this.sway;
      b.shift(0, JOINTS, Math.cos(this.theta) * side, -0.012 * this.sway, -Math.sin(this.theta) * side);
    }
    this.tempt(raid, p, others, dt);
    this.nerve.body(b, p, this.theta, dt);
    this.breathe(p, dt);
    if (this.squat > 0.01) {
      qaxis(q0, 0, Math.cos(this.facing), 0, -Math.sin(this.facing), 0.3 * this.squat);
      b.swing(J.spine1, J.thighL, q0);
    }
    this.teeter(p, dt);
    if (act === 'slide') this.stoop(p);
    if (act === 'blown') this.trail(p);
    this.wrestleWeight += ((act === 'struggle' ? 1 : 0) - this.wrestleWeight) * damp(0.06, dt);
    if (this.wrestleWeight > 0.02) this.strain();
    this.buckle(raid, p, dt);

    this.feet(p, dt, jumped, grounded);
    this.reach(raid, p, others, dt);
    if (p.raider) this.bonusStep(raid, p, dt);
    if (holding) { this.clinch(raid, others, dt); this.crowd(raid, others); } else { this.gripLeg = -1; this.gripCross = null; this.holdWeight[0] *= 1 - damp(0.05, dt); this.holdWeight[1] *= 1 - damp(0.05, dt); }
    this.legs(grounded);
    if (!lying) this.look(raid, p, others, dt); else this.gazing = false;
    if (!lying) { this.nerve.head(b); this.nerve.hands(b, p, this.theta); }
    if (act === 'feint') this.sham(p);
    if (act === 'touched') { concede(b, p, this.hands, this.mirror); this.posing = true; }
    if (this.daring > 0.02) dare(b, this.clock + this.seed * 3, this.daring, this.facing);
    links.reach(this);
    if ((act === 'celebrate' || act === 'dejected') && GESTURES.has(this.clip.style)) this.perform(raid, p);
    if (holding || this.holdWeight[0] > 0.02) this.grips(others);
    if (holding) this.duckIn(others[this.holds].flesh);
    this.strikeArm();
    if (this.wrestleWeight > 0.02) this.wrestle(raid, others, dt);
    this.echo(dt, jumped);
    if (!grounded || lying || act === 'hold') this.floor();
    this.clear(act);
    b.temper(clamp(shared * 60, 1, 3), act === 'strike' ? 1.7 : QUICK.has(act) ? 1 : 0.62, jumped);
    if (grounded) this.stand();
    if (holding) this.ease(others[this.holds].flesh);
    if (lying || !grounded) for (let e = 0; e < 2; e++) for (let k = 0; k < 3; k++) this.foot[e * 3 + k] = b.p[(J.toeL + e * 4) * 3 + k];
    this.flesh.wrap(b);
    if (!holding) this.jostle(raid, p, others);
    if (!this.posing) this.fingers(p, dt);
    this.posing = false;

    const chant = p.raider && raid.phase === 'raid' ? 0.05 + 0.13 * Math.max(0, Math.sin(this.clock * 21)) * (0.6 + 0.4 * Math.sin(this.clock * 7)) : 0.02 + 0.03 * (1 - p.stamina);
    const roar = act === 'celebrate' && this.clip.style === 'roar' ? 0.42 * smooth(p.actTime, 1.8, 2.1) * (1 - smooth(p.actTime, 3.7, 4.2)) : act === 'struggle' ? 0.2 : 0;
    b.write(this.hands, Math.max(chant, roar));
  }

  /** Puts a planted foot back on its spot after the joints above it have been held to their pace. */
  private stand() {
    const b = this.body;
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, a = t + 2, k = (t + 3) * 3, o = e * 3, { foot } = this;
      const off = Math.abs(b.p[k] - foot[o]) + Math.abs(b.p[k + 1] - foot[o + 1]) + Math.abs(b.p[k + 2] - foot[o + 2]);
      if (!this.locked[e] || off < 0.004 || off > 0.14) continue;
      qrot(v0, 0, b.g, a * 4, b.off[k], b.off[k + 1], b.off[k + 2]);
      const x = v0[0], y = v0[1], z = v0[2];
      b.limb(t, foot[o] - x, foot[o + 1] - y, foot[o + 2] - z, 0, 0, 0, 0);
      b.p[k] = b.p[a * 3] + x; b.p[k + 1] = b.p[a * 3 + 1] + y; b.p[k + 2] = b.p[a * 3 + 2] + z;
    }
  }

  private posing = false;

  private perform(raid: RaidView, p: PlayerView) {
    let x = Math.sin(this.theta), z = Math.cos(this.theta), near = Infinity;
    for (const o of raid.players) {
      const dx = o.x - p.x, dz = o.z - p.z, d = len2(dx, dz);
      if (o.id === p.id || o.side !== p.side || !o.onMat || o.act !== p.act || d >= near || d < 0.3) continue;
      near = d; x = dx / d; z = dz / d;
    }
    gesture(this.body, this.clip.style, p, this.hands, this.mirror, x, z, near < 1.7 ? near : 0);
    this.posing = true;
  }

  /** Keeps whatever limb is on the mat where it is and lets the body move over it. */
  private lean(p: PlayerView, dt: number, jumped: boolean) {
    const b = this.body, on = p.act === 'rise' || p.act === 'pinned' || p.act === 'down';
    if (!on || jumped) { this.prop = -1; return; }
    let low = Infinity, pick = -1;
    for (let i = 0; i < PROPS.length; i++) {
      const [j, r] = PROPS[i], h = b.p[j * 3 + 1] - r * b.scale - (i === this.prop ? 0.045 : 0);
      if (h < low) { low = h; pick = i; }
    }
    if (low > 0.05) { this.prop = -1; return; }
    const o = PROPS[pick][0] * 3;
    if (pick === this.prop) {
      const { anchor } = this;
      anchor[0] += p.vx * dt; anchor[1] += p.vz * dt;
      const dx = anchor[0] - b.p[o], dz = anchor[1] - b.p[o + 2], l = len2(dx, dz) || 1, k = Math.min(1, (4 * dt) / l);
      this.driftX += dx * k; this.driftZ += dz * k; this.x += dx * k; this.z += dz * k;
      b.shift(0, JOINTS, dx * k, 0, dz * k);
      const far = len2(this.driftX, this.driftZ);
      if (far > 0.8) { this.driftX *= 0.8 / far; this.driftZ *= 0.8 / far; }
    }
    this.prop = pick;
    this.anchor[0] = b.p[o]; this.anchor[1] = b.p[o + 2];
  }

  /** Arms stay out of the ribs and head, thighs out of each other. */
  private clear(act: Act) {
    const b = this.body;
    this.flesh.wrap(b);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, el = (a + 1) * 3, h = (a + 2) * 3;
      for (let n = 0; n < 3; n++) {
        const mx = (b.p[el] + b.p[h]) / 2, my = (b.p[el + 1] + b.p[h + 1]) / 2, mz = (b.p[el + 2] + b.p[h + 2]) / 2;
        const d = this.flesh.sink(b.p[el], b.p[el + 1], b.p[el + 2], 0.053 * b.scale, v0);
        if (d > 0.004) this.nudge(a, a + 1, d);
        const f = this.flesh.sink(mx, my, mz, 0.05 * b.scale, v0, !this.posing);
        if (f > 0.004) this.nudge(a, a + 1, f);
        const k = this.flesh.sink(b.p[h], b.p[h + 1], b.p[h + 2], 0.048 * b.scale, v0, !this.posing);
        if (k > 0.004) this.nudge(a + 1, a + 2, k);
      }
      const s = a * 3, x = b.p[h] - b.p[s], y = b.p[h + 1] - b.p[s + 1], z = b.p[h + 2] - b.p[s + 2], l = len3(x, y, z) || 1, least = b.arm * 0.27;
      if (l < least) b.limb(a, b.p[s] + (x / l) * least, b.p[s + 1] + (y / l) * least, b.p[s + 2] + (z / l) * least, 0, 0, 0, 0);
    }
    if (act === 'strike' && this.strikeFoot) return;
    const kl = J.calfL * 3, kr = J.calfR * 3, tl = J.thighL * 3, tr = J.thighR * 3;
    let deep = 0;
    for (let i = 1; i <= 3; i++) {
      const t = i / 3, d = len3(lerp(b.p[tl], b.p[kl], t) - lerp(b.p[tr], b.p[kr], t), lerp(b.p[tl + 1], b.p[kl + 1], t) - lerp(b.p[tr + 1], b.p[kr + 1], t), lerp(b.p[tl + 2], b.p[kl + 2], t) - lerp(b.p[tr + 2], b.p[kr + 2], t));
      deep = Math.max(deep, (0.15 * b.scale - d) / t);
    }
    if (deep < 0.006) return;
    qrot(v1, 0, b.g, 0, 1, 0, 0);
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, m = e === 0 ? 1 : -1, f = (t + 2) * 3, x = b.p[(t + 1) * 3] - b.p[t * 3], y = b.p[(t + 1) * 3 + 1] - b.p[t * 3 + 1], z = b.p[(t + 1) * 3 + 2] - b.p[t * 3 + 2];
      const fx = b.p[f], fy = b.p[f + 1], fz = b.p[f + 2], push = Math.min(deep, 0.16) * 0.55 * m;
      qbetween(q1, 0, x, y, z, x + v1[0] * push, y + v1[1] * push, z + v1[2] * push);
      b.swing(t, t + 4, q1);
      b.limb(t, fx, fy, fz, 0, 0, 0, 0);
      const k = t + 3, a = t + 2;
      qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
      b.p[k * 3] = b.p[a * 3] + v0[0]; b.p[k * 3 + 1] = b.p[a * 3 + 1] + v0[1]; b.p[k * 3 + 2] = b.p[a * 3 + 2] + v0[2];
    }
  }

  /** Palms that have been carried into the other man come back out to his skin. */
  private ease(o: Flesh) {
    const b = this.body;
    for (let e = 0; e < 2; e++) for (let n = 0; n < 2; n++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = (e === 0 ? 0.07 : -0.07) * b.scale;
      qrot(v1, 0, b.g, (a + 2) * 4, m, 0, 0);
      const d = o.sink(b.p[h] + v1[0], b.p[h + 1] + v1[1], b.p[h + 2] + v1[2], 0.02 * b.scale, v0);
      if (d < 0.015) break;
      b.limb(a, b.p[h] + v0[0] * d, b.p[h + 1] + v0[1] * d, b.p[h + 2] + v0[2] * d, 0, 0, 0, 0);
    }
  }

  /** A holder's head goes beside the other man, not into him. */
  private duckIn(o: Flesh) {
    const b = this.body, h = J.head * 3, r = 0.1 * b.scale;
    for (let n = 0; n < 2; n++) {
      const d = o.sink(b.p[h], b.p[h + 1] + 0.03, b.p[h + 2], r, v0);
      if (d < 0.005) return;
      const j = n === 0 ? J.spine2 : J.neck, c = j * 3, x = b.p[h] - b.p[c], y = b.p[h + 1] - b.p[c + 1], z = b.p[h + 2] - b.p[c + 2], k = Math.min(d, 0.2);
      qbetween(q1, 0, x, y, z, x + v0[0] * k, y + v0[1] * k, z + v0[2] * k);
      b.swing(j, n === 0 ? J.thighL : J.clavL, q1);
    }
  }

  /** Swings joint `j` so that the joint `end` it carries moves `d` along v0. */
  private nudge(j: number, end: number, d: number) {
    const b = this.body, x = b.p[end * 3] - b.p[j * 3], y = b.p[end * 3 + 1] - b.p[j * 3 + 1], z = b.p[end * 3 + 2] - b.p[j * 3 + 2], k = Math.min(d, 0.2) * 1.1;
    qbetween(q1, 0, x, y, z, x + v0[0] * k, y + v0[1] * k, z + v0[2] * k);
    const a = j - ((j - J.upperArmL) % 4);
    b.swing(j, a + 3, q1);
  }

  /** Finds out how far this holder must give way to the raider and to those who had hold of him first. */
  private crowd(raid: RaidView, others: readonly Actor[]) {
    const b = this.body;
    out2.fill(0);
    this.flesh.wrap(b);
    this.flesh.press(others[this.holds].flesh, out2, 0.03);
    for (let i = 0; i < this.index; i++) {
      const o = raid.players[i];
      if (o.act === 'hold') this.flesh.press(others[i].flesh, out2, 0.03);
    }
    this.press[0] = this.press[0] * 0.985 + out2[0] * 0.35; this.press[1] = this.press[1] * 0.985 + out2[1] * 0.35;
    const l = len2(this.press[0], this.press[1]);
    if (l > 0.45) { this.press[0] *= 0.45 / l; this.press[1] *= 0.45 / l; }
    const x = out2[0] * 0.75, z = out2[1] * 0.75;
    b.shift(0, JOINTS, x, 0, z);
    this.carryFeet(x, z);
  }

  /** Men on their feet who run into each other give way by the depth of the flesh. */
  private jostle(raid: RaidView, p: PlayerView, others: readonly Actor[]) {
    out2.fill(0);
    const thrown = p.act === 'blown' && p.actTime > 0.05;
    if (p.onMat && (thrown || STANDING.has(p.act))) for (let i = 0; i < raid.players.length && i < others.length; i++) {
      const o = raid.players[i];
      if (i === this.index || !o.onMat || o.act === 'hold' || (thrown ? !o.raider : o.act === 'blown') || len2(o.x - p.x, o.z - p.z) > 1) continue;
      this.flesh.press(others[i].flesh, out2, 0.015);
    }
    this.press[0] = this.press[0] * 0.96 + out2[0] * (thrown ? 0.5 : 0.42); this.press[1] = this.press[1] * 0.96 + out2[1] * (thrown ? 0.5 : 0.42);
    const l = len2(this.press[0], this.press[1]), most = thrown ? 0.5 : 0.48;
    if (l > most) { this.press[0] *= most / l; this.press[1] *= most / l; }
  }

  private brink = 0;

  /** A raider on the brink of a side line sways over it with his arms out for balance. */
  private teeter(p: PlayerView, dt: number) {
    const b = this.body, near = p.raider && p.act === 'move' ? smooth(COURT.halfWidth - Math.abs(p.z), 0.42, 0.12) * (1 - smooth(len2(p.vx, p.vz), 0.6, 1.8)) : 0;
    this.brink += (near - this.brink) * damp(0.08, dt);
    const t = this.brink;
    if (t < 0.02) return;
    const wave = this.clock * 13;
    qaxis(q0, 0, Math.sign(p.z), 0, 0, t * (0.26 + 0.1 * Math.sin(wave * 0.6)));
    b.swing(J.spine1, J.thighL, q0);
    for (let e = 0; e < 2; e++) {
      qaxis(q0, 0, Math.sin(this.theta), 0, Math.cos(this.theta), (e === 0 ? 1 : -1) * t * (0.75 + 0.35 * Math.sin(wave + e * 2.1)));
      b.swing(J.upperArmL + e * 4, J.upperArmL + e * 4 + 3, q0);
    }
  }

  /** Dubki: down until the head passes below a pair of joined hands. */
  private stoop(p: PlayerView) {
    const b = this.body, t = p.actTime / Math.max(0.1, p.actSpan), w = smooth(t, 0, 0.28) * (1 - smooth(t, 0.7, 1.02)), over = (b.p[J.head * 3 + 1] - 0.56 * b.headRest) * w;
    if (over < 0.005) return;
    const sink = Math.min(over * 0.55, Math.max(0, b.p[1] - 0.5 * b.scale));
    b.shift(0, JOINTS, 0, -sink, 0);
    qrot(v0, 0, b.g, J.chest * 4, 0, 1, 0);
    const flat = len2(v0[0], v0[2]), pitch = Math.atan2(flat, v0[1]), bend = clamp((over - sink) * 2.4, 0, Math.max(0, 1.5 - pitch));
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), bend);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), -bend * 0.6);
    b.swing(J.neck, J.clavL, q0);
  }

  /** Hand in hand with a team mate: the wrist goes to the shared point and the other fist closes over it. */
  clasp(mate: number, x: number, y: number, z: number, w: number) {
    const b = this.body, at = this.troupe[mate], dx = at.x - this.x, dz = at.z - this.z, l = len2(dx, dz) || 1, e = dx * Math.cos(this.facing) - dz * Math.sin(this.facing) > 0 ? 0 : 1, a = J.upperArmL + e * 4, h = (a + 2) * 3;
    const sx = x - b.p[a * 3], sy = y - b.p[a * 3 + 1], sz = z - b.p[a * 3 + 2], short = len3(sx, sy, sz) - b.arm * 0.97;
    if (short > 0) {
      const o = J.spine1 * 3, lx = b.p[a * 3] - b.p[o], ly = b.p[a * 3 + 1] - b.p[o + 1], lz = b.p[a * 3 + 2] - b.p[o + 2], k = (Math.min(short * 1.3, 0.4) * w) / len3(sx, sy, sz);
      qbetween(q0, 0, lx, ly, lz, lx + sx * k, ly + sy * k, lz + sz * k);
      b.swing(J.spine1, J.thighL, q0);
    }
    const gx = x - (dx / l) * 0.06 * b.scale, gz = z - (dz / l) * 0.06 * b.scale;
    b.limb(a, lerp(b.p[h], gx, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], gz, w), dx / l, -0.9, dz / l, 0.6 * w, 0.995);
    qrot(v0, 0, b.g, (a + 2) * 4, e === 0 ? 1 : -1, 0, 0);
    qbetween(q0, 0, v0[0], v0[1], v0[2], lerp(v0[0], dx / l, w), lerp(v0[1], -0.1, w), lerp(v0[2], dz / l, w));
    b.swing(a + 2, a + 3, q0);
    this.gripping[e] = Math.max(this.gripping[e], w);
  }
  private readonly gripping = new Float64Array(2);

  private daring = 0;
  private dareSide = 0;

  /** The corner nearest the raider leaves a foot out for him and claps. */
  private tempt(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    let on = 0;
    const { baiting } = p as PlayerView & { readonly baiting?: boolean }, corner = baiting ?? (raid.play === 'bait' && (p.role === 'cornerL' || p.role === 'cornerR'));
    if (corner && p.act === 'move' && p.onMat) for (const o of raid.players) if (o.raider && o.side !== p.side && o.z * p.z > 0 && len2(o.x - p.x, o.z - p.z) < 4.4) {
      on = 1;
      if (this.daring < 0.05) this.dareSide = (others[o.id].x - this.x) * Math.cos(this.facing) - (others[o.id].z - this.z) * Math.sin(this.facing) > 0 ? 0 : 1;
    }
    this.daring += (on - this.daring) * damp(on ? 0.12 : 0.06, dt);
  }

  /** The reach that stops short. */
  private sham(p: PlayerView) {
    const hit = Math.max(p.actHit, 0.12), w = smooth(p.actTime, hit * 0.35, hit) * (1 - smooth(p.actTime, hit + 0.02, hit + 0.16));
    if (w < 0.01) return;
    const b = this.body, s = Math.sin(this.facing), c = Math.cos(this.facing);
    if (this.strikeFoot) return;
    const a = J.upperArmL + this.strikeSide * 4, h = (a + 2) * 3, far = b.arm * 0.74;
    qaxis(q0, 0, c, 0, -s, 0.2 * w);
    b.swing(J.spine1, J.thighL, q0);
    b.limb(a, lerp(b.p[h], b.p[a * 3] + s * far, w), lerp(b.p[h + 1], b.p[a * 3 + 1] - 0.12 * b.scale, w), lerp(b.p[h + 2], b.p[a * 3 + 2] + c * far, w), 0, -1, 0, 0.3 * w, 0.97);
  }

  /** How far he is down on the standing leg while the other flicks out. */
  private squat = 0;

  private bonusTime = 9;
  private bonusHad = false;
  private bonusLead = 0;
  private readonly bonusAt = new Float64Array(2);

  /** One foot down past the bonus line while the other is in the air. */
  private bonusStep(raid: RaidView, p: PlayerView, dt: number) {
    const b = this.body, { foot } = this, way = headingOf(raid), deep = p.x * way - COURT.bonus, had = raid.bonusTaken;
    this.bonusTime += dt;
    if (raid.bonusOn && p.act === 'move' && this.bonusTime > 1 && ((had && !this.bonusHad && deep < 0.5) || (!had && p.vx * way > 0.4 && deep > -0.42 && deep < 0.3))) {
      this.bonusTime = 0;
      this.bonusLead = (foot[0] - foot[3]) * way > 0 ? 0 : 1;
      this.bonusAt[0] = (COURT.bonus + 0.11) * way; this.bonusAt[1] = this.z + (foot[this.bonusLead * 3 + 2] - this.z) * 0.6 + p.vz * 0.12;
    }
    this.bonusHad = had;
    const t = this.bonusTime, w = smooth(t, 0, 0.14) * (1 - smooth(t, 0.46, 0.68));
    if (w < 0.01) return;
    const l = this.bonusLead * 3, k = (1 - this.bonusLead) * 3, far = len2(this.bonusAt[0] - b.p[0], this.bonusAt[1] - b.p[2]);
    if (len2(far, b.p[1] - b.ankle) > b.leg * 0.98) this.bonusTime = Math.max(this.bonusTime, 0.46);
    foot[l] = lerp(foot[l], this.bonusAt[0], w); foot[l + 2] = lerp(foot[l + 2], this.bonusAt[1], w); foot[l + 1] = lerp(foot[l + 1], b.toe, w) + 0.4 * w * (1 - w);
    foot[k] = lerp(foot[k], b.p[0] - way * 0.42 * b.scale, w); foot[k + 2] = lerp(foot[k + 2], b.p[2] + (foot[k + 2] - b.p[2]) * 1.2, w); foot[k + 1] = lerp(foot[k + 1], b.toe + 0.3 * b.scale, w);
    this.locked[0] = this.locked[1] = 0;
    this.reseat = true;
    qaxis(q0, 0, 0, 0, 1, way * 0.16 * w);
    b.swing(J.spine1, J.thighL, q0);
  }

  private breathe(p: PlayerView, dt: number) {
    const b = this.body, tired = 1 - p.stamina;
    this.breathing += dt * (2.2 + tired * 4.5 + (p.raider ? 1.2 : 0));
    const a = Math.sin(this.breathing) * (0.014 + tired * 0.03);
    qrot(v0, 0, b.g, J.chest * 4, 1, 0, 0);
    let shake = 0;
    if (p.act === 'struggle' || p.act === 'hold') shake = Math.sin(this.clock * 61 + this.seed * 20) * 0.012;
    qaxis(q0, 0, v0[0], v0[1], v0[2], -a + shake);
    b.swing(J.spine2, J.thighL, q0);
    if (shake) for (let j = J.upperArmL as number; j <= J.upperArmR; j += 4) { qaxis(q0, 0, v0[2], v0[0], v0[1], shake * 1.7); b.swing(j, j + 3, q0); }
  }

  private beaten = 0;
  /** How far the feet have sunk with it, which the mat does not allow. */
  private sunk = 0;

  /** The tighter they have him, the lower he goes, and they go down with him. A heave brings him up again. */
  private buckle(raid: RaidView, p: PlayerView, dt: number) {
    const goal = p.act === 'struggle' ? 0.27 * smooth(1 - raid.struggle, 0.3, 1) : p.act === 'hold' && this.role !== 'ankle' ? 0.06 * smooth(1 - raid.struggle, 0.4, 1) : 0;
    this.beaten += (goal - this.beaten) * damp(0.1, dt);
    this.sunk = 0;
    if (this.beaten < 0.004) return;
    const b = this.body;
    this.sunk = Math.min(this.beaten * b.scale, Math.max(0, b.p[1] - 0.42 * b.scale));
    b.shift(0, JOINTS, 0, -this.sunk, 0);
    qaxis(q0, 0, Math.cos(this.facing), 0, -Math.sin(this.facing), this.beaten * (p.act === 'struggle' ? 2.4 : 0.9));
    b.swing(J.spine1, J.thighL, q0);
  }

  /** Turns the trunk toward the way out and heaves. */
  private strain() {
    const b = this.body, w = this.wrestleWeight;
    qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
    const heave = Math.sin(this.clock * 5.1 + this.seed * 6), off = clamp(wrap(this.theta - Math.atan2(v0[0], v0[2])), -1.2, 1.2);
    qaxis(q0, 0, 0, 1, 0, (off * 0.7 + 0.24 * Math.sin(this.clock * 3.7 + this.seed * 9)) * w);
    b.swing(J.spine1, J.thighL, q0);
    qaxis(q0, 0, Math.cos(this.theta), 0, -Math.sin(this.theta), (0.16 + 0.13 * heave) * w);
    b.swing(J.spine1, J.thighL, q0);
  }
  private wrestleWeight = 0;
  private sit = 0;
  private sway = 0;
  private pushSide = 0;
  private pushTurn = 0;
  private readonly pushWeight = new Float64Array(2);

  /** One hand shoves the nearest holder off, the other claws for the line. */
  private wrestle(raid: RaidView, others: readonly Actor[], dt: number) {
    const b = this.body, fx = Math.sin(this.theta), fz = Math.cos(this.theta), lx = fz, lz = -fx;
    let near = Infinity, grabber = -1;
    for (let i = 0; i < raid.players.length && i < others.length; i++) {
      const o = raid.players[i];
      if (o.act !== 'hold') continue;
      const d = Math.abs(others[i].body.p[J.chest * 3 + 1] - b.p[J.chest * 3 + 1]) + (o.tackle === 'ankle' ? 2 : 0) + ((i * 0.37 + Math.floor(this.clock * 0.9) * 0.61) % 1) * 0.5;
      if (d < near) { near = d; grabber = i; }
    }
    this.pushTurn -= dt;
    const o = grabber >= 0 ? others[grabber].body.p : b.p;
    if (this.pushTurn <= 0 && grabber >= 0) {
      const side = (o[J.chest * 3] - b.p[J.chest * 3]) * lx + (o[J.chest * 3 + 2] - b.p[J.chest * 3 + 2]) * lz;
      if (Math.abs(side) > 0.12) this.pushSide = side > 0 ? 0 : 1;
      this.pushTurn = 1.1;
    }
    const low = grabber >= 0 && raid.players[grabber].tackle === 'ankle';
    const home = -headingOf(raid), line = smooth(-this.x * home, 1.7, 0.7) * this.wrestleWeight, lead = 1 - this.pushSide;
    if (line > 0.01) {
      qaxis(q0, 0, 0, 0, 1, -home * 0.5 * line);
      b.swing(J.spine1, J.thighL, q0);
    }
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3, m = e === 0 ? 1 : -1, push = this.pushWeight;
      push[e] += ((e === this.pushSide && grabber >= 0 && !low ? 1 : 0) - push[e]) * damp(0.09, dt);
      const beat = Math.sin(this.clock * 7.3 + e * 2.4 + this.seed * 5), out = b.arm * (0.72 + 0.2 * beat);
      const cx = b.p[a * 3] + fx * out + lx * m * 0.08, cy = b.p[a * 3 + 1] + b.arm * (0.02 - 0.2 * beat), cz = b.p[a * 3 + 2] + fz * out + lz * m * 0.08;
      const s = J.chest * 3, gx = b.p[0] - o[s], gz = b.p[2] - o[s + 2], gl = len2(gx, gz) || 1;
      const k = push[e], y = lerp(cy, o[s + 1] + 0.06 + 0.03 * beat, k);
      let x = lerp(cx, o[s] + (gx / gl) * 0.1, k), z = lerp(cz, o[s + 2] + (gz / gl) * 0.1, k);
      const ox = x - b.p[s], oz = z - b.p[s + 2], ol = len2(ox, oz) || 1, clear = Math.max(0, 0.34 * b.scale - ol) / ol;
      x += ox * clear + lx * m * clear * 0.1; z += oz * clear + lz * m * clear * 0.1;
      const w = this.wrestleWeight * lerp(0.72, 0.92, k);
      const g = e === lead ? line : 0, gx1 = b.p[a * 3] + home * b.arm, gy1 = b.p[a * 3 + 1] - b.arm * (0.42 + 0.1 * beat);
      b.limb(a, lerp(lerp(b.p[h], x, w), gx1, g), lerp(lerp(b.p[h + 1], y, w), gy1, g), lerp(lerp(b.p[h + 2], z, w), b.p[a * 3 + 2], g), lx * m, -0.6, lz * m, 0.5 * w, 0.985);
    }
  }

  private switched = false;
  private readonly localLast = new Float64Array(ECHO.length * 4);
  private readonly residue = new Float64Array(ECHO.length * 3);

  /** Hands and head let go of whatever they were solved onto over a few frames instead of one. */
  private echo(dt: number, jumped: boolean) {
    const b = this.body, { residue, localLast } = this, start = this.switched && !jumped, fade = 1 - damp(0.038, dt);
    this.switched = false;
    if (jumped) residue.fill(0);
    for (let i = 0; i < ECHO.length; i++) {
      const j = ECHO[i], o = i * 4, r = i * 3, a = PARENT[j] * 4;
      const free = this.act === 'strike' && !this.strikeFoot && j >= J.upperArmL + this.strikeSide * 4 && j <= J.handL + this.strikeSide * 4;
      qdiv(q0, 0, b.g, a, b.g, j * 4);
      if (start && !free) {
        qset(q1, 0, -q0[0], -q0[1], -q0[2], q0[3]);
        qmul(q1, 0, localLast, o, q1, 0);
        qlog(residue, r, q1, 0);
      } else { const k = free ? 0 : fade; residue[r] *= k; residue[r + 1] *= k; residue[r + 2] *= k; }
      if (Math.abs(residue[r]) + Math.abs(residue[r + 1]) + Math.abs(residue[r + 2]) > 0.004) {
        qexp(q1, 0, residue[r], residue[r + 1], residue[r + 2]);
        qmul(q0, 0, q1, 0, q0, 0);
        qmul(q1, 0, b.g, a, q0, 0);
        qset(q2, 0, -b.g[j * 4], -b.g[j * 4 + 1], -b.g[j * 4 + 2], b.g[j * 4 + 3]);
        qmul(q1, 0, q1, 0, q2, 0);
        b.swing(j, j < J.clavL ? J.clavL : j < J.clavR ? J.clavR : J.thighL, q1);
      }
      localLast[o] = q0[0]; localLast[o + 1] = q0[1]; localLast[o + 2] = q0[2]; localLast[o + 3] = q0[3];
    }
  }

  /** Limbs lag behind a body that has just been hit. */
  private trail(p: PlayerView) {
    const b = this.body, t = p.actTime / Math.max(0.1, p.actSpan), f = smooth(p.actTime, 0, 0.07) * (1 - smooth(t, 0.35, 0.95));
    if (f < 0.01) return;
    for (let i = 0; i < 4; i++) {
      const arm = i < 2, j = (arm ? J.upperArmL : J.thighL) + (i & 1) * 4, w = f * (arm ? 0.5 : 0.24) * (0.8 + 0.4 * ((this.seed * 7 + i * 0.37) % 1));
      const m = i & 1 ? -1 : 1;
      if (arm) qrot(v0, 0, b.g, j * 4, m, 0, 0); else qrot(v0, 0, b.g, j * 4, 0, -1, 0);
      qbetween(q0, 0, v0[0], v0[1], v0[2], -p.dirX, 0.25, -p.dirZ);
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * w, v0[1] * w, v0[2] * w);
      b.swing(j, j + (arm ? 3 : 4), q0);
    }
    qbetween(q0, 0, 0, 1, 0, -p.dirX * 0.42 * f, 1, -p.dirZ * 0.42 * f);
    b.swing(J.spine1, J.thighL, q0);
  }

  /** Places the feet: stride-warped, floored, pinned while planted. */
  private feet(p: PlayerView, dt: number, jumped: boolean, grounded: boolean) {
    const b = this.body, { foot, footBefore, locked, barred, lock, slip, slipVel, carry } = this;
    this.footOlder.set(footBefore);
    footBefore.set(foot);
    const dirX = p.vx, dirZ = p.vz, speed = len2(dirX, dirZ), ux = speed > 0.05 ? dirX / speed : 0, uz = speed > 0.05 ? dirZ / speed : 0;
    const s = Math.sin(this.skew), c = Math.cos(this.skew);
    let clear = Infinity;
    for (let e = 0; e < 2; e++) {
      const t = J.toeL + e * 4;
      clear = Math.min(clear, b.p[t * 3 + 1] - b.toe, b.p[(t - 1) * 3 + 1] - b.ankle);
    }
    clear += this.sunk;
    const s0 = p.actSpan > 0 ? clamp(p.actTime / p.actSpan, 0, 1) : 1;
    const lift = Math.max(0, p.y * 0.68 - Math.max(0, clear)) * (LYING.has(p.act) ? 0 : 1);
    this.lift = p.act === 'blown' ? (this.clip.style === 'stumble' ? 0 : flight(s0, p.actSpan)) : LYING.has(p.act) ? p.y : lift;
    for (let e = 0; e < 2; e++) {
      const t = J.toeL + e * 4, o = e * 3;
      let x = b.p[t * 3] - this.x, z = b.p[t * 3 + 2] - this.z;
      const y = Math.max(b.toe, b.p[t * 3 + 1] + this.sunk);
      const rx = x * c + z * s, rz = z * c - x * s;
      const along = (rx * ux + rz * uz) * (this.stride - 1);
      x = rx + ux * along; z = rz + uz * along;
      const wide = this.coil * 0.16 * (this.clip.act === 'loco' ? 1 : 0), low0 = this.nerve.weight * (p.raider ? 0.05 : 0.13);
      if (wide > 0.001) { const lx = Math.cos(this.theta), lz = -Math.sin(this.theta), w = (x * lx + z * lz) * wide; x += lx * w; z += lz * w; }
      if (low0 > 0.002) { const lx = Math.cos(this.theta), lz = -Math.sin(this.theta), m = e === 0 ? 1 : -1, l = (x * lx + z * lz) * m, k = low0 * clamp(1.5 - l * 2.6, 0, 1) * m; x += lx * k; z += lz * k; }
      if (e === this.dareSide && this.daring > 0.01) { const k = 0.4 * this.daring * b.scale, m = e === 0 ? 0.35 : -0.35, fx = Math.sin(this.theta), fz = Math.cos(this.theta); x += (fx + fz * m) * k; z += (fz - fx * m) * k; }
      x += this.x; z += this.z;
      const low = this.prop >= 0 && b.p[t * 3 + 1] < b.toe + 0.02 && len2(p.vx, p.vz) < 0.8;
      const down = (grounded && this.lift < 0.02 && this.planted(e) === 1) || low;
      if (!down) barred[e] = 0;
      if (jumped) locked[e] = 0;
      if (this.reseat && !jumped && !locked[e] && footBefore[o + 1] > 0) {
        slip[o] = clamp(2 * footBefore[o] - this.footOlder[o] - x, -0.5, 0.5); slip[o + 2] = clamp(2 * footBefore[o + 2] - this.footOlder[o + 2] - z, -0.5, 0.5);
        slipVel[o] = slipVel[o + 2] = 0;
      }
      if (down && !locked[e] && !barred[e]) {
        locked[e] = 1;
        lock[e * 2] = x + slip[o] + carry[0]; lock[e * 2 + 1] = z + slip[o + 2] + carry[1];
      }
      if (locked[e]) {
        const dx = lock[e * 2] - x, dz = lock[e * 2 + 1] - z, far = len2(dx, dz);
        const hipFar = len3(lock[e * 2] - b.p[(t - 3) * 3], lock[e * 2 + 1] - b.p[(t - 3) * 3 + 2], b.p[(t - 3) * 3 + 1] - b.ankle);
        const limit = this.strikeWeight > 0.1 || p.act === 'hold' || p.act === 'struggle' ? 0.34 : 0.17 + speed * 0.02;
        if (!down || far > limit || hipFar > b.leg * 1.06 || this.strained[e]) {
          locked[e] = 0;
          this.skim[e] = Math.max(this.skim[e], 0.024);
          if (down) { barred[e] = 1; this.step[e] = Math.min(1, far * 3); }
          if (this.reseat && !jumped) { slip[o] = clamp(dx, -0.8, 0.8); slip[o + 2] = clamp(dz, -0.8, 0.8); }
          slip[o] -= carry[0]; slip[o + 2] -= carry[1];
          const sharp = this.reseat || dt < 1e-3;
          slipVel[o] = down ? 0 : -clamp(sharp ? p.vx : (x - this.bare[e * 2]) / dt, -9, 9); slipVel[o + 2] = down ? 0 : -clamp(sharp ? p.vz : (z - this.bare[e * 2 + 1]) / dt, -9, 9);
        } else { slip[o] = dx; slip[o + 2] = dz; }
      }
      if (!locked[e]) {
        const hl = barred[e] ? 0.06 : 0.055;
        spring(slip, slipVel, o, hl, dt); spring(slip, slipVel, o + 2, hl, dt);
        if (barred[e] && len2(slip[o], slip[o + 2]) < 0.035) barred[e] = 0;
      }
      this.bare[e * 2] = x; this.bare[e * 2 + 1] = z;
      const hop = barred[e] ? Math.min(0.07, len2(slip[o], slip[o + 2]) * 0.5) * this.step[e] : 0;
      const vx = x + slip[o] - footBefore[o], vz = z + slip[o + 2] - footBefore[o + 2], pace = dt > 1e-4 && !jumped ? len2(vx, vz) / dt : 0;
      const skim = (grounded || this.prop >= 0 || p.act === 'tackle' || p.act === 'whiff' || p.act === 'hold') && !locked[e] ? clamp((pace - 0.03) * (p.act === 'hold' ? 0.4 : 0.05), 0, clamp(pace * 0.02, 0.045, 0.1)) : 0;
      this.skim[e] += (skim - this.skim[e]) * damp(skim > this.skim[e] ? 0.012 : 0.03, dt);
      foot[o] = x + slip[o]; foot[o + 1] = (locked[e] ? lerp(y, b.toe, 0.8) : y) + hop + Math.max(0, this.skim[e] - Math.max(0, y - b.toe) * 0.5) + this.lift * (p.act === 'leap' ? 1.32 : 1); foot[o + 2] = z + slip[o + 2];
    }
    this.reseat = false;
    carry.fill(0);
    if (this.lift > 0) b.shift(0, JOINTS, 0, this.lift, 0);
  }
  private lift = 0;
  private reseat = false;
  private readonly skim = new Float64Array(2);

  private legs(grounded: boolean) {
    const b = this.body, fx = Math.sin(this.facing), fz = Math.cos(this.facing);
    if (grounded) {
      let need = 0;
      for (let e = 0; e < 2; e++) {
        const t = J.thighL + e * 4, a = t + 2, k = t + 3;
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        const ax = this.foot[e * 3] - v0[0], ay = this.foot[e * 3 + 1] - v0[1], az = this.foot[e * 3 + 2] - v0[2];
        const flat = len2(ax - b.p[t * 3], az - b.p[t * 3 + 2]), max = b.leg * 0.992;
        const tall = Math.sqrt(Math.max(0.02, max * max - flat * flat));
        need = Math.max(need, (b.p[t * 3 + 1] - ay - tall) * (this.locked[e] ? 1 : 0.55));
      }
      if (need > 0) b.shift(0, JOINTS, 0, -Math.min(need, 0.3), 0);
    }
    for (let e = 0; e < 2; e++) {
      const t = J.thighL + e * 4, a = t + 2, k = t + 3;
      qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
      let ax = this.foot[e * 3] - v0[0], ay = this.foot[e * 3 + 1] - v0[1], az = this.foot[e * 3 + 2] - v0[2];
      if (!this.locked[e]) {
        const px = ax - b.p[t * 3], pz = az - b.p[t * 3 + 2], dy = ay - b.p[t * 3 + 1], flat = len2(px, pz), most = Math.sqrt(Math.max(0.01, b.leg * b.leg * 0.98 - dy * dy));
        // A foot the leg cannot reach any more comes off the mat with it.
        if (flat > most + 0.004) { const up = Math.min(0.1, 0.016 + (flat - most) * 0.6); this.foot[e * 3 + 1] += up; ay += up; }
        if (flat > most) { this.foot[e * 3] -= px * (1 - most / flat); this.foot[e * 3 + 2] -= pz * (1 - most / flat); ax = b.p[t * 3] + (px * most) / flat; az = b.p[t * 3 + 2] + (pz * most) / flat; }
      }
      const raise = this.nerve.heel[e];
      if (raise > 0.01 && this.foot[e * 3 + 1] < b.toe + 0.02) {
        const l = len2(v0[0], v0[2]) || 1;
        qaxis(q0, 0, v0[2] / l, 0, -v0[0] / l, raise);
        qmul(b.g, a * 4, q0, 0, b.g, a * 4);
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        ax = this.foot[e * 3] - v0[0]; ay = this.foot[e * 3 + 1] - v0[1]; az = this.foot[e * 3 + 2] - v0[2];
      }
      const floor = b.ankle - 0.014 + this.lift;
      if (ay < floor) {
        qbetween(q0, 0, v0[0], v0[1], v0[2], v0[0], v0[1] - (floor - ay), v0[2]);
        qmul(b.g, a * 4, q0, 0, b.g, a * 4);
        qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        ax = this.foot[e * 3] - v0[0]; ay = this.foot[e * 3 + 1] - v0[1]; az = this.foot[e * 3 + 2] - v0[2];
      }
      if (this.squat > 0.01 && this.strikeSide === e) ay = lerp(ay, Math.min(ay, b.ankle + 0.16 * b.scale), this.squat);
      if (this.strikeFoot && this.strikeWeight > 0.01 && this.strikeSide === e) {
        const w = this.strikeWeight;
        ax = lerp(ax, this.strikePoint[0], w); ay = lerp(ay, this.strikePoint[1], w); az = lerp(az, this.strikePoint[2], w);
      }
      b.limb(t, ax, ay, az, fx, 0.15, fz, 0);
      this.strained[e] = this.locked[e] && len2(ax - b.p[a * 3], az - b.p[a * 3 + 2]) > 0.004 ? 1 : 0;
      qmul(b.g, k * 4, b.g, a * 4, this.now, k * 4);
      if (raise > 0.01) { qrot(v0, 0, b.g, a * 4, 1, 0, 0); qaxis(q0, 0, v0[0], v0[1], v0[2], -raise * 0.85); qmul(b.g, k * 4, q0, 0, b.g, k * 4); }
      qrot(v0, 0, b.g, a * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
      b.p[k * 3] = b.p[a * 3] + v0[0]; b.p[k * 3 + 1] = b.p[a * 3 + 1] + v0[1]; b.p[k * 3 + 2] = b.p[a * 3 + 2] + v0[2];
    }
  }

  /** Feet that are not planted go along when the trunk is moved. */
  private carryFeet(x: number, z: number) {
    this.carry[0] += x; this.carry[1] += z;
    for (let e = 0; e < 2; e++) if (!this.locked[e]) { this.foot[e * 3] += x; this.foot[e * 3 + 2] += z; }
  }
  private readonly carry = new Float64Array(2);

  /** Finds the point on the target to touch and brings the shoulders toward it. */
  private reach(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, on = p.act === 'strike' && this.strikePart >= 0;
    let goal = 0, quick = this.strikeFoot ? 0.022 : 0.012;
    if (on) {
      for (let i = 0; i < raid.players.length && i < others.length; i++) {
        const o = raid.players[i];
        if (i === this.strikeOn || o.side === p.side || o.act !== 'touched' || o.actTime > 0.03 || len2(o.x - p.x, o.z - p.z) > 1.45) continue;
        this.strikeOn = i; this.strikeFrozen = 0; this.strikeJoint = -1;
      }
    }
    const at = this.strikeOn;
    if (on && at >= 0 && at < others.length) {
      const victim = raid.players[at], o = others[at].body, a = this.strikeFoot ? J.thighL + this.strikeSide * 4 : J.upperArmL + this.strikeSide * 4;
      const tagged = victim.act === 'touched', speed = len2(p.vx - victim.vx, p.vz - victim.vz);
      const flat = len2(p.x - victim.x, p.z - victim.z) || 1, nx = (p.x - victim.x) / flat, nz = (p.z - victim.z) / flat;
      if (!tagged || this.strikeJoint < 0) {
        const list = this.strikeFoot ? KICKED : TOUCHED;
        let best = Infinity, pick = 0;
        for (let i = 0; i < list.length; i++) {
          const j = list[i][0] * 3;
          const s = len2(o.p[j] - p.x, o.p[j + 2] - p.z) + Math.abs(o.p[j + 1] - this.clip.reach[1]) * 0.6 + (list[i][0] === J.head ? 0.3 : 0) - (i === this.strikeJoint ? 0.45 : 0);
          if (s < best) { best = s; pick = i; }
        }
        const j = list[pick][0] * 3, out = list[pick][1] + (this.strikeFoot ? 0.04 : 0.1), k = this.strikeJoint < 0 ? 1 : damp(0.012, dt);
        this.strikeJoint = pick;
        this.strikePoint[0] += (o.p[j] + nx * out - this.strikePoint[0]) * k;
        this.strikePoint[1] += (o.p[j + 1] - this.strikePoint[1]) * k;
        this.strikePoint[2] += (o.p[j + 2] + nz * out - this.strikePoint[2]) * k;
      }
      if (tagged && this.strikeFrozen < 0.04) { this.strikePoint[0] += victim.vx * dt; this.strikePoint[2] += victim.vz * dt; }
      const d = len3(this.strikePoint[0] - b.p[a * 3], this.strikePoint[1] - b.p[a * 3 + 1], this.strikePoint[2] - b.p[a * 3 + 2]);
      const len = this.strikeFoot ? b.leg : b.arm;
      const front = smooth(((this.strikePoint[0] - this.x) * Math.sin(this.facing) + (this.strikePoint[2] - this.z) * Math.cos(this.facing)) / flat, -0.6, -0.05);
      if (tagged) { goal = this.strikeFrozen > 0.075 ? 0 : 1; this.strikeFrozen += dt; quick = 0; }
      else goal = smooth(d, len + 0.75 + speed * 0.05, len + 0.3 + speed * 0.02) * smooth(p.actTime, Math.max(0, p.actHit - 0.06), p.actHit + 0.01);
      goal *= front;
    }
    this.strikeWeight += (goal - this.strikeWeight) * (goal > this.strikeWeight ? (quick ? damp(quick, dt) : 1) : damp(0.05, dt));
    if (this.strikeWeight < 0.01) return;
    const w = this.strikeWeight, a = this.strikeFoot ? J.thighL + this.strikeSide * 4 : J.upperArmL + this.strikeSide * 4, len = (this.strikeFoot ? b.leg : b.arm) * 0.985;
    const px = this.strikePoint[0], py = this.strikePoint[1], pz = this.strikePoint[2];
    let dx = px - b.p[a * 3], dy = py - b.p[a * 3 + 1], dz = pz - b.p[a * 3 + 2], d = len3(dx, dy, dz), gap = d - len;
    if (!this.strikeFoot && gap > 0) {
      const s = J.spine1 * 3, lx = b.p[a * 3] - b.p[s], ly = b.p[a * 3 + 1] - b.p[s + 1], lz = b.p[a * 3 + 2] - b.p[s + 2], f = (Math.min(gap, 0.28) * w) / d;
      qbetween(q0, 0, lx, ly, lz, lx + dx * f, ly + dy * f, lz + dz * f);
      b.swing(J.spine1, J.thighL, q0);
      dx = px - b.p[a * 3]; dy = py - b.p[a * 3 + 1]; dz = pz - b.p[a * 3 + 2]; d = len3(dx, dy, dz); gap = d - len;
    }
    const flat = len2(dx, dz) || 1, near = Math.sqrt(Math.max(0.05, len * len - dy * dy));
    const f = (clamp(flat - near, -0.42, 0.4) / flat) * w;
    b.shift(0, JOINTS, dx * f, 0, dz * f);
    if (f < 0) this.carryFeet(dx * f, dz * f);
  }
  private strikeJoint = -1;
  private strikeOn = -1;

  private strikeArm() {
    if (this.strikeFoot || this.strikeWeight < 0.01) return;
    const b = this.body, w = this.strikeWeight, a = J.upperArmL + this.strikeSide * 4, h = a + 2;
    const x = lerp(b.p[h * 3], this.strikePoint[0], w), y = lerp(b.p[h * 3 + 1], this.strikePoint[1], w), z = lerp(b.p[h * 3 + 2], this.strikePoint[2], w);
    b.limb(a, x, y, z, 0, -1, 0, 0.15 * w, 0.995);
    const m = this.strikeSide === 0 ? 1 : -1;
    qrot(v0, 0, b.g, h * 4, m, 0, 0);
    qrot(upHips, 0, b.g, (a + 1) * 4, m, 0, 0);
    qbetween(q0, 0, v0[0], v0[1], v0[2], lerp(v0[0], upHips[0], w * 0.7), lerp(v0[1], upHips[1] + 0.25, w * 0.7), lerp(v0[2], upHips[2], w * 0.7));
    qmul(b.g, h * 4, q0, 0, b.g, h * 4);
  }

  /** Where this holder's two hands belong on the raider, and the shift that brings his chest to them. */
  private gripPoints(o: Body) {
    const g = o.p, wx = g[0] - this.x, wz = g[2] - this.z, l = len2(wx, wz) || 1, dx = wx / l, dz = wz / l, sx = dz, sz = -dx;
    const nearer = len2(g[J.calfL * 3] - this.x, g[J.calfL * 3 + 2] - this.z) - len2(g[J.calfR * 3] - this.x, g[J.calfR * 3 + 2] - this.z);
    // The leg he caught is the leg he keeps, unless it is pulled well out of his reach.
    if (this.gripLeg < 0) this.gripLeg = nearer < 0 ? 0 : 4;
    else if ((this.gripLeg ? -nearer : nearer) > 0.35) { this.gripLeg = 4 - this.gripLeg; this.regrip(); }
    const near = this.gripLeg;
    if (this.role === 'ankle') {
      const a = (J.footL + near) * 3, k = (J.calfL + near) * 3;
      put(0, g[a] + sx * 0.055 + dx * 0.02, lerp(g[a + 1], g[k + 1], 0.12) + 0.03, g[a + 2] + sz * 0.055 + dz * 0.02);
      put(1, lerp(g[a], g[k], 0.3) - sx * 0.06 + dx * 0.02, lerp(g[a + 1], g[k + 1], 0.3), lerp(g[a + 2], g[k + 2], 0.3) - sz * 0.06 + dz * 0.02);
    } else if (this.role === 'thigh') {
      const a = (J.thighL + near) * 3, k = (J.calfL + near) * 3;
      put(0, lerp(g[a], g[k], 0.55) + sx * 0.09 + dx * 0.07, lerp(g[a + 1], g[k + 1], 0.55), lerp(g[a + 2], g[k + 2], 0.55) + sz * 0.09 + dz * 0.07);
      put(1, lerp(g[a], g[k], 0.75) - sx * 0.09 + dx * 0.07, lerp(g[a + 1], g[k + 1], 0.75), lerp(g[a + 2], g[k + 2], 0.75) - sz * 0.09 + dz * 0.07);
    } else {
      const j = (this.role === 'waist' ? J.spine1 : J.spine2) * 3, r = this.role === 'waist' ? 0.17 : 0.18;
      put(0, g[j] + sx * r * 0.75 + dx * 0.11, g[j + 1] - 0.02, g[j + 2] + sz * r * 0.75 + dz * 0.11);
      put(1, g[j] - sx * r * 0.75 + dx * 0.11, g[j + 1] + 0.05, g[j + 2] - sz * r * 0.75 + dz * 0.11);
    }
  }

  private gripLeg = -1;
  private gripCross: boolean | null = null;

  /** His hands let go and travel to the new place instead of being there at once. */
  private regrip() {
    if (this.role === 'ankle' || this.role === 'thigh') { this.holdWeight[0] *= 0.25; this.holdWeight[1] *= 0.25; }
  }

  private clinch(raid: RaidView, others: readonly Actor[], dt: number) {
    const b = this.body, target = others[this.holds];
    if (!target) return;
    const o = target.body;
    this.gripPoints(o);
    const k = damp(0.035, dt);
    this.holdWeight[0] += (1 - this.holdWeight[0]) * k; this.holdWeight[1] += (1 - this.holdWeight[1]) * k;
    const w = this.holdWeight[0];
    const cx = (grip[0] + grip[3]) / 2, cy = (grip[1] + grip[4]) / 2, cz = (grip[2] + grip[5]) / 2;
    const dx = Math.sin(this.theta), dz = Math.cos(this.theta), sx = dz, sz = -dx;
    const prone = this.role === 'ankle';
    this.sit += ((!prone && raid.players[this.holds].act === 'pinned' ? 1 : 0) - this.sit) * damp(0.11, dt);
    if (this.sit > 0.01) b.shift(0, JOINTS, 0, -Math.min(0.36 * this.sit * b.scale, Math.max(0, b.p[1] - 0.34)), 0);
    const shX = (b.p[J.upperArmL * 3] + b.p[J.upperArmR * 3]) / 2, shY = (b.p[J.upperArmL * 3 + 1] + b.p[J.upperArmR * 3 + 1]) / 2, shZ = (b.p[J.upperArmL * 3 + 2] + b.p[J.upperArmR * 3 + 2]) / 2;
    const gapY = prone ? 0 : clamp(cy + 0.12 * b.scale - shY, -0.4, 0.45);
    if (!prone && Math.abs(gapY) > 0.01) {
      const fx = shX - b.p[0], fy = shY - b.p[1], fz = shZ - b.p[2];
      qbetween(q0, 0, fx, fy, fz, fx, fy + gapY, fz);
      const f = 0.75 * w;
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * f, v0[1] * f, v0[2] * f);
      b.swing(J.spine1, J.thighL, q0);
    }
    const away = headingOf(raid), haul = (prone ? 0 : 0.2 + 0.07 * Math.sin(this.clock * 4.3 + this.seed * 7)) * w;
    qaxis(q0, 0, 0, 0, 1, -away * haul);
    b.swing(J.spine1, J.thighL, q0);
    const reach = prone ? b.arm * 0.86 : b.arm * 0.64;
    const mx = (b.p[J.upperArmL * 3] + b.p[J.upperArmR * 3]) / 2, mz = (b.p[J.upperArmL * 3 + 2] + b.p[J.upperArmR * 3 + 2]) / 2;
    const gx = cx - dx * reach + sx * this.holdSide * (prone ? 0 : this.role === 'high' ? 0.22 : 0.17), gz = cz - dz * reach + sz * this.holdSide * (prone ? 0 : this.role === 'high' ? 0.22 : 0.17);
    const lim = prone ? 0.5 : 0.2;
    let ox = gx - mx, oz = gz - mz;
    const far = len2(ox, oz);
    if (far > lim) { ox *= lim / far; oz *= lim / far; }
    b.shift(0, JOINTS, ox * w, 0, oz * w);
    this.carryFeet(ox * w, oz * w);
  }

  private grips(others: readonly Actor[]) {
    const b = this.body, target = others[this.holds];
    if (!target || this.act !== 'hold') return;
    this.gripPoints(target.body);
    const dx = Math.sin(this.theta), dz = Math.cos(this.theta);
    const lx = dz, lz = -dx;
    const apart = (grip[0] - grip[3]) * lx + (grip[2] - grip[5]) * lz;
    if (this.gripCross === null) this.gripCross = apart < 0;
    else if ((this.gripCross ? apart : -apart) > 0.07) { this.gripCross = !this.gripCross; this.holdWeight[0] *= 0.3; this.holdWeight[1] *= 0.3; }
    const cross = this.gripCross;
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = a + 2, i = (cross ? 1 - e : e) * 3, w = this.holdWeight[e], m = e === 0 ? 1 : -1;
      target.flesh.skin(grip, i, 0.022 * b.scale, v0);
      const nx = v0[0], ny = v0[1], nz = v0[2];
      let hx = dx - lx * m * 0.7, hy = this.role === 'ankle' ? -0.1 : 0, hz = dz - lz * m * 0.7;
      const into = hx * nx + hy * ny + hz * nz;
      hx -= nx * into; hy -= ny * into; hz -= nz * into;
      const hl = len3(hx, hy, hz) || 1, back = 0.085 * b.scale;
      hx /= hl; hy /= hl; hz /= hl;
      b.limb(a, lerp(b.p[h * 3], grip[i] - hx * back, w), lerp(b.p[h * 3 + 1], Math.max(0.04, grip[i + 1] - hy * back), w), lerp(b.p[h * 3 + 2], grip[i + 2] - hz * back, w), lx * m, -0.5, lz * m, 0.45, 0.99);
      qrot(v0, 0, b.g, h * 4, m, 0, 0);
      qbetween(q0, 0, v0[0], v0[1], v0[2], lerp(v0[0], hx, w), lerp(v0[1], hy, w), lerp(v0[2], hz, w));
      qmul(b.g, h * 4, q0, 0, b.g, h * 4);
    }
  }

  private look(raid: RaidView, p: PlayerView, others: readonly Actor[], dt: number) {
    const b = this.body, head = J.head * 3;
    this.lookFor -= dt;
    const busy = p.act === 'celebrate' || p.act === 'touched' || p.act === 'dejected' || p.act === 'bench' || p.act === 'slide' || (p.act === 'whiff' && this.clip.style === 'low');
    let tx = 0, ty = 0, tz = 0, some = false;
    if (p.raider) {
      const home = -headingOf(raid), flees = p.act === 'move' && p.vx * home > 1.8 && Math.sin(this.theta) * home > 0.3;
      if (flees !== this.fleeing) { this.fleeing = flees; this.lookFor = flees ? 0.12 : 0; this.glancing = false; this.lookAt = flees ? -1 : this.lookAt; }
      if (flees && this.lookFor <= 0) { this.glancing = !this.glancing; this.lookFor = this.glancing ? this.rng.range(0.4, 0.6) : this.rng.range(0.35, 0.6); this.lookAt = this.glancing ? this.chaser(raid, p) : -1; }
      if (p.act === 'strike' && p.target >= 0) { this.lookAt = p.target; this.lookFor = 0.25; }
      const cur = this.lookAt >= 0 ? raid.players[this.lookAt] : undefined;
      if (flees) { if (cur && !cur.onMat) this.lookAt = -1; } else if (this.lookFor <= 0 || !cur || !cur.onMat || cur.act === 'touched') {
        let best = Infinity, at = -1;
        const seen = len2(raid.threatX, raid.threatZ) > 0.1;
        for (const o of raid.players) {
          if (o.side === p.side || !o.onMat || o.act === 'touched' || o.act === 'blown' || o.act === 'down' || o.act === 'bench' || o.act === 'dejected') continue;
          const dx = o.x - p.x, dz = o.z - p.z, d = len2(dx, dz) || 1;
          let s = d + (o.id === this.lookAt ? 3.2 : 0) + this.rng.next() * 1.8 - o.intent * 1.8;
          if (seen) s -= Math.max(0, (dx * raid.threatX + dz * raid.threatZ) / d) * 1.6;
          if (s < best) { best = s; at = o.id; }
        }
        this.lookAt = at >= 0 && at < others.length ? at : -1;
        this.lookFor = this.rng.range(0.28, 0.75);
      }
      if (this.lookAt >= 0) { const o = others[this.lookAt].body.p; tx = o[head]; ty = o[head + 1] - 0.15; tz = o[head + 2]; some = true; }
    } else if (raid.players[p.id]?.side !== raid.raidingSide) {
      for (const o of raid.players) if (o.raider && o.id < others.length) { const q = others[o.id].body.p; tx = q[J.chest * 3]; ty = q[J.chest * 3 + 1] + 0.1; tz = q[J.chest * 3 + 2]; some = true; }
    }
    this.gazing = some && !busy;
    if (some) { this.gaze[0] = tx; this.gaze[1] = ty; this.gaze[2] = tz; }
    this.lookWeight += ((some && !busy ? 1 : 0) - this.lookWeight) * damp(0.09, dt);
    let dx = tx - b.p[head], dy = ty - b.p[head + 1], dz = tz - b.p[head + 2];
    qrot(v0, 0, b.g, J.chest * 4, 0, 0, 1);
    const steep = Math.abs(v0[1]) * 1.6, chest = Math.atan2(v0[0] + Math.sin(this.facing) * steep, v0[2] + Math.cos(this.facing) * steep);
    if (!some || len2(dx, dz) < 0.05) { dx = Math.sin(chest); dy = 0; dz = Math.cos(chest); }
    const flat = len2(dx, dz), pitch = clamp(Math.atan2(dy, flat), -0.7, 0.35);
    let off = wrap(Math.atan2(dx, dz) - chest);
    if (Math.abs(off) > 2.2 && off * this.lookYaw < 0) off = -off;
    off = clamp(off, -1.45, 1.45);
    const k = damp(p.raider ? 0.032 : 0.05, dt), most = 17 * dt;
    this.lookYaw += clamp((off - this.lookYaw) * k, -most, most);
    this.lookPitch += (pitch - this.lookPitch) * k;
    const yaw = chest + this.lookYaw, lx = Math.sin(yaw) * Math.cos(this.lookPitch), ly = Math.sin(this.lookPitch), lz = Math.cos(yaw) * Math.cos(this.lookPitch);
    this.lookPower += ((p.act === 'hold' ? 0.4 : 0.92) - this.lookPower) * damp(0.05, dt);
    if (this.lookWeight < 0.02) return;
    for (let i = 0; i < 3; i++) {
      const j = i === 0 ? J.chest : i === 1 ? J.neck : J.head, f = (i === 0 ? 0.18 : i === 1 ? 0.45 : 1) * this.lookWeight * this.lookPower;
      if (i === 0 && (p.act === 'strike' || p.act === 'hold')) continue;
      qrot(v0, 0, b.g, J.head * 4, 0, 0, 1);
      qbetween(q0, 0, v0[0], v0[1], v0[2], lx, ly, lz);
      qlog(v0, 0, q0, 0);
      qexp(q0, 0, v0[0] * f, v0[1] * f, v0[2] * f);
      if (i === 0) b.swing(J.chest, J.thighL, q0); else b.swing(j, J.clavL, q0);
    }
    qrot(v0, 0, b.g, J.head * 4, 1, 0, 0);
    const roll = Math.asin(clamp(v0[1], -1, 1));
    if (Math.abs(roll) > 0.12) {
      qrot(v0, 0, b.g, J.head * 4, 0, 0, 1);
      qaxis(q0, 0, v0[0], v0[1], v0[2], -(roll - Math.sign(roll) * 0.12) * 0.7 * this.lookWeight);
      b.swing(J.head, J.clavL, q0);
    }
  }

  private fleeing = false;
  private glancing = false;
  private chaser(raid: RaidView, p: PlayerView) {
    let best = 9, at = -1;
    for (const o of raid.players) {
      const d = len2(o.x - p.x, o.z - p.z);
      if (o.side !== p.side && o.onMat && !OUT.has(o.act) && d < best) { best = d; at = o.id; }
    }
    return at;
  }

  /** Nothing sinks into the mat when a body is on it. */
  private floor() {
    const b = this.body;
    let up = 0;
    for (const [j, r] of SOLID) up = Math.max(up, r * b.scale - b.p[j * 3 + 1]);
    if (up > 0) b.shift(0, JOINTS, 0, up, 0);
    for (let e = 0; e < 2; e++) {
      const a = J.upperArmL + e * 4, h = (a + 2) * 3;
      const elbow = b.p[(a + 1) * 3 + 1];
      if (elbow < 0.055) b.limb(a, b.p[h], Math.max(0.035, b.p[h + 1]), b.p[h + 2], 0, 1, 0, clamp((0.055 - elbow) * 14, 0, 0.9));
      else if (b.p[h + 1] < 0.035) b.limb(a, b.p[h], 0.035, b.p[h + 2], 0, 1, 0, 0.3);
      const t = J.thighL + e * 4, f = (t + 2) * 3;
      if (b.p[f + 1] < 0.05) {
        b.limb(t, b.p[f], 0.05, b.p[f + 2], 0, 1, 0, 0.1);
        const k = t + 3;
        qrot(v0, 0, b.g, (t + 2) * 4, b.off[k * 3], b.off[k * 3 + 1], b.off[k * 3 + 2]);
        b.p[k * 3] = b.p[f] + v0[0]; b.p[k * 3 + 1] = b.p[f + 1] + v0[1]; b.p[k * 3 + 2] = b.p[f + 2] + v0[2];
      }
    }
  }

  private fingers(p: PlayerView, dt: number) {
    const k = damp(0.05, dt), run = smooth(len2(p.vx, p.vz), 3, 6);
    for (let e = 0; e < 2; e++) {
      const h = this.hands[e];
      let curl = 0.38 + 0.12 * Math.sin(this.clock * 1.3 + e * 2 + this.seed * 7), spread = 0.35, thumb = 0.2;
      if (p.act === 'move' || p.act === 'windup' || p.act === 'ready' || p.act === 'feint') { curl = lerp(p.raider ? 0.3 : 0.22, 0.75, run); spread = lerp(0.85, 0.2, run); }
      if (p.act === 'strike') { curl = !this.strikeFoot && e === this.strikeSide ? 0.05 : 0.9; spread = 0.7; thumb = 0.1; }
      if (p.act === 'celebrate') { curl = 1.25; spread = 0; thumb = 0.7; }
      if (p.act === 'hold') { curl = 0.95; spread = 0.3; thumb = 0.5; }
      if (p.act === 'tackle') { curl = 0.25; spread = 1; thumb = 0; }
      const held = this.gripping[e];
      if (held > 0.05) { curl = lerp(curl, 1.15, held); thumb = lerp(thumb, 0.6, held); }
      h.curl += (curl - h.curl) * k; h.spread += (spread - h.spread) * k; h.thumb += (thumb - h.thumb) * k;
    }
  }
}

/** What a body on the mat can rest its weight on, best first by height. */
const OUT: ReadonlySet<Act> = new Set(['touched', 'blown', 'down', 'bench', 'dejected']);
const PROPS: readonly (readonly [number, number])[] = [[J.toeL, 0.025], [J.toeR, 0.025], [J.calfL, 0.055], [J.calfR, 0.055], [J.hips, 0.13], [J.chest, 0.13], [J.handL, 0.035], [J.handR, 0.035]];
const ECHO: readonly number[] = [J.neck, J.head, J.upperArmL, J.foreArmL, J.handL, J.upperArmR, J.foreArmR, J.handR];
const TOUCHED: readonly (readonly [number, number])[] = [[J.handL, 0.03], [J.handR, 0.03], [J.chest, 0.13], [J.spine2, 0.12], [J.upperArmL, 0.07], [J.upperArmR, 0.07], [J.foreArmL, 0.05], [J.foreArmR, 0.05], [J.hips, 0.13], [J.head, 0.12]];
const KICKED: readonly (readonly [number, number])[] = [[J.toeL, 0.06], [J.toeR, 0.06], [J.footL, 0.06], [J.footR, 0.06], [J.calfL, 0.08], [J.calfR, 0.08]];
const SOLID: readonly (readonly [number, number])[] = [[J.hips, 0.115], [J.spine2, 0.105], [J.chest, 0.115], [J.head, 0.1], [J.upperArmL, 0.06], [J.upperArmR, 0.06], [J.calfL, 0.055], [J.calfR, 0.055]];

