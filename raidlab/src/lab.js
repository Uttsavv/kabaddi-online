import { animateFaces } from '../../raid/src/face.js';
import { DEFAULT_SQUADS } from '../../raid/src/cfg.js';
// RAID LAB: one raid, done properly. You vs 4 defenders on one half of the court.
// Camera never turns: up on the stick is always "toward the defenders", down is "home".
import * as THREE from 'three';
import { Arena, STYLES } from '../../raid/src/arena.js';
import { createPipeline } from '../../raid/src/render.js';
import { Athletes, loadAthlete } from './athletes.js';
import { initAudio, setTension, sfx, hush } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const rnd = Math.random;
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

// ------------------------------------------------------------------ tuning --
// (exposed on window.LAB.T so it can be tweaked live from the console)
const T = {
  walk: 3.2, sprint: 5.9, accel: 15, brake: 26, turnSlow: 0.55,
  tagReach: 1.75, tagTime: 0.42, tagHit: 0.17, hitStop: 0.09,
  diveDist: 2.3, diveTime: 0.5, diveSafe: 0.28,
  gap: 1.9, endLine: 6.1, baulk: 3.75,
  defSpeed: 3.0, defAccel: 9,
  pounceRange: 1.7, windup: 0.3, lungeSpeed: 6.4, lungeTime: 0.36, catchR: 0.62, joinDelay: 0.22, stumble: 1.0,
  biteChance: 0.45, nerve: 0.35,
  strugTime: 2.6, strugBase: 0.55, strugTap: 0.32, strugPer: 0.16, reachArm: 1.05, finalLunge: 1.2,
  raidTime: 30,
};

// ------------------------------------------------------------------ render --
const canvas = $('c');
const pipe = createPipeline(canvas, { touch: isTouch });
const renderer = pipe.renderer;
const LOOK = STYLES[new URLSearchParams(location.search).get('style')] ? new URLSearchParams(location.search).get('style') : 'pro';
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(55, 1, 0.1, 120);
function resize() { pipe.resize(); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); document.body.classList.toggle('portrait', innerHeight > innerWidth); }
addEventListener('resize', resize); resize();
const arena = new Arena(scene, LOOK, pipe);

// ground markers: soft shadows + rings
const ringMat = (c, o = 0.9) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
const ringGeo = new THREE.RingGeometry(0.4, 0.5, 40).rotateX(-Math.PI / 2);
const sc = document.createElement('canvas'); sc.width = sc.height = 64; { const g = sc.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
const shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false });
const shadowGeo = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
const lineGlow = (w, len, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.y = 0.012; scene.add(m); return m; };
const burstTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.translate(64, 64);
  for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.fillStyle = i % 2 ? '#fff' : '#ffe14a'; g.beginPath(); g.moveTo(0, -8); g.lineTo(60, 0); g.lineTo(0, 8); g.fill(); }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#fff0'); g.fillStyle = gr; g.fillRect(-64, -64, 128, 128); return new THREE.CanvasTexture(c); })();
const burst = new THREE.Sprite(new THREE.SpriteMaterial({ map: burstTex, transparent: true, depthTest: false, opacity: 0 })); burst.renderOrder = 9; scene.add(burst); let burstT = 0;
function impact(x, y, z, big = 1) { burst.position.set(x, y, z); burstT = 0.32; burst.userData.big = big; }
const midGlow = lineGlow(0.35, 10, 0x7dffb0); midGlow.position.x = 0;
const baulkGlow = lineGlow(0.25, 10, 0xffffff); baulkGlow.position.x = T.baulk;

// ---------------------------------------------------------------- entities --
const SQ = { att: { color: '#ff7a1a', alt: '#1b1b22' }, def: { color: '#2f6bff', alt: '#e8ecf5' } };
const R = mk('R', SQ.att, 0.45); R.st = { agi: 0.75, str: 0.6 };
// a real defending half is only 6.5 m deep and 10 m wide: six men fill it
const D = [
  mk('L corner', SQ.def, 0.6, -4.0), mk('L in', SQ.def, 0.35, -2.6),
  mk('L cover', SQ.def, 0.75, -0.75), mk('R cover', SQ.def, 0.5, 0.75),
  mk('R in', SQ.def, 0.3, 2.6), mk('R corner', SQ.def, 0.65, 4.0),
];
D.forEach((d, i) => { d.pair = Math.floor(i / 2); d.idx = i; d.st = { tkl: [0.75, 0.55, 0.6, 0.6, 0.55, 0.75][i], spd: 0.6 }; });
const pairs = [0, 1, 2].map((k) => ({ m: [D[2 * k], D[2 * k + 1]], st: 'hold', t: 0 }));
const all = [R, ...D];
// Map the six defensive positions to the Hawks' corners, ins and covers.
[0, 9, 8, 11, 12, 13, 10].forEach((slot, i) => {
  const p = DEFAULT_SQUADS[Math.floor(slot/7)].players[slot%7];
  Object.assign(all[i], { rosterSlot:slot, printName:p.n, num:p.num });
});
function mk(name, sq, skin, slotZ = 0) {
  const e = { name, x: 0, z: 0, vx: 0, vz: 0, yaw: 0, ryaw: 0, slotZ, teamColor: sq.color, teamAlt: sq.alt, skinTone: skin, st: {}, state: 'idle', t: 0, tagged: false, hitT: 0 };
  e.shadow = new THREE.Mesh(shadowGeo, shadowMat); e.shadow.renderOrder = 1; scene.add(e.shadow);
  e.ring = new THREE.Mesh(ringGeo, ringMat(0xffffff, 0)); e.ring.position.y = 0.015; e.ring.renderOrder = 2; scene.add(e.ring);
  return e;
}

