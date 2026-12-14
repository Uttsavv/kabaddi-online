import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadAthlete } from './athletes.js';
import { Stage, Actor, prepMove, BONES, clamp } from './engine.js';
import { MOVES, GROUPS, KITS, BUILDS, LOOKS, rawMove } from './moves.js';
import { bakeMove, exportGLB, loadClips } from './bake.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem('kbs:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('kbs:' + k, JSON.stringify(v)); } catch (e) {} } };

// ------------------------------------------------------------------ three --
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
view.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
camera.position.set(1.2, 1.7, 6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0.6, 0.9, 0); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 1; controls.maxDistance = 30;

const env = new THREE.Group(); scene.add(env);
const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a2a20, 1.1); env.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-4, 9, 6); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
env.add(sun); env.add(sun.target);
const rim = new THREE.DirectionalLight(0x9fb8ff, 0.9); rim.position.set(5, 5, -7); env.add(rim);
const floorMat = new THREE.MeshStandardMaterial({ color: 0x2b4fa8, roughness: 0.85 });
const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; env.add(floor);
const grid = new THREE.GridHelper(60, 60, 0xffffff, 0xffffff); grid.material.transparent = true; grid.material.opacity = 0.06; grid.position.y = 0.002; env.add(grid);
const court = new THREE.Group(); scene.add(court);
const fx = new THREE.Group(); scene.add(fx);

// ------------------------------------------------------------------ state --
const S = {
  lanes: [], t: 0, playing: true, speed: 1, loop: true, clock: 'own', sel: null,
  look: store.get('look', 'prime'), kitA: store.get('kitA', 0), kitB: store.get('kitB', 1), skin: store.get('skin', 0.45),
  buildR: store.get('buildR', 'tall'), buildD: store.get('buildD', 'corner'),
  feet: false, ik: false, skel: false, courtOn: true, shadows: true,
};
let stage, asset;
const edits = store.get('edits', {});
const byId = Object.fromEntries(MOVES.map((m) => [m.id, m]));

function applyLook() {
  const L = LOOKS[S.look];
  scene.background = new THREE.Color(L.bg); scene.fog = new THREE.Fog(L.bg, 14, 40);
  floorMat.color.set(L.floor); floorMat.emissive.set(L.floorE || 0x000000);
  hemi.intensity = L.hemi; sun.intensity = L.sun; grid.material.opacity = L.grid;
  renderer.toneMapping = L.tone ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
}
function kitFor(d) {
  const k = KITS[d.team === 1 ? S.kitB : S.kitA];
  const skin = new THREE.Color().setHSL(0.07, 0.35, 0.36 + 0.3 * clamp(S.skin + (d.skinD || 0), 0, 1)).multiplyScalar(1.9);
  return { jersey: k.c, shorts: k.alt, skin };
}
function buildFor(d) {
  if (d.build) return BUILDS[d.build].s;
  return BUILDS[d.team === 1 ? S.buildD : S.buildR].s;
}

// apply saved pose edits onto a move
function withEdits(m) {
  prepMove(m);
  const e = edits[m.id];
  if (e && !m._edited) {
    if (e.dur) m.dur = e.dur;
    (e.poses || []).forEach((p, i) => { if (p && m.actors[i]) m.actors[i].poseT = JSON.parse(JSON.stringify(p)); });
    m._edited = true;
  }
  return m;
}

