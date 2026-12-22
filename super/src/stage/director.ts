import * as THREE from 'three';
import type { GameEvent, PlayerView, RaidView } from '../contract';
import { clamp, damp, smooth, wrap } from './shared';

export const RULES = { minHeight: 0.32, bodyRadius: 0.62, bodyTop: 2.0, maxYawRate: 2.4, boundX: 9.9, boundZ: 7.3 } as const;

type ShotKind = 'awaken' | 'orbit' | 'pile' | 'line' | 'hero';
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
  awaken: [1.0, 0, 0.38, 3],
  orbit: [1.15, 0.16, 0.45, 2],
  pile: [1.6, 0.3, 0.45, 3],
  line: [0.9, 0.22, 0.3, 3],
  hero: [1e9, 0, 0.3, 4],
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

/** Places the camera. The follow rig always runs underneath; staged shots blend over it and hand back to it. */
export class Director {
  /** Contract yaw the stick is read against. It holds still while the raider keeps a heading, even as the view swings. */
  controlYaw = 0;
  readonly position = new THREE.Vector3(-3, 1.5, 0);
  readonly look = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  fov = 50;
  roll = 0;
  /** Set on frames that cut instead of moving. */
  cut = false;
  /** Raider's screen-space speed cue, 0 to 1. */
  rush = 0;