// ------------------------------------------------------------------- input --
// No buttons. Phone: drag anywhere to move. Run at a defender in reach and your hand goes out
// (or tap him). Flick to dive (flick down = dive for home). In a hold, keep dragging back.
// PC: hold the mouse button to run toward the pointer (or WASD). Right-click = dive toward it.
const inp = { mx: 0, mz: 0, mag: 0, dive: null, heave: 0, tapAt: null };
const keys = new Set();
addEventListener('keydown', (e) => {
  if (e.repeat) return; initAudio(); keys.add(e.code);
  if (G.phase === 'intro') { start(); return; } if (G.phase === 'result') { if (G.t > 0.8) newRaid(); return; }
  if (['Space', 'ShiftLeft'].includes(e.code)) { inp.dive = { x: inp.mx || -1, z: inp.mz || 0 }; inp.heave += 1; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
const mouse = { down: false, x: 0, y: 0 };
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (isTouch) return;
  initAudio(); if (G.phase === 'intro') return start(); if (G.phase === 'result') { if (G.t > 0.8) newRaid(); return; }
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (e.button === 2) { const g = groundAt(e.clientX, e.clientY); if (g) inp.dive = { x: g.x - R.x, z: g.z - R.z }; inp.heave += 1; }
  else { mouse.down = true; inp.heave += 1; }
});
addEventListener('mouseup', () => { mouse.down = false; });
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _g = new THREE.Vector3();
function groundAt(x, y) { ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), cam); return ray.ray.intersectPlane(plane, _g) ? { x: _g.x, z: _g.z } : null; }
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0, t0: 0, sx: 0, sy: 0, ly: 0, hist: [] };
addEventListener('touchstart', (e) => {
  initAudio();
  for (const t of e.changedTouches) {
    if (t.target.closest && t.target.closest('button')) continue;
    if (G.phase === 'intro') { start(); continue; }
    if (G.phase === 'result') { if (G.t > 0.8) newRaid(); continue; }
    if (stick.id === null) {
      Object.assign(stick, { id: t.identifier, ox: t.clientX, oy: t.clientY, sx: t.clientX, sy: t.clientY, x: 0, y: 0, t0: performance.now(), ly: t.clientY, hist: [[performance.now(), t.clientX, t.clientY]] });
      const s = $('stick'); s.style.display = 'block'; s.style.left = (t.clientX - 60) + 'px'; s.style.top = (t.clientY - 60) + 'px';
      if (G.phase === 'struggle') inp.heave += 0.5;
    } else if (G.phase === 'struggle') inp.heave += 1;
  }
  if (!(e.target.closest && e.target.closest('button'))) e.preventDefault();
}, { passive: false });
addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) if (t.identifier === stick.id) {
    const now = performance.now(); stick.hist.push([now, t.clientX, t.clientY]); while (stick.hist.length > 2 && now - stick.hist[0][0] > 110) stick.hist.shift();
    if (G.phase === 'struggle') { const d = t.clientY - stick.ly; if (d > 0) inp.heave += d / 45; }
    stick.ly = t.clientY;
    let dx = t.clientX - stick.ox, dy = t.clientY - stick.oy; const l = Math.hypot(dx, dy), M = 55;
    if (l > M) { stick.ox += dx * (1 - M / l); stick.oy += dy * (1 - M / l); dx *= M / l; dy *= M / l; const s = $('stick'); s.style.left = (stick.ox - 60) + 'px'; s.style.top = (stick.oy - 60) + 'px'; }
    stick.x = dx / M; stick.y = dy / M; $('knob').style.transform = `translate(${dx}px,${dy}px)`;
  }
  e.preventDefault();
}, { passive: false });
const endTouch = (e) => {
  for (const t of e.changedTouches) if (t.identifier === stick.id) {
    const now = performance.now(), h = stick.hist[0] || [now, t.clientX, t.clientY];
    const fdt = Math.max(16, now - h[0]), vx = (t.clientX - h[1]) / fdt, vy = (t.clientY - h[2]) / fdt;
    if (Math.hypot(vx, vy) > 0.9 && G.phase === 'live') inp.dive = { x: -vy, z: vx };
    if (now - stick.t0 < 250 && Math.hypot(t.clientX - stick.sx, t.clientY - stick.sy) < 14) inp.tapAt = { x: t.clientX, y: t.clientY };
    stick.id = null; stick.x = stick.y = 0; $('stick').style.display = 'none'; $('knob').style.transform = '';
  }
};
addEventListener('touchend', endTouch); addEventListener('touchcancel', endTouch);
function readStick() {
  let x = 0, y = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (stick.id !== null) { x = stick.x; y = -stick.y; }
  let wx = y, wz = x; // screen up = +x (toward the defenders), screen right = +z
  if (mouse.down && !isTouch) { const g = groundAt(mouse.x, mouse.y); if (g) { const dx = g.x - R.x, dz = g.z - R.z, l = Math.hypot(dx, dz); const m = clamp((l - 0.25) / 1.6, 0, 1); wx = dx / (l || 1) * m; wz = dz / (l || 1) * m; } }
  if (LAB.force) { wx = LAB.force.y; wz = LAB.force.x; }
  const l = Math.hypot(wx, wz); if (l > 1) { wx /= l; wz /= l; }
  inp.mx = wx; inp.mz = wz; inp.mag = Math.min(1, l);
}

// -------------------------------------------------------------------- game --
const G = { phase: 'intro', t: 0, clock: T.raidTime, tags: 0, crossed: false, stop: 0, shake: 0, focus: 0, record: { won: 0, lost: 0, pts: 0 }, msg: '', strug: null, result: null };

function newRaid() {
  G.phase = 'ready'; G.t = 0; G.clock = T.raidTime; G.tags = 0; G.crossed = false; G.strug = null; G.result = null;
  Object.assign(R, { x: -0.6, z: 0, vx: 0, vz: 0, yaw: 0, ryaw: 0, state: 'idle', t: 0, act: null });
  for (const d of D) Object.assign(d, { x: 4.9, z: d.slotZ, vx: 0, vz: 0, yaw: Math.PI, ryaw: Math.PI, state: 'idle', t: 0, tagged: false, hitT: 0, bite: 0 });
  for (const p of pairs) { p.st = 'hold'; p.t = 0; p.nerve = 0; }
  $('result').classList.add('hide'); say('Walk in. Cross the white line.', 0);
  sfx.whistle();
}
function start() { $('intro').classList.add('hide'); newRaid(); }