// ------------------------------------------------------------------ lanes --
function laneExtents(m) {
  let a = Infinity, b = -Infinity;
  for (const d of m.actors) for (const k of d.rootK) { a = Math.min(a, k.x); b = Math.max(b, k.x); }
  return [a - 0.7, b + 0.7];
}
function rebuild(keepT) {
  let x = 0; const lanes = [];
  S.lanes.forEach((id, i) => {
    const m = withEdits(byId[id]); const [a, b] = laneExtents(m);
    const ox = i === 0 ? 0 : x - a; lanes.push({ move: m, ox }); x = ox + b + 0.9;
  });
  stage.build(lanes, LOOKS[S.look], kitFor, buildFor);
  stage.lanes.forEach((L) => L.actors.forEach((A) => {
    if (S.skel) { const h = new THREE.SkeletonHelper(A.root); h.userData.sk = 1; fx.add(h); }
    A.root.traverse((o) => { if (o.isSkinnedMesh) o.castShadow = S.shadows; });
  }));
  buildCourt(); buildLabels(); resetTrails();
  if (!keepT) S.t = 0;
  frame(true); drawTracks(); drawInfo(); syncTweak();
}
function buildCourt() {
  court.clear();
  if (!S.courtOn) return;
  const mk = (w, d, color, x, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.004, z); court.add(m); };
  stage.lanes.forEach((L) => {
    for (const ln of L.move.lines) {
      if (ln.x != null) mk(0.05, ln.len || 4, ln.c || '#ffffff', ln.x + L.ox, ln.z0 || 0);
      if (ln.z != null) mk(ln.len || 5, 0.05, ln.c || '#ffffff', L.ox + (ln.x0 || 0.5), ln.z);
    }
  });
}
let labelEls = [];
function buildLabels() {
  const host = $('labels'); host.innerHTML = '';
  labelEls = [];
  stage.lanes.forEach((L, i) => {
    if (stage.lanes.length > 1) { const e = document.createElement('div'); e.className = 'lbl'; e.textContent = L.move.name; host.appendChild(e); labelEls.push({ e, L, lane: true }); }
    for (const ln of L.move.lines) if (ln.label) { const e = document.createElement('div'); e.className = 'lbl'; e.style.background = '#000a'; e.style.color = ln.c || '#fff'; e.textContent = ln.label; host.appendChild(e); labelEls.push({ e, L, ln }); }
  });
}
const _v = new THREE.Vector3();
function placeLabels() {
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  for (const o of labelEls) {
    if (o.lane) { const [a, b] = laneExtents(o.L.move); _v.set(o.L.ox + (a + b) / 2, 2.25, 0); }
    else if (o.ln.x != null) _v.set(o.ln.x + o.L.ox, 0, (o.ln.z0 || 0) - (o.ln.len || 4) / 2);
    else _v.set(o.L.ox + (o.ln.x0 || 0.5) + (o.ln.len || 5) / 2 - 0.4, 0, o.ln.z);
    _v.project(camera);
    const vis = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
    o.e.style.display = vis ? '' : 'none';
    o.e.style.left = ((_v.x + 1) / 2 * w) + 'px'; o.e.style.top = ((1 - _v.y) / 2 * h) + 'px';
  }
}

// ----------------------------------------------------------------- frame --
function maxDur() { return Math.max(...stage.lanes.map((L) => L.move.dur)); }
function laneT(L) {
  const D = maxDur();
  if (S.clock === 'norm') return (S.t / D) * L.move.dur;
  return S.loop ? S.t % L.move.dur : Math.min(S.t, L.move.dur);
}
function frame(force) {
  for (const L of stage.lanes) stage.evalLane(L, laneT(L));
  drawFx();
}

// trails: dots where feet touch the mat; red when a planted foot slides
const trailGeo = new THREE.BufferGeometry(), NT = 6000;
const tPos = new Float32Array(NT * 3), tCol = new Float32Array(NT * 3); let tN = 0;
trailGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3)); trailGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
scene.add(trail); trail.visible = S.feet;
const slide = { sum: 0, n: 0, worst: 0 }; let lastFeet = null;
function resetTrails() { tN = 0; trailGeo.setDrawRange(0, 0); slide.sum = slide.n = slide.worst = 0; lastFeet = null; }
const ikDots = [];
const dotGeo = new THREE.SphereGeometry(0.035, 12, 8);
const dotCol = { hl: 0x3ccf7a, hr: 0x3ccf7a, fl: 0xf5c542, fr: 0xf5c542 };
function drawFx() {
  // contact markers
  let n = 0;
  if (S.ik) for (const L of stage.lanes) for (const A of L.actors) for (const k in A.ikPts) {
    const P = A.ikPts[k]; if (P.w < 0.3) continue;
    if (k[0] === 'f' && A.def.feet && !A.def.ik[k]) continue; // stepper feet shown by trails
    let m = ikDots[n]; if (!m) { m = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })); m.renderOrder = 10; fx.add(m); ikDots[n] = m; }
    m.visible = true; m.position.copy(P.p); m.material.color.setHex(dotCol[k]); m.material.opacity = 0.35 + 0.6 * P.w; n++;
  }
  for (let i = n; i < ikDots.length; i++) ikDots[i].visible = false;
}
const _f = new THREE.Vector3();
function recordFeet(dt) {
  if (!S.feet || dt <= 0) return;
  const cur = [];
  for (const L of stage.lanes) for (const A of L.actors) for (const b of ['ball_l', 'ball_r', 'foot_l', 'foot_r']) {
    A.bones[b].getWorldPosition(_f); cur.push(_f.x, _f.y, _f.z);
  }
  if (lastFeet && lastFeet.length === cur.length) {
    for (let i = 0; i < cur.length; i += 3) {
      const isBall = Math.floor(i / 3) % 4 < 2;
      const low = cur[i + 1] < (isBall ? 0.06 : 0.115);
      if (!low) continue;
      const v = Math.hypot(cur[i] - lastFeet[i], cur[i + 2] - lastFeet[i + 2]) / dt;
      if (v > 3) continue; // teleport at loop wrap
      if (isBall) { slide.sum += v; slide.n++; slide.worst = Math.max(slide.worst, v); }
      if (tN < NT && (isBall || v > 0.35)) {
        tPos[tN * 3] = cur[i]; tPos[tN * 3 + 1] = 0.006; tPos[tN * 3 + 2] = cur[i + 2];
        const bad = clamp((v - 0.12) / 0.5, 0, 1);
        tCol[tN * 3] = 0.25 + 0.75 * bad; tCol[tN * 3 + 1] = 0.85 - 0.6 * bad; tCol[tN * 3 + 2] = 0.45 - 0.2 * bad; tN++;
      }
    }
    trailGeo.attributes.position.needsUpdate = trailGeo.attributes.color.needsUpdate = true; trailGeo.setDrawRange(0, tN);
  }
  lastFeet = cur;
}

