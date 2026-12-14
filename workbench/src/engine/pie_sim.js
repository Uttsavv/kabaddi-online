// Play-in-Editor raid simulation: one raider against the defending seven.
// Pure (no DOM, no THREE) and deterministic for a seed. The rules and the
// defender brain follow the Raid Lab (raidlab/src/lab.js); every constant is
// read from the live tuning object (lab_* keys) on each step, so editor edits
// apply mid-raid. Court: midline at x = 0, the raider attacks +x, z is across.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const BODY = 0.62; // two athletes closer than this push apart
const RAIDER_START = -0.4;
const ENTERED = 0.6; // past this the raider has entered; coming back over x = 0 ends the raid

// Default defensive shape (metres, defenders' own half, z across). Used when a
// squad has no spot for a role (e.g. the defending team's own raiders).
const FALLBACK = [[4.2, -2.7], [4.2, 2.7], [5.5, 0], [5.2, -1.4], [5.2, 1.4], [4.6, -4.2], [4.6, 4.2]];

// spots: [[x, z]] from the editor (x > 0 on the defending half, 13 x 10 m court).
// Spots that are not on the defending half get a fallback slot; the shape is
// scaled to the arena's court and mirrored across so the defenders' left is their left.
export function defenderLayout(spots, court = {}, names = []) {
  const halfL = court.halfL ?? 6.5, halfW = court.halfW ?? 5;
  const used = new Set(); let fb = 0;
  const out = spots.map(([x, z], i) => {
    let p = [x, z];
    if (!(x > 0.5)) { while (fb < FALLBACK.length && used.has(FALLBACK[fb].join())) fb++; p = FALLBACK[fb++ % FALLBACK.length]; }
    used.add(p.join());
    return { x: clamp(p[0] * halfL / 6.5, 1.5, halfL - 0.4), z: clamp(-p[1] * halfW / 5, -halfW + 0.4, halfW - 0.4), name: names[i] || `Defender ${i + 1}` };
  });
  return { halfL, halfW, baulk: court.baulk ?? 3.75, bonus: court.bonus ?? 4.75, defenders: out };
}

export function createRaid(tuning, layout, seed = 1) {
  const L = { halfL: 6.5, halfW: 5, baulk: 3.75, bonus: 4.75, ...layout };
  const defs = (L.defenders || []).map((d, i) => ({
    i, name: d.name || `Defender ${i + 1}`, x: d.x, z: d.z, homeX: d.x, homeZ: d.z, vx: 0, vz: 0, yaw: Math.PI,
    state: 'hold', t: 0, tagged: false, hitT: 0, nerve: 0, joinAt: -1, lx: 0, lz: 0, chain: 0, kind: 'waist',
  }));
  // chain order runs across the mat; neighbours in it join a pounce
  [...defs].sort((a, b) => a.homeZ - b.homeZ).forEach((d, k, arr) => { d.chain = k; d.kind = k === 0 || k === arr.length - 1 ? 'ankle' : Math.abs(d.homeZ) > L.halfW * 0.25 ? 'thigh' : 'waist'; });
  const meanX = defs.reduce((s, d) => s + d.homeX, 0) / Math.max(1, defs.length);
  for (const d of defs) d.row = d.homeX - meanX;
  return {
    T: tuning, L, rng: mulberry32(seed), t: 0, clock: +tuning.lab_raidTime, phase: 'live', stop: 0,
    raider: { x: RAIDER_START, z: 0, vx: 0, vz: 0, yaw: 0, act: null, tagCd: 0, speed: 0 },
    defs, tags: 0, entered: false, crossedBaulk: false, bonus: false, result: null,
  };
}

const centroid = (defs) => { let x = 0, z = 0; for (const d of defs) { x += d.x; z += d.z; } const n = defs.length || 1; return { x: x / n, z: z / n }; };
const distR = (s, d) => Math.hypot(d.x - s.raider.x, d.z - s.raider.z);

