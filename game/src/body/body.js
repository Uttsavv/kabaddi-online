// One athlete in motion. Reads what the engine says he is doing, picks the pose, plants his feet, and lays his hands on
// whatever they are supposed to be touching.
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import * as P from './poses.js';
import { Rig } from './rig.js';

const { clamp, damp, lerp } = MathUtils;
const V = () => new Vector3(), Q = () => new Quaternion();
const wrap = (a) => a - P.TAU * Math.round(a / P.TAU);
const SIDES = [['l', 1, 'a'], ['r', -1, 'b']];
const ANKLE = 0.079, BALL = { y: -0.042, z: 0.156 };

export class Body {
  constructor(root, scale) {
    this.root = root;
    this.scale = scale;
    root.scale.setScalar(scale);
    this.rig = new Rig(root);
    this.pose = { ...P.STAND };
    this.gait = 0;
    this.feet = SIDES.map(([, s]) => ({ s, x: 0, z: 0, yaw: 0, y: 0, pitch: 0, air: false, u: 0, dur: 0.2, fx: 0, fz: 0, fyaw: 0 }));
    this.touch = { l: { at: V(), palm: V(), w: 0, on: false, rate: 20 }, r: { at: V(), palm: V(), w: 0, on: false, rate: 20 }, k: { at: V(), w: 0, on: false, rate: 24 } };
    this.sway = { p: 0, r: 0, vp: 0, vr: 0 };
    this.lean = { f: 0, s: 0 };
    this.vx = this.vz = 0;
    this.look = V().set(0, 1.5, 3);
    this.lead = 1;
    this.fresh = true;
  }
  toLocal(v, out) {
    const dx = v.x - this.x, dz = v.z - this.z, k = 1 / this.scale;
    return out.set((dx * this.sin - dz * this.cos) * k, (v.y - this.y) * k, (dx * this.cos + dz * this.sin) * k);
  }
  /** World place of a bone, or of a point `along` the way to another. */
  world(bone, out, to, along = 0) {
    out.copy(this.rig.p[bone]);
    if (to) out.lerp(this.rig.p[to], along);
    const { x, y, z } = out, k = this.scale;
    return out.set(this.x + (x * this.sin + z * this.cos) * k, this.y + y * k, this.z + (-x * this.cos + z * this.sin) * k);
  }
  /** A knock from a world direction rocks the whole trunk. */
  knock(dx, dz, power) {
    this.sway.vp += (dx * this.cos + dz * this.sin) * power;
    this.sway.vr -= (dx * this.sin - dz * this.cos) * power;
  }
  grab(side, at, palm, rate = 20) {
    const t = this.touch[side];
    if (t.on && t.w > 0.6) t.at.lerp(at, 0.6); else t.at.copy(at);
    if (palm) t.palm.copy(palm);
    t.on = true;
    t.rate = rate;
  }

  /** `s` is the smoothed player, `m` the match head. Hands are asked for between `begin` and `finish`. */
  begin(s, dt) {
    this.x = s.x; this.z = s.z; this.y = 0;
    this.yaw = s.yaw;
    this.cos = Math.cos(s.yaw); this.sin = Math.sin(s.yaw);
    this.touch.l.on = this.touch.r.on = this.touch.k.on = false;
    if (dt <= 0) return;
    const ax = (s.vx - this.vx) / dt, az = (s.vz - this.vz) / dt;
    this.vx = s.vx; this.vz = s.vz;
    this.lean.f = damp(this.lean.f, clamp(ax * this.cos + az * this.sin, -30, 30), 9, dt);
    this.lean.s = damp(this.lean.s, clamp(ax * this.sin - az * this.cos, -30, 30), 9, dt);
  }

