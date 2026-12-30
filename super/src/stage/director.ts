import * as THREE from 'three';
import type { GameEvent, PlayerView, RaidView } from '../contract';
import type { Film, Lens } from './film';
import { clamp, damp, smooth, wrap } from './shared';

export const RULES = {
  minHeight: 0.32, boundX: 10.1, boundZ: 7.4,
  /** The play view never leaves this cone about the attacking direction, so the stick never flips. */
  maxSwing: 0.03, maxYawRate: 0.2,
  /** Anybody this close to the lens is wholly dissolved. */
  clearance: 0.85,
} as const;

/** Where the lens hangs behind the raider: high enough to read the mat between the men, far enough to hold both side lines near him. */
/** `look` and `clear` aim low and to the right, so the play sits above and left of the thumb buttons. */
const PLAY = { back: 3.1, height: 1.85, ahead: 2.3, look: 0.58, shoulder: 0.5, clear: 0.32 } as const;

/** Facing home but still in the fight, the lens keeps close; it stands off to show the line once he runs. */
const FIGHT = { back: 3.5, rise: 0.15, over: 0.45, drop: -0.2, lag: 0, lens: -2 } as const;

/** Once he is held the lens drops to the height of the fight and comes in. */
const CLINCH = { height: 1.8, look: 0.45 } as const;

/** While a reach hangs in the air the lens sinks to the height of the hand. */
const STILL = { drop: 0.75, near: 0.5, lift: 0.35 } as const;

/** Behind a defender the lens stands off further, so the whole line, the raider and the way home are in one picture. */
const GUARD = { back: 4.1, height: 2.55, ahead: 3.0, look: 0.5, lens: 54 } as const;

/** The lens slides over to hold the raider and the man in his reach together, clear of the thumbs. */
const PAIR = { share: 0.55, most: 1.1, back: 0.3, pace: 3.5, under: 0.7, apart: 0.62, round: 1.6 } as const;

/** As the Zone opens the lens leans in through the dark, and is thrown back when the light returns. */
const OPENING = { near: 0.7, lens: -9, throw: 5.5, wide: 210 } as const;

/** Over a beaten man the lens lifts to show both of them, and never leaves the raider's back. */
const OVER = { rise: 1.15, back: 0.6, look: 0.25, pace: 7 } as const;

const SEATS = 16;
const SWINGS = 13;
const SIDESTEP = 1.3, SIDESTEPS = 6;
/** The same round a pile, where standing men are the wall. */
const ROUND = 2.1;
/** How much of a sidestep the aim goes along with: at 1 the lens never turns. */
const SLIDE = 0.85;

/** The struggle seen from the side, at the height of the men in it: his face, his reaching arm and the way home in one picture. */
const SIDE = { after: 0.3, far: 3.3, near: 2.8, high: 1.0, low: 0.62, chest: 0.95, floor: 0.42, home: 0.5, back: 7, behind: 6, face: 2.5, trunk: 0.36, first: 0.75, step: 0.17, orbit: 0.6, over: 1.15, rise: 0.25, lead: 0.4, loose: 0.08, turn: 4 } as const;

/** Each pull in a hold nudges the lens, harder the nearer it is to being decided. */
const PULL = { least: 0.02, lens: 34, edge: 50, jolt: 0.22, more: 0.2, back: 14 } as const;

/** A portrait looks over the men still lying there: what one costs in the way, and how far the lens lifts for them. */
const OVERLOOK = { cost: 0.08, rises: 0.8, out: 0.6, rise: 0.75, look: 0.5, back: 0.4 } as const;

/** A dive that goes past him towards the lens lands in the picture: the lens eases straight back and tips down, and never turns. */
const SLAM = { near: 3.5, past: 0.3, back: 0.9, rise: 0.25, look: 0.45, out: 11, home: 4 } as const;

/** Seconds from a catch to the picture of the men who made it: once one of them is getting up, and at the latest. */
const PROUD = { rising: 0.45, latest: 1.35, escaped: 0.22 } as const;

/** What makes a man in the way of a staged shot: hiding its subject, or standing in the lens. */
const ROOM = { near: 2.7, most: 1.7, keen: 4 } as const;
const COVERS = { keen: 0.75, view: 0.6, lens: 1.2, tall: 1.6, soon: [0.3, 0.6, 0.9], near: 3.2 } as const;

