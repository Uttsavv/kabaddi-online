import * as THREE from 'three';
import { COURT, headingOf, type GameEvent, type PlayerView, type RaidView } from '../contract';
import { clamp, damp, smooth, wrap } from './shared';

/** The play view. It stands in the raider's own half, looks up the court and never turns. */
export const RIG = {
  /** Metres above the mat, metres behind the point it looks at, and the height of that point. */
  height: 3.7, back: 6.4, aim: 1.0,
  /** Metres the look point sits ahead of the raider, before he reaches the defence and once he is among them. */
  lead: [2.4, 0.9],
  /** Half the width of the picture over its distance, so every screen shape sees the same width of mat. */
  spread: 0.76,
  /** Share of his movement the lens makes with him, along the court and across it. */
  followX: 0.92, followZ: 0.62,
  /** Metres the look point drops for each unit of picture a tall screen adds. */
  tip: 5,
  /** Metres of mat kept in frame behind him. */
  behind: 2.3,
  /** Metres of mat kept in frame to each side of him on his way in, and once he is among them. */
  room: [13, 4.05],
  /** How far it may back away to keep everybody in. */
  widest: 1.6,
  /** How far it may close in when the defence has closed in on him. */
  nearest: 0.62,
} as const;

/** The view of somebody who plays: low behind his own man, over the right shoulder, and he turns it himself. */
export const CHASE = {
  /** Metres behind the shoulder, the height of the shoulder, and how far right of it the lens stands. */
  back: 3.2, height: 1.5, shoulder: 0.62,
  /** The same while he defends: further aside and higher, or his own back would hide the raider. */
  guard: { back: 3.7, height: 1.75, shoulder: 1.05 },
  /** The same while hands are on him, when who holds him matters more than where he looks. */
  held: { back: 3.7, shoulder: 0.15, tilt: 0.12, round: 0.6, tight: 0.8 },
  /** What a clean dodge or a jump does to it: down by the mat, close, wide and tilted, looking up at him. */
  soar: { back: -0.7, height: -0.75, tilt: -0.2, wide: 1.2, roll: 0.09, rest: 6 },
  /** Half the width of the picture over its distance. */
  spread: 0.86,
  /** Radians the view looks down by itself, and how far it can be tipped. */
  tilt: 0.17, tip: [-0.12, 0.75],
  /** Seconds without a hand on the view before it helps: raiding, and defending, where it stays on the raider. */
  patience: [1.6, 0.5],
  /** How fast it helps, per second: towards the men near him, home when he runs, and onto the raider. */
  help: { near: 1.3, home: 5, raider: 5 },
  /** Radians a second it never turns faster than by itself. */
  fastest: 4.2,
  /** Metres from the lens inside which a body in the way is all but gone. */
  clear: 1.5,
} as const;

/** The walls of boards the lens must stay inside. */
export const ROOM = { x: 12.6, z: 10.3, floor: 0.4 } as const;
const SEATS = 16;
/** How far right of the middle the man of a composed shot stands, as a share of half the picture. */
const ASIDE = 0.46;
/** Parts of the frame that people have to stay inside, clear of the breath bar above. */
const EDGE = { side: 0.97, top: 0.88, bottom: -0.97 } as const;

export type ShotKind = 'face' | 'team' | 'hero';
interface Shot {
  kind: ShotKind;
  t: number;
  span: number;
  subject: number;
  yaw: number;
  side: number;
}

class Spring {
  v = 0;
  constructor(public x: number) {}
  set(x: number): void { this.x = x; this.v = 0; }
  to(target: number, omega: number, dt: number): number {
    const a = this.x - target, k = (this.v + omega * a) * dt, e = Math.exp(-omega * dt);
    this.v = (this.v - omega * k) * e;
    this.x = target + (a + k) * e;
    return this.x;
  }
}

const UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4();
const AXIS = new THREE.Vector3(0, 0, 1);
const ROLL = new THREE.Quaternion();
interface Lens { far: number; cos: number; sin: number }
const lens = ({ height, back }: { height: number; back: number }): Lens => { const far = Math.hypot(back, height - RIG.aim); return { far, cos: back / far, sin: (height - RIG.aim) / far }; };
const RAID = lens(RIG);
const defender = (raid: RaidView, p: PlayerView): boolean => p.onMat && p.side !== raid.raidingSide && p.act !== 'touched' && p.act !== 'bench';
const low = (p: PlayerView): boolean => p.act === 'down' || p.act === 'pinned';
const stature = (p: PlayerView): number => (low(p) ? 0.5 : p.act === 'slide' || p.act === 'tackle' || p.act === 'whiff' || p.act === 'hold' ? 1.2 : 1.85);