  walk(dt, width, stagger, toe, freeze) {
    const { feet, cos, sin } = this, k = this.scale;
    const fwd = (this.vx * cos + this.vz * sin) / k, left = (this.vx * sin - this.vz * cos) / k;
    const speed = Math.hypot(fwd, left), ahead = Math.max(0, fwd) / (speed || 1);
    const running = P.ease((speed * ahead - 2.4) / 1.6);
    const duty = lerp(speed < 1.4 ? 0.62 : 0.54, 0.38, running);
    const cycle = Math.min(lerp(lerp(0.9, 0.5, clamp(speed / 2.2, 0, 1)), 0.62, running), (0.78 + 0.25 * running) / (Math.max(speed, 0.4) * duty));
    const moving = speed > 0.22 && !freeze;
    if (moving && !this.moving) {
      // The trailing foot leaves first.
      const behind = (f) => (f.x - this.x) * this.vx + (f.z - this.z) * this.vz;
      this.gait = behind(feet[0]) < behind(feet[1]) ? duty - 1e-3 : duty - 0.5 - 1e-3;
    }
    this.moving = moving;
    const before = this.gait;
    if (moving) this.gait += dt / cycle;
    for (const [i, f] of feet.entries()) {
      const other = feet[1 - i];
      const hx = f.s * lerp(width, 0.075, running), hz = f.s * stagger * (1 - running) - 0.035;
      const homeX = this.x + (hx * sin + hz * cos) * k, homeZ = this.z + (-hx * cos + hz * sin) * k;
      const homeYaw = this.yaw - f.s * toe * (1 - 0.7 * running);
      if (this.fresh || freeze) {
        Object.assign(f, { x: homeX, z: homeZ, yaw: homeYaw, y: 0, pitch: 0, air: false });
        continue;
      }
      if (!f.air) {
        const off = Math.hypot(homeX - f.x, homeZ - f.z);
        const phase = (g) => g + 0.5 * i - duty;
        const due = moving ? Math.floor(phase(this.gait)) > Math.floor(phase(before)) : !other.air && (off > 0.13 || Math.abs(wrap(homeYaw - f.yaw)) > 0.5);
        if (due || off > 0.7) Object.assign(f, { air: true, u: 0, fx: f.x, fz: f.z, fyaw: f.yaw, dur: moving ? Math.max(0.11, (1 - duty) * cycle) : 0.2 });
        f.y = 0;
        f.pitch = damp(f.pitch, 0, 24, dt);
      }
      if (f.air) {
        f.u = Math.min(1, f.u + dt / f.dur);
        const left01 = (1 - f.u) * f.dur + duty * cycle * 0.5;
        let tx = homeX, tz = homeZ;
        if (moving) {
          let ox = hx + left * left01, oz = hz + fwd * left01;
          // Feet gather but never cross when he slides sideways.
          const gap = lerp(0.1, 0.03, running), bx = left * (1 - f.u) * f.dur;
          if ((ox - bx) * f.s < gap) ox = bx + f.s * gap;
          const reach = Math.hypot(ox - bx, oz - fwd * (1 - f.u) * f.dur);
          if (reach > 0.62) oz *= 0.62 / reach;
          tx = this.x + (ox * sin + oz * cos) * k; tz = this.z + (-ox * cos + oz * sin) * k;
        }
        const e = P.ease(f.u);
        f.x = lerp(f.fx, tx, e); f.z = lerp(f.fz, tz, e);
        f.yaw = f.fyaw + wrap(homeYaw - f.fyaw) * e;
        const arc = Math.sin(Math.PI * f.u);
        f.y = arc * lerp(0.05 + 0.02 * speed, 0.24, running);
        // Peel off the toe, land near flat.
        f.pitch = lerp(0.35, 1.05, running) * P.pulse(f.u, -0.2, 0.18, 0.3, 0.8) * Math.min(1, speed) - 0.2 * ahead * P.pulse(f.u, 0.6, 0.9, 1, 1.4);
        if (f.u >= 1) { f.air = false; f.y = 0; }
      }
    }
    this.fresh = false;
    // -1 to 1: how far the left leg is ahead of the right.
    const d = ((feet[0].x - feet[1].x) * cos + (feet[0].z - feet[1].z) * sin) / k;
    this.stride = clamp(d / 0.75, -1, 1);
    return { speed, fwd, left, running, bob: moving ? Math.cos(this.gait * 2 * P.TAU - 0.6) : 0 };
  }

