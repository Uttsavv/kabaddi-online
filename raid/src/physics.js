// Contact physics for athletes on a kabaddi mat.
// Each athlete is a mass whose centre of mass (x, z) rides above a pair of feet
// (bx, bz). Feet push on the mat through Coulomb friction, so a player can only
// accelerate, brake or resist a pull as hard as his grip on the floor allows,
// and past that his feet slide. Every force between two players is applied to
// both of them, equal and opposite. A force at hip height moves the body; the
// same force at the ankle or the chest also tips it, and if the feet cannot
// step back under the centre of mass the player falls.
// Hands are grips: one-way ropes from a holder to a point on another body,
// with a strength. Pull harder than the grip and it tears loose.
// Plain numbers on the player objects, no allocation per step, no three.js.

export const GRAV = 9.81;
// Radius of gyration squared about the centre of mass (m²), about 0.29 × stature.
const K2 = 0.27;
// Heights of grab points on a 1.78 m athlete, as a fraction of stature.
export const PARTS = { ankle: 0.06, thigh: 0.4, waist: 0.56, torso: 0.72, hand: 0.55 };
const FEET = new Set(['ankle']);

const hyp = Math.hypot;
const clampLen = (x, z, max) => { const l = hyp(x, z); return l > max && l > 0 ? max / l : 1; };

export function makeBody(p, { mass = 80, stature = 1.78, grip = 1000, reach } = {}) {
  p.m = mass; p.H = stature; p.hc = 0.55 * stature; p.grip = grip; p.reach = reach ?? 0.53 * stature;
  p.r = 0.24 + 0.06 * Math.min(1, Math.max(0, (mass - 60) / 40));
  p.mode = 'stand'; p.effort = 1; p.duck = false; p.wx = 0; p.wz = 0; p.tau = 0;
  place(p, p.x || 0, p.z || 0);
  return p;
}

// Teleport: standing still, feet under the hips.
export function place(p, x, z) {
  p.x = x; p.z = z; p.vx = p.vz = 0; p.bx = x; p.bz = z; p.ux = p.uz = 0;
  p.mode = 'stand'; p.slip = false; p.jx = p.jz = 0; p.stag = 0; p.ix = p.iz = 0; p.dx = p.dz = 0; p.pinned = 0; p.airT = 0;
  p.wx = p.wz = 0;
}

// Height a horizontal force acts at on body p, for the named part.
export function partY(p, part) { return (PARTS[part] ?? PARTS.waist) * p.H * (p.mode === 'stand' ? p.hc / (0.55 * p.H) : 0.3); }

// A horizontal impulse J (N·s) at height y. The centre of mass takes J/m; the feet
// take more or less than that depending on how far below or above the centre of
// mass it lands, which is what makes a hit to the legs sweep them and a shove
// to the chest tip the body over the feet.
export function impulse(p, jx, jz, y) {
  const ivm = 1 / p.m;
  p.jx += jx; p.jz += jz;
  p.vx += jx * ivm; p.vz += jz * ivm;
  if (p.mode !== 'stand') { p.ux = p.vx; p.uz = p.vz; return; }
  const k = 1 - (y - p.hc) * p.hc / K2;
  p.ux += jx * ivm * k; p.uz += jz * ivm * k;
}

export class Physics {
  constructor(P) {
    this.P = P; this.grips = []; this.pushes = []; this.events = [];
    this._c = []; // contact scratch, reused
  }

  // ---- grips -------------------------------------------------------------
  anchor(g) {
    const b = g.b;
    if (FEET.has(g.part)) return [b.bx, b.bz];
    if (g.part === 'thigh') return [b.bx + (b.x - b.bx) * 0.6, b.bz + (b.z - b.bz) * 0.6];
    return [b.x, b.z];
  }
  gripsOn(p) { return this.grips.filter((g) => g.on && g.b === p); }
  gripBetween(a, b) { return this.grips.find((g) => g.on && ((g.a === a && g.b === b) || (g.a === b && g.b === a))); }