/** The man the person at this screen steers. */
const mine = (raid: RaidView): PlayerView | null => (raid.me !== undefined && raid.me >= 0 ? raid.players[raid.me] ?? null : null);

/** Places the camera: one steady rig while the ball is live, and up to two composed shots once play has stopped. */
export class Director {
  readonly position = new THREE.Vector3(-RIG.back, RIG.height, 0);
  readonly look = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  /** How much of each player to thin out, in the order of `raid.players`. */
  readonly veil = new Float32Array(SEATS);
  /** Which way each chest points, in the order of `raid.players`; NaN falls back on the yaw. */
  readonly chest = new Float32Array(SEATS).fill(NaN);
  /** Contract yaw of the view. The stick is read against it. */
  yaw = 0;
  /** Degrees, top to bottom. */
  fov = 32;
  aspect = 844 / 390;
  /** Set on frames that cut instead of moving. */
  cut = false;
  /** How far the background falls out of focus, 0 in play. */
  focus = 0;
  /** 0 to 1 while a clean dodge holds the hall's breath. */
  hush = 0;
  /** Speed to play the bodies at, below 1 only in the shot of an earned moment. */
  pace = 1;

  private started = false;
  private readonly x = new Spring(0);
  private readonly z = new Spring(0);
  private readonly away = new Spring(1);
  private readonly close = new Spring(0);
  /** His pace along the court, smoothed, so the lens leads him instead of trailing. */
  private drift = 0;
  private shot: Shot | null = null;
  private need = 1;
  private sinceEnd = -1;
  private raiderWon = false;
  private earned = false;
  private clean = false;
  private soar = 0;
  private soarSide = 1;
  private soarRest: number = CHASE.soar.rest;
  private readonly tight = new Spring(1);
  /** False while one raid runs straight into the next: only an earned moment gets a composed shot. */
  portraits = true;
  /** Somebody plays, so the view is from behind his man. */
  private chasing = false;
  private guarding = false;
  private readonly pivot = [new Spring(0), new Spring(0), new Spring(0)] as const;
  private readonly boom = new Spring(CHASE.back);
  private readonly over = new Spring(CHASE.shoulder);
  private readonly swing = new Spring(0);
  private tilt: number = CHASE.tilt;
  private onto = -1;
  /** Seconds since he last turned the view, and how long he has been running for home. */
  private idle = 60;
  private homeFor = 0;
  /** The view is turning by itself faster than a thumb could follow, so a stick already held keeps its meaning. */
  swinging = false;

  get staged(): ShotKind | null { return this.shot?.kind ?? null; }
  /** Id of the man a composed shot is about, or -1. */
  get star(): number { return this.shot?.subject ?? -1; }

  /** Turns the view by hand, in radians: right and down. */
  turn(right: number, down: number): void {
    if (!right && !down) return;
    this.yaw = wrap(this.yaw + right);
    this.tilt = clamp(this.tilt + down, CHASE.tip[0], CHASE.tip[1]);
    this.swing.v = this.idle = 0;
  }

  reset(): void {
    this.started = this.clean = this.earned = false;
    this.shot = null;
    this.sinceEnd = -1;
    this.focus = this.hush = this.soar = 0;
    this.pace = 1;
    this.veil.fill(0);
  }

