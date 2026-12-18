import { animateFaces } from './face.js';
import * as THREE from 'three';
import { C, SPEC, saveCfg, diffCfg, resetCfg, SQUADS, saveSquads, resetSquads } from './cfg.js';
import { Athletes, loadAthlete } from './athletes.js';
import { Arena, STYLES, COURT } from './arena.js';
import { createPipeline } from './render.js';
import { Game, clamp, lerp, angDiff } from './game.js';
import { initAudio, setTension, sfx, hush } from './audio.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

const canvas = $('c');
const pipe = createPipeline(canvas, { touch: isTouch });
const renderer = pipe.renderer;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
const cutCam = new THREE.PerspectiveCamera(38, 1.4, 0.05, 100);
function resize() {
  const w = innerWidth, h = innerHeight; pipe.resize(); cam.aspect = w / h; cam.updateProjectionMatrix();
  document.body.classList.toggle('portrait', h > w * 1.1);
}
addEventListener('resize', resize);

const game = new Game();
let styleKey = (location.hash || '').slice(1) || (() => { try { return localStorage.getItem('kb2.style'); } catch (e) { return null; } })() || 'pro';
if (!STYLES[styleKey]) styleKey = 'pro';
let arena = null, ath = null, fx = null, ASSET = null;
function makeAthletes() { if (ath) ath.dispose(); ath = ASSET ? new Athletes(scene, styleKey, game.players, ASSET, { outline: !isTouch }) : null; if (ath) pipe.castShadows(scene); }

function makeFx() {
  const g = new THREE.Group(); scene.add(g);
  const ringGeo = new THREE.RingGeometry(0.42, 0.52, 32); ringGeo.rotateX(-Math.PI / 2);
  const rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }), 20);
  rings.setColorAt(0, new THREE.Color()); rings.frustumCulled = false; rings.renderOrder = 2; g.add(rings);
  const linkGeo = new THREE.BoxGeometry(1, 0.02, 0.09); linkGeo.translate(0.5, 0, 0);
  const links = new THREE.InstancedMesh(linkGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), 12);
  links.setColorAt(0, new THREE.Color()); links.frustumCulled = false; links.renderOrder = 2; g.add(links);
  // soft blob shadows
  const sc = document.createElement('canvas'); sc.width = sc.height = 64; const sg = sc.getContext('2d');
  const grd = sg.createRadialGradient(32, 32, 2, 32, 32, 32); grd.addColorStop(0, 'rgba(0,0,0,.55)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); sg.fillStyle = grd; sg.fillRect(0, 0, 64, 64);
  const shGeo = new THREE.PlaneGeometry(1.1, 1.1); shGeo.rotateX(-Math.PI / 2);
  const shadows = new THREE.InstancedMesh(shGeo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }), 14);
  shadows.frustumCulled = false; shadows.renderOrder = 1; g.add(shadows);
  // line highlights: baulk (white) and bonus (yellow) on the defending half
  const lineMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const baulk = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 10).rotateX(-Math.PI / 2), lineMat(0xffffff)); baulk.position.y = 0.01; g.add(baulk);
  const bonus = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 10).rotateX(-Math.PI / 2), lineMat(0xffd23f)); bonus.position.y = 0.01; g.add(bonus);
  const mid = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 12).rotateX(-Math.PI / 2), lineMat(0x7dffb0)); mid.position.y = 0.012; g.add(mid);
  // team benches (sitting players need something to sit on)
  const bench = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 0.42, 0.5), new THREE.MeshLambertMaterial({ color: 0x3a3f52 }), 2);
  [-1, 1].forEach((sg, i) => { _m4.compose(_p3.set(sg * 4.0, 0.21, -7.86), _q.identity(), _s3.set(1, 1, 1)); bench.setMatrixAt(i, _m4); }); g.add(bench);
  const cursor = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.34, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, depthWrite: false })); cursor.position.y = 0.02; g.add(cursor);
  return { g, rings, links, shadows, baulk, bonus, mid, cursor, dispose() { scene.remove(g); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); } };
}

function setStyle(k) {
  styleKey = k; try { localStorage.setItem('kb2.style', k); } catch (e) {}
  if (arena) arena.dispose(); if (fx) fx.dispose();
  arena = new Arena(scene, k, pipe); makeAthletes(); fx = makeFx();
  document.body.className = 's-' + (k === 'pro' ? 'prime' : k); // Pro shares the broadcast HUD
  document.querySelectorAll('.st').forEach((e) => e.classList.toggle('on', e.dataset.k === k));
  const sel = $('devStyle'); if (sel) sel.value = k;
}

const keys = new Set(); let pressed = new Set();
const mouse = { dx: 0, dy: 0, locked: false, down: 0 };
let lastInputTouch = isTouch;
addEventListener('keydown', (e) => {
  if (e.code === 'F5' || e.code === 'Backquote') { e.preventDefault(); toggleDev(); return; }
  if ($('dev') && !$('dev').classList.contains('hide') && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code); lastInputTouch = false; initAudio();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyV') toggleCam();
  if (e.code === 'KeyG') cycleStyle();
}, { capture: true });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  initAudio(); lastInputTouch = false;
  if (game.userRaiding() && !mouse.locked && canvas.requestPointerLock && !document.pointerLockElement) { try { const pr = canvas.requestPointerLock(); if (pr && pr.catch) pr.catch(() => {}); } catch (er) {} }
  mouse.down |= 1 << e.button;
  if (game.userDefending() && e.button === 0) {
    // clicking another group takes control of it instead of surrounding
    const c = screenPlayer(e.clientX, e.clientY, (p) => p.team === game.defTeam && p.chain && game.chains.indexOf(p.chain) !== game.userChain, 40);
    if (c) { pickReq = game.chains.indexOf(c.chain); return; }
  }
  pressed.add(e.button === 2 ? 'Mouse2' : 'Mouse0');
});
addEventListener('mouseup', (e) => { mouse.down &= ~(1 << e.button); });
addEventListener('mousemove', (e) => {
  if (!isTouch && e.target === canvas) { mouse.cx = e.clientX; mouse.cy = e.clientY; mouse.mt = performance.now(); }
  if (document.pointerLockElement === canvas || (mouse.down & 1 && !isTouch)) { mouse.dx += e.movementX; mouse.dy += e.movementY; }
});
document.addEventListener('pointerlockchange', () => { mouse.locked = document.pointerLockElement === canvas; });

// touch: dynamic stick on the left half, look-drag on the right half, buttons
const tch = { stick: null, sx: 0, sy: 0, mx: 0, my: 0, look: null, lx: 0, ly: 0, ldx: 0, ldy: 0, lastLook: -9, run: false, st: 0, ox: 0, oy: 0 };
function onTouchStart(e) {
  initAudio(); lastInputTouch = true;
  for (const t of e.changedTouches) {
    if (t.target.tagName === 'BUTTON' || t.target.closest && t.target.closest('.ov,#dev,#tbtn')) continue;
    const stickSide = ctrlMode === 'swipe' ? tch.stick === null : ctrlMode === 'tilt' ? false : t.clientX < innerWidth * 0.45 && tch.stick === null;
    if (stickSide) { tch.stick = t.identifier; tch.sx = tch.ox = t.clientX; tch.sy = tch.oy = t.clientY; tch.st = performance.now(); tch.moved = 0; tch.mx = tch.my = 0; const s = $('stick'); s.style.display = 'block'; s.style.left = (t.clientX - 60) + 'px'; s.style.top = (t.clientY - 60) + 'px'; }
    else if (tch.look === null) { tch.look = t.identifier; tch.lx = t.clientX; tch.ly = t.clientY; tch.tap = { x: t.clientX, y: t.clientY, t: performance.now(), moved: 0 }; }
  }
}
function onTouchMove(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === tch.stick) {
      let dx = t.clientX - tch.sx, dy = t.clientY - tch.sy; const l = Math.hypot(dx, dy), m = 50;
      tch.moved = Math.max(tch.moved, Math.hypot(t.clientX - tch.ox, t.clientY - tch.oy));
      if (l > m) { if (ctrlMode === 'swipe') { tch.sx += dx * (1 - m / l); tch.sy += dy * (1 - m / l); const s = $('stick'); s.style.left = (tch.sx - 60) + 'px'; s.style.top = (tch.sy - 60) + 'px'; } dx *= m / l; dy *= m / l; }
      tch.mx = dx / m; tch.my = dy / m; $('stick').firstChild.style.transform = `translate(${dx}px,${dy}px)`;
    } else if (t.identifier === tch.look) { if (tch.tap) tch.tap.moved += Math.abs(t.clientX - tch.lx) + Math.abs(t.clientY - tch.ly); tch.ldx += t.clientX - tch.lx; tch.ldy += t.clientY - tch.ly; tch.lx = t.clientX; tch.ly = t.clientY; tch.lastLook = performance.now() / 1000; }
  }
  if (!(e.target.closest && e.target.closest('.ov,#dev'))) e.preventDefault();
}
function onTouchEnd(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === tch.stick) {
      const dur = performance.now() - tch.st, dx = t.clientX - tch.ox, dy = t.clientY - tch.oy;
      if (ctrlMode === 'swipe') {
        if (tch.moved < 14 && dur < 300) tapAction(t.clientX, t.clientY);
        else if (dur < 230 && Math.hypot(dx, dy) > 45) flickReq = { dx, dy };
      }
      tch.stick = null; tch.mx = tch.my = 0; $('stick').style.display = 'none'; $('stick').firstChild.style.transform = '';
    }
    if (t.identifier === tch.look) { tch.look = null; if (tch.tap && tch.tap.moved < 14 && performance.now() - tch.tap.t < 350) tapAction(tch.tap.x, tch.tap.y); tch.tap = null; }
  }
}
addEventListener('touchstart', onTouchStart, { passive: false });
addEventListener('touchmove', onTouchMove, { passive: false });
addEventListener('touchend', onTouchEnd); addEventListener('touchcancel', onTouchEnd);
for (const [id, code] of [['b1', 'T1'], ['b2', 'T2'], ['b3', 'T3']]) {
  $(id).addEventListener('touchstart', (e) => { e.preventDefault(); initAudio(); lastInputTouch = true; pressed.add(code); keys.add(code); }, { passive: false });
  $(id).addEventListener('touchend', (e) => { e.preventDefault(); keys.delete(code); }, { passive: false });
  $(id).addEventListener('mousedown', () => { pressed.add(code); });
}