  /** Eases toward `want`, adds weight and momentum, then solves the skeleton. */
  finish(want, dt, { rate = 14, jy = 0, look, hop = 0 } = {}) {
    const p = this.pose, rig = this.rig, k = 1 - Math.exp(-rate * dt);
    if (this.fresh) Object.assign(p, want);
    else for (const n of P.KEYS) p[n] += (want[n] - p[n]) * k;
    const g = this.walk(dt, p.sw, p.sl, p.toe, p.ff > 0.6);
    const s = this.sway;
    for (let t = dt; t > 1e-5; t -= 0.016) {
      const h = Math.min(t, 0.016);
      s.vp += (-190 * s.p - 17 * s.vp) * h; s.vr += (-190 * s.r - 17 * s.vr) * h;
      s.p = clamp(s.p + s.vp * h, -0.7, 0.7); s.r = clamp(s.r + s.vr * h, -0.7, 0.7);
    }
    const ground = 1 - p.ff;
    const lf = this.lean.f * 0.011 * ground, ls = this.lean.s * 0.012 * ground;
    const push = clamp(g.speed / 4, 0, 1) * ground;
    this.root.position.set(this.x, jy, this.z);
    this.y = jy;
    this.root.rotation.set(0, Math.PI / 2 - this.yaw, 0);

    hip.set(p.hx + ls * 0.25 + g.left * 0.018 * ground, p.hy - 0.03 * push * (1 - g.running) - g.bob * lerp(0.012, 0.032, g.running) * Math.min(1, g.speed) * ground + hop, p.hz + lf * 0.2);
    const twist = 0.2 * this.stride * push * (1 - 0.4 * g.running);
    qHip.setFromEuler(euler.set(p.hp + lf + s.p * 0.45, p.hw + twist * 0.6, p.hr - ls * 0.6 + s.r * 0.45 + g.bob * 0.02 * push, 'YXZ'));
    const cw = p.cw - twist * 0.5;
    qChest.setFromEuler(euler.set(p.cp + lf * 1.3 + s.p, cw, p.cr - ls + s.r, 'YXZ'));

    // The eyes go to the danger and the head follows as far as the neck allows.
    if (look) this.look.lerp(look, 1 - Math.exp(-12 * dt));
    this.toLocal(this.look, v);
    const flat = Math.hypot(v.x, v.z);
    const upright = clamp(1.25 - Math.abs(p.cp) * 0.55, 0.25, 1);
    const turn = clamp(wrap(Math.atan2(v.x, v.z) - cw), -1.05, 1.05) * upright;
    const pitch = clamp(Math.atan2(rig.p.Head.y - v.y, Math.max(flat, 0.5)), -0.5, 0.6);
    qHead.setFromEuler(euler.set(clamp(pitch + p.nod * 0.7, p.cp - 1.15, p.cp + 0.6), cw + turn, (p.cr + s.r) * 0.35, 'YXZ'));
    rig.torso(hip, qHip, qChest, qHead);

    out.set(0, 0, 1).applyQuaternion(qHip);
    for (const [i, [side, sgn, key]] of SIDES.entries()) {
      const f = this.feet[i];
      this.toLocal(v.set(f.x, this.y, f.z), foot);
      foot.y = ANKLE + f.y;
      let fy = wrap(this.yaw - f.yaw), fp = f.pitch;
      if (p.ff > 0.001) {
        foot.lerp(v.set(p[key + 'x'], p[key + 'y'], p[key + 'z']), p.ff);
        fy = lerp(fy, sgn * p.toe * (p.ay > 0.2 || p.hy < 0.35 ? 0.3 : 1), p.ff);
        fp = lerp(fp, p[key + 'p'], p.ff);
      }
      if (side === 'r' && this.touch.k.w > 0.01) foot.lerp(this.toLocal(this.touch.k.at, v), this.touch.k.w);
      // A long stride lifts the heel before the leg runs out.
      const thigh = rig.place('thigh_' + side), leg = (rig.limb['leg' + side].l1 + rig.limb['leg' + side].l2) * 0.992;
      let toe = clamp(fp, 0, 0.9) * (1 - p.ff);
      const over = thigh.distanceTo(foot) - leg;
      if (over > 0 && p.ff < 0.5) {
        const lift = Math.min(1.1, Math.sqrt(over / 0.09) * 0.75);
        fp = Math.max(fp, lift);
        toe = fp;
      }
      if (fp > 0 && p.ff < 0.5) { foot.y += BALL.y + 0.0 - (BALL.y * Math.cos(fp) - BALL.z * Math.sin(fp)); const back = BALL.z - (BALL.z * Math.cos(fp) + BALL.y * Math.sin(fp)); foot.x += Math.sin(fy) * back; foot.z += Math.cos(fy) * back; }
      foot.y = Math.max(foot.y, fp > 0.9 ? 0.09 : ANKLE);
      qFoot.setFromEuler(euler.set(fp, fy, 0, 'YXZ'));
      pole.set(Math.sin(fy) * 0.8 + sgn * 0.12, 0, Math.cos(fy) * 0.8).addScaledVector(out, 0.9);
      if (p.hp > 0.9) pole.set(sgn * 0.35, -0.2, 0).addScaledVector(out, 1);
      rig.leg(side, foot, pole, qFoot, toe);
    }

    mid.copy(rig.p.spine_03).addScaledVector(v.set(0, 0.07, 0.02).applyQuaternion(qChest), 1);
    const cy = Math.cos(cw), sy = Math.sin(cw);
    for (const [side, sgn] of SIDES) {
      const x = p[side + 'x'], z = p[side + 'z'], e = p[side + 'e'], pm = p[side + 'p'], t = this.touch[side];
      hand.set(mid.x + x * cy + z * sy, mid.y + p[side + 'y'], mid.z - x * sy + z * cy);
      hand.y = Math.max(hand.y, 0.05);
      if (pm < 1) palm.set(0, pm - 1, pm); else palm.set(-sgn * (pm - 1), 0, 2 - pm);
      palm.set(palm.x * cy + palm.z * sy, palm.y, -palm.x * sy + palm.z * cy);
      t.w = damp(t.w, t.on ? 1 : 0, t.on ? t.rate : 9, dt);
      if (t.w > 0.01) {
        hand.lerp(this.toLocal(t.at, v), t.w);
        if (t.palm.lengthSq() > 0) {
          v.set(t.palm.x * this.sin - t.palm.z * this.cos, t.palm.y, t.palm.x * this.cos + t.palm.z * this.sin);
          palm.lerp(v, t.w);
        }
      }
      if (palm.lengthSq() < 1e-4) palm.set(0, -1, 0);
      palm.normalize();
      pole.set(sgn * e * cy - 0.5 * sy, -1 + 0.55 * e, -sgn * e * sy - 0.5 * cy);
      rig.arm(side, hand, pole, palm, clamp(0.12 + 0.3 * (1 - Math.min(1, pm)) - 0.35 * p[side + 'c'], -0.3, 0.5));
      rig.grip(side, p[side + 'c']);
    }
    const kt = this.touch.k;
    kt.w = damp(kt.w, kt.on ? 1 : 0, kt.on ? kt.rate : 10, dt);
    return g;
  }
}
const hip = V(), foot = V(), hand = V(), palm = V(), pole = V(), mid = V(), v = V(), out = V();
const qHip = Q(), qChest = Q(), qHead = Q(), qFoot = Q(), euler = new Euler();
