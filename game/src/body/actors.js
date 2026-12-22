// Turns the state of the match into fourteen performances. The raider moves first, so the men holding him can put their
// hands on where he really is.
import { MathUtils, Vector3 } from 'three';
import S from '../engine/engine.js';
import { Athlete } from './squad.js';
import * as P from './poses.js';

const V = () => new Vector3();
const { clamp } = MathUtils;
const wrap = (a) => a - P.TAU * Math.round(a / P.TAU);
const a = V(), b = V(), c = V(), n = V(), look = V();
const TACKLE_FEEL = { ankle: 5, thigh: 5, waist: 6, dive: 7, push: 9, chain: 6 };

export class Actors {
  constructor(scene, asset, looks) {
    this.list = looks.map((l) => new Athlete(asset, l));
    for (const x of this.list) scene.add(x.root);
    this.smooth = looks.map(() => ({ x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }));
    this.time = 0;
  }
  dispose() { for (const x of this.list) x.dispose(); }

  /** Knocks and flashes for things that just happened. */
  react(e, players) {
    const p = players[e.p], q = players[e.q];
    const hit = (who, from, power) => {
      const d = Math.hypot(who.x - from.x, who.z - from.z) || 1;
      this.list[who.id].body.knock((who.x - from.x) / d, (who.z - from.z) / d, power);
    };
    if (e.type === 'touch') { hit(q, p, 4.5); this.list[q.id].flash.value = 0.5; }
    else if (e.type === 'grab') hit(q, p, TACKLE_FEEL[e.k] ?? 5);
    else if (e.type === 'shove') hit(q, p, 9);
    else if (e.type === 'break') for (const o of players) if (o.k === 'torn') hit(o, p, 7);
  }

  update(match, view, dt) {
    const { h, players } = match, dtSim = dt * h.slow;
    this.time += dtSim;
    const raider = players[h.raider];
    const order = raider ? [raider, ...players.filter((p) => p !== raider)] : players;
    for (const p of order) {
      const s = view[p.id], body = this.list[p.id].body;
      body.begin(s, dtSim);
      const how = this.perform(p, raider, h, players, view, body);
      body.finish(how.pose, dtSim, how);
      const f = this.list[p.id].flash;
      f.value = Math.max(0, f.value - dt * 3);
    }
  }