// Three ways to play on a phone (see the research notes): joystick + buttons
// (default, fastest in studies), one thumb (drag to move, tap a player to act),
// and tilt (lean the phone to move, tap to act). Tilt needs motion sensors,
// which some in-app browsers block, so it checks and falls back.
let ctrlMode = (() => { try { return localStorage.getItem('kb2.ctrl') || 'pad'; } catch (e) { return 'pad'; } })();
const tilt = { on: false, b0: null, g0: null, mx: 0, my: 0, got: false };
function onOrient(e) {
  if (e.beta == null) return;
  tilt.got = true;
  const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  let lr = e.gamma, fb = e.beta;
  if (ang === 90) { lr = e.beta; fb = -e.gamma; } else if (ang === -90 || ang === 270) { lr = -e.beta; fb = e.gamma; }
  if (tilt.b0 == null) { tilt.b0 = fb; tilt.g0 = lr; }
  const dz = (v) => { const a = Math.abs(v); return a < 4 ? 0 : Math.sign(v) * Math.min(1, (a - 4) / 16); };
  tilt.mx = dz(lr - tilt.g0); tilt.my = dz(tilt.b0 - fb);
}
async function setCtrl(m, fromUser) {
  ctrlMode = m; try { localStorage.setItem('kb2.ctrl', m); } catch (e) {}
  document.querySelectorAll('.cm').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
  document.body.classList.toggle('c-swipe', m === 'swipe'); document.body.classList.toggle('c-tilt', m === 'tilt');
  $('ctrlNote').textContent = { pad: 'Left thumb: drag to run. Right thumb: drag to look, big buttons to act.', swipe: 'One thumb: drag anywhere to run. Tap a defender to tag him. Flick down to duck. Defending: tap a group to take it, flick at the raider to surround.', tilt: 'Lean the phone to run (it remembers how you hold it when you pick this). Buttons to act.' }[m];
  if (m === 'tilt') {
    tilt.b0 = tilt.g0 = null; tilt.got = false;
    try { if (fromUser && window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) { const s = await DeviceOrientationEvent.requestPermission(); if (s !== 'granted') throw 0; } } catch (e) { tiltFail(); return; }
    if (!tilt.on) { addEventListener('deviceorientation', onOrient); tilt.on = true; }
    setTimeout(() => { if (ctrlMode === 'tilt' && !tilt.got) tiltFail(); }, 1500);
  }
}
function tiltFail() {
  setCtrl('pad');
  $('ctrlNote').textContent = "Tilt isn't available here: this browser blocks the motion sensor (the Claude app does this). Open the game in Safari or Chrome to use tilt. Switched back to joystick + buttons.";
}
function buildCtrlPick() {
  for (const el of document.querySelectorAll('.ctrlPick')) {
    el.innerHTML = (isTouch ? '' : '<div class="pcnote">🖱 PC: raid with the mouse to look, click to tag, right-click for a foot tag, Space to duck. Defend by pointing where your group should go, click to surround, right-click to grab.</div>') +
      '<div class="cms">' + [['pad', '🕹', 'Joystick + buttons'], ['swipe', '👆', 'One thumb'], ['tilt', '📱', 'Tilt phone']].map(([k, i, l]) => `<button class="cm" data-m="${k}"><span>${i}</span>${l}</button>`).join('') + '</div>';
  }
  document.querySelectorAll('.cm').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); setCtrl(b.dataset.m, true); sfx.click(); }));
  setCtrl(ctrlMode === 'tilt' ? 'pad' : ctrlMode); // tilt has to be re-enabled by a tap (browser permission rules)
}
// Tap on a player on screen (one-thumb mode, also works in the other modes while defending)
function screenPlayer(x, y, filter, maxPx = 70) {
  let best = null, bd = maxPx;
  for (const p of game.players) {
    if (p.out || p.state === 'bench' || !filter(p)) continue;
    for (const hy of [0.3, 0.9, 1.5]) {
      _v.set(p.x, hy, p.z).project(cam); if (_v.z > 1) continue;
      const sx = (_v.x + 1) / 2 * innerWidth, sy = (1 - _v.y) / 2 * innerHeight, d = Math.hypot(sx - x, sy - y);
      if (d < bd) { bd = d; best = p; }
    }
  }
  return best;
}
let tagReq = null, flickReq = null;
function tapAction(x, y) {
  if (game.userRaiding()) {
    if (game.phase === 'struggle') { pressed.add('T1'); return; }
    const d = screenPlayer(x, y, (p) => p.team === game.defTeam);
    if (d) tagReq = d;
  } else if (game.userDefending()) {
    if (game.phase === 'struggle') { pressed.add('T1'); return; }
    const r = game.raider;
    if (r && screenPlayer(x, y, (p) => p === r, 55)) { pressed.add('T2'); return; }
    tapPick(x, y);
  }
}

let forced = null; // test hook
let pickReq = null;
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3();
function tapPick(x, y) {
  if (!game.userDefending()) return;
  ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), cam);
  if (!ray.ray.intersectPlane(ground, _hit)) return;
  let best = -1, bd = 2.2;
  game.chains.forEach((c, i) => { for (const p of c.members) { if (p.out) continue; const d = Math.hypot(p.x - _hit.x, p.z - _hit.z); if (d < bd) { bd = d; best = i; } } });
  if (best >= 0) pickReq = best;
}
function readInput(dt) {
  const k = (c) => keys.has(c), p = (c) => pressed.has(c);
  let mx = 0, my = 0; // screen-space: x right, y forward
  if (k('KeyW') || k('ArrowUp')) my += 1; if (k('KeyS') || k('ArrowDown')) my -= 1;
  if (k('KeyD') || k('ArrowRight')) mx += 1; if (k('KeyA') || k('ArrowLeft')) mx -= 1;
  if (tch.stick !== null) { mx = tch.mx; my = -tch.my; }
  else if (ctrlMode === 'tilt' && tilt.got && lastInputTouch) { mx = tilt.mx; my = tilt.my; }
  let lookX = mouse.dx * C.lookSens, lookY = mouse.dy * C.lookSens; mouse.dx = mouse.dy = 0;
  lookX += tch.ldx * C.touchSens; lookY += tch.ldy * C.touchSens; tch.ldx = tch.ldy = 0;
  let a1 = p('KeyJ') || p('Mouse0') || p('T1') || p('Enter'), a2 = p('KeyK') || p('Mouse2') || p('T2'), a3 = p('Space') || p('KeyL') || p('T3') || p('KeyE') || p('Tab');
  let sprint = k('ShiftLeft') || k('ShiftRight') || (tch.stick !== null && Math.hypot(tch.mx, tch.my) > 0.85);
  // gamepad
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g) : null;
  if (gp) {
    const dz = (v) => Math.abs(v) < 0.15 ? 0 : v;
    if (Math.abs(gp.axes[0]) > 0.15 || Math.abs(gp.axes[1]) > 0.15) { mx = dz(gp.axes[0]); my = -dz(gp.axes[1]); lastInputTouch = false; }
    lookX += dz(gp.axes[2] || 0) * C.padSens * dt; lookY += dz(gp.axes[3] || 0) * C.padSens * dt;
    const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
    const pb = gpPrev; const edge = (i) => b(i) && !pb[i];
    a1 = a1 || edge(0); a2 = a2 || edge(1); a3 = a3 || edge(2) || edge(3); sprint = sprint || b(7) || b(5);
    if (edge(9)) togglePause(); if (edge(8)) toggleCam();
    gpPrev = gp.buttons.map((x) => x.pressed);
  }
  const mash = (a1 ? 1 : 0) + (a2 ? 1 : 0) + (a3 ? 1 : 0);
  if (flickReq) {
    // one-thumb gestures: flick down = duck under (raiding), flick toward the raider = surround (defending)
    if (game.userRaiding()) { if (flickReq.dy > Math.abs(flickReq.dx) * 0.8) a3 = true; }
    else a1 = true;
    flickReq = null;
  }
  const out = { mx, my, lookX, lookY, a1, a2, a3, sprint, mash, pick: pickReq, tagAt: tagReq };
  pickReq = null; tagReq = null;
  // PC defence: your group follows the mouse pointer on the court
  mouse.target = null;
  if (game.userDefending() && !lastInputTouch && mouse.mt && performance.now() - mouse.mt < 4000 && !mx && !my && !document.pointerLockElement) {
    ray.setFromCamera(new THREE.Vector2(mouse.cx / innerWidth * 2 - 1, -(mouse.cy / innerHeight) * 2 + 1), cam);
    const c = game.chains[game.userChain];
    if (c && ray.ray.intersectPlane(ground, _hit)) {
      const al = c.members.filter((p) => !p.out);
      if (al.length) {
        const gx = al.reduce((a, p) => a + p.x, 0) / al.length, gz = al.reduce((a, p) => a + p.z, 0) / al.length;
        const dx = _hit.x - gx, dz = _hit.z - gz, l = Math.hypot(dx, dz);
        mouse.target = { x: _hit.x, z: _hit.z };
        if (l > 0.35) { const m = Math.min(1, (l - 0.35) / 1.2); out.mx = dx / l * m; out.mz = dz / l * m; out.world = true; }
      }
    }
  }
  if (forced) Object.assign(out, forced, { a1: forced.a1 || a1, a2: forced.a2 || a2, a3: forced.a3 || a3, mash: (forced.mash || 0) + mash });
  pressed = new Set();
  if (forced) { forced.a1 = forced.a2 = forced.a3 = false; forced.mash = 0; }
  return out;
}
let gpPrev = [];

