import * as THREE from 'three';
import type { GameEvent, PlayerView, RaidView } from '../contract';
import { clamp, damp, smooth, wrap } from './shared';

export const RULES = {
  minHeight: 0.32, boundX: 10.1, boundZ: 7.4,
  /** The play view never leaves this cone about the attacking direction, so the stick never flips. */
  maxSwing: 0.6, maxYawRate: 1.5,
  /** Anybody this close to the lens is wholly dissolved. */
  clearance: 0.85,
} as const;

export const INTRO = 1.0;
const SEATS = 16;
const SWINGS = 13;
/** Metres from home at which a held man is close enough for the line to decide it. */
const LINE_AT = 1.1;

export type ShotKind = 'opening' | 'awaken' | 'phantom' | 'grapple' | 'line' | 'hero';
interface Shot {
  kind: ShotKind;
  t: number;
  span: number;
  ease: number;
  leave: number;
  subject: number;
  side: number;
  yaw: number;
  /** The camera as it stood when the shot began. */
  from: { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number; roll: number };
}

const SPANS: Record<ShotKind, readonly [span: number, ease: number, leave: number, rank: number]> = {
  opening: [INTRO, 0, 0, 1],
  phantom: [0.6, 0.2, 0.2, 2],
  /** Down among the arms: he strains towards the lens, and the line runs across the frame between. */
  grapple: [1e9, 0.3, 0, 2],
  /** Along the midline itself, for an arm that may or may not get over it. */
  line: [1e9, 0, 0, 3],
  awaken: [0.62, 0, 0, 3],
  hero: [1e9, 0, 0, 4],
};

class Spring {
  v = 0;
  constructor(public x: number) {}
  to(target: number, omega: number, dt: number): number {
    const a = this.x - target, k = (this.v + omega * a) * dt, e = Math.exp(-omega * dt);
    this.v = (this.v - omega * k) * e;
    this.x = target + (a + k) * e;
    return this.x;
  }
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

const stature = (p: PlayerView): number => {
  switch (p.act) {
    case 'down': case 'pinned': return 0.5;
    case 'slide': case 'tackle': case 'whiff': case 'blown': return 1.1;
    default: return 1.9;
  }
};

/** Places the camera. The play rig always runs underneath and only ever looks up the court; staged shots cover it and hand back to it. */
export class Director {
  /** Contract yaw the stick is read against. */
  controlYaw = 0;
  readonly position = new THREE.Vector3(-3, 1.5, 0);
  readonly look = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  /** How much of each player to dissolve, in the order of `raid.players`. */
  readonly veil = new Float32Array(SEATS);
  /** Which way each chest points, in the order of `raid.players`; NaN falls back on the yaw. */
  readonly chest = new Float32Array(SEATS).fill(NaN);
  fov = 50;
  roll = 0;
  aspect = 844 / 390;
  /** Set on frames that cut instead of moving. */
  cut = false;
  /** Raider's speed cue, 0 to 1. */
  rush = 0;
  /** How far the background may fall out of focus, 0 to 1. */
  focus = 0;

  private base = 0;
  private swing = 0;
  private swingRate = 0;
  private aim_ = 0;
  private home = 0;
  private attack = 1;
  private started = false;
  private age = 0;
  private readonly fx = new Spring(0);
  private readonly fz = new Spring(0);
  private readonly dist = new Spring(2.9);
  private readonly height = new Spring(1.55);
  private readonly lens = new Spring(50);
  private readonly tilt = new Spring(0);
  private readonly shoulder = new Spring(0.55);
  private readonly ahead = new Spring(2.3);
  private readonly lookY = new Spring(1);
  private readonly kickDist = new Spring(0);
  private readonly kickLens = new Spring(0);
  private readonly kickRoll = new Spring(0);
  private readonly kickX = new Spring(0);
  private readonly kickZ = new Spring(0);
  private readonly blocked = new Float32Array(SEATS);
  private trauma = 0;
  private lean = 0;
  private shot: Shot | null = null;
  private readonly was = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 50, roll: 0 };
  private heading = 0;
  private turning = 0;
  private endAt = -1;
  private escaped = false;
  /** Seconds the result stays with the struggle before it cuts to a face. */
  private linger = 0.6;
  private inPhantom = false;
  private freed = 9;