  perform(p, raider, h, players, view, body) {
    const T = this.time, t = p.t, i = p.id;
    const speed = Math.hypot(body.vx, body.vz) / body.scale;
    const ahead = (body.vx * body.cos + body.vz * body.sin) / (Math.hypot(body.vx, body.vz) || 1);
    const att = p.team === h.att, live = h.phase === 'raid', isRaider = p === raider;
    const pace = P.ease((speed - 2.6) / 1.4) * P.ease((ahead - 0.35) / 0.4);
    const seen = isRaider ? this.nearest(p, players, view) : raider;
    if (seen) { const o = view[seen.id]; look.set(o.x, 1.2 * this.list[seen.id].body.scale, o.z); } else look.set(0, 1.2, 0);
    const res = (pose, o) => ({ pose, look, ...o });

    if (p.out) return res(P.breathe(P.SEATED, T, i, 1.5), { rate: 5 });
    if (h.phase === 'result' || h.phase === 'over') {
      if (p.st === 'held') return res(h.how === 'home' ? P.STRETCH : P.PRONE, { rate: 9 });
      if (p.st === 'hold') { this.wrapArms(p, raider, body); return res({ ...P.hold(p.k === 'dive' ? 'dive' : 'ankle', T), hy: 0.32 }, { rate: 8 }); }
    }
    switch (p.st) {
      case 'cheer': look.set(p.x + 6 * Math.cos(p.yaw), 2.2, p.z + 6 * Math.sin(p.yaw)); return res(P.cheer(i + h.raid, t), { rate: 11 });
      case 'sad': return res(P.sad(i, t), { rate: 5, look: undefined });
      case 'tag': return this.tag(p, players, body, res);
      case 'kick': {
        const q = players[p.tgt], k = P.pulse(t, 0.08, 0.19, 0.34, 0.5);
        if (q) {
          const o = this.list[q.id].body;
          o.world('pelvis', a, 'calf_l', 0.35);
          this.surface(a, body, 0.12);
          const far = Math.hypot(a.x - body.x, a.z - body.z), max = 1.02 * body.scale;
          if (far > max) { a.x = body.x + (a.x - body.x) * max / far; a.z = body.z + (a.z - body.z) * max / far; }
          if (k > 0.05) { body.grab('k', a, null, 40); }
        }
        return res(P.kick(t), { rate: 26 });
      }
      case 'dodge': {
        const s = p.dx * body.sin - p.dz * body.cos;
        const pose = p.k === 'duck' ? P.duck(t) : p.k === 'jump' ? P.jump(t) : P.sidestep(t, s >= 0 ? 1 : -1);
        return res(pose, { rate: 28 });
      }
      case 'held': {
        const low = players.some((o) => o.st === 'hold' && (o.k === 'ankle' || o.k === 'dive'));
        return res(P.held(T, h.tug, low), { rate: 12, look: look.set(body.x + 3 * (h.att ? 1 : -1), 0.5, body.z) });
      }
      case 'hold': this.wrapArms(p, raider, body); return res(P.hold(p.k, T + i), { rate: 13 });
      case 'tackle': {
        const { live: flight, wind } = this.timing(p);
        if (p.k === 'push' && t > wind * 0.6) for (const [s, x] of [['l', 0.13], ['r', -0.13]]) this.palmOn(raider, 'spine_02', s, x, body, 0.17, 26);
        return res(P.tackle(p.k, t, wind, flight), { rate: 24 });
      }
      case 'hop': return res(P.hop(t), { rate: 24 });
      case 'down': return res(P.down(p.k, t, p.wind), { rate: 13 });
      case 'stumble': return res(isRaider ? { ...P.stumble(t, p.wind), lx: 0.5, ly: 0.05, rx: -0.5 } : P.stumble(t, p.wind), { rate: 15 });
    }
    if (isRaider && h.phase === 'set') return res(h.pt < 1.75 && !h.golden ? P.respect(h.pt) : P.breathe(P.PROWL, T, i), { rate: 10 });
    if (isRaider && live) {
      const sway = Math.sin(T * 4.4) * (1 - pace);
      const p0 = P.run(body.stride ?? 0, pace);
      const base = p.tgt >= 0 || body.lead > 0 ? p0 : P.mirror(p0);
      return res({ ...P.breathe(base, T * 1.8, i, 1.4), cw: base.cw + sway * 0.12, hx: base.hx + sway * 0.03, lz: base.lz + 0.05 * sway * (1 - pace) }, { rate: 13 });
    }
    if (!att && (live || h.phase === 'set')) {
      // Low and wide, sinking further as he comes close, hands joined with the man beside him.
      const near = raider && live ? clamp(1.6 - Math.hypot(raider.x - p.x, raider.z - p.z) / 2.6, 0, 1) : 0;
      const p0 = P.mix(P.GUARD, P.run(body.stride ?? 0, 1), pace);
      const low = 0.05 * near * (1 - pace), bounce = Math.sin(T * 6.2 + i * 1.7) * 0.012 * (1 - pace);
      this.joinHands(p, players, view, body, h);
      return res({ ...P.breathe(p0, T * 1.5, i), hy: p0.hy - low + bounce, lz: p0.lz + 0.12 * near, rz: p0.rz + 0.12 * near, ly: p0.ly + 0.08 * near, ry: p0.ry + 0.08 * near }, { rate: 11 });
    }
    // Everyone else walks, jogs or stands and watches.
    const relaxed = P.breathe(live ? { ...P.STAND, hy: 0.88, hp: 0.16, cp: 0.24, sw: 0.2 } : P.STAND, T, i);
    const g = body.stride ?? 0, w = clamp(speed / 1.6, 0, 1);
    const walk = { ...relaxed, lz: relaxed.lz - 0.2 * g * w, rz: relaxed.rz + 0.2 * g * w, cw: -0.12 * g * w, ly: relaxed.ly + 0.05 * w, ry: relaxed.ry + 0.05 * w };
    return res(P.mix(walk, P.run(g, 1), pace), { rate: 9 });
  }

  tag(p, players, body, res) {
    const q = players[p.tgt];
    let side = 1, reach = 1;
    if (q) {
      const o = this.list[q.id].body;
      o.world('spine_02', a);
      side = p.t < 0.05 ? (body.lead = (a.x - body.x) * body.sin - (a.z - body.z) * body.cos > -0.12 ? 1 : -1) : body.lead;
      // Shoulder, arm or chest, whichever is nearest to him.
      const l = o.world('upperarm_l', b).distanceToSquared(c.set(body.x, 1, body.z)), r = o.world('upperarm_r', n).distanceToSquared(c);
      a.lerp(l < r ? b : n, 0.55);
      this.surface(a, body, 0.1);
      const k = P.pulse(p.t, 0.05, 0.13, 0.26, 0.36);
      if (k > 0.1) body.grab(side > 0 ? 'l' : 'r', a, n.set(body.cos, 0.15, body.sin), 42);
    } else side = body.lead;
    reach = q ? 1 : 0.7;
    const pose = P.tag(p.t, reach);
    return res(side > 0 ? pose : P.mirror(pose), { rate: 30 });
  }
  timing(p) {
    const live = { ankle: 0.18, thigh: 0.2, waist: 0.2, dive: 0.34, push: 0.22 }[p.k] ?? 0.2;
    return { live, wind: p.wind };
  }
  /** Moves a point on somebody's bone out to the skin on this body's side. */
  surface(at, body, radius) {
    n.set(body.x - at.x, 0, body.z - at.z).normalize();
    return at.addScaledVector(n, radius * body.scale);
  }
  palmOn(q, bone, side, x, body, radius, rate) {
    this.list[q.id].body.world(bone, a);
    n.set(body.x - a.x, 0, body.z - a.z).normalize();
    a.addScaledVector(n, radius).add(c.set(body.sin * x, 0, -body.cos * x));
    body.grab(side, a, c.copy(n).multiplyScalar(-1), rate);
  }