  /** `earned` marks a super raid, a super tackle or an all out. */
  update(raid: RaidView, events: readonly GameEvent[], dt: number, earned = false): void {
    dt = Math.min(dt, 1 / 15);
    this.cut = false;
    let r: PlayerView | null = null;
    for (const p of raid.players) if (p.raider) r = p;
    if (!r) return;
    const fresh = !this.started;
    if (fresh) {
      this.started = this.cut = true;
      this.chasing = mine(raid) !== null;
      this.guarding = mine(raid)?.side === 1 - raid.raidingSide;
      this.yaw = (headingOf(raid) > 0) === this.guarding ? Math.PI : 0;
      this.tilt = CHASE.tilt;
      this.homeFor = 0;
    }
    for (const e of events) {
      if (e.kind === 'perfect') this.clean = true;
      else if (e.kind === 'raidEnd') {
        this.sinceEnd = 0;
        this.raiderWon = e.result === 'escape' || e.result === 'empty';
      }
    }
    if (earned) this.earned = true;
    if (raid.flow > 0.8) this.clean = false;
    this.hush = damp(this.hush, this.clean ? 1 : 0, this.clean ? 18 : 7, dt);
    if (this.chasing) this.chase(raid, r, mine(raid) ?? r, dt, fresh); else this.rig(raid, r, dt, fresh);
    if (this.sinceEnd >= 0 && raid.phase !== 'raid') {
      this.sinceEnd += dt;
      this.stage(raid, r, dt);
    }
    this.thin(raid, r, dt);
    M.lookAt(this.position, this.look, UP);
    this.quaternion.setFromRotationMatrix(M).multiply(ROLL.setFromAxisAngle(AXIS, this.soar * this.soarSide * CHASE.soar.roll));
  }

  private rig(raid: RaidView, r: PlayerView, dt: number, fresh: boolean): void {
    const f = Math.cos(this.yaw), held = r.act === 'struggle' || r.act === 'pinned', depth = r.x * f;
    const x = f * (Math.max(-2.6, depth) * RIG.followX + RIG.lead[0] + (RIG.lead[1] - RIG.lead[0]) * smooth(-0.5, 4.5, depth)), z = r.z * RIG.followZ;
    const grip = held ? 1 : 0.1 * this.hush;
    const wide = this.fit(raid, x, z, f);
    if (fresh) {
      this.x.set(x); this.z.set(z); this.away.set(raid.phase === 'intro' ? wide * 1.1 : wide); this.close.set(0);
    }
    this.drift = fresh ? 0 : damp(this.drift, clamp(r.vx, -6.3, 6.3), 8, dt);
    this.x.to(x + this.drift * 0.3, 5, dt);
    this.z.to(z, 4, dt);
    this.away.to(held ? 0.8 + 0.2 * smooth(3.6, 2, depth) : wide, wide > this.away.x ? 4 : 1.6, dt);
    const near = this.close.to(grip, held ? 2.6 : 4, dt), d = RAID.far * this.away.x * (1 - 0.3 * near * smooth(2, 3.6, depth));
    this.look.set(this.x.x + (r.x - this.x.x) * near * 0.6 - f * near * smooth(3.6, 2, depth), RIG.aim, this.z.x + (r.z - this.z.x) * near * 0.85);
    this.place(RAID, f, d);
  }

