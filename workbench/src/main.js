import { studyFace, updateFace } from '../../raid/src/face.js';
import { courtKit, dressPlayer } from '../../raid/src/courtKit.js';
import { movementClips, movementRig, movements } from '../../raid/src/movement.js';
import { stance } from './stance.js';
import { shuffle, cycle } from './footwork.js';
import { partnerContact } from './partnerContact.js';
import { groundOffset } from './groundOffset.js';
import { fmtT, parseT, referenceTime } from './referenceTime.js';
import { leagueKit } from '../../raid/src/league.js';
// KABADDI WORKBENCH: one place to look at and tune everything the game uses.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { mixClean } from '../../raid/src/clippose.js';
import { clampPose, measure, restFrames, clipFit, fitClip } from '../../raid/src/anatomy.js';
import { correctiveRig, driveCorrectives } from '../../raid/src/correctives.js';
import { loadAthlete, loadBody, bodyMaterial, outlineMaterial, toonGradient } from './athletes_lab.js';
import * as DATA from './data.js';
import { Arena } from './arena.js';
import { buildItem, loadItemGLB } from './items.js';
import * as SND from './sound.js';
import META from './clipmeta.json';
import ROOTMO from '../../studio/clips/kabaddi_moves_rootmotion.json';
import { mountFeedback } from './feedback.js';
import { mountEngine } from './engine/index.js';
import { mountShell } from './shell.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sm = (x) => x * x * (3 - 2 * x);
const D2R = Math.PI / 180;
const clone = (o) => JSON.parse(JSON.stringify(o));
const store = { get(k, d) { try { const v = localStorage.getItem('kbw:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('kbw:' + k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
function toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms); }
const isPhone = () => matchMedia('(max-width:860px)').matches;
const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };

let D = DATA.merge(DATA.defaults(), store.get('data', null));
DATA.migrate(D, store.get('data', null)?.version || (store.get('data', null) ? 1 : DATA.VERSION));
DATA.mergeVideoDb(D.videos);
const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setP = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; };
let saveH = 0;
let ENG = null; // engine modules, mounted once the tabs exist
function changed(why) {
  $('status').classList.add('dirty'); $('status').querySelector('span').textContent = 'Saving…';
  clearTimeout(saveH); saveH = setTimeout(saveNow, 600);
}
function saveNow() {
  const ok = store.set('data', D);
  $('status').classList.remove('dirty');
  $('status').querySelector('span').textContent = ok ? (CAP.db ? 'Saved here · syncing' : 'Saved in this browser') : 'Too big to save here: export it';
  if (CAP.db) syncDb();
}

const CAP = { db: null, files: null, downloads: null };
const SECTIONS = ['tuning', 'squads', 'arenas', 'slots', 'items', 'sounds', 'models', 'videos', 'music', 'looks', 'materials', 'animGraphs', 'sequences', 'misc'];
function sectionJSON(k) { return k === 'misc' ? JSON.stringify({ arena: D.arena, crowd: D.crowd, clipFiles: D.clipFiles || [], poseEdits: D.poseEdits || {}, partnerGap: D.partnerGap || {}, version: D.version }) : JSON.stringify(D[k]); }
let lastSync = {}, syncH = 0;
function syncDb() {
  clearTimeout(syncH); syncH = setTimeout(async () => {
    for (const k of SECTIONS) {
      const j = sectionJSON(k); if (lastSync[k] === j) continue;
      try { await CAP.db.doc('gamedata/' + k).set({ json: j, at: Date.now() }); lastSync[k] = j; }
      catch (e) { console.warn('db', k, e); $('status').querySelector('span').textContent = 'Saved here (shared save failed)'; return; }
    }
    $('status').querySelector('span').textContent = 'Saved · shared with the project';
  }, 1800);
}
async function loadDb(apply) {
  if (!CAP.db) return false;
  const inc = {}; let n = 0;
  for (const k of SECTIONS) {
    try { const s = await CAP.db.doc('gamedata/' + k).get(); if (s.exists && !s.metadata?.fromCache) { const j = s.data().json; lastSync[k] = j; const v = JSON.parse(j); if (k === 'misc') Object.assign(inc, v); else inc[k] = v; n++; } else if (s.exists) { const v = JSON.parse(s.data().json); if (k === 'misc') Object.assign(inc, v); else inc[k] = v; n++; } } catch (e) { console.warn(e); }
  }
  if (n && apply) { D = DATA.merge(DATA.defaults(), inc); DATA.migrate(D, inc.version || 1); if (DATA.mergeVideoDb(D.videos)) changed(); store.set('data', D); }
  return n > 0;
}
(async () => {
  if (!window.claude || !window.claude.use) return;
  try { CAP.downloads = await window.claude.use('downloads'); } catch (e) {}
  try { CAP.files = await window.claude.use('files'); } catch (e) {}
  try {
    CAP.db = await window.claude.use('db');
    if (CAP.db) {
      const had = await loadDb(!store.get('data', null) || store.get('preferShared', true));
      if (had) { toast('Loaded the shared game data'); rebuildAll(); }
      else syncDb();
      $('status').querySelector('span').textContent = 'Saved · shared with the project';
    }
  } catch (e) { console.warn(e); }
  if (CAP.files && (D.clipFiles || []).length) for (const p of D.clipFiles) loadProjectClip(p, true);
  if (TAB.id === 'data') renderSide();
})();

const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.className = 'gl';
view.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 300);
camera.position.set(3, 2, 6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 0.6; controls.maxDistance = 60;
const world = new THREE.Group(); scene.add(world);
function resize() { const r = renderer.domElement.getBoundingClientRect().width ? renderer.domElement.getBoundingClientRect() : view.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(view); new ResizeObserver(resize).observe(renderer.domElement);
new ResizeObserver(() => view.style.setProperty('--trh', ($('tr').offsetHeight || 44) + 'px')).observe($('tr'));
new ResizeObserver(() => document.documentElement.style.setProperty('--hh', $('top').offsetHeight + 'px')).observe($('top'));
let camGoal = null;
// The orbit camera stays inside the venue: outside it the stands hide the court. Above the
// roof line the roof is cut away so a high or top-down view still sees the court.
const STUDIO_BOUNDS = { rx: 26, rz: 26, ymax: 20 };
const roofCut = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)];
function inBounds(p) {
  const B = arena ? arena.bounds : STUDIO_BOUNDS, e = Math.hypot(p.x / B.rx, p.z / B.rz);
  if (e > 1) { p.x /= e; p.z /= e; }
  const S = B.stands, above = S ? (Math.hypot(p.x / S.sx, p.z) - S.r0) * S.slope + 1.4 : 0;
  p.y = clamp(p.y, Math.max(0.15, above), B.ymax); return p;
}
function keepCamIn() {
  inBounds(camera.position);
  const roof = arena?.bounds.roof, cut = roof != null && camera.position.y > roof;
  roofCut[0].constant = roof ?? 0; renderer.clippingPlanes = cut ? roofCut : [];
}
function frame(target, pos, instant) { camGoal = { t: new THREE.Vector3(...target), p: inBounds(new THREE.Vector3(...pos)) }; if (instant) { controls.target.copy(camGoal.t); camera.position.copy(camGoal.p); camGoal = null; } }
renderer.domElement.addEventListener('pointerdown', () => { camGoal = null; });

// Backdrop: an arena from the data, or a plain studio floor.
let arena = null, studio = null, backdropKey = '';
function studioStage() {
  const g = new THREE.Group();
  g.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a2a20, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-4, 9, 6); g.add(sun);
  const rim = new THREE.DirectionalLight(0x9fb8ff, 0.9); rim.position.set(5, 5, -7); g.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0x353e50, roughness: 0.85 })); floor.rotation.x = -Math.PI / 2; g.add(floor);
  const grid = new THREE.GridHelper(60, 60, 0xffffff, 0xffffff); grid.material.transparent = true; grid.material.opacity = 0.06; grid.position.y = 0.002; g.add(grid);
  return g;
}
function setBackdrop(key, force) {
  if (key === backdropKey && !force) return;
  backdropKey = key;
  if (arena) { arena.dispose(); arena = null; }
  if (studio) { scene.remove(studio); studio = null; }
  if (key === 'studio' || !D.arenas[key]) { studio = studioStage(); scene.add(studio); scene.background = new THREE.Color(0x12151c); scene.fog = new THREE.Fog(0x12151c, 14, 40); renderer.toneMapping = THREE.ACESFilmicToneMapping; }
  else { arena = new Arena(scene, D.arenas[key], D.items); renderer.toneMapping = D.arenas[key].surface === 'standard' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; }
  if (ENG) ENG.backdropChanged(key);
}
const surfaceStyle = () => { const A = D.arenas[backdropKey]; if (!A) return 'prime'; return A.surface === 'toon' ? 'spike' : A.venue === 'neon' ? 'neon' : 'prime'; };
const outlineOn = () => { const A = D.arenas[backdropKey]; return !!(A && A.surface === 'toon' && A.outline); };

let asset = null; const BODIES = {}; // version id -> loaded body
const bodyOf = (v) => BODIES[v] || BODIES[D.models.athlete.body] || asset;
let _rb = null; function rigBones() { if (!_rb) { _rb = []; asset.scene.traverse((o) => { if (o.isBone) _rb.push(o.name); }); } return _rb; }
const CLIPS = {}; const CLIPSRC = {};
const DUR = (n) => (CLIPS[n] ? CLIPS[n].duration : 1);
const entryDuration = e => e.basic ? movements[e.basic].duration : DUR(e.clip);
const skinCol = (s) => new THREE.Color().setHSL(0.07, 0.35, 0.36 + 0.3 * (s ?? 0.5)).multiplyScalar(1.9);
class Actor {
  constructor(kit = {}, build = [1, 1], style = surfaceStyle(), outline = outlineOn(), body) {
    this.bodyV = BODIES[body] ? body : BODIES[D.models.athlete.body] ? D.models.athlete.body : 'v1';
    const root = SU.clone(bodyOf(body).scene); this.root = root; this.bones = {}; this.mats = [];
    this.player = dressPlayer(root, kit.name, kit.slot);
    if (this.player) this.mats.push(this.player.shoes.material);
    if (this.player?.face?.iris) this.mats.push(this.player.face.eyes.material);
    root.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isSkinnedMesh) {
        o.frustumCulled = false;
        if (o.geometry.attributes.region) {
          const colors = { jersey: kit.jersey || '#ff7a1a', shorts: kit.shorts || '#1b1b2a', skin: skinCol(kit.skin) };
          o.material = o.name === 'SuperHero_Court' ? courtKit(o, style, colors, kit.num, kit.name, this.player) :
            /League/.test(o.name) ? leagueKit(o, style, colors, kit.num) : bodyMaterial(style, o.material.map, colors, o.material.aoMap);
          this.mats.push(o.material); if (!this.body || o.name === 'Body') this.body = o;
          const ow = D.models.athlete.outline;
          if (outline && ow > 0) { const ol = new THREE.SkinnedMesh(o.geometry, outlineMaterial(0x0b0810, ow)); ol.frustumCulled = false; o.parent.add(ol); ol.bind(o.skeleton, o.bindMatrix); ol.morphTargetInfluences = o.morphTargetInfluences; this.outline = ol; }
        } else if (style === 'spike' && !this.player) { const old = o.material; o.material = new THREE.MeshToonMaterial({ map: old.map, gradientMap: toonGradient(), transparent: old.transparent, alphaTest: 0.3, side: THREE.DoubleSide }); }
      }
    });
    const shoes = root.getObjectByName('Shoes'); if (shoes) this.body = shoes; // a modular body stands on its shoes (groundOffset)
    this.correctives = correctiveRig(root, this.bones);
    this.rest = restFrames(root, this.bones); this.fit = clipFit(this.bones);
    this.mixer = new THREE.AnimationMixer(root); this.acts = {}; this.used = new Set();
    this.setBuild(build); world.add(root);
    this.gy = 0; this.baseY = 0;
    this.shadow = new THREE.Mesh(SHADOW_GEO, SHADOW_MAT); this.shadow.renderOrder = 1; world.add(this.shadow);
  }
  setBuild(b) { const s = (D.models.athlete.scale || 1) * b[0]; this.root.scale.set(s, s, s); } // height only: a width scale shears a bending body
  setKit(kit) { for (const m of this.mats) { const U = m.userData.U; if (!U) continue; if (kit.jersey) U.uJersey.value.set(kit.jersey); if (kit.shorts) U.uShorts.value.set(kit.shorts); if (kit.skin != null) U.uSkin.value.copy(skinCol(kit.skin)); } }
  act(n, basic) {
    if (this.acts[n]) return this.acts[n];
    const body = bodyOf(this.bodyV);
    if (basic) body.basics ??= movementClips(body.scene);
    const c = basic ? body.basics[basic] : CLIPS[n]; if (!c) return null;
    const a = this.mixer.clipAction(basic ? c : fitClip(c, this.fit.ratio, this.fit.offset)); a.setLoop(THREE.LoopRepeat, Infinity); a.play(); a.setEffectiveWeight(0); a.timeScale = 0; this.acts[n] = a; return a;
  }
  // entries: [{clip, time, w}]
  pose(entries) {
    for (const n of this.used) this.acts[n].setEffectiveWeight(0);
    this.used.clear();
    for (const e of entries) { const key = e.basic ? '@'+e.basic : e.clip; const a = this.act(key,e.basic); if (!a) continue; a.time = e.time; a.setEffectiveWeight(e.w); this.used.add(key); }
    mixClean(this.mixer, 0);
    if (D.poseEdits) for (const e of entries) { const ed = D.poseEdits[e.clip]; if (ed && e.w > 0.001) applyEdits(this.bones, ed, e.time, e.w); }
    const solved = entries.length===1 && entries[0].basic && !Object.keys(D.poseEdits?.[entries[0].clip] || {}).length;
    const active = entries[0];
    const action = active && !active.basic && !Object.keys(D.poseEdits?.[active.clip] || {}).length ? this.acts[active.clip] : null;
    clampPose(this.root, this.bones, this.rest, solved, solved, action);
    driveCorrectives(this.correctives);
    this.gy = this.noGround || solved ? 0 : groundOffset(this, action);
    this.root.position.y = this.baseY + this.gy * this.root.scale.y;
  }
  place(x, z, yawDeg, y = 0) {
    this.baseY = y + (D.models.athlete.yOffset || 0);
    this.root.position.set(x, this.baseY + this.gy * this.root.scale.y, z); this.root.rotation.set(0, yawDeg * D2R, 0);
    if (this.shadow) this.shadow.position.set(x, 0.004, z);
  }
  dispose() { this.mixer.stopAllAction(); this.root.removeFromParent(); this.shadow?.removeFromParent(); this.mats.forEach((m) => m.dispose()); }
}
// Pose tweak: per clip, per bone, keys of [t, [lean, turn, tilt] in degrees], eased
// between keys and added on top of the clip. The game applies the same (gamedata.js).
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
function sampleKeys(K, t) {
  if (!K.length) return [0, 0, 0]; if (t <= K[0][0]) return K[0][1]; if (t >= K[K.length - 1][0]) return K[K.length - 1][1];
  let i = 0; while (K[i + 1][0] < t) i++; const a = K[i], b = K[i + 1], u = (t - a[0]) / (b[0] - a[0]), w = u * u * (3 - 2 * u);
  return [0, 1, 2].map((j) => a[1][j] + (b[1][j] - a[1][j]) * w);
}
function applyEdits(bones, ed, t, w) {
  for (const b in ed) { const bn = bones[b]; if (!bn || !ed[b].length) continue; const v = sampleKeys(ed[b], t); _e.set(v[0] * D2R * w, v[1] * D2R * w, v[2] * D2R * w); bn.quaternion.multiply(_q.setFromEuler(_e)); }
}
const SHADOW_MAT = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })() });
const SHADOW_GEO = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
// Sample a sequence of clips at time t. seq: [{clip, start, speed, loop, fade}]
function seqEntries(seq, t) {
  let i = 0; while (i < seq.length - 1 && seq[i + 1].start <= t) i++;
  const at = (e) => { const d = entryDuration(e); let x = (t - e.start) * (e.speed || 1); x = e.loop ? ((x % d) + d) % d : clamp(x, 0, d - 1e-4); return x; };
  const cur = seq[i], out = [];
  const w = i > 0 && cur.fade > 0 ? sm(clamp((t - cur.start) / cur.fade, 0, 1)) : 1;
  out.push({ clip: cur.clip, basic: cur.basic, time: at(cur), w });
  if (w < 1) out.push({ clip: seq[i - 1].clip, basic: seq[i - 1].basic, time: at(seq[i - 1]), w: 1 - w });
  return out;
}
function seqDur(seq) { const l = seq[seq.length - 1]; return l.start + entryDuration(l) / (l.speed || 1); }
function rootMotionAt(clip, t) {
  const R = ROOTMO[clip]; if (!R) return [0, 0, 0];
  const M = R.motion; if (t <= M[0][0]) return [M[0][1], M[0][2], M[0][3]];
  let i = Math.min(M.length - 2, Math.floor(t / (M[1][0] - M[0][0] || 0.05)));
  while (i > 0 && M[i][0] > t) i--; while (i < M.length - 2 && M[i + 1][0] < t) i++;
  const a = M[i], b = M[i + 1] || a; const u = b[0] > a[0] ? clamp((t - a[0]) / (b[0] - a[0]), 0, 1) : 0;
  return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
}
function partnersOf(clip) { const m = META[clip]; if (!m) return [clip]; return Object.keys(META).filter((k) => META[k].move === m.move && CLIPS[k]); }
function clipLabel(n) { const mi = (window.__MOCAP_INFO__ || {})[n]; if (mi) return mi.name; const m = META[n]; if (!m) return n.replace(/_/g, ' '); const role = n.includes('__') ? ' · ' + m.actor : ''; return m.name + role; }

// One shared clock for everything that animates in the view.
const P = { t: 0, dur: 1, playing: true, speed: 1, loop: true };
$('play').onclick = () => { P.playing = !P.playing; if (P.playing && P.t >= P.dur - 1e-3) P.t = 0; syncTr(); };
$('scrub').oninput = (e) => { P.t = (+e.target.value / 1000) * P.dur; P.playing = false; syncTr(); setTimeout(() => TAB.syncTweak && TAB.syncTweak(), 30); };
$('speed').onchange = (e) => { P.speed = +e.target.value; };
function syncTr() { $('play').textContent = P.playing ? '❚❚' : '▶'; $('scrub').value = Math.round((P.t / P.dur) * 1000); $('time').textContent = P.t.toFixed(2) + ' / ' + P.dur.toFixed(2); }
addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  if (e.key === ',' || e.key === '.') { P.playing = false; P.t = clamp(P.t + (e.key === '.' ? 1 : -1) / 30, 0, P.dur); syncTr(); }
});

// Inputs carry data-b="path.in.D" and a type; one listener writes them back.
const F = {
  text: (l, p, ph = '') => `<label class="fld"><span>${esc(l)}</span><input type="text" data-b="${p}" value="${esc(getP(D, p))}" placeholder="${esc(ph)}"></label>`,
  color: (l, p) => `<label class="fld"><span>${esc(l)}</span><span class="row" style="margin:0"><input type="color" data-b="${p}" value="${esc(getP(D, p))}"><span class="mute small">${esc(getP(D, p))}</span></span></label>`,
  num: (l, p, min, max, step) => { const v = getP(D, p); return `<label class="fld"><span>${esc(l)}</span><span class="rng"><input type="range" data-b="${p}" data-t="n" min="${min}" max="${max}" step="${step}" value="${v}"><input type="number" data-b="${p}" data-t="n" min="${min}" max="${max}" step="${step}" value="${v}"></span></label>`; },
  sel: (l, p, opts) => `<label class="fld"><span>${esc(l)}</span><select data-b="${p}" ${typeof getP(D, p) === 'number' ? 'data-t="n"' : ''}>${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(getP(D, p)) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`,
  check: (l, p) => `<label class="row" style="justify-content:space-between"><span>${esc(l)}</span><input type="checkbox" data-b="${p}" data-t="b" ${getP(D, p) ? 'checked' : ''}></label>`,
};
function onBind(e) {
  const el = e.target.closest('[data-b]'); if (!el) return;
  const p = el.dataset.b; let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.t === 'n') { v = +v; if (!isFinite(v)) return; }
  if (el.dataset.t === 'b') v = !!el.checked;
  setP(D, p, v);
  for (const o of el.parentElement.querySelectorAll(`[data-b="${CSS.escape(p)}"]`)) if (o !== el) o.value = v;
  if (el.type === 'color') { const s = el.nextElementSibling; if (s) s.textContent = v; }
  changed(p); TAB.onChange && TAB.onChange(p, e.type);
}
$('side').addEventListener('input', onBind); $('list').addEventListener('input', onBind); $('libhead').addEventListener('input', onBind);
$('side').addEventListener('change', (e) => { if (e.target.matches('select[data-b],input[type=checkbox][data-b]')) return; if (e.target.closest('[data-b]') && e.target.type === 'range') TAB.onChange && TAB.onChange(e.target.dataset.b, 'change'); });

function modal(html) { $('mbox').innerHTML = html; $('modal').style.display = 'flex'; }
function closeModal() { $('modal').style.display = 'none'; }
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
function pickFile(accept) { return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); }); }

const TABS = [];
let TAB = { id: '' };
const tab = (o) => { TABS.push(o); return o; };
const SHELL = mountShell({ $, esc, store, toast, isPhone, getTab: () => TAB, getTabs: () => TABS, go: (id) => go(id) });
function renderTabs() { SHELL.renderTabs(); }
function go(id, keep) {
  const t = TABS.find((x) => x.id === id) || TABS[0];
  if (TAB.exit) TAB.exit();
  TAB = t; renderTabs(); if (location.hash.slice(1) !== t.id) history.replaceState(null, '', '#' + t.id);
  $('lib').classList.toggle('fold', isPhone() && store.get('fold', false));
  $('wave').style.display = 'none'; $('vid').style.display = 'none'; $('tr').style.display = t.transport ? '' : 'none'; $('vtools').innerHTML = ''; $('hudl').innerHTML = '';
  clearWorld(); if (ENG) ENG.tabChanged(t); t.enter(); renderLib(); renderSide();
  document.querySelector('#tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h && h !== TAB.id && TABS.some((t) => t.id === h)) go(h); });
function renderLib() { $('libhead').innerHTML = (TAB.libHead ? TAB.libHead() : '') + (isPhone() ? `<button class="libtoggle sm" id="foldBtn">${$('lib').classList.contains('fold') ? 'Show list ▾' : 'Hide list ▴'}</button>` : ''); $('list').innerHTML = TAB.list ? TAB.list() : ''; }
const FOLD = store.get('folds', {});
function renderSide() {
  const y = $('side').scrollTop; $('side').innerHTML = TAB.side ? TAB.side() : '';
  $('side').querySelectorAll('.sec').forEach((sec, i) => { const h = sec.querySelector(':scope>h3,:scope>h2'); if (!h) return; const k = TAB.id + ':' + (sec.dataset.k || h.firstChild?.textContent?.trim() || i); sec.dataset.fk = k; if (FOLD[k] ?? sec.dataset.closed === '1') sec.classList.add('closed'); });
  $('side').scrollTop = y; TAB.afterSide && TAB.afterSide();
}
$('side').addEventListener('click', (e) => { const h = e.target.closest('.sec>h3,.sec>h2'); if (!h || e.target.closest('button,select,input,a')) return; const sec = h.parentElement; sec.classList.toggle('closed'); FOLD[sec.dataset.fk] = sec.classList.contains('closed'); store.set('folds', FOLD); });
$('libhead').addEventListener('click', (e) => { if (e.target.id === 'foldBtn') { const f = !$('lib').classList.contains('fold'); $('lib').classList.toggle('fold', f); store.set('fold', f); renderLib(); } });
let actors = [];
const extras = new THREE.Group(); scene.add(extras);
function clearWorld() { actors.forEach((a) => a.dispose()); actors = []; while (extras.children.length) { const o = extras.children.pop(); o.traverse?.((x) => { x.geometry?.dispose?.(); }); } world.clear(); }
function rebuildAll() { const keep = TAB.id; setBackdrop(backdropKey, true); go(keep); }
function hud(title, sub) { $('hudl').innerHTML = `<div class="badge"><b>${esc(title)}</b>${sub ? `<span class="mute">${esc(sub)}</span>` : ''}</div>`; }
function backdropSelect(cur) { return `<select id="bd" aria-label="Backdrop"><option value="studio">Studio</option>${Object.entries(D.arenas).map(([k, a]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>`; }
$('vtools').addEventListener('change', (e) => { if (e.target.id === 'bd') { store.set('bd.' + TAB.id, e.target.value); setBackdrop(e.target.value); TAB.rebuild ? TAB.rebuild() : null; } });
function ring(r, color, y = 0.02, w = 0.04, op = 0.85) { const m = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.01, r - w), r, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })); m.position.y = y; return m; }