// ---------------------------------------------------------------- raider --
function raider(dt) {
  const A = R.act;
  R.tagCd = Math.max(0, (R.tagCd || 0) - dt);
  if (!A && G.phase === 'live') {
    if (inp.dive) startDive(inp.dive);
    else if (inp.tapAt) { const d = screenDefender(inp.tapAt.x, inp.tapAt.y); if (d && Math.hypot(d.x - R.x, d.z - R.z) < T.tagReach) startTag(d); }
    else if (R.tagCd <= 0 && inp.mag > 0.35) {
      // run at a defender in reach and the hand goes out by itself
      const d = inReach();
      if (d && !d.tagged) { const dx = d.x - R.x, dz = d.z - R.z, l = Math.hypot(dx, dz); if ((dx * inp.mx + dz * inp.mz) / (l * inp.mag) > Math.cos(0.6)) startTag(d); }
    }
    // escaping with a defender diving at you near the line: throw yourself at it
    if (!R.act && G.tags && R.vx < -2 && R.x < 1.7 && R.x > 0.2 && D.some((d) => (d.state === 'lunge' || pairs[d.pair].st === 'windup') && Math.hypot(d.x - R.x, d.z - R.z) < 2.2)) startDive({ x: -1, z: -R.z * 0.1 });
  }
  if (R.act) {
    const a = R.act; a.t += dt; const k = a.t / a.dur;
    if (a.type === 'tag') {
      // body steps in just enough for the hand to land; the hand does the reaching
      const v = a.t < T.tagHit ? a.step / T.tagHit : 0;
      R.vx = lerp(R.vx, a.dx * v + inp.mx * T.walk * (k > 0.5 ? 0.8 : 0.1), Math.min(1, dt * 30));
      R.vz = lerp(R.vz, a.dz * v + inp.mz * T.walk * (k > 0.5 ? 0.8 : 0.1), Math.min(1, dt * 30));
      if (!a.done && a.t >= T.tagHit) { a.done = true; landTag(a); }
      if (a.t >= a.dur || (a.done && k > 0.55 && inp.mx < -0.3)) R.act = null;
    } else if (a.type === 'dive') {
      const v = (a.dist / a.dur) * 1.6 * (1 - k);
      R.vx = a.dx * v; R.vz = a.dz * v;
      if (a.t >= a.dur) { R.act = null; R.vx *= 0.3; R.vz *= 0.3; R.recover = 0.25; }
    }
  } else {
    R.recover = Math.max(0, (R.recover || 0) - dt);
    const sp = (inp.mag > 0.8 ? T.sprint : T.walk * inp.mag / 0.8) * (R.recover > 0 ? 0.3 : 1);
    const tx = inp.mx * sp / Math.max(inp.mag, 1e-3) * Math.min(inp.mag, 1), tz = inp.mz * sp / Math.max(inp.mag, 1e-3) * Math.min(inp.mag, 1);
    let ex = tx - R.vx, ez = tz - R.vz; const el = Math.hypot(ex, ez);
    const cur = Math.hypot(R.vx, R.vz);
    const braking = inp.mag < 0.1 || (R.vx * tx + R.vz * tz) < 0;
    const acc = (braking ? T.brake : T.accel) * dt;
    if (el > acc) { ex *= acc / el; ez *= acc / el; }
    R.vx += ex; R.vz += ez;
    if (cur > 0.5 && !braking) { /* turning costs speed: weight */ const turn = Math.abs(angDiff(Math.atan2(R.vz, R.vx), Math.atan2(tz, tx))); if (turn > 0.6) { R.vx *= 1 - T.turnSlow * dt * 3; R.vz *= 1 - T.turnSlow * dt * 3; } }
  }
  // facing: a raider faces the defence; only a full sprint home turns his back
  const sp = Math.hypot(R.vx, R.vz);
  let want = Math.atan2(centroid().z - R.z, centroid().x - R.x);
  if (R.act) want = Math.atan2(R.act.dz, R.act.dx);
  else if (sp > T.walk + 0.4 && R.vx < -1) want = Math.atan2(R.vz, R.vx);
  R.yaw += angDiff(R.yaw, want) * Math.min(1, dt * 9);
  R.x += R.vx * dt; R.z += R.vz * dt;
  // court edges are soft walls
  R.z = clamp(R.z, -4.8, 4.8); if (R.x > T.endLine + 0.2) { R.x = T.endLine + 0.2; R.vx = Math.min(0, R.vx); }
  if (R.x > T.baulk && !G.crossed) { G.crossed = true; sfx.click(); say(G.tags ? '' : 'Green ring = in reach. Run at him to tag.', 2.5); }
}
function centroid() { let x = 0, z = 0; for (const d of D) { x += d.x; z += d.z; } return { x: x / D.length, z: z / D.length }; }
function inReach() {
  let best = null, bs = 1e9;
  for (const d of D) {
    if (d.state === 'down' || d.state === 'lunge') continue;
    const dx = d.x - R.x, dz = d.z - R.z, dist = Math.hypot(dx, dz); if (dist > T.tagReach) continue;
    const s = dist + (d.tagged ? 1 : 0); if (s < bs) { bs = s; best = d; }
  }
  return best;
}
const _sv = new THREE.Vector3();
function screenDefender(x, y) {
  let best = null, bd = 70;
  for (const d of D) for (const hy of [0.4, 1.0, 1.5]) { _sv.set(d.x, hy, d.z).project(cam); const sx = (_sv.x + 1) / 2 * innerWidth, sy = (1 - _sv.y) / 2 * innerHeight; const dd = Math.hypot(sx - x, sy - y); if (dd < bd) { bd = dd; best = d; } }
  return best;
}
function startTag(d) {
  R.tagCd = 0.7;
  const dx = d.x - R.x, dz = d.z - R.z, l = Math.hypot(dx, dz);
  R.act = { type: 'tag', id: (LAB_tagN = (typeof LAB_tagN === 'number' ? LAB_tagN : 0) + 1), t: 0, dur: T.tagTime, dx: dx / l, dz: dz / l, step: Math.max(0, l - 1.15), target: d };
}
function landTag(a) {
  const d = a.target; if (!d) return;
  if (Math.hypot(d.x - R.x, d.z - R.z) > T.tagReach + 0.3) { say('Missed!', 0.8); return; }
  G.stop = T.hitStop; kick(0.4, 5, 25); sfx.touch(); sfx.slap();
  impact((R.x + d.x) / 2 + a.dx * 0.25, 1.15, (R.z + d.z) / 2 + a.dz * 0.25, 1);
  d.hitT = 0.5; ath.flash(all.indexOf(d));
  if (!d.tagged) { d.tagged = true; G.tags++; callout(G.tags > 1 ? `${G.tags} TAGGED!` : 'TAGGED!'); }
  d.vx += a.dx * 1.4; d.vz += a.dz * 1.4; // the touched man rocks back
  // the defence reacts as one: the touched pair pounces after a human-length beat
  const p = pairs[d.pair]; if (p.st === 'hold') pounce(p, 0.33, 'tag');
  say('Get back over the middle line!', 0);
}
function startDive(dir) {
  let dx = dir.x, dz = dir.z, l = Math.hypot(dx, dz);
  if (l < 0.2) { dx = -1; dz = 0; l = 1; }
  R.act = { type: 'dive', t: 0, dur: T.diveTime, dx: dx / l, dz: dz / l, dist: T.diveDist };
  sfx.dubki(); kick(0.25, 6, 20);
}