const camS = { yaw: 0, pitch: C.pitchDef, mode: 'raid', defMode: 'end', pos: new THREE.Vector3(-12, 6, 0), look: new THREE.Vector3(), fov: 70, orbit: 0, shake: 0 };
function toggleCam() { camS.defMode = camS.defMode === 'end' ? 'chain' : 'end'; flash(camS.defMode === 'end' ? 'Defence cam: END LINE' : 'Defence cam: CHAIN'); }
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();
function camFovFor(base) { const a = cam.aspect; return a >= 1.3 ? base : base * clamp(1.3 / a, 1, 1.65); }

let camFix = null;
function updateCamera(dt, inp) {
  const r = game.raider;
  let desired = _v, look = _w, fov = 60, stiff = 6;
  const portrait = cam.aspect < 0.85;
  if (game.phase === 'menu' || game.auto && game.phase !== 'end') {
    camS.orbit += dt * 0.08;
    const fx = r ? r.x * 0.5 : 0, R = portrait ? 1.5 : 1;
    desired.set(fx + Math.cos(camS.orbit) * 13 * R, 6.5 * R, Math.sin(camS.orbit) * 11 * R); look.set(fx, 0.6, 0); fov = 50; stiff = 3;
  } else if (game.userRaiding() && r && ['pre', 'raid', 'struggle', 'post'].includes(game.phase)) {
    // RAID: low and tight behind your raider, like a third-person shooter. You see what he sees.
    if (game.phase !== 'post') {
      camS.yaw += inp.lookX; camS.pitch = clamp(camS.pitch - inp.lookY, -0.75, 0.35);
      if (lastInputTouch && performance.now() / 1000 - tch.lastLook > 0.9 && game.phase === 'raid' && C.autoYaw > 0) {
        // phones: drift the view toward the nearest defenders so you aren't fighting the camera
        let sx = 0, sz = 0, sw = 0;
        for (const d of game.alive(game.defTeam)) { if (d.state === 'bench') continue; const dd = Math.hypot(d.x - r.x, d.z - r.z); const w = 1 / (0.5 + dd * dd); sx += d.x * w; sz += d.z * w; sw += w; }
        const ahead = game.sideSign(game.raiding) > 0 ? 0 : Math.PI;
        let want = ahead;
        if (sw > 0) want = ahead + clamp(angDiff(ahead, Math.atan2(sz / sw - r.z, sx / sw - r.x)), -0.35, 0.35);
        camS.yaw += angDiff(camS.yaw, want) * Math.min(1, dt * C.autoYaw * 1.5);
      }
    }
    if (game.phase === 'pre') camS.yaw += angDiff(camS.yaw, game.sideSign(game.raiding) > 0 ? 0 : Math.PI) * Math.min(1, dt * 4);
    const strug = game.phase === 'struggle';
    let dist = strug ? C.struggleDist : C.camDist, h = strug ? C.camHeight + 0.9 : C.camHeight;
    let sh = strug ? C.camShoulder * 0.4 : C.camShoulder;
    if (portrait) { dist *= 1.45; h += 1.0; sh = 0; }
    const pitch = strug ? Math.min(camS.pitch, -0.42) : camS.pitch - (portrait ? 0.2 : 0);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fx = Math.cos(camS.yaw) * cp, fz = Math.sin(camS.yaw) * cp;
    const rx = -Math.sin(camS.yaw), rz = Math.cos(camS.yaw);
    desired.set(r.x - fx * dist + rx * sh, h - sp * dist, r.z - fz * dist + rz * sh);
    desired.y = Math.max(0.35, desired.y);
    look.set(r.x + fx * 6 + rx * sh, h + sp * 6, r.z + fz * 6 + rz * sh);
    if (portrait && !strug) {
      // upright phone: no sky. Look down the court so your raider sits low and the defence fills the middle
      const yf = Math.cos(camS.yaw), yz = Math.sin(camS.yaw), lift = clamp(camS.pitch + 0.12, -0.5, 0.5);
      desired.set(r.x - yf * 2.3, 5.0 - lift * 2.5, r.z - yz * 2.3);
      look.set(r.x + yf * 3.6, 0.0 + lift * 2.5, r.z + yz * 3.6);
    }
    fov = portrait ? 58 : camFovFor(C.camFov); stiff = C.camLag;
  } else if (r) {
    // DEFENCE: high above and behind your own end, like a coach's board. You see the whole shape.
    const uc = game.chains[game.userChain];
    let cx = r.x, cz = r.z;
    if (uc) { const al = uc.members.filter((p) => !p.out); if (al.length) { cx = al.reduce((s, p) => s + p.x, 0) / al.length; cz = al.reduce((s, p) => s + p.z, 0) / al.length; } }
    const s = -game.sideSign(game.defTeam);
    if (camS.defMode === 'end') {
      const lx = cx + clamp((r.x - cx) * 0.35, -2.6, 2.6), lz = lerp(cz, r.z, 0.5) * 0.7;
      const H = portrait ? C.endHeight * 2.0 : C.endHeight * 1.75, B = portrait ? 3.4 : 3.6;
      desired.set(lx + s * B, H, lz * 0.85); look.set(lx - s * 0.6, 0, lz);
      fov = portrait ? 64 : C.endFov; stiff = 4;
    } else {
      const dx = r.x - cx, dz = r.z - cz, l = Math.hypot(dx, dz) || 1;
      desired.set(cx - dx / l * C.chainCamDist, 2.4, cz - dz / l * C.chainCamDist);
      look.set(r.x, 0.8, r.z); fov = portrait ? 80 : camFovFor(62); stiff = 6;
    }
  }
  if (camFix) { desired.copy(camFix.pos); look.copy(camFix.look); fov = camFix.fov || 40; stiff = 1000; }
  const k = 1 - Math.exp(-stiff * dt);
  cam.position.lerp(desired, k); camS.look.lerp(look, Math.min(1, k * 1.4));
  if (game.userRaiding() && game.phase !== 'post') camS.look.copy(look); // no look lag behind your own mouse
  camS.fov += (fov - camS.fov) * Math.min(1, dt * 6);
  if (Math.abs(cam.fov - camS.fov) > 0.01) { cam.fov = camS.fov; cam.updateProjectionMatrix(); }
  cam.lookAt(camS.look);
  if (camS.shake > 0 && C.shake > 0) { camS.shake -= dt; const s = camS.shake * C.shake * 0.15; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; }
}

// world-space move vector from screen-space stick, relative to the camera
function worldMove(inp) {
  cam.getWorldDirection(_u); _u.y = 0; if (_u.lengthSq() < 1e-6) _u.set(1, 0, 0); _u.normalize();
  if (game.userRaiding()) _u.set(Math.cos(camS.yaw), 0, Math.sin(camS.yaw));
  const rx = -_u.z, rz = _u.x;
  return { mx: _u.x * inp.my + rx * inp.mx, mz: _u.z * inp.my + rz * inp.mx };
}

// replays were removed: they took control away from the player
const replay = { on: false };
function stopReplay() {}
function mark() {}

const drama = { focus: 0, focusT: 0, stop: 0, cut: 0, cutKind: '', cutP: { x: 0, z: 0, yaw: 0 }, tension: 0 };
function bigMoment(kind, x, z, yaw = 0, focusFor = 0.8) {
  drama.focusT = Math.max(drama.focusT, focusFor);
  if (C.cutins && !game.auto && cam.aspect > 0.85 && innerHeight > 520) { drama.cut = C.cutinDur; drama.cutKind = kind; drama.cutP = { x, z, yaw }; $('cutl').textContent = cutLabel(kind); }
}
function cutLabel(k) {
  const m = { touch: ['TAG', 'TAG CAM', 'TAG'], hold: ['TACKLE', 'TACKLE CAM', 'TACKLE'], line: ['HOME', 'LINE CAM', 'HOME'], close: ['SURROUND', 'SKY CAM', 'SURROUND'], dubki: ['DUCK', 'DUCK CAM', 'DUCK'] }[k] || ['', '', ''];
  return m[styleKey === 'spike' ? 0 : styleKey === 'prime' || styleKey === 'pro' ? 1 : 2];
}
const CALLS = { spike: { touch: ['TAGGED!!'], toe: ['FOOT TAG!!'], bonus: ['YELLOW LINE +1'], ankle: ['ANKLE HOLD!!'], down: ['BROUGHT DOWN!!'], free: ['BROKE FREE!!'], thigh: ['GRABBED!!'], chain: ['SURROUNDED!!'], block: ['STOPPED!!'], dubki: ['DUCKED UNDER!'], line: ['MADE IT HOME!!'], super: ['SUPER TACKLE!!'], dash: ['PUSHED OUT!!'], allout: ['ALL OUT!!'], escape: ['ESCAPED!'], dod: ['MUST SCORE'] } };
let lastCall = { k: '', t: 0 };
function callout(key, sub, color) {
  if (!C.callouts) return;
  if (lastCall.k === key && performance.now() - lastCall.t < 900) return; lastCall = { k: key, t: performance.now() };
  const c = CALLS.spike[key] || [key, ''];
  const el = document.createElement('div'); el.className = 'co';
  let main = c[0], small = sub || '';
  if (styleKey !== 'spike') main = main.replace(/!+/g, '');
  el.innerHTML = main + (small ? `<small>${small}</small>` : '');
  if (color && styleKey === 'spike') el.style.textShadow = `5px 5px 0 ${color},8px 8px 0 #111`;
  const box = $('call'); box.innerHTML = ''; box.prepend(el);
  setTimeout(() => el.remove(), 1300);
}
let bannerT = 0;
function showBanner(t, s = '', dur = 0) {
  if (game.auto && game.phase !== 'end') return; $('banner').innerHTML = `<div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ''}`; bannerT = dur; }