// ============================================================= ANIMATIONS ==
const TWEAK_BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const basicNames = {
  idle:'Standing', walk:'Walk', walkStop:'Walk · start and stop', run:'Run', runStop:'Run · start and stop',
  raidReady:'Raider ready', coverReady:'Defender ready', stage:'Step into position · raider', set:'Step into position · defender', wave:'Friendly wave',
};
// Keep the saved clip IDs, including custom assignments and imported takes.
// Only the stock roster slots use the match sampler. All clips remains the source library.
const matchMoves = {raider_walk:'walk', raider_run:'run', raider_idle:'raidReady', def_ready:'coverReady'};
function slotMotion(slot) {
  const name = matchMoves[slot];
  if (name && hasRoster(D.models.athlete.body) && DATA.SLOTS.find(d=>d.id===slot)?.clip === D.slots[slot].clip) return name;
}
const AN = { mode: 'basics', slot: store.get('an.slot', 'raider_toe_touch'), clip: null, q: '', partners: true, travel: true, skel: false, cmp: '', from: '', tb: 'spine_02' };
let skelHelpers = [];
function animSeq() {
  const s = D.slots[AN.slot];
  if (AN.mode === 'slots' && s) {
    const current = { clip:s.clip, basic:slotMotion(AN.slot), start:0, speed:s.speed, loop:false };
    if (!AN.from || !D.slots[AN.from]) return [current];
    const f = D.slots[AN.from];
    const previous = {clip:f.clip, basic:slotMotion(AN.from), start:0, speed:f.speed, loop:f.loop};
    current.start = Math.max(.2,entryDuration(previous)/f.speed - s.fade*.5);
    current.fade = s.fade;
    return [previous,current];
  }
  return [{ clip: AN.clip, start: 0, speed: 1, loop: false }];
}
function curClip() { return AN.mode === 'slots' ? D.slots[AN.slot]?.clip : AN.clip; }
function jointPanel() {
  return `<div class="sec"><h3>Joint angles</h3><table id="jointAngles"><thead><tr><th></th><th>Left</th><th>Right</th></tr></thead><tbody>${
    ['Clavicle lift','Shoulder forward','Arm raise','Elbow bend','Forearm roll','Wrist bend','Middle finger','Hip flexion','Knee bend','Ankle pitch']
      .map(label=>`<tr><td style="text-align:left">${label}</td><td data-joint="l"></td><td data-joint="r"></td></tr>`).join('')
  }</tbody></table></div>`;
}
const anTab = tab({
  id: 'animations', name: 'Animations', transport: true,
  enter() {
    if (!AN.clip) AN.clip = curClip() || 'KB_raid_toe_touch__raider';
    setBackdrop(store.get('bd.animations', 'studio')); this.rebuild(true);
  },
  rebuild(reframe) {
    actors.forEach((a) => a.dispose()); actors = []; skelHelpers.forEach((h) => h.removeFromParent()); skelHelpers = [];
    this.syncTweak = null;
    this.lanes = [];
    this.follow = this.carried = 0;
    if (AN.mode==='basics') {
      basicInspector.rebuild(reframe);
      return;
    }
    basicInspector.exit();
    $('vtools').innerHTML = backdropSelect(backdropKey) + `<button id="anSk" class="${AN.skel ? 'on' : ''}">Skeleton</button><button id="anCam">Reframe</button>`;
    const clip = curClip(); if (!clip || !CLIPS[clip]) { hud('No clip', clip ? `"${clip}" is not loaded` : ''); return; }
    const seq = animSeq();
    const lanes = [];
    const T0 = D.squads[0], T1 = D.squads[1];
    const counts = [0,0];
    const kitFor = team => {
      const side = team ? 1 : 0, t = side ? T1 : T0;
      const slot = counts[side]++ + (side ? 2 : 0);
      const p = t.players[slot % t.players.length];
      return { jersey:t.color, shorts:t.alt, skin:p?.skin, name:p?.name, num:p?.num, slot:side*7+slot };
    };
    const main = { seq, team: META[clip]?.team || 0, start: [0, 0, META[clip]?.start?.[2] ?? 90], travel: true };
    const parts = AN.partners ? partnersOf(clip) : [clip];
    const mainSt = META[clip]?.start || [0, 0, 90], gap = (D.partnerGap || {})[META[clip]?.move];
    for (const pc of parts) {
      const m = META[pc]; let st = m ? m.start : [0, 0, 90];
      if (gap && pc !== clip) { const dx = st[0] - mainSt[0], dz = st[1] - mainSt[1], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l; st = [st[0] + ux * gap[0] - uz * gap[1], st[1] + uz * gap[0] + ux * gap[1], st[2]]; }
      if (pc === clip) { main.start = st; lanes.push(main); }
      else lanes.push({ seq: [{ clip: pc, start: seq[seq.length - 1].start, speed: seq[seq.length - 1].speed, loop: false }], team: m.team, start: st, travel: true, partner: true });
    }
    if (AN.cmp && CLIPS[AN.cmp]) lanes.push({ seq: [{ clip: AN.cmp, start: 0, speed: 1, loop: false }], team: META[AN.cmp]?.team || 0, start: [0, -2.4, META[AN.cmp]?.start?.[2] ?? 90], travel: true, cmp: true });
    for (const L of lanes) { L.actor = new Actor(kitFor(L.team)); actors.push(L.actor); if (AN.skel) { const h = new THREE.SkeletonHelper(L.actor.root); extras.add(h); skelHelpers.push(h); } }
    this.lanes = lanes;
    P.dur = Math.max(...lanes.map((L) => seqDur(L.seq))); if (P.t > P.dur) P.t = 0; P.playing = true; syncTr();
    hud(AN.mode === 'slots' ? (DATA.SLOTS.find((s) => s.id === AN.slot)?.name || AN.slot) : clipLabel(clip), (seq.at(-1).basic ? 'Basics · '+movements[seq.at(-1).basic].label : clip) + (AN.from ? '  ·  transition test' : ''));
    $('hudl').insertAdjacentHTML('beforeend', '<div class="badge fs" id="fsPill" title="Average speed of a foot that is on the mat">Measuring feet…</div>'); this.fs = null;
    if (reframe) this.frame();
    $('anSk').onclick = () => { AN.skel = !AN.skel; this.rebuild(); };
    $('anCam').onclick = () => this.frame();
  },
  frame() {
    const xs = (this.lanes || []).map((L) => L.start[0]), zs = (this.lanes || []).map((L) => L.start[1]);
    const cx = this.follow + (xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0), cz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
    const span = Math.max(2, (Math.max(...xs, 0) - Math.min(...xs, 0)) + 2, (Math.max(...zs, 0) - Math.min(...zs, 0)) + 2);
    const ak = clamp(1.25 / Math.max(0.3, camera.aspect), 1, 2.4); const d = (2.2 + span * 1.1) * ak * (isPhone() ? 1.25 : 1);
    if (AN.cmp && TAB === anTab) frame([cx + 0.3, 0.9, cz], [cx + 0.3 - d * 0.62, 1.6 + span * 0.15, cz + d * 0.78]); else frame([cx + 0.3, 0.9, cz], [cx + 0.6, 1.6 + span * 0.15, cz + d]);
  },
  bindTweak(S, clip) {
    const sel = S.querySelector('#ptB'); if (!sel) return;
    const tNow = () => { const e = (this.mainEnt || []).find((x) => x.clip === clip) || (this.mainEnt || [])[0]; return e ? Math.round(e.time * 20) / 20 : 0; };
    const keys = () => ((D.poseEdits = D.poseEdits || {})[clip] = D.poseEdits[clip] || {});
    const sync = () => { const K = (keys()[AN.tb] || []); const v = sampleKeys(K, tNow()); [['ptP', 0], ['ptY', 1], ['ptR', 2]].forEach(([id, j]) => { S.querySelector('#' + id).value = Math.round(v[j]); S.querySelector('#' + id + 'V').textContent = Math.round(v[j]) + '°'; }); };
    this.syncTweak = sync;
    sel.onchange = (e) => { AN.tb = e.target.value.replace(' •', ''); sync(); };
    ['ptP', 'ptY', 'ptR'].forEach((id) => S.querySelector('#' + id).oninput = () => {
      P.playing = false; syncTr(); const t = tNow(), v = ['ptP', 'ptY', 'ptR'].map((x) => +S.querySelector('#' + x).value);
      ['ptP', 'ptY', 'ptR'].forEach((x, j) => { S.querySelector('#' + x + 'V').textContent = v[j] + '°'; });
      const K = keys()[AN.tb] = keys()[AN.tb] || []; const k = K.find((x) => Math.abs(x[0] - t) < 0.026); if (k) k[1] = v; else { K.push([t, v]); K.sort((a, b) => a[0] - b[0]); }
      clearTimeout(this.ptH); this.ptH = setTimeout(() => changed(), 300);
    });
    S.querySelector('#ptDel').onclick = () => { const K = keys()[AN.tb]; if (!K) return; const t = tNow(); const i = K.findIndex((x) => Math.abs(x[0] - t) < 0.026); if (i >= 0) K.splice(i, 1); if (!K.length) delete keys()[AN.tb]; changed(); sync(); };
    S.querySelector('#ptClr').onclick = () => { delete keys()[AN.tb]; changed(); renderSide(); };
    const all = S.querySelector('#ptAll'); if (all) all.onclick = () => { delete D.poseEdits[clip]; changed(); renderSide(); };
    sync();
  },
  // Foot slide: how fast a foot moves while it is on the mat (studio meter).
  footSlide(dt) {
    const L = this.lanes?.find(l=>!l.partner && !l.cmp); if (!L || !P.playing || dt <= 0) { return; }
    const A = L.actor; A.root.updateMatrixWorld(true); const v = new THREE.Vector3();
    const current = this.mainEnt?.[0], gait = movements[current?.basic]?.gait;
    this.fs = this.fs || { prev: {}, sum: 0, n: 0, t: 0 };
    for (const n of ['ball_l', 'ball_r']) { const b = A.bones[n]; if (!b) continue; b.getWorldPosition(v); const p = this.fs.prev[n];
      // During heel strike the ball is rotating toward the ground. Only
      // measure its slide during the known forefoot contact interval.
      if (gait) {
        const phase = (current.time/gait.period + (n==='ball_r' ? .5 : 0))%1;
        if (phase<.11 || phase>gait.support) { delete this.fs.prev[n]; continue; }
      }
      if (p && v.y < 0.09 && p.y < 0.09) { const sp = Math.hypot(v.x - p.x, v.z - p.z) / dt; if (sp < 6) { this.fs.sum += sp; this.fs.n++; } }
      this.fs.prev[n] = v.clone(); }
    this.fs.t += dt; if (this.fs.t > 0.5) { this.fs.t = 0; const avg = this.fs.n ? this.fs.sum / this.fs.n : 0; const el = $('fsPill'); if (el) { el.textContent = (avg < 0.12 ? 'Feet planted' : avg < 0.3 ? 'Some foot slide' : 'Feet sliding') + ' · ' + avg.toFixed(2) + ' m/s'; el.className = 'badge fs ' + (avg < 0.12 ? 'ok' : avg < 0.3 ? 'mid' : 'bad'); } this.fs.sum *= 0.5; this.fs.n *= 0.5; }
  },
  exit() { basicInspector.exit(); },
  wrap() {
    const lane = this.lanes?.[0], gait = movements[lane?.seq[0].basic]?.gait;
    if (gait && !AN.from && !AN.cmp && AN.travel && backdropKey==='studio') {
      this.carried = (this.carried+gait.stride*lane.actor.root.scale.y)%1;
      if (this.fs) this.fs.prev = {};
    }
  },
  update(dt) {
    if (AN.mode==='basics') {
      basicInspector.update(dt);
      this.jointReadout();
      return;
    }
    for (const L of this.lanes || []) {
      const ent = seqEntries(L.seq, P.t); L.actor.pose(ent); if (!L.partner && !L.cmp) this.mainEnt = ent;
      let [x, z, yaw] = L.start;
      if (AN.travel && L.travel) {
        // travel comes from the clip that is playing (the later one during a crossfade)
        const e = ent[0];
        const gait = movements[e.basic]?.gait;
        const mo = e.basic ? [0, gait ? this.carried+gait.stride*e.time/gait.period*L.actor.root.scale.y : 0, 0] : rootMotionAt(e.clip,e.time);
        // Continue from the previous stride when previewing a blend.
        const prev = L.seq[0], from = movements[prev.basic]?.gait;
        if (from && L.seq.length>1 && P.t>=L.seq[1].start)
          mo[1] += L.seq[1].start*prev.speed*from.stride/from.period*L.actor.root.scale.y;
        const y0 = yaw * D2R, c = Math.cos(y0), s = Math.sin(y0);
        x += -c * mo[0] + s * mo[1]; z += s * mo[0] + c * mo[1]; yaw += mo[2];
      }
      L.actor.place(x, z, yaw);
      if (L.actor.player?.face && dt) updateFace(L.actor.player.face,dt,{active:true});
      if (L === this.lanes[0] && !AN.from && !AN.cmp && movements[ent[0].basic]?.gait) {
        const travel = x-L.start[0], delta = travel-this.follow;
        controls.target.x += delta; camera.position.x += delta;
        if (camGoal) { camGoal.t.x += delta; camGoal.p.x += delta; }
        this.follow = travel;
      }
    }
    if (this.lanes && AN.travel && !AN.from && !AN.cmp) partnerContact(this.lanes, P.t, D.poseEdits);
    this.footSlide(dt);
    this.jointReadout();
  },
  jointReadout() {
    const table = $('jointAngles'), a = this.lanes?.find(l=>!l.partner && !l.cmp)?.actor || actors[0];
    if (!table || !a || table.closest('.closed')) return;
    const angles = measure(a.root,a.bones,a.rest);
    if (!angles.middle_02_l || !angles.middle_02_r) { table.hidden=true; return; }
    const point = n => a.bones[n].getWorldPosition(new THREE.Vector3());
    for (const side of ['l','r']) {
      const p = n => point(n+'_'+side), sign = side==='l' ? 1 : -1;
      const bend = (u,v,w) => p(v).sub(p(u)).angleTo(p(w).sub(p(v)))/D2R;
      const clavicle = angles['clavicle_'+side], arm = angles['lowerarm_'+side];
      const values = [clavicle[2]*sign,-clavicle[1]*sign,
        p('lowerarm').sub(p('upperarm')).angleTo(point('pelvis').sub(point('neck_01')))/D2R,
        bend('upperarm','lowerarm','hand'),arm[0],bend('lowerarm','hand','middle_01'),
        -sign*angles['middle_02_'+side][2],-angles['thigh_'+side][1],bend('thigh','calf','foot'),angles['foot_'+side][1]];
      table.querySelectorAll('[data-joint="'+side+'"]').forEach((cell,i) => {
        const str = Math.round(values[i])+'°';
        if (cell.textContent!==str) cell.textContent=str;
      });
    }
  },
  libHead() {
    return `<div class="chips"><button class="${AN.mode !== 'clips' ? 'on' : ''}" data-mode="slots">Game actions</button><button class="${AN.mode === 'clips' ? 'on' : ''}" data-mode="clips">All clips (${Object.keys(CLIPS).length})</button></div>
      <input type="search" id="anQ" placeholder="Search moves" value="${esc(AN.q)}" aria-label="Search moves">`;
  },
  list() {
    const q = AN.q.toLowerCase(); const hit = (s) => !q || s.toLowerCase().includes(q);
    if (AN.mode !== 'clips') {
      const basics = Object.entries(basicNames).filter(([,name])=>hit(name+' basics')).map(([key,name])=>
        `<button class="it ${AN.mode==='basics' && key===basicState.clip ? 'on':''}" data-basic="${key}"><span class="dot" style="background:var(--acc)"></span><span>${name}</span></button>`).join('');
      return (basics ? '<div class="grp">Basics</div>'+basics : '') + DATA.SLOT_GROUPS.map(([g, gn]) => {
        const rows = DATA.SLOTS.filter((s) => s.group === g && hit(s.name + ' ' + D.slots[s.id].clip)).map((s) => {
          const c = D.slots[s.id].clip, ok = !!CLIPS[c], nv = D.videos.filter((v) => v.slot === s.id).length;
          return `<button class="it ${AN.mode==='slots' && s.id === AN.slot ? 'on' : ''}" data-slot="${s.id}"><span class="dot" style="background:${ok ? (c.startsWith('KB_') ? 'var(--acc)' : '#6b7486') : 'var(--bad)'}"></span><span>${esc(s.name)}${['raider_walk','raider_run'].includes(s.id)?' · game slot':''}<small>${esc(ok ? clipLabel(c) : 'missing: ' + c)}</small></span>${nv ? `<span class="tag">▶ ${nv}</span>` : ''}</button>`;
        }).join('');
        return rows ? `<div class="grp">${gn}</div>${rows}` : '';
      }).join('');
    }
    const groups = {};
    for (const n of Object.keys(CLIPS)) {
      const g = CLIPSRC[n] === 'kabaddi' ? 'Kabaddi moves: ' + ({ base: 'stances', raid: 'raiding', def: 'defending', fall: 'falls', cel: 'celebrations', chars: 'stances' }[META[n]?.group] || 'other') : CLIPSRC[n] === 'mocap' ? 'Real mocap (CMU, retargeted)' : CLIPSRC[n] === 'base' ? 'Base mocap (Quaternius)' : 'Loaded: ' + CLIPSRC[n];
      if (!hit(n + ' ' + clipLabel(n))) continue; (groups[g] = groups[g] || []).push(n);
    }
    return Object.entries(groups).map(([g, ns]) => `<div class="grp">${esc(g)}<span class="small">${ns.length}</span></div>` + ns.map((n) => `<button class="it ${n === AN.clip ? 'on' : ''}" data-clip="${esc(n)}"><span>${esc(clipLabel(n))}<small>${esc(n)} · ${DUR(n).toFixed(2)} s</small></span></button>`).join('')).join('');
  },
  side() {
    if (AN.mode==='basics') return basicInspector.side() + jointPanel();
    const clip = curClip(); const m = META[clip]; const s = D.slots[AN.slot]; const SD = DATA.SLOTS.find((x) => x.id === AN.slot);
    const clipOpts = Object.keys(CLIPS).map((n) => [n, clipLabel(n) + '  (' + n + ')']);
    const basic = AN.mode==='slots' && slotMotion(AN.slot);
    const vids = AN.mode === 'slots' ? D.videos.filter(v => v.slot === AN.slot)
      .sort((a, b) => Number(b.check === 'eye') - Number(a.check === 'eye')) : [];
    let h = `<div class="sec" data-k="about" data-closed="1"><h3>About: ${esc(AN.mode === 'slots' ? SD?.name : clipLabel(clip))}</h3><div class="mute small">${esc(clip || '')} · ${clip && CLIPS[clip] ? (basic ? movements[basic].duration : DUR(clip)).toFixed(2) + ' s' : 'not loaded'} · ${esc(CLIPSRC[clip] || '')}</div>${m?.real ? `<p>${esc(m.real)}</p>` : ''}</div>`;
    if (AN.mode === 'slots' && s) {
      h += `<div class="sec"><h3>What the game plays</h3>
        ${F.sel('Clip', `slots.${AN.slot}.clip`, basic ? clipOpts.map(([id,label])=>[id,id===clip?'Basics · '+basicNames[basic]:label]) : clipOpts)}
        ${F.num('Speed', `slots.${AN.slot}.speed`, 0.2, 2.5, 0.05)}
        ${F.num('Blend in (s)', `slots.${AN.slot}.fade`, 0, 0.8, 0.01)}
        ${F.check('Loops', `slots.${AN.slot}.loop`)}
        <label class="fld"><span>Test blend from</span><select id="anFrom"><option value="">(none)</option>${DATA.SLOTS.filter((x) => x.id !== AN.slot).map((x) => `<option value="${x.id}" ${x.id === AN.from ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <div class="row"><button class="sm" id="anReset">Reset to default</button></div></div>`;
      const vers = (DATA.VERSIONS.clips[AN.slot] || []).filter((c) => CLIPS[c]);
      if (vers.length > 1) h += `<div class="sec"><h3>Versions of this move</h3>${vers.map((c, i) => { const cur = s.clip === c; return `<div class="take ${cur ? 'cur' : ''}"><span>v${i + 1} · ${esc(clipLabel(c))}<br><small class="mute">${CLIPSRC[c] === 'mocap' ? 'real mocap, CMU' : 'hand-made'} · ${DUR(c).toFixed(2)} s</small></span>${cur ? '<b>In game</b>' : `<button class="sm ${AN.cmp === c ? 'on' : ''}" data-vcmp="${esc(c)}">Compare</button><button class="sm ghost" data-vuse="${esc(c)}">Use</button>`}</div>`; }).join('')}<p class="small mute">Compare plays both side by side on one timeline.</p></div>`;
    } else {
      h += `<div class="sec"><h3>Use this clip for</h3><label class="fld"><span>Game action</span><select id="anAssign"><option value="">Choose…</option>${DATA.SLOTS.map((x) => `<option value="${x.id}">${esc(x.name)} (now: ${esc(clipLabel(D.slots[x.id].clip))})</option>`).join('')}</select></label></div>`;
    }
    const pe = (D.poseEdits || {})[clip] || {}, nk = Object.values(pe).reduce((n, K) => n + K.length, 0);
    h += `<div class="sec" data-k="tweak" data-closed="1"><h3>Pose tweak${nk ? ` <span class="tag">${nk} keys</span>` : ''}</h3><p class="small mute">Pause, pick a bone and bend it. Each change sets a key at this moment and the pose eases between keys. Edits belong to the clip <code>${esc(clip)}</code> and the game applies them too.</p>
      <label class="fld"><span>Bone</span><select id="ptB">${TWEAK_BONES.filter((b) => rigBones().includes(b)).map((b) => `<option ${b === AN.tb ? 'selected' : ''}>${b}${pe[b] ? ' •' : ''}</option>`).join('')}</select></label>
      ${[['ptP', 'Bend'], ['ptY', 'Twist'], ['ptR', 'Tilt']].map(([id, l]) => `<label class="fld"><span>${l}</span><div class="rng"><input type="range" id="${id}" min="-60" max="60" step="1"><output id="${id}V" class="mono small">0°</output></div></label>`).join('')}
      <div class="row"><button class="sm" id="ptDel">Remove key here</button><button class="sm ghost" id="ptClr">Clear this bone</button>${nk ? '<button class="sm ghost" id="ptAll">Clear all</button>' : ''}</div></div>`;
    const mv = META[clip]?.move, gp = (D.partnerGap || {})[mv];
    if (AN.partners && partnersOf(clip).length > 1) h += `<div class="sec" data-k="spacing"${gp ? '' : ' data-closed="1"'}><h3>Partner spacing</h3>${gp ? F.num('Further apart (m)', `partnerGap.${mv}.0`, -0.3, 0.5, 0.01) + F.num('Sideways (m)', `partnerGap.${mv}.1`, -0.3, 0.3, 0.01) : `<div class="row"><button class="sm" id="anGap">Adjust spacing for this move</button></div>`}<p class="small mute">Moves the partners for this move in the game too (data.partnerGap).</p></div>`;
    h += `<div class="sec"><h3>View</h3>
      <label class="row" style="justify-content:space-between"><span>Partners</span><input type="checkbox" id="anPart" ${AN.partners ? 'checked' : ''}></label>
      <label class="row" style="justify-content:space-between"><span>Root motion</span><input type="checkbox" id="anTrav" ${AN.travel ? 'checked' : ''}></label>
      <label class="fld"><span>Compare with</span><select id="anCmp"><option value="">(nothing)</option>${clipOpts.map(([v, t]) => `<option value="${esc(v)}" ${v === AN.cmp ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      </div>`;
    if (AN.mode === 'slots') h += `<div class="sec"><h3>Reference video <button class="sm" id="anVids">Open library</button></h3>${vids.length ? vids.map(videoCard).join('') : '<p class="mute">No reference clips for this action yet. Add one in the Videos tab.</p>'}</div>`;
    h += `<div class="sec" data-closed="1"><h3>Load more clips</h3><p class="small mute">A .glb or .gltf with animations for the same rig (bones named like <code>pelvis</code>, <code>spine_01</code>, <code>thigh_l</code>). New mocap clips from the animation thread load here.</p>
      <div class="row"><button id="anImp">Load clip file…</button>${CAP.files ? '<button id="anProj">From project files…</button>' : ''}</div>
      ${(D.clipFiles || []).length ? `<p class="small mute">Clip files the game loads: ${D.clipFiles.map(esc).join(', ')}</p>` : ''}</div>`;
    return h + jointPanel();
  },
  afterSide() {
    if (AN.mode==='basics') return basicInspector.afterSide();
    const S = $('side');
    S.querySelector('#anPart').onchange = (e) => { AN.partners = e.target.checked; this.rebuild(true); };
    S.querySelector('#anTrav').onchange = (e) => { AN.travel = e.target.checked; };
    S.querySelector('#anCmp').onchange = (e) => { AN.cmp = e.target.value; this.rebuild(true); };
    this.bindTweak(S, curClip());
    const ag = S.querySelector('#anGap'); if (ag) ag.onclick = () => { const mv = META[curClip()]?.move; (D.partnerGap = D.partnerGap || {})[mv] = [0, 0]; changed(); renderSide(); };
    S.querySelectorAll('[data-vcmp]').forEach((b) => b.onclick = () => { AN.cmp = AN.cmp === b.dataset.vcmp ? '' : b.dataset.vcmp; this.rebuild(true); renderSide(); });
    S.querySelectorAll('[data-vuse]').forEach((b) => b.onclick = () => { D.slots[AN.slot].clip = b.dataset.vuse; AN.cmp = ''; changed(); renderLib(); this.rebuild(true); renderSide(); });
    const fr = S.querySelector('#anFrom'); if (fr) fr.onchange = (e) => { AN.from = e.target.value; P.t = 0; this.rebuild(); };
    const rs = S.querySelector('#anReset'); if (rs) rs.onclick = () => { const d = DATA.SLOTS.find((x) => x.id === AN.slot); D.slots[AN.slot] = { clip: d.clip, speed: d.speed, fade: d.fade, loop: d.loop }; changed(); this.rebuild(); renderSide(); renderLib(); };
    const as = S.querySelector('#anAssign'); if (as) as.onchange = (e) => { if (!e.target.value) return; D.slots[e.target.value].clip = AN.clip; changed(); toast('"' + DATA.SLOTS.find((x) => x.id === e.target.value).name + '" now plays ' + clipLabel(AN.clip)); renderSide(); };
    const vb = S.querySelector('#anVids'); if (vb) vb.onclick = () => {
      const first = S.querySelector('[data-vopen]');
      if (!first) return toast('No reference for this action yet. Add a clip in Videos.');
      first.click();
     };
    S.querySelector('#anImp').onclick = async () => { const f = await pickFile('.glb,.gltf'); if (f) importClipFile(f); };
    const pj = S.querySelector('#anProj'); if (pj) pj.onclick = () => projectPicker(/\.glb$/i, (p) => loadProjectClip(p));
    bindVideoCards(S);
  },
  onChange(p, ev) { if (p.startsWith('partnerGap.')) { this.rebuild(); return; } if (p.startsWith('slots.')) { if (p.endsWith('.clip')) { this.rebuild(true); renderLib(); } else this.rebuild(); } },
});
$('libhead').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b && TAB === anTab) { AN.mode = b.dataset.mode==='slots' ? 'basics' : 'clips'; AN.from = ''; P.t=0; P.playing=true; anTab.rebuild(true); renderLib(); renderSide(); } });
$('libhead').addEventListener('input', (e) => { if (e.target.id === 'anQ') { AN.q = e.target.value; $('list').innerHTML = anTab.list(); } });
$('list').addEventListener('click', (e) => {
  if (TAB !== anTab) return;
  const s = e.target.closest('[data-slot]'); const c = e.target.closest('[data-clip]');
  const basic = e.target.closest('[data-basic]');
  if (basic) { AN.mode='basics'; basicState.clip=basic.dataset.basic; AN.from=''; P.playing=true; }
  else if (s) { AN.mode='slots'; AN.slot = s.dataset.slot; store.set('an.slot', AN.slot); AN.from = ''; }
  else if (c) AN.clip = c.dataset.clip; else return;
  P.t = 0; $('list').querySelectorAll('.it.on').forEach((x) => x.classList.remove('on')); (basic || s || c).classList.add('on');
  anTab.rebuild(true); renderSide(); if (isPhone()) scrollTo({ top: 0, behavior: 'smooth' });
});

async function addClipsFromGLB(buf, src) {
  const g = await new GLTFLoader().parseAsync(buf, '');
  const want = new Set(rigBones());
  let n = 0, miss = new Set();
  for (const a of g.animations) {
    // keep tracks whose bone exists on the rig (bind by bone name)
    a.tracks = a.tracks.filter((t) => { const b = t.name.split('.')[0]; if (want.has(b)) return true; miss.add(b); return false; });
    if (!a.tracks.length) continue;
    CLIPS[a.name] = a; CLIPSRC[a.name] = src; n++;
  }
  return { n, miss: [...miss] };
}
async function importClipFile(f) {
  try { const r = await addClipsFromGLB(await f.arrayBuffer(), f.name); toast(r.n ? `Loaded ${r.n} clips from ${f.name}` + (r.miss.length ? ` (${r.miss.length} bones not on the rig were skipped)` : '') : 'No clips for this rig in that file'); AN.mode = 'clips'; renderLib(); renderSide(); }
  catch (e) { toast('Could not read that file: ' + e.message); }
}
async function loadProjectClip(path, quiet) {
  try {
    const r = await CAP.files.read(path); const res = await addClipsFromGLB(r.bytes.buffer ? r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength) : r.bytes, path.split('/').pop());
    if (!quiet) toast(`Loaded ${res.n} clips from ${path}`);
    D.clipFiles = [...new Set([...(D.clipFiles || []), path])]; if (!quiet) changed();
    if (TAB === anTab) { renderLib(); renderSide(); }
  } catch (e) { if (!quiet) toast('Could not load ' + path + ': ' + (e.code || e.message)); }
}
async function projectPicker(re, onPick) {
  if (!CAP.files) return;
  modal(`<h3>Project files</h3><p class="mute">Looking in the project's kabaddi folder…</p>`);
  try {
    let out = [], cursor; let guard = 0;
    do { const r = await CAP.files.list({ path: 'kabaddi', recursive: true, cursor }); out = out.concat(r.entries || r.files || []); cursor = r.cursor || r.nextCursor; } while (cursor && ++guard < 10);
    const hits = out.map((e) => e.path || e.name).filter((p) => p && re.test(p));
    modal(`<h3>Pick a file</h3>${hits.length ? hits.map((p) => `<button class="it" data-pp="${esc(p)}">${esc(p)}</button>`).join('') : '<p class="mute">No matching files.</p>'}<div class="row"><button data-close>Close</button></div>`);
    $('mbox').onclick = (e) => { const b = e.target.closest('[data-pp]'); if (b) { closeModal(); onPick(b.dataset.pp); } };
  } catch (e) { modal(`<h3>Couldn't read the project</h3><p class="mute">${esc(e.code || e.message)}</p><div class="row"><button data-close>Close</button></div>`); }
}