// --------------------------------------------------------------- defence --
function pairDist(p) { return Math.min(...p.m.map((d) => Math.hypot(d.x - R.x, d.z - R.z))); }
function pounce(p, delay, why) {
  if (p.st !== 'hold') return;
  p.st = 'windup'; p.t = -delay; p.why = why;
  // the other pair joins in a beat later if close
  for (const o of pairs) if (o !== p && Math.abs(o.idxPair - p.idxPair) === 1)
    setTimeout(() => { if (G.phase === 'live' && o.st === 'hold' && pairDist(o) < 3.0) { o.st = 'windup'; o.t = 0.05; } }, (delay + T.joinDelay) * 1000);
}
pairs.forEach((p, i) => p.idxPair = i);
function defence(dt) {
  const depth = clamp(R.x + T.gap, 4.0, T.endLine - 0.15);
  for (const p of pairs) {
    p.t += dt;
    // decide to pounce: he over-reached, turned his back, or is stuck deep among us
    if (p.st === 'hold' && G.phase === 'live') {
      const dist = pairDist(p);
      const over = R.act && R.act.type === 'tag' && !R.act.feint && dist < T.pounceRange + 0.3;
      const back = R.vx < -1.2 && dist < T.pounceRange;
      const deep = R.x > 4.7 && dist < T.pounceRange - 0.2;
      p.nerve = Math.max(0, (p.nerve || 0) + dt * (dist < T.pounceRange ? 1 : -1));
      if (over) pounce(p, 0.12, 'reach');
      else if ((back || deep) && rnd() < dt * 3) pounce(p, 0.08, 'back');
      else if (p.nerve > 1.4 && rnd() < dt * T.nerve) pounce(p, 0.05, 'nerve');
    }
    if (p.st === 'windup' && p.t >= T.windup) {
      p.st = 'lunge'; p.t = 0; sfx.close();
      for (const d of p.m) if (d.state !== 'down') {
        // lead the raider a little: aim where he is going
        const ax = R.x + R.vx * 0.22, az = R.z + R.vz * 0.22, dx = ax - d.x, dz = az - d.z, l = Math.hypot(dx, dz) || 1;
        d.state = 'lunge'; d.t = 0; d.lx = dx / l; d.lz = dz / l;
      }
    }
    if (p.st === 'lunge' && p.t >= T.lungeTime) {
      p.st = 'recover'; p.t = 0;
      for (const d of p.m) if (d.state === 'lunge') { d.state = 'down'; d.t = 0; }
      if (G.phase === 'live') say('They missed! Go!', 0.9);
    }
    if (p.st === 'recover' && p.t >= T.stumble + 0.6) { p.st = 'hold'; p.t = 0; p.nerve = 0; }
  }
  for (const d of D) {
    d.hitT = Math.max(0, d.hitT - dt);
    const pr = pairs[d.pair];
    if (d.state === 'lunge') {
      d.t += dt; const v = T.lungeSpeed * (0.85 + 0.3 * d.st.tkl) * (1 - d.t / T.lungeTime * 0.4);
      d.vx = d.lx * v; d.vz = d.lz * v;
      const dist = Math.hypot(R.x - d.x, R.z - d.z);
      const diving = R.act && R.act.type === 'dive' && R.act.t < T.diveSafe;
      if (G.phase === 'live' && dist < T.catchR && !diving) { caught(pr); return; }
    } else if (d.state === 'down') {
      d.t += dt; d.vx *= 1 - Math.min(1, dt * 5); d.vz *= 1 - Math.min(1, dt * 5);
      if (d.t > T.stumble) d.state = 'idle';
    } else if (d.state === 'hold') {
      // attached to the raider in a struggle: follow him
      const a = d.holdAng, tx = R.x + Math.cos(a) * 0.55, tz = R.z + Math.sin(a) * 0.55;
      d.vx = (tx - d.x) * 10; d.vz = (tz - d.z) * 10;
    } else {
      // hold shape: mirror the raider sideways, give ground as he advances, wind up low
      const tz = clamp(d.slotZ * 0.9 + R.z * 0.3, -4.5, 4.5), tx = depth + (Math.abs(d.slotZ) > 3 ? -0.45 : Math.abs(d.slotZ) > 2 ? 0.15 : 0);
      let ex = tx - d.x, ez = tz - d.z;
      const want = Math.min(T.defSpeed, Math.hypot(ex, ez) * 3);
      const l = Math.hypot(ex, ez) || 1; ex = ex / l * want; ez = ez / l * want;
      d.vx += clamp(ex - d.vx, -T.defAccel * dt, T.defAccel * dt); d.vz += clamp(ez - d.vz, -T.defAccel * dt, T.defAccel * dt);
    }
    d.x += d.vx * dt; d.z += d.vz * dt;
    if (d.state !== 'hold') d.yaw += angDiff(d.yaw, Math.atan2(R.z - d.z, R.x - d.x)) * Math.min(1, dt * 8);
  }
  // bodies are solid. Soft push on velocity (no position snapping = no jitter)
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j]; if (a.state === 'hold' || b.state === 'hold' || G.phase === 'struggle') continue;
    const dx = b.x - a.x, dz = b.z - a.z, dd = Math.hypot(dx, dz), min = 0.62;
    if (dd >= min || dd < 1e-4) continue;
    const push = (min - dd) * 14 * dt, nx = dx / dd, nz = dz / dd;
    const wa = a === R ? 0.65 : 0.5, wb = b === R ? 0.65 : 0.5;
    a.x -= nx * push * wa; a.z -= nz * push * wa; b.x += nx * push * wb; b.z += nz * push * wb;
  }
}
function caught(p) {
  const holders = D.filter((d) => (d.state === 'lunge' || d.state === 'idle') && Math.hypot(d.x - R.x, d.z - R.z) < 1.2).slice(0, 3);
  if (!holders.length) return;
  holders.forEach((d, i) => { d.state = 'hold'; d.holdAng = Math.atan2(d.z - R.z, d.x - R.x); });
  for (const q of pairs) { q.st = 'struggle'; }
  R.act = null;
  G.phase = 'struggle'; G.t = 0;
  G.strug = { holders, t: 0, final: false };
  G.stop = 0.09; kick(0.65, 7, [40, 30, 60]); sfx.bigDrum(); hush(0.3); impact(R.x, 0.9, R.z, 1.4);
  callout(holders.length > 1 ? 'SURROUNDED!' : 'GRABBED!');
  say('Keep dragging back! Pull them to the line!', 0);
}
function struggle(dt) {
  const S = G.strug; S.t += dt;
  // tug of war toward home: each tap is a heave, holders pull back
  const heave = Math.min(2, inp.heave) * T.strugTap + Math.max(0, -inp.mx) * dt * 2.2; inp.heave = 0;
  const back = T.strugPer * S.holders.length;
  S.v = (S.v || 0) * Math.exp(-dt * 4) + heave;
  let v = T.strugBase * (0.6 + R.st.str * 0.6) + S.v - back * 2;
  v = clamp(v, -0.4, 3);
  R.vx = -v; R.vz = -R.z * 0.3;
  if (!S.final && R.x - T.reachArm - T.finalLunge < 0.05) { S.final = true; sfx.dubki(); callout('REACH!'); } // stretch for the line automatically
  S.reach = Math.max(0, (S.reach || 0) - dt * 2.2);
  R.x += R.vx * dt; R.z += R.vz * dt;
  R.yaw += angDiff(R.yaw, Math.PI) * Math.min(1, dt * 8);
  const handX = R.x - T.reachArm - (S.final ? T.finalLunge : 0);
  S.hand = handX;
  if (handX <= 0) return endRaid('home');
  if (S.t > T.strugTime) return endRaid('caught');
}
function endRaid(kind) {
  if (G.phase === 'result') return;
  G.phase = 'result'; G.t = 0; R.act = null;
  for (const d of D) if (d.state === 'hold') { d.state = 'down'; d.t = 0; }
  let title, sub, good;
  if (kind === 'home' && G.tags) { title = `+${G.tags} POINT${G.tags > 1 ? 'S' : ''}`; sub = G.strug ? 'Dragged them over the line!' : 'Tagged and made it home.'; good = true; G.record.pts += G.tags; }
  else if (kind === 'home' && !G.crossed) { title = 'OUT'; sub = "You came back without crossing the white line."; good = false; }
  else if (kind === 'home') { title = 'NO POINT'; sub = 'Safe, but you tagged nobody.'; good = null; }
  else if (kind === 'time') { title = 'OUT'; sub = 'Ran out of time.'; good = false; }
  else { title = 'TACKLED'; sub = 'They held you before you reached the line.'; good = false; }
  if (good) G.record.won++; else if (good === false) G.record.lost++;
  if (good) { sfx.roar(); callout(title); kick(0.3, 4, [30, 40, 30]); } else { sfx.whistle(); kick(0.2, 0, 80); }
  G.result = { title, sub, good };
  $('rt').textContent = title; $('rs').textContent = sub; $('result').className = good ? 'good' : good === false ? 'bad' : '';
  $('rec').textContent = `Won ${G.record.won} · Lost ${G.record.lost} · Points ${G.record.pts}`;
  say('', 0);
}