  get yaw(): number {
    return wrap(this.base + this.swing);
  }
  get baseYaw(): number {
    return this.base;
  }
  get homeward(): number {
    return this.home;
  }
  get attackDir(): number {
    return this.attack;
  }
  get staged(): ShotKind | null {
    return this.shot?.kind ?? null;
  }

  reset(): void {
    this.started = false;
    this.shot = null;
    this.home = 0;
    this.endAt = -1;
    this.inPhantom = false;
    this.freed = 9;
    this.trauma = 0;
    this.age = 0;
    this.focus = 0;
    this.rush = 0;
    this.blocked.fill(0);
    this.veil.fill(0);
    for (const k of [this.kickDist, this.kickLens, this.kickRoll, this.kickX, this.kickZ]) k.x = k.v = 0;
  }

  private play(kind: ShotKind, subject: PlayerView, raid: RaidView): void {
    const [span, ease, leave, rank] = SPANS[kind];
    if (this.shot && (this.shot.kind === kind || SPANS[this.shot.kind][3] > rank)) return;
    const side = this.openSide(raid, subject);
    // An eased shot grows out of the play view, so one that takes over from another shot has to cut.
    const over = this.shot !== null && this.shot.kind !== 'opening';
    this.shot = { kind, t: over ? ease : 0, span: span + (over ? ease : 0), ease: over ? 0 : ease, leave, subject: subject.id, side, yaw: 0, from: { ...this.was } };
    if (kind === 'opening') {
      const cost = (z: number) => this.crowding(raid, subject, -this.attack * 0.94, z * this.attack * 0.35, 3.8, 0);
      this.shot.side = cost(1) <= cost(-1) ? 1 : -1;
    }
    if (kind === 'hero') this.shot.yaw = this.stand(raid, subject, 3.7, null);
    if (kind === 'awaken') this.shot.yaw = this.stand(raid, subject, 2.4, null);
    if (kind === 'grapple') this.shot.yaw = this.brace(raid, subject, null);
    if (kind === 'line') {
      const cost = (z: number) => this.crowding(raid, subject, 0, z, 2.6, 0) + 0.12 * Math.max(0, subject.z * z);
      this.shot.side = cost(1) <= cost(-1) ? 1 : -1;
    }
    if (ease === 0 || over) this.cut = true;
  }

  private onEvent(e: GameEvent, raid: RaidView, r: PlayerView): void {
    switch (e.kind) {
      case 'strike':
        if (e.actor !== r.id) break;
        this.kickDist.v += 1.0 + 2.2 * e.power;
        this.kickLens.v -= 40 + 80 * e.power;
        break;
      case 'tag': {
        const p = 0.35 + 0.65 * e.power, yaw = this.yaw;
        this.kickDist.v -= 4.2 * p;
        this.kickLens.v += 130 * p;
        const right = -Math.sin(yaw) * e.dirX + Math.cos(yaw) * e.dirZ;
        this.kickRoll.v += (right >= 0 ? -1 : 1) * 1.1 * p;
        this.kickX.v += e.dirX * 2.0 * p;
        this.kickZ.v += e.dirZ * 2.0 * p;
        this.jolt(0.3 + 0.5 * e.power);
        break;
      }
      case 'phantom':
        this.inPhantom = true;
        this.play('phantom', r, raid);
        this.kickLens.v -= 70;
        break;
      case 'awaken':
        if (e.actor === r.id) this.play('awaken', r, raid);
        this.jolt(0.35);
        break;
      case 'grab':
        this.jolt(0.45);
        this.kickRoll.v += 0.8;
        break;
      case 'burst':
      case 'breakFree':
        this.freed = 0;
        this.jolt(0.7);
        this.kickLens.v += 170;
        this.kickDist.v += 4;
        break;
      case 'land':
        this.jolt(0.3 * clamp(e.force, 0, 1));
        break;
      case 'raidEnd':
        this.endAt = this.age;
        this.escaped = e.result === 'escape' || e.result === 'empty';
        this.linger = this.shot?.kind === 'grapple' || this.shot?.kind === 'line' ? 0.95 : 0.6;
        break;
      default:
    }
  }

  private jolt(k: number): void {
    this.trauma = Math.min(1, this.trauma + k);
  }

