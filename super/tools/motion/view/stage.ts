import { COURT, ROLES } from '../../../src/contract.ts';
import type { Act, Limb, PlayerView, RaidView, Tackle } from '../../../src/contract.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type Man = Mutable<PlayerView> & { stickX: number; stickZ: number; face: number | null; vy: number; offX: number; offZ: number; mind?: ((m: Man, s: Stage) => void) | undefined };

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const TACKLE: Record<Tackle, { speed: number; reach: number; active: number; whiff: number; offset: number }> = {
  ankle: { speed: 4.6, reach: 0.95, active: 0.34, whiff: 0.95, offset: 0.62 },
  thigh: { speed: 4.6, reach: 0.9, active: 0.3, whiff: 0.8, offset: 0.55 },
  waist: { speed: 4.4, reach: 0.9, active: 0.3, whiff: 0.7, offset: 0.48 },
  block: { speed: 3.2, reach: 0.95, active: 0.34, whiff: 0.55, offset: 0.52 },
  dash: { speed: 5.8, reach: 0.9, active: 0.42, whiff: 0.9, offset: 0.5 },
};
const PROWL = 2.4;
const RUN = 5.2;

/** A stand-in for the simulation at the design's speeds, driven by a script instead of players. */
export class Stage {
  readonly men: Man[] = [];
  readonly view: Mutable<RaidView>;
  cues: { at: number; run: () => void }[] = [];
  flow = 1;

  constructor() {
    this.view = {
      tick: 0, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 1, play: 'shape', bonusOn: true, superTackleOn: false, doOrDie: false, danger: 0, threatX: 0, threatZ: 0,
      crossedBaulk: false, bonusTaken: false, tags: 0, struggle: 0, score: [0, 0], players: this.men,
    };
  }

  add(x: number, z: number, yaw: number, raider = false, mind?: (m: Man, s: Stage) => void): Man {
    const id = this.men.length;
    const m: Man = {
      id, side: raider ? 0 : 1, slot: id, role: ROLES[(id + 6) % 7], link: -1, raider, human: raider, onMat: true, x, y: 0, z, vx: 0, vz: 0, yaw, act: 'move', actTime: 0, actSpan: 0, actHit: 0, dirX: 0, dirZ: 0,
      target: -1, limb: 'handR', tackle: 'ankle', aura: 0, intent: 0, stamina: 1, stickX: 0, stickZ: 0, face: yaw, vy: 0, offX: 0, offZ: 0, mind,
    };
    this.men.push(m);
    return m;
  }

  /** The seven in their shape, moving with the raider and anchored to the court. */
  shape(r: Man) {
    const place: Record<string, readonly [number, number]> = { cornerL: [6.7, 4.7], inL: [6.35, 3.2], coverL: [5.35, 1.75], centre: [6.6, 0], coverR: [5.35, -1.75], inR: [6.35, -3.2], cornerR: [6.7, -4.7] };
    const seven = ROLES.map((role, i) => {
      const [x, z] = place[role], phase = i * 1.7, near = i < 2 ? 0 : i > 4 ? 1 : 2;
      const m = this.add(x, z, Math.PI, false, (d, s) => {
        d.face = Math.atan2(r.z - d.z, r.x - d.x);
        if (d.act !== 'move') return;
        const t = s.view.time + (near < 2 ? near * 5 : phase), give = Math.max(0, r.x - 3.4) * 0.32;
        const tx = Math.min(COURT.halfLength - 0.5, x + give + 0.12 * Math.sin(t * 1.3)), tz = Math.max(0.5 - COURT.halfWidth, Math.min(COURT.halfWidth - 0.5, z + r.z * 0.28 + 0.14 * Math.sin(t * 0.9)));
        const dx = tx - d.x, dz = tz - d.z, l = Math.hypot(dx, dz), k = l < 0.06 ? 0 : Math.min(1, l * 1.6);
        d.stickX = (dx / (l || 1)) * k; d.stickZ = (dz / (l || 1)) * k;
        d.intent = Math.max(0, 0.6 - Math.hypot(r.x - d.x, r.z - d.z) * 0.15);
      });
      m.role = role;
      return m;
    });
    this.join(seven[0], seven[1]); this.join(seven[6], seven[5]);
    return seven;
  }