function hideBanner() { $('banner').innerHTML = ''; bannerT = 0; }
function flash(msg) { showBanner('', msg, 1.2); }

function handleEvents() {
  const ev = game.events; game.events = [];
  const user = !game.auto;
  for (const e of ev) {
    switch (e.type) {
      case 'raidStart': {
        const r = e.raider; const team = game.teams[r.team];
        if (game.userRaiding()) { camS.yaw = 0; camS.pitch = C.pitchDef; }
        const tags = [e.doOrDie ? 'MUST SCORE' : '', e.superOn ? 'TACKLE HIM = +2' : '', e.bonusLive ? 'YELLOW LINE = +1' : ''].filter(Boolean).join(' · ');
        if (user) showBanner(game.userRaiding() ? 'YOUR RAID' : 'DEFEND!', `#${r.num} ${r.name} · ${team.short} · RAID ${game.raidNo}${tags ? ' · ' + tags : ''}`, 1.5);
        if (e.doOrDie) { sfx.beat(); callout('dod'); }
        break;
      }
      case 'go': sfx.whistle(); break;
      case 'touch': {
        sfx.touch(); drama.stop = C.hitStop; callout(e.kind === 'toe' ? 'toe' : 'touch', `${game.touchedList.length} point${game.touchedList.length > 1 ? 's' : ''}`);
        bigMoment('touch', e.x, e.z, e.p.yaw, 0.5); mark(1, e.x, e.z); camS.shake = 0.15; break;
      }
      case 'bonus': sfx.slap(); callout('bonus', '+1', '#ffd23f'); mark(1, e.p.x, e.p.z); break;
      case 'reach': if (e.kind === 'toe') sfx.slap(); break;
      case 'dubki': sfx.dubki(); break;
      case 'under': callout('dubki', 'under the chain'); bigMoment('dubki', game.raider.x, game.raider.z, game.raider.yaw, 0.5); break;
      case 'close': sfx.close(); hush(0.3); drama.focusT = Math.max(drama.focusT, C.closeDur + 0.1); if (game.userDefending() || game.userRaiding()) bigMoment('close', game.raider.x, game.raider.z, 0, C.closeDur); break;
      case 'chainMiss': if (e.duck) callout('dubki', 'slipped the chain'); else if (user) flash('Chain missed!'); break;
      case 'breakThrough': if (user) flash('Broke through the chain!'); break;
      case 'lunge': if (e.kind === 'dive') sfx.slap(); break;
      case 'miss': break;
      case 'tooFar': if (game.userDefending()) flash('Too far, get closer'); break;
      case 'switch': {
        sfx.click();
        const c = game.chains[game.userChain]; if (c && game.userDefending()) { const z = c.members.reduce((a, p) => a + p.z, 0) / c.members.length; chainFlash = { t: 1.2, txt: (e.manual ? 'You took the ' : 'You now control the ') + (z < -1.5 ? 'LEFT' : z > 1.5 ? 'RIGHT' : 'MIDDLE') + ' group' }; }
        break;
      }
      case 'hold': {
        sfx.bigDrum(); drama.stop = C.hitStop * 1.5; camS.shake = 0.3;
        const lab = e.label.toLowerCase();
        callout(lab.startsWith('surr') ? 'chain' : lab.startsWith('ankle') ? 'ankle' : lab.startsWith('grab') ? 'thigh' : lab.startsWith('brought') ? 'down' : 'block', e.holders.map((h) => '#' + h.num).join(' + '));
        bigMoment('hold', e.x, e.z, 0, 1.2); mark(2, e.x, e.z); break;
      }
      case 'pile': sfx.drum(); break;
      case 'breakFree': sfx.bigDrum(); callout('free'); bigMoment('dubki', e.p.x, e.p.z, e.p.yaw, 0.6); camS.shake = 0.25; break;
      case 'tornFree': sfx.slap(); break;
      case 'shove': sfx.slap(); camS.shake = 0.2; break;
      case 'bump': if (e.v > 3) { sfx.drum(); camS.shake = 0.15; } break;
      case 'fall': sfx.drum(); if (e.p === game.raider) camS.shake = 0.3; break;
      case 'dash': sfx.bigDrum(); callout('dash'); mark(2, game.raider.x, game.raider.z); break;
      case 'lineReach': sfx.bigDrum(); callout('line'); bigMoment('line', e.x, e.z, 0, 0.8); mark(3, e.x, e.z); break;
      case 'raidEnd': raidEnd(e); break;
      case 'half': sfx.buzzer(); showEnd(true); break;
      case 'end': sfx.buzzer(); showEnd(false); break;
    }
  }
}

function raidEnd(res) {
  const T = game.teams, r = res.raider, t = r.team;
  sfx.whistle();
  let title = '', sub = '';
  const who = `#${r.num} ${r.name}`;
  if (res.kind === 'success') { title = `+${res.pts[t]} ${T[t].short}`; sub = `${who} · ${res.touched.length} tag${res.touched.length !== 1 ? 's' : ''}${res.bonus ? ' + yellow line' : ''}`; if (res.why) callout('line'); else if (res.touched.length) callout('escape', `+${res.pts[t]}`); sfx.roar(); }
  else if (res.kind === 'empty') { title = res.bonus ? `+1 ${T[t].short}` : 'EMPTY RAID'; sub = res.bonus ? 'Yellow line point' : `${who} back safe, no points · ${T[t].empty === C.doOrDie ? 'next raid MUST score' : T[t].empty + ' empty in a row'}`; }
  else if (res.kind === 'tackle') { title = res.superTackle ? `SUPER TACKLE +2 ${T[1 - t].short}` : `TACKLED · +1 ${T[1 - t].short}`; sub = `${res.why} ${who} is out`; if (res.superTackle) callout('super', '+2'); sfx.roar(); }
  else { title = `RAIDER OUT · +1 ${T[1 - t].short}`; sub = `${res.why} ${who}`; }
  if (res.allOut >= 0) { callout('allout', `+${C.allOutPts} ${T[1 - res.allOut].short}`); sub += ` · ALL OUT +${C.allOutPts}`; }
  showBanner(title, sub, 1.6);
  game.holdPost = false;
}