  /** The side of the raider with more room for a camera: 1 is +z, -1 is -z. */
  private openSide(raid: RaidView, r: PlayerView): number {
    let score = -r.z * 0.35 + (Math.sign(-r.z) || 1) * 0.25;
    for (const p of raid.players) if (p.onMat && p.side !== r.side) score -= Math.sign(p.z - r.z) / (1 + Math.hypot(p.x - r.x, p.z - r.z));
    return score >= 0 ? 1 : -1;
  }

  /** What stands in the way of a lens at a bearing and distance from a subject. */
  private crowding(raid: RaidView, s: PlayerView, cx: number, cz: number, d: number, lead: number, room = 1.5): number {
    let cost = 0;
    const lx = s.x + cx * d, lz = s.z + cz * d;
    for (const p of raid.players) {
      if (p.id === s.id) continue;
      const px = p.x + p.vx * lead, pz = p.z + p.vz * lead, dx = px - s.x, dz = pz - s.z;
      const along = dx * cx + dz * cz, across = Math.abs(dx * cz - dz * cx), tall = stature(p) > 1.2 ? 1 : 0.35;
      if (along > 0.3 && along < d) cost += tall * clamp(1.25 - across / (0.62 + 0.25 * (along / d)), 0, 1) * (0.8 + 0.5 * (along / d));
      cost += tall * 0.9 * clamp(room - Math.hypot(px - lx, pz - lz), 0, 1);
    }
    return cost + Math.max(0, Math.abs(lx) - RULES.boundX) * 2 + Math.max(0, Math.abs(lz) - 6.9) * 3;
  }

