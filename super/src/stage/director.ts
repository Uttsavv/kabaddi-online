import * as THREE from 'three';
import type { GameEvent, PlayerView, RaidView } from '../contract';
import { clamp, damp, smooth, wrap } from './shared';

export const RULES = {
  minHeight: 0.32, boundX: 10.1, boundZ: 7.4,
  /** The play view never leaves this cone about the attacking direction, so the stick never flips. */
  maxSwing: 0.12, maxYawRate: 0.5,
  /** Anybody this close to the lens is wholly dissolved. */
  clearance: 0.85,
} as const;

/** Where the lens hangs behind the raider: high enough to read the mat between the men, far enough to hold both side lines near him. */
const PLAY = { back: 4.5, height: 3.4, ahead: 2.1, look: 0.35 } as const;

/** Behind a defender the lens stands off further, so the whole line, the raider and the way home are in one picture. */
const GUARD = { back: 4.9, height: 3.7, ahead: 2.4, look: 0.2, lens: 52 } as const;

export const INTRO = 1.0;
const SEATS = 16;
const SWINGS = 13;

export type ShotKind = 'opening' | 'awaken' | 'phantom' | 'hero';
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
  phantom: [0.95, 0.22, 0.4, 2],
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

  /** The defender the camera stands behind, or -1 to stay with the raider. */
  follow = -1;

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
  private readonly dist = new Spring(PLAY.back);
  private readonly height = new Spring(PLAY.height);
  private readonly lens = new Spring(50);
  private readonly tilt = new Spring(0);
  private readonly shoulder = new Spring(0);
  private readonly ahead = new Spring(PLAY.ahead);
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
    this.shot = { kind, t: 0, span, ease, leave, subject: subject.id, side, yaw: 0, from: { ...this.was } };
    if (kind === 'opening') {
      const cost = (z: number) => this.crowding(raid, subject, -this.attack * 0.94, z * this.attack * 0.35, 3.8, 0);
      this.shot.side = cost(1) <= cost(-1) ? 1 : -1;
    }
    if (kind === 'hero') this.shot.yaw = this.stand(raid, subject, 3.7, null);
    if (kind === 'awaken') this.shot.yaw = this.stand(raid, subject, 2.4, null);
    if (ease === 0) this.cut = true;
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
        if (this.guard(raid, r)) break;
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
    const me = this.guard(raid, r);
    if (me) this.cover(me, r, dt);
    else this.rig(raid, r, dt);
    if (this.endAt >= 0 && this.age - this.endAt > 0.6 && raid.phase !== 'raid') {
      let star: PlayerView = r;
      if (!this.escaped) for (const p of raid.players) if (p.side !== r.side && p.onMat && (p.act === 'hold' || (p.act === 'celebrate' && star.act !== 'hold'))) star = p;
      if (Math.abs(star.x + star.vx * 0.4) > 8) {
        let near = Infinity;
        for (const p of raid.players) {
          const off = Math.abs(p.x) + (p.act === 'celebrate' ? 0 : 4);
          if (p !== star && p.onMat && p.act !== 'down' && off < near) { near = off; star = p; }
        }
      }
      this.play('hero', star, raid);
    }
    this.stage(raid, r, dt);
    this.position.x = clamp(this.position.x, -RULES.boundX, RULES.boundX);
    this.position.z = clamp(this.position.z, -RULES.boundZ, RULES.boundZ);
    this.position.y = Math.max(RULES.minHeight, this.position.y);
    this.dissolve(raid, me ?? r, dt);
    this.aim(dt);
  }

  private guard(raid: RaidView, r: PlayerView): PlayerView | null {
    const me = raid.players[this.follow];
    return me && me.side !== r.side ? me : null;
  }

  /** The defending view: never turns, stays behind the player's own man, and backs off when the raider gets behind him. */
  private cover(me: PlayerView, r: PlayerView, dt: number): void {
    const face = -this.attack, gone = clamp((me.x - r.x) * face, 0, 2.4), apart = Math.abs(r.z - me.z);
    this.base = this.controlYaw = face > 0 ? 0 : Math.PI;
    this.swing = 0;
    this.home = 0;
    this.fx.to(me.x - face * gone, 7, dt);
    this.fz.to(me.z + clamp((r.z - me.z) * 0.45, -1.8, 1.8), 6, dt);
    this.dist.to(GUARD.back + 0.18 * Math.max(0, apart - 2), 4, dt);
    this.height.to(GUARD.height, 4, dt);
    this.lens.to(GUARD.lens, 6, dt);
    this.lookY.to(GUARD.look, 5, dt);
    this.ahead.to(GUARD.ahead, 5, dt);
    const kick = this.kickLens.to(0, 13, dt), kx = this.kickX.to(0, 12, dt), kz = this.kickZ.to(0, 12, dt);
    this.kickDist.to(0, 13, dt);
    this.position.set(this.fx.x - face * this.dist.x, this.height.x, this.fz.x);
    this.look.set(this.fx.x + face * this.ahead.x + kx, this.lookY.x, this.fz.x + kz);
    this.fov = this.lens.x + kick * 0.4;
    this.roll = this.kickRoll.to(0, 11, dt) * 0.4;
    this.hold(me);
  }

  private begin(raid: RaidView, r: PlayerView): void {
    let mean = 0;
    for (const p of raid.players) if (p.onMat && p.side !== raid.raidingSide) mean += p.x;
    this.attack = Math.abs(mean) > 2 ? Math.sign(mean) : raid.raidingSide === 0 ? 1 : -1;
    this.base = this.controlYaw = this.heading = this.attack > 0 ? 0 : Math.PI;
    this.swing = this.swingRate = this.aim_ = 0;
    const set = (s: Spring, x: number) => { s.x = x; s.v = 0; };
    set(this.fx, r.x); set(this.fz, r.z); set(this.dist, PLAY.back); set(this.height, PLAY.height); set(this.lens, 50); set(this.tilt, 0); set(this.shoulder, 0); set(this.ahead, PLAY.ahead); set(this.lookY, PLAY.look);
    this.started = true;
    this.cut = true;
    const me = this.guard(raid, r);
    if (me) {
      const face = -this.attack;
      set(this.fx, me.x - face * clamp((me.x - r.x) * face, 0, 2.4)); set(this.fz, me.z + clamp((r.z - me.z) * 0.45, -1.8, 1.8)); set(this.dist, GUARD.back); set(this.height, GUARD.height); set(this.lens, GUARD.lens); set(this.lookY, GUARD.look); set(this.ahead, GUARD.ahead);
    } else if (raid.phase === 'intro') this.play('opening', r, raid);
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
    this.fx.to(r.x + clamp(r.vx, -7, 7) * 0.05, 13, dt);
    this.fz.to(r.z + clamp(r.vz, -7, 7) * 0.05, 13, dt);
    const gx = this.fx.x - r.x, gz = this.fz.x - r.z, slack = Math.hypot(gx, gz);
    if (slack > 0.9) { this.fx.x = r.x + (gx * 0.9) / slack; this.fz.x = r.z + (gz * 0.9) / slack; }

    const brink = home * smooth(1.5, 0.3, depth) * (held ? 0.4 : 1);
    const away = held ? clamp(depth + 1.5, 3.0, 4.4) : clamp(depth + 2.9, 5, 6.6) - 0.5 * brink;
    const pack = PLAY.back + this.rush * 0.2 + 0.6 * behind + (r.awake ? 0.2 : 0);
    this.dist.to(pack + (away - pack) * home, 4.5 + 2 * home, dt);
    this.height.to(PLAY.height + (held ? -1 : 0) * home, 4.5, dt);
    this.lens.to(50 + this.rush * 5 + home * 4 + (r.awake ? 3 : 0), 6, dt);
    this.shoulder.to(0, 3, dt);
    this.ahead.to((1 - home) * (PLAY.ahead - behind), 5, dt);
    this.lookY.to(PLAY.look + home * (held ? 0.35 : 0.1), 5, dt);
    const lateral = r.vx * rtX + r.vz * rtZ;
    this.tilt.to(clamp(-lateral * 0.004, -0.025, 0.025), 4, dt);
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
    this.focus = damp(this.focus, s?.kind === 'hero' || s?.kind === 'awaken' ? 1 : s?.kind === 'opening' ? 0.5 : 0, this.cut ? 1e3 : 6, dt);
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
        const back = 3.6 - 2.05 * rise, side = s.side * (1.35 - 0.65 * rise) * (1 - settle) , y = 0.42 + 1.1 * rise;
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
        l.set(subject.x - Math.sin(a) * this.lean, 1.22 * low + up, subject.z + Math.cos(a) * this.lean);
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

  /** Works out who stands between the lens and the man it follows, or in the lens itself. */
  private dissolve(raid: RaidView, r: PlayerView, dt: number): void {
    const p = this.position, P = raid.players;
    let s = r;
    if (this.shot) for (const q of P) if (q.id === this.shot.subject) s = q;
    const dx = s.x - p.x, dz = s.z - p.z, run = Math.max(0.1, Math.hypot(dx, dz)), ux = dx / run, uz = dz / run;
    const chest = (stature(s) > 1.2 ? 1.25 : 0.4) + s.y, play = this.shot?.kind !== 'hero';
    for (let i = 0; i < P.length && i < SEATS; i++) {
      const q = P[i]!;
      if (q === s || q.raider) { this.veil[i] = 0; continue; }
      const ex = q.x - p.x, ez = q.z - p.z, tall = q.y + stature(q), over = Math.max(0, p.y - tall);
      const away = Math.hypot(ex, ez, over), along = ex * ux + ez * uz, across = Math.abs(ex * uz - ez * ux);
      const ray = p.y + (chest - p.y) * (along / run);
      const inWay = along > 0.1 && along < run - 0.3 && q.act !== 'hold' && ray < tall + 0.1 ? smooth(0.62, 0.34, across) : 0;
      this.blocked[i] = this.cut ? inWay : damp(this.blocked[i]!, inWay, inWay > this.blocked[i]! ? 14 : 5, dt);
      const front = !play && along < run - 1.1 ? smooth(2.1, 1.4, across) : 0;
      this.veil[i] = Math.max(front, play && q.side === s.side ? smooth(4.8, 3.6, away) : smooth(play ? 1.45 : 1.7, RULES.clearance, away), this.blocked[i]! * (play ? 0.55 : 1));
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