// ----------------------------------------------------------------- loop --
const clock = new THREE.Clock();
let infoTick = 0;
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta());
  if (stage && stage.lanes.length) {
    if (S.playing) {
      const D = maxDur(); const prev = S.t;
      S.t += dt * S.speed;
      if (S.t >= D) { if (S.loop) { S.t %= D; resetTrails(); } else { S.t = D; S.playing = false; syncPlay(); } }
      frame(); recordFeet((S.t - prev) > 0 ? dt * S.speed : 0);
      syncScrub();
      if ((infoTick += dt) > 0.5) { infoTick = 0; drawMeters(); }
    }
  }
  controls.update(); placeLabels();
  renderer.render(scene, camera);
}
function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);

// ------------------------------------------------------------- cameras --
const CAMS = [['Side', 'side'], ['Front', 'front'], ['3/4', 'tq'], ['Top', 'top'], ['Raider eye', 'raider'], ['Close', 'close']];
function frameCam(kind, instant) {
  if (!stage.lanes.length) return;
  let a = Infinity, b = -Infinity, za = Infinity, zb = -Infinity;
  stage.lanes.forEach((L) => { const [x0, x1] = laneExtents(L.move); a = Math.min(a, x0 + L.ox); b = Math.max(b, x1 + L.ox); L.move.actors.forEach((d) => d.rootK.forEach((k) => { za = Math.min(za, k.z); zb = Math.max(zb, k.z); })); });
  const cx = (a + b) / 2, cz = (za + zb) / 2, span = Math.max(2.4, b - a, (zb - za) + 1.4);
  const fov = camera.fov * Math.PI / 180, asp = Math.max(0.5, camera.aspect);
  const dist = ((span * 0.62) / Math.tan(fov / 2) / Math.min(1.25, asp) + 1.2) * (asp < 1.1 ? 1.25 : 1);
  const T = new THREE.Vector3(cx, 0.85, cz), P = new THREE.Vector3();
  if (kind === 'side') P.set(cx, 1.5, cz + dist);
  else if (kind === 'front') { const A = stage.lanes[0].actors[0]; const s = Math.sin(A.r.yaw) >= 0 ? 1 : -1; P.set(cx + s * (dist * 0.9), 1.4, cz + 0.01); }
  else if (kind === 'tq') P.set(cx + dist * 0.55, 2.4, cz + dist * 0.8);
  else if (kind === 'top') P.set(cx, dist * 1.1 + 2, cz + 0.6);
  else if (kind === 'close') { P.set(cx + 0.6, 1.3, cz + Math.max(2.6, dist * 0.5)); T.y = 0.9; }
  else if (kind === 'raider') { const A = stage.lanes[0].actors[0]; const f = new THREE.Vector3(Math.sin(A.r.yaw), 0, Math.cos(A.r.yaw)); P.set(A.r.x - f.x * 2.2 + stage.lanes[0].ox, 1.75, A.r.z - f.z * 2.2); T.set(A.r.x + f.x * 2 + stage.lanes[0].ox, 0.9, A.r.z + f.z * 2); }
  camera.position.copy(P); controls.target.copy(T); controls.update();
}