  // Try to take hold of part of B with A's hands. The hands have to reach, and
  // they have to absorb B's speed away from A: a raider sprinting off tears out
  // of a grab that would hold a raider leaning in to tag. Returns the grip or null.
  grab(a, b, part, { quality = 1, len, max, extra = 0 } = {}) {
    if (a.mode === 'air' && part !== 'ankle' && part !== 'thigh') return null;
    const g0 = { a, b, part };
    const [ax, az] = this.anchor(g0);
    const dx = ax - a.x, dz = az - a.z, d = hyp(dx, dz);
    if (d > a.reach + extra + (part === 'hand' ? 0.9 : 0.12)) { this.events.push({ type: 'grabMiss', a, b, part, why: 'reach' }); return null; }
    const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
    const rvx = b.vx - a.vx, rvz = b.vz - a.vz;
    const sep = Math.max(0, rvx * nx + rvz * nz), tn = -rvx * nz + rvz * nx;
    // velocity change the hands must force on B: stop it leaving, half-stop it sliding past
    const cx = -(sep * nx - 0.5 * tn * nz), cz = -(sep * nz + 0.5 * tn * nx);
    const meff = 1 / (1 / a.m + 1 / b.m);
    const need = meff * hyp(cx, cz);
    const cap = (max ?? a.grip) * quality * this.P.catchTime;
    const y = partY(b, part);
    if (need > 1e-6) {
      const s = meff * Math.min(1, cap / need);
      impulse(b, cx * s, cz * s, y); impulse(a, -cx * s, -cz * s, partY(a, 'torso'));
    }
    if (need > cap) { this.events.push({ type: 'grabMiss', a, b, part, why: 'slip', j: need }); return null; }
    const g = { a, b, part, y, len: len ?? Math.max(d, 0.3), max: max ?? a.grip, on: true, acc: 0, load: 0, t: 0, strain: 0 };
    this.grips.push(g);
    this.events.push({ type: 'grab', g });
    return g;
  }
  // Two defenders joining hands: a rope as long as both arms, as strong as the weaker grip.
  link(a, b, len) {
    const g = { a, b, part: 'hand', y: partY(b, 'hand'), len, max: Math.min(a.grip, b.grip), on: true, acc: 0, load: 0, t: 0, strain: 0 };
    this.grips.push(g); return g;
  }
  // Leave the feet: a dive (airborne for t seconds) or a deliberate drop to the mat.
  launch(p, vx, vz, t) { p.fallKey = (p.fallKey || 0) + 1; p.mode = t > 0 ? 'air' : 'lying'; p.airT = t; p.vx = p.ux = vx; p.vz = p.uz = vz; p.slip = false; const l = hyp(vx, vz); p.fallX = l > 0.3 ? vx / l : -Math.cos(p.yaw || 0); p.fallZ = l > 0.3 ? vz / l : -Math.sin(p.yaw || 0); }
  release(g, why = 'let go') { if (!g.on) return; g.on = false; this.events.push({ type: 'release', g, why }); }
  releaseAll(p) { for (const g of this.grips) if (g.on && (g.a === p || g.b === p)) this.release(g, 'reset'); }
  prune() { this.grips = this.grips.filter((g) => g.on); this.pushes = this.pushes.filter((s) => s.t > 0); }

  // A two-handed shove from A into B's chest for dur seconds.
  shove(a, b, force, dur) { this.pushes.push({ a, b, f: force, t: dur }); }

