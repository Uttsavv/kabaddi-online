// Rules (PKL-style), player simulation, chains and both AIs.
// Team 0 (you) always defends the x<0 half; team 1 the x>0 half.
import { C, SQUADS } from './cfg.js';
import { newAnim } from './rig.js';
import { COURT } from './arena.js';
import { Physics, makeBody, place, partY, impulse } from './physics.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = Math.random;
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
export { clamp, lerp, angDiff };

const ROLE_ORDER = { 'Left corner': 0, 'Left cover': 2, 'All-rounder': 3, 'Raider': 3.5, 'Right cover': 4, 'Right corner': 6 };

export class Game {
  constructor() { this.events = []; this.auto = false; this.phys = new Physics(C); this.newMatch(); }

  newMatch() {
    this.players = [];
    this.teams = SQUADS.map((sq, t) => ({
      name: sq.name, short: sq.short, color: sq.color, alt: sq.alt, score: 0, empty: 0, outQ: [], raids: 0,
      tackles: 0, raidPts: 0, allOuts: 0,
    }));
    SQUADS.forEach((sq, t) => sq.players.forEach((d, i) => {
      const st = { spd: d.spd / 99, str: d.str / 99, agi: d.agi / 99, raid: d.raid / 99, tkl: d.tkl / 99, stam: d.stam / 99 };
      this.players.push({
        id: this.players.length, team: t, name: d.n, num: d.num, role: d.role, st, order: (ROLE_ORDER[d.role] ?? 3) + i * 0.01,
        teamColor: sq.color, teamAlt: sq.alt, skinTone: sq.skin ? sq.skin[i % sq.skin.length] : 0.5,
        x: 0, z: 0, vx: 0, vz: 0, yaw: 0, out: false, stamina: 1, state: 'idle', t: 0, act: null, touched: false, down: 0,
        anim: newAnim(), raids: 0, pts: 0, tkls: 0,
      });
      this.build(this.players[this.players.length - 1]);
    }));
    this.half = 1; this.clock = C.halfMin * 60; this.raidNo = 0; this.firstRaider = 0; this.raiding = 0;
    this.phase = 'menu'; this.phaseT = 0; this.over = false; this.raider = null;
    this.chains = []; this.userChain = 0; this.strug = null; this.result = null;
    this.placeAll();
  }

  alive(t) { return this.players.filter((p) => p.team === t && !p.out); }
  // Mass and grip come from the ratings; heavier players are harder to move and to stop.
  build(p) { makeBody(p, { mass: C.massBase + C.massStr * p.st.str, grip: C.gripBase + C.gripTkl * p.st.tkl }); }
  onCourt() { return this.players.filter((p) => !p.out && p.state !== 'bench'); }
  stand(p, x, z) { place(p, x, z); p.duck = false; p.effort = 1; }
  // CPU defence plays softer against a human raider (dev slider 'assist')
  ease() { return this.userRaiding() ? 1 - C.assist : 1; }
  sideSign(t) { return t === 0 ? 1 : -1; } // raider of team t advances in +sign x
  depth(x) { return this.sideSign(this.raiding) * x; } // depth into the defending half
  fromDepth(d) { return this.sideSign(this.raiding) * d; }
  get defTeam() { return 1 - this.raiding; }
  userRaiding() { return this.raiding === 0 && !this.auto; }
  userDefending() { return this.raiding === 1 && !this.auto; }

  emit(type, o = {}) { this.events.push({ type, ...o }); }

  placeAll() {
    // everyone to formation in own half; out players to the bench
    for (const t of [0, 1]) {
      const al = this.alive(t).sort((a, b) => a.order - b.order);
      const sg = t === 0 ? -1 : 1;
      al.forEach((p, i) => {
        const z = al.length > 1 ? lerp(-3.9, 3.9, i / (al.length - 1)) : 0;
        this.stand(p, sg * (4.6 - 0.3 * Math.abs(z) / 4), z); p.yaw = sg > 0 ? Math.PI : 0; p.state = 'idle'; p.act = null; p.touched = false; p.down = 0;
      });
      this.players.filter((p) => p.team === t && p.out).forEach((p, k) => this.toBench(p, k));
    }
  }
  toBench(p, k) {
    const sg = p.team === 0 ? -1 : 1;
    this.stand(p, sg * (2.2 + k * 0.75), -7.6); p.yaw = Math.PI / 2; p.state = 'bench'; p.act = null; p.touched = false;
  }

  startMatch() { this.newMatch(); this.raiding = 0; this.firstRaider = 0; this.beginRaid(); }

  pickRaider(t) {
    const al = this.alive(t);
    let best = null, bs = -1;
    for (const p of al) { const s = p.st.raid * (0.4 + 0.6 * p.stamina) + (p.role === 'Raider' ? 0.15 : 0) - (p === this.lastRaider[t] ? 0.08 : 0); if (s > bs) { bs = s; best = p; } }
    return best;
  }

  beginRaid() {
    if (!this.lastRaider) this.lastRaider = [null, null];
    this.raidNo++;
    const t = this.raiding, D = this.defTeam;
    this.phys.grips = []; this.phys.pushes = []; this.phys.events = [];
    for (const p of this.players) this.build(p);
    this.placeAll();
    const r = this.pickRaider(t); this.raider = r; this.lastRaider[t] = r; r.raids++;
    const s = this.sideSign(t);
    this.stand(r, -s * 1.6, 0); r.yaw = s > 0 ? 0 : Math.PI; r.state = 'raid'; r.down = 0;
    this.defCountAtStart = this.alive(D).length;
    this.doOrDie = this.teams[t].empty >= C.doOrDie;
    this.superOn = this.defCountAtStart <= C.superMax;
    this.bonusLive = this.defCountAtStart >= C.bonusMinDef;
    this.touchedList = []; this.bonus = false; this.crossedBaulk = false; this.entered = false; this.contact = false; this.strug = null; this.result = null;
    this.raidClock = C.raidTime; this.teamCd = 0;
    this.buildChains();
    this.userChain = Math.min(this.userChain, this.chains.length - 1);
    this.ai = { mode: 'approach', side: rnd() < 0.5 ? -1 : 1, t: 0, feint: 0, target: null, nextAct: 1.8 + rnd() * 2.5, bonusTried: false };
    this.phase = 'pre'; this.phaseT = 0;
    this.emit('raidStart', { raider: r, doOrDie: this.doOrDie, superOn: this.superOn, bonusLive: this.bonusLive });
  }

  buildChains() {
    const D = this.defTeam;
    const al = this.alive(D).sort((a, b) => a.order - b.order);
    const n = al.length;
    const sizes = { 7: [2, 3, 2], 6: [2, 2, 2], 5: [2, 3], 4: [2, 2], 3: [3], 2: [2], 1: [1], 0: [] }[n] || [n];
    this.chains = []; let k = 0;
    const sg = D === 0 ? -1 : 1;
    // left→right as seen by a defender facing the midline; slot z ascending
    for (const sz of sizes) {
      const members = al.slice(k, k + sz); k += sz;
      this.chains.push({ members, closing: 0, closeDur: 0, cx: 0, cz: 0, broken: 0, cd: 0, ax: 0, az: 0, offs: [], linkCd: 0 });
    }
    // slots
    al.forEach((p, i) => {
      const z = n > 1 ? lerp(-4.0, 4.0, i / (n - 1)) : 0;
      p.slotD = 4.25 + 0.85 * (1 - Math.pow(Math.abs(z) / 4, 2)); p.slotZ = z;
      this.stand(p, sg * p.slotD, z);
    });
    for (const c of this.chains) {
      c.ax = c.members.reduce((s, p) => s + p.slotD, 0) / c.members.length;
      c.az = c.members.reduce((s, p) => s + p.slotZ, 0) / c.members.length;
      c.offs = c.members.map((p) => [p.slotD - c.ax, p.slotZ - c.az]);
      c.home = [c.ax, c.az];
      for (const p of c.members) p.chain = c;
    }
  }