// ================================================================ PLAYERS ==
const PL = { team: store.get('pl.team', 0), sel: store.get('pl.sel', 0), both: true };
const SPOT = { 'Raider': [-1.2, 0], 'Left corner': [4.7, -3.7], 'Left cover': [3.9, -1.7], 'Centre': [3.6, 0], 'Right cover': [3.9, 1.7], 'Right corner': [4.7, 3.7], 'All-rounder': [5.6, 0] };
function spots(team) {
  const used = {}; return team.players.map((p) => { const base = SPOT[p.role] || [5, 0]; const k = p.role; const n = used[k] = (used[k] || 0) + 1; return [base[0] + (n - 1) * 0.6, base[1] + (n - 1) * (p.role === 'Raider' ? 1.4 : 0.8)]; });
}
const plTab = tab({
  id: 'players', name: 'Players', transport: false,
  enter() { setBackdrop(store.get('bd.players', 'studio')); this.rebuild(true); },
  rebuild(reframe) {
    actors.forEach((a) => a.dispose()); actors = []; extras.clear();
    $('vtools').innerHTML = backdropSelect(backdropKey) + `<button id="plBoth" class="${PL.both ? 'on' : ''}">Both teams</button>`;
    $('plBoth').onclick = () => { PL.both = !PL.both; this.rebuild(); };
    this.cast = [];
    const teams = PL.both ? [PL.team, 1 - PL.team] : [PL.team];
    for (const ti of teams) {
      const T = D.squads[ti], sp = spots(T), side = ti === PL.team ? 1 : -1;
      T.players.forEach((p, i) => {
        const raider = p.role === 'Raider';
        const a = new Actor({ jersey: T.color, shorts: T.alt, num: p.num, skin: p.skin, name: p.name, slot: ti*7+i }, DATA.BUILDS[p.build]?.s || [1, 1]); actors.push(a);
        const [x, z] = sp[i]; a.place(side * x, side * z, (raider ? 90 : -90) * side);
        const slot = D.slots[raider ? 'raider_idle' : 'def_ready'];
        this.cast.push({ a, clip: slot.clip, off: i * 0.37 + ti, ti, i });
        if (ti === PL.team && i === PL.sel) { const r = ring(0.55, 0xffd23f); r.position.set(side * x, 0.02, side * z); extras.add(r); this.selPos = [side * x, side * z]; }
      });
    }
    const p = D.squads[PL.team].players[PL.sel];
    hud(p ? `#${p.num} ${p.name}` : '', p ? `${p.role} · ${D.squads[PL.team].name}` : '');
    if (reframe) this.focus();
  },
  focus() { const [x, z] = this.selPos || [0, 0]; const k = isPhone() ? 1.35 : 1; frame([x * 0.7, 0.9, z * 0.7], [x * 0.7 - 1.5 * k, 2.6 * k, z * 0.7 + 6.4 * k]); },
  update(dt) { const t = performance.now() / 1000; for (const c of this.cast || []) { const d = DUR(c.clip); c.a.pose([{ clip: c.clip, time: (t + c.off) % d, w: 1 }]); } },
  libHead() { return `<div class="chips">${D.squads.map((t, i) => `<button data-team="${i}" class="${i === PL.team ? 'on' : ''}"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(t.color)};margin-right:6px"></span>${esc(t.short)}</button>`).join('')}</div>`; },
  list() {
    const T = D.squads[PL.team];
    return `<div class="grp">${esc(T.name)}</div>` + T.players.map((p, i) => {
      const ovr = Math.round(DATA.RATINGS.reduce((s, [k]) => s + (+p[k] || 0), 0) / DATA.RATINGS.length);
      return `<button class="it ${i === PL.sel ? 'on' : ''}" data-pl="${i}"><span class="dot" style="background:${esc(T.color)}"></span><span>#${esc(p.num)} ${esc(p.name)}<small>${esc(p.role)} · ${esc(DATA.BUILDS[p.build]?.name || '')}</small></span><span class="tag">${ovr}</span></button>`;
    }).join('') + `<div class="row" style="padding:8px"><button class="sm" id="plAdd">Add player</button></div>`;
  },
  side() {
    const ti = PL.team, T = D.squads[ti], p = T.players[PL.sel]; const b = `squads.${ti}.players.${PL.sel}`;
    let h = `<div class="sec"><h3>Team</h3>${F.text('Name', `squads.${ti}.name`)}${F.text('Short name', `squads.${ti}.short`)}${F.color('Jersey', `squads.${ti}.color`)}${F.color('Shorts', `squads.${ti}.alt`)}</div>`;
    if (p) {
      h += `<div class="sec"><h3>Player <button class="sm ghost" id="plDel">Remove</button></h3>${F.text('Name', b + '.name')}${F.num('Number', b + '.num', 0, 99, 1)}${F.sel('Role', b + '.role', DATA.ROLES.map((r) => [r, r]))}${F.sel('Build', b + '.build', Object.entries(DATA.BUILDS).map(([k, v]) => [k, `${v.name} (${v.s[0]}× tall, ${v.s[1]}× wide)`]))}${F.num('Skin tone', b + '.skin', 0, 1, 0.01)}</div>
      <div class="sec"><h3>Ratings (0–99)</h3>${DATA.RATINGS.map(([k, l]) => F.num(l, `${b}.${k}`, 0, 99, 1)).join('')}<p class="small mute">The game turns these into run speed, grip, escape chance, reach and stamina.</p></div>`;
    }
    return h;
  },
  afterSide() {
    const d = $('side').querySelector('#plDel'); if (d) d.onclick = () => { const T = D.squads[PL.team]; if (T.players.length <= 1) return; T.players.splice(PL.sel, 1); PL.sel = Math.max(0, PL.sel - 1); changed(); renderLib(); renderSide(); this.rebuild(true); };
  },
  onChange(p, ev) {
    if (/\.(color|alt|skin)$/.test(p)) { const ti = +p.split('.')[1]; for (const c of this.cast || []) if (c.ti === ti) { const T = D.squads[ti]; c.a.setKit({ jersey: T.color, shorts: T.alt, skin: T.players[c.i].skin }); } renderLib(); return; }
    if (/\.(build|role)$/.test(p)) { this.rebuild(true); renderLib(); return; }
    if (/\.(name|num|short)$/.test(p) || DATA.RATINGS.some(([k]) => p.endsWith('.' + k))) { clearTimeout(this.h); this.h = setTimeout(() => { renderLib(); const pl = D.squads[PL.team].players[PL.sel]; hud(`#${pl.num} ${pl.name}`, `${pl.role} · ${D.squads[PL.team].name}`); }, 250); }
  },
});
$('libhead').addEventListener('click', (e) => { const b = e.target.closest('[data-team]'); if (b && TAB === plTab) { PL.team = +b.dataset.team; PL.sel = 0; store.set('pl.team', PL.team); renderLib(); renderSide(); plTab.rebuild(true); } });
$('list').addEventListener('click', (e) => {
  if (TAB !== plTab) return;
  if (e.target.id === 'plAdd') { const T = D.squads[PL.team]; T.players.push({ n: 'New player', num: 99, role: 'Left cover', spd: 70, str: 70, agi: 70, raid: 50, tkl: 70, stam: 75, skin: 0.5, build: 'cover' }); PL.sel = T.players.length - 1; changed(); renderLib(); renderSide(); plTab.rebuild(true); return; }
  const b = e.target.closest('[data-pl]'); if (!b) return; PL.sel = +b.dataset.pl; store.set('pl.sel', PL.sel); renderLib(); renderSide(); plTab.rebuild(true);
});
// squads use .n for the player's name in the game; show it as "name"
for (const T of D.squads) for (const p of T.players) if (p.name == null) p.name = p.n;