  /** Bearing from a subject to the best place for a portrait: his face, his side behind him, nobody in the way. */
  private stand(raid: RaidView, s: PlayerView, d: number, keep: number | null): number {
    const seen = this.chest[raid.players.indexOf(s)] ?? NaN, front = Number.isNaN(seen) ? s.yaw : seen;
    let best = front, top = -Infinity;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), turn = Math.abs(wrap(a - front));
      let score = -2 * Math.max(0, turn - 0.6) - 0.3 * Math.max(0, 0.35 - turn) - 1.8 * this.crowding(raid, s, cx, cz, d, 0, 2.3);
      if (keep !== null) score -= 0.9 * Math.abs(wrap(a - keep));
      // A portrait against a board a metre behind him is a picture of the board.
      const wallX = cx > 0 ? (s.x + 10.5) / cx : cx < 0 ? (s.x - 10.5) / cx : 99, wallZ = cz > 0 ? (s.z + 8) / cz : cz < 0 ? (s.z - 8) / cz : 99;
      score -= 0.35 * Math.max(0, 4.5 - Math.min(wallX, wallZ));
      let mates = 0;
      for (const p of raid.players) {
        if (p.id === s.id || p.side !== s.side) continue;
        const dx = p.x - s.x, dz = p.z - s.z, back = -(dx * cx + dz * cz), across = Math.abs(dx * cz - dz * cx);
        if (back > 0.6 && across < 0.5 + 0.8 * (back + d) * 0.8) mates += 1 / (1 + back * 0.12);
      }
      score += 0.32 * Math.min(4, mates);
      if (score > top) { top = score; best = a; }
    }
    return best;
  }

  /** Bearing for a struggle: from the home side and off to one side, so his face, the arms on him and the line all show. */
  private brace(raid: RaidView, s: PlayerView, keep: number | null): number {
    const home = this.base + Math.PI;
    let best = home, top = -Infinity;
    for (let i = -8; i <= 8; i++) {
      const off = i * 0.14, a = home + off;
      let score = -1.1 * Math.abs(Math.abs(off) - 0.62) - 1.5 * this.crowding(raid, s, Math.cos(a), Math.sin(a), 2.8, 0, 1.2);
      if (keep !== null) score -= 1.4 * Math.abs(wrap(a - keep));
      if (score > top) { top = score; best = a; }
    }
    return best;
  }

  /** The man to end on: somebody up and celebrating, near the mat and near what happened. */
  private star(raid: RaidView, r: PlayerView): PlayerView {
    let best = r, top = -Infinity;
    for (const p of raid.players) {
      if (!p.onMat || (p.side === r.side) !== this.escaped) continue;
      const reach = Math.abs(p.x + p.vx * 0.4), wide = Math.abs(p.z + p.vz * 0.4);
      const score = (p === r ? 2.4 : 0) + (p.act === 'celebrate' ? 3 : 0) - (stature(p) < 1.2 || p.act === 'struggle' || p.act === 'hold' ? 4 : 0)
        - 0.3 * Math.hypot(p.x - r.x, p.z - r.z) - 1.5 * Math.max(0, reach - 7.6) - 1.5 * Math.max(0, wide - 5.6);
      if (score > top) { top = score; best = p; }
    }
    return best;
  }

  update(raid: RaidView, events: readonly GameEvent[], dt: number): void {
    dt = Math.min(dt, 1 / 15);
    this.age += dt;
    this.cut = false;
    const { position: p0, look: l0, was } = this;
    was.x = p0.x; was.y = p0.y; was.z = p0.z; was.lx = l0.x; was.ly = l0.y; was.lz = l0.z; was.fov = this.fov; was.roll = this.roll;
    let r: PlayerView | null = null;
    for (const p of raid.players) if (p.raider) r = p;
    if (!r) return;
    if (!this.started) this.begin(raid, r);
    for (const e of events) this.onEvent(e, raid, r);
    this.rig(raid, r, dt);
    this.follow(raid, r, dt);
    if (this.endAt >= 0 && this.age - this.endAt > this.linger && raid.phase !== 'raid') this.play('hero', this.star(raid, r), raid);
    this.stage(raid, r, dt);
    this.position.x = clamp(this.position.x, -RULES.boundX, RULES.boundX);
    this.position.z = clamp(this.position.z, -RULES.boundZ, RULES.boundZ);
    this.position.y = Math.max(RULES.minHeight, this.position.y);
    this.dissolve(raid, r, dt);
    this.aim(dt);
  }

  /** The struggle's own shots, and the kick back to full speed. */
  private follow(raid: RaidView, r: PlayerView, dt: number): void {
    const held = r.act === 'struggle' || r.act === 'pinned', depth = r.x * this.attack, live = raid.phase === 'raid';
    this.freed += dt;
    if (this.inPhantom && raid.flow > 0.7) {
      this.inPhantom = false;
      this.kickLens.v += 210;
      this.kickDist.v -= 6;
      this.jolt(0.5);
    }
    if (live && held && depth > 0.2 && depth < LINE_AT) this.play('line', r, raid);
    else if (live && held) this.play('grapple', r, raid);
    const s = this.shot;
    if (!s || !live || (s.kind !== 'grapple' && s.kind !== 'line')) return;
    // Torn free: the lens stays for the arms flying off him, then runs with him.
    if (held && s.kind === 'line' && depth > LINE_AT + 0.6) {
      this.shot = null;
      this.play('grapple', r, raid);
      this.shot!.ease = 0;
      this.cut = true;
    } else if (!held && s.span > 1e8) {
      s.leave = 0.3;
      s.span = s.t + (this.freed < 0.1 ? 0.62 : 0.3);
    } else if (held && s.kind === 'grapple' && s.span < 1e8) {
      s.span = 1e9;
      s.leave = 0;
      this.cut = true;
    }
  }

  private begin(raid: RaidView, r: PlayerView): void {
    let mean = 0;
    for (const p of raid.players) if (p.onMat && p.side !== raid.raidingSide) mean += p.x;
    this.attack = Math.abs(mean) > 2 ? Math.sign(mean) : raid.raidingSide === 0 ? 1 : -1;
    this.base = this.controlYaw = this.heading = this.attack > 0 ? 0 : Math.PI;
    this.swing = this.swingRate = this.aim_ = 0;
    const set = (s: Spring, x: number) => { s.x = x; s.v = 0; };
    set(this.fx, r.x); set(this.fz, r.z); set(this.dist, 2.9); set(this.height, 1.6); set(this.lens, 50); set(this.tilt, 0); set(this.shoulder, 0.55); set(this.ahead, 2.3); set(this.lookY, 1);
    this.started = true;
    this.cut = true;
    if (raid.phase === 'intro') this.play('opening', r, raid);
  }

  private rig(raid: RaidView, r: PlayerView, dt: number): void {
    const { attack } = this, held = r.act === 'struggle' || r.act === 'pinned';
    const depth = r.x * attack, vHome = -r.vx * attack, speed = Math.hypot(r.vx, r.vz);
    this.rush = damp(this.rush, clamp((speed - 3) / 5, 0, 1), 5, dt);
    const earned = raid.tags > 0 || raid.bonusTaken || raid.crossedBaulk;
    if (held) this.home = Math.min(1, this.home + dt * 2.2);
    else if (vHome > 1.6 && depth > 0.2) this.home = Math.min(1, this.home + dt * (earned ? 3 : 1.5) * clamp(vHome / 4, 0.4, 1.2));
    else if (vHome < -1.2) this.home = Math.max(0, this.home - dt * 2);
    else if (depth < -0.5 && raid.phase === 'raid') this.home = Math.max(0, this.home - dt * 1.2);
    const home = smooth(0.15, 0.95, this.home);

    let pull = 0, sum = 0.6, close = 0, behind = 0, cx = 0, cz = 0, cw = 0.4;
    for (const p of raid.players) {
      if (!p.onMat || p.side === r.side || p.act === 'dejected' || p.act === 'celebrate') continue;
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), front = dx * attack;
      const w = 1 / (0.6 + d * d), bear = wrap(Math.atan2(dz, dx) - this.base);
      if (Math.abs(bear) < 1.9) { pull += w * clamp(bear, -1.1, 1.1); sum += w; }
      close = Math.max(close, 1 - d / 3);
      if (stature(p) > 1) behind = Math.max(behind, clamp(1.3 - d / 3.2, 0, 1) * smooth(0.8, -0.4, front));
      const q = w * (1 + p.intent);
      cx += dx * q; cz += dz * q; cw += q;
    }
    cx /= cw; cz /= cw;

    const edge = smooth(1.6, 4.4, Math.abs(r.z)), inward = -attack * Math.sign(r.z);
    const want = clamp((1 - home) * (1 - 0.6 * edge) * 0.45 * (pull / sum) + inward * edge * 0.3, -RULES.maxSwing, RULES.maxSwing);
    this.swingTo(raid, r, want, dt);
    this.steer(r, speed, dt);

    const f = this.yaw, fwX = Math.cos(f), fwZ = Math.sin(f), rtX = -fwZ, rtZ = fwX;
    const charge = r.act === 'charge' ? r.charge : 0;
    this.fx.to(r.x + clamp(r.vx, -7, 7) * 0.05, 13, dt);
    this.fz.to(r.z + clamp(r.vz, -7, 7) * 0.05, 13, dt);
    const gx = this.fx.x - r.x, gz = this.fz.x - r.z, slack = Math.hypot(gx, gz);
    if (slack > 0.9) { this.fx.x = r.x + (gx * 0.9) / slack; this.fz.x = r.z + (gz * 0.9) / slack; }

    const brink = home * smooth(1.5, 0.3, depth) * (held ? 0.4 : 1);
    const away = held ? clamp(depth + 1.5, 3.0, 4.4) : clamp(depth + 2.25, 3.8, 5.4) - 0.5 * brink;
    const pack = 2.9 + 0.2 * clamp(close, 0, 1) + this.rush * 0.2 + 1.0 * behind - charge * 0.5 + (r.awake ? 0.2 : 0);
    this.dist.to(pack + (away - pack) * home, 4.5 + 2 * home, dt);
    this.height.to(1.62 + 0.3 * behind - charge * 0.35 + ((held ? 1.15 : 1.6) - 1.62 - 0.3 * behind) * home - 0.75 * brink, 4.5, dt);
    this.lens.to(50 + this.rush * 5 - charge * 7 + home * 4 + (r.awake ? 3 : 0), 6, dt);
    this.shoulder.to((1 - home) * (0.55 * (1 - edge) + inward * -0.7 * edge), 3, dt);
    this.ahead.to((1 - home) * (2.3 - 1.3 * behind), 5, dt);
    this.lookY.to(0.98 - 0.12 * behind - home * (held ? 0.35 : 0.5) + 0.35 * brink, 5, dt);
    const lateral = r.vx * rtX + r.vz * rtZ;
    this.tilt.to(clamp(-lateral * 0.004, -0.025, 0.025) + charge * 0.03, 4, dt);
    const kd = this.kickDist.to(0, 13, dt), kl = this.kickLens.to(0, 13, dt), kr = this.kickRoll.to(0, 11, dt);
    const kx = this.kickX.to(0, 12, dt), kz = this.kickZ.to(0, 12, dt);

    const d = Math.max(1.9, this.dist.x + kd), off = this.shoulder.x, y = Math.max(0, r.y) * 0.5;
    this.position.set(this.fx.x - fwX * d + rtX * off, this.height.x + y, this.fz.x - fwZ * d + rtZ * off);
    const nx = this.position.x - r.x, nz = this.position.z - r.z, short = 2.35 - Math.hypot(nx, nz);
    if (short > 0) { this.position.x -= fwX * short; this.position.z -= fwZ * short; }
    const a = this.ahead.x;
    this.look.set(this.fx.x + fwX * a + home * clamp(cx, -2, 2) * 0.16 + kx, this.lookY.x + y, this.fz.x + fwZ * a + home * clamp(cz, -2, 2) * 0.16 + kz);
    this.fov = this.lens.x + kl;
    this.roll = this.tilt.x + kr;
    this.hold(r);
  }

  /** Picks the bearing with the clearest line of sight near the wished one, and moves to it no faster than the eye can follow. */
  private swingTo(raid: RaidView, r: PlayerView, want: number, dt: number): void {
    const d = this.dist.x, limit = RULES.maxSwing;
    let best = this.aim_, top = -Infinity;
    for (let i = 0; i < SWINGS; i++) {
      const off = -limit + (2 * limit * i) / (SWINGS - 1), a = this.base + off + Math.PI;
      const score = -1.5 * Math.abs(off - want) - 0.5 * Math.abs(off - this.aim_) - this.crowding(raid, r, Math.cos(a), Math.sin(a), d, 0.2);
      if (score > top) { top = score; best = off; }
    }
    const near = clamp(want, best - limit / (SWINGS - 1), best + limit / (SWINGS - 1));
    this.aim_ = best;
    const omega = 3.4, err = near - this.swing;
    this.swingRate = clamp(this.swingRate + (omega * omega * err - 2 * omega * this.swingRate) * dt, -RULES.maxYawRate, RULES.maxYawRate);
    this.swing = clamp(this.swing + this.swingRate * dt, -limit, limit);
  }

  /** Turns the lens just enough to keep the raider well inside the frame, whatever he does. */
  private hold(r: PlayerView): void {
    const p = this.position, l = this.look;
    const to = Math.atan2(r.z - p.z, r.x - p.x), at = Math.atan2(l.z - p.z, l.x - p.x), half = Math.tan((this.fov * Math.PI) / 360);
    const gap = wrap(to - at), most = Math.atan(half * this.aspect) * 0.66;
    if (Math.abs(gap) > most) {
      const turn = at + gap - Math.sign(gap) * most, d = Math.hypot(l.x - p.x, l.z - p.z);
      l.x = p.x + Math.cos(turn) * d;
      l.z = p.z + Math.sin(turn) * d;
    }
    const d = Math.max(0.5, Math.hypot(r.x - p.x, r.z - p.z)), run = Math.max(0.5, Math.hypot(l.x - p.x, l.z - p.z));
    const pitch = Math.atan2(l.y - p.y, run), head = Math.atan2(r.y + 1.95 - p.y, d) - Math.atan(half) * 0.92, foot = Math.atan2(r.y - p.y, d) + Math.atan(half) * 0.92;
    const next = head > foot ? (head + foot) / 2 : clamp(pitch, head, foot);
    l.y = p.y + Math.tan(next) * run;
  }

  private steer(r: PlayerView, speed: number, dt: number): void {
    const gap = wrap(this.yaw - this.controlYaw);
    if (speed < 0.8) {
      this.controlYaw = wrap(this.controlYaw + gap * (1 - Math.exp(-6 * dt)));
      this.turning = 0;
      return;
    }
    const h = Math.atan2(r.vz, r.vx);
    if (Math.abs(wrap(h - this.heading)) > 0.6) { this.turning = 0.3; this.heading = h; }
    this.heading = wrap(this.heading + wrap(h - this.heading) * (1 - Math.exp(-3 * dt)));
    this.turning = Math.max(0, this.turning - dt);
    this.controlYaw = wrap(this.controlYaw + gap * (1 - Math.exp((this.turning > 0 ? -7 : -1) * dt)));
  }

  private stage(raid: RaidView, r: PlayerView, dt: number): void {
    const s = this.shot;
    this.focus = damp(this.focus, s?.kind === 'hero' || s?.kind === 'awaken' ? 1 : s?.kind === 'line' ? 0.8 : s?.kind === 'opening' || s?.kind === 'grapple' ? 0.5 : 0, this.cut ? 1e3 : 6, dt);
    if (!s) return;
    s.t += dt;
    if (s.t >= s.span || (s.kind === 'opening' && raid.phase !== 'intro' && s.t > s.span * 0.9)) {
      if (s.kind === 'awaken') this.cut = true;
      this.shot = null;
      return;
    }
    let subject = r;
    for (const p of raid.players) if (p.id === s.subject) subject = p;
    const p = A, l = B, k = s.t / s.span, up = Math.max(0, subject.y) * 0.6;
    let fov = 46, roll = 0, w = 1;
    switch (s.kind) {
      case 'opening': {
        // Low and long behind him, up past the shoulder until the seven fill the lens, then settling into the play view.
        const f = this.yaw, fx = Math.cos(f), fz = Math.sin(f), rx = -fz, rz = fx;
        const rise = smooth(0, 0.62, k), settle = smooth(0.5, 1, k);
        const back = 3.6 - 2.05 * rise, side = s.side * (1.35 - 0.65 * rise) * (1 - settle) + 0.55 * settle, y = 0.42 + 1.1 * rise;
        p.set(subject.x - fx * back + rx * side, y, subject.z - fz * back + rz * side);
        l.set(subject.x + fx * 5, 1.35 - 0.25 * rise, subject.z + fz * 5 - rz * 0.1);
        fov = 33 + 6 * rise; roll = s.side * 0.07 * (1 - rise);
        w = 1 - settle;
        break;
      }
      case 'phantom': {
        const a = this.yaw + Math.PI + s.side * 0.5 * Math.sin(Math.PI * smooth(0, 1, k)), far = smooth(0.15, 0.95, this.home), d = 2.7 + (this.dist.x - 2.7) * far;
        p.set(subject.x + Math.cos(a) * d, 0.8 + 0.6 * far + up, subject.z + Math.sin(a) * d);
        l.set(subject.x - Math.cos(a) * 0.8, 0.92 - 0.35 * far + up, subject.z - Math.sin(a) * 0.8);
        fov = 54; roll = s.side * 0.04 * Math.sin(Math.PI * k);
        w = smooth(s.span, s.span - s.leave, s.t);
        break;
      }
      case 'grapple': {
        s.yaw = wrap(s.yaw + clamp(wrap(this.brace(raid, subject, s.yaw) - s.yaw), -0.5, 0.5) * (1 - Math.exp(-3 * dt)));
        const depth = subject.x * this.attack, tight = smooth(0.35, 1, raid.struggle), low = stature(subject) < 1.2 ? 1 : 0;
        const a = s.yaw, d = 2.95 + 0.12 * Math.min(4, this.holders(raid)) - 0.45 * tight, lead = clamp(depth, 0, 1) * 0.3;
        p.set(subject.x + Math.cos(a) * d, 0.62 - 0.16 * tight, subject.z + Math.sin(a) * d);
        l.set(subject.x - this.attack * lead, 0.86 - 0.34 * low + up, subject.z);
        fov = 45 - 4 * tight; roll = s.side * (0.03 + 0.05 * tight);
        w = s.leave > 0 ? smooth(s.span, s.span - s.leave, s.t) : 1;
        break;
      }
      case 'line': {
        const creep = smooth(0, 1.6, s.t), d = 2.55 - 0.3 * creep, mid = subject.x * 0.62;
        p.set(mid - this.attack * 0.55, 0.36 + 0.08 * creep, subject.z + s.side * d);
        l.set(mid - this.attack * 0.12, 0.6 + up, subject.z);
        fov = 50; roll = -s.side * this.attack * 0.05;
        w = s.leave > 0 ? smooth(s.span, s.span - s.leave, s.t) : 1;
        break;
      }
      case 'awaken': {
        const a = s.yaw - s.side * 0.2 * k, d = 2.7 - 0.45 * smooth(0, 1, k);
        p.set(subject.x + Math.cos(a) * d, 0.45 + 0.1 * k, subject.z + Math.sin(a) * d);
        l.set(subject.x, 1.12 + up, subject.z);
        fov = 50 - 4 * k; roll = s.side * (0.09 - 0.04 * k);
        break;
      }
      case 'hero': {
        s.yaw = wrap(s.yaw + clamp(wrap(this.stand(raid, subject, 3.7, s.yaw) - s.yaw), -0.6, 0.6) * (1 - Math.exp(-2.2 * dt)));
        const a = s.yaw + s.side * 0.10 * Math.min(1, s.t / 5), d = 3.5 - 0.6 * smooth(0, 2.4, s.t), low = stature(subject) < 1.2 ? 0.5 : 1;
        let lean = 0;
        for (const q of raid.players) if (q !== subject && q.side === subject.side) {
          const x = (q.x - subject.x) * -Math.sin(a) + (q.z - subject.z) * Math.cos(a);
          if (Math.abs(x) < 3.5) lean += x * 0.12;
        }
        this.lean = this.cut ? clamp(lean, -0.7, 0.7) : damp(this.lean, clamp(lean, -0.7, 0.7), 2, dt);
        p.set(subject.x + Math.cos(a) * d, 0.5 + 0.12 * smooth(0, 3, s.t), subject.z + Math.sin(a) * d);
        l.set(subject.x - Math.sin(a) * this.lean, 1.3 * low + up, subject.z + Math.cos(a) * this.lean);
        fov = 45; roll = s.side * 0.025;
        break;
      }
    }
    if (s.ease > 0) w *= smooth(0, s.ease, s.t);
    this.position.lerp(p, w);
    this.look.lerp(l, w);
    this.fov += (fov - this.fov) * w;
    this.roll += (roll - this.roll) * w;
    if (s.kind === 'phantom') this.hold(r);
  }

  private holders(raid: RaidView): number {
    let n = 0;
    for (const p of raid.players) if (p.act === 'hold') n++;
    return n;
  }

  /** Works out who stands between the lens and the man it follows, or in the lens itself. */
  private dissolve(raid: RaidView, r: PlayerView, dt: number): void {
    const p = this.position, P = raid.players;
    let s = r;
    if (this.shot) for (const q of P) if (q.id === this.shot.subject) s = q;
    const dx = s.x - p.x, dz = s.z - p.z, run = Math.max(0.1, Math.hypot(dx, dz)), ux = dx / run, uz = dz / run;
    const chest = (stature(s) > 1.2 ? 1.25 : 0.4) + s.y, down = this.shot?.kind === 'grapple' || this.shot?.kind === 'line', play = this.shot?.kind !== 'hero' && this.shot?.kind !== 'line' && this.shot?.kind !== 'grapple';
    for (let i = 0; i < P.length && i < SEATS; i++) {
      const q = P[i]!;
      if (q === s) { this.veil[i] = 0; continue; }
      const ex = q.x - p.x, ez = q.z - p.z, tall = q.y + stature(q), over = Math.max(0, p.y - tall);
      const away = Math.hypot(ex, ez, over), along = ex * ux + ez * uz, across = Math.abs(ex * uz - ez * ux);
      const ray = p.y + (chest - p.y) * (along / run);
      const inWay = along > 0.1 && along < run - 0.3 && ray < tall + 0.1 ? smooth(0.62, 0.34, across) : 0;
      if (down && q.act === 'hold') {
        // The arms on him are the picture, so only a body in the lens itself gives way.
        this.blocked[i] = 0;
        this.veil[i] = smooth(1.3, RULES.clearance, away);
        continue;
      }
      this.blocked[i] = this.cut ? inWay : damp(this.blocked[i]!, inWay, inWay > this.blocked[i]! ? 14 : 5, dt);
      const front = !play && along < run - 1.1 ? smooth(2.1, 1.4, across) : 0;
      this.veil[i] = Math.max(front, play && q.side === s.side ? smooth(2.7, 1.8, away) : smooth(play ? 1.45 : 1.7, RULES.clearance, away), this.blocked[i]! * (play ? 0.86 : 1));
    }
  }

  private aim(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    const s = this.trauma * this.trauma, t = this.age;
    const n = (k: number, f: number) => Math.sin(t * f + k * 1.7) * 0.6 + Math.sin(t * f * 1.93 + k * 4.1) * 0.4;
    M.lookAt(this.position, this.look, UP);
    this.quaternion.setFromRotationMatrix(M);
    Q.setFromAxisAngle(Z, this.roll + n(3, 41) * 0.028 * s);
    this.quaternion.multiply(Q);
    Q.set(n(2, 53) * 0.018 * s, n(1, 47) * 0.016 * s, 0, 1).normalize();
    this.quaternion.multiply(Q);
    this.fov = clamp(this.fov, 30, 74);
  }
}