// input: { mx, mz } world-space move (length <= 1; +x toward the defenders), sprint, hand, toe (presses this step)
export function stepRaid(s, input = {}, dt = 1 / 60) {
  const ev = [];
  if (s.phase === 'over') { settle(s, dt); return ev; }
  if (s.stop > 0) { s.stop -= dt; return ev; } // hit stop freezes play (and the clock) for a beat
  s.t += dt; s.clock -= dt;
  raider(s, input, dt, ev);
  if (s.phase === 'live') defence(s, dt, ev);
  if (s.phase !== 'live') return ev;
  const R = s.raider;
  if (R.x > ENTERED) s.entered = true;
  if (!s.crossedBaulk && R.x > s.L.baulk) { s.crossedBaulk = true; ev.push({ type: 'baulk' }); }
  // a bonus counts with six or more defenders on the mat
  if (!s.bonus && R.x > s.L.bonus && s.defs.length >= 6) { s.bonus = true; ev.push({ type: 'bonus' }); }
  if (s.entered && R.x < 0) {
    const pts = s.tags + (s.bonus ? 1 : 0);
    if (pts) end(s, ev, { type: 'returned', points: s.tags, bonus: s.bonus ? 1 : 0 }, { kind: 'returned', att: pts, def: 0 });
    else if (!s.crossedBaulk) end(s, ev, { type: 'out', why: 'baulk' }, { kind: 'baulk', att: 0, def: 1 });
    else end(s, ev, { type: 'empty' }, { kind: 'empty', att: 0, def: 0 });
  } else if (s.clock <= 0) {
    s.clock = 0; end(s, ev, { type: 'timeout' }, { kind: 'timeout', att: 0, def: 0 });
  }
  return ev;
}

function end(s, ev, e, result) { s.phase = 'over'; s.result = result; s.raider.act = null; ev.push(e); }

function settle(s, dt) {
  const R = s.raider, k = Math.exp(-dt * 6);
  R.vx *= k; R.vz *= k; R.x += R.vx * dt; R.z += R.vz * dt; R.speed = Math.hypot(R.vx, R.vz);
  for (const d of s.defs) {
    if (d.state === 'lunge') { d.state = 'down'; d.t = 0; }
    d.t += dt; d.vx *= k; d.vz *= k; d.x += d.vx * dt; d.z += d.vz * dt;
    if (s.result?.kind === 'caught' && d.state === 'holding') { d.x += (R.x + Math.cos(d.holdAng) * 0.55 - d.x) * Math.min(1, dt * 8); d.z += (R.z + Math.sin(d.holdAng) * 0.55 - d.z) * Math.min(1, dt * 8); }
  }
}

function raider(s, inp, dt, ev) {
  const T = s.T, R = s.raider, L = s.L;
  let mx = +inp.mx || 0, mz = +inp.mz || 0; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  const mag = Math.min(1, ml);
  R.tagCd = Math.max(0, R.tagCd - dt);
  if (!R.act && R.tagCd <= 0 && (inp.hand || inp.toe)) startTouch(s, inp.toe ? 'toe' : 'hand');
  const A = R.act;
  if (A) {
    A.t += dt; const k = A.t / A.dur;
    // the body steps in just enough for the hand (or foot) to land; the limb does the reaching
    const v = A.t < A.hit ? A.step / A.hit : 0, carry = T.lab_walk * (k > 0.5 ? 0.8 : 0.1);
    const blend = Math.min(1, dt * 30);
    R.vx += (A.dx * v + mx * carry - R.vx) * blend; R.vz += (A.dz * v + mz * carry - R.vz) * blend;
    if (!A.done && A.t >= A.hit) { A.done = true; landTouch(s, A, ev); }
    if (A.t >= A.dur || (A.done && k > 0.55 && mx < -0.3)) R.act = null;
  } else {
    const top = inp.sprint ? T.lab_sprint : T.lab_walk, tx = mx * top, tz = mz * top;
    let ex = tx - R.vx, ez = tz - R.vz; const el = Math.hypot(ex, ez), cur = Math.hypot(R.vx, R.vz);
    const braking = mag < 0.1 || R.vx * tx + R.vz * tz < 0;
    const acc = (braking ? T.lab_brake : T.lab_accel) * dt;
    if (el > acc) { ex *= acc / el; ez *= acc / el; }
    R.vx += ex; R.vz += ez;
    // turning costs speed: weight
    if (cur > 0.5 && !braking && Math.abs(angDiff(Math.atan2(R.vz, R.vx), Math.atan2(tz, tx))) > 0.6) { const f = 1 - T.lab_turnSlow * dt * 3; R.vx *= f; R.vz *= f; }
  }
  R.speed = Math.hypot(R.vx, R.vz);
  // a raider faces the defence; only a full run home turns his back
  const c = centroid(s.defs);
  let want = Math.atan2(c.z - R.z, c.x - R.x);
  if (R.act) want = Math.atan2(R.act.dz, R.act.dx);
  else if (R.speed > T.lab_walk + 0.4 && R.vx < -1) want = Math.atan2(R.vz, R.vx);
  R.yaw += angDiff(R.yaw, want) * Math.min(1, dt * 9);
  R.x += R.vx * dt; R.z += R.vz * dt;
  R.z = clamp(R.z, -L.halfW + 0.2, L.halfW - 0.2);
  if (R.x > L.halfL - 0.2) { R.x = L.halfL - 0.2; R.vx = Math.min(0, R.vx); }
}