const mini = $('mini').getContext('2d');
const tagEls = [];
let hudT = 0, chainFlash = { t: 0, txt: '' };
let tut = (() => { try { return JSON.parse(localStorage.getItem('kb2.tut')) || { raid: 0, def: 0 }; } catch (e) { return { raid: 0, def: 0 }; } })();
let tutRaid = -1;
const KEYS = { a1: ['Click / J', 'Click'], a2: ['R-click / K', 'R-click'], a3: ['Space', 'Space'] };
function hud(dt) {
  $('hud').style.display = game.auto && !$('menu').classList.contains('hide') ? 'none' : 'block';
  hudT += dt; if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) hideBanner(); }
  const T = game.teams;
  if (hudT > 0.1) {
    hudT = 0;
    for (const t of [0, 1]) {
      $('s' + t).textContent = T[t].score; $('n' + t).textContent = T[t].short;
      $('t' + t).style.background = T[t].color;
      const al = game.players.filter((p) => p.team === t);
      $('d' + t).innerHTML = al.map((p) => `<i class="${p.out ? 'o' : ''}"></i>`).join('');
    }
    const c = Math.ceil(game.clock), m = Math.floor(c / 60), s = c % 60;
    $('clk').textContent = `${m}:${String(s).padStart(2, '0')}`; $('hf').textContent = game.half === 1 ? '1ST HALF' : '2ND HALF';
    const raiding = ['pre', 'raid', 'struggle'].includes(game.phase);
    $('rc').style.visibility = raiding ? 'visible' : 'hidden';
    $('rno').textContent = `RAID ${game.raidNo} · ${T[game.raiding].short}`;
    $('rsec').textContent = Math.max(0, Math.ceil(game.raidClock));
    $('rsec').className = 'chip' + (game.raidClock < 6 ? ' red' : '');
    const chips = [];
    if (game.doOrDie) chips.push('<span class="chip red">MUST SCORE</span>');
    if (game.superOn) chips.push('<span class="chip yel">3 LEFT: TACKLE = +2</span>');
    if (game.bonusLive) chips.push(`<span class="chip ${game.bonus ? 'grn' : 'yel'}">YELLOW LINE${game.bonus ? ' ✓' : ' = +1'}</span>`);
    if (game.raider && raiding && !game.crossedBaulk) chips.push(`<span class="chip">CROSS WHITE LINE</span>`);
    if (game.touchedList && game.touchedList.length) chips.push(`<span class="chip red">${game.touchedList.length} TAGGED</span>`);
    $('chips').innerHTML = chips.join(' ');
  }
  $('cbar').style.transform = `scaleX(${clamp(game.raidClock / C.raidTime, 0, 1)})`;
  // struggle meter
  const S = game.strug;
  $('strug').classList.toggle('hide', !(S && game.phase === 'struggle'));
  if (S) {
    const tot = S.startLeft || (S.startLeft = Math.max(0.5, S.reachLeft || 2));
    $('sbar').style.width = (clamp(1 - (S.reachLeft || tot) / tot, 0, 1) * 100) + '%';
    $('slab').textContent = S.label.toUpperCase();
    $('smash').innerHTML = game.userRaiding() ? `Tap <b>${lastInputTouch ? 'PUSH' : 'J / click'}</b> fast to drag them back to the middle line!` : game.userDefending() ? `Tap <b>${lastInputTouch ? 'HOLD' : 'J / click'}</b> fast to hold him down!` : '';
  }
  // minimap
  drawMini();
  // tags: raider name + touched defenders
  const want = [];
  const r = game.raider;
  if (r && !game.auto && ['pre', 'raid', 'struggle'].includes(game.phase) && !replay.on) {
    if (!game.userRaiding()) want.push([r, `#${r.num} ${r.name.split(' ')[0]}`, 'r']);
    for (const d of game.touchedList || []) want.push([d, 'TAGGED', 'r']);
    if (game.userDefending()) { const c = game.chains[game.userChain]; if (c) { const al = c.members.filter((p) => !p.out); if (al.length) want.push([{ x: al.reduce((a, p) => a + p.x, 0) / al.length, z: al.reduce((a, p) => a + p.z, 0) / al.length }, 'YOU', 'you']); } }
  }
  while (tagEls.length < want.length) { const el = document.createElement('div'); el.className = 'tag'; $('tags').appendChild(el); tagEls.push(el); }
  tagEls.forEach((el, i) => {
    const w = want[i]; if (!w) { el.style.display = 'none'; return; }
    _v.set(w[0].x, 2.05, w[0].z).project(cam);
    if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) { el.style.display = 'none'; return; }
    el.style.display = 'block'; el.textContent = w[1]; el.className = 'tag ' + w[2];
    el.style.left = ((_v.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - _v.y) / 2 * innerHeight) + 'px';
  });
  // context actions + tutorial tips
  const live = ['raid', 'struggle'].includes(game.phase) && !game.auto && !replay.on;
  const o = live ? game.options() : {};
  if (game.phase === 'pre' && tutRaid !== game.raidNo && !game.auto) {
    tutRaid = game.raidNo; const k = game.userRaiding() ? 'raid' : 'def'; tut[k]++; try { localStorage.setItem('kb2.tut', JSON.stringify(tut)); } catch (e) {}
  }
  const learning = game.userRaiding() ? tut.raid <= 3 : tut.def <= 3;
  const tip = $('tip');
  chainFlash.t -= dt;
  let tipTxt = '';
  if (live && o.tip && game.phase !== 'struggle' && (learning || o.now)) tipTxt = o.now && !game.userRaiding() ? o.tip : o.tip;
  if (chainFlash.t > 0 && game.userDefending() && !o.now) tipTxt = chainFlash.txt;
  tip.textContent = tipTxt; tip.style.opacity = tipTxt ? 1 : 0; tip.classList.toggle('now', !!o.now);
  const tv = isTouch || lastInputTouch;
  $('acts').style.display = live && !tv ? 'flex' : 'none';
  ['a1', 'a2', 'a3'].forEach((k, i) => {
    const el = $('ac' + (i + 1)), a = o[k];
    if (!a) { el.style.display = 'none'; return; }
    el.style.display = ''; el.querySelector('kbd').textContent = KEYS[k][0]; el.querySelector('b').textContent = (a.i ? a.i + ' ' : '') + a.l;
    el.classList.toggle('off', !a.ok); el.classList.toggle('hot', !!a.hot && a.ok);
  });
  // touch buttons: labels and states follow what you can do right now
  $('touch').classList.toggle('hide', !tv || game.phase === 'menu' || game.auto);
  $('btns').classList.toggle('hide', ctrlMode === 'swipe' && game.phase !== 'struggle');
  if (tv) {
    const raid = game.userRaiding();
    const def = { a1: raid ? '✋ TAG' : '⭕ SURROUND', a2: raid ? '🦶 FOOT TAG' : '🤚 GRAB', a3: raid ? '⤵ DUCK UNDER' : '🔁 NEXT GROUP' };
    ['a1', 'a2', 'a3'].forEach((k, i) => {
      const b = $('b' + (i + 1)), a = o[k];
      const h = a ? `<i>${a.i || ''}</i>${a.l.replace(/ #\d+/, '').replace('FOOT OVER YELLOW +1', 'YELLOW LINE +1')}` : def[k]; if (b._h !== h) { b.innerHTML = h; b._h = h; }
      b.classList.toggle('off', !!a && !a.ok); b.classList.toggle('hot', !!a && !!a.hot && a.ok);
      b.style.display = game.phase === 'struggle' && i > 0 ? 'none' : '';
    });
  }
  // cut-in frame
  $('cut').classList.toggle('hide', !(drama.cut > 0));
  // focus overlay
  $('focus').style.opacity = (drama.focus * (styleKey === 'neon' ? 0.8 : 1)).toFixed(3);
}
function drawMini() {
  const g = mini, W = 300, H = 232, sx = W / 15, sz = H / 13;
  const X = (x) => (x + 7.5) * sx, Z = (z) => (z + 6.5) * sz;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#ffffff14'; g.fillRect(X(-6.5), Z(-5), 13 * sx, 10 * sz);
  g.strokeStyle = '#fff6'; g.lineWidth = 2; g.strokeRect(X(-6.5), Z(-5), 13 * sx, 10 * sz);
  g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(X(0), Z(-5)); g.lineTo(X(0), Z(5)); g.stroke();
  g.lineWidth = 1.5; g.strokeStyle = '#fff6';
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 3.75), Z(-5)); g.lineTo(X(s * 3.75), Z(5)); g.stroke(); }
  g.strokeStyle = '#ffd23f88'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 4.75), Z(-5)); g.lineTo(X(s * 4.75), Z(5)); g.stroke(); }
  // chains
  game.chains.forEach((c, ci) => {
    for (let i = 0; i + 1 < c.members.length; i++) {
      const a = c.members[i], b = c.members[i + 1]; if (a.out || b.out) continue;
      g.strokeStyle = c.closing > 0 ? '#ff3040' : c.broken > 0 ? '#fff3' : (game.userDefending() && ci === game.userChain ? '#ffd23f' : '#fffa');
      g.lineWidth = 5; g.beginPath(); g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(b.x), Z(b.z)); g.stroke();
    }
  });
  for (const p of game.players) {
    if (p.out) continue;
    g.fillStyle = p.team === 0 ? game.teams[0].color : game.teams[1].color;
    const rr = p === game.raider ? 9 : 7;
    g.beginPath(); g.arc(X(p.x), Z(p.z), rr, 0, 7); g.fill();
    if (p === game.raider) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); }
    if (p.touched) { g.strokeStyle = '#ff3040'; g.lineWidth = 3; g.stroke(); }
  }
  if (game.userRaiding() && game.raider) {
    // view cone
    const r = game.raider; g.fillStyle = '#ffffff22'; g.beginPath(); g.moveTo(X(r.x), Z(r.z));
    g.arc(X(r.x), Z(r.z), 60, camS.yaw - 0.6, camS.yaw + 0.6); g.closePath(); g.fill();
  }
}