  update(dt, inp) {
    this.phaseT += dt;
    if (this.phase === 'menu' || this.phase === 'half' || this.phase === 'end' || this.phase === 'paused') { this.animAll(dt); return; }
    if (this.phase === 'pre') {
      const r = this.raider, s = this.sideSign(this.raiding);
      this.moveTo(r, -s * 0.5, r.z, 2.2, dt);
      r.yaw = s > 0 ? 0 : Math.PI;
      this.defenseUpdate(dt, null);
      this.simulate(dt);
      this.clock = Math.max(0, this.clock - dt * 0.3);
      if (this.phaseT > 1.3) { this.phase = 'raid'; this.phaseT = 0; this.emit('go'); }
      this.animAll(dt); return;
    }
    if (this.phase === 'post') {
      for (const p of this.onCourt()) { p.wx = p.wz = 0; p.duck = false; this.recover(p, dt); }
      this.simulate(dt);
      if (this.phaseT > 1.7 && !this.holdPost) this.nextRaid();
      this.animAll(dt); return;
    }
    // raid / struggle
    this.clock = Math.max(0, this.clock - dt);
    this.raidClock -= dt;
    this.teamCd = Math.max(0, this.teamCd - dt);
    const r = this.raider;
    if (this.phase === 'raid') {
      const ri = this.userRaiding() ? inp : this.raiderAI(dt);
      this.raiderUpdate(r, ri, dt);
      this.defenseUpdate(dt, this.userDefending() ? inp : null);
      this.simulate(dt);
      if (this.phase === 'raid') this.checkRaidEnd(dt);
    } else if (this.phase === 'struggle') {
      this.struggleUpdate(dt, inp);
      if (this.phase === 'struggle') { this.defenseUpdate(dt, null, true); this.simulate(dt); }
    }
    for (const p of this.players) if (!p.out && p !== r) p.stamina = Math.min(1, p.stamina + dt * 0.004);
    this.animAll(dt);
  }