// ------------------------------------------------------------------- loop --
let ath = null, last = performance.now(), clockT = 0;
const camPos = new THREE.Vector3(-4, 5, 0), camLook = new THREE.Vector3(3, 0, 0);
const STANCE = { drop: 0, width: 0.2, lean: -0.3, reach: 0.32, hy: 0.72 };
function step(dt) {
  G.t += dt;
  if (G.phase === 'ready') { if (G.t > 0.6) { G.phase = 'live'; G.t = 0; } }
  readStick();
  if (G.phase === 'live') {
    G.clock -= dt; if (G.clock <= 0) return endRaid('time');
    raider(dt); defence(dt);
    if (R.x < -0.05 && G.t > 1 && (G.crossed || R.x < -0.8)) { if (G.tags || G.crossed) return endRaid('home'); }
  } else if (G.phase === 'struggle') { struggle(dt); defence(dt); }
  else if (G.phase === 'ready' || G.phase === 'result') { defence(dt); R.vx *= 0.9; R.vz *= 0.9; R.x += R.vx * dt; R.z += R.vz * dt; }
  inp.dive = null; inp.tapAt = null; if (G.phase !== 'struggle') inp.heave = 0;
}
// ---------------------------------------------------------------- feel --
// Trauma shake (shake = trauma^2, capped, decays), FOV punch, phone haptics.
// Hit-stop slows only the game; camera, effects and HUD keep running at real speed.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FEEL = { trauma: 0, punch: 0, shakeT: 0 };
function kick(trauma, fov = 0, buzz = 0) {
  FEEL.trauma = Math.min(1, FEEL.trauma + (reduceMotion ? trauma * 0.3 : trauma));
  if (!reduceMotion) FEEL.punch = Math.min(10, FEEL.punch + fov);
  if (buzz && navigator.vibrate) try { navigator.vibrate(buzz); } catch (e) {}
}
function noise1(t, seed) { const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; }
function frame(now) {
  requestAnimationFrame(frame);
  // The first animation timestamp can predate setup of the embedded assets.
  const frameMs = Math.max(0, now - last); const rawDt = Math.min(0.05, frameMs / 1000); last = now;
  const real = rawDt * (LAB.slow || 1); clockT += real;
  let dt = real;
  if (G.stop > 0) { G.stop -= real; dt *= 0.06; } // hit-stop: only the game slows
  if (G.phase !== 'intro') { let left = dt; while (left > 1e-5) { const s = Math.min(left, 1 / 120); step(s); left -= s; } }
  if (ath) animate(dt);
  visuals(real);
  updateCamera(real);
  arena.update(real, clockT, G.phase === 'struggle' ? 1 : clamp(R.x / 5, 0, 0.8));
  setTension(G.phase === 'struggle' ? 1 : clamp(R.x / 5, 0, 0.8), real);
  pipe.render(scene, cam, frameMs);
  hud(real);
}