// ================================================================= MODELS ==
const poses = { relaxed:'Standing', raider:'Raider stance', defender:'Defender stance' };
const MD = { sel:'body:v12', player:0, portrait:false, angle:0, clip:'idle', lead:'r', detail:'', process:true };
const verOf = (id) => DATA.VERSIONS.body.find((v) => v.id === id);
const loadedModels = {}; // id -> { scene, clips, name, bytes }
const rosterEntries = () => D.squads.flatMap(team => team.players.map(p => ({team,p})));
const hasRoster = id => !!BODIES[id]?.scene.getObjectByName('SuperHero_Court')?.userData.roster;
const basicState = {...MD, clip:'walk', angle:90};
const basicInspector = motionInspector(basicState,true);
const mdTab = tab({
  id: 'models', name: 'Models', transport: true,
  ...motionInspector(MD,false),
});
function motionInspector(MD, basics) {
  const bodyV = () => (MD.sel.startsWith('body:') ? MD.sel.slice(5) : null);
  return {
  enter() { setBackdrop(store.get('bd.models', 'studio')); this.rebuild(true); },
  rebuild(reframe) {
    actors.forEach((a) => a.dispose()); actors = []; extras.children.forEach(o=>o.dispose?.()); extras.clear();
    this.obj?.removeFromParent(); this.obj = null;
    this.wires?.forEach(m=>m.dispose()); this.wires=[];
    $('vtools').innerHTML = backdropSelect(backdropKey) + ['clay:Clay','wire:Wireframe', 'skel:Skeleton', 'box:Size box'].map((s) => { const [k, l] = s.split(':'); return `<button data-mt="${k}" class="${MD[k] ? 'on' : ''}">${l}</button>`; }).join('');
    $('vtools').onclick = (e) => { const b = e.target.closest('[data-mt]'); if (b) { MD[b.dataset.mt] = !MD[b.dataset.mt]; this.rebuild(); } };
    const id = bodyV(), src = id ? bodyOf(id) : loadedModels[MD.sel];
    const embedded = id ? Object.fromEntries(Object.entries(src.clips).filter(([n]) => id !== 'v1' || CLIPSRC[n] === 'base')) :
      Object.fromEntries(src.clips.map((clip,i) => ['file'+i,clip]));
    this.embedded = embedded;
    const shared = id ? CLIPS : {};
    const motion = this.motion = hasRoster(id) && movements[MD.clip];
    if (movements[MD.clip] && !motion) MD.clip = id ? 'relaxed' : 'bind';
    if (!(motion || MD.clip in embedded || MD.clip in shared || MD.clip === 'bind' || (id && (MD.clip === 'study' || poses[MD.clip])))) MD.clip = Object.keys(embedded)[0] || 'bind';
    const clip = embedded[MD.clip] || shared[MD.clip];
    this.process = !!(id && clip && shared[MD.clip]);
    const edited = this.process && MD.process;
    P.dur = motion?.duration || clip?.duration || (MD.clip === 'study' ? cycle : 1);
    P.t = Math.min(P.t, P.dur);
    $('tr').style.display = MD.clip === 'bind' || poses[MD.clip] ? 'none' : '';
    syncTr();
    if (motion && !hasRoster(MD.cmp)) MD.cmp = '';
    const compare = id && MD.cmp && MD.cmp !== id && BODIES[MD.cmp];
    const gap = MD.clip === 'bind' ? 1.08 : MD.clip === 'relaxed' ? .48 : .68;
    this.samples = [];
    this.travel = 0;
    this.contacts?.forEach(m=>m.removeFromParent());
    this.contacts = [];
    for (const [i,version] of (compare ? [id,MD.cmp] : [id]).entries()) {
      const x = compare ? (i ? gap : -gap) : 0;
      const selected = rosterEntries()[MD.player];
      const team = hasRoster(id) && selected ? selected.team : D.squads[i];
      const player = hasRoster(id) && selected ? selected.p : null;
      const a = id ? new Actor({jersey:team.color, shorts:team.alt, skin:player?.skin ?? .5, num:player?.num, name:player?.name, slot:MD.player},[1,1],'standard',false,version) : null;
      const obj = a ? a.root : SU.clone(src.scene);
      if (a) {
        actors.push(a);
        // Offset along camera right before capturing the study's foot anchors.
        const yaw = MD.angle * D2R;
        a.place(x*Math.cos(yaw),-x*Math.sin(yaw),0);
        if (!edited) { obj.scale.setScalar(1); obj.position.y = 0; }
      } else { this.obj = obj; world.add(obj); }
      obj.traverse(o => {
        if (!o.isMesh) return;
        if (MD.clay) {
          const clay = new THREE.MeshStandardMaterial({color:0xb9bfcb,roughness:.85,wireframe:!!MD.wire});
          this.wires.push(clay);
          o.material = clay;
          return;
        }
        if (!MD.wire) return;
        const wire = m => {
          const own = a?.mats.includes(m) ? m : m.clone();
          own.wireframe = true;
          if (own !== m) this.wires.push(own);
          return own;
        };
        o.material = Array.isArray(o.material) ? o.material.map(wire) : wire(o.material);
      });
      if (MD.skel) extras.add(new THREE.SkeletonHelper(obj));
      obj.updateMatrixWorld(true);
      const st = modelStats(obj, i ? bodyOf(version) : src);
      const scale = !edited && a?.player && (motion || poses[MD.clip]) ? a.player.height : 1;
      st.h *= scale;
      if (!i) { this.stats = st; st.clips = Object.keys(embedded).length; }
      if (MD.box) extras.add(new THREE.Box3Helper(st.box,0x2f7bff));
      if (motion) {
        const rig = movementRig(obj,a.bones);
        obj.scale.setScalar(scale);
        const z = obj.position.z;
        this.samples.push(t => {
          const travel = rig.sample(MD.clip,t,MD.lead)*scale;
          obj.position.z = a.shadow.position.z = z+travel+this.travel;
        });
      } else if (poses[MD.clip]) {
        this.samples.push(stance(a.bones,MD.clip));
        obj.scale.setScalar(scale);
        obj.position.y += groundOffset(a) * scale;
      } else if (MD.clip === 'study') {
        const sample = shuffle(a.bones);
        this.samples.push(t => {
          sample(t);
          const center = a.bones.pelvis.getWorldPosition(new THREE.Vector3());
          a.shadow.position.x = center.x;
          a.shadow.position.z = center.z;
        });
      }
      else if (edited) this.samples.push(t => a.pose([{clip:MD.clip,time:t,w:1}]));
      else if (clip) {
        const mixer = a?.mixer || new THREE.AnimationMixer(obj);
        const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce,1).play();
        action.clampWhenFinished = true;
        this.samples.push(t => { action.time = t; mixClean(mixer,0); });
      }
      if (a) {
        if (!edited && a.correctives) this.samples.push(() => driveCorrectives(a.correctives));
        for (const side of ['l','r']) {
          const heel = a.bones['foot_'+side], ball = a.bones['ball_'+side];
          const mark = new THREE.Mesh(SHADOW_GEO,SHADOW_MAT);
          world.add(mark);
          this.contacts.push(mark);
          const rear = new THREE.Vector3(), fore = rear.clone();
          this.samples.push(() => {
            heel.getWorldPosition(rear);
            ball.getWorldPosition(fore);
            mark.position.lerpVectors(rear,fore,.52);
            mark.position.y=.005;
            mark.rotation.y=Math.atan2(fore.x-rear.x,fore.z-rear.z);
            const contact=1-THREE.MathUtils.smoothstep(Math.min(rear.y-.08,fore.y-.015),.005,.13);
            mark.scale.set(.21*contact,1,.39*contact);
            mark.visible=contact>0;
          });
        }
      }
    }
    this.gap = compare ? gap : 0;
    this.focusArm = motion && !compare && MD.detail;
    this.tracking = null;
    this.canInspectFace = !compare && hasRoster(id) && MD.clip === 'relaxed';
    const mode = motion?.label || poses[MD.clip] || (MD.clip === 'study' ? 'Original study' : MD.clip === 'bind' ? 'Bind pose' : edited ? 'Workbench' : 'Raw motion');
    if (basics) hud(basicNames[MD.clip], 'Basics · '+id);
    else hud(id ? id+' · '+verOf(id).label+(compare ? '   /   '+MD.cmp+' · '+verOf(MD.cmp).label : '') : esc(src.name), mode+(clip ? '  ·  '+esc(clip.name) : MD.clip === 'study' ? '  ·  Chain shuffle' : ''));
    this.update();
    if (reframe) this.view();
  },
  view() {
    const h = Math.max(.25,this.stats.h);
    const yaw = MD.angle * D2R * (this.focusArm === 'r' ? -1 : 1);
    if (MD.portrait && this.canInspectFace) {
      const actor = actors[0];
      const head = actor.bones.Head.getWorldPosition(new THREE.Vector3());
      const y = head.y + .046*actor.player.height;
      const d = Math.max(.69,.47/Math.max(.25,camera.aspect))*actor.player.height;
      frame([head.x,y,head.z],[head.x+d*Math.sin(yaw),y+.02,head.z+d*Math.cos(yaw)],true);
      return;
    }
    if (this.focusArm) {
      const d = Math.max(1.49,1.39/camera.aspect)*actors[0].player.height;
      const [x,y,z] = this.tracking.toArray();
      frame([x,y,z],[x+d*Math.sin(yaw),y+.045,z+d*Math.cos(yaw)],true);
      return;
    }
    const z = this.tracking?.z || 0;
    const d = Math.max(h*1.96,(this.gap + h*.56)*3.05/Math.max(.25,camera.aspect));
    frame([0,h*(this.motion ? .52 : .5),z],[d*Math.sin(yaw),h*.59,z+d*Math.cos(yaw)],true);
  },
  wrap() {
    // Carry the fractional metre across the seam on the repeating studio grid.
    if (this.motion?.gait && backdropKey==='studio') {
      const {gait,bout,duration} = this.motion;
      const strides = bout ? duration/gait.period-2 : 1;
      this.travel = (this.travel+strides*gait.stride*actors[0].player.height)%1;
    }
  },
  update(dt=0) {
    for (const sample of this.samples) sample(P.t);
    // Follow translation without overwriting the inspector's orbit or zoom.
    if (this.motion) {
      const a = actors[0], side = this.focusArm;
      const next = new THREE.Vector3(0,0,a.root.position.z+(this.gap*Math.sin(MD.angle*D2R)));
      if (side) {
        // Keep the socket and fingertips in frame even at full extension.
        a.bones['upperarm_'+side].getWorldPosition(next);
        next.lerp(a.bones['middle_04_leaf_'+side].getWorldPosition(new THREE.Vector3()),.5);
        next.lerp(a.bones['lowerarm_'+side].getWorldPosition(new THREE.Vector3()),.18);
      }
      if (this.tracking) {
        const delta = next.clone().sub(this.tracking);
        controls.target.add(delta);
        camera.position.add(delta);
      }
      this.tracking = next;
    }
    for (const actor of actors) {
      const face = actor.player?.face;
      if (!face || !dt) continue;
      if (this.canInspectFace && MD.portrait) studyFace(face,dt);
      else updateFace(face,dt,{ active:!!this.motion?.role || ['raider','defender'].includes(MD.clip) });
    }
  },
  exit() {
    this.wires?.forEach(m=>m.dispose()); this.wires=[];
    this.contacts?.forEach(m=>m.removeFromParent()); this.contacts=[];
    this.samples=[]; clearTimeout(this.h);
    if (basics) { extras.children.forEach(o=>o.dispose?.()); extras.clear(); $('vtools').onclick=null; }
  },
  list() {
    return `<div class="grp">Athlete body · versions</div>` + DATA.VERSIONS.body.slice().reverse().map((v) => `<button class="it ${MD.sel === 'body:' + v.id ? 'on' : ''}" data-md="body:${v.id}"><span class="dot" style="background:${D.models.athlete.body === v.id ? 'var(--acc)' : 'var(--dim)'}"></span><span>${esc(v.id)} · ${esc(v.label)}<small>${esc(v.date)} · ${esc(v.file.split('/').pop())}</small></span>${D.models.athlete.body === v.id ? '<span class="tag">selected</span>' : ''}</button>`).join('') +
      (Object.keys(loadedModels).length ? `<div class="grp">Loaded to check</div>` + Object.entries(loadedModels).map(([k, m]) => `<button class="it ${MD.sel === k ? 'on' : ''}" data-md="${esc(k)}"><span class="dot"></span><span>${esc(m.name)}<small>${(m.bytes / 1048576).toFixed(1)} MB</small></span></button>`).join('') : '') +
      `<div class="row" style="padding:8px"><button class="sm" id="mdImp">Load a .glb model…</button>${CAP.files ? '<button class="sm" id="mdProj">From project…</button>' : ''}</div>`;
  },
  side() {
    const st = this.stats; if (!st) return '';
    const option = (key,label) => `<option value="${esc(key)}" ${MD.clip===key?'selected':''}>${esc(label)}</option>`;
    const library = Object.keys(CLIPS).filter(n=>!this.embedded[n]);
    let h = hasRoster(bodyV()) ? `<div class="sec"><h3>Player</h3><select id="mdPlayer" aria-label="Player">${rosterEntries().map(({team,p},i) => `<option value="${i}" ${i===MD.player?'selected':''}>${esc(team.short)} · #${esc(p.num)} ${esc(p.name)}</option>`).join('')}</select>
      ${this.canInspectFace ? `<div class="row"><button class="sm" id="mdFace">${MD.portrait?'Show full player':'Inspect face'}</button></div>${MD.portrait?'<p class="small mute">6 s loop · Raid, tackle and release</p>':''}` : ''}</div>` : '';
    h += `<div class="sec"><h3>${basics?basicNames[MD.clip]:'Motion inspector'}</h3>`;
    if (!basics) h += `<select aria-label="Motion" style="width:100%" id="mdClip">${hasRoster(bodyV())?'<optgroup label="Basic movement">'+Object.entries(movements).map(([k,m])=>option(k,m.label)).join('')+'</optgroup>':''}${bodyV()?Object.entries(poses).map(([k,v])=>option(k,v)).join(''):''}${option('bind','Bind pose')}${bodyV()?option('study','Chain shuffle · original study'):''}
      <optgroup label="In this file">${Object.entries(this.embedded).map(([n,c])=>option(n,c.name||n)).join('')}</optgroup>
      ${bodyV()?'<optgroup label="Shared library">'+library.map(n=>option(n,clipLabel(n))).join('')+'</optgroup>':''}</select>`;
    h += `${this.motion ? `<div class="row"><button class="sm" id="mdLead">${MD.lead==='r'?'Right':'Left'} lead · switch</button></div>
        ${this.gap?'':`<div class="row">${[['','Full player'],['r','Right arm'],['l','Left arm']].map(([side,label])=>`<button class="sm ${side===MD.detail?'on':''}" data-arm="${side}">${label}</button>`).join('')}</div>`}` : ''}
      ${this.process ? `<div class="row"><button id="mdRaw" class="sm ${MD.process?'':'pri'}">Raw motion</button><button id="mdProcessed" class="sm ${MD.process?'pri':''}">Workbench</button></div>`:''}
      <p class="small mute">${this.motion?'Use comma and period to step through frames. Slow playback with the speed menu.':poses[MD.clip]?'Static pose with feet planted. Compare builds and inspect the silhouette from each angle.':MD.clip==='study'?'Load the outside foot, step, then gather. Authored drill with a low free hand. <a href="https://www.youtube.com/watch?v=uDA3kOwmD-g&amp;t=78s" target="_blank" rel="noopener">Match reference ↗</a>': MD.clip==='bind'?'Rest skeleton with no animation.':this.process && MD.process?'Applies hip fit, edits, joint limits and floor correction.':'Original clip transforms. No edits, scaling or floor correction.'}</p>
      <div class="row">${['Front','¾','Side','Back'].map((s,i)=>`<button class="sm" data-view="${[0,40,90,180][i]}">${s}</button>`).join('')}</div></div>`;
    if (basics) return h + `<div class="sec"><h3>Roster model</h3><div class="row">${['v12','v11'].map(id=>`<button class="sm ${bodyV()===id?'on':''}" data-roster="${id}">${id==='v12'?'Detail · v12':'Match · v11'}</button>`).join('')}</div></div>`;
    if (bodyV()) { const v = verOf(bodyV()), cur = D.models.athlete.body === v.id;
      h += `<div class="sec"><h3>Version ${esc(v.id)} ${cur ? '<span class="tag">selected</span>' : '<button class="sm pri" id="mdUse">Use for previews</button>'}</h3><p><b>${esc(v.label)}</b></p><p class="small mute">${esc(v.date)} · <code>kabaddi/${esc(v.file)}</code></p><p class="small mute">${esc(v.note)}</p>
        <label class="fld"><span>Compare with</span><select id="mdCmp"><option value="">(nothing)</option>${DATA.VERSIONS.body.filter((x) => x.id !== v.id && (!this.motion || hasRoster(x.id))).map((x) => `<option value="${x.id}" ${MD.cmp === x.id ? 'selected' : ''}>${esc(x.id + ' · ' + x.label)}</option>`).join('')}</select></label></div>`; }
    h += `<div class="sec"><h3>${bodyV() ? 'Stats' : esc(loadedModels[MD.sel].name)}</h3>
      <div class="stat"><div><b>${st.h.toFixed(2)} m</b><span>height</span></div><div><b>${(st.tris / 1000).toFixed(1)}k</b><span>triangles</span></div><div><b>${st.bones}</b><span>bones</span></div><div><b>${st.meshes}</b><span>meshes</span></div><div><b>${st.mats}</b><span>materials</span></div><div><b>${st.clips}</b><span>clips</span></div></div>
      <p class="small mute">Textures: ${st.tex.map((t) => `${t.w}×${t.h}`).join(', ') || 'none'}</p></div>`;
    if (bodyV()) {
      h += `<div class="sec"><h3>Workbench settings</h3>${F.num('Scale', 'models.athlete.scale', 0.8, 1.2, 0.01)}${F.num('Lift (m)', 'models.athlete.yOffset', -0.1, 0.1, 0.005)}${F.num('Ink outline', 'models.athlete.outline', 0, 0.03, 0.001)}
        <p class="small mute">Scale and lift apply in Workbench playback. Ink applies to toon arenas outside the inspector.</p></div>`;
    } else {
      const rc = st.rig;
      h += `<div class="sec"><h3>Fits the game's rig?</h3><p><b class="${rc.pct > 0.9 ? 'ok' : rc.pct > 0.5 ? 'warn' : ''}">${Math.round(rc.pct * 100)}%</b> of the athlete's ${rc.need} bones are in this model by name.</p>
        ${rc.missing.length ? `<p class="small mute">Missing: ${rc.missing.slice(0, 30).map(esc).join(', ')}${rc.missing.length > 30 ? '…' : ''}</p>` : '<p class="ok">All bone names match. Check the bind pose and axes before retargeting.</p>'}
        <div class="row"><button class="sm" id="mdUseClips">Add its clips to the library</button><button class="sm ghost" id="mdDrop">Remove</button></div></div>`;
    }
    return h;
  },
  afterSide() {
    const S = $('side');
    if ($('mdFace')) $('mdFace').onclick = () => { MD.portrait=!MD.portrait; this.view(); renderSide(); };
    if ($('mdPlayer')) $('mdPlayer').onchange = e => { MD.player=Number(e.target.value); this.rebuild(true); renderSide(); };
    if ($('mdLead')) $('mdLead').onclick = () => { MD.lead=MD.lead==='r'?'l':'r'; if (MD.detail) MD.detail=MD.lead; this.rebuild(true); renderSide(); };
    for (const b of S.querySelectorAll('[data-arm]')) b.onclick = () => { MD.detail=b.dataset.arm; this.rebuild(true); renderSide(); };
    for (const b of S.querySelectorAll('[data-roster]')) b.onclick = () => { MD.sel='body:'+b.dataset.roster; this.rebuild(true); renderSide(); };
    if ($('mdClip')) $('mdClip').onchange = e => { MD.clip=e.target.value; P.t=0; this.rebuild(true); renderSide(); };
    for (const b of S.querySelectorAll('[data-view]')) b.onclick = () => { MD.angle=Number(b.dataset.view); this.rebuild(true); };
    for (const id of ['mdRaw','mdProcessed']) if ($(id)) $(id).onclick=()=>{ MD.process=id==='mdProcessed'; this.rebuild(true); renderSide(); };
    const us = S.querySelector('#mdUse'); if (us) us.onclick = () => { D.models.athlete.body = bodyV(); changed(); toast('Preview body set to ' + verOf(bodyV()).label); renderLib(); renderSide(); };
    const mc = S.querySelector('#mdCmp'); if (mc) mc.onchange = (e) => { MD.cmp = e.target.value; this.rebuild(true); renderSide(); };
    const u = S.querySelector('#mdUseClips'); if (u) u.onclick = async () => { const m = loadedModels[MD.sel]; const r = await addClipsFromGLB(m.buf, m.name); toast(`Added ${r.n} clips`); };
    const d = S.querySelector('#mdDrop'); if (d) d.onclick = () => { delete loadedModels[MD.sel]; MD.sel = 'body:' + D.models.athlete.body; renderLib(); this.rebuild(true); renderSide(); };
  },
  onChange(p) { if (p.startsWith('models.athlete')) { clearTimeout(this.h); this.h = setTimeout(() => this.rebuild(), 120); } },
  };
}
function modelStats(obj, src) {
  let tris = 0, meshes = 0; const mats = new Set(), tex = new Map(), bones = new Set();
  obj.traverse((o) => {
    if (o.isBone) bones.add(o.name);
    if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { mats.add(m); for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]?.image) tex.set(m[k].uuid, { w: m[k].image.width, h: m[k].image.height }); }); }
  });
  const box = new THREE.Box3().setFromObject(obj, true);
  const need = rigBones();
  const missing = need.filter((b) => !bones.has(b));
  return { tris: Math.round(tris), meshes, mats: mats.size, tex: [...tex.values()], bones: bones.size, clips: src?.clips ? (Array.isArray(src.clips) ? src.clips.length : Object.keys(src.clips).length) : 0, box, h: box.max.y - box.min.y, rig: { need: need.length, missing, pct: 1 - missing.length / need.length } };
}
async function loadModelBuf(buf, name) {
  try {
    const g = await new GLTFLoader().parseAsync(buf, ''); const id = 'm' + Date.now();
    loadedModels[id] = { scene: g.scene, clips: g.animations, name, bytes: buf.byteLength, buf }; MD.sel = id; renderLib(); mdTab.rebuild(true); renderSide();
  } catch (e) { toast('Could not read that model: ' + e.message); }
}
$('list').addEventListener('click', async (e) => {
  if (TAB !== mdTab) return;
  if (e.target.id === 'mdImp') { const f = await pickFile('.glb,.gltf'); if (f) loadModelBuf(await f.arrayBuffer(), f.name); return; }
  if (e.target.id === 'mdProj') { projectPicker(/\.glb$/i, async (p) => { const r = await CAP.files.read(p); const u = r.bytes; loadModelBuf(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength), p.split('/').pop()); }); return; }
  const b = e.target.closest('[data-md]'); if (!b) return; MD.sel = b.dataset.md; renderLib(); mdTab.rebuild(true); renderSide();
});

// ================================================================== ITEMS ==
const IT = { sel: store.get('it.sel', 'trophy') };
const itTab = tab({
  id: 'items', name: 'Items', transport: false,
  enter() { setBackdrop(store.get('bd.items', 'studio')); if (!D.items[IT.sel]) IT.sel = Object.keys(D.items)[0]; this.rebuild(true); },
  rebuild(reframe) {
    actors.forEach((a) => a.dispose()); actors = []; world.clear();
    $('vtools').innerHTML = backdropSelect(backdropKey);
    const it = D.items[IT.sel]; if (!it) return;
    const A = D.arenas[backdropKey]; const o = buildItem(it, A ? A.surface : 'standard'); world.add(o); this.obj = o;
    const a = new Actor({ jersey: D.squads[0].color, shorts: D.squads[0].alt }); actors.push(a); this.guy = a;
    const box = new THREE.Box3().setFromObject(o); const w = Math.max(0.5, box.max.x - box.min.x, box.max.z - box.min.z), h = Math.max(0.4, box.max.y - box.min.y);
    a.place(-(w / 2 + 0.6), 0.3, 20);
    hud(it.name, `${DATA.ITEM_KINDS[it.kind] || it.kind} · ${w.toFixed(2)} × ${h.toFixed(2)} m · player for scale`);
    if (reframe) { const s = Math.max(w + 1.4, h, 1.9) * (isPhone() ? 1.3 : 1); const cx = -(w / 2 + 0.6) / 2 + 0.1; frame([cx, Math.max(h, 1.8) * 0.45, 0], [cx + s * 0.45, s * 0.75, s * 2.1]); }
  },
  update(dt) { if (this.obj) this.obj.rotation.y += dt * 0.35; if (this.guy) this.guy.pose([{ clip: 'Idle_Loop', time: (performance.now() / 1000) % DUR('Idle_Loop'), w: 1 }]); },
  list() {
    return Object.entries(D.items).map(([k, it]) => `<button class="it ${k === IT.sel ? 'on' : ''}" data-it="${esc(k)}"><span class="dot" style="background:${esc(it.color)}"></span><span>${esc(it.name)}<small>${esc(DATA.ITEM_KINDS[it.kind] || it.kind)}</small></span></button>`).join('') +
      `<div class="row" style="padding:8px"><select id="itNewK" style="flex:1">${Object.entries(DATA.ITEM_KINDS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><button class="sm" id="itNew">New</button></div>`;
  },
  side() {
    const it = D.items[IT.sel]; if (!it) return ''; const b = 'items.' + IT.sel;
    const places = Object.entries(D.arenas).map(([k, a]) => [k, a.name, (a.props || []).filter((p) => p.item === IT.sel).length]);
    return `<div class="sec"><h3>${esc(it.name)} <button class="sm ghost" id="itDel">Delete</button></h3>${F.text('Name', b + '.name')}${F.sel('Shape', b + '.kind', [...Object.entries(DATA.ITEM_KINDS), ['glb', 'Model file (.glb)']])}${F.color('Main colour', b + '.color')}${F.color('Second colour', b + '.accent')}${F.text('Text on it', b + '.text', 'boards and screens')}${F.num('Size', b + '.scale', 0.2, 4, 0.05)}
      <div class="row"><button class="sm" id="itGlb">Use a .glb model…</button>${it.glb ? `<span class="small mute">${(it.glb.length * 0.75 / 1024).toFixed(0)} KB model attached</span>` : ''}</div><p class="small mute">Item id for the game: <code>${esc(IT.sel)}</code></p></div>
      <div class="sec"><h3>Placed in arenas</h3>${places.map(([k, n, c]) => `<div class="row"><span style="flex:1">${esc(n)} <span class="mute">· ${c}</span></span><button class="sm" data-place="${esc(k)}">Place one</button></div>`).join('')}<p class="small mute">Then move it in the Arenas tab (top view, click the floor).</p></div>`;
  },
  afterSide() {
    const S = $('side');
    S.querySelector('#itDel').onclick = () => { if (Object.keys(D.items).length <= 1) return; delete D.items[IT.sel]; for (const a of Object.values(D.arenas)) a.props = (a.props || []).filter((p) => p.item !== IT.sel); IT.sel = Object.keys(D.items)[0]; changed(); renderLib(); renderSide(); this.rebuild(true); };
    S.querySelector('#itGlb').onclick = async () => { const f = await pickFile('.glb'); if (!f) return; if (f.size > 1.5e6) { toast('Keep item models under 1.5 MB so the data file stays small'); return; } const it = D.items[IT.sel]; it.glb = b64(await f.arrayBuffer()); it.kind = 'glb'; await loadItemGLB(it); changed(); renderSide(); this.rebuild(true); };
    S.querySelectorAll('[data-place]').forEach((b) => b.onclick = () => { const A = D.arenas[b.dataset.place]; A.props = A.props || []; const n = A.props.length; A.props.push({ item: IT.sel, x: A.court.halfL + 2 + (n % 4) * 1.2, z: -(A.court.halfW + A.court.lobby + 1.4), rot: 0, s: 1 }); changed(); toast('Placed in ' + A.name); renderSide(); });
  },
  onChange(p) { clearTimeout(this.h); this.h = setTimeout(() => { this.rebuild(); if (p.endsWith('.name') || p.endsWith('.kind') || p.endsWith('.color')) renderLib(); }, 120); },
});
$('list').addEventListener('click', (e) => {
  if (TAB !== itTab) return;
  if (e.target.id === 'itNew') { const k = $('itNewK').value; let id = k, i = 2; while (D.items[id]) id = k + '_' + i++; D.items[id] = { name: 'New ' + (DATA.ITEM_KINDS[k] || k).toLowerCase(), kind: k, color: '#ff7a1a', accent: '#22252e', text: '', scale: 1 }; IT.sel = id; changed(); renderLib(); renderSide(); itTab.rebuild(true); return; }
  const b = e.target.closest('[data-it]'); if (!b) return; IT.sel = b.dataset.it; store.set('it.sel', IT.sel); renderLib(); renderSide(); itTab.rebuild(true);
});

// ================================================================= ARENAS ==
const AR = { sel: store.get('ar.sel', D.arena), cam: 'broadcast', placing: -1, players: true };
const arTab = tab({
  id: 'arenas', name: 'Arenas & maps', transport: false,
  enter() { if (!D.arenas[AR.sel]) AR.sel = Object.keys(D.arenas)[0]; this.rebuild(true); },
  rebuild(reframe) {
    actors.forEach((a) => a.dispose()); actors = []; extras.clear();
    setBackdrop(AR.sel, true);
    const A = D.arenas[AR.sel];
    $('vtools').innerHTML = ['broadcast:TV view', 'raid:Raider view', 'top:Top (place props)'].map((s) => { const [k, l] = s.split(':'); return `<button data-cam="${k}" class="${AR.cam === k ? 'on' : ''}">${l}</button>`; }).join('') + `<button id="arPl" class="${AR.players ? 'on' : ''}">Players</button>`;
    if (AR.players) {
      const r = new Actor({ jersey: D.squads[0].color, shorts: D.squads[0].alt, skin: 0.55 }, DATA.BUILDS.tall.s); r.place(-1, 0, 90); actors.push(r);
      [[3.9, -1.7], [3.6, 0], [3.9, 1.7], [4.7, -3.7], [4.7, 3.7]].forEach(([x, z], i) => { const d = new Actor({ jersey: D.squads[1].color, shorts: D.squads[1].alt, skin: 0.4 + i * 0.05, slot:9+i, name:D.squads[1].players[2+i]?.name, num:D.squads[1].players[2+i]?.num }, DATA.BUILDS.cover.s); d.place(x * A.court.halfL / 6.5, z * A.court.halfW / 5, -90); actors.push(d); });
    }
    // markers for props when placing
    if (AR.cam === 'top') (A.props || []).forEach((p, i) => { const r = ring(0.45, i === AR.placing ? 0xffd23f : 0x2f7bff, 0.03, 0.06, 1); r.position.set(p.x, 0.03, p.z); extras.add(r); });
    hud(A.name + (AR.sel === D.arena ? '  ✓ in game' : ''), `${DATA.VENUES[A.venue]?.split(' (')[0]} · court ${(A.court.halfL * 2).toFixed(1)} × ${(A.court.halfW * 2).toFixed(1)} m`);
    if (reframe) this.setCam();
  },
  setCam() {
    const A = D.arenas[AR.sel]; const L = A.court.halfL;
    const k = isPhone() ? 1.6 : 1; if (AR.cam === 'broadcast') frame([0, 0.4, 0], [0, 9 * k, (A.court.halfW + 13) * k]);
    else if (AR.cam === 'raid') frame([3, 1, 0], [-3.2, 1.9, 0.7]);
    else frame([0, 0, 0.01], [0, Math.max(L, A.court.halfW) * 2.6 + 4, 0.02]);
  },
  update(dt) { const t = performance.now() / 1000; actors.forEach((a, i) => { const c = D.slots[i ? 'def_ready' : 'raider_idle'].clip; a.pose([{ clip: c, time: (t + i * 0.3) % DUR(c), w: 1 }]); }); if (arena) arena.update(dt, t, 0.4); },
  list() {
    return Object.entries(D.arenas).map(([k, a]) => `<button class="it ${k === AR.sel ? 'on' : ''}" data-ar="${esc(k)}"><span class="dot" style="background:${esc(a.mat)};border:2px solid ${esc(a.line)}"></span><span>${esc(a.name)}<small>${esc(DATA.VENUES[a.venue]?.split(' (')[0] || a.venue)}${k === D.arena ? ' · in game' : ''}</small></span></button>`).join('') +
      `<div class="row" style="padding:8px"><button class="sm" id="arDup">Duplicate</button><button class="sm" id="arUse">Use in game</button></div>`;
  },
  side() {
    const A = D.arenas[AR.sel], b = 'arenas.' + AR.sel;
    const items = Object.entries(D.items).map(([k, v]) => [k, v.name]);
    return `<div class="sec"><h3>${esc(A.name)} ${Object.keys(D.arenas).length > 1 ? '<button class="sm ghost" id="arDel">Delete</button>' : ''}</h3>${F.text('Name', b + '.name')}${F.sel('Venue', b + '.venue', Object.entries(DATA.VENUES))}${F.sel('Surface', b + '.surface', Object.entries(DATA.SURFACES))}${F.check('Ink outlines on players (toon)', b + '.outline')}${F.check('Glowing lines', b + '.glow')}</div>
      <div class="sec"><h3>Court (metres)</h3>${F.num('Half length', b + '.court.halfL', 4, 9, 0.05)}${F.num('Half width', b + '.court.halfW', 3, 7, 0.05)}${F.num('Lobby', b + '.court.lobby', 0, 2, 0.05)}${F.num('Baulk line', b + '.court.baulk', 1.5, 6, 0.05)}${F.num('Bonus line', b + '.court.bonus', 2, 7, 0.05)}<p class="small mute">Pro mats: 13 × 10 m with a 1 m lobby each side, baulk line 3.75 m and bonus line 4.75 m from the midline.</p></div>
      <div class="sec"><h3>Colours</h3>${F.color('Mat', b + '.mat')}${F.color('Mat squares', b + '.mat2')}${F.color('Lobby', b + '.lobby')}${F.color('Lines', b + '.line')}${F.color('Midline', b + '.midline')}${F.color('Bonus line', b + '.bonusLine')}${F.color('Floor', b + '.floor')}${F.color('Sky / backdrop', b + '.bg')}${F.text('Mat lettering', b + '.logo')}</div>
      <div class="sec"><h3>Light and air</h3>${F.color('Sky light', b + '.sky')}${F.color('Bounce light', b + '.ground')}${F.num('Ambient', b + '.hemi', 0, 3, 0.05)}${F.num('Sun', b + '.sun', 0, 4, 0.05)}${F.num('Fog starts (m)', b + '.fogNear', 0, 80, 1)}${F.num('Fog ends (m)', b + '.fogFar', 10, 200, 1)}</div>
      <div class="sec"><h3>Crowd and boards</h3>${F.num('Crowd fill', b + '.crowd', 0, 1, 0.01)}${F.num('Stand rows', b + '.tiers', 0, 14, 1)}${F.text('Banner 1', b + '.banner1')}${F.text('Banner 2', b + '.banner2')}${F.text('LED ribbon', b + '.led')}</div>
      <div class="sec"><h3>Props on this map <button class="sm" id="arAddP">Add</button></h3>
        ${(A.props || []).map((p, i) => `<div class="layer ${i === AR.placing ? 'on' : ''}" style="${i === AR.placing ? 'border-color:var(--warn)' : ''}"><div class="row" style="margin:0"><select data-b="${b}.props.${i}.item" style="flex:1">${items.map(([k, n]) => `<option value="${esc(k)}" ${k === p.item ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><button class="sm ${i === AR.placing ? 'on' : ''}" data-pick="${i}">Move</button><button class="sm ghost" data-rmp="${i}">✕</button></div>
          ${F.num('x', `${b}.props.${i}.x`, -20, 20, 0.05)}${F.num('z', `${b}.props.${i}.z`, -16, 16, 0.05)}${F.num('Turn°', `${b}.props.${i}.rot`, -180, 180, 1)}${F.num('Size', `${b}.props.${i}.s`, 0.2, 4, 0.05)}</div>`).join('') || '<p class="mute">No props yet. Add one, then press Move and click the floor in the top view.</p>'}</div>`;
  },
  afterSide() {
    const S = $('side');
    const d = S.querySelector('#arDel'); if (d) d.onclick = () => { delete D.arenas[AR.sel]; if (D.arena === AR.sel) D.arena = Object.keys(D.arenas)[0]; AR.sel = D.arena; changed(); renderLib(); renderSide(); this.rebuild(true); };
    S.querySelector('#arAddP').onclick = () => { const A = D.arenas[AR.sel]; A.props = A.props || []; A.props.push({ item: Object.keys(D.items)[0], x: A.court.halfL + 2, z: -(A.court.halfW + A.court.lobby + 1.5), rot: 0, s: 1 }); AR.placing = A.props.length - 1; AR.cam = 'top'; changed(); renderSide(); this.rebuild(true); };
    S.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { AR.placing = AR.placing === +b.dataset.pick ? -1 : +b.dataset.pick; if (AR.placing >= 0 && AR.cam !== 'top') { AR.cam = 'top'; this.rebuild(true); } else this.rebuild(); renderSide(); toast(AR.placing >= 0 ? 'Click the floor to put it there' : 'Done moving'); });
    S.querySelectorAll('[data-rmp]').forEach((b) => b.onclick = () => { D.arenas[AR.sel].props.splice(+b.dataset.rmp, 1); AR.placing = -1; changed(); renderSide(); this.rebuild(); });
  },
  onChange(p, ev) { clearTimeout(this.h); this.h = setTimeout(() => { this.rebuild(); if (/\.(name|mat|line|venue)$/.test(p)) renderLib(); }, ev === 'input' && /court|crowd|tiers|fog|hemi|sun/.test(p) ? 160 : 60); },
});
$('vtools').addEventListener('click', (e) => {
  if (TAB !== arTab) return;
  const c = e.target.closest('[data-cam]'); if (c) { AR.cam = c.dataset.cam; arTab.rebuild(true); return; }
  if (e.target.id === 'arPl') { AR.players = !AR.players; arTab.rebuild(); }
});
$('list').addEventListener('click', (e) => {
  if (TAB !== arTab) return;
  if (e.target.id === 'arDup') { const src = D.arenas[AR.sel]; let id = AR.sel + '_copy', i = 2; while (D.arenas[id]) id = AR.sel + '_copy' + i++; D.arenas[id] = { ...clone(src), name: src.name + ' (copy)' }; AR.sel = id; changed(); renderLib(); renderSide(); arTab.rebuild(true); return; }
  if (e.target.id === 'arUse') { D.arena = AR.sel; changed(); toast(D.arenas[AR.sel].name + ' is now the game\'s arena'); renderLib(); arTab.rebuild(); return; }
  const b = e.target.closest('[data-ar]'); if (!b) return; AR.sel = b.dataset.ar; AR.placing = -1; store.set('ar.sel', AR.sel); renderLib(); renderSide(); arTab.rebuild(true);
});
{ // click-to-place on the floor
  const ray = new THREE.Raycaster(), v = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(); let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (TAB !== arTab || AR.placing < 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect(); v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, camera); if (!ray.ray.intersectPlane(plane, hit)) return;
    const p = D.arenas[AR.sel].props[AR.placing]; if (!p) return; p.x = +hit.x.toFixed(2); p.z = +hit.z.toFixed(2); changed(); arTab.rebuild(); renderSide();
  });
}

// ================================================================= SOUNDS ==
const SN = { sel: store.get('sn.sel', 'whistle'), crowdOn: false, tension: 0.4 };
// Music: files live in the project's kabaddi/audio folder; read through the files capability.
const MU = { el: null, playing: '', takes: null, bufs: {}, urls: {} };
async function musicURL(file) {
  if (MU.urls[file]) return MU.urls[file];
  if (!CAP.files) return null;
  const r = await CAP.files.read('kabaddi/' + file); const b = r.bytes;
  const u = URL.createObjectURL(new Blob([b], { type: 'audio/mpeg' })); MU.urls[file] = u; MU.bufs[file] = b; return u;
}
async function musicTakes() {
  if (MU.takes || !CAP.files) return MU.takes || [];
  try { let out = [], cursor, g = 0; do { const r = await CAP.files.list({ path: 'kabaddi/audio', cursor }); out = out.concat(r.entries || r.files || []); cursor = r.cursor || r.nextCursor; } while (cursor && ++g < 5);
    MU.takes = out.map((e) => (e.path || e.name || '').split('/').pop()).filter((n) => /\.(mp3|ogg|wav|m4a)$/i.test(n)).sort(); } catch (e) { MU.takes = []; }
  return MU.takes;
}
function musicStop() { if (MU.el) { MU.el.pause(); MU.el = null; } MU.playing = ''; }
async function musicPlay(k, file) {
  const m = D.music[k]; if (!m) return; file = file || m.file; if (MU.playing === k && MU.take === file) { musicStop(); renderSide(); renderLib(); return; }
  const at = MU.el && MU.playing === k ? MU.el.currentTime : 0; // switching takes keeps the position, for A/B listening
  musicStop(); const u = await musicURL(file).catch(() => null);
  if (!u) { toast(CAP.files ? 'Could not read ' + m.file : 'Open the workbench in Claude to hear the project music'); return; }
  const a = new Audio(u); a.loop = !!m.loop; a.volume = clamp(m.vol, 0, 1); a.onended = () => { if (MU.el === a) { MU.playing = ''; renderSide(); renderLib(); } };
  MU.el = a; MU.playing = k; MU.take = file; if (at) a.addEventListener('loadedmetadata', () => { a.currentTime = Math.min(at, a.duration - 0.1 || at); }, { once: true }); a.play().catch(() => {}); renderSide(); renderLib();
}
const snTab = tab({
  id: 'sounds', name: 'Sounds', transport: false,
  enter() { $('wave').style.display = 'block'; MU.takes = null; this.draw(); },
  exit() { SND.crowdBed(false, D.crowd); SN.crowdOn = false; musicStop(); },
  async draw() {
    const c = $('wavec'), r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); c.width = r.width * dpr; c.height = r.height * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr);
    const W = r.width, H = r.height; g.fillStyle = '#0b0c10'; g.fillRect(0, 0, W, H);
    if (SN.sel.startsWith('m:')) {
      const m = D.music[SN.sel.slice(2)]; if (!m) return;
      g.fillStyle = '#eef1f5'; g.font = "500 28px 'Mona Sans', sans-serif"; g.fillText(m.name, 18, 46);
      g.fillStyle = '#8c8c8c'; g.font = "13px 'Mona Sans', sans-serif"; g.fillText(`${m.when} · ${m.file.split('/').pop()}${m.loop ? ' · loops' : ''}`, 18, 68);
      if (!CAP.files) { g.fillText('Music plays from the project folder when the workbench is open in Claude.', 18, H / 2); return; }
      try { await musicURL(m.file); const ac = SND.audio(); const key = m.file; if (!MU.bufs[key + ':pcm']) { const ab = MU.bufs[key].slice ? MU.bufs[key].slice().buffer : MU.bufs[key]; MU.bufs[key + ':pcm'] = (await ac.decodeAudioData(ab)).getChannelData(0); }
        const data = MU.bufs[key + ':pcm'], top = 90, h = H - top - 30, mid = top + h / 2, n = data.length, step = Math.max(1, Math.floor(n / W));
        g.fillStyle = '#ff7a1a'; for (let x = 0; x < W - 36; x++) { const i0 = Math.floor((x / (W - 36)) * n); let mn = 0, mx = 0; for (let i = i0; i < Math.min(n, i0 + step); i += 16) { const v = data[i]; if (v < mn) mn = v; if (v > mx) mx = v; } g.fillRect(18 + x, mid - mx * h / 2, 1, Math.max(1, (mx - mn) * h / 2)); }
        g.fillStyle = '#5e5e5e'; g.fillText('0 s', 18, top + h + 26); g.textAlign = 'right'; g.fillText((n / ac.sampleRate).toFixed(1) + ' s', W - 18, top + h + 26); g.textAlign = 'left';
      } catch (e) { g.fillText('Could not load ' + m.file, 18, H / 2); }
      return;
    }
    const s = SN.sel === '_crowd' ? null : D.sounds[SN.sel];
    g.fillStyle = '#eef1f5'; g.font = "500 28px 'Mona Sans', sans-serif"; g.fillText(s ? s.name : 'Crowd bed', 18, 46);
    g.fillStyle = '#8c8c8c'; g.font = "13px 'Mona Sans', sans-serif"; g.fillText(s ? (s.file ? 'From an audio file' : `${s.layers.length} layer${s.layers.length === 1 ? '' : 's'} · ${SND.soundLength(s).toFixed(2)} s · press Play or tap the wave`) : 'Loops under the match; rises with tension', 18, 68);
    if (!s) { // crowd: draw level/brightness bars
      const lv = (0.12 + 0.5 * SN.tension) * D.crowd.level, hz = D.crowd.lowHz + (D.crowd.highHz - D.crowd.lowHz) * SN.tension;
      g.fillStyle = '#323845'; g.fillRect(18, H / 2, W - 36, 22); g.fillStyle = '#ff7a1a'; g.fillRect(18, H / 2, (W - 36) * clamp(lv / 0.62, 0, 1), 22);
      g.fillStyle = '#8c8c8c'; g.fillText(`Level ${lv.toFixed(2)} · centre ${Math.round(hz)} Hz at tension ${SN.tension.toFixed(2)}`, 18, H / 2 + 44); return;
    }
    const data = await SND.renderWave(s); if (!data) return;
    const top = 90, h = H - top - 30, mid = top + h / 2, n = data.length, step = Math.max(1, Math.floor(n / W));
    g.strokeStyle = '#2a2a2a'; g.beginPath(); g.moveTo(0, mid); g.lineTo(W, mid); g.stroke();
    g.fillStyle = '#ff7a1a';
    for (let x = 0; x < W - 36; x++) { const i0 = Math.floor((x / (W - 36)) * n); let mn = 0, mx = 0; for (let i = i0; i < Math.min(n, i0 + step); i++) { const v = data[i]; if (v < mn) mn = v; if (v > mx) mx = v; } g.fillRect(18 + x, mid - mx * h / 2, 1, Math.max(1, (mx - mn) * h / 2)); }
    const len = n / (s.file ? (SND.audio()?.sampleRate || 44100) : 22050);
    g.fillStyle = '#5e5e5e'; for (let t = 0; t <= len + 1e-6; t += len > 1.2 ? 0.25 : 0.05) { const x = 18 + (t / len) * (W - 36); g.fillRect(x, top + h + 6, 1, 6); }
    g.fillText('0 s', 18, top + h + 26); g.textAlign = 'right'; g.fillText(len.toFixed(2) + ' s', W - 18, top + h + 26); g.textAlign = 'left';
  },
  list() {
    return Object.entries(D.sounds).map(([k, s]) => `<button class="it ${k === SN.sel ? 'on' : ''}" data-sn="${esc(k)}"><span class="dot" style="background:${s.file ? 'var(--blue)' : 'var(--acc)'}"></span><span>${esc(s.name)}<small>${esc(k)}${s.file ? ' · audio file' : ''}</small></span><span class="tag" data-playsn="${esc(k)}">▶</span></button>`).join('') +
      `<div class="grp">Music</div>` + Object.entries(D.music || {}).map(([k, m]) => `<button class="it ${'m:' + k === SN.sel ? 'on' : ''}" data-sn="m:${esc(k)}"><span class="dot" style="background:var(--blue)"></span><span>${esc(m.name)}<small>${esc(m.file.split('/').pop())}</small></span><span class="tag" data-playmu="${esc(k)}">${MU.playing === k ? '■' : '▶'}</span></button>`).join('') +
      `<div class="grp">Ambience</div><button class="it ${SN.sel === '_crowd' ? 'on' : ''}" data-sn="_crowd"><span class="dot" style="background:var(--ok)"></span><span>Crowd bed<small>crowd</small></span></button><div class="row" style="padding:8px"><button class="sm" id="snNew">New sound</button></div>`;
  },
  side() {
    if (SN.sel === '_crowd') return `<div class="sec"><h3>Crowd bed <button id="snCrowd" class="${SN.crowdOn ? 'on' : ''}">${SN.crowdOn ? 'Stop' : 'Play'}</button></h3>${F.num('Level', 'crowd.level', 0, 1, 0.01)}${F.num('Low (Hz)', 'crowd.lowHz', 100, 2000, 10)}${F.num('High (Hz)', 'crowd.highHz', 200, 4000, 10)}${F.num('Width (Q)', 'crowd.q', 0.1, 4, 0.05)}${F.num('Hush before a big moment', 'crowd.hush', 0, 1, 0.01)}
      <label class="fld"><span>Tension (preview)</span><input type="range" id="snTen" min="0" max="1" step="0.01" value="${SN.tension}"></label><p class="small mute">The game raises tension as the raider goes deep and the clock runs down.</p></div>`;
    if (SN.sel.startsWith('m:')) {
      const k = SN.sel.slice(2), m = D.music[k]; if (!m) return ''; const b = 'music.' + k;
      const pre = m.file.split('/').pop().replace(/_[A-Z]\.\w+$/, ''), takes = (MU.takes || []).filter((n) => n.startsWith(pre + '_'));
      const opts = takes.length ? takes : [m.file.split('/').pop()];
      return `<div class="sec"><h3>${esc(m.name)} <button class="pri" id="muPlay">${MU.playing === k ? '■ Stop' : '▶ Play'}</button></h3>${F.text('Name', b + '.name')}${F.text('Plays', b + '.when')}
        <div class="takes">${opts.map((n) => { const f = 'audio/' + n, cur = m.file === f, pl = MU.playing === k && MU.take === f; return `<div class="take ${cur ? 'cur' : ''}"><button class="sm ${pl ? 'on' : ''}" data-mutake-play="${esc(n)}">${pl ? '■' : '▶'}</button><span>Take ${esc((n.match(/_([A-Z])\.\w+$/) || [, n])[1])}</span>${cur ? '<b>In game</b>' : `<button class="sm ghost" data-mutake-use="${esc(n)}">Use this</button>`}</div>`; }).join('')}</div>
        ${F.num('Volume', b + '.vol', 0, 1, 0.01)}${F.check('Loops', b + '.loop')}
        <p class="small mute">Game id <code>${esc(k)}</code> · file <code>${esc(m.file)}</code></p></div>`;
    }
    const s = D.sounds[SN.sel]; if (!s) return ''; const b = 'sounds.' + SN.sel;
    let h = `<div class="sec"><h3>${esc(s.name)} <button class="pri" id="snPlay">▶ Play</button></h3>${F.text('Name', b + '.name')}<p class="small mute">Game event id: <code>${esc(SN.sel)}</code> (the game calls <code>sfx.${esc(SN.sel)}()</code>)</p>
      <div class="row"><button class="sm" id="snFile">${s.file ? 'Replace audio file…' : 'Use an audio file…'}</button>${s.file ? '<button class="sm ghost" id="snNoFile">Back to synth</button>' : ''}<button class="sm ghost" id="snDel">Delete</button></div></div>`;
    if (s.file) return h + `<div class="sec">${F.num('Volume', b + '.gain', 0, 2, 0.01)}</div>`;
    h += `<div class="sec"><h3>Layers <button class="sm" id="snAddT">+ Tone</button></h3><div class="row"><button class="sm" id="snAddN">+ Noise</button></div>` + s.layers.map((L, i) => {
      const p = `${b}.layers.${i}`;
      return `<div class="layer"><div class="row" style="margin:0;justify-content:space-between"><b>${L.k === 'tone' ? 'Tone' : 'Noise'} ${i + 1}</b><button class="sm ghost" data-rml="${i}">✕</button></div>` +
        (L.k === 'tone' ? F.sel('Wave', p + '.w', [['sine', 'Sine'], ['triangle', 'Triangle'], ['square', 'Square'], ['sawtooth', 'Saw']]) + F.num('Pitch Hz', p + '.f', 30, 4000, 1) + F.num('Glide ×', p + '.slide', 0, 3, 0.01) : F.num('Tone Hz', p + '.f', 100, 12000, 10)) +
        F.num('Length s', p + '.d', 0.02, 3, 0.01) + F.num('Volume', p + '.v', 0, 1, 0.01) + F.num('Delay s', p + '.delay', 0, 1, 0.01) +
        (L.k === 'tone' ? F.num('Wobble Hz', p + '.vib', 0, 60, 1) + F.num('Wobble depth', p + '.vibDepth', 0, 400, 1) : '') + '</div>';
    }).join('') + '<p class="small mute">Glide 0 means a steady pitch; 0.5 drops an octave.</p></div>';
    return h;
  },
  afterSide() {
    const S = $('side'); const s = D.sounds[SN.sel];
    const cb = S.querySelector('#snCrowd'); if (cb) cb.onclick = () => { SN.crowdOn = !SN.crowdOn; SND.crowdBed(SN.crowdOn, D.crowd, SN.tension); renderSide(); };
    const tn = S.querySelector('#snTen'); if (tn) tn.oninput = (e) => { SN.tension = +e.target.value; if (SN.crowdOn) SND.crowdBed(true, D.crowd, SN.tension); this.draw(); };
    if (SN.sel.startsWith('m:')) {
      const k = SN.sel.slice(2), m = D.music[k]; if (!m) return;
      S.querySelector('#muPlay').onclick = () => musicPlay(k);
      S.querySelectorAll('[data-mutake-play]').forEach((b) => b.onclick = () => musicPlay(k, 'audio/' + b.dataset.mutakePlay));
      S.querySelectorAll('[data-mutake-use]').forEach((b) => b.onclick = () => { m.file = 'audio/' + b.dataset.mutakeUse; changed(); renderLib(); renderSide(); this.draw(); });
      if (!MU.takes && CAP.files) musicTakes().then(() => { if (TAB === snTab && SN.sel === 'm:' + k) renderSide(); });
      return;
    }
    if (!s) return;
    S.querySelector('#snPlay').onclick = () => SND.play(s);
    S.querySelector('#snDel').onclick = () => { delete D.sounds[SN.sel]; SN.sel = Object.keys(D.sounds)[0]; changed(); renderLib(); renderSide(); this.draw(); };
    S.querySelector('#snFile').onclick = async () => { const f = await pickFile('audio/*'); if (!f) return; if (f.size > 600e3) { toast('Keep sound files under 600 KB (short WAV/MP3/OGG)'); return; } const r = new FileReader(); r.onload = () => { s.file = r.result; s.gain = s.gain ?? 1; changed(); renderLib(); renderSide(); this.draw(); SND.play(s); }; r.readAsDataURL(f); };
    const nf = S.querySelector('#snNoFile'); if (nf) nf.onclick = () => { delete s.file; changed(); renderLib(); renderSide(); this.draw(); };
    const at = S.querySelector('#snAddT'); if (at) at.onclick = () => { s.layers.push({ k: 'tone', f: 440, d: 0.2, w: 'sine', v: 0.4, slide: 0, delay: 0 }); changed(); renderSide(); this.draw(); };
    const an = S.querySelector('#snAddN'); if (an) an.onclick = () => { s.layers.push({ k: 'noise', d: 0.2, v: 0.4, f: 2000, delay: 0 }); changed(); renderSide(); this.draw(); };
    S.querySelectorAll('[data-rml]').forEach((b) => b.onclick = () => { s.layers.splice(+b.dataset.rml, 1); changed(); renderSide(); this.draw(); });
  },
  onChange(p, ev) {
    if (p.startsWith('music.')) { const k = p.split('.')[1]; if (MU.playing === k && MU.el) { MU.el.volume = clamp(D.music[k].vol, 0, 1); MU.el.loop = !!D.music[k].loop; } if (p.endsWith('.name')) renderLib(); return; }
    if (p.startsWith('crowd')) { if (SN.crowdOn) SND.crowdBed(true, D.crowd, SN.tension); this.draw(); return; }
    clearTimeout(this.h); this.h = setTimeout(() => this.draw(), 80);
    if (ev === 'change' || /\.w$/.test(p)) SND.play(D.sounds[SN.sel]);
    if (p.endsWith('.name')) renderLib();
  },
});
$('wave').addEventListener('click', () => { if (TAB !== snTab) return; if (SN.sel.startsWith('m:')) musicPlay(SN.sel.slice(2)); else if (D.sounds[SN.sel]) SND.play(D.sounds[SN.sel]); });
new ResizeObserver(() => { if (TAB === snTab) snTab.draw(); }).observe($('wave'));
$('list').addEventListener('click', (e) => {
  if (TAB !== snTab) return;
  const pl = e.target.closest('[data-playsn]'); if (pl) { SND.play(D.sounds[pl.dataset.playsn]); }
  const pm = e.target.closest('[data-playmu]'); if (pm) { musicPlay(pm.dataset.playmu); e.stopPropagation(); return; }
  if (e.target.id === 'snNew') { let id = 'sound', i = 2; while (D.sounds[id]) id = 'sound' + i++; D.sounds[id] = { name: 'New sound', layers: [{ k: 'tone', f: 440, d: 0.25, w: 'triangle', v: 0.4, slide: 0.8, delay: 0 }] }; SN.sel = id; changed(); renderLib(); renderSide(); snTab.draw(); return; }
  const b = e.target.closest('[data-sn]'); if (!b) return; SN.sel = b.dataset.sn; store.set('sn.sel', SN.sel); renderLib(); renderSide(); snTab.draw();
});