// Maps what each player is doing in the rules engine to a motion clip, then lets
// the IK layer put hands and feet on the exact contact point. The physics says
// where the feet are and how far the body leans over them; hands that hold go
// to the bone they hold.
const V3 = () => new THREE.Vector3();
const _h1 = V3(), _h2 = V3(), _f1 = V3(), _g1 = V3(), _g2 = V3();
function locoClip(p, sp, ready, forward) {
  if (sp < 0.3) return { clip: ready ? (p === game.raider ? 'raidReady' : 'coverReady') : 'idle', t0: p.id*.13 % 1 };
  if (forward && sp < 4.6) return { clip: sp < 2 ? 'walk' : 'run', metresPerSecond: sp };
  if (ready && sp < 2.6) return { clip: 'Crouch_Fwd_Loop', speed: clamp(sp / 1.05, 0.7, 2.4) };
  if (sp < 4.6) return { clip: 'Jog_Fwd_Loop', speed: clamp(sp / 3.4, 0.6, 1.5) };
  return { clip: 'Sprint_Loop', speed: clamp(sp / 6.3, 0.75, 1.35) };
}
// Stand the skeleton on the physics feet and tip it toward the centre of mass:
// the part of the lean that is balance being lost shows in full, the lean a
// runner chooses is mostly in the clip already.
const _pose = { x: 0, z: 0, tilt: { x: 0, z: 0 } };
function bodyPose(p) {
  _pose.x = p.x; _pose.z = p.z; _pose.tilt.x = _pose.tilt.z = 0;
  if (p.mode !== 'stand' || p.bx == null) return _pose;
  let lx = p.x - p.bx - 0.7 * p.ix, lz = p.z - p.bz - 0.7 * p.iz;
  const l = Math.hypot(lx, lz), max = 0.75 * p.hc;
  if (l > max) { lx *= max / l; lz *= max / l; }
  _pose.x = p.x - lx; _pose.z = p.z - lz; _pose.tilt.x = lx / p.hc; _pose.tilt.z = lz / p.hc;
  return _pose;
}
// Where a holder's left and right hands go on the body part he holds.
function gripHands(p, g, ri) {
  const r = g.b, side = Math.atan2(r.z - p.z, r.x - p.x), sx = -Math.sin(side) * 0.13, sz = Math.cos(side) * 0.13;
  if (g.part === 'ankle') {
    ath.bonePos(ri, 'foot_l', _g1); ath.bonePos(ri, 'foot_r', _g2);
    const near = _g1.distanceToSquared(_h1.set(p.x, 0, p.z)) < _g2.distanceToSquared(_h1) ? _g1 : _g2;
    _h1.copy(near).add(_f1.set(sx * 0.5, 0.06, sz * 0.5)); _h2.copy(near).add(_f1.set(-sx * 0.5, 0.1, -sz * 0.5));
  } else if (g.part === 'thigh') {
    for (const [s, out] of [['l', _h1], ['r', _h2]]) { ath.bonePos(ri, 'thigh_' + s, _g1); ath.bonePos(ri, 'calf_' + s, _g2); out.copy(_g1).lerp(_g2, 0.55); }
  } else {
    ath.bonePos(ri, g.part === 'torso' ? 'spine_03' : 'pelvis', _g1);
    _h1.copy(_g1).add(_f1.set(sx, 0, sz)); _h2.copy(_g1).add(_f1.set(-sx, 0, -sz));
  }
  return [_h1, _h2];
}
function driveAthletes(dt) {
  if (!ath) return;
  const r = game.raider, S = game.strug, ph = game.phase;
  const live = ['pre', 'raid', 'struggle'].includes(ph);
  const holds = new Map();
  for (const g of game.phys.grips) if (g.on && g.part !== 'hand') holds.set(g.a, g);
  game.players.forEach((p, i) => {
    const a = p.anim, sp = Math.hypot(p.vx, p.vz);
    p.hitT = Math.max(0, (p.hitT || 0) - dt);
    let d = null, bodyYaw = p.yaw, faceYaw = null, hl = null, hr = null, fr = null, y = 0, com = null;
    const pose = bodyPose(p);
    let px = pose.x, pz = pose.z, tilt = pose.tilt;
    const ready = live && ((p === r && ph !== 'pre') || (p.team === game.defTeam && p.state !== 'bench'));
    const hold = holds.get(p);
    if (p.state === 'bench') { d = { clip: 'Sitting_Idle_Loop' }; bodyYaw = p.yaw; }
    else if (hold && r) {
      // hands on him: on the mat for a dive or ankle hold, braced and leaning back otherwise
      bodyYaw = Math.atan2(r.z - p.z, r.x - p.x);
      d = p.mode === 'stand' ? { clip: 'Push_Loop', speed: 0.6 + 0.3 * clamp(hold.load / 600, 0, 2) } : { clip: 'Slide_Loop', fade: 0.12 };
      if (p.mode === 'stand') com = p;
      [hl, hr] = gripHands(p, hold, game.players.indexOf(r));
    } else if (p.mode !== 'stand' && p.state === 'dive') {
      d = { clip: 'Slide_Loop', fade: 0.1 }; bodyYaw = Math.atan2(p.vz, p.vx) || p.yaw;
    } else if (p.mode !== 'stand' || p.down > 0) {
      // fell: the clip goes down backwards, so face away from the fall
      const fx = p.fallX ?? -Math.cos(p.yaw), fz = p.fallZ ?? -Math.sin(p.yaw);
      d = { clip: 'Death01', once: true, key: 'fall' + (p.fallKey || 0), speed: 1.6, fade: 0.1 };
      bodyYaw = Math.atan2(-fz, -fx); px = p.x - fx * 0.5; pz = p.z - fz * 0.5; tilt = null;
    }
    else if (p === r && p.act) {
      const A = p.act, k = A.t / A.dur;
      bodyYaw = A.yaw ?? p.yaw;
      if (A.type === 'dubki') { d = { clip: 'Roll', once: true, key: A, speed: 1.05 / A.dur, t0: 0.05, fade: 0.08 }; bodyYaw = Math.atan2(A.dz, A.dx); }
      else if (A.type === 'hand') {
        d = { clip: 'Punch_Jab', once: true, key: A, speed: 0.9 / A.dur, fade: 0.06 };
        const bell = Math.sin(Math.PI * clamp(k * 1.2, 0, 1));
        if (A.tgt && bell > 0.05) { const t = A.tgt; _h2.set(t.x - Math.cos(bodyYaw) * 0.18, 1.12, t.z - Math.sin(bodyYaw) * 0.18); hr = _h1.set(lerp(p.x, _h2.x, bell), lerp(1.2, _h2.y, bell), lerp(p.z, _h2.z, bell)); }
        else if (a.hr) hr = _h1.set(a.hrx, a.hry, a.hrz);
      } else if (A.type === 'toe') {
        d = { clip: 'Crouch_Idle_Loop', fade: 0.08 };
        const bell = Math.sin(Math.PI * clamp(k * 1.2, 0, 1));
        if (A.tgt && bell > 0.05) { const t = A.tgt; fr = _f1.set(lerp(p.x, t.x - Math.cos(bodyYaw) * 0.15, bell), 0.12 + 0.2 * bell, lerp(p.z, t.z - Math.sin(bodyYaw) * 0.15, bell)); }
        else if (a.fk) fr = _f1.set(a.fkx, a.fky, a.fkz);
      }
    } else if (S && p === r && ph === 'struggle') {
      const s = game.sideSign(game.raiding);
      bodyYaw = s > 0 ? Math.PI : 0;
      d = { clip: 'Push_Loop', speed: 0.8 + 0.4 * clamp(S.push || 0.5, 0, 2) };
      if (p.mode === 'stand') com = p;
      const ext = clamp(1.4 - (S.reachLeft || 1), 0.5, 1.4);
      hr = _h1.set(p.x - s * ext, 0.25, p.z + 0.2);
    } else if (p.state === 'dive' || p.state === 'ankle') {
      if (r) bodyYaw = Math.atan2(r.z - p.z, r.x - p.x);
      d = { clip: p.state === 'dive' ? 'Sword_Dash' : 'Slide_Start', once: true, key: p.state + (p.t | 0), speed: 1.4, fade: 0.06 };
      if (r && Math.hypot(r.x - p.x, r.z - p.z) < 1.4) { hl = _h1.set(r.bx, 0.25, r.bz - 0.1); hr = _h2.set(r.bx, 0.3, r.bz + 0.1); }
    } else if (p.state === 'dash') {
      if (r) bodyYaw = Math.atan2(r.z - p.z, r.x - p.x);
      d = { clip: 'Shield_Dash', once: true, key: 'dash', speed: 1.3, fade: 0.06 };
      // both palms on his chest for the shove
      if (r && Math.hypot(r.x - p.x, r.z - p.z) < 1.2) { ath.bonePos(game.players.indexOf(r), 'spine_03', _g1); hl = _h1.copy(_g1).add(_f1.set(0, 0, -0.14)); hr = _h2.copy(_g1).add(_f1.set(0, 0, 0.14)); }
    } else if (p.hitT > 0) d = { clip: 'Hit_Chest', once: true, key: 'hit', speed: 1.3, fade: 0.05 };
    else if (ph === 'post' && game.result && p.team === (game.result.kind === 'success' ? game.raiding : game.defTeam) && (game.result.pts[p.team] || 0) > 0 && !p.out) d = { clip: 'Yes', key: 'post' };
    else {
      // locomotion: body follows the run, the chest keeps facing the raider / your look
      d = locoClip(p, sp, ready, Math.abs(angDiff(p.yaw, Math.atan2(p.vz, p.vx))) < .9);
      if (sp > 0.3) {
        const mv = Math.atan2(p.vz, p.vx), off = angDiff(p.yaw, mv);
        if (Math.abs(off) > 2.0) { bodyYaw = p.yaw; d.speed = -Math.abs(d.speed) * 0.9; } // backpedal
        else if (Math.abs(off) > 0.9 && ready) { bodyYaw = p.yaw + clamp(off, -0.9, 0.9); faceYaw = p.yaw; } // shuffle sideways
        else { bodyYaw = mv; faceYaw = p.yaw; }
      }
      if (!ready && p.team !== game.defTeam && game.raider !== p && live) d = { clip: 'idle', t0: (i*.13)%1 };
      // linked hands in a chain
      if (a.hl) hl = _h1.set(a.hlx, a.hly + 0.08, a.hlz);
      if (a.hr) hr = _h2.set(a.hrx, a.hry + 0.08, a.hrz);
    }
    if (p.state === 'bench') { y = 0; }
    p.bodyYaw = bodyYaw;
    if (p.touched && p.hitT > 0.4) ath.flash(i);
    ath.play(i, d);
    ath.update(i, dt, { x: px, y, z: pz, bodyYaw, faceYaw, hl, hr, fr, tilt, com });
  });
  animateFaces(ath,dt,r,live,ph==='struggle' ? S : null,
    p=>ph==='post' && (game.result?.pts[p.team] || 0)>0);
}