// --------------------------------------------------------------- animation --
// Grounded in how kabaddi players actually move (see reference notes):
// - defenders stay squared up to the raider, low, arms forward, and move by shuffling
//   sideways / backing off. They never turn their back or walk sideways on a forward clip.
// - the raider prowls low with small steps; he only turns and runs when he sprints home.
// - tags are a quick dab of the hand, dives and grabs are whole-body lunges with hands on him.
// Only the stance, run and flinch clips from the library are used; the rest is posed here.
var LAB_tagN = 0;
const _h = new THREE.Vector3(), _h2 = new THREE.Vector3();
const MAXTURN = 5.5; // rad/s: nobody whips round
function turnToward(e, want, dt, rate = MAXTURN) { const d = angDiff(e.ryaw, want); e.ryaw += clamp(d, -rate * dt, rate * dt); }
function kbMove(e, sp, toR) {
  if (e === R) {
    const a = R.act;
    if (G.phase === 'struggle') return { d: { clip: 'KB_raid_escape_reach__raider', speed: 1 } , keepHands: true };
    if (a && a.type === 'tag') return { d: { clip: a.toe ? 'KB_raid_toe_touch__raider' : 'KB_raid_hand_touch__raider', once: true, key: 'tag' + a.id, speed: 1.6, fade: 0.06 }, keepHands: true, keepPose: true };
    if (a && a.type === 'dive') return null; // procedural full-length dive stays
    if (G.phase === 'result' && G.result) return { d: G.result.good ? { clip: 'KB_cel_thigh_slap_roar', once: true, key: 'cel' } : G.result.title === 'TACKLED' ? { clip: 'KB_react_tackled', once: true, key: 'ko' } : { clip: 'KB_react_dejected', once: true, key: 'dj' } };
    if (sp > 4.3) return null; // sprint home
    const fwdSp = e.vx * Math.cos(e.ryaw) + e.vz * Math.sin(e.ryaw);
    if (LAB.mocap === true) {
      if (fwdSp > 2.2) return { d: { clip: 'MC_walk', speed: clamp(sp / 1.4, 0.8, 2.2) } };
      if (sp > 0.4) return { d: { clip: Math.abs(fwdSp) > sp * 0.7 ? 'MC_prowl' : 'MC_shuffle', speed: clamp(sp / (Math.abs(fwdSp) > sp * 0.7 ? 0.9 : 1.4), 0.7, 2.4) } };
      return { d: { clip: 'MC_stance', speed: 1 } };
    }
    if (sp < .3) return { d: { clip: 'raidReady' } };
    if (fwdSp > .7*sp) return { d: { clip: sp < 2 ? 'walk' : 'run', metresPerSecond: sp } };
    return { d: { clip: 'KB_idle_raider_prowl', speed: 1 } };
  }
  if (e.state === 'lunge') return { d: { clip: D.indexOf(e) % 2 ? 'KB_def_ankle_hold__corner' : 'KB_def_thigh_dive__defender', once: true, key: 'lg', speed: 1.5, fade: 0.08 } };
  if (e.state === 'down') return { d: { clip: 'KB_def_thigh_dive__defender', once: true, key: 'lg', speed: 1.5 } };
  if (e.state === 'hold') return { d: { clip: 'KB_def_waist_hold__defender', once: true, key: 'hd', speed: 1 } };
  if (e.hitT > 0) return { d: { clip: 'KB_raid_hand_touch__defender', once: true, key: 'hit', speed: 1.3, fade: 0.06 } };
  if (sp > 2.8 && (e.vx * Math.cos(toR) + e.vz * Math.sin(toR)) < -1) return null; // jog back
  if (sp > 0.5) return { d: { clip: LAB.mocap === true ? 'MC_shuffle' : 'KB_def_chain_shuffle__cover', speed: clamp(sp / 1.4, 0.7, 2) } };
  return { d: { clip: LAB.mocap === true ? 'MC_stance_def' : 'coverReady', t0: D.indexOf(e)*.13 } };
}
function animate(dt) {
  all.forEach((e, i) => {
    const sp = Math.hypot(e.vx, e.vz);
    const toR = Math.atan2(R.z - e.z, R.x - e.x);
    let d = { clip: 'Crouch_Idle_Loop', speed: 1 }, faceYaw = null, hl = null, hr = null, pitch = 0, y = 0, step = true, pitchRate = 10;
    if (e === R) {
      const a = R.act;
      if (G.phase === 'struggle') {
        turnToward(e, Math.PI, dt);
        d = { clip: 'Push_Loop', speed: 1.1 }; step = false; pitch = 0.15;
        hr = _h.set(G.strug.hand, 0.3, R.z + 0.2);
      } else if (a && a.type === 'tag') {
        // stay low, lean in, dab with the leading hand, snap back
        turnToward(e, Math.atan2(a.dz, a.dx), dt, 12);
        pitch = 0.3 * Math.sin(Math.PI * clamp(a.t / a.dur, 0, 1));
        if (a.target) {
          const k = clamp(a.t / T.tagHit, 0, 1), back = a.done ? clamp(1 - (a.t - T.tagHit) / 0.16, 0, 1) : k;
          const t = a.target; if (back > 0.03) hr = _h.set(lerp(R.x + a.dx * 0.35, t.x - a.dx * 0.18, back), lerp(1.0, 1.15, back), lerp(R.z + a.dz * 0.35, t.z - a.dz * 0.18, back));
        }
      } else if (a && a.type === 'dive') {
        // full-length dive, arms stretched for the line
        turnToward(e, Math.atan2(a.dz, a.dx), dt, 9);
        const k = clamp(a.t / a.dur, 0, 1); step = false; pitchRate = 14;
        pitch = 1.35 * Math.min(1, k * 2.2); y = -0.28 * Math.min(1, k * 2);
        hl = _h.set(R.x + a.dx * 1.6, 0.15, R.z + a.dz * 1.6 - 0.15); hr = _h2.set(R.x + a.dx * 1.6, 0.15, R.z + a.dz * 1.6 + 0.15);
      } else if (G.phase === 'result' && G.result) {
        step = false;
        d = G.result.good ? { clip: 'Yes', key: 'yes' } : G.result.title === 'TACKLED' ? { clip: 'Hit_Knockback', once: true, key: 'ko', speed: 1 } : { clip: 'Idle_Loop' };
      } else if (sp > 4.3) {
        // a real sprint: turn and run (only happens going home)
        turnToward(e, Math.atan2(e.vz, e.vx), dt, 9);
        d = { clip: 'Sprint_Loop', speed: clamp(sp / 6.3, 0.85, 1.3) }; step = false;
      } else {
        // prowl: face the defence, small quick steps in any direction
        turnToward(e, Math.atan2(centroid().z - R.z, centroid().x - R.x), dt);
        const fwdSp = e.vx * Math.cos(e.ryaw) + e.vz * Math.sin(e.ryaw);
        if (fwdSp > 1.6 && sp > 1.6) { d = { clip: 'Crouch_Fwd_Loop', speed: clamp(sp / 1.05, 1, 2.6) }; step = false; }
      }
    } else {
      const p = pairs[e.pair];
      if (e.state === 'lunge') {
        // explode low at his legs, arms out to wrap the thigh
        turnToward(e, toR, dt, 9); step = false; pitchRate = 12;
        pitch = 0.95; y = -0.12;
        hl = _h.set(R.x - 0.12, 0.55, R.z - 0.12); hr = _h2.set(R.x + 0.12, 0.6, R.z + 0.12);
      } else if (e.state === 'down') {
        // missed: sprawled on the mat, hands down, then back up
        step = false; pitchRate = 8;
        const k = e.t / T.stumble; pitch = k < 0.6 ? 1.3 : 1.3 * (1 - (k - 0.6) / 0.4); y = k < 0.6 ? -0.32 : -0.32 * (1 - (k - 0.6) / 0.4);
        const fx = Math.cos(e.ryaw), fz = Math.sin(e.ryaw);
        hl = _h.set(e.x + fx * 1.1 - fz * 0.25, 0.05, e.z + fz * 1.1 + fx * 0.25); hr = _h2.set(e.x + fx * 1.1 + fz * 0.25, 0.05, e.z + fz * 1.1 - fx * 0.25);
      } else if (e.state === 'hold') {
        // wrapped round him, low, leaning back away from the line
        turnToward(e, toR, dt, 9); step = false; pitch = 0.55;
        hl = _h.set(R.x - 0.1, 0.75, R.z - 0.13); hr = _h2.set(R.x + 0.1, 0.85, R.z + 0.13);
      } else if (e.hitT > 0) {
        turnToward(e, toR, dt); d = { clip: 'Hit_Chest', once: true, key: 'hit', speed: 1.2, fade: 0.08 }; step = false;
      } else if (sp > 2.8 && (e.vx * Math.cos(toR) + e.vz * Math.sin(toR)) < -1) {
        // getting back into position fast: turn and jog
        turnToward(e, Math.atan2(e.vz, e.vx), dt); d = { clip: 'Jog_Fwd_Loop', speed: clamp(sp / 3.4, 0.8, 1.3) }; step = false;
      } else {
        // squared up to the raider, crouched, shuffling
        turnToward(e, toR, dt);
        if (p.st === 'windup') { pitch = 0.18; y = -0.06; }
        // linked hands with the partner
        const q = p.m[0] === e ? p.m[1] : p.m[0];
        if (LAB.linkHands && (p.st === 'hold' || p.st === 'windup') && q.state === 'idle' && q.hitT <= 0 && e.hitT <= 0 && Math.hypot(q.x - e.x, q.z - e.z) < 2.0) {
          const mx = (e.x + q.x) / 2, mz = (e.z + q.z) / 2; const side = (q.z - e.z) * Math.cos(e.ryaw) - (q.x - e.x) * Math.sin(e.ryaw);
          (side > 0 ? (hr = _h2) : (hl = _h)).set(mx, 1.0, mz);
        }
      }
    }
    if (LAB.kb !== false) {
      // real kabaddi moves from the studio replace the borrowed clips; body lean and
      // hand placement now come from the move itself, so the procedural layer backs off
      const K = kbMove(e, sp, toR);
      if (K) { d = K.d; step = false; if (!K.keepPose) { pitch = 0; y = 0; } if (!K.keepHands) { hl = null; hr = null; } }
    }
    ath.play(i, d);
    ath.update(i, dt, { x: e.x, y, z: e.z, bodyYaw: e.ryaw, faceYaw, hl, hr, pitch: LAB.noPitch ? 0 : pitch, pitchRate, step: step && !LAB.noStep, stance: step && !LAB.noStep ? STANCE : null, vx: e.vx, vz: e.vz });
  });
  animateFaces(ath,dt,R,G.phase==='live' || G.phase==='struggle',G.phase==='struggle' ? G.strug : null,
    p=>G.phase==='result' && !!G.result && (p===R)===G.result.good);
}