// ------------------------------------------------------------------- UI --
function drawList() {
  const q = $('q').value.trim().toLowerCase();
  let h = '';
  for (const g of GROUPS) {
    const items = MOVES.filter((m) => m.group === g.id && (!q || (m.name + ' ' + (m.real || '') + ' ' + m.id).toLowerCase().includes(q)));
    if (!items.length) continue;
    h += `<div class="grp">${esc(g.name)}<small>${items.length}</small></div>`;
    h += items.map((m) => `<button class="mv${S.lanes[0] === m.id ? ' on' : ''}" data-id="${esc(m.id)}"><span class="dot ${g.dot}"></span>${esc(m.name)}<i>${m.dur.toFixed(1)}s</i></button>`).join('');
  }
  $('list').innerHTML = h || '<p style="padding:12px;color:var(--mute)">Nothing matches.</p>';
}
$('list').addEventListener('click', (e) => { const b = e.target.closest('.mv'); if (b) pick(b.dataset.id); });
$('q').addEventListener('input', drawList);

function pick(id, keepLanes) {
  if (!byId[id]) return;
  if (keepLanes) S.lanes[0] = id; else S.lanes = [id];
  S.t = 0; S.playing = true; syncPlay();
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  rebuild(); drawList(); drawLanes();
  frameCam(byId[id].cam || 'side', true);
  if (matchMedia('(max-width:900px)').matches) setTab(curTab === 'moves' ? 'moves' : curTab);
}

function drawInfo() {
  const m = stage.lanes[0].move;
  $('mName').textContent = stage.lanes.length > 1 ? stage.lanes.map((L) => L.move.name).join('  vs  ') : m.name;
  const g = GROUPS.find((x) => x.id === m.group);
  $('mSub').textContent = `${g ? g.name : ''} · ${m.actors.length} player${m.actors.length > 1 ? 's' : ''} · ${m.dur.toFixed(2)} s${m.src ? ' · ' + m.src : ''}`;
  $('mReal').textContent = m.real || '';
  drawMeters();
}
function drawMeters() {
  const m = stage.lanes[0].move;
  const avg = slide.n ? slide.sum / slide.n : 0;
  const cls = avg < 0.12 ? 'ok' : avg < 0.3 ? 'mid' : 'bad';
  const word = avg < 0.12 ? 'Feet planted' : avg < 0.3 ? 'Some foot slide' : 'Feet sliding';
  let h = `<span class="pill ${cls}" title="Average speed of a foot that is on the mat">${word} · ${avg.toFixed(2)} m/s</span>`;
  if (m.game) h += `<span class="pill">In game today: ${esc(m.game)}</span>`;
  if (m.vs) h += `<span class="pill">Has an in-game version to compare</span>`;
  $('mMeta').innerHTML = h;
}
$('info').addEventListener('click', () => $('info').classList.toggle('min'));