function startTouch(s, type) {
  const T = s.T, R = s.raider;
  const toe = type === 'toe', reach = T.lab_tagReach * (toe ? 1.12 : 1);
  // the nearest defender in reach, untouched ones first
  let best = null, bs = Infinity;
  for (const d of s.defs) {
    if (d.state === 'lunge' || d.state === 'down') continue;
    const dist = distR(s, d); if (dist > reach) continue;
    const sc = dist + (d.tagged ? 1 : 0); if (sc < bs) { bs = sc; best = d; }
  }
  let dx = Math.cos(R.yaw), dz = Math.sin(R.yaw), step = 0;
  if (best) { const l = distR(s, best) || 1; dx = (best.x - R.x) / l; dz = (best.z - R.z) / l; step = Math.max(0, l - (toe ? 1.3 : 1.15)); }
  R.act = { type, t: 0, dur: T.lab_tagTime * (toe ? 1.35 : 1), hit: T.lab_tagHit * (toe ? 1.4 : 1), dx, dz, step, target: best ? best.i : -1, reach, done: false };
  R.tagCd = R.act.dur + 0.15;
}

function landTouch(s, A, ev) {
  const T = s.T, d = s.defs[A.target];
  if (!d) { ev.push({ type: 'miss', kind: A.type }); return; }
  if (distR(s, d) > A.reach + 0.3 || d.state === 'down') { ev.push({ type: 'miss', kind: A.type, def: d.i }); return; }
  s.stop = T.lab_hitStop; d.hitT = 0.5; d.vx += A.dx * 1.4; d.vz += A.dz * 1.4;
  const fresh = !d.tagged;
  if (fresh) { d.tagged = true; s.tags++; }
  ev.push({ type: 'touch', kind: A.type, def: d.i, fresh, tags: s.tags });
  // the defence reacts as one: the touched man's chain pounces after a human-length beat
  pounce(s, d, 0.33, ev);
}

function pounce(s, d, delay, ev) {
  if (d.state !== 'hold') return;
  d.state = 'windup'; d.t = -delay; ev.push({ type: 'pounce', def: d.i });
  for (const o of s.defs) if (o !== d && Math.abs(o.chain - d.chain) === 1 && o.state === 'hold' && o.joinAt < 0) o.joinAt = s.t + delay + s.T.lab_joinDelay;
}