// ================================================================= TUNING ==
const TN = { q: '', open: store.get('tn.open', ['Raider']), focus: '' };
const RINGS = { handReach: [0xffd23f, 'r'], toeReach: [0xff7a1a, 'r'], aimAssist: [0x3ccf7a, 'r'], lab_tagReach: [0xff4d5e, 'r'], closeRange: [0x2f7bff, 'd'], holdRange: [0x9cc2ff, 'd'], diveRange: [0xb48cff, 'd'], lab_pounceRange: [0x22c7a9, 'd'], keepGap: [0xffffff, 'd'], lab_catchR: [0xff3fa4, 'd'] };
const tnTab = tab({
  id: 'tuning', name: 'Tuning', transport: false,
  enter() { setBackdrop(store.get('bd.tuning', 'studio')); this.rebuild(true); },
  rebuild(reframe) {
    actors.forEach((a) => a.dispose()); actors = []; extras.clear();
    $('vtools').innerHTML = backdropSelect(backdropKey);
    const r = new Actor({ jersey: D.squads[0].color, shorts: D.squads[0].alt, skin: 0.55 }); r.place(0, 0, 90); actors.push(r);
    const d = new Actor({ jersey: D.squads[1].color, shorts: D.squads[1].alt, skin: 0.45, slot:9 }); d.place(2.4, 0.4, -90); actors.push(d);
    this.rings();
    if (reframe) frame([1.2, 0, 0.2], [1.2, 7.5, 5.5]);
  },
  rings() {
    while (extras.children.length) extras.children.pop();
    const leg = [];
    for (const [k, [col, who]] of Object.entries(RINGS)) {
      const v = D.tuning[k]; if (v == null) continue; const on = !TN.focus || TN.focus === k;
      const m = ring(v, col, 0.02 + leg.length * 0.001, TN.focus === k ? 0.07 : 0.035, on ? 0.95 : 0.15); m.position.x = who === 'r' ? 0 : 2.4; m.position.z = who === 'r' ? 0 : 0.4; extras.add(m);
      leg.push(`<span style="display:inline-flex;align-items:center;gap:4px;opacity:${on ? 1 : 0.45}"><i style="width:10px;height:10px;border-radius:50%;background:#${col.toString(16).padStart(6, '0')}"></i>${esc(specLabel(k).split(' (')[0])}</span>`);
    }
    $('hudl').innerHTML = `<div class="badge" style="max-width:520px;display:flex;flex-wrap:wrap;gap:4px 10px;font-size:12px">${leg.join('')}</div>`;
  },
  update() { const t = performance.now() / 1000; const c = [D.slots.raider_idle.clip, D.slots.def_ready.clip]; actors.forEach((a, i) => a.pose([{ clip: c[i], time: (t + i) % DUR(c[i]), w: 1 }])); },
  libHead() { return `<input type="search" id="tnQ" placeholder="Search settings" value="${esc(TN.q)}" aria-label="Search settings">`; },
  list() {
    const def = DATA.tuningDefaults();
    return Object.entries(DATA.TUNING_SPEC).map(([g, ks]) => { const n = Object.keys(ks).filter((k) => D.tuning[k] !== def[k]).length; return `<button class="it ${TN.open.includes(g) ? 'on' : ''}" data-tg="${esc(g)}"><span>${esc(g)}<small>${Object.keys(ks).length} settings${n ? ` · <b style="color:var(--acc)">${n} changed</b>` : ''}</small></span></button>`; }).join('') +
      `<div class="row" style="padding:8px"><button class="sm" id="tnReset">Reset all tuning</button></div>`;
  },
  side() {
    const def = DATA.tuningDefaults(); const q = TN.q.toLowerCase();
    const groups = Object.entries(DATA.TUNING_SPEC).filter(([g, ks]) => q ? Object.entries(ks).some(([k, s]) => (k + s[4]).toLowerCase().includes(q)) : TN.open.includes(g));
    if (!groups.length) return '<p class="mute">Pick a group on the left, or search.</p>';
    return groups.map(([g, ks]) => `<div class="sec"><h3>${esc(g)}</h3>${Object.entries(ks).filter(([k, s]) => !q || (k + s[4]).toLowerCase().includes(q)).map(([k, [d, mn, mx, st, l]]) => {
      const v = D.tuning[k];
      return `<div class="tune ${v !== def[k] ? 'chg' : ''}" data-k="${k}"><div class="l"><span>${esc(l)} ${RINGS[k] ? '◯' : ''}</span><span><b>${v}</b> ${v !== def[k] ? `<button class="ghost" data-rst="${k}" title="Back to ${d}">↺ ${d}</button>` : ''}</span></div><div class="rng"><input type="range" data-b="tuning.${k}" data-t="n" min="${mn}" max="${mx}" step="${st}" value="${v}"><input type="number" data-b="tuning.${k}" data-t="n" min="${mn}" max="${mx}" step="${st}" value="${v}"></div></div>`;
    }).join('')}</div>`).join('');
  },
  afterSide() {
    $('side').querySelectorAll('[data-rst]').forEach((b) => b.onclick = () => { D.tuning[b.dataset.rst] = DATA.tuningDefaults()[b.dataset.rst]; changed(); renderSide(); renderLib(); this.rings(); });
    $('side').onfocusin = (e) => { const t = e.target.closest('.tune'); if (t && RINGS[t.dataset.k]) { TN.focus = t.dataset.k; this.rings(); } };
  },
  onChange(p) {
    const k = p.split('.')[1]; const el = $('side').querySelector(`.tune[data-k="${k}"]`);
    if (el) { const def = DATA.tuningDefaults()[k]; el.classList.toggle('chg', D.tuning[k] !== def); el.querySelector('.l b').textContent = D.tuning[k]; }
    if (RINGS[k]) { TN.focus = k; this.rings(); }
    clearTimeout(this.h); this.h = setTimeout(() => renderLib(), 300);
  },
});
function specLabel(k) { for (const g in DATA.TUNING_SPEC) if (DATA.TUNING_SPEC[g][k]) return DATA.TUNING_SPEC[g][k][4]; return k; }
$('libhead').addEventListener('input', (e) => { if (e.target.id === 'tnQ') { TN.q = e.target.value; renderSide(); } });
$('list').addEventListener('click', (e) => {
  if (TAB !== tnTab) return;
  if (e.target.id === 'tnReset') { modal(`<h3>Reset all tuning?</h3><p class="mute">Every number goes back to the game's default.</p><div class="row"><button class="pri" id="tnYes">Reset</button><button data-close>Cancel</button></div>`); $('tnYes').onclick = () => { D.tuning = DATA.tuningDefaults(); changed(); closeModal(); renderLib(); renderSide(); tnTab.rings(); }; return; }
  const b = e.target.closest('[data-tg]'); if (!b) return; const g = b.dataset.tg;
  TN.open = isPhone() ? [g] : TN.open.includes(g) ? TN.open.filter((x) => x !== g) : [g, ...TN.open].slice(0, 3); store.set('tn.open', TN.open); TN.q = ''; renderLib(); renderSide(); $('side').scrollTop = 0;
});