const col = new THREE.Color(), _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s3 = new THREE.Vector3(), _p3 = new THREE.Vector3();
function applyChainHands() {
  if (!['pre', 'raid'].includes(game.phase)) return;
  for (const c of game.chains) {
    if (c.broken > 0) continue;
    for (let i = 0; i + 1 < c.members.length; i++) {
      const a = c.members[i], b = c.members[i + 1];
      if (!game.phys.gripBetween(a, b)) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = 0.98 - 0.28 * (a.anim.crouch + b.anim.crouch) / 2;
      for (const [p, q] of [[a, b], [b, a]]) {
        const rx = -Math.sin(p.yaw), rz = Math.cos(p.yaw);
        const right = (q.x - p.x) * rx + (q.z - p.z) * rz > 0;
        if (right) { p.anim.hr = 1; p.anim.hrx = mx; p.anim.hry = my; p.anim.hrz = mz; } else { p.anim.hl = 1; p.anim.hlx = mx; p.anim.hly = my; p.anim.hlz = mz; }
      }
    }
  }
}
function updateFx(t) {
  const F = fx; let n = 0;
  const ring = (x, z, c, s = 1) => { if (n >= 20) return; _m4.compose(_p3.set(x, 0.015, z), _q.identity(), _s3.set(s, 1, s)); F.rings.setMatrixAt(n, _m4); F.rings.setColorAt(n, col.set(c)); n++; };
  const r = game.raider; const live = ['pre', 'raid', 'struggle'].includes(game.phase) && !replay.on;
  if (live && r) {
    ring(r.x, r.z, game.userRaiding() ? 0xffffff : 0xff3040, 1.1);
    if (game.userDefending()) { const uc = game.chains[game.userChain]; if (uc) for (const p of uc.members) if (!p.out) { ring(p.x, p.z, 0xffd23f, 1.05 + 0.08 * Math.sin(t * 8)); ring(p.x, p.z, 0xffd23f, 0.8); } }
    for (const d of game.touchedList) ring(d.x, d.z, 0xff3040, 0.8);
    if (game.userRaiding() && game.phase === 'raid' && !r.act) { const tg = game.aimTarget(r, C.aimCone * Math.PI / 180, C.toeReach + 0.3); if (tg) ring(tg.x, tg.z, 0x7dffb0, 0.75 + 0.08 * Math.sin(t * 12)); }
  }
  for (let i = n; i < 20; i++) { _m4.makeScale(0, 0, 0); F.rings.setMatrixAt(i, _m4); }
  F.rings.instanceMatrix.needsUpdate = true; if (F.rings.instanceColor) F.rings.instanceColor.needsUpdate = true;
  // links on the mat
  let k = 0;
  if (live) for (const [ci, c] of game.chains.entries()) {
    for (let i = 0; i + 1 < c.members.length; i++) {
      const a = c.members[i], b = c.members[i + 1];
      if (!game.phys.gripBetween(a, b)) continue;
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      _q.setFromAxisAngle(_u.set(0, 1, 0), -Math.atan2(b.z - a.z, b.x - a.x));
      const mine = game.userDefending() && ci === game.userChain;
      _m4.compose(_p3.set(a.x, 0.02, a.z), _q, _s3.set(d, 1, c.closing > 0 ? 2.4 : mine ? 2.4 : 0.8)); F.links.setMatrixAt(k, _m4);
      F.links.setColorAt(k, col.set(c.closing > 0 ? 0xff3040 : mine ? 0xffd23f : (styleKey === 'neon' ? 0x3ff5ff : 0xffffff)));
      k++;
    }
  }
  for (let i = k; i < 12; i++) { _m4.makeScale(0, 0, 0); F.links.setMatrixAt(i, _m4); }
  F.links.instanceMatrix.needsUpdate = true; if (F.links.instanceColor) F.links.instanceColor.needsUpdate = true;
  // shadows
  game.players.forEach((p, i) => { const a = p.anim; _m4.compose(_p3.set(a.x, 0.008, a.z), _q.identity(), _s3.set(1, 1, 1)); F.shadows.setMatrixAt(i, _m4); });
  F.shadows.instanceMatrix.needsUpdate = true;
  F.cursor.material.opacity = mouse.target && live ? 0.8 : 0; if (mouse.target) F.cursor.position.set(mouse.target.x, 0.02, mouse.target.z);
  // line glows
  const s = game.raider ? game.sideSign(game.raiding) : 1;
  F.baulk.position.x = s * COURT.baulk; F.bonus.position.x = s * COURT.bonus;
  F.baulk.material.opacity = live && !game.crossedBaulk ? 0.35 + 0.25 * Math.sin(t * 6) : 0;
  F.bonus.material.opacity = live && game.bonusLive && !game.bonus ? 0.3 + 0.2 * Math.sin(t * 5) : 0;
  const homeward = live && r && (game.touchedList.length > 0 || game.bonus || game.phase === 'struggle');
  F.mid.material.opacity = homeward ? 0.45 + 0.3 * Math.sin(t * 9) : 0;
}

function renderCut() {
  if (drama.cut <= 0 || !game.raider) return;
  const w = innerWidth, h = innerHeight;
  const small = h < 520;
  const pw = Math.round(w * (small ? 0.26 : 0.3)), ph = Math.round(pw / 1.5);
  const px = w - pw - 14, py = small ? 58 : h - ph - (isTouch ? 230 : 90);
  const el = $('cut'); el.style.left = px + 'px'; el.style.top = py + 'px'; el.style.width = pw + 'px'; el.style.height = ph + 'px';
  const r = game.raider, P = drama.cutP, k = drama.cutKind;
  const s = game.sideSign(game.raiding);
  const tt = 1 - drama.cut / C.cutinDur;
  if (k === 'touch' || k === 'dubki') { const a = P.yaw + Math.PI / 2 + tt * 0.4; cutCam.position.set(P.x + Math.cos(a) * 2.0, 0.75, P.z + Math.sin(a) * 2.0); cutCam.lookAt(P.x, 0.65, P.z); cutCam.fov = 36; }
  else if (k === 'hold') { cutCam.position.set(r.x - s * 1.2 + 0.2, 3.6 - tt * 0.6, r.z + 1.6); cutCam.lookAt(r.x, 0.3, r.z); cutCam.fov = 42; }
  else if (k === 'line') { cutCam.position.set(0.05 * s, 0.35, r.z + 2.6); cutCam.lookAt(0, 0.3, r.z); cutCam.fov = 40; }
  else { cutCam.position.set(r.x - s * 0.5, 7, r.z + 0.01); cutCam.lookAt(r.x, 0, r.z); cutCam.fov = 50; }
  cutCam.aspect = pw / ph; cutCam.updateProjectionMatrix();
  renderer.setScissorTest(true);
  const y = h - py - ph;
  renderer.setScissor(px, y, pw, ph); renderer.setViewport(px, y, pw, ph);
  renderer.render(scene, cutCam);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, w, h);
}

let last = performance.now(), clockT = 0, fpsAcc = 0, fpsN = 0, fpsShow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  // The first animation timestamp can predate setup of the embedded assets.
  const frameMs = Math.max(0, now - last);
  let dt = Math.min(0.05, frameMs / 1000); last = now; clockT += dt;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { fpsShow = fpsN / fpsAcc; const rs = pipe.stats(); $('fps').textContent = `${Math.round(fpsShow)} fps · ${rs.dpr.toFixed(2)}x · ${rs.tier}`; fpsAcc = 0; fpsN = 0; }
  const inp = readInput(dt);
  // hit-stop: a tiny freeze on contact, never long enough to steal control
  let ts = 1; if (drama.stop > 0) { drama.stop -= dt; ts = C.hitStopScale; }
  const paused = game.phase === 'paused';
  if (!paused) {
    {
      const w = inp.world ? { mx: inp.mx, mz: inp.mz } : worldMove(inp);
      const ginp = { ...inp, mx: w.mx, mz: w.mz, faceYaw: game.userRaiding() ? camS.yaw : null };
      let left = dt * ts; let first = true;
      while (left > 1e-5) { const step = Math.min(left, 1 / 60); game.update(step, first ? ginp : { ...ginp, a1: false, a2: false, a3: false, mash: 0 }); first = false; left -= step; }
      applyChainHands();
      driveAthletes(dt);
    }
    handleEvents();
  }
  // drama values
  drama.focusT = Math.max(0, drama.focusT - dt); drama.cut = Math.max(0, drama.cut - dt);
  const S = game.strug;
  let focusTarget = drama.focusT > 0 ? 1 : 0;
  if (S && game.phase === 'struggle' && (S.reachLeft || 9) < 1.2) focusTarget = 1;
  drama.focus += (focusTarget * C.focus - drama.focus) * Math.min(1, dt * (focusTarget ? 10 : 3));
  arena.setFocus(drama.focus * (styleKey === 'prime' || styleKey === 'pro' ? 0.75 : 0.9));
  const r = game.raider;
  drama.tension = 0;
  if (r && ['raid', 'struggle'].includes(game.phase)) drama.tension = clamp(0.2 + game.depth(r.x) / 8 + (game.touchedList.length ? 0.3 : 0) + (game.phase === 'struggle' ? 0.4 : 0) + (game.raidClock < 6 ? 0.2 : 0), 0, 1);
  arena.update(dt, clockT, drama.tension); setTension(drama.tension, dt);
  updateFx(clockT);
  updateCamera(dt, inp);
  pipe.render(scene, cam, frameMs);
  renderCut();
  hud(dt);
}