function defence(s, dt, ev) {
  const T = s.T, R = s.raider, L = s.L, endLine = L.halfL - 0.4;
  for (const d of s.defs) {
    d.hitT = Math.max(0, d.hitT - dt); d.t += dt;
    const dist = distR(s, d);
    if (d.state === 'hold') {
      if (d.joinAt >= 0 && s.t >= d.joinAt) { d.joinAt = -1; if (dist < 3.0) pounce(s, d, 0.05, ev); }
      if (d.state === 'hold') {
        // pounce when he over-reaches, turns his back, or sits deep among us; or when nerve runs out
        const over = R.act && !R.act.done && dist < T.lab_pounceRange + 0.3;
        const back = R.vx < -1.2 && dist < T.lab_pounceRange;
        const deep = R.x > L.halfL - 1.8 && dist < T.lab_pounceRange - 0.2;
        d.nerve = Math.max(0, d.nerve + dt * (dist < T.lab_pounceRange ? 1 : -1));
        if (over) pounce(s, d, 0.12, ev);
        else if ((back || deep) && s.rng() < dt * 3) pounce(s, d, 0.08, ev);
        else if (d.nerve > 1.4 && s.rng() < dt * T.lab_nerve) pounce(s, d, 0.05, ev);
      }
    }
    if (d.state === 'windup' && d.t >= T.lab_windup) {
      // lead the raider a little: aim where he is going
      const ax = R.x + R.vx * 0.22, az = R.z + R.vz * 0.22, l = Math.hypot(ax - d.x, az - d.z) || 1;
      d.state = 'lunge'; d.t = 0; d.lx = (ax - d.x) / l; d.lz = (az - d.z) / l;
    }
    if (d.state === 'lunge') {
      const v = T.lab_lungeSpeed * (1 - (d.t / T.lab_lungeTime) * 0.4);
      d.vx = d.lx * v; d.vz = d.lz * v;
      if (dist < T.lab_catchR) { caught(s, d, ev); return; }
      if (d.t >= T.lab_lungeTime) { d.state = 'down'; d.t = 0; d.nerve = 0; }
    } else if (d.state === 'down') {
      const k = 1 - Math.min(1, dt * 5); d.vx *= k; d.vz *= k;
      if (d.t > T.lab_stumble + 0.6) { d.state = 'hold'; d.t = 0; }
    } else if (d.state === 'hold' || d.state === 'windup') {
      // keep the gap: give ground as he comes in, mirror him across, hold the chain's shape
      const tx = clamp(R.x + T.lab_gap + d.row, d.homeX - 0.8, endLine - 0.15 + Math.min(0, d.row) * 0.3);
      const tz = clamp(d.homeZ * 0.9 + R.z * 0.3, -L.halfW + 0.5, L.halfW - 0.5);
      let ex = tx - d.x, ez = tz - d.z; const l = Math.hypot(ex, ez) || 1;
      const want = Math.min(T.lab_defSpeed, l * 3) * (d.state === 'windup' ? 0.3 : 1);
      ex = ex / l * want; ez = ez / l * want;
      const a = T.lab_defAccel * dt;
      d.vx += clamp(ex - d.vx, -a, a); d.vz += clamp(ez - d.vz, -a, a);
    }
    d.x += d.vx * dt; d.z += d.vz * dt;
    d.x = clamp(d.x, 0.2, L.halfL - 0.1); d.z = clamp(d.z, -L.halfW + 0.1, L.halfW - 0.1);
    d.yaw += angDiff(d.yaw, Math.atan2(R.z - d.z, R.x - d.x)) * Math.min(1, dt * 8);
  }
  // bodies are solid: a soft push (no snapping, so no jitter)
  const all = [R, ...s.defs];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], dx = b.x - a.x, dz = b.z - a.z, dd = Math.hypot(dx, dz);
    if (dd >= BODY || dd < 1e-4) continue;
    const push = (BODY - dd) * 14 * dt, nx = dx / dd, nz = dz / dd, wa = a === R ? 0.65 : 0.5, wb = 0.5;
    a.x -= nx * push * wa; a.z -= nz * push * wa; b.x += nx * push * wb; b.z += nz * push * wb;
  }
}

function caught(s, d, ev) {
  const T = s.T, R = s.raider;
  const holders = s.defs.filter((o) => o === d || ((o.state === 'lunge' || o.state === 'hold' || o.state === 'windup') && distR(s, o) < 1.2)).slice(0, 3);
  for (const o of holders) { o.state = 'holding'; o.t = 0; o.holdAng = Math.atan2(o.z - R.z, o.x - R.x); o.vx = o.vz = 0; }
  // the dangling hand: caught within arm's reach of the midline after a touch still scores
  if (s.tags && R.x - T.lab_reachArm <= 0) {
    end(s, ev, { type: 'returned', points: s.tags, bonus: s.bonus ? 1 : 0, reach: true, by: holders.map((o) => o.i) }, { kind: 'returned', att: s.tags + (s.bonus ? 1 : 0), def: 0 });
    return;
  }
  end(s, ev, { type: 'caught', by: holders.map((o) => o.i) }, { kind: 'caught', att: 0, def: 1 });
}

// Short copy for the HUD, in kabaddi words.
export function resultText(r) {
  if (!r) return null;
  if (r.kind === 'returned') return { title: `+${r.att} POINT${r.att > 1 ? 'S' : ''}`, sub: 'Touched and made it home.', good: true };
  if (r.kind === 'caught') return { title: 'TACKLED', sub: 'Tackle point to the defence.', good: false };
  if (r.kind === 'baulk') return { title: 'OUT', sub: 'Came back without crossing the baulk line.', good: false };
  if (r.kind === 'timeout') return { title: 'TIME', sub: 'Raid clock ran out: empty raid.', good: null };
  return { title: 'EMPTY RAID', sub: 'Safe, but nobody touched.', good: null };
}
