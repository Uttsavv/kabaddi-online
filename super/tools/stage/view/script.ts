import { ROLES, type GameEvent, type PlayerView, type RaidView } from '../../../src/contract';

type Mut<T> = { -readonly [K in keyof T]: T[K] };
export type Raid = Omit<Mut<RaidView>, 'players' | 'score'> & { players: PlayerView[]; score: [number, number] };
export type Ending = 'super' | 'home' | 'caught' | 'superTackle';

/** The seven in shape, corner to corner: metres from the midline and across. */
export const SHAPE: readonly (readonly [number, number])[] = [[6.9, 4.9], [6.5, 3.5], [5.6, 1.9], [6.9, 0], [5.6, -1.9], [6.5, -3.5], [6.9, -4.9]];

const player = (id: number): PlayerView => {
  const side = id < 7 ? 0 : 1, slot = id % 7, [x, z] = side ? SHAPE[slot]! : id ? [-6.9, (id - 3.5) * 1.7] as const : [-2.4, 0.3] as const;
  return {
    id, side, slot, role: ROLES[slot]!, link: -1, raider: id === 0, human: id === 0, onMat: true, x, y: 0, z, vx: 0, vz: 0, yaw: side ? Math.PI : 0, act: 'move', actTime: 0, actSpan: 0, actHit: 0,
    dirX: 1, dirZ: 0, target: -1, limb: 'handR', tackle: 'waist', aura: 0, intent: 0, stamina: 1,
  };
};

export function blank(): Raid {
  return {
    tick: 0, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 1, play: 'shape', bonusOn: true, superTackleOn: false, doOrDie: false, danger: 0, threatX: 0, threatZ: 0,
    crossedBaulk: false, bonusTaken: false, tags: 0, struggle: 0, score: [0, 0], players: Array.from({ length: 14 }, (_, i) => player(i)),
  };
}

/** One acted raid that visits every beat the stage has to draw. */
export class Script {
  t = 0;
  readonly events: GameEvent[] = [];
  readonly raid = blank();
  private readonly fired = new Set<string>();

  constructor(private readonly ending: Ending = 'super') {
    this.raid.phase = 'intro';
  }

  private at(t: number, key: string, f: () => void): void {
    if (this.t >= t && !this.fired.has(key)) { this.fired.add(key); f(); }
  }

  private act(p: PlayerView, act: PlayerView['act'], over: Partial<PlayerView> = {}): void {
    Object.assign(p, { act, actTime: 0, actSpan: 0 }, over);
  }