function drawTracks() {
  const host = $('tracks'); const L = stage.lanes[0]; const D = L.move.dur;
  const rows = L.actors.slice(0, matchMedia('(max-width:900px)').matches ? 3 : 6).map((A) => {
    const d = A.def;
    const segs = d.seq.map((s, i) => {
      const t1 = i < d.seq.length - 1 ? d.seq[i + 1].t : D;
      const nm = s.clips.map((c) => c.n.replace(/_Loop$/, '').replace(/_/g, ' ') + (s.clips.length > 1 ? ' ' + Math.round(c.w * 100) + '%' : '')).join(' + ');
      return `<em class="${s.clips.length > 1 ? 'k' : ''}" style="left:${(s.t / D) * 100}%;width:${((t1 - s.t) / D) * 100}%" title="${esc(nm)}">${esc(nm)}</em>`;
    }).join('');
    return `<div class="trk"><span>${esc(d.name || '')}</span><div>${segs}<u></u></div></div>`;
  }).join('');
  host.innerHTML = rows;
  drawKeys();
}
function drawKeys() {
  const L = stage.lanes[0], D = L.move.dur, ts = new Set();
  L.move.actors.forEach((d) => { for (const b in d.poseT) d.poseT[b].forEach((k) => ts.add(k[0])); for (const l in d.ik) d.ik[l].forEach((k) => ts.add(k[0])); });
  $('keys').innerHTML = [...ts].filter((t) => t > 0 && t < D).map((t) => `<i style="left:${(t / D) * 100}%"></i>`).join('');
}
function syncScrub() {
  const D = maxDur();
  $('scrub').value = Math.round((S.t / D) * 1000);
  const lt = laneT(stage.lanes[0]);
  $('time').textContent = `${lt.toFixed(2)} / ${stage.lanes[0].move.dur.toFixed(2)}s`;
  const u = (lt / stage.lanes[0].move.dur) * 100;
  document.querySelectorAll('.trk u').forEach((e) => { e.style.left = u + '%'; });
  if (curTab === 'tweak' && !S.playing) syncTweak();
}
function syncPlay() { $('play').textContent = S.playing ? '❚❚' : '▶'; }
$('play').onclick = () => { if (!S.playing && !S.loop && S.t >= maxDur()) S.t = 0; S.playing = !S.playing; syncPlay(); if (S.playing) resetTrails(); };
$('scrub').addEventListener('input', () => { S.t = ($('scrub').value / 1000) * maxDur(); S.playing = false; syncPlay(); frame(); syncScrub(); syncTweak(); });
const step = (k) => { S.playing = false; syncPlay(); S.t = clamp(S.t + k / 30, 0, maxDur()); frame(); syncScrub(); syncTweak(); };
$('stepB').onclick = () => step(-1); $('stepF').onclick = () => step(1);
$('loop').onchange = (e) => { S.loop = e.target.checked; };
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
$('speeds').innerHTML = SPEEDS.map((s) => `<button data-s="${s}" class="${s === 1 ? 'on' : ''}">${s}×</button>`).join('');
$('speeds').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; S.speed = +b.dataset.s; [...$('speeds').children].forEach((c) => c.classList.toggle('on', c === b)); };
$('cams').innerHTML = CAMS.map(([n, k]) => `<button data-k="${k}">${n}</button>`).join('');
$('cams').onclick = (e) => { const b = e.target.closest('button'); if (b) frameCam(b.dataset.k); };
window.addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  else if (e.key === ',' || e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  else if (e.key === '.' || e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); const vis = [...document.querySelectorAll('.mv')]; const i = vis.findIndex((b) => b.dataset.id === S.lanes[0]);
    const n = vis[clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, vis.length - 1)]; if (n) { pick(n.dataset.id); n.scrollIntoView({ block: 'nearest' }); }
  }
});

// tabs
let curTab = 'moves';
function setTab(t) {
  const mobile = matchMedia('(max-width:900px)').matches;
  if (!mobile && t === 'moves') t = curTab === 'moves' ? 'compare' : curTab;
  curTab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.dataset.p === t));
  $('app').classList.toggle('moves', t === 'moves');
  if (t === 'tweak') syncTweak();
}
$('tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.t); };

// compare
function drawLanes() {
  const opts = (sel) => GROUPS.map((g) => `<optgroup label="${esc(g.name)}">${MOVES.filter((m) => m.group === g.id).map((m) => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</optgroup>`).join('');
  $('lanes').innerHTML = S.lanes.map((id, i) => `<div class="lane"><b>${'ABC'[i]}</b><select data-i="${i}" aria-label="Lane ${'ABC'[i]}">${opts(id)}</select>${i ? `<button data-x="${i}" aria-label="Remove lane">✕</button>` : ''}</div>`).join('');
  $('addLane').disabled = S.lanes.length >= 3;
  const m = byId[S.lanes[0]]; $('vsGame').classList.toggle('hide', !m || !m.vs);
}
$('lanes').addEventListener('change', (e) => { const s = e.target.closest('select'); if (!s) return; S.lanes[+s.dataset.i] = s.value; rebuild(); drawLanes(); drawList(); frameCam('side'); });
$('lanes').addEventListener('click', (e) => { const b = e.target.closest('button[data-x]'); if (!b) return; S.lanes.splice(+b.dataset.x, 1); rebuild(); drawLanes(); frameCam('side'); });
$('addLane').onclick = () => { if (S.lanes.length < 3) { S.lanes.push(S.lanes[S.lanes.length - 1]); rebuild(); drawLanes(); frameCam('side'); } };
$('vsGame').onclick = () => { const m = byId[S.lanes[0]]; if (m && m.vs) { S.lanes = [m.vs, m.id]; rebuild(); drawLanes(); frameCam('side'); } };
$('clock').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; S.clock = b.dataset.c; [...$('clock').children].forEach((c) => c.classList.toggle('on', c === b)); };