function buildStylePick() {
  $('stylePick').innerHTML = Object.entries(STYLES).map(([k, s]) => `<button class="st" data-k="${k}"><h3>${s.name}</h3><div>${s.tag}</div></button>`).join('');
  document.querySelectorAll('.st').forEach((e) => e.addEventListener('click', () => { setStyle(e.dataset.k); sfx.click(); }));
}
function cycleStyle() { const ks = Object.keys(STYLES); setStyle(ks[(ks.indexOf(styleKey) + 1) % ks.length]); flash('Style: ' + STYLES[styleKey].name); }
function play() {
  initAudio();
  $('menu').classList.add('hide');
  game.auto = false; game.startMatch(); makeAthletes();
}
let prevPhase = null;
function togglePause() {
  if (game.phase === 'menu' || game.phase === 'end' || game.phase === 'half') return;
  if (game.phase === 'paused') { game.phase = prevPhase; $('pause').classList.add('hide'); }
  else { prevPhase = game.phase; game.phase = 'paused'; $('pause').classList.remove('hide'); $('pinfo').textContent = `${game.teams[0].short} ${game.teams[0].score} – ${game.teams[1].score} ${game.teams[1].short}`; if (document.exitPointerLock) document.exitPointerLock(); }
}
function showEnd(half) {
  const T = game.teams;
  $('endt').textContent = half ? 'HALF TIME' : (T[0].score > T[1].score ? 'YOU WIN!' : T[0].score < T[1].score ? 'FULL TIME' : 'DRAW');
  $('ends').textContent = `${T[0].name} ${T[0].score} – ${T[1].score} ${T[1].name}`;
  const best = [...game.players].sort((a, b) => b.pts - a.pts)[0];
  const tk = [...game.players].sort((a, b) => b.tkls - a.tkls)[0];
  $('endstats').innerHTML = `Raid points ${T[0].raidPts}–${T[1].raidPts} · Tackles ${T[0].tackles}–${T[1].tackles} · All outs ${T[0].allOuts}–${T[1].allOuts}<br>Top raider: #${best.num} ${best.name} (${best.pts}) · Top defender: #${tk.num} ${tk.name} (${tk.tkls} holds)`;
  $('endbtn').textContent = half ? 'SECOND HALF' : 'MAIN MENU';
  $('endov').classList.remove('hide'); if (document.exitPointerLock) document.exitPointerLock();
}
$('endbtn').onclick = () => {
  $('endov').classList.add('hide');
  if (game.phase === 'half') game.secondHalf(); else toMenu();
};
function toMenu() {
  $('pause').classList.add('hide'); $('endov').classList.add('hide'); $('menu').classList.remove('hide');
  game.newMatch(); makeAthletes();
  game.auto = true; game.raiding = 0; game.beginRaid(); game.phase = 'pre';
}
$('play').onclick = play;
$('resume').onclick = togglePause; $('quit').onclick = toMenu;
$('howBtn').onclick = () => $('how').classList.toggle('hide');
$('sqBtn').onclick = () => { const s = $('squads'); s.classList.toggle('hide'); s.innerHTML = squadsTable(false); };
$('bcam').onclick = toggleCam; $('bsty').onclick = cycleStyle; $('bpause').onclick = togglePause; $('bdev').onclick = toggleDev;
function squadsTable() {
  return SQUADS.map((sq) => `<h3 style="margin:10px 0 4px;color:${sq.color}">${sq.name}</h3><table style="margin:auto;font-size:12px;border-collapse:collapse"><tr style="opacity:.7"><td>#</td><td style="text-align:left">Player</td><td>Role</td><td>SPD</td><td>STR</td><td>AGI</td><td>RAID</td><td>TKL</td><td>STA</td></tr>${sq.players.map((p) => `<tr><td>${p.num}</td><td style="text-align:left;padding-right:10px">${p.n}</td><td style="padding-right:8px">${p.role}</td><td>${p.spd}</td><td>${p.str}</td><td>${p.agi}</td><td>${p.raid}</td><td>${p.tkl}</td><td>${p.stam}</td></tr>`).join('')}</table>`).join('') + '<p style="font-size:12px">Edit ratings in dev mode (F5 → Squads). STR sets body mass and TKL grip strength for the contact physics; SPD, AGI, RAID and STA set speed, footwork, reach and fatigue.</p>';
}

function toggleDev() {
  const d = $('dev');
  if (d.classList.contains('hide')) { buildDev(); d.classList.remove('hide'); if (document.exitPointerLock) document.exitPointerLock(); }
  else d.classList.add('hide');
}
function buildDev() {
  const d = $('dev'); const changed = diffCfg();
  let h = `<h2>Dev mode <span><button id="dvClose">✕</button></span></h2>
  <div>Style <select id="devStyle">${Object.entries(STYLES).map(([k, s]) => `<option value="${k}" ${k === styleKey ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
  <label style="margin-left:8px"><input type="checkbox" id="devAuto" ${game.auto ? 'checked' : ''}> CPU vs CPU</label></div>
  <div style="margin:6px 0"><button id="dvExp">Export JSON</button><button id="dvImp">Import</button><button id="dvReset">Reset all</button><button id="dvRestart">Restart match</button></div>
  <textarea id="dvTxt" class="hide" placeholder="Paste exported JSON here, then press Import again"></textarea>
  <input type="file" id="dvFile" accept=".json,application/json" class="hide">
  <div style="opacity:.7;margin-bottom:4px">Changes apply live and are saved in this browser. Yellow = changed from default.</div>`;
  for (const g in SPEC) {
    h += `<details ${g === 'Chain defence' || g === 'Raid camera (3rd person)' ? 'open' : ''}><summary>${g}</summary>`;
    for (const k in SPEC[g]) {
      const [def, mn, mx, st, lab] = SPEC[g][k];
      h += `<div class="row ${k in changed ? 'ch' : ''}" data-k="${k}"><label title="${k} (default ${def})">${lab}</label><input type="range" min="${mn}" max="${mx}" step="${st}" value="${C[k]}" data-k="${k}"><input type="number" step="${st}" value="${C[k]}" data-k="${k}"></div>`;
    }
    h += '</details>';
  }
  h += `<details><summary>Squads (ratings 0-99)</summary>${SQUADS.map((sq, t) => `<div style="margin:6px 0 2px;font-weight:800;color:${sq.color}">${sq.name}</div><table>${sq.players.map((p, i) => `<tr><td><input data-sq="${t},${i},n" value="${p.n}" style="width:90px"></td>${['spd', 'str', 'agi', 'raid', 'tkl', 'stam'].map((s) => `<td><input type="number" min="1" max="99" data-sq="${t},${i},${s}" value="${p[s]}" title="${s}"></td>`).join('')}</tr>`).join('')}</table>`).join('')}
    <div style="opacity:.7">Columns: name, SPD, STR, AGI, RAID, TKL, STAM.</div><button id="sqApply">Apply + restart</button><button id="sqReset">Default squads</button></details>`;
  d.innerHTML = h;
  d.querySelectorAll('input[data-k]').forEach((inp) => inp.addEventListener('input', () => {
    const k = inp.dataset.k; const v = parseFloat(inp.value); if (isNaN(v)) return; C[k] = v; saveCfg();
    d.querySelectorAll(`input[data-k="${k}"]`).forEach((o) => { if (o !== inp) o.value = v; });
    const row = d.querySelector(`.row[data-k="${k}"]`); if (row) row.classList.toggle('ch', k in diffCfg());
  }));
  $('dvClose').onclick = toggleDev;
  $('devStyle').onchange = (e) => setStyle(e.target.value);
  $('devAuto').onchange = (e) => { game.auto = e.target.checked; };
  $('dvExp').onclick = () => {
    const json = JSON.stringify({ cfg: diffCfg(), squads: SQUADS }, null, 1);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = 'kabaddi-tuning.json'; a.click();
    const t = $('dvTxt'); t.classList.remove('hide'); t.value = json; try { navigator.clipboard.writeText(json); } catch (e) {}
  };
  $('dvImp').onclick = () => {
    const t = $('dvTxt');
    if (t.classList.contains('hide') || !t.value.trim()) { t.classList.remove('hide'); t.value = ''; $('dvFile').click(); return; }
    importJson(t.value);
  };
  $('dvFile').onchange = (e) => { const f = e.target.files[0]; if (!f) return; f.text().then(importJson); };
  $('dvReset').onclick = () => { resetCfg(); buildDev(); };
  $('dvRestart').onclick = () => { toggleDev(); play(); };
  $('sqApply').onclick = () => {
    d.querySelectorAll('input[data-sq]').forEach((inp) => { const [t, i, s] = inp.dataset.sq.split(','); SQUADS[t].players[i][s] = s === 'n' ? inp.value : clamp(parseInt(inp.value) || 50, 1, 99); });
    saveSquads(); toggleDev(); play();
  };
  $('sqReset').onclick = () => { const s = resetSquads(); SQUADS.splice(0, 2, ...s); saveSquads(); buildDev(); };
}
function importJson(txt) {
  try {
    const o = JSON.parse(txt); const cfg = o.cfg || o;
    for (const k in cfg) if (k in C) C[k] = +cfg[k];
    if (o.squads && o.squads.length === 2) { SQUADS.splice(0, 2, ...o.squads); saveSquads(); }
    saveCfg(); buildDev(); flash('Imported');
  } catch (e) { flash('Import failed: not valid JSON'); }
}

buildStylePick();
buildCtrlPick();
setStyle(styleKey);
resize();
toMenu();
requestAnimationFrame(frame);
(async () => {
  try { ASSET = await loadAthlete(window.__ATHLETE__, window.__MOCAP__); window.__MOCAP__ = null; window.__ATHLETE__ = null; makeAthletes(); }
  catch (e) { console.error(e); $('load').textContent = 'Could not load the players: ' + e.message; return; }
  $('load').classList.add('hide');
})();
window.KB = { THREE,
  game, C, setStyle, cam, camS, renderer, play, toMenu, toggleCam,
  force(o) { forced = Object.assign(forced || {}, o); }, unforce() { forced = null; },
  stopReplay, replay, drama, setCamFix(v) { camFix = v && { pos: new THREE.Vector3(...v.pos), look: new THREE.Vector3(...v.look), fov: v.fov }; }, get ath() { return ath; }, setCtrl, get style() { return styleKey; },
};