// ----------------------------------------------------------------- visuals --
function visuals(dt) {
  const t = clockT;
  for (const e of all) {
    e.shadow.position.set(e.x, 0.008, e.z);
    let c = null, o = 0, s = 1;
    if (e === R) { c = G.phase === 'struggle' ? 0xff2a3a : 0xffffff; o = 0.85; s = 1.15; }
    else if (e.state === 'hold' || e.state === 'lunge') { c = 0xff2a3a; o = 1; s = 1.1; }
    else if (G.phase === 'live') {
      const p = pairs[e.pair];
      if (p.st === 'windup') { c = 0xff2a3a; o = 0.95; s = 1.25 + 0.25 * Math.sin(t * 40); }
      else if (e === inReach() && !R.act) { c = 0x5dff9a; o = 0.95; s = 0.95 + 0.08 * Math.sin(t * 12); }
      else if (e.tagged) { c = 0xffd23f; o = 0.9; s = 0.85; }
    }
    if (c !== null) e.ring.material.color.set(c);
    e.ring.material.opacity += (o - e.ring.material.opacity) * Math.min(1, dt * 14);
    e.ring.position.set(e.x, 0.015, e.z); e.ring.scale.setScalar(s);
  }
  if (burstT > 0) { burstT -= dt; const k = 1 - burstT / 0.32; burst.material.opacity = 1 - k * k; burst.scale.setScalar((0.6 + k * 1.4) * (burst.userData.big || 1)); } else burst.material.opacity = 0;
  if (ath) all.forEach((e, i) => {
    const p = e === R ? null : pairs[e.pair];
    let tint = 0;
    if (e.state === 'hold' || e.state === 'lunge') tint = 0.15;            // he is grabbing / jumping you
    else if (p && p.st === 'windup' && G.phase === 'live') tint = 0.12 + 0.1 * Math.sin(t * 30);
    else if (e.tagged) tint = 0;
    ath.list[i].tint = tint;
  });
  labels();
  const home = G.tags > 0 && (G.phase === 'live' || G.phase === 'struggle');
  midGlow.material.opacity = home ? 0.55 + 0.35 * Math.sin(t * 9) : 0;
  baulkGlow.material.opacity = G.phase === 'live' && !G.crossed ? 0.35 + 0.25 * Math.sin(t * 6) : 0;
  const f = G.phase === 'struggle' || pairs.some((p) => p.st === 'windup' || p.st === 'lunge') ? 1 : 0;
  G.focus += (f - G.focus) * Math.min(1, dt * (f ? 10 : 3));
  arena.setFocus(G.focus * 0.7);
  $('focus').style.opacity = (G.focus * 0.8).toFixed(2);
}