// blend lab
let clipNames = [];
const blend = { mode: 'x' };
function blendMove() {
  const A = $('bA').value, B = $('bB').value, f = +$('bFade').value, w = +$('bMix').value, sync = $('bSync').checked;
  const m = blend.mode === 'x'
    ? { id: 'blend-lab', name: `${A} → ${B}`, group: 'lab', dur: 3.2, real: `Plays ${A} for 1.2 s, then crossfades into ${B} over ${f.toFixed(2)} s. Watch the feet during the fade: if they slide or cross, the fade is too long or the clips are out of step.`, actors: [{ name: 'Player', team: 0, seq: [[0, A], [1.2, B, { fade: f, sync }]] }] }
    : { id: 'blend-lab', name: `${A} + ${B}`, group: 'lab', dur: 3.2, real: `Both clips play at once: ${Math.round((1 - w) * 100)}% ${A} and ${Math.round(w * 100)}% ${B}.${sync ? ' Their cycles are matched so the steps line up.' : ''}`, actors: [{ name: 'Player', team: 0, seq: [[0, [[A, 1 - w], [B, w]], { sync }]] }] };
  byId['blend-lab'] = m; return m;
}
['bA', 'bB'].forEach((id) => $(id).addEventListener('change', () => showBlend()));
$('bMode').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; blend.mode = b.dataset.m; [...$('bMode').children].forEach((c) => c.classList.toggle('on', c === b)); $('bFadeR').classList.toggle('hide', blend.mode !== 'x'); $('bMixR').classList.toggle('hide', blend.mode !== 'm'); showBlend(); };
$('bFade').oninput = () => { $('bFadeV').textContent = (+$('bFade').value).toFixed(2) + 's'; showBlend(true); };
$('bMix').oninput = () => { $('bMixV').textContent = Math.round($('bMix').value * 100) + '%'; showBlend(true); };
$('bSync').onchange = () => showBlend(true);
$('bGo').onclick = () => showBlend();
function showBlend(keep) { blendMove(); S.lanes = ['blend-lab']; rebuild(keep); drawList(); drawLanes(); if (!keep) frameCam('tq'); }