  private rigYaw = 0;
  private yawRate = 0;
  private home = 0;
  private side = 0;
  private attack = 1;
  private started = false;
  private age = 0;
  private readonly fx = new Spring(0);
  private readonly fz = new Spring(0);
  private readonly dist = new Spring(2.9);
  private readonly height = new Spring(1.5);
  private readonly lens = new Spring(50);
  private readonly tilt = new Spring(0);
  private readonly lift = new Spring(0);
  private readonly slip = new Spring(0);
  private readonly lx = new Spring(0);
  private readonly ly = new Spring(1.05);
  private readonly lz = new Spring(0);
  private readonly kickDist = new Spring(0);
  private readonly kickLens = new Spring(0);
  private readonly kickRoll = new Spring(0);
  private readonly kickX = new Spring(0);
  private readonly kickZ = new Spring(0);
  private trauma = 0;
  private shot: Shot | null = null;
  private readonly was = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 50, roll: 0 };
  private lineUsed = false;
  private pileUsed = -9;
  private heading = 0;
  private turning = 0;
  private endAt = -1;
  private endResult: 'escape' | 'other' = 'other';

  get yaw(): number {
    return this.rigYaw;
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
    this.side = 0;
    this.lineUsed = false;
    this.endAt = -1;
    this.trauma = 0;
    this.pileUsed = -9;
    this.age = 0;
  }

  private play(kind: ShotKind, subject: PlayerView, side: number, raid: RaidView): boolean {
    const [span, ease, leave, rank] = SPANS[kind];
    if (this.shot && SPANS[this.shot.kind][3] > rank) return false;
    if (this.shot?.kind === kind) return false;
    const base = this.attack > 0 ? 0 : Math.PI;
    const wish = kind === 'pile' ? base + Math.PI - side * this.attack * 1.0 : subject.yaw + side * 0.5;
    this.shot = { kind, t: 0, span, ease, leave, subject: subject.id, side, yaw: kind === 'orbit' || kind === 'line' ? 0 : this.openYaw(raid, subject, wish), from: { ...this.was } };
    if (ease === 0) this.cut = true;
    return true;
  }

  private onEvent(e: GameEvent, raid: RaidView, raider: PlayerView): void {
    switch (e.kind) {
      case 'strike':
        if (e.actor !== raider.id) break;
        this.kickDist.v += 1.6 + 2.2 * e.power;
        this.kickLens.v -= 60 + 70 * e.power;
        break;
      case 'tag': {
        const p = 0.5 + 0.5 * e.power;
        this.kickDist.v -= 5.5 * p;
        this.kickLens.v += 190 * p;
        const right = -Math.sin(this.rigYaw) * e.dirX + Math.cos(this.rigYaw) * e.dirZ;
        this.kickRoll.v += (right >= 0 ? -1 : 1) * 1.5 * p;
        this.kickX.v += e.dirX * 2.4 * p;
        this.kickZ.v += e.dirZ * 2.4 * p;
        this.trauma = Math.min(1, this.trauma + 0.5 + 0.35 * e.power);
        break;
      }
      case 'phantom':
        this.play('orbit', raider, this.openSide(raid, raider), raid);
        this.kickLens.v -= 80;
        break;
      case 'awaken':
        this.play('awaken', raid.players.find((p) => p.id === e.actor) ?? raider, this.openSide(raid, raider), raid);
        this.trauma = Math.min(1, this.trauma + 0.3);
        break;
      case 'grab':
        this.trauma = Math.min(1, this.trauma + 0.45);
        this.kickRoll.v += 0.9;
        if (e.holders >= 2 && this.age - this.pileUsed > 5) {
          if (this.play('pile', raider, this.side || this.openSide(raid, raider), raid)) this.pileUsed = this.age;
        }
        break;
      case 'burst':
      case 'breakFree':
        this.trauma = Math.min(1, this.trauma + 0.7);
        this.kickLens.v += 200;
        this.kickDist.v += 4;
        break;
      case 'land':
        this.trauma = Math.min(1, this.trauma + 0.35 * clamp(e.force, 0, 1));
        break;
      case 'raidEnd':
        this.endAt = this.age;
        this.endResult = e.result === 'escape' || e.result === 'empty' ? 'escape' : 'other';
        break;
      default:
    }
  }

  /** The side of the raider with more room for a camera: 1 is +z, -1 is -z. */
  private openSide(raid: RaidView, r: PlayerView): number {
    let score = -r.z * 0.35 + (this.side || Math.sign(-r.z) || 1) * 0.25;
    for (const p of raid.players) if (p.onMat && p.side !== r.side) score -= Math.sign(p.z - r.z) / (1 + Math.hypot(p.x - r.x, p.z - r.z));
    return score >= 0 ? 1 : -1;
  }

  /** The yaw nearest to the wish from which nobody blocks the subject. */
  private openYaw(raid: RaidView, s: PlayerView, wish: number): number {
    let best = wish, bestScore = -Infinity;
    for (let i = 0; i < 13; i++) {
      const off = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.22, a = wish + off, cx = Math.cos(a), cz = Math.sin(a);
      let score = -Math.abs(off) * 0.6;
      if (Math.abs(s.x + cx * 2.6) > RULES.boundX || Math.abs(s.z + cz * 2.6) > RULES.boundZ) score -= 3;
      for (const p of raid.players) {
        if (p.id === s.id || p.act === 'bench') continue;
        const dx = p.x - s.x, dz = p.z - s.z, along = dx * cx + dz * cz, across = Math.abs(dx * cz - dz * cx);
        if (along > 0.3 && along < 3.4) score -= 2.5 * clamp(1.15 - across, 0, 1);
      }
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  update(raid: RaidView, events: readonly GameEvent[], dt: number): void {
    dt = Math.min(dt, 1 / 15);
    this.age += dt;
    this.cut = false;
    const { position: p0, look: l0, was } = this;
    was.x = p0.x; was.y = p0.y; was.z = p0.z; was.lx = l0.x; was.ly = l0.y; was.lz = l0.z; was.fov = this.fov; was.roll = this.roll;
    let raider: PlayerView | null = null;
    let mean = 0, count = 0;
    for (const p of raid.players) {
      if (p.raider) raider = p;
      else if (p.onMat && p.side !== raid.raidingSide) { mean += p.x; count++; }
    }
    if (!raider) return;
    const r = raider;
    if (!this.started) {
      this.attack = count && Math.abs(mean) > 0.5 ? Math.sign(mean) : raid.raidingSide === 0 ? 1 : -1;
      this.rigYaw = this.controlYaw = this.attack > 0 ? 0 : Math.PI;
      this.yawRate = 0;
      this.fx.x = r.x; this.fz.x = r.z; this.lx.x = r.x + this.attack * 2.2; this.lz.x = r.z;
      this.heading = this.rigYaw;
      this.started = true;
      this.cut = true;
    }
    for (const e of events) this.onEvent(e, raid, r);

    const held = r.act === 'struggle' || r.act === 'pinned';
    const depth = r.x * this.attack;
    const vHome = -r.vx * this.attack;
    const speed = Math.hypot(r.vx, r.vz);
    this.rush = damp(this.rush, clamp((speed - 3) / 5, 0, 1), 5, dt);

    const earned = raid.tags > 0 || raid.bonusTaken || raid.crossedBaulk || held;
    if (held) this.home = Math.min(1, this.home + dt * 2.2);
    else if (vHome > 1.6 && depth > 0.2) this.home = Math.min(1, this.home + dt * (earned ? 3.2 : 1.5) * clamp(vHome / 4, 0.4, 1.2));
    else if (vHome < -1.2) this.home = Math.max(0, this.home - dt * 2.4);
    else if (depth < -0.5) this.home = Math.max(0, this.home - dt * 1.2);
    if (this.home > 0.05 && this.side === 0) this.side = this.openSide(raid, r);
    if (this.home < 0.02) this.side = 0;
    const home = smooth(0.25, 0.95, this.home);

    const base = this.attack > 0 ? 0 : Math.PI;
    let pull = 0, sum = 0.6, close = 0, cx = 0, cz = 0, cw = 0;
    for (const p of raid.players) {
      if (!p.onMat || p.side === r.side) continue;
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz);
      const w = 1 / (0.6 + d * d);
      const bear = wrap(Math.atan2(dz, dx) - base);
      if (Math.abs(bear) < 1.9) { pull += w * clamp(bear, -1.1, 1.1); sum += w; }
      close = Math.max(close, 1 - d / 3);
      const q = w * (1 + 2 * p.intent);
      cx += dx * q; cz += dz * q; cw += q;
    }
    if (cw) { cx /= cw; cz /= cw; }
    const swing = held ? 1.35 : 1.2;
    const target = base + (1 - home) * 0.5 * (pull / sum) - home * this.side * this.attack * swing;
    const err = wrap(target - this.rigYaw);
    const omega = held ? 4.5 : 3.6;
    const accel = omega * omega * err - 2 * omega * this.yawRate;
    this.yawRate = clamp(this.yawRate + accel * dt, -RULES.maxYawRate, RULES.maxYawRate);
    this.rigYaw = wrap(this.rigYaw + this.yawRate * dt);
    this.steer(r, speed, dt);

    const f = this.rigYaw, fwX = Math.cos(f), fwZ = Math.sin(f), rtX = -fwZ, rtZ = fwX;
    const charge = r.act === 'charge' ? r.charge : 0;
    this.fx.to(r.x + clamp(r.vx, -7, 7) * 0.05, 13, dt);
    this.fz.to(r.z + clamp(r.vz, -7, 7) * 0.05, 13, dt);
    this.dist.to(2.75 + 0.25 * clamp(close, 0, 1) + home * 0.75 - charge * 0.65 + this.rush * 0.25 + (held ? -1.1 : 0) + (r.awake ? 0.2 : 0), 5, dt);
    this.height.to(1.52 - charge * 0.42 + home * 0.02 - (held ? 0.5 : 0) - this.rush * 0.16, 5, dt);
    this.lens.to(50 + this.rush * 8 - charge * 9 + home * 3 + (r.awake ? 4 : 0), 6, dt);
    const lateral = r.vx * rtX + r.vz * rtZ;
    this.tilt.to(clamp(-lateral * 0.0055, -0.035, 0.035) + charge * 0.035, 4, dt);

    this.clearView(raid, r, fwX, fwZ, dt);
    const kd = this.kickDist.to(0, 13, dt), kl = this.kickLens.to(0, 13, dt), kr = this.kickRoll.to(0, 11, dt);
    const kx = this.kickX.to(0, 12, dt), kz = this.kickZ.to(0, 12, dt);

    const d = Math.max(1.7, this.dist.x + kd);
    const off = 0.6 * (1 - home) + this.slip.x;
    const y = Math.max(0, r.y) * 0.5;
    this.position.set(this.fx.x - fwX * d + rtX * off, this.height.x + this.lift.x + y, this.fz.x - fwZ * d + rtZ * off);
    const ahead = (1 - home) * 2.3;
    const tx = this.fx.x + fwX * ahead + r.vx * 0.10 + home * (clamp(cx, -2.6, 2.6) * 0.22 - this.attack * 0.55);
    const tz = this.fz.x + fwZ * ahead + r.vz * 0.10 + home * clamp(cz, -2, 2) * 0.12;
    this.lx.to(tx, 11, dt); this.lz.to(tz, 11, dt);
    this.ly.to(1.02 - charge * 0.02 + (held ? -0.25 : 0) + y, 7, dt);
    this.look.set(this.lx.x + kx, this.ly.x, this.lz.x + kz);
    this.fov = this.lens.x + kl;
    this.roll = this.tilt.x + kr;

    if (this.endAt >= 0 && this.age - this.endAt > 0.55) {
      const holder = this.endResult === 'escape' ? null : raid.players.find((p) => p.side !== r.side && p.onMat && (p.act === 'hold' || p.act === 'celebrate'));
      this.play('hero', holder ?? r, this.side || 1, raid);
    } else if (!this.lineUsed && this.endAt < 0 && this.home > 0.6 && depth < (held ? 1.5 : 1.9) && depth > -0.2 && vHome > (held ? 0.05 : 3) && close > 0.2) {
      this.lineUsed = true;
      this.play('line', r, this.side || 1, raid);
    }
    this.stage(raid, r, dt);
    this.settle(raid);
    this.aim(dt);
  }

  private steer(r: PlayerView, speed: number, dt: number): void {
    const gap = wrap(this.rigYaw - this.controlYaw);
    if (speed < 0.8) {
      this.controlYaw = wrap(this.controlYaw + gap * (1 - Math.exp(-6 * dt)));
      this.turning = 0;
      return;
    }
    const h = Math.atan2(r.vz, r.vx);
    if (Math.abs(wrap(h - this.heading)) > 0.6) { this.turning = 0.3; this.heading = h; }
    this.heading = wrap(this.heading + wrap(h - this.heading) * (1 - Math.exp(-3 * dt)));
    this.turning = Math.max(0, this.turning - dt);
    const rate = this.turning > 0 ? 7 : Math.abs(gap) < 0.45 ? 1.2 : 0;
    this.controlYaw = wrap(this.controlYaw + gap * (1 - Math.exp(-rate * dt)));
  }

  /** Rises over, and slides around, anyone standing between the lens and the raider. */
  private clearView(raid: RaidView, r: PlayerView, fx: number, fz: number, dt: number): void {
    let up = 0, slide = 0;
    const d = this.dist.x;
    for (const p of raid.players) {
      if (p === r || (!p.onMat && p.act === 'bench')) continue;
      const dx = p.x - r.x, dz = p.z - r.z;
      const back = -(dx * fx + dz * fz), across = -dx * fz + dz * fx;
      if (back < 0.35 || back > d + 0.7) continue;
      const hit = 1 - Math.abs(across - this.slip.x * (back / d)) / 0.75;
      if (hit <= 0) continue;
      const near = clamp(back / 1.2, 0.35, 1);
      up = Math.max(up, hit * 0.75 * near);
      slide -= (Math.sign(across) || 1) * hit * 0.55 * near;
    }
    this.lift.to(up, 6, dt);
    this.slip.to(clamp(slide, -0.8, 0.8), 5, dt);
  }

  private stage(raid: RaidView, r: PlayerView, dt: number): void {
    const s = this.shot;
    if (!s) return;
    s.t += dt;
    if (s.t >= s.span) {
      this.shot = null;
        return;
    }
    const subject = raid.players.find((p) => p.id === s.subject) ?? r;
    const w = smooth(s.span, s.span - s.leave, s.t), enter = s.ease > 0 ? smooth(0, s.ease, s.t) : 1;
    const p = A, l = B;
    let fov = 46, roll = 0;
    const k = s.t / s.span;
    const place = (yaw: number, dist: number, y: number, lookY: number, lookAhead = 0) => {
      p.set(subject.x + Math.cos(yaw) * dist, y, subject.z + Math.sin(yaw) * dist);
      l.set(subject.x + Math.cos(yaw + Math.PI / 2) * lookAhead, lookY + Math.max(0, subject.y) * 0.6, subject.z + Math.sin(yaw + Math.PI / 2) * lookAhead);
    };
    switch (s.kind) {
      case 'awaken':
        place(s.yaw - s.side * 0.22 * k, 2.35 - 0.45 * smooth(0, 1, k), 0.42 + 0.1 * k, 1.12);
        fov = 50 - 5 * k; roll = s.side * (0.10 - 0.05 * k);
        break;
      case 'orbit':
        place(this.rigYaw + Math.PI + s.side * 1.75 * smooth(0, 0.85, k), 2.35, 0.98, 1.0);
        fov = 53; roll = s.side * 0.055 * Math.sin(Math.PI * k);
        break;
      case 'pile':
        place(s.yaw - s.side * this.attack * 0.12 * k, 2.35 - 0.3 * k, 0.5, 0.72);
        fov = 50; roll = -s.side * 0.06;
        break;
      case 'line': {
        const z = clamp(subject.z + s.side * 2.7, -6.6, 6.6);
        p.set(-this.attack * 1.05, 0.40, z);
        l.set(subject.x * 0.72, 0.72, subject.z);
        fov = 54; roll = s.side * this.attack * 0.045;
        break;
      }
      case 'hero': {
        s.yaw = wrap(s.yaw + wrap(this.openYaw(raid, subject, subject.yaw + s.side * 0.5) - s.yaw) * (1 - Math.exp(-3 * dt)));
        place(s.yaw - s.side * Math.min(1, s.t / 7) * 0.3, 3.1 - 0.5 * smooth(0, 2.2, s.t), 0.72 + 0.15 * smooth(0, 3, s.t), 1.08, 0.28 * s.side);
        fov = 44; roll = s.side * 0.03;
        break;
      }
    }
    if (enter < 1) {
      const o = s.from;
      this.position.set(o.x, o.y, o.z).lerp(p, enter);
      this.look.set(o.lx, o.ly, o.lz).lerp(l, enter);
      this.fov = o.fov + (fov - o.fov) * enter;
      this.roll = o.roll + (roll - o.roll) * enter;
      return;
    }
    this.position.lerp(p, w);
    this.look.lerp(l, w);
    this.fov += (fov - this.fov) * w;
    this.roll += (roll - this.roll) * w;
  }

  private settle(raid: RaidView): void {
    const p = this.position;
    const inside = (): boolean => {
      let hit = false;
      for (const b of raid.players) {
        if (b.act === 'bench' || p.y > b.y + RULES.bodyTop) continue;
        const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz);
        if (d >= RULES.bodyRadius) continue;
        hit = true;
        const s = (RULES.bodyRadius + 0.01) / Math.max(d, 1e-3);
        if (d < 1e-3) p.x = b.x + RULES.bodyRadius + 0.01;
        else { p.x = b.x + dx * s; p.z = b.z + dz * s; }
      }
      return hit;
    };
    p.x = clamp(p.x, -RULES.boundX, RULES.boundX);
    p.z = clamp(p.z, -RULES.boundZ, RULES.boundZ);
    for (let i = 0; i < 6; i++) if (!inside()) break;
    if (inside()) p.y = Math.max(p.y, RULES.bodyTop + 0.1 + Math.max(0, ...raid.players.map((b) => b.y)));
    p.y = Math.max(RULES.minHeight, p.y);
  }

  private aim(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 2.1);
    const s = this.trauma * this.trauma, t = this.age;
    const n = (k: number, f: number) => Math.sin(t * f + k * 1.7) * 0.6 + Math.sin(t * f * 1.93 + k * 4.1) * 0.4;
    M.lookAt(this.position, this.look, UP);
    this.quaternion.setFromRotationMatrix(M);
    Q.setFromAxisAngle(Z, this.roll + n(3, 41) * 0.035 * s);
    this.quaternion.multiply(Q);
    A.set(n(1, 47) * 0.02 * s, n(2, 53) * 0.022 * s, 0);
    Q.set(A.y, A.x, 0, 1).normalize();
    this.quaternion.multiply(Q);
    this.fov = clamp(this.fov, 34, 74);
  }
}