/** A man close to the lens who hides the raider thins out, but can still be seen coming. */
const THIN = { near: 2.8, far: 3.6, most: 0.6, beside: 0.7, apart: 1.1 } as const;

export type ShotKind = 'awaken' | 'clinch' | 'hero' | 'finale';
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
  awaken: [0.62, 0, 0, 3],
  clinch: [1e9, 0, 0, 2],
  hero: [1e9, 0, 0, 4],
  finale: [1e9, 0, 0, 5],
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
    case 'tackle': case 'whiff': case 'blown': return 1.1;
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
  /** Where each head is over the court, as x and z in the order of `raid.players`; NaN when nobody has drawn them. */
  readonly heads = new Float32Array(SEATS * 2).fill(NaN);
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

  /** The man a touch would land on now, or -1. */
  target = -1;

  private base = 0;
  private swing = 0;
  private swingRate = 0;
  private aim_ = 0;
  private home = 0;
  private flight = 0;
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
  private readonly pair = new Spring(0);
  private readonly under = new Spring(0);
  private readonly lookY = new Spring(1);
  private readonly sink = new Spring(0);
  private readonly loft = new Spring(0);
  private readonly lean_ = new Spring(0);
  private opening = false;
  private readonly kickDist = new Spring(0);
  private readonly kickLens = new Spring(0);
  private readonly slam = new Spring(0);
  private readonly kickRoll = new Spring(0);
  private readonly kickX = new Spring(0);
  private readonly kickZ = new Spring(0);
  private readonly blocked = new Float32Array(SEATS);
  private heldFor = 0;
  private looseFor = 0;
  private low = 0;
  private grip = 0;
  private readonly pull = new Spring(0);
  private rise = 0;
  private trauma = 0;
  private lean = 0;
  private above = 0;
  private room = 0;
  private shot: Shot | null = null;
  private readonly was = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 50, roll: 0 };
  private heading = 0;
  private turning = 0;
  private endAt = -1;
  private escaped = false;
  private finale = false;
  /** A planned shot that takes the place of the live camera, and the tick of it to show. */
  film: Film | null = null;
  filmTick = 0;
  private readonly frame: Lens = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0, roll: 0 };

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
  get staged(): ShotKind | 'film' | null {
    return this.film ? 'film' : this.shot?.kind ?? null;
  }

  reset(): void {
    this.started = false;
    this.shot = null;
    this.home = 0;
    this.endAt = -1;
    this.finale = false;
    this.trauma = 0;
    this.age = 0;
    this.opening = false;
    this.loft.x = this.loft.v = this.lean_.x = this.lean_.v = 0;
    this.focus = 0;
    this.rush = 0;
    this.blocked.fill(0);
    this.veil.fill(0);
    for (const k of [this.slam, this.kickDist, this.kickLens, this.kickRoll, this.kickX, this.kickZ]) k.x = k.v = 0;
    this.grip = this.pull.x = this.pull.v = 0;
  }

  private play(kind: ShotKind, subject: PlayerView, raid: RaidView): void {
    const [span, ease, leave, rank] = SPANS[kind];
    if (this.shot && (this.shot.kind === kind || SPANS[this.shot.kind][3] > rank)) return;
    const side = this.openSide(raid, subject);
    this.shot = { kind, t: 0, span, ease, leave, subject: subject.id, side, yaw: 0, from: { ...this.was } };
    if (kind === 'finale') this.shot.side = Math.sign(Math.cos(raid.players.find((p) => p.act !== 'dejected')!.yaw));
    if (kind === 'hero') this.shot.yaw = this.stand(raid, subject, 3.7, null);
    if (kind === 'clinch') { this.shot.yaw = this.beside(raid, subject); this.rise = 0; }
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
        this.struck = e.target;
        this.kickDist.v -= 2.4 * p;
        this.kickLens.v += 60 * p;
        const right = -Math.sin(yaw) * e.dirX + Math.cos(yaw) * e.dirZ;
        this.kickRoll.v += (right >= 0 ? -1 : 1) * 0.35 * p;
        this.kickX.v += e.dirX * 2.0 * p;
        this.kickZ.v += e.dirZ * 2.0 * p;
        this.jolt(0.15 + 0.25 * e.power);
        break;
      }
      case 'phantom':
        if (this.guard(raid, r)) break;
        this.kickLens.v -= 45;
        break;
      case 'awaken':
        if (e.actor === r.id) this.play('awaken', r, raid);
        this.jolt(0.35);
        break;
      case 'grab':
        this.jolt(0.6);
        this.kickLens.v -= 130;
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
  private crowding(raid: RaidView, s: PlayerView, cx: number, cz: number, d: number, lead: number, room = 1.5, over = false): number {
    let cost = 0;
    const lx = s.x + cx * d, lz = s.z + cz * d, held = raid.players.find((p) => p.raider) ?? s;
    for (const p of raid.players) {
      if (p.id === s.id) continue;
      const rises = over && p.act === 'hold' && raid.phase === 'result', out = rises ? OVERLOOK.out / (Math.hypot(p.x - held.x, p.z - held.z) || 1) : 0;
      const px = p.x + p.vx * lead + (p.x - held.x) * out, pz = p.z + p.vz * lead + (p.z - held.z) * out, dx = px - s.x, dz = pz - s.z;
      const along = dx * cx + dz * cz, across = Math.abs(dx * cz - dz * cx), tall = stature(p) > 1.2 && !(p.act === 'hold' && this.low > 0.5) ? 1 : rises ? OVERLOOK.rises : over ? OVERLOOK.cost : 0.35;
      if (along > 0.3 && along < d) cost += tall * clamp(1.25 - across / (0.62 + 0.25 * (along / d)), 0, 1) * (0.8 + 0.5 * (along / d));
      cost += tall * 0.9 * clamp(room - Math.hypot(px - lx, pz - lz), 0, 1);
    }
    return cost + Math.max(0, Math.abs(lx) - RULES.boundX) * 2 + Math.max(0, Math.abs(lz) - RULES.boundZ + 0.5) * 3;
  }

  /** How much of a hold a lens at a bearing misses: the held man behind a back, or the holder's face behind the held man. */
  private backs(raid: RaidView, r: PlayerView, cx: number, cz: number): number {
    let cost = 0;
    const own = raid.players.indexOf(r) * 2;
    for (const [i, p] of raid.players.entries()) if (p.act === 'hold') {
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz) || 1;
      const toward = (dx * cx + dz * cz) / d;
      cost += (toward > 0 ? SIDE.back : SIDE.behind) * toward * toward;
      const hx = this.heads[i * 2]! - (r.x + this.heads[own]!) / 2, hz = this.heads[i * 2 + 1]! - (r.z + this.heads[own + 1]!) / 2;
      if (hx * cx + hz * cz < 0.1) cost += SIDE.face * clamp(1 - Math.abs(hx * cz - hz * cx) / SIDE.trunk, 0, 1);
    }
    return cost;
  }

  /** How far a holder's back covers the held man from a bearing: 0 is in plain sight, 1 is right behind it. */
  private hidden(raid: RaidView, r: PlayerView, yaw: number): number {
    const cx = Math.cos(yaw), cz = Math.sin(yaw);
    let most = 0;
    for (const p of raid.players) if (p.act === 'hold') {
      const dx = p.x - r.x, dz = p.z - r.z;
      most = Math.max(most, smooth(0.1, 0.45, dx * cx + dz * cz) * smooth(0.8, 0.3, Math.abs(dx * cz - dz * cx)));
    }
    return most;
  }

  /** The bearing, to either side of the way home, from which the fewest backs hide a held man. */
  private beside(raid: RaidView, r: PlayerView, sides: readonly number[] = [1, -1]): number {
    const home = this.attack > 0 ? Math.PI : 0;
    const price = (a: number) => this.backs(raid, r, Math.cos(a), Math.sin(a)) + this.crowding(raid, r, Math.cos(a), Math.sin(a), SIDE.near, SIDE.lead, 1.1) + 0.5 * Math.abs(Math.abs(wrap(a - home)) - 1.25);
    const from = Math.atan2(this.position.z - r.z, this.position.x - r.x);
    let yaw = home + 1.25 * sides[0]!, cost = Infinity;
    for (const side of sides) for (let k = 0; k < 7; k++) {
      const a = home + side * (SIDE.first + k * SIDE.step), c = price(a) + SIDE.turn * Math.abs(wrap(a - from));
      if (c < cost) { cost = c; yaw = a; }
    }
    return yaw;
  }

  /** Cuts to the struggle once the grip has been seen to land, and back once he has been seen to break loose. */
  private clinch(raid: RaidView, r: PlayerView, me: PlayerView | null, dt: number): void {
    this.low = raid.low;
    const held = r.act === 'struggle' && raid.phase === 'raid' && !me;
    this.heldFor = held ? this.heldFor + dt : 0;
    this.looseFor = held || r.act === 'burst' ? 0 : this.looseFor + dt;
    if (this.heldFor > SIDE.after) this.play('clinch', r, raid);
    const pulled = raid.struggle - this.grip;
    this.grip = raid.struggle;
    if (this.shot?.kind === 'clinch' && held && Math.abs(pulled) >= PULL.least) {
      const edge = clamp(Math.abs(raid.struggle - 0.5) * 2, 0, 1);
      this.pull.v += Math.sign(pulled) * (PULL.lens + PULL.edge * edge);
      this.jolt(PULL.jolt + PULL.more * edge);
    }
    this.pull.to(0, PULL.back, dt);
    if (this.heldFor > SIDE.after) return;
    if (this.shot?.kind === 'clinch' && this.looseFor > SIDE.loose && raid.phase === 'raid') { this.shot = null; this.cut = true; }
  }

  /** Bearing from a subject to the best place for a portrait: his face, his side behind him, nobody in the way. */
  private stand(raid: RaidView, s: PlayerView, d: number, keep: number | null): number {
    const seen = this.chest[raid.players.indexOf(s)] ?? NaN, front = Number.isNaN(seen) ? s.yaw : seen;
    let best = front, top = -Infinity;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), turn = Math.abs(wrap(a - front));
      let score = -2 * Math.max(0, turn - 0.6) - 0.3 * Math.max(0, 0.35 - turn) - 1.8 * this.crowding(raid, s, cx, cz, d, 0, 2.3, true);
      if (keep !== null) score -= 0.9 * Math.abs(wrap(a - keep));
      let mates = 0;
      for (const p of raid.players) {
        if (p.id === s.id) continue;
        const dx = p.x - s.x, dz = p.z - s.z, back = -(dx * cx + dz * cz), across = Math.abs(dx * cz - dz * cx);
        if (p.side !== s.side) {
          if (stature(p) > 1.2 && back < 0.2 && back > -d - 0.5) score -= 1.6 * smooth(1.9, 0.9, across) + 3 * smooth(0.5, 1.6, -back) * smooth(3, 2, across);
          continue;
        }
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
    const opens = !this.started;
    if (opens) this.begin(raid, r);
    for (const e of events) this.onEvent(e, raid, r);
    if (this.film) { this.screen(this.film, raid, opens, dt); return; }
    const me = this.guard(raid, r);
    if (me) this.cover(me, r, dt);
    else this.rig(raid, r, dt);
    this.clinch(raid, r, me, dt);
    if (raid.phase === 'over' && !this.finale) {
      this.finale = true;
      if (raid.players.every((p) => p.onMat && p.x < 4)) this.play('finale', r, raid);
    }
    if (!this.finale && this.endAt >= 0 && this.age - this.endAt > (this.escaped ? PROUD.escaped : raid.players.some((p) => p.act === 'rise' && p.side !== r.side) ? PROUD.rising : PROUD.latest) && raid.phase !== 'raid') {
      let star: PlayerView = r, close = Infinity;
      if (!this.escaped) for (const p of raid.players) {
        const far = Math.hypot(p.x - r.x, p.z - r.z) + (p.act === 'hold' ? 6 : p.act === 'rise' ? -20 : 0);
        if (p.side !== r.side && p.onMat && (p.act === 'hold' || p.act === 'celebrate' || p.act === 'rise') && far < close) { close = far; star = p; }
      }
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

  private screen(film: Film, raid: RaidView, opens: boolean, dt: number): void {
    const f = film.at(this.filmTick, this.frame), { star, foe } = film.take;
    this.cut = opens;
    this.focus = 1;
    this.position.set(f.x, f.y, f.z);
    this.look.set(f.lx, f.ly, f.lz);
    this.fov = f.fov + this.kickLens.to(0, 13, dt) * 0.4;
    this.roll = f.roll + this.kickRoll.to(0, 11, dt) * 0.5;
    raid.players.forEach((q, i) => {
      const near = i !== star && i !== foe && Math.hypot(q.x - f.x, q.z - f.z) < (this.veil[i]! > 0.5 ? 1.3 : 1.05) ? 1 : 0;
      this.veil[i] = opens ? near : clamp(damp(this.veil[i]!, near, 16, dt), 0, 1);
    });
    this.aim(dt);
  }

  private guard(raid: RaidView, r: PlayerView): PlayerView | null {
    const me = raid.players[this.follow];
    return me && me.side !== r.side ? me : null;
  }

  /** The defending view: never turns, stays behind the player's own man, and backs off when the raider gets behind him. */
  private cover(me: PlayerView, r: PlayerView, dt: number): void {
    const face = -this.attack, gone = clamp((me.x - r.x) * face, 0, 3.4), apart = Math.abs(r.z - me.z);
    this.base = this.controlYaw = face > 0 ? 0 : Math.PI;
    this.swing = 0;
    this.home = 0;
    this.fx.to(me.x - face * gone, 7, dt);
    this.fz.to(me.z + clamp((r.z - me.z) * 0.45, -1.8, 1.8), 6, dt);
    this.dist.to(GUARD.back + 0.3 * Math.min(1, gone) + 0.18 * Math.max(0, apart - 2), 4, dt);
    this.height.to(GUARD.height + 0.16 * gone, 4, dt);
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
    set(this.fx, r.x); set(this.fz, r.z); set(this.dist, PLAY.back); set(this.height, PLAY.height); set(this.lens, 50); set(this.tilt, 0); set(this.shoulder, PLAY.shoulder); set(this.pair, 0); set(this.under, 0); set(this.ahead, PLAY.ahead); set(this.lookY, PLAY.look);
    this.started = true;
    this.cut = true;
    const me = this.guard(raid, r);
    if (me) {
      const face = -this.attack;
      set(this.fx, me.x - face * clamp((me.x - r.x) * face, 0, 2.4)); set(this.fz, me.z + clamp((r.z - me.z) * 0.45, -1.8, 1.8)); set(this.dist, GUARD.back); set(this.height, GUARD.height); set(this.lens, GUARD.lens); set(this.lookY, GUARD.look); set(this.ahead, GUARD.ahead);
    }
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

    let pull = 0, sum = 0.6, close = 0, behind = 0;
    for (const p of raid.players) {
      if (!p.onMat || p.side === r.side || p.act === 'dejected' || p.act === 'celebrate') continue;
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), front = dx * attack;
      const w = 1 / (0.6 + d * d), bear = wrap(Math.atan2(dz, dx) - this.base);
      if (Math.abs(bear) < 1.9) { pull += w * clamp(bear, -1.1, 1.1); sum += w; }
      close = Math.max(close, 1 - d / 3);
      if (stature(p) > 1) behind = Math.max(behind, clamp(1.3 - d / 3.2, 0, 1) * smooth(0.8, -0.4, front));
    }

    const fleeing = smooth(0.6, 2.4, vHome) * (1 - 0.85 * behind * smooth(3.6, 4.6, depth));
    this.flight = damp(this.flight, fleeing, fleeing > this.flight ? 14 : 1.6, dt);
    const run = this.flight, mix = (near: number, far: number): number => near + (far - near) * run;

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
    const away = held ? clamp(depth + 1.2, 2.8, 3.3) : mix(FIGHT.back, clamp(depth + 3.1, 4.1, 6)) * (raid.zone > 0 ? 0.75 : 1) - 0.1 * brink;
    const pack = PLAY.back + this.rush * 0.2 + 0.6 * behind + (r.awake ? 0.2 : 0);
    const sink = this.sink.to(raid.phase !== 'raid' || held ? 0 : raid.still ? 1 : raid.zone > 0 ? 0.8 : 0, raid.still ? 9 : 4, dt);
    this.dist.to(pack + (away - pack) * home, 4.5 + 5 * home, dt);
    this.height.to(PLAY.height + (held ? CLINCH.height - PLAY.height : mix(FIGHT.rise, 0.7)) * home + (held ? 0.35 : home > 0.5 ? mix(FIGHT.over, 0.95) : 0.95) * Math.min(1, behind), 4.5 + 2.5 * home, dt);
    this.lens.to(50 + this.rush * 5 + home * (held ? -3 : mix(FIGHT.lens, 4)) + (r.awake ? 3 : 0), 6, dt);
    this.shoulder.to(this.clear(raid, r, held ? ROUND : SIDESTEP, (1 - home) * (PLAY.shoulder * (1 - edge) + inward * -0.6 * edge), fwX, fwZ), 3.2, dt);
    this.ahead.to((1 - home) * (PLAY.ahead - behind) - (held ? 0 : mix(FIGHT.lag, 0.9) * home), 5 + 3 * home, dt);
    this.lookY.to(PLAY.look + home * (held ? CLINCH.look - PLAY.look : -mix(FIGHT.drop, 0.3)), 5, dt);
    const loft = this.loft.to(raid.broke > 0 ? 1 : 0, raid.broke > 0 ? OVER.pace : 4, dt), lean = this.lean_.to(raid.opening > 0 ? 1 : 0, raid.opening > 0 ? 7 : 20, dt);
    if (this.opening && raid.opening === 0 && raid.zone > 0) { this.kickLens.v += OPENING.wide; this.kickDist.v += OPENING.throw; this.jolt(0.45); }
    this.opening = raid.opening > 0;
    const lateral = r.vx * rtX + r.vz * rtZ;
    this.tilt.to(clamp(-lateral * 0.004, -0.025, 0.025), 4, dt);
    const prey = held || run > 0.5 ? undefined : raid.still && this.struck >= 0 ? raid.players[this.struck] : raid.players[this.target];
    if (!raid.still) this.struck = -1;
    const low = this.under.to(prey ? clamp((r.x - prey.x) * attack, 0, 1.8) : 0, PAIR.pace, dt);
    const slid = this.pair.to(prey ? this.beyond((prey.x - r.x) * rtX + (prey.z - r.z) * rtZ, (prey.x - r.x) * fwX + (prey.z - r.z) * fwZ) : 0, PAIR.pace, dt);
    const kd = this.kickDist.to(0, 13, dt), kl = this.kickLens.to(0, 13, dt), kr = this.kickRoll.to(0, 11, dt);
    const kx = this.kickX.to(0, 12, dt), kz = this.kickZ.to(0, 12, dt);

    const missed = !held && raid.players.some((p) => {
      const x = p.x - r.x, z = p.z - r.z;
      return p.side !== r.side && (p.act === 'whiff' || p.act === 'tackle') && Math.hypot(x, z) < SLAM.near && x * fwX + z * fwZ < -SLAM.past;
    });
    const slam = this.slam.to(missed ? 1 : 0, missed ? SLAM.out : SLAM.home, dt);

    const d = Math.max(1.9, this.dist.x + SLAM.back * slam + kd - STILL.near * sink - OPENING.near * lean + OVER.back * loft + PAIR.back * Math.abs(slid) + PAIR.under * low), off = this.shoulder.x + slid, y = Math.max(0, r.y) * 0.5;
    this.position.set(this.fx.x - fwX * d + rtX * off, this.height.x + SLAM.rise * slam + y - STILL.drop * sink + OVER.rise * loft, this.fz.x - fwZ * d + rtZ * off);
    const nx = this.position.x - r.x, nz = this.position.z - r.z, short = 2.35 - Math.hypot(nx, nz);
    if (short > 0) { this.position.x -= fwX * short; this.position.z -= fwZ * short; }
    const a = this.ahead.x;
    const slide = (off - slid) * SLIDE + slid + PLAY.clear;
    this.look.set(this.fx.x + fwX * a + rtX * slide + kx, this.lookY.x - SLAM.look * slam + y + STILL.lift * sink - OVER.look * loft, this.fz.x + fwZ * a + rtZ * slide + kz);
    this.fov = this.lens.x + kl + OPENING.lens * lean;
    this.roll = this.tilt.x + kr;
    this.hold(r);
  }

  /** How far to slide so that the raider's back does not cover the man in his reach, `across` to the right of him and `ahead`. */
  private beyond(across: number, ahead: number): number {
    const share = clamp(across * PAIR.share, -PAIR.most, PAIR.most);
    if (ahead < 0.3) return share;
    if (Math.abs(across) > 0.12) this.past = Math.sign(across);
    const d = this.dist.x, need = (PAIR.apart * (d + ahead) - Math.abs(across) * d) / ahead - this.past * this.shoulder.x;
    return Math.abs(share) >= need ? share : this.past * Math.min(PAIR.round, need);
  }
  private past = 1;
  /** The man just touched, while the picture hangs on him. */
  private struck = -1;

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

  /** The sidestep nearest the wished one that puts nobody between the lens and the raider. */
  private clear(raid: RaidView, r: PlayerView, most: number, want: number, fwX: number, fwZ: number): number {
    const d = this.dist.x;
    let best = want, low = Infinity;
    for (let i = -SIDESTEPS; i <= SIDESTEPS; i++) {
      const off = (i / SIDESTEPS) * most, x = -fwX * d - fwZ * off, z = -fwZ * d + fwX * off, run = Math.hypot(x, z);
      const cost = 1.4 * this.crowding(raid, r, x / run, z / run, run, 0.25) + 0.45 * Math.abs(off - want) + 0.35 * Math.abs(off - this.shoulder.x);
      if (cost < low) { low = cost; best = off; }
    }
    return best;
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
    this.focus = damp(this.focus, s ? 1 : 0, this.cut ? 1e3 : 6, dt);
    if (!s) return;
    s.t += dt;
    if (s.t >= s.span) {
      if (s.kind === 'awaken') this.cut = true;
      this.shot = null;
      return;
    }
    let subject = r;
    for (const p of raid.players) if (p.id === s.subject) subject = p;
    const p = A, l = B, k = s.t / s.span, up = Math.max(0, subject.y) * 0.6;
    let fov = 46, roll = 0, w = 1;
    switch (s.kind) {
      case 'awaken': {
        const a = s.yaw - s.side * 0.2 * k, d = 2.7 - 0.45 * smooth(0, 1, k);
        p.set(subject.x + Math.cos(a) * d, 0.45 + 0.1 * k, subject.z + Math.sin(a) * d);
        l.set(subject.x, 1.12 + up, subject.z);
        fov = 50 - 4 * k; roll = s.side * (0.09 - 0.04 * k);
        break;
      }
      case 'clinch': {
        const home = this.attack > 0 ? Math.PI : 0, off = wrap(this.beside(raid, subject, [Math.sign(wrap(s.yaw - home)) || 1]) - s.yaw);
        s.yaw = wrap(s.yaw + clamp(off * 2.5, -SIDE.orbit, SIDE.orbit) * smooth(0.5, 0.1, raid.low) * dt);
        const d = SIDE.far + (SIDE.near - SIDE.far) * smooth(0, 1.6, s.t), x = subject.x - this.attack * SIDE.home, low = raid.low;
        this.rise = damp(this.rise, this.hidden(raid, subject, s.yaw), 1 / SIDE.rise, dt);
        p.set(x + Math.cos(s.yaw) * d, SIDE.high + (SIDE.low - SIDE.high) * low + SIDE.over * this.rise, subject.z + Math.sin(s.yaw) * d);
        l.set(x, SIDE.chest + (SIDE.floor - SIDE.chest) * low, subject.z);
        fov = 46 - this.pull.x;
        break;
      }
      case 'finale': {
        const push = 1 - Math.exp(-s.t * 0.35), drift = Math.sin(s.t * 0.22) * 0.9;
        p.set((7.4 - 1.5 * push) * s.side, 1.0 + 0.15 * push, drift);
        l.set(0.4 * s.side, 1.25, -1.1 * s.side);
        fov = 40;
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
        let pile = 0;
        for (const q of raid.players) if (q !== subject && q.onMat && (stature(q) < 1.2 || q.act === 'hold')) {
          const x = q.x - subject.x, z = q.z - subject.z, along = x * Math.cos(a) + z * Math.sin(a);
          pile = Math.max(pile, smooth(0.2, 0.8, along) * smooth(1.6, 0.8, Math.abs(x * Math.sin(a) - z * Math.cos(a))));
        }
        this.above = this.cut ? pile : damp(this.above, pile, 2, dt);
        const near = d + OVERLOOK.back * this.above;
        let room = 0;
        for (const q of raid.players) if (q !== subject && q.onMat) {
          const x = q.x - subject.x, z = q.z - subject.z, along = x * Math.cos(a) + z * Math.sin(a), across = x * Math.sin(a) - z * Math.cos(a);
          if (along > 0 && along < near && Math.abs(across) < ROOM.near) room = Math.max(room, along + Math.sqrt(ROOM.near ** 2 - across ** 2) - near);
        }
        this.room = this.cut ? Math.min(room, ROOM.most) : damp(this.room, Math.min(room, ROOM.most), ROOM.keen, dt);
        const back = near + this.room;
        p.set(subject.x + Math.cos(a) * back, 0.5 + 0.12 * smooth(0, 3, s.t) + OVERLOOK.rise * this.above, subject.z + Math.sin(a) * back);
        l.set(subject.x - Math.sin(a) * this.lean, 1.22 * low + up - OVERLOOK.look * this.above, subject.z + Math.cos(a) * this.lean);
        fov = 45; roll = s.side * 0.025;
        break;
      }
    }
    if (s.ease > 0) w *= smooth(0, s.ease, s.t);
    this.position.lerp(p, w);
    this.look.lerp(l, w);
    this.fov += (fov - this.fov) * w;
    this.roll += (roll - this.roll) * w;
  }

  /** Works out who stands between the lens and the man it follows, or in the lens itself. */
  private dissolve(raid: RaidView, r: PlayerView, dt: number): void {
    if (this.shot?.kind === 'finale') { this.veil.fill(0); return; }
    const p = this.position, P = raid.players;
    let s = r;
    if (this.shot) for (const q of P) if (q.id === this.shot.subject) s = q;
    const dx = s.x - p.x, dz = s.z - p.z, run = Math.max(0.1, Math.hypot(dx, dz)), ux = dx / run, uz = dz / run;
    const chest = (stature(s) > 1.2 ? 1.25 : 0.4) + s.y, play = this.shot?.kind !== 'hero' && this.shot?.kind !== 'clinch', caught = P.some((q) => q.raider && q.act === 'struggle');
    for (let i = 0; i < P.length && i < SEATS; i++) {
      const q = P[i]!;
      if (q === s || (q.raider && play)) { this.veil[i] = 0; continue; }
      const ex = q.x - p.x, ez = q.z - p.z, tall = q.y + stature(q), over = Math.max(0, p.y - tall);
      const away = Math.hypot(ex, ez, over), along = ex * ux + ez * uz, across = Math.abs(ex * uz - ez * ux);
      const helping = q.act === 'hold' || !play && q.act === 'rise' || caught && q.side !== s.side && (q.act === 'tackle' || q.act === 'windup' || q.act === 'whiff' || q.act === 'move' && q.intent > COVERS.keen);
      const ray = p.y + (chest - p.y) * (along / run);
      const inWay = along > 0.1 && along < run - 0.3 && !helping && ray < tall + 0.1 ? smooth(0.62, 0.34, across) : 0;
      this.blocked[i] = this.cut ? inWay : damp(this.blocked[i]!, inWay, inWay > this.blocked[i]! ? 14 : 5, dt);
      const front = !play && along < run - 1.1 ? (this.shot?.kind === 'clinch' && !helping ? Math.max(smooth(2.3, 1.9, across), smooth(0.62, 0.55, along / run)) : smooth(1.0, 0.7, across)) : 0;
      const waiting = play && !q.onMat ? smooth(6.4, 5.6, away) : 0;
      const veil = Math.max(front, waiting, play && q.side === s.side && !helping ? smooth(3.6, 2.6, away) : smooth(play ? caught && !helping ? 2.4 : 1.45 : 2.7, play ? caught && !helping ? 1.7 : RULES.clearance : 2, away), play ? 0 : this.blocked[i]!);
      if (play && q.side !== s.side && q.onMat) { this.veil[i] = Math.max(veil, THIN.most * this.blocked[i]! * smooth(THIN.far, THIN.near, away) * smooth(THIN.beside, THIN.apart, run - along)); continue; }
      // In a staged shot the cut decides who is shown, whole or not at all. After it a man goes only if he covers the view, and returns only to join in.
      const was = this.veil[i]!, gone = was > 0.5, covers = !helping && this.blocked[i]! > COVERS.view || away < (tall > 1.2 && !helping ? COVERS.tall : COVERS.lens);
      const comes = this.cut && !play && !helping && tall > 1.2 && COVERS.soon.some((k) => Math.hypot(ex + q.vx * k, ez + q.vz * k) < COVERS.near);
      const hide = comes ? true : play || this.cut ? veil > (gone && !this.cut ? 0.2 : 0.45) : gone ? !helping || (caught ? away < COVERS.tall : veil > 0.2) : covers, goal = hide ? 1.02 : 0;
      this.veil[i] = this.cut ? Math.min(1, goal) : clamp(damp(was, goal, play ? 16 : 45, dt), 0, 1);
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