// ================================================================= VIDEOS ==
const VD = { sel: D.videos.findIndex(v => v.check === 'eye' && v.id === store.get('vd.id', 'final_hold_wide')), filter: 'eye', slot: '', local: null, sync: store.get('vd.sync', true), loop: store.get('vd.loop', true) };
const embedOK = !/claude|anthropic/.test(location.hostname + ' ' + document.referrer) && location.protocol !== 'about:';
function ytLink(v) { if (v.url && /^tt:/.test(v.vid)) return v.url; return `https://www.youtube.com/watch?v=${encodeURIComponent(v.vid)}${v.start ? '&t=' + Math.floor(v.start) + 's' : ''}`; }
function videoCard(v) {
  const i = D.videos.indexOf(v);
  const pill = v.check === 'captions' ? '<span class="pill cap">timed from commentary</span>' : v.check === 'eye' ? '<span class="pill eye">checked by eye</span>' : '<span class="pill tit">times not checked</span>';
  return `<div class="card"><div class="row" style="margin:0;justify-content:space-between"><b>${esc(v.title)}</b>${pill}</div><div class="small mute">${esc(v.ch)} · ${v.end ? `${fmtT(v.start)}–${fmtT(v.end)}` : 'whole video'}</div>${v.note ? `<q>${esc(v.note)}</q>` : ''}<div class="row"><a href="${esc(ytLink(v))}" target="_blank" rel="noopener">Watch on YouTube${v.start ? ' at ' + fmtT(v.start) : ''} ↗</a><button class="sm" data-vopen="${i}">Side by side</button></div></div>`;
}
function bindVideoCards(S) { S.querySelectorAll('[data-vopen]').forEach((b) => b.onclick = () => { VD.sel = +b.dataset.vopen; VD.filter = D.videos[VD.sel]?.check === 'eye' ? 'eye' : 'all'; go('videos'); }); }
// Reference player: YouTube IFrame Player API outside the Claude viewer, or a local file.
// The reference clock drives poses. Manual animation scrubbing seeks the reference.
let ytApi = null;
function loadYT() {
  if (ytApi) return ytApi;
  ytApi = new Promise((res, rej) => {
    if (window.YT && window.YT.Player) return res(window.YT);
    const prev = window.onYouTubeIframeAPIReady; window.onYouTubeIframeAPIReady = () => { prev && prev(); res(window.YT); };
    const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api'; sc.onerror = () => { ytApi = null; rej(new Error('YouTube player did not load')); }; document.head.appendChild(sc);
  });
  return ytApi;
}
const YT_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const nearRate = (r) => YT_RATES.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a), 1);
function ytAdapter(el, v, onReady) {
  const a = { ready: false, kind: 'yt' };
  loadYT().then((YT) => {
    if (!el.isConnected) return;
    const p = new YT.Player(el, { videoId: v.vid, host: 'https://www.youtube-nocookie.com', playerVars: { start: Math.floor(v.start || 0), rel: 0, playsinline: 1, modestbranding: 1, mute: 1, controls: 1, iv_load_policy: 3, origin: location.origin && location.origin !== 'null' ? location.origin : undefined },
      events: { onReady: () => { p.mute(); a.ready = true; onReady && onReady(); }, onError: (e) => { a.err = e.data; onReady && onReady(e.data); } } });
    Object.assign(a, { p, play: () => { p.mute(); p.playVideo(); }, pause: () => p.pauseVideo(), seek: (t) => p.seekTo(t, true), rate: (r) => { const n = nearRate(r); if (p.getPlaybackRate() !== n) p.setPlaybackRate(n); }, buffering: () => [-1,3,5].includes(p.getPlayerState()), time: () => p.getCurrentTime() || 0, destroy: () => { try { p.destroy(); } catch (e) {} } });
  }).catch(() => { a.err = 'api'; onReady && onReady('api'); });
  return a;
}
function fileAdapter(vEl) {
  return { ready: true, kind: 'file', play: () => vEl.play().catch(() => {}), pause: () => vEl.pause(), seek: (t) => { vEl.currentTime = t; }, rate: (r) => { r = Math.max(0.0625, r); if (Math.abs(vEl.playbackRate - r) > 0.01) vEl.playbackRate = r; }, time: () => vEl.currentTime, destroy: () => vEl.pause() };
}
const vdTab = tab({
  id: 'videos', name: 'Videos', transport: true,
  enter() { setBackdrop(store.get('bd.videos', 'studio')); if (!D.videos[VD.sel]) VD.sel = Math.max(0, D.videos.findIndex(v => v.check === 'eye'));
    if (D.videos[VD.sel]?.check !== 'eye') VD.filter = 'all'; view.classList.add('split'); resize(); this.show(); },
  show() {
    const v = D.videos[VD.sel]; if (this.pl) { this.pl.destroy && this.pl.destroy(); this.pl = null; }
    if (!v) { $('vid').style.display = 'none'; this.lanes = anTab.lanes = []; actors.forEach(a => a.dispose()); actors = []; return; }
    // Broad labels like “super raid” describe an outcome, not a technique.
    if (VD.local && VD.local.vid !== v.vid) { URL.revokeObjectURL(VD.local.url); VD.local = null; }
    const aSlot = D.slots[v.slot] ? v.slot : '';
    P.t = 0;
    anTab.lanes = [];
    const previous = { ...AN };
    AN.mode = 'slots'; AN.slot = aSlot; AN.from = ''; AN.cmp = '';
    anTab.rebuild.call(anTab, true); this.lanes = anTab.lanes;
    if (!this.lanes.length) {
      P.dur = Math.max(.1, v.end - v.start || 1); P.playing = true; syncTr();
      Object.assign(AN, previous);
    }
    $('vtools').innerHTML = backdropSelect(backdropKey);
    const box = $('vid'); box.style.display = 'block';
    const slotName = DATA.SLOTS.find((s) => s.id === aSlot)?.name || aSlot;
    const seg = v.end ? `${fmtT(v.start)}–${fmtT(v.end)}` : `from ${fmtT(v.start || 0)}`;
    const canYT = embedOK && location.protocol !== 'file:' && v.vid && !/^tt:/.test(v.vid);
    const fall = `<div class="vfall"><div style="color:var(--ink);font-weight:600">Embedded reference unavailable</div>
      <a class="big" href="${esc(ytLink(v))}" target="_blank" rel="noopener">▶ Watch on YouTube${v.start ? ' at ' + fmtT(v.start) : ''}</a>
      <div>Open the source at the start time above or load a local copy in the side panel. A source may block embedded playback.</div></div>`;
    const stage = VD.local ? `<video id="lv" src="${VD.local.url}" controls playsinline muted></video>` : canYT ? '<div id="ytp"></div>' : fall;
    box.innerHTML = `<div class="vstage">${stage}</div><div class="vbar"><div class="t"><h3>${esc(v.title)}</h3><span class="seg">${seg}${v.angle && v.angle !== 'unknown' ? ' · ' + esc(v.angle) : ''}${v.replay ? ' · replay' : ''}</span></div>
      <div class="ctl"><button id="vSync" class="${VD.sync ? 'on' : ''}" title="Use reference time for the animation and scrub both together">Sync playback</button><button id="vLoop" class="${VD.loop ? 'on' : ''}">Loop segment</button><button id="vRe" title="Jump both to the start">⟲ Restart</button><button id="vVer" class="${v.check === 'eye' ? 'on' : ''}" title="You watched it and the range and move are right">${v.check === 'eye' ? '✓ Verified' : 'Mark verified'}</button>
      <span class="sp"></span><span class="off">start ${fmtT(v.start || 0)}</span><button data-nudge="-1" title="Start 1 s earlier">−1s</button><button data-nudge="-0.1">−0.1s</button><button data-nudge="0.1">+0.1s</button><button data-nudge="1">+1s</button><button id="vSetS" title="Use the video's current time as the start">Set start</button>${v.vid ? `<a href="${esc(ytLink(v))}" target="_blank" rel="noopener">YouTube ↗</a>` : ''}</div></div>`;
    const timing = this.timing();
    const label = v.check !== 'eye' ? 'Unreviewed' : timing.anchored ? v.event + ' · ' + fmtT(v.cue) : 'Range only';
    hud(this.lanes.length ? slotName : 'No matching clip', label);
    const S = box;
    if (v.inst && v.check === 'eye') {
      const angles = D.videos.filter(other => other.inst === v.inst && other.slot === v.slot && other.check === 'eye');
      const alternate = angles.length > 1 ? D.videos.indexOf(angles[(angles.indexOf(v) + 1) % angles.length]) : -1;
      if (alternate >= 0) {
        const angle = document.createElement('button');
        angle.textContent = 'Switch angle';
        angle.onclick = () => {
          const fraction = P.t / P.dur, playing = P.playing;
          VD.sel = alternate; store.set('vd.id', D.videos[VD.sel].id);
          this.show(); renderLib(); renderSide();
          P.t = fraction * P.dur; P.playing = playing; syncTr();
        };
        S.querySelector('#vRe').after(angle);
      }
    }
    if (timing.anchored) {
      const cue = document.createElement('button');
      cue.textContent = 'Jump to ' + String(v.event || 'cue').toLowerCase();
      cue.onclick = () => {
        P.t = this.timing().animation(v.cue); P.playing = false;
        syncTr(); this.resync(true); this.pl?.pause?.();
      };
      S.querySelector('#vRe').after(cue);
    }
    S.querySelector('#vSync').onclick = (e) => { VD.sync = !VD.sync; store.set('vd.sync', VD.sync); e.target.classList.toggle('on', VD.sync); if (VD.sync) this.resync(true); };
    S.querySelector('#vLoop').onclick = (e) => { VD.loop = !VD.loop; store.set('vd.loop', VD.loop); e.target.classList.toggle('on', VD.loop); };
    S.querySelector('#vVer').onclick = () => {
      v.check = v.check === 'eye' ? (v.db ? 'captions' : 'title') : 'eye';
      VD.filter = v.check === 'eye' ? 'eye' : 'todo';
      changed(); this.show(); renderLib(); renderSide();
    };
    S.querySelector('#vRe').onclick = () => { P.t = 0; P.playing = true; syncTr(); this.resync(true); };
    S.querySelectorAll('[data-nudge]').forEach((b) => b.onclick = () => { v.start = Math.max(0, +((v.start || 0) + +b.dataset.nudge).toFixed(2)); if (v.end && v.end <= v.start) v.start = Math.max(0, v.end - .01); changed(); renderLib(); renderSide(); this.updBar(); this.resync(true); });
    S.querySelector('#vSetS').onclick = () => { if (!this.pl?.ready) return; const at = +this.pl.time().toFixed(2); if (v.end && at >= v.end) return toast('Start must precede end'); v.start = at; changed(); renderLib(); renderSide(); this.updBar(); P.t = 0; syncTr(); this.resync(true); };
    const lv = $('lv');
    if (lv) {
      const pl = this.pl = fileAdapter(lv);
      pl.ready = false;
      lv.onloadedmetadata = () => {
        if (this.pl !== pl) return;
        pl.ready = true;
        if (v.start >= lv.duration || v.end > lv.duration + .05) {
          VD.sync = false; S.querySelector('#vSync').classList.remove('on');
          toast('Local file has different timing. Set its start and end before syncing.');
        } else this.resync(true);
      };
      lv.onerror = () => { if (this.pl === pl) { this.pl = null; toast('Cannot play this video format'); } };
    }
    else if (canYT) {
      const pl = ytAdapter($('ytp'), v, (err) => {
        if (this.pl !== pl) return;
        if (err) {
          this.pl = null; pl.destroy?.();
          box.querySelector('.vstage').innerHTML = fall;
        } else {
          this.resync(true);
          // Some embeds signal ready even when the stream never starts.
          setTimeout(() => {
            if (this.pl !== pl || !VD.sync || !P.playing || pl.time() > 0) return;
            this.pl = null;
            pl.destroy();
            box.querySelector('.vstage').innerHTML = fall;
          }, 15000);
        }
      });
      this.pl = pl;
    }
    this.lastT = P.t; this.lastPlay = null; this.seekingUntil = 0;
  },
  updBar() { const v = D.videos[VD.sel]; const o = $('vid').querySelector('.off'); if (o && v) o.textContent = 'start ' + fmtT(v.start || 0); const sg = $('vid').querySelector('.seg'); if (sg && v) sg.textContent = v.end ? `${fmtT(v.start)}–${fmtT(v.end)}` : `from ${fmtT(v.start || 0)}`; },
  timing() {
    const v = D.videos[VD.sel];
    return referenceTime(v, D.slots[v.slot], P.dur);
  },
  resync(force) {
    const pl = this.pl;
    if (!pl?.ready || (!VD.sync && !force)) return;
    pl.seek(this.timing().video(P.t)); pl.rate(P.speed);
    // YouTube can briefly return the old time after seeking, especially on a loop.
    this.seekingUntil = performance.now() + 550;
    this.lastT = P.t;
    if (VD.sync) { P.playing ? pl.play() : pl.pause(); this.lastPlay = P.playing; }
  },
  followVideo() {
    const pl = this.pl, v = D.videos[VD.sel];
    if (!pl?.ready || !v) return;
    if (VD.sync) {
      if (P.t !== this.lastT) return this.resync();
      if (this.lastPlay !== P.playing) {
        this.lastPlay = P.playing; P.playing ? pl.play() : pl.pause();
      }
      pl.rate(P.speed);
      if (!P.playing) return;
    }
    // Repeated seeks while YouTube is buffering can restart the request.
    if (pl.buffering?.()) return;
    const t = pl.time(), timing = this.timing();
    if (performance.now() < this.seekingUntil && (t < timing.start || t >= timing.end)) return;
    if (!VD.sync) {
      if (VD.loop && v.end > v.start && t >= v.end) pl.seek(v.start);
      return;
    }
    if (t >= timing.end || t < timing.start - .15) {
      if (VD.loop || t < timing.start) {
        P.t = 0;
      } else {
        P.t = P.dur; P.playing = false;
      }
      this.resync();
    } else {
      P.t = this.lastT = timing.animation(t);
    }
    syncTr();
  },
  update(dt) {
    this.followVideo();
    anTab.update.call(anTab, dt);
    // Keep travelling moves (dubki, lion jump) in the half-width view: the camera drifts after the players.
    if (!camGoal && actors.length) { let x = 0, z = 0, n = 0; for (const a of actors) { if (!a.root.visible) continue; x += a.root.position.x; z += a.root.position.z; n++; }
      if (n) { const k = Math.min(1, dt * 3), dx = (x / n - controls.target.x) * k, dz = (z / n - controls.target.z) * k; controls.target.x += dx; controls.target.z += dz; camera.position.x += dx; camera.position.z += dz; } }
  },
  exit() { if (this.pl) { this.pl.destroy && this.pl.destroy(); this.pl = null; } $('vid').innerHTML = ''; view.classList.remove('split'); },
  libHead() { return `<div class="chips">${[['eye', 'Reviewed'], ['todo', 'To check'], ['all', 'All']].map(([k, l]) => `<button data-vf="${k}" class="${VD.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div><input type="search" id="vdQ" placeholder="Move, player, angle or tutorial" value="${esc(VD.q || '')}">`; },
  list() {
    const q = (VD.q || '').toLowerCase(), by = {};
    D.videos.forEach((v, i) => {
      if (VD.filter === 'eye' && v.check !== 'eye') return; if (VD.filter === 'todo' && v.check === 'eye') return;
      if (q && !(v.title + ' ' + (v.angle || '') + ' ' + (v.kind || '') + ' ' + (v.note || '') + ' ' + (v.move || '') + ' ' + v.slot).toLowerCase().includes(q)) return;
      (by[v.slot] = by[v.slot] || []).push([v, i]);
    });
    const order = [...DATA.SLOTS.map((s) => s.id), ...Object.keys(DATA.VIDEO_GROUPS), ...Object.keys(by)].filter((k, i, a) => by[k] && a.indexOf(k) === i);
    const nameOf = (k) => DATA.SLOTS.find((s) => s.id === k)?.name || DATA.VIDEO_GROUPS[k] || k.replace(/_/g, ' ');
    const row = ([v, i], sub) => `<button class="it ${i === VD.sel ? 'on' : ''}" data-vd="${i}"><span class="dot" style="background:${v.check === 'eye' ? 'var(--ok)' : v.check === 'captions' ? 'var(--acc)' : 'var(--warn)'}"></span><span>${sub ? '<span class="mute">↳ </span>' : ''}${esc(sub ? (v.angle && v.angle !== 'unknown' ? v.angle : v.replay ? 'Replay' : 'Another view') : v.title)}<small>${v.end ? `${fmtT(v.start)}–${fmtT(v.end)}` : 'whole video'} · ${esc(v.ch)}</small></span></button>`;
    const MAXG = q ? 400 : 60;
    return (order.length ? '' : '<p class="mute" style="padding:8px">No clips match.</p>') + order.map((k) => {
      const items = by[k], seen = new Map(), out = [];
      for (const it of items) { const key = it[0].inst || 'x' + it[1]; if (!seen.has(key)) { seen.set(key, []); out.push(key); } seen.get(key).push(it); }
      const open = VD.open?.[k] || q || items.some(([, i]) => i === VD.sel), shown = open ? out : out.slice(0, 4);
      return `<div class="grp">${esc(nameOf(k))}<span class="small">${items.length}</span></div>` + shown.slice(0, MAXG).map((key) => seen.get(key).map((it, j) => row(it, j > 0)).join('')).join('') +
        (out.length > shown.length ? `<button class="it" data-vmore="${esc(k)}"><span class="mute">Show ${out.length - shown.length} more</span></button>` : '');
    }).join('') + `<div class="row" style="padding:8px"><button class="sm" id="vdNew">Add a clip</button><button class="sm" id="vdCsv">Export CSV</button></div>`;
  },
  side() {
    const v = D.videos[VD.sel]; if (!v) return '<p class="mute">No clip selected.</p>'; const b = 'videos.' + VD.sel;
    const slot = D.slots[v.slot];
    const cueEditor = slot && this.lanes.length ? `<div class="sec" data-closed="1"><h3>Align a key moment</h3>
      <p class="small mute">Use source seconds and the original animation time at 1×. Mark the range verified to activate this alignment for ${esc(slot.clip)}.</p>
      <label class="fld"><span>Moment</span><input id="vdEvent" value="${esc(v.event || '')}" placeholder="Hand plant"></label>
      <label class="fld"><span>Video (s)</span><input id="vdCue" inputmode="decimal" value="${esc(v.cue ?? '')}"></label>
      <label class="fld"><span>Animation (s)</span><input id="vdPose" inputmode="decimal" value="${esc(v.clip === slot.clip ? v.clipTime : '')}"></label>
      <div class="row"><button class="sm" id="vdPin">Save alignment</button><button class="sm ghost" id="vdClear">Clear</button></div></div>` : '';
    return `${v.kind ? `<div class="sec"><h3>${esc(v.kind)} · ${esc(v.angle)}</h3><p>${esc(v.note)}</p>${this.timing().anchored ? `<p class="small mute">${esc(v.event)} · video ${fmtT(v.cue)} ↔ animation ${Number(v.clipTime).toFixed(2)} s at 1×</p>` : '<p class="small mute">Compare posture and spacing over the full range.</p>'}</div>` : ''}<div class="sec"><h3>Reference clip <button class="sm ghost" id="vdDel">Delete</button></h3>${F.text('Title', b + '.title')}${F.sel('Game action', b + '.slot', [...DATA.SLOTS.map((s) => [s.id, s.name]), ...Object.entries(DATA.VIDEO_GROUPS)])}
      <label class="fld"><span>YouTube link or id</span><input type="text" id="vdId" value="${esc(v.vid)}"></label>
      <label class="fld"><span>Start (m:ss)</span><input type="text" id="vdS" value="${fmtT(v.start)}" inputmode="decimal"></label>
      <label class="fld"><span>End (m:ss)</span><input type="text" id="vdE" value="${v.end ? fmtT(v.end) : ''}" placeholder="whole video" inputmode="decimal"></label>
      ${F.sel('Timing', b + '.check', [['captions', 'From commentary (±3 s)'], ['title', 'Not checked yet'], ['eye', 'Verified by eye']])}${v.inst ? `<p class="small mute">${esc(v.move || '')} · ${esc(v.inst)}${v.outcome ? ' · ' + esc(v.outcome) : ''}${v.sit ? ' · ' + esc(v.sit.replace(/;/g, ', ')) : ''}</p>` : ''}${F.text('Channel', b + '.ch')}
      <label class="fld"><span>Note</span><textarea data-b="${b}.note" style="min-height:70px;font:14px/1.45 var(--ft)">${esc(v.note)}</textarea></label></div>
      ${cueEditor}
      <div class="sec"><h3>Your own video</h3><p class="small mute">Load a clip you recorded or downloaded to play it next to the animation, slowed down with the same speed control. It stays on this device.</p>
      <div class="row"><button class="sm" id="vdLocal">Load a video file…</button>${VD.local ? `<button class="sm" id="vdIn">Set start here</button><button class="sm" id="vdOut">Set end here</button><button class="sm ghost" id="vdUnload">Unload</button>` : ''}</div></div>
      <div class="sec" data-closed="1"><h3>About the timings</h3><p class="small mute">Reviewed clips have been checked visually. A key moment, when available, aligns both timelines for the named animation. Other ranges use proportional timing. Commentary matches in To check are search leads. Verify the action and boundaries before relying on them.</p></div>`;
  },
  afterSide() {
    const S = $('side'); const v = D.videos[VD.sel]; if (!v) return;
    const pin = S.querySelector('#vdPin');
    if (pin) {
      pin.onclick = () => {
        const clip = D.slots[v.slot].clip, cue = parseT($('vdCue').value), clipTime = parseT($('vdPose').value);
        if (!(cue > v.start && cue < v.end && clipTime > 0 && clipTime < DUR(clip))) {
          toast('Both times must be inside their respective ranges'); return;
        }
        Object.assign(v, { event: $('vdEvent').value.trim() || 'Cue', cue, clip, clipTime });
        changed(); this.show(); renderSide();
      };
      S.querySelector('#vdClear').onclick = () => {
        for (const k of ['event', 'cue', 'clip', 'clipTime']) delete v[k];
        changed(); this.show(); renderSide();
      };
    }
    S.querySelector('#vdDel').onclick = () => { D.videos.splice(VD.sel, 1); VD.sel = Math.max(0, VD.sel - 1); changed(); this.show(); renderLib(); renderSide(); };
    S.querySelector('#vdId').onchange = (e) => { const m = e.target.value.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/) || e.target.value.match(/^([A-Za-z0-9_-]{11})$/); if (!m) { toast('That does not look like a YouTube link'); return; } if (v.vid !== m[1]) {
        for (const k of ['cue', 'event', 'clip', 'clipTime', 'kind', 'inst', 'angle', 'replay']) delete v[k];
        v.check = 'title'; VD.filter = 'all';
      } v.vid = m[1]; const t = e.target.value.match(/[?&]t=(\d+)/); if (t) v.start = +t[1]; if (v.end <= v.start) v.end = 0; changed(); this.show(); renderLib(); renderSide(); };
    S.querySelector('#vdS').onchange = (e) => { const at = parseT(e.target.value);
      if (!Number.isFinite(at) || (v.end && at >= v.end)) { e.target.value = fmtT(v.start); return toast('Enter a start before the end'); }
      v.start = at; changed(); renderLib(); this.show(); renderSide(); };
    S.querySelector('#vdE').onchange = (e) => { const at = e.target.value ? parseT(e.target.value) : 0;
      if (!Number.isFinite(at) || (at && at <= v.start)) { e.target.value = v.end ? fmtT(v.end) : ''; return toast('End must follow start'); }
      v.end = at; changed(); renderLib(); this.show(); renderSide(); };
    S.querySelector('#vdLocal').onclick = async () => { const f = await pickFile('video/*'); if (!f) return; if (VD.local) URL.revokeObjectURL(VD.local.url); VD.local = { url: URL.createObjectURL(f), name: f.name, vid: v.vid }; renderSide(); this.show(); };
    const lv = () => $('lv');
    const vi = S.querySelector('#vdIn'); if (vi) vi.onclick = () => { if (lv()) { v.start = +lv().currentTime.toFixed(2); if (v.end <= v.start) v.end = 0; this.updBar(); changed(); renderSide(); renderLib(); } };
    const vo = S.querySelector('#vdOut'); if (vo) vo.onclick = () => { if (lv()) { if (lv().currentTime <= v.start) return toast('End must follow start'); v.end = +lv().currentTime.toFixed(2); this.updBar(); changed(); renderSide(); renderLib(); } };
    const vu = S.querySelector('#vdUnload'); if (vu) vu.onclick = () => { URL.revokeObjectURL(VD.local.url); VD.local = null; renderSide(); this.show(); };
  },
  onChange(p) {
    if (p.endsWith('.title')) { renderLib(); $('vid').querySelector('h3').textContent = D.videos[VD.sel].title; }
    if (/\.(slot|check)$/.test(p)) {
      const v = D.videos[VD.sel];
      if (p.endsWith('.slot')) { v.check = 'title'; v.move = v.slot; }
      VD.filter = v.check === 'eye' ? 'eye' : 'todo';
      this.show(); renderLib(); renderSide();
    }
  },
});
$('libhead').addEventListener('click', (e) => { const b = e.target.closest('[data-vf]'); if (b && TAB === vdTab) { VD.filter = b.dataset.vf;
    if (VD.filter !== 'all' && (D.videos[VD.sel]?.check === 'eye') !== (VD.filter === 'eye')) {
      const next = D.videos.findIndex(v => (v.check === 'eye') === (VD.filter === 'eye'));
      if (next >= 0) { VD.sel = next; vdTab.show(); renderSide(); }
    }
    renderLib(); } });