  join(a: Man, b: Man) { a.link = b.id; b.link = a.id; }
  part(m: Man) { const o = this.men[m.link]; if (o) { o.link = -1; m.link = -1; } }

  at(t: number, run: () => void) { this.cues.push({ at: t, run }); return this; }

  begin(m: Man, act: Act, span = 0, hit = 0) { m.act = act; m.actTime = 0; m.actSpan = span; m.actHit = hit; if (act !== 'move') this.part(m); }

  /** A touch: he leans, dabs at `hit` and is back in his stance by the end. */
  strike(m: Man, target: Man, limb: Limb) {
    const dx = target.x - m.x, dz = target.z - m.z, d = Math.hypot(dx, dz);
    m.target = target.id; m.limb = limb; m.dirX = dx / d; m.dirZ = dz / d;
    this.begin(m, 'strike', limb.startsWith('foot') ? 0.62 : 0.5, limb.startsWith('foot') ? 0.24 : 0.2);
    this.step_ = Math.max(0, Math.min(0.55, d - (limb.startsWith('foot') ? 1.0 : 0.95)));
  }
  private step_ = 0;

  feint(m: Man, dirX: number, dirZ: number, limb: Limb = 'handR') {
    const l = Math.hypot(dirX, dirZ);
    m.dirX = dirX / l; m.dirZ = dirZ / l; m.limb = limb; m.target = -1;
    this.begin(m, 'feint', 0.42, 0.18);
  }

  evade(m: Man, act: 'dodge' | 'leap' | 'slide', dirX: number, dirZ: number) {
    const l = Math.hypot(dirX, dirZ);
    m.dirX = dirX / l; m.dirZ = dirZ / l;
    this.begin(m, act, act === 'leap' ? 0.62 : act === 'slide' ? 0.75 : 0.4);
  }

  windup(m: Man, tackle: Tackle, target: Man, span = 0.45) { m.tackle = tackle; m.target = target.id; m.intent = 0.9; this.begin(m, 'windup', span); }

  /** A tackle that cannot miss, from bearing `angle`. */
  pounce(m: Man, tackle: Tackle, target: Man, angle: number) {
    m.x = target.x + 1.15 * Math.cos(angle); m.z = target.z + 1.15 * Math.sin(angle); m.tackle = tackle; m.target = target.id;
    this.windup(m, tackle, target, 0.12);
  }

  touch(m: Man) { this.begin(m, 'touched', 1.4); m.face = null; m.mind = (o) => { o.stickX = o.actTime > 0.45 ? 0.05 : 0; o.stickZ = o.actTime > 0.45 ? 0.55 * (o.z < 0 ? -1 : 1) : 0; }; this.view.tags++; }

  /** Shoved or thrown off his feet. */
  blow(m: Man, dirX: number, dirZ: number, power: number) {
    const l = Math.hypot(dirX, dirZ);
    m.dirX = dirX / l; m.dirZ = dirZ / l;
    const v = 3 + 2.5 * power;
    m.vx = m.dirX * v; m.vz = m.dirZ * v; m.intent = 0;
    this.begin(m, 'blown', 0.45 + 0.25 * power);
  }