// tweak
function syncTweak() {
  if (!stage || !stage.lanes.length) return;
  const m = stage.lanes[0].move, ai = clamp(+$('tA').value || 0, 0, m.actors.length - 1);
  const want = m.actors.map((d, i) => `<option value="${i}">${esc(d.name || 'Player ' + (i + 1))}</option>`).join('');
  if ($('tA').dataset.m !== m.id + m.actors.length) { $('tA').innerHTML = want; $('tA').dataset.m = m.id + m.actors.length; }
  $('tA').value = ai;
  const d = m.actors[ai], b = $('tB').value, K = d.poseT[b];
  const lt = laneT(stage.lanes[0]);
  let v = [0, 0, 0];
  if (K && K.length) { let i = 0; while (i < K.length - 1 && K[i + 1][0] <= lt) i++; v = K[i][1]; const k1 = K[Math.min(i + 1, K.length - 1)]; if (k1[0] > K[i][0] && lt > K[i][0]) { const u = (lt - K[i][0]) / (k1[0] - K[i][0]); const s = u * u * (3 - 2 * u); v = v.map((x, j) => x + (k1[1][j] - x) * s); } }
  [['tP', 0], ['tY', 1], ['tR', 2]].forEach(([id, j]) => { $(id).value = Math.round(v[j]); $(id + 'V').textContent = Math.round(v[j]) + '°'; });
  $('tDur').value = m.dur; $('tDurV').textContent = m.dur.toFixed(2) + 's';
}
$('tB').innerHTML = BONES.map((b) => `<option>${b}</option>`).join(''); $('tB').value = 'spine_02';
$('tA').onchange = syncTweak; $('tB').onchange = syncTweak;
function saveEdits(m) { edits[m.id] = { dur: m.dur, poses: m.actors.map((d) => d.poseT) }; store.set('edits', edits); }
function setKey() {
  const L = stage.lanes[0], m = L.move, d = m.actors[+$('tA').value || 0], b = $('tB').value;
  const t = Math.round(laneT(L) * 20) / 20;
  const v = [+$('tP').value, +$('tY').value, +$('tR').value];
  ['tP', 'tY', 'tR'].forEach((id, j) => { $(id + 'V').textContent = v[j] + '°'; });
  const K = d.poseT[b] || (d.poseT[b] = []);
  const k = K.find((x) => Math.abs(x[0] - t) < 0.026);
  if (k) k[1] = v; else { K.push([t, v]); K.sort((x, y) => x[0] - y[0]); }
  saveEdits(m); frame(); drawKeys();
}
['tP', 'tY', 'tR'].forEach((id) => $(id).addEventListener('input', () => { S.playing = false; syncPlay(); setKey(); }));
$('tDel').onclick = () => { const L = stage.lanes[0], m = L.move, d = m.actors[+$('tA').value || 0], K = d.poseT[$('tB').value]; if (!K) return; const t = laneT(L); const i = K.findIndex((x) => Math.abs(x[0] - t) < 0.026); if (i >= 0) K.splice(i, 1); saveEdits(m); frame(); drawKeys(); syncTweak(); };
$('tClr').onclick = () => { const L = stage.lanes[0], m = L.move, d = m.actors[+$('tA').value || 0]; delete d.poseT[$('tB').value]; saveEdits(m); frame(); drawKeys(); syncTweak(); };
$('tReset').onclick = () => { const id = S.lanes[0]; delete edits[id]; store.set('edits', edits); const fresh = FRESH[id]; if (fresh) { byId[id] = JSON.parse(JSON.stringify(fresh)); const i = MOVES.findIndex((m) => m.id === id); if (i >= 0) MOVES[i] = byId[id]; } rebuild(); };
$('tDur').oninput = () => { const m = stage.lanes[0].move; const k = +$('tDur').value / m.dur; m.dur = +$('tDur').value; stretch(m, k); stage.replan(m); saveEdits(m); $('tDurV').textContent = m.dur.toFixed(2) + 's'; drawTracks(); frame(); };
function stretch(m, k) { m.actors.forEach((d) => { d.seq.forEach((s) => { s.t *= k; s.fade *= k; s.speed /= k; }); d.rootK.forEach((r) => { r.t *= k; }); for (const b in d.poseT) d.poseT[b].forEach((x) => { x[0] *= k; }); for (const l in d.ik) d.ik[l].forEach((x) => { x[0] *= k; }); if (d.osc.jump) d.osc.jump.forEach((j) => { j[0] *= k; j[1] *= k; }); if (d.feet) { if (d.feet.from) d.feet.from *= k; if (d.feet.to) d.feet.to *= k; } }); }
$('tCopy').onclick = async () => {
  const m = stage.lanes[0].move;
  const out = { id: m.id, name: m.name, dur: +m.dur.toFixed(3), actors: m.actors.map((d) => ({ name: d.name, team: d.team, seq: d.seq.map((s) => [+s.t.toFixed(3), s.clips.map((c) => [c.n, c.w]), { speed: +s.speed.toFixed(3), fade: +s.fade.toFixed(3), from: s.from, once: s.once }]), root: d.rootK.map((r) => [+r.t.toFixed(3), r.x, r.z, Math.round(r.yaw * 180 / Math.PI), r.y]), pose: d.poseT, ik: d.ik, feet: d.feet || undefined })) };
  const txt = JSON.stringify(out, null, 1); $('tJson').textContent = txt; $('tJson').classList.remove('hide');
  try { await navigator.clipboard.writeText(txt); $('tCopied').classList.remove('hide'); setTimeout(() => $('tCopied').classList.add('hide'), 1500); } catch (e) {}
};

// look
$('looks').innerHTML = Object.entries(LOOKS).map(([k, L]) => `<button data-l="${k}">${L.name}</button>`).join('');
const markLook = () => [...$('looks').children].forEach((c) => c.classList.toggle('on', c.dataset.l === S.look));
$('looks').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; S.look = b.dataset.l; store.set('look', S.look); markLook(); applyLook(); rebuild(true); };
['kA', 'kB'].forEach((id) => { $(id).innerHTML = KITS.map((k, i) => `<option value="${i}">${esc(k.name)}</option>`).join(''); });
$('kA').value = S.kitA; $('kB').value = S.kitB;
$('kA').onchange = () => { S.kitA = +$('kA').value; store.set('kitA', S.kitA); rebuild(true); };
$('kB').onchange = () => { S.kitB = +$('kB').value; store.set('kitB', S.kitB); rebuild(true); };
$('skin').value = S.skin; $('skin').onchange = () => { S.skin = +$('skin').value; store.set('skin', S.skin); rebuild(true); };
const bopts = (role) => Object.entries(BUILDS).filter(([, b]) => b.role === role).map(([k, b]) => `<option value="${k}">${esc(b.name)}</option>`).join('');
$('buildR').innerHTML = bopts('R'); $('buildD').innerHTML = bopts('D');
$('buildR').value = S.buildR; $('buildD').value = S.buildD;
$('buildR').onchange = () => { S.buildR = $('buildR').value; store.set('buildR', S.buildR); rebuild(true); };
$('buildD').onchange = () => { S.buildD = $('buildD').value; store.set('buildD', S.buildD); rebuild(true); };
$('oFeet').onchange = (e) => { S.feet = e.target.checked; trail.visible = S.feet; resetTrails(); };
$('oIK').onchange = (e) => { S.ik = e.target.checked; frame(); };
$('oSkel').onchange = (e) => { S.skel = e.target.checked; fx.children.filter((c) => c.userData.sk).forEach((c) => fx.remove(c)); rebuild(true); };
$('oCourt').onchange = (e) => { S.courtOn = e.target.checked; buildCourt(); };
$('oShadow').onchange = (e) => { S.shadows = e.target.checked; renderer.shadowMap.enabled = S.shadows; sun.castShadow = S.shadows; rebuild(true); };