  private place(from: Lens, f: number, d: number): void {
    this.position.set(this.look.x - f * from.cos * d, this.look.y + from.sin * d, this.look.z);
    this.look.y -= (this.tip() * d) / from.far;
    this.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.tall()));
    this.focus = 0;
    this.pace = 1;
  }

  private chase(raid: RaidView, r: PlayerView, me: PlayerView, dt: number, fresh: boolean): void {
    const held = r.act === 'struggle' || r.act === 'pinned', gripped = held && (me === r || me.act === 'hold');
    const [px, py, pz] = this.pivot, at = me === r ? CHASE : CHASE.guard, y = at.height * (low(me) ? 0.6 : 1) + me.y * 0.55;
    if (fresh) { px.set(me.x); py.set(y); pz.set(me.z); this.boom.set(at.back); this.over.set(at.shoulder); }
    const quick = me.id === this.onto || fresh ? 22 : 9;
    if (Math.hypot(me.x - px.x, me.z - pz.x) < 0.12) this.onto = me.id;
    if (fresh) this.onto = me.id;
    // Leading by the spring's own lag keeps a man at full tilt where he stands in the picture.
    px.to(me.x + (me.vx * 1.4) / quick, quick, dt); py.to(y, 12, dt); pz.to(me.z + (me.vz * 1.4) / quick, quick, dt);
    this.idle += dt;
    this.help(raid, r, me, held, dt);
    const flies = me === r && (me.act === 'leap' || (this.clean && (this.soarRest > CHASE.soar.rest || this.soar > 0.5)));
    this.soarRest = flies ? 0 : this.soarRest + dt;
    if (flies && this.soar < 0.05) this.soarSide = me.vx * Math.sin(this.yaw) - me.vz * Math.cos(this.yaw) > 0 ? 1 : -1;
    this.soar = damp(this.soar, flies ? 1 : 0, flies ? 10 : 4.5, dt);
    const { soar } = CHASE, up = this.soar;
    const d = soar.back * up + this.boom.to(gripped ? CHASE.held.back : at.back, 4, dt), o = this.over.to(gripped ? CHASE.held.shoulder : at.shoulder, 4, dt);
    const tilt = clamp(this.tilt + (gripped ? CHASE.held.tilt - CHASE.tilt : 0) + soar.tilt * up, CHASE.tip[0] + soar.tilt * up, CHASE.tip[1]);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), flat = Math.cos(tilt);
    this.look.set(px.x - s * o, py.x + soar.height * up, pz.x + c * o);
    this.position.set(this.look.x - c * flat * d, Math.max(ROOM.floor, this.look.y + Math.sin(tilt) * d), this.look.z - s * flat * d);
    this.position.x = clamp(this.position.x, -ROOM.x, ROOM.x);
    this.position.z = clamp(this.position.z, -ROOM.z, ROOM.z);
    this.look.x += c * 2; this.look.z += s * 2; this.look.y -= Math.tan(tilt) * 2 - 0.3 * up;
    this.fov = THREE.MathUtils.radToDeg(2 * Math.atan(clamp(CHASE.spread / this.aspect, 0.38, 0.75) * (1 + (soar.wide - 1) * up) * this.tight.to(held ? CHASE.held.tight : 1, 5, dt)));
    this.focus = 0;
    this.pace = 1;
  }

  /** Points the view where it is needed once he has left it alone: at the raider, at the men near him, or home. */
  private help(raid: RaidView, r: PlayerView, me: PlayerView, held: boolean, dt: number): void {
    const home = headingOf(raid) > 0 ? Math.PI : 0, up = wrap(home + Math.PI), fast = Math.hypot(me.vx, me.vz);
    let want = this.yaw, rate = 0;
    if (me !== r) {
      if (Math.hypot(r.x - me.x, r.z - me.z) > 0.8) { want = Math.atan2(r.z - me.z, r.x - me.x); rate = CHASE.help.raider; }
    } else if (held) { want = home + this.round(raid, r, home); rate = CHASE.help.near; }
    else {
      const runs = fast > 1.2 && (raid.tags > 0 || raid.bonusTaken) && Math.abs(wrap(Math.atan2(me.vz, me.vx) - home)) < 1.1 && me.x * Math.cos(home) < -0.3;
      this.homeFor = runs ? this.homeFor + dt : Math.max(0, this.homeFor - 2 * dt);
      if (this.homeFor > 0.3) { want = home; rate = CHASE.help.home; }
      else if (!runs) {
        let x = Math.cos(up) * 1.2, z = 0;
        for (const p of raid.players) {
          if (!defender(raid, p)) continue;
          const dx = p.x - me.x, dz = p.z - me.z, far = Math.max(0.6, Math.hypot(dx, dz)), w = (p.act === 'windup' ? 3 : 1) / (far * far);
          x += (dx / far) * w; z += (dz / far) * w;
        }
        want = up + clamp(wrap(Math.atan2(z, x) - up), -0.8, 0.8);
        rate = CHASE.help.near;
      }
    }
    if (held ? this.idle < 0.4 : this.idle < CHASE.patience[me === r ? 0 : 1]) rate = 0;
    const off = wrap(want - this.yaw);
    this.swinging = rate === CHASE.help.home && Math.abs(off) > 0.15;
    if (!rate) { this.swing.v = 0; return; }
    this.swing.x = 0;
    this.yaw = wrap(this.yaw + clamp(this.swing.to(off, rate, dt), -CHASE.fastest * dt, CHASE.fastest * dt));
    this.tilt += (CHASE.tilt - this.tilt) * (1 - Math.exp(-dt));
  }

  /** To which side of the way home the view goes round a held man: the one with fewer backs in the way. */
  private round(raid: RaidView, r: PlayerView, home: number): number {
    let side = 0;
    for (const p of raid.players) if (p.act === 'hold') side += (p.x - r.x) * Math.sin(home) - (p.z - r.z) * Math.cos(home);
    return (side > 0 ? -1 : 1) * CHASE.held.round;
  }

  /** Metres a tall screen looks further down, so what it gains is mat and not seats. */
  private tip(): number {
    return RIG.tip * Math.max(0, this.tall() - 0.35);
  }

  /** Tangent of half the picture's height. */
  private tall(): number {
    return clamp(RIG.spread / this.aspect, 0.25, 0.7);
  }

  /** How far back, as a share of the usual distance, the lens must stand for every man, both side lines beside the raider and the mat behind him. */
  private fit(raid: RaidView, x: number, z: number, f: number): number {
    const hold = this.holder(RAID, x, z, f, RIG.nearest);
    const r = raid.players.find((p) => p.raider)!, room = RIG.room[0] + (RIG.room[1] - RIG.room[0]) * smooth(1.2, 4.2, r.x * f);
    const near = (pz: number): number => clamp(pz, r.z - room, r.z + room);
    for (const p of raid.players) {
      if (p.raider) {
        for (const s of [-1, 1]) hold(p.x, 0, near(s * COURT.halfWidth));
        hold(p.x - f * Math.min(RIG.behind, Math.max(0, p.x * f) + 0.4), 0, p.z);
        hold(p.x, 1.9, p.z);
      } else if (defender(raid, p)) {
        hold(p.x, 0, near(p.z));
        hold(p.x, 1.85, near(p.z));
      }
    }
    return Math.min(RIG.widest, this.need);
  }

  /** Returns a function that backs `need` away until a point is inside the frame. */
  private holder(from: Lens, x: number, z: number, f: number, least: number): (px: number, py: number, pz: number) => void {
    const tall = this.tall(), side = tall * this.aspect * EDGE.side, over = tall * EDGE.top, under = -tall * EDGE.bottom;
    const down = Math.atan2(from.sin * from.far + this.tip(), from.cos * from.far), c = Math.cos(down), s = Math.sin(down), k = from.cos * c + from.sin * s, q = from.cos * s - from.sin * c;
    this.need = least;
    return (px, py, pz) => {
      const dx = (px - x) * f, dy = py - RIG.aim, along = dx * c - dy * s, up = dx * s + dy * c;
      this.need = Math.max(this.need, Math.max((Math.abs(pz - z) / side - along) / k, (up - over * along) / (over * k - q), (-up - under * along) / (under * k + q)) / from.far);
    };
  }

  private open(kind: ShotKind, span: number, subject: PlayerView, raid: RaidView): void {
    const from = this.shot?.yaw ?? null, d = kind === 'team' ? 6 : 3.4;
    this.shot = { kind, t: 0, span, subject: subject.id, yaw: 0, side: subject.z > 0 ? -1 : 1 };
    this.shot.yaw = this.stand(raid, subject, d, kind === 'team' ? 0.5 : 0.25, from);
    this.cut = true;
  }

  private stage(raid: RaidView, r: PlayerView, dt: number): void {
    const wait = this.raiderWon ? 0.75 : 1.1, rest = raid.phase === 'over' || (raid as { interval?: boolean }).interval === true;
    if (!this.portraits && !this.earned && !rest) return;
    if (!this.shot && this.sinceEnd > wait) this.open(this.earned ? 'hero' : 'face', this.earned ? 3.6 : 2.6, this.winner(raid, r), raid);
    else if (this.shot && this.shot.kind !== 'team' && this.shot.t > this.shot.span) this.open('team', Infinity, this.winner(raid, r), raid);
    const s = this.shot;
    if (!s) return;
    s.t += dt;
    let who = r;
    for (const p of raid.players) if (p.id === s.subject) who = p;
    const hero = s.kind === 'hero', ease = smooth(0, 3.5, s.t), tall = low(who) ? 0.5 : 1;
    const d = hero ? 3.9 - 0.5 * ease : s.kind === 'face' ? 3.3 - 0.25 * ease : 6.2 - 0.4 * ease;
    const a = s.yaw + s.side * (hero ? 0.3 * ease : 0.06 * ease);
    this.look.set(who.x, (hero ? 1.12 : s.kind === 'face' ? 1.32 : 1.0) * tall + who.y * 0.6, who.z);
    this.position.set(who.x + Math.cos(a) * d, hero ? 0.75 : s.kind === 'face' ? 1.5 : 1.9, who.z + Math.sin(a) * d);
    this.position.x = clamp(this.position.x, -ROOM.x, ROOM.x);
    this.position.z = clamp(this.position.z, -ROOM.z, ROOM.z);
    this.fov = s.kind === 'team' ? 33 : hero ? 36 : 31;
    // The result card stands on the left, so he stands on the right.
    const slide = Math.tan((this.fov * Math.PI) / 360) * this.aspect * d * ASIDE;
    this.look.x += Math.sin(a) * -slide;
    this.look.z += Math.cos(a) * slide;
    this.focus = s.kind === 'team' ? 0.6 : 1;
    this.pace = hero ? 0.3 + 0.7 * smooth(1.7, 2.6, s.t) : 1;
  }

  /** The man to end on: up, celebrating, near what happened. */
  private winner(raid: RaidView, r: PlayerView): PlayerView {
    let best = r, top = -Infinity;
    for (const p of raid.players) {
      if (!p.onMat || (p.side === r.side) !== this.raiderWon) continue;
      const score = (p === r ? 2.4 : 0) + (p.act === 'celebrate' ? 3 : 0) - (stature(p) < 1.3 ? 4 : 0) - 0.3 * Math.hypot(p.x - r.x, p.z - r.z) + (p.id === this.star ? 1 : 0);
      if (score > top) { top = score; best = p; }
    }
    return best;
  }

  /** Bearing from a man to the best place for a portrait: his face, nobody in the way, his side behind him. */
  private stand(raid: RaidView, s: PlayerView, d: number, turn: number, avoid: number | null): number {
    const seen = this.chest[raid.players.indexOf(s)] ?? NaN, front = Number.isNaN(seen) ? s.yaw : seen;
    let best = front, top = -Infinity;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), off = Math.abs(wrap(a - front)), lx = s.x + cx * d, lz = s.z + cz * d;
      let score = -2 * Math.max(0, off - 0.65) - 0.5 * Math.abs(off - turn) - 2 * Math.max(0, Math.abs(lx) - ROOM.x) - 2 * Math.max(0, Math.abs(lz) - ROOM.z);
      if (avoid !== null) score -= 0.5 * Math.max(0, 0.5 - Math.abs(wrap(a - avoid)));
      let mates = 0;
      for (const p of raid.players) {
        if (p === s) continue;
        const dx = p.x - s.x, dz = p.z - s.z, along = dx * cx + dz * cz, across = Math.abs(dx * cz - dz * cx), tall = stature(p) > 1 ? 1 : 0.4;
        if (along > 0.3 && along < d + 0.6) score -= 2 * tall * clamp(1.5 - across / 0.7, 0, 1);
        if (p.side === s.side && along < -0.6 && across < 0.4 + (d - along) * 0.5) mates += 1 / (1 - along * 0.12);
      }
      score += 0.25 * Math.min(4, mates);
      if (score > top) { top = score; best = a; }
    }
    return best;
  }

  /** Thins a body that covers the raider's head and chest, or stands in the lens of a portrait. */
  private thin(raid: RaidView, r: PlayerView, dt: number): void {
    const p = this.position, P = raid.players, near = this.chasing && !this.shot;
    let s = near ? mine(raid) ?? r : r;
    if (this.shot) for (const q of P) if (q.id === this.shot.subject) s = q;
    const dx = s.x - p.x, dz = s.z - p.z, run = Math.max(0.1, Math.hypot(dx, dz)), ux = dx / run, uz = dz / run, chest = s.y + (low(s) ? 0.3 : 1.15);
    for (let i = 0; i < P.length && i < SEATS; i++) {
      const q = P[i]!, ex = q.x - p.x, ez = q.z - p.z, along = ex * ux + ez * uz, across = Math.abs(ex * uz - ez * ux);
      let want = 0;
      if (near && q !== s && Math.hypot(ex, ez) < run + 0.3) {
        const body = across - Math.max(0, along - run) * 9;
        want = Math.max(smooth(CHASE.clear, 0.9, Math.hypot(ex, ez)), along > 0 && along < run - 0.45 && q.act !== 'hold' ? smooth(0.7, 0.4, body) * smooth(-0.2, 0.2, q.y + stature(q) - 0.9) * 0.9 : 0);
      } else if (!near && q !== s && along > 0.1 && along < run - 0.25) {
        const ray = p.y + (chest - p.y) * (along / run);
        if (this.shot) want = Math.max(smooth(1.6, 0.9, Math.hypot(ex, ez)), along < run - 0.8 ? smooth(0.8, 0.45, across) : 0);
        else if (q.act !== 'hold') want = 0.42 * smooth(0.5, 0.25, across) * smooth(-0.05, 0.25, q.y + stature(q) - ray);
      }
      this.veil[i] = this.cut ? want : damp(this.veil[i]!, want, 9, dt);
    }
  }
}
