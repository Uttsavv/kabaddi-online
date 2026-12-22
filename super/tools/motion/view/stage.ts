import type { Act, PlayerView, RaidView, Tackle, Limb } from '../../../src/contract.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type Man = Mutable<PlayerView> & { stickX: number; stickZ: number; face: number | null; vy: number; offX: number; offZ: number; mind?: ((m: Man, s: Stage) => void) | undefined };

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const TACKLE: Record<Tackle, { speed: number; reach: number; active: number; whiff: number; drag: number; offset: number }> = {
  ankle: { speed: 8.5, reach: 0.82, active: 0.2, whiff: 0.8, drag: 0.62, offset: 0.62 },
  thigh: { speed: 8, reach: 0.85, active: 0.2, whiff: 0.68, drag: 0.8, offset: 0.55 },
  waist: { speed: 7.5, reach: 0.88, active: 0.2, whiff: 0.6, drag: 0.85, offset: 0.48 },
  block: { speed: 5.5, reach: 0.95, active: 0.24, whiff: 0.5, drag: 0.55, offset: 0.52 },
  dash: { speed: 10.5, reach: 0.85, active: 0.3, whiff: 0.95, drag: 0.9, offset: 0.5 },
};

/** A stand-in for the simulation with the same timings and accelerations, driven by a script instead of players. */
export class Stage {
  readonly men: Man[] = [];
  readonly view: Mutable<RaidView>;
  cues: { at: number; run: () => void }[] = [];
  flow = 1;

  constructor() {
    this.view = {
      tick: 0, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 1, meter: 0, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false,
      tags: 0, chain: 0, struggle: 0, score: [0, 0], players: this.men,
    };
  }

  add(x: number, z: number, yaw: number, raider = false, mind?: (m: Man, s: Stage) => void): Man {
    const id = this.men.length;
    const m: Man = {
      id, side: raider ? 0 : 1, slot: id, raider, human: raider, onMat: true, x, y: 0, z, vx: 0, vz: 0, yaw, act: 'move', actTime: 0, actSpan: 0, actHit: 0, dirX: 0, dirZ: 0,
      target: -1, limb: 'handR', tackle: 'ankle', charge: 0, aura: 0, awake: false, intent: 0, stamina: 1, stickX: 0, stickZ: 0, face: yaw, vy: 0, offX: 0, offZ: 0, mind,
    };
    this.men.push(m);
    return m;
  }

  at(t: number, run: () => void) { this.cues.push({ at: t, run }); return this; }

  begin(m: Man, act: Act, span = 0, hit = 0) { m.act = act; m.actTime = 0; m.actSpan = span; m.actHit = hit; }

  strike(m: Man, target: Man, limb: Limb, charge = 0) {
    m.target = target.id; m.limb = limb; m.charge = charge;
    if (charge > 0) { this.launch(m); return; }
    this.begin(m, 'strike', 0.5, 0.083);
  }