  /** Both arms go round the ankle, the thigh or the waist, a hand on each side of it. */
  wrapArms(p, raider, body) {
    if (!raider) return;
    const o = this.list[raider.id].body;
    const low = p.k === 'ankle' || p.k === 'dive', thigh = p.k === 'thigh';
    let radius = 0.17, far = 0.11;
    if (low || thigh) {
      const l = o.world('calf_l', b).distanceToSquared(c.set(body.x, 0.3, body.z)), r = o.world('calf_r', n).distanceToSquared(c);
      const s = l < r ? 'l' : 'r';
      if (low) { o.world('foot_' + s, a, 'calf_' + s, 0.32); radius = 0.065; far = 0.03; } else { o.world('calf_' + s, a, 'thigh_' + s, 0.5); radius = 0.1; far = 0.07; }
    } else {
      o.world('pelvis', a, 'spine_02', 0.45);
    }
    c.set(a.x - body.x, 0, a.z - body.z).normalize(); // toward him
    for (const [side, x] of [['l', 1], ['r', -1]]) {
      // Hands meet round the back of it, one just above the other.
      b.copy(a).addScaledVector(c, far);
      b.x += -c.z * -x * radius; b.z += c.x * -x * radius;
      b.y += 0.035 * x;
      n.set(c.z * -x, 0, -c.x * -x).addScaledVector(c, -0.6);
      body.grab(side, b, n, 22);
    }
  }

  /** Neighbours in a chain meet halfway, hand in hand. */
  joinHands(p, players, view, body, h) {
    if (h.phase !== 'raid' && h.phase !== 'set') return;
    const join = (q, side) => {
      const o = view[q.id], me = view[p.id];
      const y = 0.5 * (this.list[p.id].body.pose.hy + this.list[q.id].body.pose.hy) * 0.5 + 0.42;
      a.set((o.x + me.x) / 2, y, (o.z + me.z) / 2);
      n.set(o.x - me.x, 0, o.z - me.z).normalize();
      a.addScaledVector(n, -0.035).add(c.set(body.cos, 0, body.sin).multiplyScalar(0.16));
      body.grab(side, a, c.set(-body.cos * 0.2 + n.x, p.id < q.id ? -0.7 : 0.7, -body.sin * 0.2 + n.z), 9);
    };
    const mates = [];
    if (p.link >= 0) mates.push(players[p.link]);
    for (const q of players) if (q.link === p.id) mates.push(q);
    const used = {};
    for (const q of mates) {
      const left = (q.x - p.x) * body.sin - (q.z - p.z) * body.cos;
      const side = left > 0 ? 'l' : 'r';
      if (!used[side]) { used[side] = true; join(q, side); }
    }
  }
  nearest(p, players, view) {
    let best, far = 1e9;
    for (const q of players) {
      if (q.team === p.team || q.out) continue;
      const d = Math.hypot(view[q.id].x - view[p.id].x, view[q.id].z - view[p.id].z);
      if (d < far) { far = d; best = q; }
    }
    return best;
  }
  faces(match, dt, camera) {
    const { h, players } = match, live = h.phase === 'raid';
    for (const p of players) {
      const x = this.list[p.id];
      if (!x.root.visible || camera.position.distanceToSquared(x.root.position) > 90) continue;
      const contact = p.st === 'held' || p.st === 'hold', act = ['tag', 'kick', 'tackle', 'dodge', 'down', 'stumble'].includes(p.st);
      x.face.head.updateWorldMatrix(true, false);
      x.express(dt, { target: live && !p.out ? x.body.look : null, active: live && !p.out, contact, pressure: contact ? 1 : act ? 0.7 : 0.2, won: p.st === 'cheer' });
    }
  }
}
export const lerpAngle = (x, y, k) => x + wrap(y - x) * k;
export { S };