$('libhead').addEventListener('input', (e) => { if (e.target.id === 'vdQ' && TAB === vdTab) { VD.q = e.target.value; clearTimeout(VD.qh); VD.qh = setTimeout(() => { const L = $('list'); L.innerHTML = vdTab.list(); }, 120); } });
// The moves database as CSV again, with verified and the edited times, so it can replace reference/kabaddi_moves.csv.
async function videoCSV() {
  const cols = ['clip_id', 'instance_id', 'move_id', 'title', 'video_id', 'start_s', 'end_s', 'camera_angle', 'is_replay', 'outcome', 'verified', 'commentary_quote', 'channel', 'slot', 'kind', 'event', 'cue_s', 'animation', 'clip_time_s'];
  const q = (x) => { x = x == null ? '' : String(x); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
  const lines = [cols.join(',')].concat(D.videos.map((v) => [v.id || '', v.inst || '', v.move || v.slot, v.title, v.vid, v.start || 0, v.end || 0, v.angle || 'unknown', v.replay ? 'y' : 'n', v.outcome || '', v.check === 'eye' ? 'y' : 'n', v.note || '', v.ch || '', v.slot, v.kind, v.event, v.cue, v.clip, v.clipTime].map(q).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  if (CAP.downloads) { try { await CAP.downloads.save({ filename: 'kabaddi_moves_reviewed.csv', data: blob }); toast('Saved kabaddi_moves_reviewed.csv'); return; } catch (e) {} }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'kabaddi_moves_reviewed.csv'; a.click();
}
$('list').addEventListener('click', (e) => {
  if (TAB !== vdTab) return;
  if (e.target.id === 'vdNew') { const cur = D.videos[VD.sel]; D.videos.push({ slot: cur?.slot || 'raider_toe_touch', title: 'New clip', vid: '', start: 0, end: 0, check: 'title', note: '', ch: '' }); VD.sel = D.videos.length - 1; VD.filter = 'all'; changed(); vdTab.show(); renderLib(); renderSide(); return; }
  if (e.target.id === 'vdCsv') { videoCSV(); return; }
  const mo = e.target.closest('[data-vmore]'); if (mo) { VD.open = { ...(VD.open || {}), [mo.dataset.vmore]: 1 }; renderLib(); return; }
  const b = e.target.closest('[data-vd]'); if (!b) return; VD.sel = +b.dataset.vd; store.set('vd.id', D.videos[VD.sel].id); P.t = 0; vdTab.show(); renderLib(); renderSide(); if (isPhone()) scrollTo({ top: 0, behavior: 'smooth' });
});

// ================================================================= DESIGN ==
// The Kabaddi Online design system, from the project's kabaddi/design folder.
const DS = window.__DESIGN__ || { logos: {}, icons: {}, previews: [] };
const DSG = { sec: store.get('ds.sec', 'palette'), theme: store.get('ds.theme', 'dark') };
const PALETTE = [['Surfaces', ['ground', 'surface-1', 'surface-2', 'surface-3', 'line-strong']], ['Text', ['ink', 'ink-muted', 'ink-faint']], ['Brand', ['kesari', 'kesari-hover', 'kesari-text', 'kesari-tint']], ['Teams and states', ['aasmani', 'aasmani-text', 'haldi', 'jeet', 'out']], ['Court', ['court-mat', 'court-lobby', 'court-line', 'court-mitti', 'hud-plate']]];
const TYPE = [['display-xl', 'italic 900 96px/0.9 var(--font-display)', 'SUPER TACKLE'], ['score', 'italic 900 72px/1 var(--font-display)', '14 · 11'], ['display-l', '900 64px/0.92 var(--font-display)', 'Raid'], ['title', '800 36px/1 var(--font-display)', 'Toe touch'], ['heading', '800 22px/1.1 var(--font-display)', 'Pose tweak'], ['hud-label', '800 14px/1 var(--font-display)', 'DO OR DIE'], ['body', '400 15px/22px var(--font-ui)', 'The raider stretches a toe back to touch the corner.'], ['label', '500 13px/18px var(--font-ui)', 'Blend in (s)'], ['caption', '600 12px/16px var(--font-ui)', 'BUILT-IN CLIPS'], ['chant', '600 28px/1.1 var(--font-deva)', 'कबड्डी कबड्डी'], ['mono', '500 13px var(--font-mono)', 'spine_02 · 1.49 / 2.67']];
function designPage() {
  const sec = DSG.sec;
  if (sec === 'palette') {
    return `<h2>Colour</h2><p class="lead">Kesari (saffron) marks the one most important thing on screen. Areas step through surfaces, not borders. Selection is a kesari-tint fill.</p>` +
      PALETTE.map(([g, ks]) => `<h3 style="font:600 12px var(--font-ui);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-muted);margin:16px 0 8px">${g}</h3><div class="sw">${ks.map((k) => `<div><i style="background:var(--${k})"></i><span>${k}</span><code data-tok="${k}"></code></div>`).join('')}</div>`).join('');
  }
  if (sec === 'type') return `<h2>Type</h2><p class="lead">Archivo for everything: 900 at 62% width for titles and game moments (italic for action), 800 for headings, regular width for tools. Mukta for the chant, JetBrains Mono for bones and timecodes.</p><div class="ts">${TYPE.map(([n, f, t]) => `<div><code>${n}</code><span style="font:${f};${/display|score|title|heading|hud/.test(n) ? 'font-stretch:var(--display-width);' : ''}${n === 'caption' || n === 'hud-label' ? 'letter-spacing:.08em;' : ''}">${esc(t)}</span></div>`).join('')}</div>`;
  if (sec === 'logos') return `<h2>Logos</h2><p class="lead">KABADDI in ink over the second word in kesari, Archivo Black Italic, drawn as outlines.</p><div class="logos">${Object.entries(DS.logos).map(([n, svg]) => `<div class="${/onlight/.test(n) ? 'lt' : ''}" title="${esc(n)}">${svg}</div>`).join('')}</div>`;
  if (sec === 'icons') return `<h2>Icons</h2><p class="lead">Game-moment icons for the HUD and call-outs.</p><div class="icons">${Object.entries(DS.icons).map(([n, svg]) => `<div>${svg}${esc(n.replace(/-/g, ' '))}</div>`).join('')}</div>`;
  const pv = DS.previews.find((x) => x.name === sec);
  if (pv) return `<h2>${esc(pv.name.replace(/([a-z])([A-Z])/g, '$1 $2'))}</h2><p class="lead">${esc(pv.sub)}</p><div class="card2">${pv.body}</div>`;
  return '';
}
const dsTab = tab({
  id: 'design', name: 'Design', transport: false,
  enter() { const d = $('design'); d.classList.add('on'); this.show(); },
  show() {
    const d = $('design'); d.setAttribute('data-theme', DSG.theme); d.innerHTML = `<div class="dpage">${designPage()}</div>`;
    d.querySelectorAll('[data-tok]').forEach((c) => { c.textContent = getComputedStyle(d).getPropertyValue('--' + c.dataset.tok).trim(); });
    d.querySelectorAll('svg').forEach((svg) => { svg.removeAttribute('width'); svg.removeAttribute('height'); });
    d.scrollTop = 0;
  },
  exit() { const d = $('design'); d.classList.remove('on'); d.innerHTML = ''; },
  list() {
    const it = (k, n) => `<button class="it ${DSG.sec === k ? 'on' : ''}" data-ds="${k}"><span>${esc(n)}</span></button>`;
    const groups = {}; DS.previews.forEach((p) => { (groups[p.group || 'Components'] = groups[p.group || 'Components'] || []).push(p); });
    return `<div class="grp">Foundations</div>${it('palette', 'Colour')}${it('type', 'Type')}${it('logos', 'Logos')}${it('icons', 'Icons')}` +
      Object.entries(groups).map(([g, ps]) => `<div class="grp">${esc(g)}</div>` + ps.map((p) => it(p.name, p.name.replace(/([a-z])([A-Z])/g, '$1 $2'))).join('')).join('');
  },
  side() {
    return `<div class="sec"><h3>Theme</h3><div class="row"><button class="${DSG.theme === 'dark' ? 'on' : ''}" data-dst="dark">Dark</button><button class="${DSG.theme === 'light' ? 'on' : ''}" data-dst="light">Light</button></div><p class="small mute">Dark is the default for the game and this workbench. Light is for menus, docs and the web page.</p></div>
      <div class="sec" data-closed="1"><h3>Rules</h3><p class="small mute">One kesari thing per view. Separate areas by surface steps, not borders. A selected row is a kesari-tint fill with kesari-text, never a side stripe. The −10° raid slant is for game moments; tool panels stay upright.</p></div>
      <div class="sec" data-closed="1"><h3>Files</h3><p class="small mute">kabaddi/design: tokens.css, components.css (ko- classes), tokens.json, logos/, icons/, previews/. The game and this workbench load the same tokens.</p></div>`;
  },
  afterSide() { $('side').querySelectorAll('[data-dst]').forEach((b) => b.onclick = () => { DSG.theme = b.dataset.dst; store.set('ds.theme', DSG.theme); renderSide(); this.show(); }); },
});
$('list').addEventListener('click', (e) => { if (TAB !== dsTab) return; const b = e.target.closest('[data-ds]'); if (!b) return; DSG.sec = b.dataset.ds; store.set('ds.sec', DSG.sec); renderLib(); dsTab.show(); if (isPhone()) scrollTo({ top: 0, behavior: 'smooth' }); });

// =============================================================== VERSIONS ==
// Every asset keeps its versions: game-data snapshots you save here, athlete
// bodies, clip versions per move and music takes. Compare any two.
const VS = { sel: store.get('vs.sel', 'cur'), cmp: store.get('vs.cmp', 'v0'), list: store.get('versions', []) };
const snapData = (id) => id === 'cur' ? D : id === 'v0' ? DATA.defaults() : (() => { const v = VS.list.find((x) => x.id === id); return v ? DATA.merge(DATA.defaults(), JSON.parse(v.json)) : null; })();
const snapName = (id) => id === 'cur' ? 'Now (unsaved edits included)' : id === 'v0' ? 'v0 · Game defaults' : (VS.list.find((x) => x.id === id)?.label || id);
async function saveVersions() {
  store.set('versions', VS.list);
  if (CAP.db) { try { await CAP.db.doc('versions/index').set({ list: VS.list.map(({ json, ...m }) => m), at: Date.now() }); } catch (e) { console.warn(e); } }
}
async function loadVersionsDb() {
  if (!CAP.db) return; try {
    const s = await CAP.db.doc('versions/index').get(); if (!s.exists) return;
    for (const m of s.data().list || []) { if (VS.list.some((x) => x.id === m.id)) continue; const d = await CAP.db.doc('versions/' + m.id).get(); if (d.exists) VS.list.push({ ...m, json: d.data().json }); }
    VS.list.sort((a, b) => a.at - b.at); store.set('versions', VS.list); if (TAB === vsTab) { renderLib(); vsTab.show(); }
  } catch (e) { console.warn(e); }
}
function flat(o, pre = '', out = {}) {
  if (o && typeof o === 'object' && !Array.isArray(o)) { for (const k in o) flat(o[k], pre ? pre + '.' + k : k, out); }
  else if (Array.isArray(o) && o.length && typeof o[0] === 'object' && o.length > 40) out[pre] = `${o.length} entries`;
  else if (Array.isArray(o)) { if (o.every((x) => typeof x !== 'object')) out[pre] = JSON.stringify(o); else o.forEach((x, i) => flat(x, pre + '.' + i, out)); }
  else out[pre] = o;
  return out;
}
const SEC_NAMES = { tuning: 'Tuning', squads: 'Players', arenas: 'Arenas', slots: 'Animations', items: 'Items', sounds: 'Sounds', music: 'Music', models: 'Models', videos: 'Videos', crowd: 'Crowd', arena: 'Arena in game' };
function diffData(A, B) {
  const out = {};
  for (const k of Object.keys(SEC_NAMES)) {
    const a = flat(A[k], k), b = flat(B[k], k), rows = [];
    for (const p of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[p]) !== JSON.stringify(b[p])) rows.push([p, a[p], b[p]]);
    if (k === 'videos') { const va = (A.videos || []).filter((v) => v.check === 'eye').length, vb = (B.videos || []).filter((v) => v.check === 'eye').length; if (va !== vb) rows.push(['videos verified', va, vb]); }
    if (rows.length) out[k] = rows;
  }
  return out;
}
const fmtV = (x) => x === undefined ? '—' : typeof x === 'number' ? String(+x.toFixed(4)) : String(x).length > 60 ? String(x).slice(0, 57) + '…' : String(x);
const vsTab = tab({
  id: 'versions', name: 'Versions', transport: false,
  enter() { setBackdrop('studio'); $('design').classList.add('on'); this.show(); loadVersionsDb(); },
  exit() { $('design').classList.remove('on'); $('design').innerHTML = ''; },
  show() {
    const d = $('design'); d.removeAttribute('data-theme');
    const A = snapData(VS.sel), B = snapData(VS.cmp);
    if (!A || !B) { d.innerHTML = '<div class="dpage"><p class="lead">Pick two versions.</p></div>'; return; }
    const df = diffData(B, A), n = Object.values(df).reduce((s, r) => s + r.length, 0);
    const bodyA = verBody(A), bodyB = verBody(B);
    d.innerHTML = `<div class="dpage"><h2>${esc(snapName(VS.cmp))} → ${esc(snapName(VS.sel))}</h2><p class="lead">${n ? `${n} change${n === 1 ? '' : 's'} across ${Object.keys(df).length} part${Object.keys(df).length === 1 ? '' : 's'} of the game data.` : 'No differences.'} Body: ${esc(bodyB)}${bodyA !== bodyB ? ' → ' + esc(bodyA) : ''}.</p>` +
      Object.entries(df).map(([k, rows]) => `<div class="card2" style="padding-bottom:6px"><b>${esc(SEC_NAMES[k])} <span class="mute" style="font:500 12px var(--font-ui)">${rows.length}</span></b><table class="vdiff">${rows.slice(0, 120).map(([p, a, b]) => `<tr><td>${esc(p.replace(k + '.', ''))}</td><td class="o">${esc(fmtV(a))}</td><td>→</td><td class="n">${esc(fmtV(b))}</td></tr>`).join('')}${rows.length > 120 ? `<tr><td colspan="4" class="mute">…and ${rows.length - 120} more</td></tr>` : ''}</table></div>`).join('') + '</div>';
    hud('Versions', snapName(VS.sel));
  },
  libHead() { return `<div class="row" style="margin:0 0 4px"><input type="text" id="vsLabel" placeholder="Name this version, e.g. stocky body + new tuning"><button class="pri sm" id="vsSave">Save version</button></div>`; },
  list() {
    const it = (id, name, sub) => `<button class="it ${VS.sel === id ? 'on' : ''}" data-vs="${esc(id)}"><span class="dot" style="background:${VS.cmp === id ? 'var(--aasmani)' : 'var(--dim)'}"></span><span>${esc(name)}<small>${esc(sub)}</small></span>${VS.cmp === id ? '<span class="tag">base</span>' : ''}</button>`;
    return `<div class="grp">Game data</div>` + it('cur', 'Now', 'everything as it is in the workbench') + VS.list.slice().reverse().map((v) => it(v.id, v.label, new Date(v.at).toLocaleString() + (v.note ? ' · ' + v.note : ''))).join('') + it('v0', 'v0 · Game defaults', 'what the game ships with') +
      `<div class="grp">Athlete body</div>` + DATA.VERSIONS.body.slice().reverse().map((v) => `<button class="it" data-vgo="models:${v.id}"><span class="dot" style="background:${D.models.athlete.body === v.id ? 'var(--acc)' : 'var(--dim)'}"></span><span>${esc(v.id + ' · ' + v.label)}<small>${esc(v.date)} · ${esc(v.file)}</small></span></button>`).join('') +
      `<div class="grp">Move clips</div>` + Object.entries(DATA.VERSIONS.clips).map(([slot, cs]) => `<button class="it" data-vgo="slot:${slot}"><span class="dot" style="background:var(--dim)"></span><span>${esc(DATA.SLOTS.find((x) => x.id === slot)?.name || slot)}<small>${cs.length} versions · in game: ${esc(clipLabel(D.slots[slot].clip))}</small></span></button>`).join('') +
      `<div class="grp">Music takes</div>` + Object.entries(D.music || {}).map(([k, m]) => `<button class="it" data-vgo="music:${k}"><span class="dot" style="background:var(--dim)"></span><span>${esc(m.name)}<small>in game: ${esc(m.file.split('/').pop())}</small></span></button>`).join('');
  },
  side() {
    const v = VS.list.find((x) => x.id === VS.sel);
    return `<div class="sec"><h3>Compare</h3><label class="fld"><span>Base</span><select id="vsCmp">${[['v0', 'v0 · Game defaults'], ...VS.list.map((x) => [x.id, x.label]), ['cur', 'Now']].map(([id, n]) => `<option value="${esc(id)}" ${VS.cmp === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><p class="small mute">The page shows what changed from the base to the version picked in the list.</p></div>` +
      (v ? `<div class="sec"><h3>${esc(v.label)}</h3><p class="small mute">${new Date(v.at).toLocaleString()}</p>${v.note ? `<p class="small">${esc(v.note)}</p>` : ''}<div class="row"><button id="vsRestore">Restore this version</button><button class="ghost" id="vsDl">Download</button><button class="ghost" id="vsDel">Delete</button></div><p class="small mute">Restoring saves "Now" as a version first, so nothing is lost.</p></div>` : '') +
      `<div class="sec" data-closed="1"><h3>How versions map to the repo</h3><p class="small mute">Each saved version is a full gamedata.json. Models, clips and music are files in the project folder, and the data names which one the game uses, so a commit of gamedata.json plus the asset files is one version. The list is in <code>kabaddi/workbench/versions.json</code>.</p></div>`;
  },
  afterSide() {
    const S = $('side');
    S.querySelector('#vsCmp').onchange = (e) => { VS.cmp = e.target.value; store.set('vs.cmp', VS.cmp); renderLib(); this.show(); };
    const v = VS.list.find((x) => x.id === VS.sel); if (!v) return;
    S.querySelector('#vsRestore').onclick = async () => { await snapshot('Before restoring ' + v.label, ''); D = DATA.merge(DATA.defaults(), JSON.parse(v.json)); changed(); toast('Restored ' + v.label); VS.sel = 'cur'; rebuildAll(); };
    S.querySelector('#vsDl').onclick = async () => { const blob = new Blob([v.json], { type: 'application/json' }); const fn = 'gamedata_' + v.id + '.json'; if (CAP.downloads) { try { await CAP.downloads.save({ filename: fn, data: blob }); return; } catch (e) {} } const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fn; a.click(); };
    S.querySelector('#vsDel').onclick = async () => { VS.list = VS.list.filter((x) => x !== v); VS.sel = 'cur'; await saveVersions(); renderLib(); renderSide(); this.show(); };
  },
});
function verBody(d) { const id = d.models?.athlete?.body || 'v1'; return id + ' · ' + (DATA.VERSIONS.body.find((x) => x.id === id)?.label || ''); }
async function snapshot(label, note) {
  const n = VS.list.length + 1, id = 'v' + n + '-' + Date.now().toString(36);
  const v = { id, label: `v${n} · ${label || 'Saved ' + new Date().toLocaleDateString()}`, note, at: Date.now(), json: JSON.stringify(D) };
  VS.list.push(v); if (VS.list.length > 30) VS.list.shift();
  if (CAP.db) { try { await CAP.db.doc('versions/' + id).set({ json: v.json, at: v.at }); } catch (e) { console.warn(e); } }
  await saveVersions(); return v;
}
$('libhead').addEventListener('click', async (e) => { if (TAB !== vsTab || e.target.id !== 'vsSave') return; const l = $('vsLabel').value.trim(); const v = await snapshot(l, ''); VS.sel = v.id; toast('Saved ' + v.label); renderLib(); renderSide(); vsTab.show(); });
$('list').addEventListener('click', (e) => {
  if (TAB !== vsTab) return;
  const g = e.target.closest('[data-vgo]'); if (g) { const [k, v] = g.dataset.vgo.split(':'); if (k === 'models') { MD.sel = 'body:' + v; MD.cmp = DATA.VERSIONS.body.find((x) => x.id !== v)?.id || ''; go('models'); } else if (k === 'slot') { AN.mode = 'slots'; AN.slot = v; const cs = DATA.VERSIONS.clips[v].filter((c) => CLIPS[c] && c !== D.slots[v].clip); AN.cmp = cs[0] || ''; go('animations'); } else if (k === 'music') { SN.sel = 'm:' + v; go('sounds'); } return; }
  const b = e.target.closest('[data-vs]'); if (!b) return; VS.sel = b.dataset.vs; store.set('vs.sel', VS.sel); renderLib(); renderSide(); vsTab.show();
});

// =================================================================== DATA ==
function diffSummary() {
  const d0 = DATA.defaults(); const out = [];
  const tn = Object.keys(D.tuning).filter((k) => D.tuning[k] !== d0.tuning[k]).length; out.push(['Tuning', tn ? `${tn} numbers changed` : 'defaults']);
  const sl = Object.keys(D.slots).filter((k) => JSON.stringify(D.slots[k]) !== JSON.stringify(d0.slots[k])).length; out.push(['Animations', sl ? `${sl} actions changed` : 'defaults']);
  out.push(['Players', JSON.stringify(D.squads) === JSON.stringify(d0.squads) ? 'defaults' : 'edited']);
  out.push(['Arenas', `${Object.keys(D.arenas).length} arenas, "${D.arenas[D.arena]?.name}" in game`]);
  out.push(['Items', `${Object.keys(D.items).length} items, ${Object.values(D.arenas).reduce((s, a) => s + (a.props || []).length, 0)} placed`]);
  out.push(['Music', `${Object.keys(D.music || {}).length} tracks`]);
  out.push(['Sounds', `${Object.keys(D.sounds).length} sounds${Object.values(D.sounds).some((s) => s.file) ? ', some from files' : ''}`]);
  out.push(['Videos', `${D.videos.length} reference clips`]);
  if ((D.clipFiles || []).length) out.push(['Clip files', D.clipFiles.join(', ')]);
  return out;
}
const exportJSON = () => JSON.stringify({ ...D, savedAt: new Date().toISOString() }, null, 1);
const daTab = tab({
  id: 'data', name: 'Save & export', transport: false,
  enter() { setBackdrop(D.arena); frame([0, 0, 0], [0, 9, 16]); this.spin = 0; $('hudl').innerHTML = ''; },
  update(dt) { this.spin += dt * 0.08; const r = 17; camera.position.set(Math.sin(this.spin) * r, 8, Math.cos(this.spin) * r); controls.target.set(0, 0, 0); camGoal = null; if (arena) arena.update(dt, performance.now() / 1000, 0.5); },
  list() { return `<div class="grp">What's in the game data</div>` + diffSummary().map(([a, b]) => `<div class="it" style="cursor:default"><span>${esc(a)}<small>${esc(b)}</small></span></div>`).join(''); },
  side() {
    const size = new Blob([exportJSON()]).size;
    return `<div class="sec"><h2>One file for the game</h2><p>Everything you change here is saved as you go${CAP.db ? ' and shared with the project, so the game threads can pick it up' : ' in this browser'}. Export <code>gamedata.json</code> to put it in the game. Size now: ${(size / 1024).toFixed(0)} KB.</p>
      <div class="row">${CAP.downloads ? '<button class="pri" id="daDl">Download gamedata.json</button>' : ''}<button id="daCopy" class="${CAP.downloads ? '' : 'pri'}">Copy JSON</button><button id="daLoader">Copy game loader</button></div></div>
      <div class="sec"><h3>Bring data in</h3><div class="row"><button id="daFile">Open a gamedata.json…</button><button id="daPaste">Paste JSON…</button>${CAP.files ? '<button id="daProj">From project files…</button>' : ''}${CAP.db ? '<button id="daShared">Reload shared copy</button>' : ''}</div></div>
      <div class="sec"><h3>How the game uses it</h3><pre>import { applyGameData } from './gamedata.js';
const data = await (await fetch('gamedata.json')).json();
applyGameData(data, { C, SQUADS, STYLES, COURT, sfx });
// C: tuning numbers, SQUADS: teams, STYLES/COURT: arena,
// sfx: sound events; data.slots says which clip each action plays</pre><p class="small mute">The loader is saved next to the workbench in the project as <code>kabaddi/workbench/gamedata.js</code>. Missing fields fall back to the defaults, so older files keep working.</p></div>
      <div class="sec"><h3>Start over</h3><button id="daReset">Reset everything to the game's defaults</button></div>`;
  },
  afterSide() {
    const S = $('side');
    const dl = S.querySelector('#daDl'); if (dl) dl.onclick = async () => { try { await CAP.downloads.save({ filename: 'gamedata.json', data: new Blob([exportJSON()], { type: 'application/json' }) }); toast('Saved gamedata.json'); } catch (e) { toast('Download was declined'); } };
    S.querySelector('#daCopy').onclick = async () => { try { await navigator.clipboard.writeText(exportJSON()); toast('Copied the game data'); } catch (e) { modal(`<h3>Copy this</h3><textarea style="min-height:50vh">${esc(exportJSON())}</textarea><div class="row"><button data-close>Close</button></div>`); } };
    S.querySelector('#daLoader').onclick = async () => { try { await navigator.clipboard.writeText(window.__LOADER__ || ''); toast('Copied gamedata.js'); } catch (e) { modal(`<h3>gamedata.js</h3><textarea style="min-height:50vh">${esc(window.__LOADER__ || '')}</textarea><div class="row"><button data-close>Close</button></div>`); } };
    const load = (txt, from) => { try { const j = JSON.parse(txt); if (j.format && j.format !== 'kabaddi-gamedata') throw new Error('not a kabaddi gamedata file'); D = DATA.merge(DATA.defaults(), j); DATA.migrate(D, j.version || 1); DATA.mergeVideoDb(D.videos); for (const T of D.squads) for (const p of T.players) if (p.name == null) p.name = p.n; changed(); toast('Loaded ' + from); rebuildAll(); } catch (e) { toast('Could not load: ' + e.message); } };
    S.querySelector('#daFile').onclick = async () => { const f = await pickFile('.json,application/json'); if (f) load(await f.text(), f.name); };
    S.querySelector('#daPaste').onclick = () => { modal(`<h3>Paste game data</h3><textarea id="daTxt" style="min-height:40vh"></textarea><div class="row"><button class="pri" id="daGo">Load</button><button data-close>Cancel</button></div>`); $('daGo').onclick = () => { load($('daTxt').value, 'pasted data'); closeModal(); }; };
    const pj = S.querySelector('#daProj'); if (pj) pj.onclick = () => projectPicker(/gamedata.*\.json$/i, async (p) => { const r = await CAP.files.read(p); load(new TextDecoder().decode(r.bytes), p); });
    const sh = S.querySelector('#daShared'); if (sh) sh.onclick = async () => { lastSync = {}; if (await loadDb(true)) { toast('Reloaded the shared copy'); rebuildAll(); } else toast('Nothing shared yet'); };
    S.querySelector('#daReset').onclick = () => { modal(`<h3>Reset everything?</h3><p class="mute">Tuning, players, arenas, items, sounds, animation choices and the video list all go back to the defaults.</p><div class="row"><button class="pri" id="daYes">Reset</button><button data-close>Cancel</button></div>`); $('daYes').onclick = () => { D = DATA.defaults(); for (const T of D.squads) for (const p of T.players) p.name = p.n; changed(); closeModal(); rebuildAll(); }; };
  },
});
// squads: the game reads .n; keep .n in step with the name field

// Engine modules (workbench/src/engine): lighting, post-process, perf HUD and the editor tabs.
const ctx = {
  THREE, $, esc, clamp, store, toast, isPhone, renderer, scene, camera, controls, world, extras, view,
  get D() { return D; }, changed, getP, setP, F, hud, frame, setBackdrop, backdropSelect, ring, modal, closeModal, pickFile, DATA,
  get backdropKey() { return backdropKey; }, get arena() { return arena; }, get TAB() { return TAB; }, get TABS() { return TABS; }, get actors() { return actors; },
  tab, go, renderLib, renderSide, renderTabs, P, syncTr, CLIPS, DUR, clipLabel, META, SPOT, spots,
  // An athlete in the editor world; it is disposed with the rest when the tab changes.
  addActor(kit, build, opt = {}) { const a = new Actor(kit, build, opt.style, opt.outline, opt.body); actors.push(a); return a; },
  dropActor(a) { const i = actors.indexOf(a); if (i >= 0) actors.splice(i, 1); a.dispose(); },
  get camGoal() { return camGoal; }, set camGoal(v) { camGoal = v; },
};
ENG = mountEngine(ctx);

const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta());
  if (TAB.transport && P.playing && !(TAB === vdTab && VD.sync && vdTab.pl)) {
    P.t += dt * P.speed;
    if (P.t >= P.dur) {
      const inspector = TAB===mdTab ? mdTab : TAB===anTab && AN.mode==='basics' ? basicInspector : null;
      if (P.loop && inspector?.motion) { inspector.wrap(); P.t %= P.dur; }
      else if (P.loop && TAB===anTab) { anTab.wrap(); P.t %= P.dur; }
      else P.t = P.loop ? 0 : P.dur;
    }
    syncTr();
  }
  if (camGoal) { controls.target.lerp(camGoal.t, 0.12); camera.position.lerp(camGoal.p, 0.12); if (camera.position.distanceTo(camGoal.p) < 0.01) camGoal = null; }
  if (TAB.update && asset) TAB.update(dt);
  if (arena && TAB !== arTab && TAB !== daTab) arena.update(dt, performance.now() / 1000, 0.3);
  controls.update(); keepCamIn();
  ENG.frame(dt);
  if (TAB.id !== 'sounds') ENG.render(dt);
}

(async () => {
  $('status').querySelector('span').textContent = 'Loading models…';
  asset = await loadAthlete(window.__ATHLETE__, window.__MOVES__);
  for (const k in asset.clips) { CLIPS[k] = asset.clips[k]; CLIPSRC[k] = k.startsWith('KB_') ? 'kabaddi' : 'base'; }
  BODIES.v1 = asset;
  BODIES.v12 = await loadBody(window.__ROSTER_DETAIL__);
  BODIES.v11 = await loadBody(window.__ROSTER__);
  window.__ROSTER__ = window.__ROSTER_DETAIL__ = null;
  BODIES.v10 = await loadBody(window.__DETAIL__);
  window.__DETAIL__ = null;
  BODIES.v9 = await loadBody(window.__COURT__);
  window.__COURT__ = null;
  BODIES.v8 = await loadBody(window.__MHR__);
  window.__MHR__ = null;
  BODIES.v7 = await loadBody(window.__KIT__);
  window.__KIT__ = null;
  BODIES.v5 = await loadBody(window.__RAIDER__);
  window.__RAIDER__ = null;
  BODIES.v6 = await loadBody(window.__COVER__);
  window.__COVER__ = null;
  BODIES.v4 = await loadBody(window.__FIT__);
  window.__FIT__ = null;
  BODIES.v3 = await loadBody(window.__LEAGUE__);
  window.__LEAGUE__ = null;
  try { BODIES.v2 = await loadBody(window.__BODY_MH__); } catch (e) { console.warn('body v2', e); }
  try { const mc = await loadBody(window.__MOCAP__); for (const k in mc.clips) { if (!(window.__MOCAP_INFO__ || {})[k]) continue; CLIPS[k] = mc.clips[k]; CLIPSRC[k] = 'mocap'; } } catch (e) { console.warn('mocap', e); }
  for (const it of Object.values(D.items)) if (it.glb) await loadItemGLB(it).catch(() => {});
  setBackdrop(D.arena);
  $('status').querySelector('span').textContent = store.get('data', null) ? 'Saved in this browser' : 'Defaults';
  resize(); const h = location.hash.slice(1); go(TABS.some((t) => t.id === h) ? h : 'models');
  resize(); loop();
  window.WB = { D: () => D, go, P, AN, CLIPS, actors: () => actors, tab: () => TAB, ENG, IT, AR, VS };
  try {
    mountFeedback($('fb'), { toast,
      onSend: async (md, notes) => {
        if (!CAP.db) { try { await navigator.clipboard.writeText(md); } catch (e) {} toast('Copied your notes: paste them in the thread'); return; }
        try { await CAP.db.doc('feedback/' + Date.now()).set({ markdown: md, count: notes.length, tab: TAB.id, at: Date.now() }); toast(`Sent ${notes.length} note${notes.length === 1 ? '' : 's'} to the project. Tell Claude in the thread to read them.`, 4200); }
        catch (e) { toast('Could not send: ' + (e.code || e.message)); }
      } });
  } catch (e) { console.warn('feedback', e); }
})();
// keep player .n (what the game reads) in step with the edited name
$('side').addEventListener('input', (e) => { const p = e.target.dataset?.b; if (p && /^squads\.\d+\.players\.\d+\.name$/.test(p)) setP(D, p.replace(/name$/, 'n'), e.target.value); });
