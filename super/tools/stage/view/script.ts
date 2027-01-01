import { COURT, type GameEvent, type PlayerView, type RaidView } from '../../../src/contract';

type Mut<T> = { -readonly [K in keyof T]: T[K] };
export type Raid = Omit<Mut<RaidView>, 'players'> & { players: PlayerView[] };

const player = (id: number, side: 0 | 1, x: number, z: number): PlayerView => ({
  id, side, slot: id, raider: id === 0, human: id === 0, onMat: true, x, y: 0, z, vx: 0, vz: 0, yaw: side ? Math.PI : 0, act: 'move', actTime: 0, actSpan: 0, actHit: 0,
  dirX: 1, dirZ: 0, target: -1, limb: 'handR', tackle: 'waist', charge: 0, aura: 0, awake: false, intent: 0, stamina: 1,
});

/** One scripted raid that visits every beat the stage has to draw. */
export class Script {
  t = 0;
  readonly events: GameEvent[] = [];
  readonly raid: Raid;
  private readonly fired = new Set<string>();

  constructor() {
    const spots: [number, number][] = [[-3, 0.4], [3.4, -3.6], [4.6, -2.0], [5.1, -0.2], [5.0, 1.6], [3.6, 3.5], [4.0, 0.9], [5.6, 2.9]];
    this.raid = {
      tick: 0, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 1, meter: 0, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false,
      tags: 0, chain: 0, struggle: 0, chance: 0, zone: 0, opening: 0, broke: 0, still: false, low: 0, score: [0, 0], players: spots.map(([x, z], i) => player(i, i ? 1 : 0, x, z)),
    };
  }

  private at(t: number, key: string, f: () => void): void {
    if (this.t >= t && !this.fired.has(key)) { this.fired.add(key); f(); }
  }

  private act(p: PlayerView, act: PlayerView['act'], over: Partial<PlayerView> = {}): void {
    Object.assign(p, { act, actTime: 0, charge: act === 'charge' || act === 'strike' ? p.charge : 0 }, over);
  }