  private go(p: PlayerView, x: number, z: number, speed: number, dt: number): void {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), v = Math.min(speed, d * 5), k = 1 - Math.exp(-7 * dt);
    p.vx += ((d > 0.03 ? (dx / d) * v : 0) - p.vx) * k;
    p.vz += ((d > 0.03 ? (dz / d) * v : 0) - p.vz) * k;
  }

  step(real: number): void {
    const R = this.raid, P = R.players, r = P[0]!, E = this.events, { t: was } = this;
    E.length = 0;
    const t = (this.t += real), dt = real * R.flow, foe = P[12]!, hunter = P[10]!;
    R.tick++; R.time += dt;
    if (t > 1) { if (R.phase === 'intro') R.phase = 'raid'; R.breath = Math.max(0, 1 - (t - 1) / 30); }
    let speed = 2.4, x = 2.6, z = -0.8, flow = 1, home = false;
    if (t > 3.6) { x = 5.2; z = -3.1; }
    this.at(2.3, 'mid', () => E.push({ kind: 'crossedMidline', actor: 0, x: 0, z: r.z }));
    this.at(5, 'baulk', () => { R.crossedBaulk = true; E.push({ kind: 'baulk', actor: 0, x: 4.6, z: r.z }); });

    const dx = foe.x - r.x, dz = foe.z - r.z, l = Math.hypot(dx, dz) || 1;
    this.at(6, 'strike', () => { this.act(r, 'strike', { dirX: dx / l, dirZ: dz / l, target: 12, actSpan: 0.5, actHit: 0.16 }); E.push({ kind: 'strike', actor: 0, target: 12, limb: 'handR', power: 0.5, x: r.x, z: r.z }); });
    this.at(6.17, 'tag', () => {
      R.tags = 1;
      E.push({ kind: 'tag', actor: 0, target: 12, limb: 'handR', power: 0.5, combo: 1, x: foe.x - (dx / l) * 0.25, y: 1.15, z: foe.z - (dz / l) * 0.25, dirX: dx / l, dirZ: dz / l });
      this.act(foe, 'touched');
    });
    if (t > 6.5) { x = 4.6; z = -1.4; speed = 3.6; }
    this.at(6.5, 'free', () => this.act(r, 'move'));
    const hx = r.x - hunter.x, hz = r.z - hunter.z, h = Math.hypot(hx, hz) || 1;
    this.at(6.9, 'wind', () => { this.act(hunter, 'windup', { target: 0, intent: 1, actSpan: 0.4, dirX: hx / h, dirZ: hz / h, tackle: 'thigh' }); E.push({ kind: 'telegraph', actor: 10, target: 0, tackle: 'thigh', x: hunter.x, z: hunter.z }); });
    this.at(7.3, 'dive', () => this.act(hunter, 'tackle', { actSpan: 0.4, actHit: 0.2, dirX: hx / h, dirZ: hz / h, vx: (hx / h) * 4.6, vz: (hz / h) * 4.6 }));
    this.at(7.42, 'dodge', () => { this.act(r, 'dodge', { dirX: -0.5, dirZ: 0.86, vx: -2.2, vz: 3.6, actSpan: 0.4 }); E.push({ kind: 'dodge', actor: 0, x: r.x, z: r.z }, { kind: 'perfect', actor: 0, target: 10, x: r.x, z: r.z }); });
    if (t > 7.42 && t < 7.86) flow = 0.35;
    this.at(7.86, 'miss', () => { this.act(hunter, 'whiff', { intent: 0, actSpan: 0.9 }); E.push({ kind: 'tackleMiss', actor: 10, target: 0, tackle: 'thigh', x: hunter.x, z: hunter.z }); });
    this.at(8.05, 'run', () => this.act(r, 'move'));
    if (t > 8.05) { x = -2; z = 0.6; speed = 5.2; home = true; }

    const grab = (i: number, key: string, when: number, n: number, ox: number, oz: number) => {
      const p = P[i]!;
      this.at(when, key, () => { this.act(p, 'hold', { target: 0 }); if (n === 1) this.act(r, 'struggle'); E.push({ kind: 'grab', actor: i, target: 0, tackle: 'waist', holders: n, x: r.x + ox * 0.5, y: 0.85, z: r.z + oz * 0.5 }); });
      if (t > when - 0.3 && R.phase === 'raid') { const k = 1 - Math.exp(-14 * dt); p.x += (r.x + ox - p.x) * k; p.z += (r.z + oz - p.z) * k; p.vx = r.vx; p.vz = r.vz; p.yaw = Math.atan2(-oz, -ox); }
    };
    const end = this.ending, stuck = end !== 'home' && t > 8.75, over = end === 'home' ? 9.6 : 11;
    if (end !== 'home') { grab(9, 'g1', 8.75, 1, 0.5, 0.3); grab(11, 'g2', 9.3, 2, 0.35, -0.5); }
    if (stuck && t < over) { speed = end === 'super' ? 0.75 : 0.25; R.struggle = clamp01((t - 8.75) / 2.2); }
    this.at(over, 'end', () => {
      const won = end === 'super' || end === 'home';
      R.phase = 'result';
      E.push({ kind: 'raidEnd', result: won ? 'escape' : 'caught', points: end === 'super' ? 3 : end === 'superTackle' ? 2 : 1, side: won ? 0 : 1, superRaid: end === 'super', superTackle: end === 'superTackle' });
      for (const i of [9, 11]) if (end !== 'home') this.act(P[i]!, won ? 'down' : 'celebrate');
      this.act(r, won ? 'move' : 'down');
    });
    this.at(over + 0.7, 'joy', () => { for (const p of P) if (p.act === 'move' || p === r) this.act(p, (p.side === 0) === (end === 'super' || end === 'home') ? 'celebrate' : p === r ? 'down' : 'dejected'); });
    if (R.phase === 'result') { x = -1.6; speed = r.act === 'move' ? 2.5 : 0; }
    R.flow = flow;
    if (r.act !== 'dodge' && r.act !== 'strike') this.go(r, x, z, speed, dt);
    else { const k = Math.exp(-2.5 * dt); r.vx *= k; r.vz *= k; }

    let danger = 0;
    P.forEach((p, i) => {
      if (was >= 0) p.actTime += dt;
      if (i > 6) {
        const ex = r.x - p.x, ez = r.z - p.z, d = Math.hypot(ex, ez), [sx, sz] = SHAPE[i - 7]!;
        if (p.act === 'move' || p.act === 'touched') {
          const deep = Math.max(0, Math.min(5, r.x)) / 5, gate = t > 6.3 && t < over && p.act === 'move';
          const gx = p.act === 'touched' ? 7.4 : gate ? Math.max(0.7, r.x + (home ? -0.4 : -0.9) + Math.abs(sz) * 0.12) : sx - 0.5 + 0.7 * deep + 0.25 * Math.sin(t * 1.3 + i), gz = p.act === 'touched' ? -5.6 : gate ? r.z + (sz - r.z) * 0.55 : sz * 0.94 + r.z * 0.16 + 0.2 * Math.sin(t * 0.9 + i * 2);
          this.go(p, gx, gz, p.act === 'touched' ? 1.2 : gate ? 4.4 : 2, dt);
          p.yaw = Math.atan2(ez, ex);
          p.intent = clamp01(1.3 - d / 2.4);
        } else if (p.act !== 'hold') { const k = Math.exp(-(p.act === 'tackle' ? 1.5 : 5) * dt); p.vx *= k; p.vz *= k; }
        if (R.phase === 'raid' && p.act !== 'touched') danger = Math.max(danger, (p.act === 'move' ? 0.45 : 1) * Math.max(0, 1 - d / 3));
      }
      if (p.act !== 'hold') { p.x += p.vx * dt; p.z += p.vz * dt; }
      if (!i && p.act === 'move') { const want = home && r.vx < -1 ? Math.atan2(p.vz, p.vx) : 0, g = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)); p.yaw += g * (1 - Math.exp(-9 * dt)); }
    });
    R.danger = danger;
  }
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