const tagEls = [];
function labels() {
  if (LAB.noLabels) { tagEls.forEach((el) => el.style.display = 'none'); return; }
  const want = [];
  if (G.phase === 'live' || G.phase === 'struggle') for (const d of D) {
    if (d.state === 'hold') want.push([d, '✊', 'red big']);
    else if (d.state === 'lunge' || (pairs[d.pair].st === 'windup' && G.phase === 'live')) want.push([d, '!', 'red big']);
    else if (d.tagged) want.push([d, '✋ TAGGED', 'yel']);
  }
  while (tagEls.length < want.length) { const el = document.createElement('div'); document.body.appendChild(el); tagEls.push(el); }
  tagEls.forEach((el, i) => {
    const w = want[i]; if (!w) { el.style.display = 'none'; return; }
    _sv.set(w[0].x, 1.95, w[0].z).project(cam);
    let sx = (_sv.x + 1) / 2 * innerWidth, sy = (1 - _sv.y) / 2 * innerHeight; const off = _sv.z > 1 || sx < 10 || sx > innerWidth - 10 || sy < 60 || sy > innerHeight - 10;
    el.className = 'tag ' + w[2] + (off ? ' edge' : '');
    el.textContent = off ? (sx < innerWidth / 2 ? '◀ ' : '') + w[1] + (sx >= innerWidth / 2 ? ' ▶' : '') : w[1];
    el.style.display = 'block'; el.style.left = clamp(sx, 50, innerWidth - 50) + 'px'; el.style.top = clamp(sy, 80, innerHeight - 120) + 'px';
  });
}

// ------------------------------------------------------------------ camera --
// Fixed direction. It slides with you and pushes in when it gets tense; it never rotates.
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3();
function updateCamera(dt) {
  const portrait = cam.aspect < 0.9;
  const tense = G.focus;
  const back = portrait ? 3.2 : 3.0, up = portrait ? 5.6 : 4.4, ahead = portrait ? 3.4 : 3.2;
  const fx = G.phase === 'intro' ? 0 : R.x, fz = G.phase === 'intro' ? 0 : R.z;
  _cp.set(fx - back + tense * 0.5, up - tense * 0.8, fz * (portrait ? 0.6 : 0.4));
  _cl.set(fx + ahead - tense * 0.6, 0, fz * (portrait ? 0.65 : 0.45));
  if (G.phase === 'intro') { _cp.set(-2.5, 4.5, 6); _cl.set(3.5, 0.3, 0); }
  const k = 1 - Math.exp(-dt * 6);
  camPos.lerp(_cp, k); camLook.lerp(_cl, k);
  cam.position.copy(camPos); cam.lookAt(camLook);
  if (LAB.camFix) { cam.position.set(...LAB.camFix.pos); cam.lookAt(...LAB.camFix.look); }
  FEEL.punch *= Math.exp(-dt / 0.2); if (FEEL.punch < 0.01) FEEL.punch = 0;
  const fov = (portrait ? 66 : 54) + FEEL.punch;
  if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  if (G.shake > 0) { FEEL.trauma = Math.min(1, FEEL.trauma + G.shake); G.shake = 0; } // old callers
  FEEL.trauma = Math.max(0, FEEL.trauma - 1.4 * dt); FEEL.shakeT += dt;
  if (FEEL.trauma > 0 && !LAB.camFix) {
    const sh = FEEL.trauma * FEEL.trauma, f = FEEL.shakeT * 32;
    cam.position.x += 0.22 * sh * noise1(f, 1); cam.position.y += 0.22 * sh * noise1(f, 2); cam.rotateZ(0.035 * sh * noise1(f, 3));
  }
}

// --------------------------------------------------------------------- HUD --
let sayT = 0;
function say(txt, dur) { $('msg').textContent = txt; $('msg').style.opacity = txt ? 1 : 0; sayT = dur; }
function callout(txt) { const el = $('call'); el.textContent = txt; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function hud(dt) {
  if (sayT > 0) { sayT -= dt; if (sayT <= 0) say('', 0); }
  $('clock').textContent = Math.max(0, Math.ceil(G.clock));
  $('tags').textContent = G.tags ? `${G.tags} tagged` : 'no tags yet';
  $('rec2').textContent = `Won ${G.record.won} · Lost ${G.record.lost}`;
  const live = G.phase === 'live', st = G.phase === 'struggle';
  const warn = live && pairs.some((p) => p.st === 'windup');
  $('warn').style.opacity = warn ? 1 : 0;
  if (G.phase === 'result' && G.t > 0.5) $('result').classList.remove('hide');
  if (st) { $('strug').classList.remove('hide'); $('sbar').style.width = clamp(100 - (G.strug.hand / 3) * 100, 0, 100) + '%'; $('stime').style.width = clamp(100 - G.strug.t / T.strugTime * 100, 0, 100) + '%'; }
  else $('strug').classList.add('hide');
}

// -------------------------------------------------------------------- boot --
window.__THREE_GAME_DIAGNOSTICS__ = { get renderer() { return renderer.info; }, get state() { return { phase: G.phase, render: pipe.stats(), trauma: FEEL.trauma, raider: { x: R.x, z: R.z }, tags: G.tags }; } };
const LAB = window.LAB = { FEEL, pipe, T, G, R, D, pairs, cam, inp, force: null, STANCE, newRaid, start };
requestAnimationFrame(frame);
(async () => {
  try { const asset = await loadAthlete(window.__ATHLETE__, [window.__MOVES__, window.__MOCAP__]); window.__MOCAP__ = null; window.__ATHLETE__ = null; window.__MOVES__ = null; ath = new Athletes(scene, LOOK, all, asset, { outline: !isTouch && LOOK === 'spike', slim: 0.88 }); pipe.castShadows(scene); LAB.ath = ath; }
  catch (e) { $('load').textContent = 'Could not load players: ' + e.message; console.error(e); return; }
  $('load').classList.add('hide'); $('goBtn').classList.remove('hide');
  newRaid(); G.phase = 'intro';
})();