  private launch(m: Man) {
    const t = this.men[m.target], dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz);
    m.dirX = dx / d; m.dirZ = dz / d;
    const dash = m.charge > 0, run = dash ? 2.6 + 3.4 * m.charge : Math.min(1.25, Math.max(0.12, d - (m.limb.startsWith('hand') ? 0.98 : 1.18)));
    if (dash) this.begin(m, 'strike', run / 17 + 0.36, 0);
    const v = dash ? 17 : Math.max(3, run / 0.085);
    m.vx = m.dirX * v; m.vz = m.dirZ * v;
    this.live.set(m, run);
  }
  private readonly live = new Map<Man, number>();

  evade(m: Man, act: 'dodge' | 'leap' | 'slide', dirX: number, dirZ: number, spin = false) {
    const l = Math.hypot(dirX, dirZ);
    m.dirX = dirX / l; m.dirZ = dirZ / l;
    this.begin(m, act, act === 'leap' ? 0.56 : act === 'slide' ? 0.52 : spin ? 0.44 : 0.32);
  }

  windup(m: Man, tackle: Tackle, target: Man, span = 0.35) { m.tackle = tackle; m.target = target.id; m.intent = 0.9; this.begin(m, 'windup', span); }

  blow(m: Man, dirX: number, dirZ: number, power: number) {
    const l = Math.hypot(dirX, dirZ);
    m.dirX = dirX / l; m.dirZ = dirZ / l;
    const v = 4.5 + 8 * power;
    m.vx = m.dirX * v; m.vz = m.dirZ * v; m.vy = 1.9 + 3.3 * power; m.y = 0.02; m.intent = 0;
    this.begin(m, 'blown', (2 * m.vy) / 9.81);
  }

  step(real: number) {
    const dt = real * this.flow, v = this.view;
    v.tick++; v.time += dt; v.flow = this.flow;
    for (const c of this.cues) if (c.at <= v.time) c.run();
    this.cues = this.cues.filter((c) => c.at > v.time);
    for (const m of this.men) { m.actTime += dt; m.mind?.(m, this); this.man(m, dt); }
    this.pile(dt);
  }

  private rest(m: Man, f: number, dt: number) {
    const s = Math.hypot(m.vx, m.vz), k = s > 0 ? Math.max(0, s - f * dt) / s : 0;
    m.vx *= k; m.vz *= k;
  }

  private run(m: Man, dt: number, boost = 1) {
    const g = m.raider ? { f: 7, s: 5.4, b: 4.2, a: 31, br: 46, c: 40, ts: 13, tr: 8.5 } : { f: 6.1, s: 4.6, b: 3.9, a: 25, br: 36, c: 30, ts: 11, tr: 7 };
    const sp = Math.hypot(m.vx, m.vz), l = Math.hypot(m.stickX, m.stickZ);
    const face = m.face ?? (l > 0.1 ? Math.atan2(m.stickZ, m.stickX) : m.yaw), rate = (g.ts + (g.tr - g.ts) * Math.min(1, sp / g.f)) * dt;
    m.yaw += Math.max(-rate, Math.min(rate, wrap(face - m.yaw)));
    const c = l > 0 ? (m.stickX * Math.cos(m.yaw) + m.stickZ * Math.sin(m.yaw)) / l : 0, top = (c >= 0 ? g.s + (g.f - g.s) * c * c : g.s + (g.b - g.s) * c * c) * boost;
    let dx = m.stickX * top - m.vx, dz = m.stickZ * top - m.vz;
    const along = l > 0 ? (m.stickX * m.vx + m.stickZ * m.vz) / l : 0;
    const a = l < 0.05 || along < 0.3 * sp ? g.br : sp > 2.5 && along < 0.8 * sp ? g.c : g.a;
    const d = Math.hypot(dx, dz), k = Math.min(1, (a * dt) / Math.max(1e-6, d));
    dx *= k; dz *= k; m.vx += dx; m.vz += dz;
  }

  private man(m: Man, dt: number) {
    switch (m.act) {
      case 'move': case 'ready': this.run(m, dt); break;
      case 'charge': m.charge = Math.min(1, m.charge + dt / 0.9); m.aura = m.charge; this.run(m, dt, 0.42); break;
      case 'windup': {
        const t = this.men[m.target];
        if (!t) break;
        const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz);
        m.stickX = (dx / d) * 0.3; m.stickZ = (dz / d) * 0.3; m.face = Math.atan2(dz, dx);
        this.run(m, dt); m.stickX = m.stickZ = 0;
        if (m.actTime >= m.actSpan) {
          const h = TACKLE[m.tackle];
          m.dirX = dx / d; m.dirZ = dz / d; m.yaw = Math.atan2(dz, dx); m.vx = m.dirX * h.speed; m.vz = m.dirZ * h.speed;
          this.begin(m, 'tackle', h.active + 0.06);
        }
        break;
      }
      case 'tackle': {
        const h = TACKLE[m.tackle], t = this.men[m.target];
        const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz);
        const immune = t.act === 'leap' || t.act === 'slide' || t.act === 'dodge';
        if (d < h.reach && !immune && t.act !== 'pinned') {
          m.offX = (-dx / d) * h.offset; m.offZ = (-dz / d) * h.offset;
          this.begin(m, 'hold');
          t.vx = t.vx * 0.45 + m.dirX * h.speed * 0.28; t.vz = t.vz * 0.45 + m.dirZ * h.speed * 0.28;
          if (t.act !== 'struggle') this.begin(t, 'struggle');
        } else if (m.actTime >= m.actSpan) { m.vx *= 0.55; m.vz *= 0.55; this.begin(m, 'whiff', h.whiff); }
        break;
      }
      case 'strike': {
        const left = this.live.get(m);
        if (left === undefined) { this.rest(m, 8, dt); if (m.actHit > 0 && m.actTime >= m.actHit && m.actSpan > 0.45 && m.charge === 0) this.launch(m); if (m.actTime >= m.actSpan) { m.charge = 0; this.begin(m, 'move'); } break; }
        const sp = Math.hypot(m.vx, m.vz), t = this.men[m.target], dash = m.charge > 0;
        const to = Math.atan2(m.dirZ, m.dirX);
        m.yaw += Math.max(-22 * dt, Math.min(22 * dt, wrap(to - m.yaw)));
        let rest = left - sp * dt, hit = false;
        for (const o of this.men) if (o.side !== m.side && o.act !== 'blown' && o.act !== 'down' && (dash || o === t)) {
          const d = Math.hypot(o.x - m.x, o.z - m.z);
          if (d < (dash ? 1.05 : m.limb.startsWith('hand') ? 1.06 : 1.26)) {
            this.blow(o, (o.x - m.x) / d + (dash ? m.dirX : 0), (o.z - m.z) / d + (dash ? m.dirZ : 0), dash ? m.charge : 0.3);
            hit = true;
          }
        }
        if (hit && !dash) rest = 0;
        if (rest <= 0) { this.live.delete(m); m.actHit = m.actTime; m.actSpan = m.actTime + 0.25; m.vx = m.dirX * (dash ? 5 : 1.6); m.vz = m.dirZ * (dash ? 5 : 1.6); if (dash) m.charge = 0.01; } else this.live.set(m, rest);
        break;
      }
      case 'dodge': case 'leap': case 'slide': {
        const t = Math.min(1, m.actTime / m.actSpan), dist = m.act === 'leap' ? 2.9 : m.act === 'slide' ? 3 : m.actSpan > 0.4 ? 2.1 : 1.9;
        const v = (dist / m.actSpan) * (m.act === 'leap' ? 1 : 1.7 - 1.4 * t);
        m.vx = m.dirX * v; m.vz = m.dirZ * v; m.y = m.act === 'leap' ? 4 * 1.05 * t * (1 - t) : 0;
        if (m.act === 'slide') m.yaw += Math.max(-14 * dt, Math.min(14 * dt, wrap(Math.atan2(m.dirZ, m.dirX) - m.yaw)));
        if (t >= 1) { m.y = 0; const s = Math.hypot(m.vx, m.vz), k = Math.min(1, 5.4 / s); m.vx *= k; m.vz *= k; this.begin(m, 'move'); }
        break;
      }
      case 'blown':
        m.vy -= 9.81 * dt; m.y += m.vy * dt; this.rest(m, 1.5, dt);
        if (m.y <= 0) { m.y = 0; m.vx *= 0.5; m.vz *= 0.5; this.begin(m, 'down', 0.85); }
        break;
      case 'down': this.rest(m, 9, dt); if (m.actTime >= m.actSpan) this.begin(m, 'rise', 0.7); break;
      case 'rise': this.rest(m, 12, dt); if (m.actTime >= m.actSpan) this.begin(m, m.side === 1 ? 'dejected' : 'move'); break;
      case 'dejected': m.stickZ = 0.28; m.stickX = 0; m.face = Math.PI / 2; this.run(m, dt); break;
      case 'burst': case 'awaken': case 'stagger': case 'whiff': this.rest(m, 13, dt); if (m.actTime >= m.actSpan) this.begin(m, 'move'); break;
      case 'hold': case 'struggle': return;
      default: this.rest(m, 14, dt);
    }
    m.x += m.vx * dt; m.z += m.vz * dt;
  }

  private pile(dt: number) {
    const r = this.men.find((m) => m.act === 'struggle' || m.act === 'pinned');
    if (!r) return;
    const n = this.men.filter((m) => m.act === 'hold').length;
    const sp = r.act === 'pinned' ? 0 : (2 * 0.75) / (1 + 0.75 * (n - 1)), k = Math.min(1, 9 * dt);
    r.vx += (r.stickX * sp - r.vx) * k; r.vz += (r.stickZ * sp - r.vz) * k;
    r.x += r.vx * dt; r.z += r.vz * dt;
    if (r.act === 'struggle') r.yaw += Math.max(-4.5 * dt, Math.min(4.5 * dt, wrap(Math.atan2(r.stickZ, r.stickX - 0.7) - r.yaw)));
    for (const m of this.men) if (m.act === 'hold') {
      m.x += (r.x + m.offX - m.x) * 0.35; m.z += (r.z + m.offZ - m.z) * 0.35; m.vx = r.vx; m.vz = r.vz;
      m.yaw += Math.max(-0.2, Math.min(0.2, wrap(Math.atan2(-m.offZ, -m.offX) - m.yaw)));
    }
  }

  release(r: Man, power: number) {
    for (const m of this.men) if (m.act === 'hold') this.blow(m, m.x - r.x, m.z - r.z, power);
    this.begin(r, 'burst', 0.24);
  }
}