  // Steering only sets the velocity a player wants; his legs, the floor and
  // everyone he is touching decide what he gets (physics.js).
  moveTo(p, tx, tz, sp) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    const v = Math.min(sp, d * C.defAccel * 0.25);
    p.wx = d > 0.02 ? dx / d * v : 0; p.wz = d > 0.02 ? dz / d * v : 0; p.effort = 1;
  }
  // One physics step for everyone on court, then the rules read what happened.
  simulate(dt) {
    const bodies = this.onCourt();
    this.bumpT = Math.max(0, (this.bumpT || 0) - dt);
    this.maintainLinks();
    this.phys.step(bodies, dt);
    for (const p of bodies) if (p !== this.raider || this.phase !== 'raid') this.keepIn(p);
    const evs = this.phys.events; this.phys.events = [];
    for (const e of evs) this.onPhys(e);
  }
  keepIn(p) {
    const zb = COURT.halfW + COURT.lobby - 0.3, xb = COURT.halfL + 0.6;
    if (Math.abs(p.z) > zb) { const k = Math.sign(p.z) * zb - p.z; p.z += k; p.bz += k; p.vz = 0; }
    if (Math.abs(p.x) > xb) { const k = Math.sign(p.x) * xb - p.x; p.x += k; p.bx += k; p.vx = 0; }
  }
  // Back on his feet once the down time runs out.
  recover(p, dt) {
    if (p.down > 0) { p.down -= dt; p.wx = p.wz = 0; if (p.down > 0) return true; if (p.state === 'down') p.state = 'idle'; }
    if (p.mode !== 'stand' && p.state !== 'holding' && p.state !== 'dive') { const yaw = p.yaw; this.stand(p, p.x, p.z); p.yaw = yaw; }
    return false;
  }
  pSpeed(p) { return (0.8 + 0.4 * p.st.spd) * (0.82 + 0.18 * p.stamina); }

  raiderUpdate(r, inp, dt) {
    r.duck = false;
    if (this.recover(r, dt)) return;
    const act = r.act;
    let sp = C.raidSpeed * this.pSpeed(r);
    if (inp.sprint) sp *= C.sprintMul;
    r.stamina = Math.max(0, r.stamina - dt * C.staminaDrain * (inp.sprint ? 3 : 1) * (1.3 - r.st.stam * 0.6));
    r.dubkiCd = Math.max(0, (r.dubkiCd || 0) - dt);
    let mx = inp.mx || 0, mz = inp.mz || 0; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    // actions
    if (!act && inp.tagAt && !inp.tagAt.out) {
      // tapped a defender on screen: turn to him and use whichever limb reaches
      const d = inp.tagAt, dist = Math.hypot(d.x - r.x, d.z - r.z);
      r.yaw = Math.atan2(d.z - r.z, d.x - r.x);
      this.raiderAct(r, dist > C.handReach + C.aimAssist * 0.6 ? 'toe' : 'hand', inp);
    } else if (!act) {
      if (inp.a1) this.raiderAct(r, 'hand', inp);
      else if (inp.a2) this.raiderAct(r, 'toe', inp);
      else if (inp.a3 && r.dubkiCd <= 0) this.raiderAct(r, 'dubki', inp);
    }
    // a fresh sprint or a hard cut is an all-out push off the mat
    const cv = Math.hypot(r.vx, r.vz);
    const cut = cv > 1 && ml > 0.3 && (r.vx * mx + r.vz * mz) / (cv * ml) < 0.2;
    if ((inp.sprint && !r.wasSprint) || cut) r.burst = C.burstTime;
    r.wasSprint = inp.sprint;
    r.burst = Math.max(0, (r.burst || 0) - dt);
    r.effort = Math.min(1, (0.7 + 0.3 * r.st.agi) * (0.8 + 0.2 * r.stamina) * (r.burst > 0 ? C.burstMul : 1));
    if (r.act) {
      const a = r.act; a.t += dt; const k = a.t / a.dur;
      if (a.type === 'dubki') {
        // drop under the arms and drive through low
        const v = C.dubkiSpeed * (0.85 + 0.3 * r.st.agi) * (1 - k * 0.6);
        r.wx = a.dx * v; r.wz = a.dz * v; r.duck = true; r.effort = 1;
      } else {
        // lunge toward aim, then plant
        // reach out with the limb, keep the body back; after the touch you can push off right away
        const lv = k < 0.45 ? a.lunge : 0;
        const rec = k > 0.5 && this.userRaiding() ? 1 : 0.25;
        r.wx = a.dx * lv + mx * sp * rec; r.wz = a.dz * lv + mz * sp * rec; r.effort = 1;
        if (this.userRaiding() && k > 0.6 && a.hit.size && (mx * a.dx + mz * a.dz) < -0.3) a.t = a.dur;
        r.yaw += angDiff(r.yaw, a.yaw) * Math.min(1, dt * 18);
        if (k > 0.22 && k < 0.78) this.touchCheck(r, a);
        if (a.type === 'toe' && !a.bonusChecked && k > 0.4) {
          a.bonusChecked = true;
          if (this.bonusLive && !this.bonus && this.depth(r.x + Math.cos(r.yaw) * a.reach * 0.7) >= COURT.bonus) { this.bonus = true; this.emit('bonus', { p: r }); }
        }
      }
      if (a.t >= a.dur) { if (a.type === 'dubki') r.dubkiCd = C.dubkiCd; r.act = null; r.vulnT = this.userRaiding() ? 0.05 : (a.type === 'toe' ? 0.25 : 0.1); }
    } else {
      r.wx = mx * sp; r.wz = mz * sp;
      if (inp.sprint && ml > 0.2) r.yaw += angDiff(r.yaw, Math.atan2(mz, mx)) * Math.min(1, dt * 10);
      else if (inp.faceYaw != null) r.yaw += angDiff(r.yaw, inp.faceYaw) * Math.min(1, dt * 14);
      else if (ml > 0.2) r.yaw += angDiff(r.yaw, Math.atan2(mz, mx)) * Math.min(1, dt * 8);
    }
    r.vulnT = Math.max(0, (r.vulnT || 0) - dt);
    // the court edge is solid to your own legs: you only leave it if someone puts you out
    const bound = (this.contact ? COURT.halfW + COURT.lobby : COURT.halfW) - 0.35;
    if (Math.abs(r.z) > bound && r.wz * Math.sign(r.z) > 0) r.wz = 0;
    if (this.depth(r.x) > COURT.halfL - 0.4 && this.sideSign(this.raiding) * r.wx > 0) r.wx = 0;
    if (this.depth(r.x) > 0.4) this.entered = true;
    if (this.depth(r.x) > COURT.baulk && !this.crossedBaulk) { this.crossedBaulk = true; this.emit('baulk'); }
  }

  aimTarget(r, cone, range) {
    const fx = Math.cos(r.yaw), fz = Math.sin(r.yaw);
    let best = null, bs = 1e9;
    for (const d of this.alive(this.defTeam)) {
      if (d.state === 'bench') continue;
      const dx = d.x - r.x, dz = d.z - r.z, dist = Math.hypot(dx, dz);
      if (dist > range) continue;
      const ang = Math.abs(Math.acos(clamp((dx * fx + dz * fz) / (dist || 1), -1, 1)));
      if (ang > cone) continue;
      const sc = dist + ang * 1.2 + (d.touched ? 1.5 : 0);
      if (sc < bs) { bs = sc; best = d; }
    }
    return best;
  }

  raiderAct(r, type, inp) {
    const a = { type, t: 0, hit: new Set() };
    if (type === 'dubki') {
      a.dur = C.dubkiDur;
      let dx = inp.mx || 0, dz = inp.mz || 0, l = Math.hypot(dx, dz);
      if (l < 0.2) { dx = Math.cos(r.yaw); dz = Math.sin(r.yaw); l = 1; }
      a.dx = dx / l; a.dz = dz / l; r.act = a; this.emit('dubki', { p: r }); return;
    }
    const reach = type === 'hand' ? C.handReach : C.toeReach;
    a.dur = (type === 'hand' ? C.handDur : C.toeDur) * (1.15 - 0.3 * r.st.raid);
    a.reach = reach * (0.9 + 0.2 * r.st.raid);
    const tgt = this.aimTarget(r, C.aimCone * Math.PI / 180, a.reach + C.aimAssist);
    let yaw = r.yaw;
    if (tgt) {
      yaw = Math.atan2(tgt.z - r.z, tgt.x - r.x);
      const dist = Math.hypot(tgt.x - r.x, tgt.z - r.z);
      a.lunge = this.userRaiding() ? clamp((dist - a.reach * 0.95) / (a.dur * 0.45), 0, 3.2) : clamp((dist - a.reach * 0.85) / (a.dur * 0.45), 0, 6.5);
      a.tgt = tgt;
    } else a.lunge = 1.2;
    a.yaw = yaw; a.dx = Math.cos(yaw); a.dz = Math.sin(yaw);
    r.act = a;
    this.emit('reach', { p: r, kind: type, tgt });
    // defenders who see it coming may react with a hold (CPU)
    for (const d of this.alive(this.defTeam)) {
      if (this.userDefending() && d.chain === this.chains[this.userChain]) continue;
      const dist = Math.hypot(d.x - r.x, d.z - r.z);
      if (dist < a.reach + 0.5 && d.state === 'idle' && this.teamCd <= 0 && rnd() < C.cpuReact * (0.5 + 0.5 * d.st.tkl) * (d === tgt ? 1 : 0.4) * this.ease()) {
        d.reactT = 0.16 + rnd() * 0.18 - d.st.tkl * 0.08; d.reactTo = 'hold';
      }
    }
  }

  touchCheck(r, a) {
    const fx = Math.cos(r.yaw), fz = Math.sin(r.yaw);
    const k = a.t / a.dur, bell = Math.sin(Math.PI * clamp(k * 1.2, 0, 1));
    const ext = 0.3 + a.reach * (a.type === 'toe' ? 1 : 0.85) * bell;
    const tx = r.x + fx * ext, tz = r.z + fz * ext;
    const maxHits = a.type === 'hand' ? 2 : 1;
    for (const d of this.alive(this.defTeam)) {
      if (a.hit.size >= maxHits) break;
      if (a.hit.has(d) || d.state === 'bench') continue;
      if (Math.hypot(d.x - tx, d.z - tz) > 0.5) continue;
      a.hit.add(d);
      // the slap or the kick lands: a small shove for him, the same back for you
      const j = a.type === 'hand' ? 16 : 22;
      impulse(d, fx * j, fz * j, partY(d, a.type === 'hand' ? 'torso' : 'thigh')); impulse(r, -fx * j, -fz * j, partY(r, 'torso'));
      if (!d.touched) { d.touched = true; d.hitT = 0.45; this.touchedList.push(d); this.contact = true; if (this.userRaiding()) { this.teamCd = Math.max(this.teamCd, 1.75 * C.assist); for (const q of this.alive(this.defTeam)) q.reactT = 0; } this.emit('touch', { p: r, d, kind: a.type, x: (tx + d.x) / 2, z: (tz + d.z) / 2 }); }
    }
  }

  raiderAI(dt) {
    const r = this.raider, ai = this.ai, s = this.sideSign(this.raiding);
    const defs = this.alive(this.defTeam).filter((d) => d.state !== 'bench');
    const dep = this.depth(r.x);
    const out = { mx: 0, mz: 0, sprint: false, a1: false, a2: false, a3: false, faceYaw: null };
    ai.t += dt; ai.nextAct -= dt;
    let near = null, nd = 1e9; for (const d of defs) { const dd = Math.hypot(d.x - r.x, d.z - r.z); if (dd < nd) { nd = dd; near = d; } }
    // danger: closing chains, divers, defenders between me and home
    let danger = 0;
    for (const c of this.chains) if (c.closing > 0) { const m = c.members[0]; if (Math.hypot(m.x - r.x, m.z - r.z) < 2.6) danger += 2; }
    for (const d of defs) { const dd = Math.hypot(d.x - r.x, d.z - r.z); if (dd < 0.7) danger += 0.4; if ((d.state === 'dive' || d.state === 'ankle') && dd < 2.5) danger += 1.5; }
    const brave = C.cpuRaidBrave * (0.6 + 0.6 * r.st.raid);
    if (ai.mode !== 'escape') {
      if (this.touchedList.length > 0 && (rnd() < dt * 3 || danger > 1.2)) { ai.mode = 'escape'; ai.why = 'touched'; }
      else if (this.bonus && rnd() < dt * 1.5) { ai.mode = 'escape'; ai.why = 'bonus'; }
      else if (this.raidClock < 6 + rnd() * 2) { ai.mode = 'escape'; ai.why = 'clock'; }
      else if (danger >= 2 && this.crossedBaulk && rnd() < 0.5 + 0.5 * (1 - brave)) { ai.mode = 'escape'; ai.why = 'danger' + danger.toFixed(1); }
    }
    const face = (tx, tz) => { out.faceYaw = Math.atan2(tz - r.z, tx - r.x); };
    const cx = defs.reduce((a, d) => a + d.x, 0) / Math.max(1, defs.length), cz = defs.reduce((a, d) => a + d.z, 0) / Math.max(1, defs.length);
    face(cx, cz);
    if (ai.mode === 'approach') {
      // walk in toward the baulk line on the chosen side, weaving
      const tgtD = COURT.baulk + 0.35, tgtZ = ai.side * 1.6 + Math.sin(ai.t * 2.2) * 1.2;
      const tx = this.fromDepth(tgtD), dx = tx - r.x, dz = tgtZ - r.z, l = Math.hypot(dx, dz);
      if (l > 0.3) { out.mx = dx / l * 0.5; out.mz = dz / l * 0.5; }
      if (this.crossedBaulk || l < 0.5) { ai.mode = 'probe'; ai.t = 0; ai.commitT = 2 + rnd() * 6 * (1.25 - brave); }
    } else if (ai.mode === 'probe') {
      // pick a target: weakest tackler / corner within reach plan
      if (!ai.target || ai.target.out || rnd() < dt * 0.4) {
        let best = null, bs = -1e9;
        for (const d of defs) { const sc = -d.st.tkl * 1.2 - Math.hypot(d.x - r.x, d.z - r.z) * 0.35 + (Math.abs(d.z) > 3 ? 0.3 : 0) + rnd() * 0.3; if (sc > bs) { bs = sc; best = d; } }
        ai.target = best;
      }
      const tg = ai.target;
      if (tg) {
        const dist = Math.hypot(tg.x - r.x, tg.z - r.z);
        const want = (rnd() < 0.5 ? C.toeReach : C.handReach) + 0.4;
        // feint: lateral shuffle while edging in
        ai.feint += dt * (3 + r.st.agi * 3);
        const lat = Math.sin(ai.feint) * 0.9;
        const dx = (tg.x - r.x) / (dist || 1), dz = (tg.z - r.z) / (dist || 1);
        const hover = ai.t < ai.commitT ? 0.9 : 0;
        const fwd = dist > want + hover ? 0.5 : dist < want + hover - 0.5 ? -0.6 : 0;
        out.mx = dx * fwd - dz * lat; out.mz = dz * fwd + dx * lat;
        // keep a body's length from everyone else while probing
        for (const d of defs) { if (d === tg) continue; const ex = r.x - d.x, ez = r.z - d.z, ed = Math.hypot(ex, ez); if (ed < 1.4 && ed > 0.01) { out.mx += ex / ed * (1.4 - ed) * 1.5; out.mz += ez / ed * (1.4 - ed) * 1.5; } }
        face(tg.x, tg.z);
        if (ai.t >= ai.commitT && dist < want + 0.5 && ai.nextAct <= 0) {
          ai.nextAct = 1.3 + rnd() * 2.2;
          if (rnd() < 0.75 * brave + 0.15) { if (dist > C.handReach + 0.6) out.a2 = true; else out.a1 = true; }
        }
      }
      // bonus attempt when nobody is close
      if (this.bonusLive && !this.bonus && !ai.bonusTried && dep > COURT.bonus - 1.1 && nd > 0.9 && ai.wantBonus) {
        out.mx = s * 0.5; out.faceYaw = s > 0 ? 0 : Math.PI;
        if (dep >= COURT.bonus - 0.85 && !r.act) { out.a2 = true; ai.bonusTried = true; ai.nextAct = 1; }
      } else if (this.bonusLive && !this.bonus && !ai.bonusTried && !ai.wantBonus && rnd() < C.cpuBonus * dt * 0.6) ai.wantBonus = true;
      if (ai.wantBonus && !this.bonus && !ai.bonusTried && dep < COURT.bonus - 0.6) { out.mx = s * 0.7; out.mz *= 0.4; }
      if (dep > 5.4) out.mx = -s * 0.6;
    } else if (ai.mode === 'escape') {
      // run home through the widest gap
      let bestZ = r.z, bs = -1e9;
      for (let z = -4.5; z <= 4.5; z += 0.5) {
        let mind = 9;
        for (const d of defs) {
          // distance from defender to the straight path from r to (0,z)
          const ax = r.x, az = r.z, bx = 0, bz = z; const vx = bx - ax, vz = bz - az; const L = vx * vx + vz * vz || 1;
          const t = clamp(((d.x - ax) * vx + (d.z - az) * vz) / L, 0, 1); const px = ax + vx * t, pz = az + vz * t;
          mind = Math.min(mind, Math.hypot(d.x - px, d.z - pz) * (d.down > 0 ? 3 : 1));
        }
        const sc = mind - Math.abs(z - r.z) * 0.18;
        if (sc > bs) { bs = sc; bestZ = z; }
      }
      const tx = -s * 0.4, dx = tx - r.x, dz = bestZ - r.z, l = Math.hypot(dx, dz) || 1;
      out.mx = dx / l; out.mz = dz / l; out.sprint = true;
      // avoid bodies
      for (const d of defs) { const ddx = r.x - d.x, ddz = r.z - d.z, dd = Math.hypot(ddx, ddz); if (dd < 1.3) { out.mx += ddx / dd * (1.3 - dd) * 1.2; out.mz += ddz / dd * (1.3 - dd) * 1.2; } }
      // dubki under a closing chain or diving defender: one read per threat, with reaction time
      for (const c of this.chains) {
        if (c.closing > 0 && !c.aiRead) {
          const m = c.members[0];
          if (Math.hypot(m.x - r.x, m.z - r.z) < 2.2) { c.aiRead = true; c.aiDubki = rnd() < C.cpuDubki * (0.25 + 0.55 * r.st.agi) ? 0.1 + rnd() * 0.18 : -1; }
        }
        if (c.closing > 0 && c.aiDubki > 0) { c.aiDubki -= dt; if (c.aiDubki <= 0) out.a3 = true; }
        if (c.closing <= 0) c.aiRead = false;
      }
      for (const d of defs) if (d.state === 'dive' && !d.aiRead && Math.hypot(d.x - r.x, d.z - r.z) < 1.8) { d.aiRead = true; if (rnd() < C.cpuDubki * r.st.agi * 0.6) out.a3 = true; }
      for (const d of defs) if (d.state !== 'dive') d.aiRead = false;
      // toe-touch a nearby defender on the way out if it's free
      if (near && nd < C.toeReach && !near.touched && rnd() < dt * 1.2 * brave) out.a2 = true;
    }
    // stay in bounds
    if (Math.abs(r.z) > 4.4) out.mz -= Math.sign(r.z) * (Math.abs(r.z) - 4.4) * 2;
    return out;
  }

  defenseUpdate(dt, inp, struggling = false) {
    const sg = this.sideSign(this.raiding); // defenders' half is depth>0
    const r = this.raider, rd = this.depth(r.x), rz = r.z;
    const userC = inp ? this.chains[this.userChain] : null;
    // which chain you control: auto-follows the chain nearest the raider (like FIFA auto-switch),
    // a switch press or a tap on a chain takes over for a few seconds
    if (inp && this.chains.length > 1 && this.phase !== 'struggle') this.pickUserChain(dt, inp);
    for (const c of this.chains) {
      c.broken = Math.max(0, c.broken - dt); c.cd = Math.max(0, c.cd - dt); c.linkCd = Math.max(0, c.linkCd - dt);
      if (c.pending > 0) { c.pending -= dt; if (c.pending <= 0 && this.phase === 'raid') { const tc = this.teamCd; this.teamCd = 0; const ok = this.closeChainSolo(c); if (!ok) this.teamCd = tc; } }
      const free = c.members.filter((p) => !p.out && p.state !== 'holding' && p.state !== 'dive' && p.down <= 0);
      if (!free.length) continue;
      const isUser = c === userC;
      let tx = c.home[0], tz = c.home[1];
      if (!struggling && this.phase !== 'pre') {
        // the line shifts toward the raider and keeps a gap from him
        tz = c.home[1] + clamp(rz - c.home[1], -2, 2) * 0.35;
        const far = Math.abs(c.home[1] - rz) > 2.6;
        if (far && (rd > COURT.bonus - 0.3 || this.touchedList.length)) tx = Math.max(1.2, rd - 1.6); // trap: far chain creeps up behind him
        else tx = Math.max(c.home[0], rd + C.keepGap * 0.65);
        tx = Math.min(tx, 6.0);
      }
      if (isUser) {
        if (!c.userInit) { c.userInit = true; c.ax = this.depth(free[0].x) - c.offs[0][0]; c.az = free[0].z - c.offs[0][1]; }
        const sp = C.defSpeed * Math.min(...free.map((p) => this.pSpeed(p))) * (c.broken > 0 ? 0.6 : 1);
        // stick is in world space; convert x into depth
        c.ax += sg * (inp.mx || 0) * sp * dt; c.az += (inp.mz || 0) * sp * dt;
        c.ax = clamp(c.ax, 0.6, 6.2); c.az = clamp(c.az, -4.4, 4.4);
        tx = c.ax; tz = c.az;
      } else c.userInit = false;
      if (!struggling && this.phase === 'raid') {
        if (isUser) {
          if (inp.a1 && c.closing <= 0) this.closeChain(c);
          if (inp.a2) this.holdAttempt(c);
        } else this.chainAI(c, dt, !!userC);
      }
      if (c.closing > 0) {
        c.closing -= dt;
        c.cx += (r.x - c.cx) * Math.min(1, dt * 5); c.cz += (r.z - c.cz) * Math.min(1, dt * 5);
        const m = c.members.length;
        free.forEach((p) => {
          const i = c.members.indexOf(p);
          const a = c.baseAng + (i - (m - 1) / 2) * (m > 2 ? 1.05 : 1.25);
          const px = c.cx + Math.cos(a) * 0.62, pz = c.cz + Math.sin(a) * 0.62;
          this.moveTo(p, px, pz, C.closeSpeed * this.pSpeed(p), dt);
          p.yaw += angDiff(p.yaw, Math.atan2(r.z - p.z, r.x - p.x)) * Math.min(1, dt * 14);
        });
        // hands go on him as each one arrives; the grab holds only if it can stop him
        if (this.phase === 'raid') for (const p of free) {
          if (p.grabbed === c || Math.hypot(p.x - r.x, p.z - r.z) > p.reach + 0.1) continue;
          p.grabbed = c;
          const g = this.grabRaider(p, c.members.indexOf(p) === 0 ? 'thigh' : 'waist', c === this.chains[this.userChain] && this.userDefending());
          if (g) { this.startStruggle([p], free.length > 1 ? 'Surrounded!' : 'Block!', true); return; }
        }
        if (c.closing <= 0) { c.closing = 0; this.resolveClose(c); }
      } else {
        free.forEach((p) => {
          const i = c.members.indexOf(p);
          const gx = this.fromDepth(clamp(tx + c.offs[i][0], 0.5, 6.2)), gz = clamp(tz + c.offs[i][1], -4.7, 4.7);
          // touched defenders get desperate: they hunt the raider (nothing to lose)
          let sp = C.defSpeed * this.pSpeed(p) * (c.broken > 0 ? 0.55 : 1);
          if (this.phase === 'pre') sp *= 0.7;
          // keep body distance from raider unless acting
          let fx = gx, fz = gz;
          const dx = p.x - r.x, dz = p.z - r.z, dd = Math.hypot(dx, dz);
          if (!isUser && dd < 1.1 && this.phase === 'raid') { fx = p.x + dx / dd * 0.6; fz = p.z + dz / dd * 0.6; }
          this.moveTo(p, fx, fz, sp, dt);
          p.yaw += angDiff(p.yaw, Math.atan2(r.z - p.z, r.x - p.x)) * Math.min(1, dt * 8);
        });
      }
      for (const p of c.members) this.defenderUpdate(p, c, dt);
    }
  }

  chainDist(c) {
    const r = this.raider; const al = c.members.filter((p) => !p.out);
    if (!al.length) return 1e9;
    return Math.hypot(al.reduce((a, p) => a + p.x, 0) / al.length - r.x, al.reduce((a, p) => a + p.z, 0) / al.length - r.z);
  }
  chainBusy(c) { return c.closing > 0 || c.members.some((p) => p.state === 'dive' || p.state === 'ankle' || p.state === 'dash'); }
  setUserChain(i, lock) {
    if (i === this.userChain || i < 0 || i >= this.chains.length) return;
    this.userChain = i; this.chainLock = lock; this.emit('switch', { manual: lock > 0 });
  }
  pickUserChain(dt, inp) {
    this.chainLock = Math.max(0, (this.chainLock || 0) - dt);
    const cur = this.chains[this.userChain];
    if (inp.pick != null) { this.setUserChain(inp.pick, 4); return; }
    if (inp.a3) {
      // switch = the next-nearest chain to the raider
      const order = this.chains.map((c, i) => [this.chainDist(c), i]).filter((x) => x[1] !== this.userChain).sort((a, b) => a[0] - b[0]);
      if (order.length) this.setUserChain(order[0][1], 3.5);
      return;
    }
    if (this.chainLock > 0 || (cur && this.chainBusy(cur))) return;
    let best = this.userChain, bd = cur ? this.chainDist(cur) - 0.8 : 1e9; // hysteresis
    this.chains.forEach((c, i) => { const d = this.chainDist(c); if (d < bd) { bd = d; best = i; } });
    this.setUserChain(best, 0);
  }
  // what the controlled player can do right now (drives prompts + button states)
  options() {
    const r = this.raider; const o = { a1: null, a2: null, a3: null, now: false, tip: '' };
    if (!r) return o;
    if (this.phase === 'struggle') { o.a1 = { l: this.userRaiding() ? 'PUSH!' : 'HOLD ON!', ok: true, i: '💪' }; o.tip = this.userRaiding() ? 'Tap fast to drag them back to the middle line!' : 'Tap fast to hold him down!'; return o; }
    if (this.phase !== 'raid') return o;
    if (this.userRaiding()) {
      const tg = this.aimTarget(r, C.aimCone * Math.PI / 180, C.handReach + 1.3);
      const tt = this.aimTarget(r, C.aimCone * Math.PI / 180, C.toeReach + 1.1);
      const busy = !!r.act;
      o.a1 = { l: tg ? `TAG #${tg.num}` : 'TAG', ok: !!tg && !busy, i: '✋' };
      const canBonus = this.bonusLive && !this.bonus && this.depth(r.x) > COURT.bonus - 1.0;
      o.a2 = { l: canBonus ? 'FOOT OVER YELLOW +1' : tt ? `FOOT TAG #${tt.num}` : 'FOOT TAG', ok: (canBonus || !!tt) && !busy, i: '🦶' };
      const threat = this.chains.some((c) => c.closing > 0 && this.chainDist(c) < 2.8) || this.alive(this.defTeam).some((d) => (d.state === 'dive' || d.state === 'ankle') && Math.hypot(d.x - r.x, d.z - r.z) < 2.2);
      o.a3 = { l: 'DUCK UNDER', ok: (r.dubkiCd || 0) <= 0 && !busy, hot: threat, i: '⤵' };
      o.now = threat;
      if (threat) o.tip = 'They are closing in! Duck under or run back!';
      else if (this.touchedList.length || this.bonus) o.tip = 'Point! Now run back over the middle line';
      else if (!this.crossedBaulk) o.tip = 'Walk in past the glowing white line first';
      else if (!tg && !tt) o.tip = 'Get close to a defender: green ring = you can tag him';
      else o.tip = 'Tag the green-ringed defender, then run home';
      return o;
    }
    if (this.userDefending()) {
      const c = this.chains[this.userChain]; if (!c) return o;
      const free = c.members.filter((p) => p.state === 'idle' && p.down <= 0);
      const d = this.chainDist(c);
      const canClose = free.length >= Math.min(2, c.members.length) && c.broken <= 0 && c.closing <= 0 && d < C.closeRange + 0.4 * (free.length - 1) && free.length > 1;
      const committed = (r.act && r.act.type !== 'dubki') || r.vulnT > 0;
      o.a1 = { l: c.closing > 0 ? 'SURROUNDING…' : 'SURROUND', ok: canClose, hot: canClose && committed, i: '⭕' };
      let ld = 1e9; for (const p of free) ld = Math.min(ld, Math.hypot(p.x - r.x, p.z - r.z));
      let hl = 'HOLD', hok = false;
      if (free.length) {
        if (Math.abs(r.z) > C.dashZone && ld < C.diveRange * 0.9) { hl = 'PUSH OUT'; hok = true; }
        else if (ld < C.holdRange) { hl = 'GRAB LEG'; hok = true; }
        else if (ld < C.diveRange) { hl = 'DIVE AT LEGS'; hok = true; }
      }
      o.a2 = { l: hok ? hl : 'GRAB', ok: hok, hot: hok && committed, i: '🤚' };
      o.a3 = { l: 'NEXT GROUP', ok: this.chains.length > 1, i: '🔁' };
      o.now = (canClose || hok) && committed;
      if (o.now) o.tip = 'NOW! He reached in. Surround him!';
      else if (c.broken > 0) o.tip = 'Your group broke apart, regroup';
      else if (!canClose && !hok) o.tip = 'Move your yellow group toward the raider';
      else o.tip = 'Wait for him to reach for a tag, then SURROUND';
    }
    return o;
  }

  // Hands on the raider. Whether they stick is physics: the grip has to stop
  // his body moving away (physics.js grab). Skill and assist scale the grip.
  grabRaider(p, part, mine, extra = 0) {
    const r = this.raider;
    let q = (0.75 + 0.5 * p.st.tkl) * (0.85 + 0.3 * rnd()) * (1.12 - 0.3 * r.st.agi);
    if (r.duck) q *= part === 'ankle' ? 0.6 : 0.25;
    q *= mine ? 1 + 0.6 * C.assist : 0.55 + 0.45 * this.ease();
    return this.phys.grab(p, r, part, { quality: q, extra });
  }
  knockDown(p, t) { if (p.mode === 'stand') this.phys.launch(p, p.vx, p.vz, 0); p.down = Math.max(p.down, t); if (p.state === 'idle') p.state = 'down'; }

  defenderUpdate(p, c, dt) {
    const r = this.raider;
    if (p.state === 'holding') return;
    if (p.state !== 'dive' && this.recover(p, dt)) return;
    if (p.reactT > 0) { p.reactT -= dt; if (p.reactT <= 0 && this.phase === 'raid') this.holdBy(p, c, true); }
    const mine = this.userDefending() && c === this.chains[this.userChain];
    if (p.state === 'dive') {
      // airborne, then sliding on the mat; hands find his legs if they get there
      p.t += dt;
      if (this.phase === 'raid' && Math.hypot(r.x - p.x, r.z - p.z) < C.diveCatch && !p.grabbed) {
        p.grabbed = true;
        const g = this.grabRaider(p, Math.hypot(r.bx - p.x, r.bz - p.z) < Math.hypot(r.x - p.x, r.z - p.z) ? 'ankle' : 'thigh', mine, 0.35);
        if (g) { this.startStruggle([p], 'Grabbed!', false); return; }
        this.emit('miss', { d: p });
      }
      if (p.t >= C.diveDur * 1.6 || (p.mode === 'lying' && Math.hypot(p.vx, p.vz) < 0.3)) { p.state = 'down'; p.down = Math.max(p.down, C.downTime * 0.6); p.grabbed = false; }
      return;
    }
    if (p.state === 'dash') {
      // sprint at him and shove with both hands; the shove pushes back on you too
      p.t += dt;
      const dx = r.x - p.x, dz = r.z - p.z, d = Math.hypot(dx, dz) || 1, v = C.diveSpeed * 0.95;
      p.wx = dx / d * v; p.wz = dz / d * v; p.effort = 1;
      if (!p.shoved && d < p.reach + r.r && this.phase === 'raid') {
        p.shoved = true; this.contact = true; this.shover = p; this.shoveT = 1.2;
        this.phys.shove(p, r, C.shoveForce * (0.75 + 0.5 * p.st.str), 0.28);
        this.emit('shove', { d: p });
      }
      if (p.t > C.diveDur * 1.4) { p.state = 'idle'; p.shoved = false; }
      return;
    }
    if (p.state === 'ankle') {
      // drop to the mat and reach for an ankle
      p.t += dt;
      if (p.t >= 0.12) {
        p.state = 'idle';
        const g = this.phase === 'raid' ? this.grabRaider(p, 'ankle', mine, 0.45) : null;
        if (g) { this.phys.launch(p, p.vx * 0.3, p.vz * 0.3, 0); this.startStruggle([p], 'Ankle hold!', false); }
        else { this.knockDown(p, C.downTime * 0.8); this.emit('miss', { d: p }); }
      }
    }
  }

  holdAttempt(c) {
    const r = this.raider;
    const free = c.members.filter((p) => p.state === 'idle' && p.down <= 0);
    if (!free.length) return;
    let lead = free[0], ld = 1e9; for (const p of free) { const d = Math.hypot(p.x - r.x, p.z - r.z); if (d < ld) { ld = d; lead = p; } }
    this.holdBy(lead, c, false);
  }

  holdBy(p, c, react) {
    const r = this.raider; if (p.state !== 'idle' || p.down > 0) return;
    const dx = r.x - p.x, dz = r.z - p.z, d = Math.hypot(dx, dz);
    this.teamCd = C.teamCd;
    if (Math.abs(r.z) > C.dashZone && d < C.diveRange * 0.9 && Math.sign(dz) === Math.sign(r.z)) {
      p.state = 'dash'; p.t = 0; p.shoved = false; this.emit('lunge', { d: p, kind: 'dash' }); return;
    }
    if (d < C.holdRange) { p.state = 'ankle'; p.t = 0; p.yaw = Math.atan2(dz, dx); this.emit('lunge', { d: p, kind: 'ankle' }); return; }
    if (d < C.diveRange) {
      // lead the target a little
      const px = r.x + r.vx * 0.18, pz = r.z + r.vz * 0.18; const ex = px - p.x, ez = pz - p.z, el = Math.hypot(ex, ez) || 1;
      const v = C.diveSpeed * (0.85 + 0.3 * p.st.spd);
      p.state = 'dive'; p.t = 0; p.grabbed = false; p.yaw = Math.atan2(ez, ex);
      // a dive is a jump: the legs push off once, then he flies and slides
      this.phys.launch(p, ex / el * v, ez / el * v, C.diveDur * 0.55);
      this.emit('lunge', { d: p, kind: 'dive' });
      return;
    }
    if (!react) this.emit('tooFar', { d: p });
  }

  closeChainSolo(c) { this._solo = true; const r = this.closeChain(c); this._solo = false; return r; }
  closeChain(c) {
    const r = this.raider;
    const free = c.members.filter((p) => p.state === 'idle' && p.down <= 0);
    if (free.length < Math.min(2, c.members.length) || c.broken > 0) return false;
    const cx = free.reduce((s, p) => s + p.x, 0) / free.length, cz = free.reduce((s, p) => s + p.z, 0) / free.length;
    const d = Math.hypot(r.x - cx, r.z - cz);
    if (d > C.closeRange + 0.4 * (free.length - 1) + (this._solo ? 1.2 : 0)) { if (!this._solo) this.emit('tooFar', { d: free[0] }); return false; }
    // against a human raider the CPU wrap takes longer, so you can see it coming and get out
    c.closing = c.closeDur = C.closeDur * (this.userRaiding() ? 1 + 1.2 * C.assist : 1); c.cx = r.x + r.vx * 0.15; c.cz = r.z + r.vz * 0.15;
    c.baseAng = Math.atan2(cz - r.z, cx - r.x);
    for (const p of c.members) p.grabbed = null;
    this.teamCd = C.teamCd;
    this.emit('close', { c });
    if (this._solo) return true;
    // real defences pounce together: the neighbouring group joins a beat later
    const ci = this.chains.indexOf(c);
    for (const j of [ci - 1, ci + 1]) {
      const n = this.chains[j]; if (!n || n.closing > 0 || n.broken > 0 || n.pending > 0) continue;
      if (this.chainDist(n) < C.closeRange + 1.2) n.pending = 0.12;
    }
    return true;
  }

  // The wrap ran its course and no hands stuck: the links that threw themselves
  // in are on the mat and the chain is weak for a moment.
  resolveClose(c) {
    const r = this.raider; if (this.phase !== 'raid') return;
    for (const p of c.members) p.grabbed = null;
    c.broken = C.breakT;
    for (const p of c.members) if (p.state === 'idle' && p.down <= 0 && Math.hypot(p.x - r.x, p.z - r.z) < 1.4) this.knockDown(p, C.downTime * 0.6);
    this.emit('chainMiss', { c, duck: !!(r.act && r.act.type === 'dubki') });
  }

  chainAI(c, dt, support) {
    const r = this.raider;
    if (c.closing > 0 || c.broken > 0 || this.teamCd > 0) return;
    const free = c.members.filter((p) => p.state === 'idle' && p.down <= 0);
    if (!free.length) return;
    let lead = free[0], ld = 1e9; for (const p of free) { const d = Math.hypot(p.x - r.x, p.z - r.z); if (d < ld) { ld = d; lead = p; } }
    const rd = this.depth(r.x);
    const touchedHere = c.members.some((p) => p.touched);
    const retreating = this.sideSign(this.raiding) * r.vx < -3.8;
    const committed = (r.act && r.act.type !== 'dubki') || r.vulnT > 0;
    const avgT = free.reduce((s, p) => s + p.st.tkl, 0) / free.length;
    const chainD = free.reduce((s2, p) => s2 + this.depth(p.x), 0) / free.length;
    const cornered = Math.abs(r.z) > 3.7 || rd > chainD - 0.4;
    const trigger = touchedHere || committed || retreating || cornered;
    let rate = C.cpuAggro * (0.5 + 0.8 * avgT) * (support ? 0.5 : 1) * (trigger ? 0.3 : 0.03);
    if (touchedHere) rate *= 4;
    if (committed) rate *= 6;
    if (retreating) rate *= 2.5;
    if (rd < 1.2) rate *= 1.5;
    if (this.raidClock < 4) rate *= 0.5;
    rate *= this.ease();
    // chain close when he is in range and the chain has partners
    const cx = free.reduce((s, p) => s + p.x, 0) / free.length, cz = free.reduce((s, p) => s + p.z, 0) / free.length;
    const cd = Math.hypot(r.x - cx, r.z - cz);
    const cr = (touchedHere || retreating) ? 1.15 : 0.9;
    if (free.length >= 2 && cd < C.closeRange * cr && rnd() < rate * dt * 3.2) { if (this.closeChain(c)) return; }
    // individual hold / dive / dash (mostly when the chain can't close)
    const solo = free.length < 2 ? 1 : 0.35;
    if (ld < C.holdRange && rnd() < rate * dt * 1.0 * solo) { this.holdBy(lead, c, false); return; }
    if (ld < C.diveRange * 0.9 && (retreating || touchedHere) && rnd() < rate * dt * 0.8 * solo) { this.holdBy(lead, c, false); return; }
  }

  // Joined hands are real grips: made when partners are idle and close, let go
  // when one of them commits to a move, torn when stretched or hit too hard.
  maintainLinks() {
    const live = this.phase === 'pre' || this.phase === 'raid';
    for (const c of this.chains) for (let i = 0; i + 1 < c.members.length; i++) {
      const a = c.members[i], b = c.members[i + 1];
      const g = this.phys.gripBetween(a, b);
      const ok = live && c.broken <= 0 && !a.out && !b.out && a.state === 'idle' && b.state === 'idle' && a.down <= 0 && b.down <= 0 && a.mode === 'stand' && b.mode === 'stand';
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (g && !ok) this.phys.release(g);
      else if (!g && ok && d < C.chainSpacing * 1.3) this.phys.link(a, b, C.chainMax);
    }
  }
  chainOf(p) { return this.chains.find((c) => c.members.includes(p)); }

  // What the physics did, read by the rules.
  onPhys(e) {
    const r = this.raider, D = this.defTeam;
    if (e.type === 'hit') {
      if (this.phase !== 'raid' || (e.a !== r && e.b !== r)) return;
      const o = e.a === r ? e.b : e.a;
      if (o.team !== D) return;
      if (!(this.bumpT > 0)) { this.bumpT = 0.4; this.emit('bump', { x: e.x, z: e.z, other: o, v: e.v }); }
      // a defender the raider runs into gets his hands on him if he reacts in time
      const cpu = !(this.userDefending() && o.chain === this.chains[this.userChain]);
      if (o.state === 'idle' && o.down <= 0 && !r.duck && !r.act && e.v > 1.6 && (cpu || e.v > 3)
        && rnd() < (0.35 + 0.5 * o.st.tkl) * (cpu ? this.ease() : 1)) {
        const g = this.grabRaider(o, 'waist', !cpu);
        if (g) this.startStruggle([o], 'Grabbed!', false);
      }
    } else if (e.type === 'linkHit') {
      if (e.p !== r || this.phase !== 'raid') return;
      const c = this.chainOf(e.A); if (!c) return;
      if (this.teamCd > 0 && this.userRaiding()) return;
      // the arms stopped him: both partners wrap him up
      const mine = this.userDefending() && c === this.chains[this.userChain];
      const held = [e.A, e.B].filter((p) => this.grabRaider(p, 'waist', mine, 0.2));
      if (held.length) this.startStruggle(held, 'Surrounded!', true);
    } else if (e.type === 'linkBreak') {
      const c = this.chainOf(e.A); if (c) c.broken = C.breakT;
      if (e.p === r) this.emit('breakThrough', { c });
    } else if (e.type === 'release') {
      if (e.g.part === 'hand' && e.why === 'torn') { const c = this.chainOf(e.g.a); if (c) c.broken = Math.max(c.broken, C.breakT * 0.5); }
      if (e.g.b === r && e.why === 'torn') this.emit('tornFree', { d: e.g.a });
    } else if (e.type === 'fall') {
      const p = e.p;
      this.emit('fall', { p, x: p.x, z: p.z, dx: e.dx, dz: e.dz });
      if (p === r) {
        if (this.phase === 'raid') {
          r.act = null; r.down = C.downTime * 1.2;
          // a raider on the mat in your half: everyone near dives on him
          const near = this.alive(D).filter((d) => d.state === 'idle' && d.down <= 0 && Math.hypot(d.x - r.x, d.z - r.z) < d.reach + 0.6);
          const held = near.filter((d) => this.grabRaider(d, 'torso', this.userDefending(), 0.5));
          if (held.length) this.startStruggle(held, 'Brought down!', held.length > 1);
        }
      } else if (p.state !== 'holding' && p.state !== 'dive') this.knockDown(p, C.downTime);
    }
  }

  startStruggle(holders, label, chain) {
    const r = this.raider;
    this.contact = true;
    for (const h of holders) h.state = 'holding';
    r.act = null; r.duck = false;
    this.strug = { holders: [...holders], t: 0, pinT: 0, chain, burstR: 0, burstD: 0, cpuMashR: 5 + rnd() * 4 * (0.5 + r.st.agi), cpuMashD: 5 + rnd() * 3, joinT: 0.3, label };
    this.phase = 'struggle'; this.phaseT = 0;
    for (const p of holders) p.tkls++;
    this.emit('hold', { label, holders, chain, x: r.x, z: r.z });
  }

  // The struggle is a tug of war in the physics: the raider drives for the
  // midline with his legs, the holders hang on and dig in. Grips that are
  // pulled harder than they can hold tear; feet that are pushed harder than
  // the mat grips skid. The rules only read the result.
  struggleUpdate(dt, inp) {
    const S = this.strug, r = this.raider, s = this.sideSign(this.raiding), P = this.phys;
    S.t += dt;
    if (this.userRaiding()) S.burstR += (inp.mash || 0) * C.mashAdd; else if (rnd() < S.cpuMashR * dt) S.burstR += C.mashAdd;
    if (this.userDefending()) S.burstD += (inp.mash || 0) * C.mashAdd; else if (rnd() < S.cpuMashD * dt) S.burstD += C.mashAdd;
    S.burstR = Math.min(C.mashMax, Math.max(0, S.burstR - C.mashDecay * dt * S.burstR));
    S.burstD = Math.min(C.mashMax, Math.max(0, S.burstD - C.mashDecay * dt * S.burstD));
    const heaveR = S.burstR / C.mashMax, heaveD = S.burstD / C.mashMax;
    // who still has hands on him
    const grips = P.gripsOn(r);
    for (const h of S.holders) if (!grips.some((g) => g.a === h)) { h.state = 'idle'; this.emit('lost', { d: h }); }
    S.holders = S.holders.filter((h) => grips.some((g) => g.a === h));
    S.joinT -= dt;
    if (S.joinT <= 0 && C.pileJoin > 0) {
      S.joinT = 0.3;
      for (const d of this.alive(this.defTeam)) {
        if (d.state !== 'idle' || d.down > 0 || S.holders.includes(d) || Math.hypot(d.x - r.x, d.z - r.z) > C.pileJoin) continue;
        if (this.grabRaider(d, rnd() < 0.5 ? 'waist' : 'thigh', this.userDefending(), 0.2)) { d.state = 'holding'; S.holders.push(d); d.tkls++; this.emit('pile', { d }); break; }
      }
    }
    if (!S.holders.length) {
      // tore free: the raid goes on
      this.strug = null; this.phase = 'raid'; this.phaseT = 0; this.teamCd = Math.max(this.teamCd, 0.7);
      this.emit('breakFree', { p: r });
      return;
    }
    // he twists and heaves: the more he heaves, the harder grips are to keep
    const assist = this.userRaiding() ? 1 - 0.3 * C.assist : this.userDefending() ? 1 + 0.3 * C.assist : 1;
    for (const g of P.gripsOn(r)) {
      g.max = g.a.grip * assist * (1 - 0.3 * r.st.agi * heaveR) * (1 + 0.25 * heaveD) * (0.8 + 0.2 * g.a.stamina);
      if (g.part !== 'ankle') g.len = Math.max(r.r + g.a.r * 0.6, g.len - dt * 0.4);
    }
    const dep = this.depth(r.x);
    if (r.mode === 'stand') {
      const sp = C.raidSpeed * C.sprintMul;
      r.wx = -s * sp; r.wz = -r.z * 0.1 * sp;
      r.effort = (0.75 + 0.35 * r.st.str) * (0.75 + 0.25 * r.stamina) + 0.6 * heaveR;
      r.yaw += angDiff(r.yaw, s > 0 ? Math.PI : 0) * Math.min(1, dt * 6);
    }
    for (const h of S.holders) {
      h.yaw = Math.atan2(r.z - h.z, r.x - h.x);
      if (h.mode !== 'stand') continue;
      // dig in and lean back toward your own end
      h.wx = s * 1.4; h.wz = (h.z - r.z) * 0.5; h.effort = (0.75 + 0.35 * h.st.str) + 0.5 * heaveD;
    }
    const toward = -s * r.vx;
    S.prog = toward; S.R = Math.hypot(r.wx, r.wz) ? r.effort : 0; S.D = S.holders.length;
    S.push = clamp(toward, 0, 2);
    if (toward < 0.15) S.pinT += dt; else S.pinT = Math.max(0, S.pinT - dt * 0.6);
    const reach = C.lungeReach * (0.8 + 0.25 * r.st.agi);
    S.reachLeft = dep - reach;
    if (dep - reach <= 0) { this.emit('lineReach', { x: 0, z: r.z }); this.endRaid('success', 'Made it home!'); return; }
    if (r.mode !== 'stand') {
      // on the way down he stretches for the line: a body length plus an arm
      const fallen = (S.downT = (S.downT || 0) + dt);
      if (fallen < dt * 1.5 && -s * (r.fallX || 0) > 0.3 && dep - (reach + 0.5 * r.H) <= 0) { this.emit('lineReach', { x: 0, z: r.z }); this.endRaid('success', 'Stretched to the line!'); return; }
      if (fallen > 0.35) { this.endRaid('tackle', S.label === 'Brought down!' ? S.label : 'Brought down!', S.holders); return; }
    }
    if (S.pinT > C.pinTime || S.t > C.struggleMax) { this.endRaid('tackle', S.label, S.holders); }
  }

  checkRaidEnd(dt) {
    const r = this.raider, dep = this.depth(r.x);
    // the court edges are solid for the raider's own legs; a defender's shove can still put him out
    this.shoveT = Math.max(0, (this.shoveT || 0) - dt);
    if (this.shoveT > 0 && Math.abs(r.z) > COURT.halfW) { this.emit('dash', { d: this.shover }); return this.endRaid('tackle', 'Pushed out!', [this.shover]); }
    const bound = (this.contact ? COURT.halfW + COURT.lobby : COURT.halfW) - 0.2;
    if (Math.abs(r.z) > bound) { const k = Math.sign(r.z) * bound - r.z; r.z += k; r.bz += k; r.vz = 0; }
    if (dep > COURT.halfL - 0.25) { const k = this.fromDepth(COURT.halfL - 0.25) - r.x; r.x += k; r.bx += k; r.vx = 0; }
    if (dep < -0.15 && this.phase === 'raid' && this.entered) {
      if (this.touchedList.length || this.bonus) return this.endRaid('success');
      if (!this.crossedBaulk) return this.endRaid('out', "Didn't cross the white line");
      return this.endRaid('empty');
    }
    if (this.raidClock <= 0) return this.endRaid('out', 'Raid time up!');
  }

  endRaid(kind, why = '', holders = []) {
    if (this.phase === 'post') return;
    const t = this.raiding, D = this.defTeam, T = this.teams, r = this.raider;
    const res = { kind, why, raider: r, touched: [...this.touchedList], bonus: this.bonus, pts: [0, 0], allOut: -1, superTackle: false, doOrDie: this.doOrDie };
    // bonus stands even if he is caught
    if (this.bonus) { res.pts[t] += 1; }
    if (kind === 'success') {
      res.pts[t] += this.touchedList.length;
      for (const d of this.touchedList) this.putOut(d);
      this.revive(t, this.touchedList.length);
      r.pts += this.touchedList.length + (this.bonus ? 1 : 0);
      T[t].empty = 0; T[t].raidPts += this.touchedList.length;
    } else if (kind === 'empty') {
      if (this.bonus) { T[t].empty = 0; }
      else if (this.doOrDie) { res.kind = 'out'; res.why = 'Must-score raid failed'; res.pts[D] += 1; this.putOut(r); this.revive(D, 1); T[t].empty = 0; }
      else T[t].empty++;
    } else {
      // tackle or raider out
      res.pts[D] += 1;
      if (kind === 'tackle' && this.superOn) { res.pts[D] += 1; res.superTackle = true; }
      this.putOut(r); this.revive(D, 1);
      T[t].empty = 0; if (kind === 'tackle') T[D].tackles++;
    }
    T[0].score += res.pts[0]; T[1].score += res.pts[1];
    // all out
    for (const tt of [0, 1]) if (this.alive(tt).length === 0) {
      T[1 - tt].score += C.allOutPts; res.pts[1 - tt] += C.allOutPts; res.allOut = tt; T[1 - tt].allOuts++;
      for (const p of this.players) if (p.team === tt) { p.out = false; } T[tt].outQ = [];
    }
    this.result = res; this.phase = 'post'; this.phaseT = 0; this.strug = null;
    for (const g of this.phys.grips) g.on = false;
    this.phys.prune(); this.shoveT = 0; r.duck = false;
    for (const p of this.players) if (p.state === 'holding') { p.state = 'idle'; }
    for (const c of this.chains) c.closing = 0;
    this.emit('raidEnd', res);
  }
  putOut(p) { if (p.out) return; p.out = true; this.teams[p.team].outQ.push(p); }
  revive(t, n) {
    const q = this.teams[t].outQ;
    for (let i = 0; i < n && q.length; i++) { const p = q.shift(); p.out = false; p.revived = true; }
  }

  nextRaid() {
    if (this.clock <= 0) {
      if (this.half === 1) { this.phase = 'half'; this.phaseT = 0; this.emit('half'); return; }
      this.phase = 'end'; this.phaseT = 0; this.emit('end'); return;
    }
    this.raiding = 1 - this.raiding;
    this.beginRaid();
  }
  secondHalf() {
    this.half = 2; this.clock = C.halfMin * 60; this.raiding = 1 - this.firstRaider;
    for (const p of this.players) p.stamina = Math.min(1, p.stamina + 0.35);
    this.beginRaid();
  }

  animAll(dt) {
    const r = this.raider;
    const S = this.strug;
    // positions of everyone's joined hands are computed in main (needs rig joints)
    for (const p of this.players) {
      const a = p.anim;
      const sp = Math.hypot(p.vx, p.vz);
      a.x = p.x; a.z = p.z; a.yaw = p.yaw; a.sit = p.state === 'bench' ? 1 : 0;
      a.pitch *= 1 - Math.min(1, dt * 10); a.lift *= 1 - Math.min(1, dt * 10); a.roll *= 1 - Math.min(1, dt * 8);
      a.hl = 0; a.hr = 0; a.fk = Math.max(0, a.fk - dt * 6); a.head = 0;
      if (p.state === 'bench') { a.crouch = 0; a.stride = 0; a.lean = 0; continue; }
      // gait
      const fx = Math.cos(p.yaw), fz = Math.sin(p.yaw);
      const vf = p.vx * fx + p.vz * fz, vr = p.vx * -fz + p.vz * fx;
      a.gdir = sp > 0.1 ? Math.atan2(vr, vf) : 0;
      const ready = (p === r && this.phase === 'raid') || (p.team === this.defTeam && ['pre', 'raid'].includes(this.phase));
      // quick light steps: cadence rises with speed, and ready players keep their feet moving
      const cad = sp > 0.3 ? sp * 2 * Math.PI / (0.85 + 0.2 * sp) : (ready ? C.bounceRate * Math.PI : 0);
      a.phase += dt * Math.max(cad, ready ? C.bounceRate * Math.PI * 0.8 : 0);
      a.stride += (Math.max(ready ? 0.12 : 0, Math.min(1.2, sp / 4.5)) - a.stride) * Math.min(1, dt * 14);
      let crouch = 0.3, lean = 0;
      if (p === r) {
        crouch = this.phase === 'raid' ? clamp(C.stance - Math.max(0, sp - 5) * 0.15, 0.2, 1) : 0.3;
        // lean into acceleration and runs, roll into side-steps
        const acc = vf - (a.pvf || 0); a.pvf = vf;
        lean = clamp(vf * 0.06 + acc * 0.25, -0.2, 0.45);
        a.roll = lerp(a.roll, clamp(-vr * 0.06, -0.25, 0.25), Math.min(1, dt * 10));
      } else if (p.team === this.defTeam) {
        crouch = C.defCrouch - Math.min(0.3, sp * 0.05); lean = 0.08 + Math.min(0.2, sp * 0.04);
        a.roll = lerp(a.roll, clamp(-vr * 0.05, -0.2, 0.2), Math.min(1, dt * 10));
      } else { crouch = 0.15; }
      a.crouch += (crouch - a.crouch) * Math.min(1, dt * 12); a.lean += (lean - a.lean) * Math.min(1, dt * 12);
      if (ready && p.down <= 0 && p.state !== 'dive') a.lift = Math.max(a.lift, Math.abs(Math.sin(a.phase)) * (p === r ? C.bounce : C.bounce * 0.5) * (sp < 2 ? 1 : 0.6));
      if (p.down > 0) { a.pitch += (1.45 - a.pitch) * Math.min(1, dt * 14); a.lift += (-0.78 - a.lift) * Math.min(1, dt * 14); a.stride = 0; }
      if (p.state === 'dive') { a.pitch = lerp(a.pitch, 1.25, Math.min(1, dt * 20)); a.lift = lerp(a.lift, -0.45, Math.min(1, dt * 20)); }
      if (p.state === 'dash') { a.pitch = lerp(a.pitch, 0.6, Math.min(1, dt * 20)); }
      if (p.state === 'ankle') { a.crouch = 1; a.pitch = lerp(a.pitch, 0.9, Math.min(1, dt * 22)); a.lift = lerp(a.lift, -0.3, Math.min(1, dt * 20)); }
      if (p === r && p.act) {
        const k = p.act.t / p.act.dur, bell = Math.sin(Math.PI * clamp(k * 1.2, 0, 1));
        if (p.act.type === 'dubki') { a.crouch = 1; a.pitch = lerp(a.pitch, 0.95, Math.min(1, dt * 25)); a.lift = lerp(a.lift, -0.38, Math.min(1, dt * 25)); }
        else if (p.act.type === 'hand') {
          a.lean = 0.6 * bell; a.crouch = 0.75; a.lift = lerp(a.lift, -0.12 * bell, Math.min(1, dt * 25));
          const reach = 0.35 + p.act.reach * 0.85 * bell;
          a.hr = 1; a.hrx = p.x + Math.cos(p.yaw) * reach; a.hry = 1.05 - 0.35 * bell; a.hrz = p.z + Math.sin(p.yaw) * reach;
        } else if (p.act.type === 'toe') {
          a.pitch = lerp(a.pitch, -0.45 * bell, Math.min(1, dt * 25)); a.crouch = 0.55; a.roll = lerp(a.roll, 0.25 * bell, Math.min(1, dt * 20));
          const reach = 0.3 + p.act.reach * bell;
          a.fk = 1; a.fkx = p.x + Math.cos(p.yaw) * reach; a.fky = 0.1 + 0.15 * bell; a.fkz = p.z + Math.sin(p.yaw) * reach;
        }
      }
      if (S && p === r) {
        a.crouch = 0.7; a.pitch = lerp(a.pitch, 0.75, Math.min(1, dt * 10)); a.lift = lerp(a.lift, -0.25, Math.min(1, dt * 10));
        const s = this.sideSign(this.raiding);
        // reaching hand toward the midline
        const ext = clamp(1.3 - (S.reachLeft || 1), 0.4, 1.3);
        a.hr = 1; a.hrx = p.x - s * ext; a.hry = 0.35; a.hrz = p.z + 0.15; a.hl = 1; a.hlx = p.x - s * ext * 0.7; a.hly = 0.3; a.hlz = p.z - 0.25;
        a.phase += dt * 9; a.stride = 0.5;
      }
      if (S && p.state === 'holding') {
        a.crouch = 1; a.pitch = lerp(a.pitch, 0.95, Math.min(1, dt * 12)); a.lift = lerp(a.lift, -0.45, Math.min(1, dt * 12));
        const i = S.holders.indexOf(p); const hy = [0.12, 0.55, 0.85][i % 3];
        a.hl = a.hr = 1; a.hlx = r.x - 0.1; a.hly = hy; a.hlz = r.z - 0.1; a.hrx = r.x + 0.1; a.hry = hy + 0.05; a.hrz = r.z + 0.1;
      }
    }
  }
}