  // ---- stepping ----------------------------------------------------------
  step(bodies, dt) {
    const P = this.P, n = Math.max(1, P.substeps | 0), h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const p of bodies) this.drive(p, h);
      this.applyPushes(h);
      for (const g of this.grips) { g.acc = 0; g.load = 0; }
      this.findContacts(bodies);
      for (let it = 0; it < P.iters; it++) { this.solveGrips(h, it === P.iters - 1); this.solveContacts(h, it === 0); }
      for (const p of bodies) { p.x += p.vx * h; p.z += p.vz * h; p.bx += p.ux * h; p.bz += p.uz * h; }
      this.pinFeet(h);
      this.separate();
      for (const p of bodies) this.balance(p);
    }
    for (const g of this.grips) g.t += dt;
    this.prune();
  }

  // Ground reaction from the player's own legs: chase the wanted velocity, never
  // harder than the floor's friction allows, and put the feet where that force
  // needs them.
  drive(p, h) {
    const P = this.P, mg = p.m * GRAV;
    if (p.mode === 'air') {
      p.airT -= h; p.ux = p.vx; p.uz = p.vz;
      if (p.airT <= 0) { p.mode = 'lying'; this.events.push({ type: 'land', p }); }
      return;
    }
    if (p.mode === 'lying') {
      // a body on the mat slides to a stop on kinetic friction
      const sp = hyp(p.vx, p.vz), dv = P.muBody * GRAV * h;
      if (sp <= dv) { p.vx = p.vz = 0; } else { p.vx -= p.vx / sp * dv; p.vz -= p.vz / sp * dv; }
      p.ux = p.vx; p.uz = p.vz; p.slip = sp > 0.3; p.stag = 0;
      return;
    }
    const tau = (p.tau || P.ctrlTau) * (1 + 2.5 * p.stag);
    let fx = p.m * (p.wx - p.vx) / tau, fz = p.m * (p.wz - p.vz) / tau;
    // Legs can push only as hard as the mat grips and as far as a lean can carry
    // (a horizontal force f needs the feet f·h/mg behind the hips). An all-out
    // heave past the grip spins the feet.
    const musc = mg * Math.min(P.muFoot, P.leanMax) * (0.7 + 0.3 * p.effort);
    const sat = hyp(fx, fz) > musc;
    let k = clampLen(fx, fz, musc); fx *= k; fz *= k;
    const fl = hyp(fx, fz), stat = P.muFoot * mg, kin = P.muSlide * mg;
    // dragged against braced legs, the feet break loose and skid
    const ext = hyp(p.jx, p.jz) / h; p.jx = p.jz = 0;
    const dragged = sat && ext > 0.6 * stat && p.vx * fx + p.vz * fz < -0.2 * fl;
    if (!p.slip && (fl > stat || dragged)) p.slip = true;
    else if (p.slip && fl < kin * 0.97 && ext < 0.5 * kin) p.slip = false;
    k = clampLen(fx, fz, p.slip ? kin : stat); fx *= k; fz *= k;
    // The lean that carries this force (centre of pressure f·h/mg behind the hips)
    // can only change as fast as the feet re-plant, so the force follows the lean.
    const il = clampLen(fx, fz, P.leanMax * mg);
    let ix = fx * il / mg * p.hc, iz = fz * il / mg * p.hc;
    const q = clampLen(ix - p.ix, iz - p.iz, P.stepFast * h);
    ix = p.ix + (ix - p.ix) * q; iz = p.iz + (iz - p.iz) * q;
    if (q < 1) { fx = ix / p.hc * mg; fz = iz / p.hc * mg; }
    p.vx += fx / p.m * h; p.vz += fz / p.m * h;
    // a chosen lean is a chosen step: the feet go with it, unless held or reeling
    if (!p.pinned && p.stag < 0.5) { p.bx -= ix - p.ix; p.bz -= iz - p.iz; }
    p.ix = ix; p.iz = iz;
    const tx = p.x - p.ix, tz = p.z - p.iz;
    let dx = tx - p.bx, dz = tz - p.bz; const d = hyp(dx, dz);
    p.dx = dx; p.dz = dz;
    // past the edge of the foot, gravity tips the body further over
    if (d > P.footR) { const a = GRAV * (d - P.footR) / p.hc * h / d; p.vx += dx * a; p.vz += dz * a; }
    // feet step back under the body, as fast as a recovery step can go
    if (!p.pinned) {
      const c = clampLen(dx, dz, P.stepCatch * P.stepTau) / P.stepTau;
      const ux = p.vx + dx * c, uz = p.vz + dz * c, w = Math.min(1, h / P.stepTau);
      p.ux += (ux - p.ux) * w; p.uz += (uz - p.uz) * w;
    } else { p.ux *= 0.5; p.uz *= 0.5; }
    p.stag = Math.min(1, Math.max(0, (d - P.footR) / (P.fallLean - P.footR)));
  }

  balance(p) {
    if (p.mode !== 'stand') return;
    const d = hyp(p.x - p.ix - p.bx, p.z - p.iz - p.bz), lean = hyp(p.x - p.bx, p.z - p.bz);
    if (d > this.P.fallLean || lean > 1.1 * this.P.leanMax * p.hc) {
      p.mode = 'lying'; p.slip = false; p.fallKey = (p.fallKey || 0) + 1;
      const fx = (p.x - p.bx) || p.dx, fz = (p.z - p.bz) || p.dz, l = hyp(fx, fz) || 1;
      p.fallX = fx / l; p.fallZ = fz / l;
      // the body comes down along the line from the feet
      p.vx += p.fallX * 0.8; p.vz += p.fallZ * 0.8;
      this.events.push({ type: 'fall', p, dx: p.fallX, dz: p.fallZ, held: this.grips.some((g) => g.on && g.b === p) });
    }
  }

  applyPushes(h) {
    for (const s of this.pushes) {
      s.t -= h; const a = s.a, b = s.b;
      const dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz);
      if (d > a.reach + b.r || d < 1e-6 || a.mode !== 'stand') continue;
      const jx = dx / d * s.f * h, jz = dz / d * s.f * h;
      impulse(b, jx, jz, partY(b, 'torso')); impulse(a, -jx, -jz, partY(a, 'torso'));
    }
  }

  // ---- grips: ropes that only pull, with a breaking strength -------------
  solveGrips(h, last) {
    for (const g of this.grips) {
      if (!g.on || FEET.has(g.part)) continue;
      const a = g.a, b = g.b;
      const [px, pz] = this.anchor(g);
      const dx = px - a.x, dz = pz - a.z, d = hyp(dx, dz);
      const C = d - g.len;
      if (C <= 0 || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d;
      const vrel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      const meff = 1 / (1 / a.m + 1 / b.m);
      const lim = g.max * h;
      let dl = (vrel + 0.25 * C / h) * meff;
      const nl = Math.min(lim, Math.max(0, g.acc + dl)); dl = nl - g.acc; g.acc = nl;
      if (dl !== 0) { impulse(a, nx * dl, nz * dl, partY(a, 'torso')); impulse(b, -nx * dl, -nz * dl, g.y); }
      if (last) {
        g.load = g.acc / h;
        // saturated and still stretching: the hands are sliding off
        g.strain = g.acc >= lim * 0.999 ? g.strain + h : Math.max(0, g.strain - h * 2);
        if ((g.strain > 0 && C > this.P.gripSlack) || C > this.P.gripSlack * 3) this.release(g, 'torn');
      }
    }
  }

  // An ankle grip pins the feet: they can't step further than the holder's arm
  // allows. The leg drive that would have moved them pulls on the holder, and
  // if that is more than his grip the foot rips free.
  pinFeet(h) {
    for (const p of this._pinned || []) p.pinned = 0;
    this._pinned = [];
    for (const g of this.grips) {
      if (!g.on || !FEET.has(g.part)) continue;
      const a = g.a, b = g.b;
      b.pinned++; this._pinned.push(b);
      const dx = b.bx - a.x, dz = b.bz - a.z, d = hyp(dx, dz), C = d - g.len;
      if (C <= 0 || d < 1e-6) { g.load = 0; continue; }
      const nx = dx / d, nz = dz / d;
      const leg = this.P.legPull * b.m * GRAV * (0.6 + 0.4 * b.effort) * Math.min(1, C / 0.04);
      g.load = leg;
      if (leg > g.max) { this.release(g, 'torn'); continue; }
      impulse(a, nx * leg * h, nz * leg * h, partY(a, 'torso'));
      b.vx -= nx * leg * h / b.m; b.vz -= nz * leg * h / b.m;
      b.bx = a.x + nx * g.len; b.bz = a.z + nz * g.len;
      const un = b.ux * nx + b.uz * nz; if (un > 0) { b.ux -= un * nx; b.uz -= un * nz; }
    }
  }

  // ---- bodies and arms are solid ----------------------------------------
  findContacts(bodies) {
    const out = this._c; out.length = 0;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        // players step over someone lying on the mat; a diver hits legs
        const la = a.mode === 'lying', lb = b.mode === 'lying';
        if (la !== lb) continue;
        if (this.gripBetween(a, b)) continue;
        const ra = a.duck ? a.r * 0.75 : a.r, rb = b.duck ? b.r * 0.75 : b.r;
        const dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz), min = ra + rb;
        if (d >= min || d < 1e-6) continue;
        const nx = dx / d, nz = dz / d;
        const v0 = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        const y = a.mode === 'air' || b.mode === 'air' ? 0.22 * Math.min(a.H, b.H) : Math.min(partY(a, 'torso'), partY(b, 'torso'));
        out.push({ a, b, nx, nz, over: min - d, v0, y, acc: 0, link: null });
      }
    }
    // joined hands: the arms between two linked defenders block an opponent
    for (const g of this.grips) {
      if (!g.on || g.part !== 'hand') continue;
      const A = g.a, B = g.b, vx = B.x - A.x, vz = B.z - A.z, L = vx * vx + vz * vz;
      if (L < 1e-6) continue;
      for (const c of bodies) {
        if (c === A || c === B || c.team === A.team || c.mode !== 'stand' || c.duck) continue;
        const t = ((c.x - A.x) * vx + (c.z - A.z) * vz) / L;
        if (t < 0.15 || t > 0.85) continue;
        const px = A.x + vx * t, pz = A.z + vz * t, dx = c.x - px, dz = c.z - pz, d = hyp(dx, dz);
        if (d >= c.r + 0.06 || d < 1e-6) continue;
        const nx = -dx / d, nz = -dz / d; // from c toward the arms, like a→b
        const v0 = ((A.vx * (1 - t) + B.vx * t) - c.vx) * nx + ((A.vz * (1 - t) + B.vz * t) - c.vz) * nz;
        out.push({ a: c, b: null, A, B, t, nx, nz, over: c.r + 0.06 - d, v0, y: partY(c, 'waist'), acc: 0, link: g });
      }
    }
  }

  solveContacts(h, first) {
    const e = this.P.restitution;
    for (const c of this._c) {
      if (c.link) { this.solveLink(c, first); continue; }
      const { a, b, nx, nz } = c;
      const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      const target = c.v0 < -0.5 ? -e * c.v0 : 0;
      const meff = 1 / (1 / a.m + 1 / b.m);
      let dl = (target - vn) * meff;
      const nl = Math.max(0, c.acc + dl); dl = nl - c.acc; c.acc = nl;
      if (dl === 0) continue;
      impulse(a, -nx * dl, -nz * dl, c.y); impulse(b, nx * dl, nz * dl, c.y);
      if (first && c.v0 < -1.2) this.events.push({ type: 'hit', a, b, j: dl, v: -c.v0, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    }
  }

  // Running into linked arms: the arms stop you if the grip holds the blow,
  // otherwise the link tears and you are through.
  solveLink(c, first) {
    const { a: p, A, B, t, nx, nz, link } = c;
    if (!link.on) return;
    const vn = ((A.vx * (1 - t) + B.vx * t) - p.vx) * nx + ((A.vz * (1 - t) + B.vz * t) - p.vz) * nz;
    const mArms = A.m + B.m, meff = 1 / (1 / p.m + 1 / mArms);
    let dl = (0 - vn) * meff;
    const nl = Math.max(0, c.acc + dl); dl = nl - c.acc; c.acc = nl;
    if (dl === 0) return;
    const cap = 2 * link.max * this.P.catchTime;
    if (first && nl > cap) {
      this.release(link, 'burst');
      this.events.push({ type: 'linkBreak', p, A, B, g: link, j: nl });
      c.acc = cap; dl = cap;
    }
    impulse(p, -nx * dl, -nz * dl, c.y);
    impulse(A, nx * dl * (1 - t), nz * dl * (1 - t), partY(A, 'hand')); impulse(B, nx * dl * t, nz * dl * t, partY(B, 'hand'));
    if (first && link.on && c.v0 < -0.8) this.events.push({ type: 'linkHit', p, A, B, g: link, j: dl, v: -c.v0 });
  }

  // Push overlapping bodies apart by inverse mass (positions only, feet move with them).
  separate() {
    for (const c of this._c) {
      if (c.link) continue;
      const { a, b, nx, nz } = c;
      const dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz);
      const ra = a.duck ? a.r * 0.75 : a.r, rb = b.duck ? b.r * 0.75 : b.r;
      const over = ra + rb - d; if (over <= 0.005) continue;
      const wa = b.m / (a.m + b.m), wb = 1 - wa, s = (over - 0.005) * 0.8;
      a.x -= nx * s * wa; a.z -= nz * s * wa; a.bx -= nx * s * wa; a.bz -= nz * s * wa;
      b.x += nx * s * wb; b.z += nz * s * wb; b.bx += nx * s * wb; b.bz += nz * s * wb;
    }
  }
}