  private go(p: PlayerView, x: number, z: number, speed: number, dt: number, accel = 10): void {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), v = Math.min(speed, d * 6);
    const k = 1 - Math.exp(-accel * dt);
    p.vx += ((d > 0.02 ? (dx / d) * v : 0) - p.vx) * k;
    p.vz += ((d > 0.02 ? (dz / d) * v : 0) - p.vz) * k;
  }

  private tag(target: number, power: number, limb: PlayerView['limb'], combo: number): void {
    const r = this.raid.players[0]!, d = this.raid.players[target]!, dx = d.x - r.x, dz = d.z - r.z, l = Math.hypot(dx, dz);
    this.events.push({ kind: 'tag', actor: 0, target, limb, power, combo, x: d.x - (dx / l) * 0.22, y: 1.15, z: d.z - (dz / l) * 0.22, dirX: dx / l, dirZ: dz / l });
    this.act(d, 'blown', { vx: (dx / l) * (3 + 6 * power), vz: (dz / l) * (3 + 6 * power), y: 0.05, dirX: dx / l, dirZ: dz / l, yaw: Math.atan2(-dz, -dx) });
    this.raid.tags++;
  }

  step(real: number): void {
    const R = this.raid, P = R.players, r = P[0]!, E = this.events;
    E.length = 0;
    this.t += real;
    const t = this.t, dt = real * R.flow;
    R.tick++; R.time += dt;
    let speed = 4.2, tx = 1.9, tz = 0.2, flow = 1;

    this.at(0.72, 'mid', () => E.push({ kind: 'crossedMidline', actor: 0, x: 0, z: r.z }));
    if (t > 1.5) { tx = 2.6; tz = -0.9; speed = 2.4; }
    this.at(2.2, 'cs', () => { this.act(r, 'charge'); E.push({ kind: 'chargeStart', actor: 0, x: r.x, z: r.z }); });
    if (r.act === 'charge') { speed = 0.5; r.charge = Math.min(1, r.charge + real / 1.1); }
    this.at(3.32, 'cf', () => E.push({ kind: 'chargeFull', actor: 0, x: r.x, z: r.z }));
    this.at(3.75, 'st', () => {
      const d = P[3]!, l = Math.hypot(d.x - r.x, d.z - r.z);
      this.act(r, 'strike', { dirX: (d.x - r.x) / l, dirZ: (d.z - r.z) / l, limb: 'handR' });
      E.push({ kind: 'strike', actor: 0, target: 3, limb: 'handR', power: 1, x: r.x, z: r.z });
    });
    if (r.act === 'strike' && t < 4) { r.vx = r.dirX * 13; r.vz = r.dirZ * 13; }
    this.at(3.92, 'tag', () => { this.tag(3, 1, 'handR', 1); E.push({ kind: 'baulk', actor: 0, x: COURT.baulk, z: r.z }); });
    if (t > 3.92 && t < 4.02) flow = 0.03;
    else if (t >= 4.02 && t < 4.3) flow = 0.35;
    if (t > 4.3 && r.act === 'strike' && t < 5) { this.act(r, 'move'); r.charge = 0; }
    if (t > 4.3) { tx = 3.4; tz = 0.4; speed = 3; }
    const d5 = P[5]!;
    this.at(5.0, 'tel', () => {
      const dx = r.x - d5.x, dz = r.z - d5.z, l = Math.hypot(dx, dz);
      this.act(d5, 'windup', { dirX: dx / l, dirZ: dz / l, target: 0, intent: 1 }); E.push({ kind: 'telegraph', actor: 5, target: 0, tackle: 'waist', x: d5.x, z: d5.z });
    });
    this.at(5.3, 'tk', () => {
      const dx = r.x - d5.x, dz = r.z - d5.z, l = Math.hypot(dx, dz);
      this.act(d5, 'tackle', { dirX: dx / l, dirZ: dz / l, vx: (dx / l) * 7, vz: (dz / l) * 7, yaw: Math.atan2(dz, dx) });
    });
    this.at(5.48, 'ph', () => { this.act(r, 'dodge', { dirX: -0.5, dirZ: -0.85, vx: -2.4, vz: -4.2 }); E.push({ kind: 'dodge', actor: 0, x: r.x, z: r.z }, { kind: 'phantom', actor: 0, target: 5, x: r.x, z: r.z }); });
    if (t > 5.48 && t < 6.7) flow = 0.25;
    if (t > 6.2 && r.act === 'dodge') this.act(r, 'move');
    this.at(6.6, 'miss', () => { E.push({ kind: 'tackleMiss', actor: 5, target: 0, tackle: 'waist', x: d5.x, z: d5.z }); this.act(d5, 'down', { intent: 0 }); });
    if (t > 6.2) { tx = 3.6; tz = -2.0; speed = 4; }
    this.at(7.25, 'k', () => {
      const d = P[2]!; d.x = r.x + 1.2; d.z = r.z - 0.5; const l = Math.hypot(1.2, 0.5);
      this.act(r, 'strike', { dirX: 1.2 / l, dirZ: -0.5 / l, limb: 'footR' }); E.push({ kind: 'strike', actor: 0, target: 2, limb: 'footR', power: 0.2, x: r.x, z: r.z });
    });
    this.at(7.40, 'kt', () => this.tag(2, 0.4, 'footR', 2));
    if (t > 7.4 && t < 7.46) flow = 0.05;
    if (t > 7.75 && r.act === 'strike') this.act(r, 'move');
    this.at(8.2, 'aw', () => { this.act(r, 'awaken', { awake: true, aura: 1 }); E.push({ kind: 'awaken', actor: 0, x: r.x, z: r.z }); });
    if (t > 8.2 && t < 9.1) flow = 0.6;
    if (r.act === 'awaken') { speed = 0; if (t > 9.15) this.act(r, 'move'); }
    if (t > 9.15) { tx = -2; tz = -0.4; speed = 6.6; }
    const grab = (i: number, key: string, when: number, n: number, ox: number, oz: number) => {
      this.at(when, key, () => { this.act(P[i]!, 'hold', { target: 0 }); if (n === 1) this.act(r, 'struggle'); E.push({ kind: 'grab', actor: i, target: 0, tackle: 'waist', holders: n, x: r.x + ox * 0.5, y: 0.85, z: r.z + oz * 0.5 }); });
      const p = P[i]!;
      if (t > when - 0.3 && t < 11.6) { const k = 1 - Math.exp(-14 * real); p.x += (r.x + ox - p.x) * k; p.z += (r.z + oz - p.z) * k; p.vx = r.vx; p.vz = r.vz; p.yaw = Math.atan2(-oz, -ox); }
    };
    grab(6, 'g1', 9.75, 1, 0.55, 0.25); grab(4, 'g2', 10.0, 2, 0.3, -0.58); grab(1, 'g3', 10.4, 3, 0.62, -0.25);
    if (r.act === 'struggle') { speed = 0.55; R.struggle = R.chance = (t - 9.75) / 1.85; }
    this.at(11.6, 'bf', () => {
      E.push({ kind: 'burst', actor: 0, x: r.x, z: r.z }, { kind: 'breakFree', actor: 0, holders: 3, x: r.x, z: r.z }); this.act(r, 'burst');
      for (const i of [6, 4, 1]) { const d = P[i]!, dx = d.x - r.x, dz = d.z - r.z, l = Math.hypot(dx, dz); this.act(d, 'blown', { vx: (dx / l) * 7, vz: (dz / l) * 7, dirX: dx / l, dirZ: dz / l, yaw: Math.atan2(-dz, -dx) }); }
    });
    if (t > 11.6 && t < 11.68) flow = 0.04;
    if (r.act === 'burst') { speed = 0; if (t > 12.0) this.act(r, 'move'); }
    this.at(12.6, 'end', () => { E.push({ kind: 'crossedMidline', actor: 0, x: 0, z: r.z }, { kind: 'raidEnd', result: 'escape', points: 2, side: 0, superRaid: false, superTackle: false }); R.phase = 'result'; });
    if (t > 13) { this.at(13, 'cel', () => this.act(r, 'celebrate', { yaw: 0.4 })); speed = 0; }

    for (const i of [4, 7]) P[i]!.aura = t > 4.5 && t < 9.4 ? 0.9 : 0;
    R.flow = flow;
    const far = r.act === 'tackle' ? 0 : 1;
    if (r.act !== 'strike' && r.act !== 'dodge') this.go(r, tx, tz, speed * far, dt * (flow < 0.5 && t > 5 && t < 7 ? 2.6 : 1));
    else if (t > 4.02) { const k = Math.exp(-5 * dt); r.vx *= k; r.vz *= k; }
    let danger = 0;
    P.forEach((p, i) => {
      p.actTime += dt;
      if (i) {
        const dx = r.x - p.x, dz = r.z - p.z, d = Math.hypot(dx, dz);
        if (p.act === 'move') {
          const chase = t > 9.2 && t < 12.6, a = i * 1.1 + t * 0.3;
          const gx = chase ? r.x + 1.0 + i * 0.25 : t < 1.6 ? p.x : Math.max(r.x - 0.6, Math.min(6, r.x + 2.1 * Math.cos((i - 4) * 0.52) + (i === 6 ? 1 : 0) + 0.2 * Math.sin(a)));
          const gz = chase ? r.z + (i - 4) * 0.5 : t < 1.6 ? p.z : r.z + 2.7 * Math.sin((i - 4) * 0.52) + 0.2 * Math.cos(a);
          this.go(p, gx, gz, chase ? 6 : 2.2, dt, 5);
          p.yaw = Math.atan2(dz, dx);
        } else if (p.act === 'blown') {
          const age = p.actTime; p.y = Math.max(0, 0.05 + 2.6 * age - 4.9 * age * age);
          if (age > 0.1 && p.y === 0 && !this.fired.has(`l${i}${Math.floor(t)}`) && Math.hypot(p.vx, p.vz) > 1) { for (let q = 0; q < 3; q++) this.fired.add(`l${i}${Math.floor(t) + q}`); E.push({ kind: 'land', actor: i, force: 0.9, x: p.x, z: p.z }); }
          if (p.y === 0) { const k = Math.exp(-3.2 * dt); p.vx *= k; p.vz *= k; }
          if (age > 1.6) this.act(p, 'down');
        } else if (p.act === 'down' || p.act === 'windup') { p.vx *= Math.exp(-6 * dt); p.vz *= Math.exp(-6 * dt); }
        else if (p.act === 'tackle') { p.vx *= Math.exp(-1.5 * dt); p.vz *= Math.exp(-1.5 * dt); }
        if (p.act === 'move' || p.act === 'windup' || p.act === 'tackle') danger = Math.max(danger, (p.act === 'move' ? 0.45 : 1) * Math.max(0, 1 - d / 3.4));
      }
      if (p.act !== 'hold') { p.x += p.vx * dt; p.z += p.vz * dt; }
      if (!i && Math.hypot(p.vx, p.vz) > 0.8 && p.act !== 'dodge' && p.act !== 'celebrate') { const want = Math.atan2(p.vz, p.vx), g = want - p.yaw; p.yaw += Math.atan2(Math.sin(g), Math.cos(g)) * (1 - Math.exp(-14 * dt)); }
    });
    R.danger = R.phase === 'result' ? 0 : danger;
    const dx = d5.x - r.x, dz = d5.z - r.z, l = Math.hypot(dx, dz);
    const on = t > 4.5 && t < 5.5;
    R.threatX = on ? dx / l : 0; R.threatZ = on ? dz / l : 0;
  }
}