// ------------------------------------------------------------------ boot --
const FRESH = {};
async function boot() {
  asset = await loadAthlete(window.__ATHLETE__);
  if (window.__MOCAP__) {
    const mc = await loadClips(Uint8Array.from(atob(window.__MOCAP__), (c) => c.charCodeAt(0)).buffer);
    const info = window.__MOCAP_INFO__ || {};
    for (const c of mc) {
      asset.clips[c.name] = c; const i = info[c.name] || {};
      const m = { id: 'mc-' + c.name.slice(3).toLowerCase().replace(/_/g, '-'), name: i.name || c.name, group: 'mocap', dur: c.duration, cam: 'tq', src: i.src || 'motion capture',
        real: i.real || 'Real captured motion retargeted onto the athlete rig.', actors: [{ name: 'Player', team: 0, seq: [[0, c.name]] }] };
      MOVES.push(m); byId[m.id] = m;
    }
  }
  clipNames = Object.keys(asset.clips).filter((c) => !c.startsWith('MC_')).sort();
  for (const c of clipNames) { const m = rawMove(c, asset.clips[c].duration); MOVES.push(m); byId[m.id] = m; }
  MOVES.forEach((m) => { FRESH[m.id] = JSON.parse(JSON.stringify(m)); });
  $('bA').innerHTML = $('bB').innerHTML = clipNames.map((c) => `<option>${c}</option>`).join('');
  $('bA').value = 'Jog_Fwd_Loop'; $('bB').value = 'Sprint_Loop';
  stage = new Stage(scene, asset);
  // measure ankle height in the idle pose so planted feet sit on the mat
  stage.build([{ move: rawMove('Idle_Loop', 2.5), ox: 0 }], LOOKS[S.look], kitFor, buildFor);
  stage.evalLane(stage.lanes[0], 0);
  stage.ANK = stage.lanes[0].actors[0].bones.foot_l.getWorldPosition(new THREE.Vector3()).y;
  applyLook(); markLook();
  const id = location.hash.slice(1);
  S.lanes = [byId[id] ? id : 'idle-raider-walkin'];
  rebuild(); drawList(); drawLanes(); frameCam(byId[S.lanes[0]].cam || 'side', true);
  $('load').classList.add('hide');
  if (matchMedia('(max-width:900px)').matches) $('info').classList.add('min');
  setTab('moves');
  resize(); tick();
}
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (byId[id] && id !== S.lanes[0]) pick(id); });
async function bakeAll(ids) {
  const all = [], motion = {};
  for (const id of ids) { const m = withEdits(byId[id]); for (const r of bakeMove(stage, m)) { all.push(r.clip); motion[r.clip.name] = { move: r.move, actor: r.actor, team: r.team, dur: r.clip.duration, motion: r.motion }; } }
  const buf = await exportGLB(asset, all);
  rebuild();
  return { buf, motion, names: all.map((c) => c.name) };
}
window.WB = { neutral: (id, t) => { stage.build([{ move: withEdits(byId[id]), ox: 0 }], LOOKS.prime, kitFor, () => [1, 1]); stage.evalLane(stage.lanes[0], t); }, THREE, makeActor: () => { const A = new Actor(asset, LOOKS.prime, { jersey: '#888', shorts: '#222', skin: new THREE.Color(1, 1, 1) }, [1, 1]); scene.add(A.root); return A; }, bakeAll, loadClips, get asset() { return asset; }, S, get stage() { return stage; }, pick, frameCam, setTab, frame, MOVES, byId, slide, camera, controls, setT: (t) => { S.t = t; S.playing = false; frame(); syncScrub(); } };
boot().catch((e) => { $('load').innerHTML = '<span>Could not load the athletes: ' + esc(e.message) + '</span>'; console.error(e); });