  step(real: number) {
    const dt = real * this.flow, v = this.view;
    v.tick++; v.time += dt; v.flow = this.flow;
    for (const c of this.cues) if (c.at <= v.time) c.run();
    this.cues = this.cues.filter((c) => c.at > v.time);
    for (const m of this.men) { m.actTime += dt; m.mind?.(m, this); this.man(m, dt); }
    this.pile(dt);
    for (let i = 0; i < this.men.length; i++) for (let j = i + 1; j < this.men.length; j++) {
      const a = this.men[i], b = this.men[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, least = 0.62;
      if (d >= least || !this.stands(a) || !this.stands(b)) continue;
      const k = (least - d) / d / 2;
      a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k;
    }
    const r = this.men[0];
    if (r?.raider && v.bonusOn && !v.bonusTaken && r.x > COURT.bonus) v.bonusTaken = true;
  }
  private stands(m: Man) { return m.onMat && m.act !== 'hold' && m.act !== 'struggle' && m.act !== 'pinned' && m.act !== 'tackle' && m.act !== 'leap' && m.act !== 'slide' && m.act !== 'down' && m.act !== 'whiff'; }

  private rest(m: Man, f: number, dt: number) {
    const s = Math.hypot(m.vx, m.vz), k = s > 0 ? Math.max(0, s - f * dt) / s : 0;
    m.vx *= k; m.vz *= k;
  }

  private run(m: Man, dt: number, boost = 1) {
    const sp = Math.hypot(m.vx, m.vz), l = Math.hypot(m.stickX, m.stickZ);
    const face = m.face ?? (l > 0.1 ? Math.atan2(m.stickZ, m.stickX) : m.yaw), rate = (9 - 3 * Math.min(1, sp / RUN)) * dt;
    m.yaw += Math.max(-rate, Math.min(rate, wrap(face - m.yaw)));
    const c = l > 0 ? (m.stickX * Math.cos(m.yaw) + m.stickZ * Math.sin(m.yaw)) / l : 0, home = m.face === null ? Math.max(0, c) ** 2 : 0, top = (PROWL + (RUN - PROWL) * home) * boost;
    const dx = m.stickX * top - m.vx, dz = m.stickZ * top - m.vz, a = l < 0.05 ? 16 : 13;
    const d = Math.hypot(dx, dz), k = Math.min(1, (a * dt) / Math.max(1e-6, d));
    m.vx += dx * k; m.vz += dz * k;
  }

  private man(m: Man, dt: number) {
    switch (m.act) {
      case 'move': case 'ready': case 'touched': case 'dejected': this.run(m, dt); break;
      case 'windup': {
        const t = this.men[m.target], dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz);
        m.stickX = (dx / d) * 0.35; m.stickZ = (dz / d) * 0.35; m.face = Math.atan2(dz, dx);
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
      case 'strike': case 'feint': {
        const to = Math.atan2(m.dirZ, m.dirX), far = m.act === 'strike' ? this.step_ : 0.16, out = m.actTime < m.actHit;
        m.yaw += Math.max(-9 * dt, Math.min(9 * dt, wrap(to - m.yaw)));
        const v = out ? far / m.actHit : (-0.7 * far) / (m.actSpan - m.actHit);
        m.vx += (m.dirX * v - m.vx) * 0.3; m.vz += (m.dirZ * v - m.vz) * 0.3;
        const t = this.men[m.target];
        if (m.act === 'strike' && t && t.act !== 'touched' && m.actTime >= m.actHit && m.actTime - dt < m.actHit) this.touch(t);
        if (m.actTime >= m.actSpan) this.begin(m, 'move');
        break;
      }
      case 'dodge': case 'leap': case 'slide': {
        const t = Math.min(1, m.actTime / m.actSpan), dist = m.act === 'leap' ? 1.9 : m.act === 'slide' ? 1.9 : 1.25;
        const v = (dist / m.actSpan) * (m.act === 'leap' ? 1 : 1.5 - t);
        m.vx = m.dirX * v; m.vz = m.dirZ * v; m.y = m.act === 'leap' ? 4 * 0.6 * t * (1 - t) : 0;
        if (m.act === 'slide') m.yaw += Math.max(-9 * dt, Math.min(9 * dt, wrap(Math.atan2(m.dirZ, m.dirX) - m.yaw)));
        if (t >= 1) { m.y = 0; this.begin(m, 'move'); }
        break;
      }
      case 'blown': this.rest(m, 5, dt); if (m.actTime >= m.actSpan) this.begin(m, 'down', 0.85); break;
      case 'down': this.rest(m, 9, dt); if (m.actTime >= m.actSpan) this.begin(m, 'rise', 0.9); break;
      case 'rise': this.rest(m, 12, dt); if (m.actTime >= m.actSpan) this.begin(m, 'move'); break;
      case 'stagger': case 'whiff': this.rest(m, 9, dt); if (m.actTime >= m.actSpan) this.begin(m, 'move'); break;
      case 'hold': case 'struggle': return;
      default: this.rest(m, 14, dt);
    }
    m.x += m.vx * dt; m.z += m.vz * dt;
  }

  private pile(dt: number) {
    const r = this.men.find((m) => m.act === 'struggle' || m.act === 'pinned');
    if (!r) return;
    const n = this.men.filter((m) => m.act === 'hold').length;
    const sp = r.act === 'pinned' ? 0 : 1.1 / (1 + 0.75 * (n - 1)), k = Math.min(1, 9 * dt);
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
    this.begin(r, 'move');
  }
}
