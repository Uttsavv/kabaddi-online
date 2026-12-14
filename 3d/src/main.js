import * as THREE from 'three';
import { Rig, blankPose, initPools, flushPools, setLook, getLook, LOOKS, poolArrays } from './rig.js';
import { buildArena, FX, LX, EZ, BAULK, BONUS } from './arena.js';
import { Sfx } from './audio.js';
import { CFG, buildDevPanel } from './cfg.js';

// ================================================================ setup
const STEP = 1 / 60;
const qs = new URLSearchParams(location.search);
const coarse = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
const QUALITY = qs.get('q') || (coarse ? 'low' : 'med');
const LOOK_KEY = 'kabaddi3d.look';
let startLook = qs.get('look'); try { startLook = startLook || localStorage.getItem(LOOK_KEY); } catch (e) { /* ignore */ }
const rand = Math.random, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const side = (t) => (t === 0 ? -1 : 1);
const hyp = Math.hypot;
const dist = (a, b) => hyp(a.x - b.x, a.z - b.z);
const angTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const wrapA = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const nowS = () => performance.now() / 1000;

const TEAMS = [
  { name: 'YOU', jersey: 0xff6a12, shorts: 0x161226, shoe: 0xf4f4f4, glow: 0xffa040 },
  { name: 'CPU', jersey: 0x1f6dff, shorts: 0x0a1534, shoe: 0x1c1c2a, glow: 0x59a6ff },
];
const SKINS = [0x9a6038, 0xb07546, 0x8a5430, 0xc08a5a, 0x7c4a28];
const HAIRC = [0x16100c, 0x1d1410, 0x0f0b10, 0x2a1a12];
const ROLES = ['Left corner', 'Left in', 'Left cover', 'Lead raider', 'Right cover', 'Right in', 'Right corner'];
// Fictional squads. Ratings 0-100 drive speed, struggle strength, escapes,
// reach and tackle success. Paste your own (e.g. real player stats) in the dev panel.
const DEFAULT_SQUADS = [
  [
    { name: 'Arjun', num: 7, spd: 62, str: 90, agi: 48, raid: 38, tackle: 93, stam: 80 },
    { name: 'Vikas', num: 4, spd: 70, str: 76, agi: 58, raid: 50, tackle: 82, stam: 76 },
    { name: 'Sunil', num: 10, spd: 82, str: 66, agi: 78, raid: 80, tackle: 60, stam: 84 },
    { name: 'Rohit', num: 1, spd: 95, str: 64, agi: 93, raid: 96, tackle: 42, stam: 86 },
    { name: 'Ajay', num: 9, spd: 85, str: 70, agi: 82, raid: 86, tackle: 58, stam: 78 },
    { name: 'Manjeet', num: 5, spd: 68, str: 84, agi: 55, raid: 45, tackle: 85, stam: 80 },
    { name: 'Karan', num: 11, spd: 64, str: 91, agi: 46, raid: 36, tackle: 91, stam: 76 },
  ],
  [
    { name: 'Deepak', num: 3, spd: 63, str: 88, agi: 50, raid: 40, tackle: 92, stam: 78 },
    { name: 'Sandeep', num: 8, spd: 72, str: 78, agi: 60, raid: 54, tackle: 80, stam: 80 },
    { name: 'Ravi', num: 6, spd: 84, str: 68, agi: 80, raid: 82, tackle: 58, stam: 80 },
    { name: 'Amit', num: 10, spd: 93, str: 70, agi: 90, raid: 94, tackle: 44, stam: 84 },
    { name: 'Mohit', num: 12, spd: 86, str: 66, agi: 84, raid: 85, tackle: 55, stam: 82 },
    { name: 'Vijay', num: 2, spd: 66, str: 86, agi: 54, raid: 44, tackle: 86, stam: 78 },
    { name: 'Nitin', num: 13, spd: 62, str: 92, agi: 47, raid: 35, tackle: 90, stam: 79 },
  ],
];
function validSquads(s) {
  return Array.isArray(s) && s.length === 2 && s.every((t) => Array.isArray(t) && t.length === 7 && t.every((p) => p && typeof p.name === 'string' && ['spd', 'str', 'agi', 'raid', 'tackle', 'stam'].every((k) => typeof p[k] === 'number')));
}
let SQUADS = DEFAULT_SQUADS;
try { const s = JSON.parse(localStorage.getItem('kabaddi3d.squads') || 'null'); if (validSquads(s)) SQUADS = s; } catch (e) { /* ignore */ }

const DIFF = {
  easy: { label: 'Easy', react: 0.42, aggr: 0.5, dodge: 0.22, str: 0.82, speed: 0.9 },
  pro: { label: 'Pro', react: 0.27, aggr: 0.8, dodge: 0.42, str: 1.0, speed: 1.0 },
  legend: { label: 'Legend', react: 0.16, aggr: 1.0, dodge: 0.62, str: 1.12, speed: 1.06 },
};
const MATE = { react: 0.3, aggr: 0.42, dodge: 0.5, str: 1.0, speed: 1.0 };
const MATE_RAID = { react: 0.3, aggr: 0.6, dodge: 0.5, str: 1.0, speed: 1.0 };

// stat → multiplier helpers
const sSpd = (p) => 0.82 + p.st.spd / 100 * 0.3;
const sStr = (p) => 0.7 + p.st.str / 100 * 0.55;
const sAgi = (p) => 0.5 + p.st.agi / 100;
const sRaid = (p) => 0.85 + p.st.raid / 100 * 0.3;
const sTkl = (p) => 0.75 + p.st.tackle / 100 * 0.4;
const sStam = (p) => 1.6 - p.st.stam / 100;

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
const DPR_MAX = Math.min(devicePixelRatio || 1, coarse ? 1.6 : 2);
let dpr = DPR_MAX;
renderer.setPixelRatio(dpr);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 140);
const arena = buildArena(scene, renderer, QUALITY);
const sfx = new Sfx();
initPools(scene, 14, QUALITY, startLook || 'broadcast');
const LOOK_NAMES = { broadcast: 'Broadcast', anime: 'Anime', clean: 'Clean' };
function applyLook(look) {
  look = setLook(look);
  arena.setShadows(look === 'broadcast');
  try { localStorage.setItem(LOOK_KEY, look); } catch (e) { /* ignore */ }
  for (const el of document.querySelectorAll('.lookseg button')) el.classList.toggle('sel', el.dataset.v === look);
  return look;
}
function cycleLook() { const i = LOOKS.indexOf(getLook()); const l = applyLook(LOOKS[(i + 1) % LOOKS.length]); pop('LOOK: ' + LOOK_NAMES[l].toUpperCase()); }

// chain link glow on the mat (one draw call)
const linkGeo = new THREE.PlaneGeometry(1, 0.09).rotateX(-Math.PI / 2);
const linkMesh = new THREE.InstancedMesh(linkGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }), 12);
linkMesh.frustumCulled = false; linkMesh.renderOrder = 3; scene.add(linkMesh);
for (let i = 0; i < 12; i++) linkMesh.setColorAt(i, new THREE.Color(1, 1, 1));

// ================================================================ players
class Player {
  constructor(team, role) {
    this.team = team; this.role = role;
    this.onMat = true; this.x = 0; this.z = 0; this.px = 0; this.pz = 0;
    this.vx = 0; this.vz = 0; this.dvx = 0; this.dvz = 0; this.yaw = 0; this.wantYaw = null;
    this.act = 'none'; this.actT = 0; this.aim = { x: 0, z: 1 }; this.kind = '';
    this.cd = 0; this.aiCd = rand() * 0.1; this.pending = null; this.burst = 0; this.stam = 1;
    this.phase = rand() * 6; this.flash = 0; this.celebrate = 0; this.linkL = null; this.linkR = null;
    this.ai = {}; this.bench = { x: 0, z: 0 }; this.blocking = false; this.speed = 0; this.actId = 0;
    this.setStats(SQUADS[team][role]);
    this.rig = new Rig(scene, {
      jersey: TEAMS[team].jersey, shorts: TEAMS[team].shorts, shoe: TEAMS[team].shoe,
      skin: SKINS[(role * 3 + team * 2) % 5], hair: ['hairA', 'hairB', 'hairC'][(role + team) % 3], hairColor: HAIRC[role % 4],
    });
  }
  setStats(s) { this.st = s; this.name = s.name; this.num = s.num ?? this.role + 1; }
}
const players = [[], []];
for (let t = 0; t < 2; t++) for (let i = 0; i < 7; i++) players[t].push(new Player(t, i));
const all = () => players[0].concat(players[1]);
const mat = (t) => players[t].filter((p) => p.onMat);

// ================================================================ state
const G = {
  phase: 'title', t: 0, phaseT: 0, raidTeam: 0, raid: null, score: [0, 0], half: 1, clock: 0,
  halfLen: 180, diff: DIFF.pro, empty: [0, 0], raidNo: 0, outQ: [[], []], rp: [0, 0],
  userDef: null, demo: true, excite: 0.2, shake: 0, paused: false, first: 0,
  stats: null, focus: { x: 0, z: 0 }, camMode: 0, look: { yaw: 0, pitch: -0.1, idle: 9 }, links: [], groups: [], log: [], preLen: 2, tight: [], pendTight: [], tightId: 0, replay: null,
};
const newStats = () => [0, 1].map(() => ({ raid: 0, tackle: 0, bonus: 0, allout: 0, extra: 0, superRaid: 0, superTackle: 0, chain: 0 }));
const input = { mx: 0, mz: 0, a: false, b: false, c: false, aHeld: false, aim: null };
let aimEdge = null;
const edge = { a: false, b: false, c: false };

// ================================================================ drama: slow-mo, cuts, impact frames, callouts
const D = { ts: 1, slowUntil: 0, slowCd: 0, cut: null, speed: 0, lastSlow: false };
const $ = (id) => document.getElementById(id);
function slowmo(dur, live = true) {
  if (!CFG.slowmo || G.demo || dur <= 0) return;
  if (live && G.phase === 'raid' && !CFG.liveDrama) return;
  const n = nowS(); if (n < D.slowCd) return;
  D.slowUntil = n + dur; D.slowCd = n + dur + CFG.slowCd;
}
function cut(shot) {
  if (!CFG.cuts || G.demo) return;
  if (G.phase === 'raid' && !CFG.liveDrama) return;
  if (shot.kind === 'intro' && !CFG.introCam) return;
  if (shot.kind !== 'intro' && CFG.replays) return; // the instant replay is the drama now
  D.cut = { ...shot, t0: nowS(), dur: shot.dur || CFG.cutDur };
}
function impactFrame(color) {
  if (!CFG.impact || G.demo) return;
  if (G.phase === 'raid' && !CFG.liveDrama) return;
  const el = $('impact'); el.className = ''; void el.offsetWidth; el.className = 'on ' + (color || '');
  sfx.stinger();
}
function speedLines(amt) { if (CFG.speedLines && !G.demo && (G.phase !== 'raid' || CFG.liveDrama)) D.speed = Math.max(D.speed, amt * 0.6); }
const _pv = new THREE.Vector3();
function toScreen(x, y, z) {
  _pv.set(x, y, z).project(camera);
  return { x: (_pv.x + 1) / 2 * innerWidth, y: (1 - _pv.y) / 2 * innerHeight };
}
function callout(text, p, cls = '', y = 1.9) {
  if (G.demo) return;
  const el = document.createElement('div');
  el.className = 'co ' + cls; el.textContent = text;
  const s = p ? toScreen(p.x, y, p.z) : { x: innerWidth / 2, y: innerHeight * 0.32 };
  const box = $('callouts'); if (!cls.includes('xl')) { while (box.firstChild) box.firstChild.remove(); } else for (const c of [...box.children]) if (!c.classList.contains('xl')) c.remove();
  const n = box.children.length;
  el.style.left = clamp(s.x + (n ? (rand() - 0.5) * 120 : 0), 100, innerWidth - 100) + 'px'; el.style.top = clamp(s.y - n * 46, 90, innerHeight - 120) + 'px';
  el.style.setProperty('--r', ((rand() - 0.5) * 16).toFixed(1) + 'deg');
  $('callouts').appendChild(el);
  setTimeout(() => el.remove(), 900);
}
function shake(a) { G.shake = Math.max(G.shake, a * CFG.shake); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function cutin(p, tag, red) {
  if (G.demo || !CFG.intro) return;
  const el = $('cutin');
  const raidr = p.team === G.raidTeam;
  const bars = [['SPD', p.st.spd], ['STR', p.st.str], ['AGI', p.st.agi], raidr ? ['RAID', p.st.raid] : ['TKL', p.st.tackle]];
  el.innerHTML = `<div class="ci-band ${p.team === 0 ? 'or' : 'bl'} ${red ? 'red' : ''}">
    <div class="ci-num">${esc(p.num)}</div>
    <div class="ci-txt"><div class="ci-tag">${esc(tag)}</div><div class="ci-name">${esc(p.name)}</div>
    <div class="ci-bars">${bars.map(([l, v]) => `<span>${l}<i><b style="width:${clamp(+v || 0, 0, 100)}%"></b></i></span>`).join('')}</div></div></div>`;
  el.className = ''; void el.offsetWidth; el.className = 'on';
}

// ================================================================ helpers
function setOut(p) {
  if (!p.onMat) return;
  p.onMat = false; p.act = 'bench'; p.actT = 0; p.pending = null;
  G.outQ[p.team].push(p); slotBench(p.team);
  if (G.userDef === p) G.userDef = null;
}
function slotBench(t) { G.outQ[t].forEach((p, i) => { p.bench = { x: -2.9 + i * 0.95, z: side(t) * (EZ + 1.55) }; }); }
function revive(t, n) {
  let k = 0;
  while (k < n && G.outQ[t].length) { const p = G.outQ[t].shift(); p.onMat = true; p.act = 'revive'; p.actT = 0; k++; }
  slotBench(t); return k;
}
function say(text) {
  const el = $('ticker');
  const d = document.createElement('div'); d.textContent = text; el.appendChild(d);
  while (el.children.length > 3) el.removeChild(el.firstChild);
  setTimeout(() => d.classList.add('old'), 3500);
}
function banner(big, sub = '', cls = '') {
  const b = $('banner');
  b.className = ''; void b.offsetWidth;
  b.innerHTML = `<div class="bt">${esc(big)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`;
  b.className = 'show ' + cls;
}
function pop(text, cls = '') { const b = $('pop'); b.className = ''; void b.offsetWidth; b.textContent = text; b.className = 'show ' + cls; }
const tcls = (t) => (t === 0 ? 'or' : 'bl');

// ================================================================ match flow
function startMatch(opts) {
  G.demo = !!opts.demo;
  G.diff = DIFF[opts.diff || 'pro'];
  G.halfLen = opts.halfLen || 180;
  G.score = [0, 0]; G.half = 1; G.clock = G.halfLen; G.empty = [0, 0]; G.raidNo = 0;
  G.outQ = [[], []]; G.rp = [0, 0]; G.stats = newStats();
  G.first = rand() < 0.5 ? 0 : 1; G.raidTeam = G.first;
  for (const p of all()) { p.onMat = true; p.act = 'none'; p.pending = null; p.celebrate = 0; p.setStats(SQUADS[p.team][p.role]); }
  for (let t = 0; t < 2; t++) players[t].forEach((p, i) => {
    p.x = -4.2 + i * 1.4; p.z = side(t) * 3; p.px = p.x; p.pz = p.z; p.vx = p.vz = 0; p.yaw = t === 0 ? 0 : Math.PI;
  });
  $('ticker').innerHTML = '';
  if (!G.demo) say(`Toss: ${G.first === 0 ? 'you raid first' : 'CPU raids first'}. ${G.halfLen / 60}-minute halves.`);
  prepRaid();
}
function pickRaider(t) {
  // raiders rotate through the three best raiding ratings on the mat
  const on = mat(t).slice().sort((a, b) => b.st.raid - a.st.raid);
  const top = on.slice(0, Math.min(3, on.length));
  const order = [0, 1, 0, 2, 1, 0];
  const p = top[order[G.rp[t] % order.length] % top.length];
  G.rp[t]++;
  return p || on[0];
}
function prepRaid() {
  const A = G.raidTeam, Dt = 1 - A;
  const r = pickRaider(A), defs = mat(Dt);
  G.raidNo++;
  G.raid = {
    raider: r, t: 0, touched: new Set(), bumped: new Set(), baulk: false, bonus: false, entered: false,
    contact: false, struggle: null, defStart: defs.length, superOn: defs.length <= CFG.superTackleAt,
    bonusOn: defs.length >= CFG.bonusMinDef, dod: G.empty[A] >= CFG.doOrDieAfter, over: false, live: false, chain: false,
    deepest: 0, trapCd: 0, chainHit: new Set(), hadStruggle: false,
  };
  G.tight = []; G.pendTight = []; G.replayDone = false; G.replay = null; recClear();
  G.look.yaw = 0; G.look.pitch = -0.1; G.look.idle = 9;
  for (const p of all()) p.broken = 0;
  G.phase = 'pre'; G.phaseT = 0;
  G.preLen = G.demo ? 1.3 : CFG.intro ? 2.0 : 1.6;
  r.ai = { mode: 'approach', x: (rand() - 0.5) * 3, side: rand() < 0.5 ? -1 : 1, t: rand() * 5, bonus: G.raid.bonusOn && rand() < 0.4, patience: (G.raid.dod ? 0.65 : 1) * CFG.raiderPatience * (0.7 + rand() * 0.9), baulkAt: 1.5 + rand() * 6, look: 0, rolled: new Set() };
  r.stam = 1; r.burst = 0;
  if (!G.demo) { r.x = r.px = 0; r.z = r.pz = side(A) * 0.9; r.yaw = A === 0 ? 0 : Math.PI; r.vx = r.vz = 0; }
  G.userDef = Dt === 0 ? defs.slice().sort((a, b) => Math.abs(a.role - 3) - Math.abs(b.role - 3))[0] || null : null;
  const tags = [];
  if (G.raid.dod) tags.push('DO OR DIE');
  if (G.raid.superOn) tags.push('SUPER TACKLE ON');
  if (G.raid.bonusOn) tags.push('BONUS LIVE');
  if (!G.demo) {
    cutin(r, G.raid.dod ? 'DO OR DIE RAID' : (A === 0 ? 'YOUR RAIDER' : 'CPU RAIDER') + ' · ' + ROLES[r.role], G.raid.dod);
    if (tags.length) say(`Raid ${G.raidNo}: ${tags.join(' · ')}`);
    cut({ kind: 'intro', p: r, dur: G.preLen - 0.35 });
  }
  if (G.raid.dod) say(`Do-or-die raid for ${TEAMS[A].name}: score or the raider is out.`);
  if (G.raid.superOn) say(`Only ${defs.length} defenders left: a tackle now is a Super Tackle worth 2.`);
}
function beginRaid() {
  G.phase = 'raid'; G.phaseT = 0; G.raid.live = true;
  sfx.whistle();
  const r = G.raid.raider; r.x = 0; r.z = side(G.raidTeam) * 0.9;
  if (!G.demo) callout(G.raidTeam === 0 ? 'RAID!' : 'DEFEND!', null, tcls(G.raidTeam) + ' xl');
}
function endRaid(kind, reason) {
  const raid = G.raid; if (!raid || raid.over) return;
  raid.over = true;
  const A = G.raidTeam, Dt = 1 - A, r = raid.raider, st = G.stats;
  let ptsA = 0, ptsD = 0, big = '', sub = reason || '', cls = tcls(A);
  if (raid.struggle) for (const h of raid.struggle.holders) h.p.act = 'none';
  raid.struggle = null;
  if (r.act === 'held') r.act = 'none';
  if (kind === 'empty' && raid.dod) { kind = 'out'; sub = 'Do-or-die raid failed'; }
  if (kind === 'success') {
    const touched = [...raid.touched].filter((p) => p.onMat);
    ptsA = touched.length + (raid.bonus ? 1 : 0);
    touched.forEach(setOut); revive(A, touched.length);
    G.empty[A] = 0; st[A].raid += touched.length; if (raid.bonus) st[A].bonus++;
    if (touched.length >= 3) { big = 'SUPER RAID!'; st[A].superRaid++; }
    else if (touched.length) big = `${touched.length}-POINT RAID`;
    else big = 'BONUS POINT';
    sub = (touched.length ? touched.map((p) => p.name).join(', ') + ' out' : '') + (raid.bonus && touched.length ? ' + bonus' : '');
    say(`${r.name} makes it home: ${ptsA} point${ptsA > 1 ? 's' : ''}.`);
    for (const p of mat(A)) p.celebrate = 1.8;
    sfx.roar();
    if (touched.length >= 2) { impactFrame(); cut({ kind: 'hero', p: r, dur: 1.5 }); }
  } else if (kind === 'empty') {
    G.empty[A]++;
    big = 'EMPTY RAID'; cls = 'gr';
    sub = G.empty[A] >= CFG.doOrDieAfter ? `Next ${TEAMS[A].name} raid is do-or-die` : 'Back safely, no points';
    say(`Empty raid from ${r.name}.`);
  }
  if (kind === 'tackle' || kind === 'out') {
    const sup = kind === 'tackle' && raid.superOn;
    ptsD = sup ? 2 : 1;
    if (raid.bonus) { ptsA += 1; st[A].bonus++; }
    setOut(r); revive(Dt, 1); G.empty[A] = 0;
    if (kind === 'tackle') st[Dt].tackle += ptsD; else st[Dt].extra += 1;
    if (sup) st[Dt].superTackle++;
    if (raid.chain && kind === 'tackle') st[Dt].chain++;
    big = sup ? 'SUPER TACKLE!' : kind === 'tackle' ? (raid.chain ? 'CHAIN TACKLE!' : 'TACKLED!') : 'RAIDER OUT';
    cls = tcls(Dt);
    for (const p of mat(Dt)) p.celebrate = 1.8;
    say(kind === 'tackle' ? `${r.name} is tackled${sup ? ': Super Tackle, 2 points' : ''}.` : `${r.name} is out: ${reason}.`);
    if (kind === 'tackle') { sfx.roar(); if (sup) impactFrame('red'); }
  }
  G.score[A] += ptsA; G.score[Dt] += ptsD;
  G.log.push({ A, kind, sub, ptsA, ptsD, t: +raid.t.toFixed(1), touched: raid.touched.size, struggle: raid.hadStruggle, chain: raid.chain, bonus: raid.bonus });
  for (const t of [A, Dt]) {
    if (mat(t).length === 0) {
      G.score[1 - t] += CFG.allOutBonus; st[1 - t].allout += CFG.allOutBonus; revive(t, 7);
      big = 'ALL OUT!'; sub = `${TEAMS[1 - t].name} +${CFG.allOutBonus} · ${TEAMS[t].name} back to seven`;
      cls = tcls(1 - t); impactFrame();
      say(`ALL OUT! ${TEAMS[t].name} have nobody left on the mat.`);
    }
  }
  if (!G.demo) banner(big, sub, cls);
  sfx.whistle();
  raid.endT = G.t; raid.worth = !G.demo && (raid.touched.size > 0 || raid.hadStruggle || raid.bonus || !!raid.dashBy);
  G.phase = 'post'; G.phaseT = 0;
  G.excite = kind === 'empty' ? 0.3 : 1;
  updateScoreDom();
}
function defenderOut(d) {
  if (!d.onMat) return;
  const A = G.raidTeam;
  if (G.raid.struggle) G.raid.struggle.holders = G.raid.struggle.holders.filter((h) => h.p !== d);
  G.raid.touched.delete(d);
  setOut(d); G.score[A] += 1; G.stats[A].extra++; revive(A, 1);
  say(`${d.name} steps out of bounds: +1 to ${TEAMS[A].name}.`);
  callout('OUT!', d, 'red'); sfx.buzz();
  if (mat(1 - A).length === 0) endRaid('success', '');
  updateScoreDom();
}
function nextAfterPost() {
  if (G.clock <= 0) {
    if (G.half === 1) {
      G.half = 2; G.clock = G.halfLen; G.raidTeam = 1 - G.first;
      if (G.demo) { prepRaid(); return; }
      G.phase = 'half'; showBreak(false); return;
    }
    if (G.demo) { startMatch({ demo: true, halfLen: 9999 }); return; }
    G.phase = 'end'; showBreak(true); return;
  }
  G.raidTeam = 1 - G.raidTeam;
  prepRaid();
}

// ================================================================ actions
function nearestDef(r, maxD, dir) {
  let best = null, bd = maxD;
  for (const d of mat(1 - r.team)) {
    const dd = dist(r, d); if (dd > bd) continue;
    if (dir && ((d.x - r.x) * dir.x + (d.z - r.z) * dir.z) / (dd || 1) < 0.1) continue;
    best = d; bd = dd;
  }
  return best;
}
function startTouch(r, dx, dz, kick) {
  const mag = hyp(dx, dz);
  let dir = mag > 0.2 ? { x: dx / mag, z: dz / mag } : { x: Math.sin(r.yaw), z: Math.cos(r.yaw) };
  const t = nearestDef(r, CFG.aimAssist + (kick ? 0.2 : 0), dir) || nearestDef(r, 1.5);
  if (t) { const dd = dist(r, t) || 1; dir = { x: (t.x - r.x) / dd, z: (t.z - r.z) / dd }; }
  r.act = kick ? 'kick' : 'touch'; r.actT = 0; r.aim = dir; r.yaw = Math.atan2(dir.x, dir.z);
  sfx.whoosh();
}
function startDodge(r, dx, dz) {
  if (r.cd > 0) return false;
  const mag = hyp(dx, dz);
  r.act = 'dodge'; r.actT = 0; r.aim = mag > 0.2 ? { x: dx / mag, z: dz / mag } : { x: 0, z: side(r.team) };
  r.cd = CFG.dodgeCd / sAgi(r);
  return true;
}
const invuln = (r) => r.act === 'dodge' && r.actT > 0.02 && r.actT < CFG.dodgeDur - 0.04;
const vulnerable = (r) => (r.act === 'touch' && r.actT > CFG.touchDur * 0.36) || (r.act === 'kick' && r.actT > CFG.kickDur * 0.22) || r.act === 'pushed';
function startDefAct(d, kind, chained) {
  const r = G.raid.raider;
  const lead = kind === 'dive' ? 0.22 : 0.12;
  const tx = r.x + r.vx * lead, tz = r.z + r.vz * lead;
  const dd = hyp(tx - d.x, tz - d.z) || 1;
  d.aim = { x: (tx - d.x) / dd, z: (tz - d.z) / dd };
  d.act = kind; d.actT = 0; d.resolved = false; d.yaw = Math.atan2(d.aim.x, d.aim.z); d.actId++;
  d.chained = !!chained || !!(d.linkL || d.linkR);
  if (kind === 'dive' && dist(d, r) < 2.6) { slowmo(0.35); speedLines(0.8); }
  // linked partners commit with him: a chain tackle
  if (kind === 'hold' || kind === 'dive') for (const n of [d.linkL, d.linkR]) {
    if (n && n.onMat && n.act === 'none' && !n.pending && n !== G.userDef) n.pending = { kind: dist(n, r) < CFG.holdRange ? 'hold' : 'dive', at: G.t + 0.07 + rand() * 0.06, chain: true };
  }
}
const GRAB_NAMES = { ankle: 'ANKLE HOLD!!', thigh: 'THIGH HOLD!!', block: 'BLOCK!!', pile: 'TACKLE!!', chain: 'CHAIN!!' };
function grab(d, kind, w) {
  const raid = G.raid, r = raid.raider;
  if (!raid.struggle) {
    raid.hadStruggle = true;
    raid.struggle = { holders: [], pin: 0, t: 0, startDepth: r.z * side(1 - r.team), reach: CFG.reachBase };
    raid.contact = true;
    r.act = 'held'; r.actT = 0; r.burst = 0;
    callout(GRAB_NAMES[kind] || 'HOLD!!', r, tcls(d.team) + ' xl');
    const nm = (GRAB_NAMES[kind] || 'Hold').replace('!!', '').toLowerCase();
    say(`${kind === 'chain' ? 'The chain closes on ' + r.name : nm.charAt(0).toUpperCase() + nm.slice(1) + ' by ' + d.name}! ${r.name} fights for the midline.`);
    shake(0.4); G.excite = 0.95;
    slowmo(CFG.slowHold, false); speedLines(1);
    cut({ kind: 'impact', p: r, q: d, dur: CFG.cutDur });
  } else if (!raid.chain && kind !== 'pile' && raid.struggle.holders.length >= 1) {
    raid.chain = true; callout('CHAIN TACKLE!!', r, tcls(d.team) + ' xl', 2.4);
  }
  if (raid.struggle.holders.some((h) => h.p === d)) return;
  const k = raid.struggle.holders.length;
  raid.struggle.holders.push({ p: d, w: w * sStr(d) * (d.team === 1 ? G.diff.str : 1), kind, ang: [0, 0.9, -0.9, 1.7, -1.7, 2.4][k % 6] });
  d.act = 'holding'; d.actT = 0; d.kind = kind; d.pending = null; d.burst = 0;
  raid.touched.add(d);
  sfx.thud(); shake(0.25);
}
function touch(d, how) {
  const raid = G.raid;
  if (!d.onMat || raid.touched.has(d)) return;
  raid.touched.add(d); raid.contact = true; d.flash = 1;
  sfx.slap();
  if (how !== 'CHAIN') callout(how === 'TOE TOUCH' ? 'TOE TOUCH!' : 'TOUCH!', d, tcls(G.raidTeam));
  say(`${raid.raider.name} ${how === 'TOE TOUCH' ? 'gets a toe touch on' : 'touches'} ${d.name}! Now he has to get back.`);
  G.excite = Math.max(G.excite, 0.8);
  slowmo(CFG.slowTouch); speedLines(0.6); shake(0.12);
}

// ================================================================ raider control
function userRaider(r) {
  const busy = r.act !== 'none', k = busy ? 0.15 : 1, spd = CFG.raiderSpeed * sSpd(r);
  r.dvx = input.mx * spd * k; r.dvz = input.mz * spd * k;
  if (povOn()) { r.wantYaw = G.look.yaw; if (!input.aim) input.aim = { x: Math.sin(G.look.yaw), z: Math.cos(G.look.yaw) }; }
  else faceForRaider(r, input.mx, input.mz);
  if (r.act === 'none') {
    if (input.a) startTouch(r, input.aim ? input.aim.x : input.mx, input.aim ? input.aim.z : input.mz, false);
    else if (input.b) startTouch(r, input.mx, input.mz, true);
    else if (input.c) { if (!startDodge(r, input.mx, input.mz)) pop('DUBKI RECHARGING'); }
  }
}
function faceForRaider(r, mx, mz) {
  const n = nearestDef(r, 3.2), home = side(r.team), sp = hyp(mx, mz);
  if (n && !(sp > 0.5 && mz * home / sp > 0.7 && G.raid.touched.size)) r.wantYaw = angTo(r, n);
  else if (sp > 0.2) r.wantYaw = Math.atan2(mx, mz);
  else r.wantYaw = home > 0 ? Math.PI : 0;
}
function segDist(px, pz, a, b) {
  const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
  const t = clamp(((px - a.x) * ex + (pz - a.z) * ez) / l2, 0, 1);
  return { d: hyp(a.x + ex * t - px, a.z + ez * t - pz), t };
}
function botRaider(r, dt) {
  const raid = G.raid, A = r.team, Dt = 1 - A, sD = side(Dt), ai = r.ai;
  const diff = A === 0 ? MATE_RAID : G.diff;
  if (r.act === 'held') return;
  const depth = r.z * sD, tLeft = CFG.raidTime - raid.t, defs = mat(Dt);
  const dodgeP = diff.dodge * CFG.botDodge * (0.6 + 0.4 * sAgi(r));
  ai.t += dt;
  if (r.act === 'none' && r.cd <= 0) {
    for (const d of defs) {
      if ((d.act === 'hold' && d.actT < 0.12) || (d.act === 'dive' && d.actT < 0.15) || (d.act === 'dash' && d.actT < 0.12)) {
        const key = d.role + ':' + d.actId;
        if (ai.rolled.has(key) || dist(d, r) > 2.4) continue;
        ai.rolled.add(key);
        if (rand() < dodgeP) {
          const ax = r.x - d.x, az = r.z - d.z, m = hyp(ax, az) || 1;
          startDodge(r, ax / m * 0.6, az / m * 0.6 - sD * 0.8); ai.mode = 'retreat'; break;
        }
      }
    }
  }
  if (r.act !== 'none') { r.dvx = r.dvz = 0; return; }
  let tx = r.x, tdep = depth, spd = CFG.raiderSpeed * 0.92 * diff.speed * sSpd(r);
  if ((raid.touched.size || raid.bonus) && ai.mode !== 'retreat') ai.mode = 'retreat';
  if (tLeft < 7 && ai.mode !== 'retreat') ai.mode = 'retreat';
  switch (ai.mode) {
    case 'approach': tx = ai.x; tdep = 1.6; if (depth > 1.1) ai.mode = 'probe'; break;
    case 'probe': {
      tx = ai.x + Math.sin(ai.t * 1.7) * 1.7;
      const goBaulk = !raid.baulk && ai.t > ai.baulkAt;
      tdep = goBaulk ? 4.05 : 1.7 + Math.min(1, ai.t / 4) * 0.7 + Math.sin(ai.t * 1.25) * 0.6;
      spd *= 0.8;
      if (ai.bonus && raid.bonusOn && !raid.bonus && raid.t > 4) { ai.mode = 'bonus'; break; }
      ai.look -= dt;
      if (ai.look <= 0) {
        ai.look = 0.25;
        let best = null, bs = -1;
        for (const d of defs) {
          const dd = dist(d, r); if (dd > 2.4) continue;
          const crowd = defs.filter((o) => o !== d && dist(o, d) < 1.4).length;
          const sc = (2.4 - dd) + (crowd === 0 ? 1.2 : crowd === 1 ? 0.4 : -0.6) + (d.act !== 'none' ? 1 : 0) + (d.linkL || d.linkR ? -0.5 : 0.3);
          if (sc > bs) { bs = sc; best = d; }
        }
        const urgency = raid.t > ai.patience ? 0.35 : 0;
        const ready = clamp((raid.t - 3) / 9, 0.05, 1);
        if (best && rand() < ((bs > 1.9 ? 0.4 : 0.08) * ready + urgency) * 0.6 * (0.7 + r.st.raid / 300)) {
          ai.mode = 'strike'; ai.target = best; ai.kick = dist(best, r) > 1.5 || rand() < 0.35;
        } else if (raid.t > ai.patience + 4 && raid.baulk) ai.mode = 'retreat';
      }
      break;
    }
    case 'bonus':
      tx = ai.side * 4.1; tdep = 5.0; spd *= 0.95;
      if (depth > BONUS - 0.1) { startTouch(r, 0, sD, true); ai.mode = rand() < 0.65 ? 'retreat' : 'probe'; ai.bonus = false; return; }
      if (defs.some((d) => dist(d, r) < 1.2)) ai.mode = 'probe';
      break;
    case 'strike': {
      const t = ai.target;
      if (!t || !t.onMat || dist(t, r) > 3.6) { ai.mode = 'probe'; break; }
      tx = t.x; tdep = t.z * sD; spd = CFG.raiderSpeed * diff.speed * sSpd(r);
      const reach = (ai.kick ? CFG.kickReach + 0.3 : CFG.touchReach + 0.2) * sRaid(r);
      if (dist(t, r) < reach) { startTouch(r, t.x - r.x, t.z - r.z, ai.kick); ai.mode = 'retreat'; return; }
      break;
    }
    default: // retreat
      tx = r.x * 0.85; tdep = -0.9; spd = CFG.raiderSpeed * diff.speed * sSpd(r);
      if (r.cd <= 0) for (const [a, b] of G.links) { // a chain across the way home: go under it
        const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        if (dist(mid, r) < 1.25 && (mid.z - r.z) * -sD > 0.2 && rand() < dodgeP * 0.35) { startDodge(r, (mid.x - r.x) * 0.5, -sD); return; }
      }
      for (const d of defs) {
        const dd = dist(d, r);
        if (dd < 1.05 && (d.z - r.z) * -sD > 0.3 && r.cd <= 0 && rand() < dodgeP * 0.25) { startDodge(r, (d.x - r.x) * 0.3, -sD); return; }
      }
  }
  let vx = tx - r.x, vz = tdep * sD - r.z;
  const m = hyp(vx, vz) || 1; vx /= m; vz /= m;
  const near = Math.min(1, m / 0.6); vx *= near; vz *= near;
  for (const d of defs) {
    if (ai.mode === 'strike' && d === ai.target) continue;
    const dx = r.x - d.x, dz = r.z - d.z, dd = hyp(dx, dz), rad = ai.mode === 'retreat' ? 1.9 : 1.7;
    if (dd < rad && dd > 0.01) { const f = (rad - dd) / rad * 1.6; vx += dx / dd * f; vz += dz / dd * f; }
  }
  if (ai.mode !== 'strike') for (const [a, b] of G.links) { // steer clear of joined hands
    const s = segDist(r.x, r.z, a, b);
    if (s.d < 1.0 && s.d > 0.01) { const px = a.x + (b.x - a.x) * s.t, pz = a.z + (b.z - a.z) * s.t; const f = (1 - s.d) * 1.2; vx += (r.x - px) / s.d * f; vz += (r.z - pz) / s.d * f; }
  }
  if (Math.abs(r.x) > FX - 0.8) vx -= Math.sign(r.x) * (Math.abs(r.x) - (FX - 0.8)) * 3;
  if (depth > EZ - 0.8) vz -= sD * 2;
  const vm = hyp(vx, vz); if (vm > 1) { vx /= vm; vz /= vm; }
  r.dvx = vx * spd; r.dvz = vz * spd;
  faceForRaider(r, vx, vz);
}

// ================================================================ the chain
function chainSizes(n) { return ({ 7: [2, 3, 2], 6: [2, 2, 2], 5: [2, 1, 2], 4: [2, 2], 3: [2, 1], 2: [2], 1: [1] })[n] || []; }
function formation(t) {
  const raid = G.raid, r = raid.raider, s = side(t);
  const defs = mat(t).filter((p) => p !== r).sort((a, b) => a.role - b.role);
  const n = defs.length, rx = r.x, rdep = r.z * s;
  const breathe = Math.sin(G.t * 2.4) * 0.12;
  const base = defs.map((p, k) => {
    const u = n === 1 ? 0.5 : k / (n - 1);
    const span = n >= 6 ? 4.3 : n >= 4 ? 3.5 : n >= 3 ? 2.6 : 1.4;
    const x = (u * 2 - 1) * span + clamp(rx, -4, 4) * (n <= 3 ? 0.45 : 0.28);
    let dep = CFG.formDepth + 0.5 * (1 - Math.abs(u * 2 - 1)) + breathe;
    if (rdep > 1.6 && Math.abs(u * 2 - 1) > 0.6 && Math.sign(u - 0.5) !== Math.sign(rx || 1)) dep = Math.max(1.2, dep - (rdep - 1.6) * 0.75);
    return { x, dep };
  });
  const slots = new Map(), groups = [];
  let k = 0;
  for (const size of chainSizes(n)) {
    const mem = defs.slice(k, k + size), bs = base.slice(k, k + size); k += size;
    let cx = 0, cd = 0; for (const b of bs) { cx += b.x; cd += b.dep; } cx /= size; cd /= size;
    // the chain faces the raider together
    let fx = rx - cx, fz = rdep - cd; const fm = hyp(fx, fz) || 1; fx /= fm; fz /= fm;
    let px = fz, pz = -fx; if (px < 0) { px = -px; pz = -pz; }
    // keep the whole chain a gap away from the raider
    if (rdep > -0.8) for (let i = 0; i < size; i++) {
      const off = (i - (size - 1) / 2) * CFG.chainSpacing;
      const dx = cx + px * off - rx, dz = cd + pz * off - rdep, dd = hyp(dx, dz);
      if (dd < CFG.keepDist) { const f = (CFG.keepDist - dd) / (dd || 0.01); cx += dx * f * 0.8; cd += dz * f * 0.8; }
    }
    // your defender leads his chain: partners hold their place beside you
    const ui = mem.indexOf(G.userDef);
    const anchor = ui >= 0 && !G.demo ? { x: G.userDef.x, d: G.userDef.z * s, i: ui } : null;
    mem.forEach((p, i) => {
      let x, d;
      if (anchor) { const off = (i - anchor.i) * CFG.chainSpacing; x = anchor.x + px * off; d = anchor.d + pz * off; }
      else { const off = (i - (size - 1) / 2) * CFG.chainSpacing; x = cx + px * off; d = cd + pz * off; }
      slots.set(p, { x: clamp(x, -FX + 0.4, FX - 0.4), z: clamp(d, 0.35, EZ - 0.4) * s });
    });
    groups.push(mem);
  }
  for (const p of defs) p.linkL = p.linkR = null;
  const links = [];
  const free = (p) => p.act === 'none' && !p.pending && !(p.broken > G.t);
  for (const g of groups) for (let i = 0; i + 1 < g.length; i++) {
    const a = g[i], b = g[i + 1];
    if (free(a) && free(b) && dist(a, b) < CFG.chainLinkMax) { a.linkR = b; b.linkL = a; links.push([a, b]); }
  }
  G.links = links; G.groups = groups;
  return slots;
}
// ---------------------------------------------------------------- chain close ("tighten")
// The core defensive move. A linked group closes on the raider together and
// it takes CFG.tightenDur to shut. If the raider is still inside the closing
// arc when it shuts, the chain has him. Shut too early, or get ducked under,
// and the chain is broken and weak for a moment.
const groupOf = (p) => (p && G.groups.find((g) => g.includes(p))) || (p ? [p] : []);
const ready = (p) => p.onMat && p.act === 'none' && !p.pending && !(p.broken > G.t);
const centre = (ps) => { let x = 0, z = 0; for (const p of ps) { x += p.x; z += p.z; } return { x: x / ps.length, z: z / ps.length }; };
function startTighten(g) {
  const r = G.raid.raider, mem = g.filter(ready);
  if (mem.length < 2 || !G.raid.live || G.raid.struggle) return false;
  const c = centre(mem); let bx = c.x - r.x, bz = c.z - r.z; const bm = hyp(bx, bz) || 1; bx /= bm; bz /= bm;
  // order along the chain so the ends wrap round each side of him
  mem.sort((a, b) => ((a.x - c.x) * bz - (a.z - c.z) * bx) - ((b.x - c.x) * bz - (b.z - c.z) * bx));
  const id = ++G.tightId;
  mem.forEach((p, i) => { p.act = 'tighten'; p.actT = 0; p.tight = { id, u: mem.length === 1 ? 0 : (i / (mem.length - 1)) * 2 - 1 }; p.pending = null; p.yaw = angTo(p, r); });
  G.tight.push({ id, mem, t0: G.t, team: mem[0].team, base: Math.atan2(bx, bz) });
  sfx.whoosh();
  return true;
}
function tightenMove(p, dt) {
  const raid = G.raid, r = raid.raider, T = G.tight.find((x) => x.id === p.tight.id);
  if (!T || !raid.live) { p.act = 'none'; return false; }
  // wrap round him: middle men straight in, end men to his sides
  const a = T.base + p.tight.u * 1.15, rad = 0.5;
  const tx = r.x + r.vx * 0.12 + Math.sin(a) * rad, tz = r.z + r.vz * 0.12 + Math.cos(a) * rad;
  const dx = tx - p.x, dz = tz - p.z, d = hyp(dx, dz), v = Math.min(CFG.tightenSpeed * sSpd(p), d / Math.max(dt, 0.016));
  p.wantYaw = angTo(p, r);
  p.vx = d > 0.01 ? dx / d * v : 0; p.vz = d > 0.01 ? dz / d * v : 0;
  return true;
}
function resolveTightens() {
  const raid = G.raid, r = raid.raider;
  for (let i = G.tight.length - 1; i >= 0; i--) {
    const T = G.tight[i];
    if (G.t - T.t0 < CFG.tightenDur) continue;
    G.tight.splice(i, 1);
    const live = T.mem.filter((p) => p.onMat && p.act === 'tighten' && p.tight.id === T.id);
    if (!live.length || !raid.live || raid.over) { for (const p of live) p.act = 'none'; continue; }
    const close = live.filter((p) => dist(p, r) < CFG.tightenCatch);
    const need = Math.min(2, live.length);
    if (raid.struggle && close.length) { for (const p of close) grab(p, 'chain', CFG.chainW); raid.chain = true; for (const p of live) if (p.act === 'tighten') p.act = 'none'; continue; }
    let ok = false;
    if (invuln(r)) {
      callout('UNDER THE CHAIN!', r, tcls(r.team) + ' xl'); say(`${r.name} ducks under the closing chain!`);
    } else if (close.length >= need) {
      let tk = 0; for (const p of close) tk += sTkl(p); tk /= close.length;
      const diffK = T.team === 1 ? 0.75 + 0.25 * G.diff.aggr : 1;
      const ch = clamp(CFG.tightenWin * tk / (0.75 + 0.25 * sAgi(r)) * (vulnerable(r) ? 1.25 : 1) * diffK, 0.05, 0.97);
      ok = rand() < ch;
    }
    if (ok) {
      for (const p of close) grab(p, 'chain', CFG.chainW + 0.1);
      raid.chain = true;
      for (const p of live) if (p.act === 'tighten') p.act = 'none';
    } else {
      for (const p of live) { p.act = 'stumble'; p.actT = 0.1; p.broken = G.t + CFG.chainBreakT; }
      if (!invuln(r)) { callout('CHAIN BROKEN!', r, tcls(r.team)); say(`The chain closes too early and ${r.name} slips away.`); }
      if (!G.demo && T.team === 0) pop('TOO EARLY: WAIT FOR HIM TO COMMIT');
    }
  }
  for (let i = G.pendTight.length - 1; i >= 0; i--) {
    const P = G.pendTight[i]; if (G.t < P.at) continue;
    G.pendTight.splice(i, 1);
    const mem = P.mem.filter(ready);
    if (mem.length >= 2 && dist(centre(mem), r) < CFG.tightenRange && !raid.struggle) startTighten(mem);
  }
}
// coordinated attack: a chain springs the trap together
function teamDefense(t, dt) {
  const raid = G.raid, r = raid.raider, s = side(t);
  raid.trapCd -= dt; if (raid.trapCd > 0 || raid.struggle || !raid.entered) return;
  raid.trapCd = 0.1;
  const userTeam = t === 0 && !G.demo, diff = userTeam ? MATE : G.diff;
  const depth = r.z * s;
  const commit = raid.touched.size > 0 || depth > BAULK - 0.2 || vulnerable(r) || (raid.bonusOn && depth > BONUS - 0.7);
  if (!commit) return;
  const userG = !G.demo && t === 0 ? groupOf(G.userDef) : [];
  const groups = G.groups.filter((g) => g.length && g.every(ready) && !g.some((p) => userG.includes(p)) && !G.pendTight.some((P) => P.mem[0] === g[0]));
  let cutoff = false;
  for (const g of groups) { const gd = g.reduce((a, p) => a + p.z * s, 0) / g.length; if (gd < depth - 0.4 && g.some((p) => dist(p, r) < 2.6)) cutoff = true; }
  let p = CFG.trapChance * (userTeam ? CFG.mateAggr : diff.aggr * CFG.botAggr) * 0.35;
  if (cutoff) p *= 2; if (vulnerable(r)) p *= 2.5; if (raid.touched.size) p *= 1.4;
  if (raid.superOn) p *= 0.7;
  if (rand() > p) return;
  const react = diff.react * (t === 1 ? CFG.botReact : 1);
  let any = false;
  for (const g of groups) {
    const c = centre(g), d = hyp(c.x - r.x, c.z - r.z);
    if (g.length >= 2) {
      if (d > CFG.tightenRange - 0.2) continue;
      let tk = 0; for (const q of g) tk += q.st.tackle; tk /= g.length;
      G.pendTight.push({ mem: g, at: G.t + react * (0.55 + rand() * 0.4) / (0.8 + tk / 500) });
    } else {
      const q = g[0]; if (d > 3.0) continue;
      q.pending = { kind: d < CFG.holdRange * sTkl(q) ? 'hold' : 'dive', at: G.t + react * (0.6 + rand() * 0.4) };
    }
    any = true;
  }
  if (any) {
    raid.trapCd = 1.6;
    if (cutoff) { callout('TRAP!!', r, tcls(t) + ' xl', 2.5); slowmo(0.45); speedLines(0.9); }
  }
}
function aiDefender(d, dt, slots, mate) {
  const raid = G.raid, r = raid.raider, diff = mate ? MATE : G.diff;
  d.wantYaw = angTo(d, r);
  if (d.act !== 'none') return;
  if (raid.struggle) {
    const dd = dist(d, r), hs = raid.struggle.holders.length;
    if (dd < 4.2 && hs < 5) {
      d.dvx = (r.x - d.x) / (dd || 1) * 4.6 * sSpd(d); d.dvz = (r.z - d.z) / (dd || 1) * 4.6 * sSpd(d);
      if (dd < 0.85) grab(d, d.pending && d.pending.chain ? 'chain' : 'pile', d.pending && d.pending.chain ? CFG.chainW : CFG.pileW);
    } else steer(d, slots.get(d), 3.5);
    return;
  }
  if (d.pending && G.t >= d.pending.at) {
    const pk = d.pending.kind, dd = dist(d, r), ch = d.pending.chain; d.pending = null;
    const ok = pk === 'hold' ? dd < CFG.holdRange + 0.3 : pk === 'dive' ? dd < CFG.diveRange : dd < 2.4;
    if (ok && raid.live) { startDefAct(d, pk, ch); return; }
  }
  let target = slots.get(d) || { x: d.x, z: d.z };
  const s = side(d.team), depth = r.z * s;
  d.blocking = false;
  if ((raid.touched.size || raid.bonus) && depth > 0.3 && !d.linkL && !d.linkR) {
    if ((d.z * s) < depth - 0.2 && Math.abs(d.x - r.x) < 1.6 && dist(d, r) < 2.4) { target = { x: r.x + (d.x - r.x) * 0.3, z: (depth - 0.75) * s }; d.blocking = true; }
  }
  const partnerOfUser = !G.demo && G.userDef && d.team === 0 && groupOf(G.userDef).includes(d);
  steer(d, target, (partnerOfUser ? CFG.userDefSpeed * 1.1 : (d.blocking ? 4.4 : CFG.formSpeed)) * diff.speed * sSpd(d) * (d.broken > G.t ? 0.6 : 1));
  d.aiCd -= dt; if (d.aiCd > 0 || d.pending || !raid.entered) return;
  d.aiCd = 0.1;
  if (partnerOfUser) return; // your partners follow your lead
  const dd = dist(d, r), vul = vulnerable(r);
  const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
  const behind = ((d.x - r.x) * fx + (d.z - r.z) * fz) / (dd || 1) < -0.2;
  let kind = null, p = 0;
  const linked = groupOf(d).filter(ready).length >= 2;
  if (vul && dd < CFG.holdRange + 0.1) { kind = 'hold'; p = 0.95; }
  else if (linked) return;
  else if (raid.bonusOn && !raid.bonus && depth > BONUS - 0.7 && dd < 2.2) { kind = dd < CFG.holdRange ? 'hold' : 'dive'; p = 0.7; }
  else if ((raid.touched.size || depth > BAULK) && behind && dd < 2.6 && dd > 0.9) { kind = 'dive'; p = raid.touched.size ? 0.55 : 0.18; }
  else if (raid.touched.size && dd < CFG.holdRange) { kind = 'hold'; p = 0.5; }
  else if (!mate && Math.abs(r.x) > FX - 1.3 && Math.abs(d.x) < Math.abs(r.x) && Math.sign(d.x) === Math.sign(r.x) && dd < 1.9) { kind = 'dash'; p = 0.35; }
  if (!kind) return;
  p *= diff.aggr * (mate ? CFG.mateAggr / 0.42 : CFG.botAggr) * (0.7 + d.st.tackle / 330);
  if (raid.touched.has(d)) p *= 1.4;
  if (raid.superOn) p *= 0.75;
  const busy = mat(d.team).filter((q) => q !== G.userDef && (q.pending || ['hold', 'dive', 'dash'].includes(q.act))).length;
  if (busy >= 2) p *= 0.15;
  if (rand() < p * 0.4) d.pending = { kind, at: G.t + diff.react * (d.team === 1 ? CFG.botReact : 1) * (0.7 + rand() * 0.6) };
}
function steer(p, tgt, spd) {
  if (!tgt) { p.dvx = p.dvz = 0; return; }
  const dx = tgt.x - p.x, dz = tgt.z - p.z, d = hyp(dx, dz), s = Math.min(spd, d * 4);
  p.dvx = d > 0.02 ? dx / d * s : 0; p.dvz = d > 0.02 ? dz / d * s : 0;
}
// You run a whole chain (your man plus the partners holding his hands).
// J closes the chain on the raider, K is a solo dash, L hands you the next chain.
function userDefender(d) {
  const raid = G.raid, r = raid.raider;
  d.wantYaw = povOn() ? G.look.yaw : angTo(d, r);
  if (input.c && !(raid.struggle && raid.struggle.holders.some((h) => h.p === d))) { switchDef(); return; }
  if (d.act !== 'none') return;
  const spd = CFG.userDefSpeed * sSpd(d) * (d.broken > G.t ? 0.6 : 1);
  d.dvx = input.mx * spd; d.dvz = input.mz * spd;
  const dd = dist(d, r);
  if (raid.struggle) { if (input.a && dd < 1.4) { const g = groupOf(d).filter((p) => p.act === 'none' && dist(p, r) < 1.6); for (const p of g) grab(p, 'pile', CFG.pileW + 0.08); } return; }
  if (input.a) {
    const g = groupOf(d).filter(ready);
    if (g.length >= 2) {
      if (dist(centre(g), r) < CFG.tightenRange) startTighten(g);
      else pop('TOO FAR: BRING THE CHAIN CLOSER');
    } else if (dd < CFG.holdRange + 0.15) startDefAct(d, 'hold');
    else if (dd < CFG.diveRange + 0.2) startDefAct(d, 'dive');
    else pop('TOO FAR: GET CLOSER');
  } else if (input.b) { if (dd < 2.6) startDefAct(d, 'dash'); else pop('TOO FAR TO DASH'); }
}
function switchDef() {
  const r = G.raid.raider, mine = groupOf(G.userDef);
  // next chain, nearest the raider first
  const gs = G.groups.filter((g) => g.length && !g.some((p) => mine.includes(p)) && g.some((p) => p.onMat && p.act === 'none'));
  gs.sort((a, b) => dist(centre(a), r) - dist(centre(b), r));
  const g = gs[0]; if (!g) return;
  G.userDef = g.filter((p) => p.act === 'none').sort((a, b) => dist(a, r) - dist(b, r))[0] || G.userDef;
}

// ================================================================ per-act motion
function updateAct(p, dt) {
  p.actT += dt;
  const raid = G.raid, r = raid && raid.raider;
  const lock = (vx, vz) => { p.vx = vx; p.vz = vz; return true; };
  switch (p.act) {
    case 'touch': case 'kick': {
      const kick = p.act === 'kick', dur = kick ? CFG.kickDur : CFG.touchDur;
      if (p.actT >= dur) { p.act = 'none'; return false; }
      const t0 = dur * (kick ? 0.16 : 0.14), t1 = dur * (kick ? 0.52 : 0.48);
      if (p.actT > t0 && p.actT < t1 && raid && raid.live && !raid.over) {
        const e = clamp((p.actT - t0) / 0.1, 0, 1);
        const reach = 0.3 + (kick ? CFG.kickReach : CFG.touchReach) * sRaid(p) * e;
        const hx = p.x + p.aim.x * reach, hz = p.z + p.aim.z * reach;
        for (const d of mat(1 - p.team)) if (hyp(d.x - hx, d.z - hz) < 0.42) touch(d, kick ? 'TOE TOUCH' : 'HAND TOUCH');
        if (kick && raid.bonusOn && !raid.bonus && p.z * side(1 - p.team) > BONUS - 0.3) {
          raid.bonus = true; callout('BONUS!!', p, tcls(p.team) + ' xl'); sfx.slap(); slowmo(0.5); speedLines(0.7);
          say(`${p.name} stretches over the bonus line: bonus point!`);
        }
      }
      const v = p.actT < 0.22 ? (kick ? 1.8 : CFG.touchLunge) * (1 - p.actT / 0.22) : 0;
      return lock(p.aim.x * v + p.vx * 0.1, p.aim.z * v + p.vz * 0.1);
    }
    case 'tighten': return tightenMove(p, dt);
    case 'dodge': {
      if (p.actT >= CFG.dodgeDur) { p.act = 'none'; return false; }
      const v = CFG.dodgeSpeed * (1 - p.actT / CFG.dodgeDur) * (0.85 + 0.15 * sAgi(p));
      return lock(p.aim.x * v, p.aim.z * v);
    }
    case 'pushed': {
      if (p.actT >= 0.4) { p.act = 'none'; return false; }
      const k = 1 - p.actT / 0.4; return lock(p.pushV.x * k, p.pushV.z * k);
    }
    case 'hold': {
      if (!raid || !raid.live) { p.act = 'none'; return false; }
      if (!p.resolved && p.actT >= CFG.holdWindup) {
        p.resolved = true;
        const dd = dist(p, r);
        if (dd < CFG.holdRange && !invuln(r) && r.act !== 'held') {
          const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
          const behind = ((p.x - r.x) * fx + (p.z - r.z) * fz) / (dd || 1) < 0;
          let ch = vulnerable(r) ? CFG.holdVulnChance : (CFG.holdChance + (behind ? 0.15 : 0)) * sTkl(p) / (0.8 + 0.2 * sAgi(r));
          if (p === G.userDef) ch += 0.1;
          if (rand() < ch) { grab(p, p.chained ? 'chain' : 'ankle', p.chained ? CFG.chainW : CFG.ankleW); return true; }
        } else if (r.act === 'held' && dd < CFG.holdRange) { grab(p, p.chained ? 'chain' : 'pile', p.chained ? CFG.chainW : CFG.pileW); return true; }
        p.act = 'stumble'; p.actT = 0; return false;
      }
      return lock(p.aim.x * 2.6, p.aim.z * 2.6);
    }
    case 'dive': {
      if (!raid || !raid.live) { p.act = 'down'; p.actT = 0; return false; }
      if (p.actT < CFG.diveDur) {
        if (dist(p, r) < CFG.diveCatch && !invuln(r)) {
          if (r.act === 'held') { grab(p, p.chained ? 'chain' : 'pile', p.chained ? CFG.chainW : CFG.pileW); return true; }
          if (rand() < (vulnerable(r) ? 1 : 0.8 * sTkl(p))) { grab(p, p.chained ? 'chain' : 'thigh', p.chained ? CFG.chainW + 0.15 : CFG.thighW); return true; }
        }
        if (invuln(r) && dist(p, r) < 0.9 && !p.dubkiShown) { p.dubkiShown = true; callout('DUBKI!!', r, tcls(r.team) + ' xl'); slowmo(0.6); cut({ kind: 'low', p: r, dur: 0.8 }); }
        return lock(p.aim.x * CFG.diveSpeed, p.aim.z * CFG.diveSpeed);
      }
      p.act = 'down'; p.actT = 0; p.dubkiShown = false;
      return lock(p.aim.x * 1.5, p.aim.z * 1.5);
    }
    case 'dash': {
      if (!raid || !raid.live) { p.act = 'none'; return false; }
      if (p.actT >= 0.3) { p.act = 'stumble'; p.actT = 0; return false; }
      if (dist(p, r) < 0.7 && !invuln(r)) {
        if (r.act === 'held') { grab(p, 'pile', CFG.pileW); return true; }
        const f = CFG.dashPush * sStr(p) / sStr(r);
        r.act = 'pushed'; r.actT = 0; r.pushV = { x: p.aim.x * f, z: p.aim.z * f };
        raid.contact = true; raid.touched.add(p); raid.dashBy = p;
        callout('DASH!!', r, tcls(p.team) + ' xl'); sfx.thud(); shake(0.35); impactFrame(); slowmo(0.5);
        say(`${p.name} dashes ${r.name} toward the boundary!`);
        p.act = 'stumble'; p.actT = 0.15;
        return lock(p.aim.x * 1.5, p.aim.z * 1.5);
      }
      return lock(p.aim.x * CFG.dashSpeed, p.aim.z * CFG.dashSpeed);
    }
    case 'down': if (p.actT >= CFG.downTime) { p.act = 'none'; return false; } return lock(p.vx * 0.85, p.vz * 0.85);
    case 'stumble': if (p.actT >= 0.5) { p.act = 'none'; return false; } return lock(p.vx * 0.9, p.vz * 0.9);
    case 'bench': {
      const dx = p.bench.x - p.x, dz = p.bench.z - p.z, d = hyp(dx, dz);
      if (d < 0.05) { p.x = p.bench.x; p.z = p.bench.z; p.wantYaw = p.team === 0 ? 0 : Math.PI; p.seated = true; return lock(0, 0); }
      p.seated = false; p.wantYaw = Math.atan2(dx, dz);
      const s = Math.min(3.2, d * 4); return lock(dx / d * s, dz / d * s);
    }
    case 'revive': if (p.actT > 0.1) p.act = 'none'; return false;
  }
  return false;
}

// ================================================================ struggle
function struggleStep(dt) {
  const raid = G.raid, st = raid.struggle, r = raid.raider, A = r.team, sA = side(A);
  st.t += dt;
  st.holders = st.holders.filter((h) => h.p.onMat);
  if (!st.holders.length) { raid.struggle = null; r.act = 'none'; return; }
  const user = A === 0 && !G.demo;
  const userHolds = !G.demo && G.userDef && st.holders.some((h) => h.p === G.userDef);
  r.burst = Math.max(0, r.burst - dt * CFG.burstDecay);
  let drive;
  if (user) {
    if (input.a) { r.burst = Math.min(CFG.burstMax, r.burst + CFG.mashBurst); shake(0.06); }
    drive = CFG.drive + (input.mz * sA > 0.4 ? 0.2 : 0) + r.burst;
    if (input.c && r.cd <= 0) tryBreak(r, st, 1);
    if (!raid.struggle) return;
  } else {
    const diff = A === 0 ? MATE_RAID : G.diff;
    if (rand() < dt * 7) r.burst = Math.min(CFG.burstMax * 0.93, r.burst + 0.3 + rand() * 0.25);
    drive = (CFG.drive + r.burst) * diff.str;
    if (r.cd <= 0 && rand() < dt * 1.2) tryBreak(r, st, diff.dodge * 1.4);
    if (!raid.struggle) return;
  }
  drive *= (0.5 + 0.5 * r.stam) * sStr(r);
  r.stam = Math.max(0, r.stam - dt * CFG.staminaDrain * sStam(r));
  let res = 0;
  for (const h of st.holders) {
    h.p.burst = Math.max(0, h.p.burst - dt * CFG.burstDecay);
    if (h.p === G.userDef && userHolds && input.a) { h.p.burst = Math.min(1.3, h.p.burst + 0.4); shake(0.06); }
    if (h.p.team === 1 && rand() < dt * 3) h.p.burst = Math.min(0.6, h.p.burst + 0.25);
    res += h.w + h.p.burst;
  }
  const net = drive - res;
  st.net = net;
  const lat = user ? input.mx * 0.6 : 0;
  if (net > 0) {
    const v = Math.min(1.9, net * CFG.dragSpeed);
    r.vx = lat; r.vz = sA * v; st.pin = Math.max(0, st.pin - net * 0.35 * dt);
  } else {
    r.vx = lat * 0.3; r.vz = sA * net * 0.25; st.pin += (-net * CFG.pinRate + 0.1) * dt;
  }
  st.pin += CFG.pinBase * dt;
  r.x += r.vx * dt; r.z += r.vz * dt;
  r.wantYaw = sA > 0 ? 0 : Math.PI;
  r.phase += Math.max(0.5, Math.abs(r.vz) * 3 + 2) * dt * 2;
  st.holders.forEach((h) => {
    const back = -sA, ox = Math.sin(h.ang) * 0.5, oz = back * Math.cos(h.ang) * (h.kind === 'ankle' || h.kind === 'thigh' ? 0.75 : 0.5);
    h.p.x += (r.x + ox - h.p.x) * Math.min(1, dt * 12); h.p.z += (r.z + oz - h.p.z) * Math.min(1, dt * 12);
    h.p.vx = r.vx; h.p.vz = r.vz; h.p.wantYaw = angTo(h.p, r);
  });
  st.reach = (CFG.reachBase + CFG.reachBurst * Math.min(1, r.burst)) * (0.9 + 0.1 * sRaid(r));
  if ((r.z + sA * st.reach) * sA >= 0) {
    callout('MIDLINE!!', r, tcls(A) + ' xl', 1.4); impactFrame(); slowmo(0.9);
    cut({ kind: 'midline', p: r, dur: 1.2 });
    say(`${r.name} drags them over and touches the midline!`);
    endRaid('success'); return;
  }
  if (st.pin >= 1) {
    impactFrame(); cut({ kind: 'impact', p: r, q: st.holders[0].p, dur: 1.1 });
    endRaid('tackle', raid.chain ? 'Chain tackle' : st.holders[0].kind === 'ankle' ? 'Ankle hold' : st.holders[0].kind === 'thigh' ? 'Thigh hold' : 'Held down');
  }
}
function tryBreak(r, st, skill) {
  const w = st.holders.reduce((s, h) => s + h.w, 0);
  const ch = (w < 1 ? CFG.breakChance : w < 1.8 ? CFG.breakChance * 0.37 : CFG.breakChance * 0.08) * skill * sAgi(r) / 1.3;
  r.cd = 1.6;
  if (rand() < ch) {
    for (const h of st.holders) { h.p.act = 'down'; h.p.actT = 0.2; }
    G.raid.struggle = null;
    r.act = 'dodge'; r.actT = 0; r.aim = { x: 0, z: side(r.team) };
    callout('DUBKI ESCAPE!!', r, tcls(r.team) + ' xl'); impactFrame(); slowmo(0.7); cut({ kind: 'low', p: r, dur: 0.9 });
    say(`${r.name} slips out with a dubki!`); G.excite = 1;
  } else { st.pin += 0.12; if (r.team === 0 && !G.demo) pop('ESCAPE FAILED'); }
}

// ================================================================ sim step
function step(dt) {
  G.t += dt;
  for (const p of all()) { p.px = p.x; p.pz = p.z; }
  if (['pre', 'raid', 'post'].includes(G.phase)) G.clock = Math.max(0, G.clock - dt);
  G.phaseT += dt;
  G.excite += (0.25 - G.excite) * dt * 0.4;
  const raid = G.raid; if (!raid) return;
  const A = G.raidTeam, Dt = 1 - A, r = raid.raider, sA = side(A), sD = side(Dt);
  for (const p of all()) { p.cd = Math.max(0, p.cd - dt); p.flash = Math.max(0, p.flash - dt * 1.5); p.celebrate = Math.max(0, p.celebrate - dt); }
  const slots = r.onMat ? formation(Dt) : new Map();
  if (G.phase === 'pre') {
    if (r.act === 'none') steer(r, { x: 0, z: sA * 0.9 }, 3.2); r.wantYaw = sA > 0 ? Math.PI : 0;
    for (const d of mat(Dt)) { if (d.act === 'none') steer(d, slots.get(d), 4.5); d.wantYaw = angTo(d, r); }
    idleRaidingTeam(A, r);
    if (G.phaseT > G.preLen) beginRaid();
  } else if (G.phase === 'raid') {
    raid.t += dt;
    if (r.act !== 'none' && r.act !== 'held') updateAct(r, dt);
    if (A === 0 && !G.demo) userRaider(r); else botRaider(r, dt);
    teamDefense(Dt, dt);
    for (const d of mat(Dt)) {
      if (Dt === 0 && !G.demo && d === G.userDef) userDefender(d);
      else aiDefender(d, dt, slots, Dt === 0);
    }
    if (Dt === 0 && !G.demo && (!G.userDef || !G.userDef.onMat)) switchDef();
    resolveTightens();
    idleRaidingTeam(A, r);
    if (raid.struggle) struggleStep(dt);
  } else if (G.phase === 'post') {
    for (const p of [...mat(0), ...mat(1)]) if (['none', 'revive'].includes(p.act)) p.dvx = p.dvz = 0;
    if (G.phaseT > (G.demo ? 1.6 : 2.8)) nextAfterPost();
  }
  for (const p of all()) {
    if (p === r && r.act === 'held' && G.phase === 'raid') continue;
    if (raid.struggle && p.act === 'holding') continue;
    let locked = false;
    if (p !== r && p.act !== 'none') locked = updateAct(p, dt);
    else if (p === r && G.phase !== 'raid' && p.act !== 'none' && p.act !== 'held') locked = updateAct(p, dt);
    if (p === r && G.phase === 'raid' && ['touch', 'kick', 'dodge', 'pushed'].includes(p.act)) locked = true;
    if (!locked) { const k = 1 - Math.exp(-dt * 11); p.vx += (p.dvx - p.vx) * k; p.vz += (p.dvz - p.vz) * k; }
    p.x += p.vx * dt; p.z += p.vz * dt;
    p.speed = hyp(p.vx, p.vz);
    if (p.wantYaw != null) p.yaw += wrapA(p.wantYaw - p.yaw) * Math.min(1, dt * 12);
    if (!p.onMat && p.act !== 'bench') p.act = 'bench';
  }
  if (G.phase === 'raid' && !raid.struggle) for (const d of mat(Dt)) if (d.z * sD < 0.12) d.z = 0.12 * sD;
  for (const p of mat(A)) if (p !== r && p.z * sA < 0.3) p.z = 0.3 * sA;
  collide(r);
  if (G.phase === 'raid' && !raid.over) rules();
}
function idleRaidingTeam(A, r) {
  const sA = side(A), team = mat(A).filter((p) => p !== r).sort((a, b) => a.role - b.role);
  team.forEach((p, i) => {
    if (p.act !== 'none' && p.act !== 'revive') return;
    const n = team.length, u = n === 1 ? 0.5 : i / (n - 1);
    steer(p, { x: (u * 2 - 1) * 3.8, z: sA * (2.2 + (i % 2) * 0.5) }, 4);
    p.wantYaw = angTo(p, r);
  });
}
function collide(r) {
  const raid = G.raid, live = G.phase === 'raid' && raid.live && !raid.over;
  // the raider meets a chain: joined hands are contact
  if (live && !raid.struggle && r.act !== 'held') {
    for (const [a, b] of G.links) {
      const s = segDist(r.x, r.z, a, b);
      if (s.d > 0.32 || s.t < 0.12 || s.t > 0.88) continue;
      const key = a.role + '-' + b.role;
      if (invuln(r)) {
        if (!raid.chainHit.has('dk' + key)) { raid.chainHit.add('dk' + key); callout('DUBKI!!', r, tcls(r.team) + ' xl'); slowmo(0.6); speedLines(1); cut({ kind: 'low', p: r, dur: 0.8 }); say(`${r.name} ducks under the chain!`); }
        continue;
      }
      if (raid.chainHit.has(key)) continue;
      raid.chainHit.add(key);
      touch(a, 'CHAIN'); touch(b, 'CHAIN'); callout('INTO THE CHAIN!', r, tcls(r.team));
      const ch = CFG.chainCatch * (sTkl(a) + sTkl(b)) / 2 * (a.team === 1 ? (0.7 + 0.3 * G.diff.aggr) : 1);
      if (rand() < ch) { grab(a, 'chain', CFG.chainW); grab(b, 'chain', CFG.chainW); raid.chain = true; return; }
      const nx = r.x - (a.x + b.x) / 2, nz = r.z - (a.z + b.z) / 2, m = hyp(nx, nz) || 1;
      r.x += nx / m * 0.25; r.z += nz / m * 0.25;
    }
  }
  const list = [...mat(0), ...mat(1)].filter((p) => p.act !== 'bench' && p.act !== 'holding' && p.act !== 'down');
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    const dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz);
    const isR = a === r || b === r;
    if (isR && (invuln(r) || r.act === 'held')) continue;
    const min = 0.52;
    if (d < min && d > 1e-4) {
      if (isR && live && a.team !== b.team) {
        const def = a === r ? b : a;
        touch(def, 'BODY TOUCH');
        if (!raid.struggle && def.act === 'none' && !raid.bumped.has(def)) {
          raid.bumped.add(def);
          const user = !G.demo && def === G.userDef;
          const ch = (user ? (input.aHeld || def.speed < 1 ? 0.75 : 0.25) : def.blocking ? 0.85 * (def.team === 1 ? G.diff.aggr + 0.2 : 0.8) : 0.3) * sTkl(def);
          if (rand() < ch) { grab(def, def.blocking ? 'block' : 'ankle', 0.95); continue; }
        }
      }
      const push = (min - d) / 2, nx = dx / d, nz = dz / d;
      a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
    }
  }
}
function rules() {
  const raid = G.raid, r = raid.raider, A = r.team, Dt = 1 - A, sD = side(Dt), depth = r.z * sD;
  if (depth > 0.35 || raid.touched.size) raid.entered = true;
  if (depth > BAULK) { if (!raid.baulk && A === 0 && !G.demo) pop('BAULK LINE ✓', 'or'); raid.baulk = true; }
  raid.deepest = Math.max(raid.deepest, depth);
  const bound = raid.contact ? LX : FX;
  if (Math.abs(r.x) > bound + 0.05 || depth > EZ + 0.05) {
    if (r.act === 'pushed' && raid.dashBy) return endRaid('tackle', `Dashed out by ${raid.dashBy.name}`);
    return endRaid('out', raid.struggle ? 'Forced out of the lobby' : 'Stepped out of bounds');
  }
  for (const d of mat(Dt)) {
    if (d.act === 'holding') continue;
    if (Math.abs(d.x) > bound + 0.05 || d.z * sD > EZ + 0.05) { defenderOut(d); if (raid.over) return; }
  }
  if (!raid.struggle && raid.entered && depth < -0.25) {
    if (raid.touched.size || raid.bonus) return endRaid('success');
    if (!raid.baulk) return endRaid('out', 'Did not cross the baulk line');
    return endRaid('empty');
  }
  if (!raid.struggle && !raid.entered && raid.t > 6) return endRaid('out', 'Never entered the raid');
  if (raid.t >= CFG.raidTime) return endRaid(raid.struggle ? 'tackle' : 'out', raid.struggle ? 'Held until time ran out' : 'Raid clock ran out');
}

// ================================================================ poses
const PZ = blankPose();
function stance(o, c) {
  o.lean = 0.12 + 0.62 * c; o.twist = 0; o.bodyPitch = 0; o.bodyRoll = 0; o.bodyY = -1; o.head = 0.15;
  o.thL = o.thR = -0.15 - 0.85 * c; o.knL = o.knR = 0.25 + 1.35 * c; o.hzL = o.hzR = 0.1 + 0.16 * c;
  o.shLx = o.shRx = -0.2 - 0.95 * c; o.shLz = o.shRz = 0.15 + 0.3 * c; o.elL = o.elR = -0.25 - 0.55 * c;
}
function runCycle(o, p, amt) {
  const a = Math.min(0.85, p.speed * 0.18) * amt, ph = p.phase, s = Math.sin(ph), c = Math.cos(ph);
  o.thL += a * s; o.thR -= a * s;
  o.knL += a * 1.4 * Math.max(0, -c); o.knR += a * 1.4 * Math.max(0, c);
  o.shLx -= a * 1.0 * s; o.shRx += a * 1.0 * s;
  o.lean += Math.min(0.35, p.speed * 0.06) * amt;
}
function poseFor(p, t) {
  const o = PZ, raid = G.raid;
  let rate = 14;
  const isR = raid && raid.raider === p && p.onMat;
  const defending = raid && p.onMat && p.team !== G.raidTeam;
  if (p.act === 'bench') {
    if (p.seated) { stance(o, 0); o.bodyY = 0.52; o.thL = o.thR = -1.5; o.knL = o.knR = 1.5; o.lean = 0.3; o.shLx = o.shRx = -0.5; o.elL = o.elR = -1.2; o.hzL = o.hzR = 0.12; o.head = 0.3; }
    else { stance(o, 0.1); runCycle(o, p, 1); }
    return [o, 10];
  }
  stance(o, isR ? 0.4 : defending ? 0.8 : 0.42);
  runCycle(o, p, defending && G.phase === 'raid' ? 0.6 : 1);
  if (isR && p.act === 'none') { o.shRx = -1.2 + Math.sin(t * 6) * 0.25; o.shLx = -0.7 + Math.sin(t * 6 + 2) * 0.2; o.elR = -0.2; }
  if (!isR && !defending && p.onMat && p.act === 'none') { o.shLx = o.shRx = -0.75; o.elL = o.elR = -0.3; o.shLz = o.shRz = 0.1; }
  if (defending && p.act === 'none') { const s = Math.sin(t * 4.8 + p.role) * 0.08; o.thL += s; o.thR -= s; }
  const u = p.actT;
  switch (p.act) {
    case 'touch': {
      const D0 = CFG.touchDur, e = Math.min(1, u / (D0 * 0.24)) * (u > D0 * 0.64 ? Math.max(0, 1 - (u - D0 * 0.64) / (D0 * 0.36)) : 1);
      o.shRx = -1.6 * e + o.shRx * (1 - e); o.shRz = 0.05; o.elR = -0.05; o.twist = -0.45 * e;
      o.lean += 0.45 * e; o.thR = -0.95 * e + o.thR * (1 - e); o.knR = 0.9; o.thL = 0.45 * e; o.knL = 0.4; rate = 26; break;
    }
    case 'kick': {
      const D0 = CFG.kickDur, e = Math.min(1, u / (D0 * 0.2)) * (u > D0 * 0.65 ? Math.max(0, 1 - (u - D0 * 0.65) / (D0 * 0.35)) : 1);
      o.thL = -1.5 * e; o.knL = 0.08; o.thR = -0.35; o.knR = 0.75; o.lean = 0.15 - 0.55 * e;
      o.shLz = o.shRz = 1.25 * e + 0.2; o.shLx = o.shRx = -0.4; o.bodyRoll = 0.12 * e; o.hzL = 0.25 * e; rate = 26; break;
    }
    case 'dodge': o.thL = o.thR = -1.5; o.knL = o.knR = 2.3; o.lean = 1.2; o.shLx = o.shRx = -0.8; o.elL = o.elR = -0.6; o.bodyY = 0.4; rate = 28; break;
    case 'held': {
      o.lean = 0.85; o.shLx = -0.9 + Math.sin(t * 9) * 0.5; o.shLz = 0.6;
      const ph = p.phase; o.thL = -0.6 + 0.5 * Math.sin(ph); o.thR = -0.6 - 0.5 * Math.sin(ph);
      o.knL = 0.8 + 0.4 * Math.max(0, -Math.cos(ph)); o.knR = 0.8 + 0.4 * Math.max(0, Math.cos(ph));
      o.bodyRoll = Math.sin(t * 7) * 0.08; o.twist = Math.sin(t * 5) * 0.2; rate = 16; break;
    }
    case 'holding':
      if (p.kind === 'ankle' || p.kind === 'thigh') { o.bodyPitch = 1.05; o.bodyY = 0.38; o.lean = 0.3; o.thL = o.thR = 0.35; o.knL = o.knR = 1.1; }
      else { o.lean = 1.0; o.thL = -0.75; o.thR = -0.4; o.knL = 1.3; o.knR = 1.0; }
      o.bodyRoll = Math.sin(t * 8 + p.role) * 0.1; rate = 18; break;
    case 'hold': o.lean = 1.05; o.shLx = o.shRx = -1.55; o.shLz = o.shRz = 0.05; o.elL = o.elR = -0.2; o.thL = -1.1; o.thR = 0.2; o.knL = 1.5; o.knR = 0.8; o.bodyPitch = 0.35; rate = 26; break;
    case 'dive': o.bodyPitch = 1.35; o.bodyY = 0.55; o.lean = 0.05; o.shLx = o.shRx = -2.9; o.shLz = o.shRz = 0.15; o.elL = o.elR = 0; o.thL = o.thR = 0.1; o.knL = 0.2; o.knR = 0.4; rate = 24; break;
    case 'down': o.bodyPitch = 1.5; o.bodyY = 0.2; o.lean = 0; o.shLx = o.shRx = -2.6; o.shLz = o.shRz = 0.4; o.elL = o.elR = -0.3; o.thL = o.thR = 0.05; o.knL = o.knR = 0.3; break;
    case 'dash': o.lean = 0.75; o.shLx = -1.4; o.shRx = -1.1; o.shLz = 0.1; o.shRz = 0.1; o.twist = 0.3; rate = 24; break;
    case 'stumble': o.lean = 0.9; o.shLz = o.shRz = 1.1; o.shLx = o.shRx = -0.6; rate = 16; break;
    case 'pushed': o.lean = -0.35; o.shLz = o.shRz = 1.4; o.shLx = o.shRx = -1.0; o.bodyRoll = 0.2; rate = 20; break;
  }
  if (p.celebrate > 0 && p.act === 'none') {
    o.shLx = o.shRx = -2.8; o.shLz = o.shRz = 0.35; o.elL = o.elR = -0.2; o.lean = -0.1;
    o.thL = o.thR = -0.15; o.knL = o.knR = 0.3; o.bodyY = 0.92 + Math.abs(Math.sin(t * 10 + p.role)) * 0.18;
  }
  return [o, rate];
}
function armIK(p, dt) {
  const raid = G.raid; if (!raid || !p.onMat) return;
  const k = Math.min(1, dt * 16);
  const leftOf = (q) => ((q.x - p.x) * Math.cos(p.yaw) - (q.z - p.z) * Math.sin(p.yaw)) > 0;
  if (p.act === 'none' && (p.linkL || p.linkR) && G.phase !== 'post') {
    for (const q of [p.linkL, p.linkR]) {
      if (!q) continue;
      p.rig.aimArm(leftOf(q), (p.x + q.x) / 2, 1.0 - p.rig.cur.lean * 0.12, (p.z + q.z) / 2, k);
    }
  } else if (p.act === 'holding') {
    const r = raid.raider, low = p.kind === 'ankle' || p.kind === 'thigh';
    const y = low ? 0.25 : 0.95;
    p.rig.aimArm(true, r.x + Math.cos(r.yaw) * 0.12, y + (low ? 0.1 : 0), r.z - Math.sin(r.yaw) * 0.12, k);
    p.rig.aimArm(false, r.x - Math.cos(r.yaw) * 0.12, y, r.z + Math.sin(r.yaw) * 0.12, k);
  } else if (p.act === 'held') {
    p.rig.aimArm(false, p.x, 0.5, 0, k * 0.6); // the desperate reach for the midline
  }
}

// ================================================================ input
const keys = {};
const A_KEYS = ['KeyJ', 'KeyZ'], B_KEYS = ['KeyK', 'KeyX'], C_KEYS = ['KeyL', 'KeyC', 'Space'];
let dev = null;
addEventListener('keydown', (e) => {
  if (e.code === 'F5' || e.code === 'Backquote') { e.preventDefault(); if (dev) dev.toggle(); return; }
  if (dev && dev.isOpen() && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  sfx.unlock();
  if (e.repeat) return;
  keys[e.code] = true;
  if (A_KEYS.includes(e.code)) edge.a = true;
  if (B_KEYS.includes(e.code)) edge.b = true;
  if (C_KEYS.includes(e.code)) edge.c = true;
  if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
  if (e.code === 'KeyV') cycleCam();
  if (e.code === 'KeyG') cycleLook();
  if (G.replay && (A_KEYS.includes(e.code) || B_KEYS.includes(e.code) || C_KEYS.includes(e.code) || e.code === 'Enter')) { endReplay(); edge.a = edge.b = edge.c = false; return; }
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Enter' && G.phase === 'title') $('play').click();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
if (coarse) document.body.classList.add('touch');
const knob = $('knob'), base = $('stickbase'), zone = $('stickzone');
zone.addEventListener('pointerdown', (e) => {
  sfx.unlock(); stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
  base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px'; base.classList.add('on');
  zone.setPointerCapture(e.pointerId);
});
zone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const m = hyp(dx, dy), R = 56;
  if (m > R) { dx *= R / m; dy *= R / m; }
  stick.x = dx / R; stick.y = -dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`;
});
const endStick = (e) => { if (e.pointerId !== stick.id) return; stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; base.classList.remove('on'); };
zone.addEventListener('pointerup', endStick); zone.addEventListener('pointercancel', endStick);
// swipe zone (right half on phones): tap = action, swipe = action aimed that way
const swipe = { id: null, x: 0, y: 0, t: 0 };
const sz = $('swipezone');
sz.addEventListener('pointerdown', (e) => { sfx.unlock(); swipe.id = e.pointerId; swipe.x = swipe.lx = e.clientX; swipe.y = swipe.ly = e.clientY; swipe.moved = 0; swipe.t = performance.now(); sz.setPointerCapture(e.pointerId); if (G.replay) endReplay(); });
sz.addEventListener('pointermove', (e) => {
  if (e.pointerId !== swipe.id || !povOn()) return;
  lookIn.dx += (e.clientX - swipe.lx) * 1.5; lookIn.dy += (e.clientY - swipe.ly) * 1.2;
  swipe.lx = e.clientX; swipe.ly = e.clientY; swipe.moved = Math.max(swipe.moved, hyp(e.clientX - swipe.x, e.clientY - swipe.y));
});
sz.addEventListener('pointerup', (e) => {
  if (e.pointerId !== swipe.id) return; swipe.id = null;
  if (povOn()) { if (swipe.moved < 14 && performance.now() - swipe.t < 350) edge.a = true; return; }
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y, m = hyp(dx, dy);
  if (m > 28) { const sx = dx / m, sy = -dy / m; aimEdge = { x: -ctrlBasis.fz * sx + ctrlBasis.fx * sy, z: ctrlBasis.fx * sx + ctrlBasis.fz * sy }; }
  edge.a = true; btnHeld.a = false; if (navigator.vibrate) navigator.vibrate(8);
});
sz.addEventListener('pointercancel', () => { swipe.id = null; });
const btnHeld = { a: false };
for (const [id, k] of [['ba', 'a'], ['bb', 'b'], ['bc', 'c']]) {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.unlock(); edge[k] = true; if (k === 'a') btnHeld.a = true; el.classList.add('down'); if (navigator.vibrate) navigator.vibrate(8); });
  const up = () => { if (k === 'a') btnHeld.a = false; el.classList.remove('down'); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
}
const padPrev = {};
const ctrlBasis = { fx: 0, fz: 1 };
function readInput() {
  let sx = 0, sy = 0;
  if (keys.KeyA || keys.ArrowLeft) sx -= 1; if (keys.KeyD || keys.ArrowRight) sx += 1;
  if (keys.KeyW || keys.ArrowUp) sy += 1; if (keys.KeyS || keys.ArrowDown) sy -= 1;
  sx += stick.x; sy += stick.y;
  let padA = false;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp) continue;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    // right-stick flick = aimed touch (raiding) or chain close (defending)
    const rx2 = gp.axes[2] || 0, ry2 = -(gp.axes[3] || 0), rm = hyp(rx2, ry2), fk = gp.index + ':flick';
    if (povOn()) { if (rm > 0.2) { lookIn.dx += rx2 * 9; lookIn.dy -= ry2 * 5; } }
    else if (rm > 0.75 && !padPrev[fk]) { aimEdge = { x: -ctrlBasis.fz * rx2 / rm + ctrlBasis.fx * ry2 / rm, z: ctrlBasis.fx * rx2 / rm + ctrlBasis.fz * ry2 / rm }; edge.a = true; sfx.unlock(); }
    padPrev[fk] = rm > 0.5;
    if (Math.abs(ax) > 0.18) sx += ax; if (Math.abs(ay) > 0.18) sy -= ay;
    const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
    for (const [i, k] of [[0, 'a'], [2, 'b'], [1, 'c'], [3, 'c']]) {
      const key = gp.index + ':' + i;
      if (b(i) && !padPrev[key]) { edge[k] = true; sfx.unlock(); }
      padPrev[key] = b(i);
    }
    if (b(0)) padA = true;
    const st = gp.index + ':9'; if (b(9) && !padPrev[st]) togglePause(); padPrev[st] = b(9);
  }
  const m = hyp(sx, sy); if (m > 1) { sx /= m; sy /= m; }
  // controls follow the gameplay camera, never the cinematic cuts
  const fx = ctrlBasis.fx, fz = ctrlBasis.fz, rx = -fz, rz = fx;
  input.mx = rx * sx + fx * sy; input.mz = rz * sx + fz * sy;
  input.aHeld = A_KEYS.some((k) => keys[k]) || btnHeld.a || padA;
}

// ================================================================ first person / over the shoulder
const CAM_NAMES = ['FIRST PERSON', 'OVER THE SHOULDER', 'TV CAMERA'];
const lookIn = { dx: 0, dy: 0 };
function cycleCam() { G.camMode = (G.camMode + 1) % 3; pop(CAM_NAMES[G.camMode]); if (G.camMode === 2 && document.pointerLockElement) document.exitPointerLock(); }
function ctrlPlayer() {
  const raid = G.raid;
  if (G.demo || !raid || !['pre', 'raid', 'post'].includes(G.phase)) return null;
  const p = G.raidTeam === 0 ? raid.raider : G.userDef;
  return p && p.onMat ? p : null;
}
const povOn = () => G.camMode < 2 && !!ctrlPlayer();
const _hp = new THREE.Vector3();
// view-model arms: drawn on top of the world, posed per action in camera space
scene.add(camera);
const VM = new THREE.Group(); camera.add(VM);
const vmMat = (c) => new THREE.MeshLambertMaterial({ color: c, depthTest: false, depthWrite: false });
const vmSleeve = vmMat(TEAMS[0].jersey), vmSkin = vmMat(SKINS[0]);
const cylG = new THREE.CylinderGeometry(0.05, 0.042, 1, 10).translate(0, 0.5, 0), handG = new THREE.SphereGeometry(0.05, 12, 8).scale(1.05, 0.5, 1.5);
function vmArm(s) {
  const up = new THREE.Mesh(cylG, vmSleeve), fo = new THREE.Mesh(cylG, vmSkin), ha = new THREE.Mesh(handG, vmSkin);
  for (const m of [up, fo, ha]) { m.renderOrder = 30; m.frustumCulled = false; VM.add(m); }
  return { s, up, fo, ha, cur: new THREE.Vector3(0.28 * s, -0.3, -0.5) };
}
const ARMS = [vmArm(-1), vmArm(1)];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _e = new THREE.Vector3(), _yUp = new THREE.Vector3(0, 1, 0);
function seg3(m, a, b) { _e.subVectors(b, a); const L = _e.length() || 1e-3; m.position.copy(a); m.quaternion.setFromUnitVectors(_yUp, _e.divideScalar(L)); m.scale.set(1, L, 1); }
function vmTargets(p, t) {
  const raid = G.raid, sw = Math.sin(t * 7) * 0.025;
  let L = [-0.3, -0.27 + sw, -0.62], R = [0.3, -0.27 - sw, -0.62];
  const k = (x) => clamp(x, 0, 1);
  if (p === raid.raider) {
    if (p.act === 'touch') { const e = Math.sin(Math.PI * k(p.actT / CFG.touchDur)); R = [0.27 - 0.18 * e, -0.29 + 0.16 * e, -0.5 - 0.55 * e]; }
    else if (p.act === 'kick') { L = [-0.34, -0.46, -0.32]; R = [0.34, -0.46, -0.32]; }
    else if (p.act === 'dodge') { L = [-0.2, -0.42, -0.62]; R = [0.2, -0.42, -0.62]; }
    else if (p.act === 'held') { const j = Math.sin(t * 40) * 0.02; R = [0.1 + j, -0.18, -0.95]; L = [-0.24, -0.34 + j, -0.62]; }
  } else {
    const linked = p.linkL || p.linkR;
    if (linked) { L = [-0.4, -0.3 + sw, -0.45]; R = [0.4, -0.3 - sw, -0.45]; }
    if (p.act === 'tighten') { const e = k(p.actT / CFG.tightenDur); L = [-0.4 + 0.26 * e, -0.3 + 0.06 * e, -0.45 - 0.4 * e]; R = [0.4 - 0.26 * e, -0.3 + 0.06 * e, -0.45 - 0.4 * e]; }
    else if (p.act === 'holding') { const j = Math.sin(t * 36) * 0.02; L = [-0.12, -0.36 + j, -0.62]; R = [0.12, -0.36 - j, -0.62]; }
    else if (p.act === 'dash') { L = [-0.17, -0.14, -0.88]; R = [0.17, -0.14, -0.88]; }
    else if (p.act === 'hold' || p.act === 'dive') { L = [-0.14, -0.38, -0.92]; R = [0.14, -0.38, -0.92]; }
  }
  return [L, R];
}
let vmFor = null;
function updateVM(p, dt, show) {
  VM.visible = show; if (!show) return;
  if (vmFor !== p) { vmFor = p; vmSkin.color.setHex(SKINS[(p.role * 3 + p.team * 2) % 5]); vmSleeve.color.setHex(TEAMS[p.team].jersey); }
  const tg = vmTargets(p, G.t), kk = 1 - Math.exp(-dt * 16);
  ARMS.forEach((A, i) => {
    A.cur.x += (tg[i][0] - A.cur.x) * kk; A.cur.y += (tg[i][1] - A.cur.y) * kk; A.cur.z += (tg[i][2] - A.cur.z) * kk;
    _a.set(0.24 * A.s, -0.42, 0.08);
    _b.lerpVectors(_a, A.cur, 0.5).add(_e.set(0.07 * A.s, -0.09, 0.06));
    seg3(A.up, _a, _b); seg3(A.fo, _b, A.cur); A.ha.position.copy(A.cur); A.ha.quaternion.copy(A.fo.quaternion);
  });
}
function povCamera(dt, p) {
  const L = G.look, raid = G.raid, sens = 0.0032 * CFG.lookSens;
  const turn = ((keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0)) * 2.6 * dt;
  const moved = Math.abs(lookIn.dx) + Math.abs(lookIn.dy) > 0.5 || turn;
  L.yaw -= lookIn.dx * sens + turn; L.pitch = clamp(L.pitch - lookIn.dy * sens, -0.75, 0.45);
  lookIn.dx = lookIn.dy = 0;
  L.idle = moved ? 0 : L.idle + dt;
  // defending: drift toward the raider when you are not steering the view
  if (p !== raid.raider && L.idle > 0.5 && CFG.lookAssist > 0) {
    const want = angTo(p, raid.raider), d = wrapA(want - L.yaw);
    L.yaw += clamp(d, -CFG.lookAssist * dt, CFG.lookAssist * dt);
  }
  L.yaw = wrapA(L.yaw);
  const fx = Math.sin(L.yaw), fz = Math.cos(L.yaw), cp = Math.cos(L.pitch), sp = Math.sin(L.pitch);
  ctrlBasis.fx = fx; ctrlBasis.fz = fz;
  const inStruggle = !!(raid.struggle && (p === raid.raider || raid.struggle.holders.some((h) => h.p === p)));
  const mode = inStruggle ? 1 : G.camMode;
  p.rig.neck.getWorldPosition(_hp);
  let px, py, pz, kc;
  if (mode === 0) { px = _hp.x + fx * 0.14; py = _hp.y + 0.12; pz = _hp.z + fz * 0.14; kc = 1 - Math.exp(-dt * 30); }
  else {
    const back = CFG.shoulderDist * (inStruggle ? 2.1 : 1), rt = inStruggle ? 0.7 : 0.38;
    px = _hp.x - fx * back * cp - fz * rt; py = _hp.y + (inStruggle ? 0.9 : 0.3) - sp * back * 0.6; pz = _hp.z - fz * back * cp + fx * rt;
    kc = 1 - Math.exp(-dt * 14);
  }
  camPos.x += (px - camPos.x) * kc; camPos.y += (py - camPos.y) * kc; camPos.z += (pz - camPos.z) * kc;
  camLook.set(camPos.x + fx * cp * 4, camPos.y + sp * 4, camPos.z + fz * cp * 4);
  const aspect = innerWidth / innerHeight;
  const vfov = mode === 0 ? CFG.fpsFov * (aspect < 1 ? 1.15 : 1) : CFG.fpsFov * 0.88;
  camera.fov += (vfov - camera.fov) * 0.2; camera.aspect = aspect; camera.near = 0.05; camera.updateProjectionMatrix();
  G.shake = Math.max(0, G.shake - dt);
  const sh = G.shake * 0.12;
  camera.position.set(camPos.x + (rand() - 0.5) * sh, camPos.y + (rand() - 0.5) * sh, camPos.z + (rand() - 0.5) * sh);
  camera.lookAt(camLook);
  dutch = 0;
  updateVM(p, dt, mode === 0);
  return mode;
}
// radar + off-screen threat arrows (FPS awareness)
const radar = $('radar'), rctx = radar.getContext('2d');
const edges = []; for (let i = 0; i < 8; i++) { const e = document.createElement('div'); e.className = 'e'; $('edges').appendChild(e); edges.push(e); }
function drawRadar(p) {
  const W = radar.width, c = W / 2, k = c / 8.5, fx = Math.sin(G.look.yaw), fz = Math.cos(G.look.yaw);
  const T = (x, z) => { const dx = x - p.x, dz = z - p.z; return [c + (dx * -fz + dz * fx) * k, c - (dx * fx + dz * fz) * k]; };
  rctx.clearRect(0, 0, W, W);
  rctx.save(); rctx.beginPath(); rctx.arc(c, c, c - 2, 0, 7); rctx.fillStyle = 'rgba(8,10,28,.72)'; rctx.fill(); rctx.clip();
  // view cone
  const hf = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
  rctx.beginPath(); rctx.moveTo(c, c); rctx.arc(c, c, c, -Math.PI / 2 - hf, -Math.PI / 2 + hf); rctx.closePath(); rctx.fillStyle = 'rgba(255,255,255,.08)'; rctx.fill();
  const line = (a, b, col, w = 2) => { const A = T(a[0], a[1]), B = T(b[0], b[1]); rctx.beginPath(); rctx.moveTo(A[0], A[1]); rctx.lineTo(B[0], B[1]); rctx.strokeStyle = col; rctx.lineWidth = w; rctx.stroke(); };
  const wl = 'rgba(255,255,255,.45)';
  line([-LX, -EZ], [LX, -EZ], wl); line([-LX, EZ], [LX, EZ], wl); line([-LX, -EZ], [-LX, EZ], wl); line([LX, -EZ], [LX, EZ], wl);
  line([-FX, -EZ], [-FX, EZ], 'rgba(255,255,255,.25)'); line([FX, -EZ], [FX, EZ], 'rgba(255,255,255,.25)');
  line([-LX, 0], [LX, 0], 'rgba(255,230,90,.9)', 3);
  for (const s of [-1, 1]) line([-FX, s * BAULK], [FX, s * BAULK], 'rgba(255,255,255,.3)', 1);
  for (const [a, b] of G.links) line([a.x, a.z], [b.x, b.z], a.team === 0 ? 'rgba(255,170,60,.8)' : 'rgba(90,160,255,.8)', 3);
  for (const Tg of G.tight) for (let j = 0; j + 1 < Tg.mem.length; j++) line([Tg.mem[j].x, Tg.mem[j].z], [Tg.mem[j + 1].x, Tg.mem[j + 1].z], '#ff3030', 4);
  for (const q of [...mat(0), ...mat(1)]) {
    if (q === p) continue;
    const [x, y] = T(q.x, q.z), isR = G.raid && q === G.raid.raider;
    rctx.beginPath(); rctx.arc(x, y, isR ? 9 : 6.5, 0, 7);
    rctx.fillStyle = q.team === 0 ? '#ff8a1e' : '#3d8bff'; rctx.fill();
    if (isR || (G.raid && G.raid.touched.has(q))) { rctx.lineWidth = 2.5; rctx.strokeStyle = isR ? '#fff' : '#ff4040'; rctx.stroke(); }
  }
  rctx.restore();
  rctx.beginPath(); rctx.moveTo(c, c - 11); rctx.lineTo(c - 8, c + 8); rctx.lineTo(c + 8, c + 8); rctx.closePath(); rctx.fillStyle = '#ffd23f'; rctx.fill();
  rctx.beginPath(); rctx.arc(c, c, c - 2, 0, 7); rctx.strokeStyle = 'rgba(255,255,255,.3)'; rctx.lineWidth = 2; rctx.stroke();
}
function updateEdges(p, on) {
  let n = 0;
  if (on) {
    const fx = Math.sin(G.look.yaw), fz = Math.cos(G.look.yaw), hf = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
    const W = innerWidth, H = innerHeight, list = [];
    for (const q of mat(1 - p.team)) {
      const d = dist(p, q); const isR = G.raid && q === G.raid.raider;
      if (d > (isR ? 99 : 4.5)) continue;
      const dx = q.x - p.x, dz = q.z - p.z, f = dx * fx + dz * fz, r = dx * -fz + dz * fx, a = Math.atan2(r, f);
      if (Math.abs(a) < hf * 0.92) continue;
      list.push({ a, d, isR, closing: q.act === 'tighten' || q.act === 'hold' || q.act === 'dive' });
    }
    list.sort((x, y) => x.d - y.d);
    for (const L of list.slice(0, edges.length)) {
      const e = edges[n++], x = W / 2 + Math.sin(L.a) * (W / 2 - 34), y = H / 2 - Math.cos(L.a) * (H / 2 - 34);
      e.style.display = 'block'; e.className = 'e' + (L.isR && p.team !== G.raidTeam ? ' or' : '');
      e.style.transform = `translate(${x - 14}px,${y - 13}px) rotate(${L.a}rad) scale(${L.closing ? 1.5 : 1})`;
      e.style.opacity = L.isR ? 0.9 : clamp(1.15 - L.d / 4.5, 0.25, 1) * (L.closing ? 1 : 0.8);
    }
  }
  for (let i = n; i < edges.length; i++) edges[i].style.display = 'none';
}

// ================================================================ camera director
const camPos = new THREE.Vector3(0, 8, -14), camLook = new THREE.Vector3();
let dutch = 0;
function gameplayShot(aspect) {
  const raid = G.raid; let fx = 0, fz = 0, zoom = 1;
  if (raid && ['raid', 'pre', 'post'].includes(G.phase) && raid.raider.onMat) { fx = raid.raider.x; fz = raid.raider.z; if (raid.struggle) zoom = 0.88; }
  const f = G.focus, port = aspect < 1, back = (port ? 1.3 : coarse ? 0.85 : 1) * zoom, wide = aspect > 1.7 ? 0.9 : 1;
  f.x += (fx - f.x) * 0.08; f.z += (fz - f.z) * 0.08;
  if (false) return {
    pos: [f.x * CFG.camFollow, CFG.camHeight * back * wide + (port ? 1.5 : 0), (-CFG.camDist * back + f.z * 0.4) * wide],
    look: [f.x * 0.75, 0.4, f.z * 0.55 + (port ? 0.6 : 1.4)],
  };
  const bz = port ? 1.35 : 1;
  return { pos: [-CFG.camDist * 1.05 * back * bz + f.x * 0.25, CFG.camHeight * 1.05 * back * bz, f.z * 0.5], look: [f.x * 0.35 + 0.4, 0.2, f.z * 0.62] };
}
function updateCamera(dt) {
  const cp = ctrlPlayer(), pov = G.camMode < 2 && cp && !D.cut;
  document.body.classList.toggle('pov', !!pov && !!CFG.radar);
  document.body.classList.toggle('fps', !!pov && G.camMode === 0);
  if (pov) { const m = povCamera(dt, cp); document.body.classList.toggle('fps', m === 0); if (CFG.radar) drawRadar(cp); updateEdges(cp, true); return m; }
  updateEdges(null, false); updateVM(null, dt, false); camera.near = 0.1;
  const aspect = innerWidth / innerHeight, port = aspect < 1;
  let vfov = clamp((2 * Math.atan(Math.tan((CFG.camFov * Math.PI) / 360) / aspect) * 180) / Math.PI, 36, port ? 72 : 60);
  const gs = gameplayShot(aspect);
  { const dx = gs.look[0] - gs.pos[0], dz = gs.look[2] - gs.pos[2], m = hyp(dx, dz) || 1; ctrlBasis.fx = dx / m; ctrlBasis.fz = dz / m; }
  let pos = gs.pos, look = gs.look, snap = false, wantDutch = 0;
  if (G.phase === 'title') { pos = [Math.sin(G.t * 0.12) * 12, 7, Math.cos(G.t * 0.12) * -13]; look = [0, 0, 0]; }
  const c = D.cut;
  if (c) {
    const e = (nowS() - c.t0) / c.dur;
    if (e >= 1 || !c.p) D.cut = null;
    else {
      const p = c.p, px = p.x, pz = p.z, drift = e * 0.6;
      if (c.kind === 'impact') {
        const q = c.q || p; let dx = q.x - px, dz = q.z - pz; const m = hyp(dx, dz) || 1; dx /= m; dz /= m;
        let sx = -dz, sz = dx; if (sx * (camPos.x - px) + sz * (camPos.z - pz) < 0) { sx = -sx; sz = -sz; }
        if (!c.side) c.side = [sx, sz]; [sx, sz] = c.side;
        pos = [px + sx * (2.3 - drift * 0.5) - dx * 0.3, 0.75 + drift * 0.3, pz + sz * (2.3 - drift * 0.5) - dz * 0.3];
        look = [px + dx * 0.25, 0.7, pz + dz * 0.25]; vfov = 40 + e * 10; wantDutch = 0.14;
      } else if (c.kind === 'intro') {
        const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
        pos = [px + fx * (2.5 - drift * 0.8) + fz * (0.9 - drift), 1.3, pz + fz * (2.5 - drift * 0.8) - fx * (0.9 - drift)]; look = [px, 1.2, pz]; vfov = 32; wantDutch = -0.06;
      } else if (c.kind === 'low') {
        pos = [px + 2.2, 0.35, pz - side(p.team) * 1.6]; look = [px, 0.6, pz]; vfov = 46; wantDutch = 0.18;
      } else if (c.kind === 'midline') {
        pos = [px + 2.6, 0.45, 0.4 * side(p.team)]; look = [px, 0.4, pz * 0.4]; vfov = 38; wantDutch = -0.1;
      } else if (c.kind === 'hero') {
        const a = G.t * 0.5; pos = [px + Math.sin(a) * 3, 1.4, pz + Math.cos(a) * 3]; look = [px, 1.3, pz]; vfov = 36;
      }
      if (!c.snapped) { snap = true; c.snapped = true; }
    }
  }
  camera.fov += (vfov - camera.fov) * (snap ? 1 : 0.2); camera.aspect = aspect; camera.updateProjectionMatrix();
  const kc = snap ? 1 : 1 - Math.exp(-dt * (D.cut ? 9 : 4));
  camPos.x += (pos[0] - camPos.x) * kc; camPos.y += (pos[1] - camPos.y) * kc; camPos.z += (pos[2] - camPos.z) * kc;
  camLook.x += (look[0] - camLook.x) * kc; camLook.y += (look[1] - camLook.y) * kc; camLook.z += (look[2] - camLook.z) * kc;
  G.shake = Math.max(0, G.shake - dt);
  const sh = G.shake * 0.35;
  camera.position.set(camPos.x + (rand() - 0.5) * sh, camPos.y + (rand() - 0.5) * sh, camPos.z + (rand() - 0.5) * sh * 0.5);
  camera.lookAt(camLook);
  dutch += (wantDutch - dutch) * (snap ? 1 : Math.min(1, dt * 5));
  camera.rotateZ(dutch);
}

// ================================================================ HUD
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function setHTML(id, v) { if (hudCache['h' + id] !== v) { hudCache['h' + id] = v; $(id).innerHTML = v; } }
function updateScoreDom() {
  setText('s0', String(G.score[0])); setText('s1', String(G.score[1]));
  for (let t = 0; t < 2; t++) { const on = mat(t).length; let h = ''; for (let i = 0; i < 7; i++) h += `<i class="${i < on ? 'on' : ''}"></i>`; setHTML('dots' + t, h); }
}
const fmt = (s) => { s = Math.ceil(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
let lastSec = -1;
function updateHUD() {
  const raid = G.raid, playing = !G.demo && ['pre', 'raid', 'post'].includes(G.phase);
  document.body.classList.toggle('playing', playing);
  document.body.classList.toggle('cine', playing && (!!D.cut || D.ts < 0.9 || !!G.replay));
  document.body.classList.toggle('replaying', !!G.replay);
  if (!playing) return;
  updateScoreDom();
  setText('clock', fmt(G.clock)); setText('halfl', G.half === 1 ? '1st half' : '2nd half');
  const A = G.raidTeam;
  const tl = raid && G.phase === 'raid' ? Math.max(0, CFG.raidTime - raid.t) : CFG.raidTime;
  setText('rt', String(Math.ceil(tl)));
  $('ring').style.strokeDashoffset = String(113 * (1 - tl / CFG.raidTime));
  $('raidbox').className = 'raidbox ' + tcls(A) + (tl < 8 && G.phase === 'raid' ? ' hot' : '');
  const sec = Math.ceil(tl);
  if (G.phase === 'raid' && sec <= 5 && sec !== lastSec) sfx.tick();
  lastSec = sec;
  const chips = [];
  if (raid) {
    if (raid.dod) chips.push('<b class="red">DO OR DIE</b>');
    if (raid.bonusOn) chips.push(`<b class="${raid.bonus ? 'got' : ''}">BONUS ${raid.bonus ? '✓' : 'LIVE'}</b>`);
    if (raid.superOn) chips.push('<b class="red">SUPER TACKLE ON</b>');
    if (A === 0 && G.phase === 'raid') chips.push(`<b class="${raid.baulk ? 'got' : ''}">BAULK ${raid.baulk ? '✓' : '✗'}</b>`);
    if (raid.touched.size && G.phase === 'raid') chips.push(`<b class="got">${raid.touched.size} TOUCHED</b>`);
  }
  setHTML('chips', chips.join(''));
  setText('who', raid ? (A === 0 ? `Raiding: #${raid.raider.num} ${raid.raider.name}` : G.userDef ? `You: #${G.userDef.num} ${G.userDef.name} · ${ROLES[G.userDef.role]}` : '') : '');
  const st = raid && raid.struggle;
  $('struggle').classList.toggle('on', !!st && G.phase === 'raid');
  if (st) {
    const r = raid.raider, d = Math.max(0, Math.abs(r.z) - st.reach), startD = Math.max(0.3, Math.abs(st.startDepth));
    $('reachbar').style.width = clamp((1 - d / startD) * 100, 0, 100) + '%';
    $('pinbar').style.width = clamp(st.pin * 100, 0, 100) + '%';
    setText('stmsg', A === 0 ? `MASH ${coarse ? 'TOUCH' : 'J'}: reach the midline! (${coarse ? 'DUBKI' : 'L'} to slip out)` : (G.userDef && st.holders.some((h) => h.p === G.userDef) ? `MASH ${coarse ? 'CLOSE' : 'J'}: pin him down!` : `Get in there: ${coarse ? 'CLOSE' : 'J'} near him to pile on`));
    setText('stm', `${(r.z * side(1 - A)).toFixed(1)} m from midline`);
  }
  const atk = A === 0;
  setText('ba', atk ? 'TOUCH' : 'CLOSE'); setText('bb', atk ? 'KICK' : 'DASH'); setText('bc', atk ? 'DUBKI' : 'SWITCH');
  setText('keys', atk ? 'WASD move · mouse look · J touch · K toe touch · L dubki · V camera · F5 dev' : 'WASD move your chain · mouse look · J close the chain · K dash · L next chain · V camera · F5 dev');
}
function showBreak(final) {
  const s = G.stats, sc = G.score;
  const rows = [['Raid points', 'raid'], ['Tackle points', 'tackle'], ['Bonus points', 'bonus'], ['All-out points', 'allout'], ['Extra points', 'extra'], ['Super raids', 'superRaid'], ['Super tackles', 'superTackle'], ['Chain tackles', 'chain']];
  $('brk-title').textContent = final ? (sc[0] > sc[1] ? 'YOU WIN!' : sc[0] < sc[1] ? 'CPU WINS' : 'TIED MATCH') : 'HALF TIME';
  $('brk-score').innerHTML = `<span class="or">${sc[0]}</span> – <span class="bl">${sc[1]}</span>`;
  $('brk-table').innerHTML = `<tr><th></th><th class="or">YOU</th><th class="bl">CPU</th></tr>` + rows.map(([l, k]) => `<tr><td>${l}</td><td>${s[0][k]}</td><td>${s[1][k]}</td></tr>`).join('');
  $('brk-go').textContent = final ? 'Play again' : 'Start 2nd half';
  $('brk').classList.add('on'); sfx.whistle(true);
}

// ================================================================ menus
let pickDiff = 'pro', pickLen = 180;
function seg(id, cb) {
  const el = $(id);
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; for (const x of el.children) x.classList.toggle('sel', x === b); cb(b.dataset.v); });
}
seg('diffseg', (v) => { pickDiff = v; });
for (const el of document.querySelectorAll('.lookseg')) el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) applyLook(b.dataset.v); });
seg('lenseg', (v) => { pickLen = +v; });
$('play').addEventListener('click', () => { sfx.unlock(); $('title').classList.remove('on'); startMatch({ demo: false, diff: pickDiff, halfLen: pickLen }); });
$('howbtn').addEventListener('click', () => $('how').classList.toggle('open'));
$('squadbtn').addEventListener('click', () => { renderSquads(); $('squads').classList.toggle('open'); });
$('brk-go').addEventListener('click', () => { $('brk').classList.remove('on'); if (G.phase === 'half') prepRaid(); else startMatch({ demo: false, diff: pickDiff, halfLen: pickLen }); });
$('brk-menu').addEventListener('click', () => { $('brk').classList.remove('on'); showTitle(); });
function renderSquads() {
  const row = (p, i) => `<tr><td>#${esc(p.num ?? i + 1)} ${esc(p.name)}<small>${ROLES[i]}</small></td>${['spd', 'str', 'agi', 'raid', 'tackle', 'stam'].map((k) => `<td>${Math.round(p[k])}</td>`).join('')}</tr>`;
  const head = '<tr><th></th><th>SPD</th><th>STR</th><th>AGI</th><th>RAID</th><th>TKL</th><th>STA</th></tr>';
  $('squads').innerHTML = [0, 1].map((t) => `<h3 class="${tcls(t)}">${TEAMS[t].name}</h3><div class="scroll"><table>${head}${SQUADS[t].map(row).join('')}</table></div>`).join('') + '<p class="note">Ratings change speed, struggle strength, escapes, reach and tackle success. Edit them in the dev panel (F5).</p>';
}
function showTitle() { G.phase = 'title'; $('title').classList.add('on'); startMatch({ demo: true, halfLen: 9999 }); }
function togglePause() {
  if (G.demo || !['pre', 'raid', 'post'].includes(G.phase)) return;
  G.paused = !G.paused; $('pause').classList.toggle('on', G.paused);
}
$('resume').addEventListener('click', togglePause);
$('quit').addEventListener('click', () => { G.paused = false; $('pause').classList.remove('on'); showTitle(); });
$('pbtn').addEventListener('click', togglePause);
function toggleMute() { sfx.setMuted(!sfx.muted); $('mute').textContent = sfx.muted ? '🔇' : '🔊'; }
$('mute').addEventListener('click', toggleMute);
$('cam').addEventListener('click', cycleCam);
document.addEventListener('visibilitychange', () => { if (document.hidden && !G.paused && !G.demo && ['pre', 'raid', 'post'].includes(G.phase)) togglePause(); });

// dev panel (+ squads editor)
dev = buildDevPanel(() => { sfx.setMusic(CFG.musicVol); sfx.setCrowdVol(CFG.crowdVol); });
sfx.setMusic(CFG.musicVol); sfx.setCrowdVol(CFG.crowdVol);
$('devbtn').addEventListener('click', () => dev.toggle(true));
$('devtab').addEventListener('click', () => dev.toggle());
{
  const ta = $('squadjson');
  const fill = () => { ta.value = JSON.stringify(SQUADS.map((t) => t.map((p) => ({ name: p.name, num: p.num, spd: p.spd, str: p.str, agi: p.agi, raid: p.raid, tackle: p.tackle, stam: p.stam })))).replace(/\},\{/g, '},\n{').replace(/\],\[/g, '],\n\n['); };
  fill();
  $('squadapply').addEventListener('click', () => {
    try {
      const s = JSON.parse(ta.value);
      if (!validSquads(s)) throw new Error('shape');
      SQUADS = s; try { localStorage.setItem('kabaddi3d.squads', JSON.stringify(s)); } catch (e) { /* ignore */ }
      for (const p of all()) p.setStats(SQUADS[p.team][p.role]);
      $('squadmsg').textContent = 'Squads applied.';
    } catch (e) { $('squadmsg').textContent = 'Needs 2 teams × 7 players, each with name, spd, str, agi, raid, tackle, stam.'; }
  });
  $('squadreset').addEventListener('click', () => {
    SQUADS = DEFAULT_SQUADS; try { localStorage.removeItem('kabaddi3d.squads'); } catch (e) { /* ignore */ }
    for (const p of all()) p.setStats(SQUADS[p.team][p.role]); fill(); $('squadmsg').textContent = 'Default squads restored.';
  });
}

// ================================================================ instant replay
// Every rendered frame of a raid is recorded (all instance matrices, ~20 KB a
// frame) into a ring buffer. After a big raid, the last few seconds play back
// slowed down from a low, orbiting broadcast angle. Any button skips it.
const REC = { arrs: null, n: 0, frames: 240, buf: null, meta: null, head: 0, count: 0, lastT: -1 };
function recInit() {
  REC.arrs = poolArrays(); REC.n = REC.arrs.reduce((a, x) => a + x.array.length, 0);
  REC.buf = new Float32Array(REC.n * REC.frames); REC.meta = new Float32Array(4 * REC.frames);
}
function recClear() { REC.count = 0; REC.head = 0; REC.lastT = -1; }
function recFrame() {
  if (G.t - REC.lastT < 1 / 40) return;
  if (!REC.buf) recInit();
  REC.lastT = G.t;
  const i = REC.head; let o = i * REC.n;
  for (const a of REC.arrs) { REC.buf.set(a.array, o); o += a.array.length; }
  const r = G.raid && G.raid.raider;
  if (r && G.phase === 'raid') { REC.fx = r.x; REC.fz = r.z; } // focus stays on the play, not the walk to the bench
  REC.meta.set([G.t, REC.fx || 0, REC.fz || 0, 0], i * 4);
  REC.head = (i + 1) % REC.frames; REC.count = Math.min(REC.frames, REC.count + 1);
}
const recIdx = (k) => (REC.head - REC.count + k + REC.frames) % REC.frames; // k = 0 oldest
function startReplay() {
  if (REC.count < 20) return;
  const end = G.raid.endT + 0.5, from = end - CFG.replayLen;
  let k0 = 0; while (k0 < REC.count - 2 && REC.meta[recIdx(k0) * 4] < from) k0++;
  const sideSign = camPos.x < 0 ? -1 : 1;
  G.replay = { k0, t: REC.meta[recIdx(k0) * 4], end, side: sideSign, fx: REC.meta[recIdx(k0) * 4 + 1], fz: REC.meta[recIdx(k0) * 4 + 2], a0: 0 };
  for (const p of all()) { p.rig.ring.visible = false; p.rig.arrow.visible = false; }
  linkMesh.count = 0;
  sfx.setSlow(true);
}
function endReplay() {
  if (!G.replay) return;
  G.replay = null; G.replayDone = true; sfx.setSlow(false);
  G.phaseT = Math.max(G.phaseT, G.demo ? 1.6 : 2.0);
  // put the live matrices back
  for (const p of all()) p.rig.sync(); flushPools();
}
function playReplay(rdt) {
  const R = G.replay;
  R.t += rdt * CFG.replaySpeed;
  let k = R.k0; while (k < REC.count - 2 && REC.meta[recIdx(k + 1) * 4] <= R.t) k++;
  R.k0 = k;
  const i0 = recIdx(k), i1 = recIdx(Math.min(REC.count - 1, k + 1));
  const t0 = REC.meta[i0 * 4], t1 = REC.meta[i1 * 4], f = t1 > t0 ? clamp((R.t - t0) / (t1 - t0), 0, 1) : 0;
  let o = 0;
  const b = REC.buf, o0 = i0 * REC.n, o1 = i1 * REC.n;
  for (const a of REC.arrs) {
    const arr = a.array, L = arr.length;
    for (let j = 0; j < L; j++) arr[j] = b[o0 + o + j] + (b[o1 + o + j] - b[o0 + o + j]) * f;
    a.needsUpdate = true; o += L;
  }
  const rx = REC.meta[i0 * 4 + 1], rz = REC.meta[i0 * 4 + 2];
  R.fx += (rx - R.fx) * Math.min(1, rdt * 3); R.fz += (rz - R.fz) * Math.min(1, rdt * 3);
  if (R.t >= R.end || k >= REC.count - 2) endReplay();
}
function replayCamera(dt) {
  const R = G.replay, prog = (R.t - (R.end - CFG.replayLen)) / CFG.replayLen;
  const a = -Math.PI / 2 + (prog - 0.5) * 0.8; // from the broadcast side, slowly orbiting
  const pos = [R.fx + Math.sin(a) * 5.6, 2.7 - prog * 0.6, R.fz + Math.cos(a) * 5.6];
  const kc = 1 - Math.exp(-dt * 6);
  camPos.x += (pos[0] - camPos.x) * kc; camPos.y += (pos[1] - camPos.y) * kc; camPos.z += (pos[2] - camPos.z) * kc;
  camLook.x += (R.fx - camLook.x) * kc; camLook.y += (0.75 - camLook.y) * kc; camLook.z += (R.fz - camLook.z) * kc;
  camera.fov += (40 - camera.fov) * 0.1; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  camera.position.copy(camPos); camera.lookAt(camLook);
}
$('replay').addEventListener('pointerdown', () => endReplay());
canvas.addEventListener('pointerdown', (e) => {
  if (G.replay) { endReplay(); return; }
  if (e.pointerType === 'mouse' && povOn() && document.pointerLockElement !== canvas) { try { const pr = canvas.requestPointerLock(); if (pr && pr.catch) pr.catch(() => {}); } catch (err) { /* iframe may block it: drag still works */ } }
});
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) { lookIn.dx += e.movementX; lookIn.dy += e.movementY; }
  else if (e.buttons & 1 && e.target === canvas) { lookIn.dx += e.movementX * 1.4; lookIn.dy += e.movementY * 1.2; }
});

// ================================================================ render loop
function resize() { renderer.setSize(innerWidth, innerHeight, false); canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px'; }
addEventListener('resize', resize); resize();
const _l1 = new THREE.Vector3(), _l2 = new THREE.Vector3(), _lm = new THREE.Matrix4(), _lq = new THREE.Quaternion(), _ls = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _col = new THREE.Color();
let acc = 0, last = performance.now(), frames = 0, ftAcc = 0, perfT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.1, (now - last) / 1000); last = now;
  ftAcc += rdt; frames++; perfT += rdt;
  if (perfT > 1.2) {
    const avg = ftAcc / frames;
    if (avg > 1 / 48 && dpr > 0.7) { dpr = Math.max(0.7, dpr - 0.15); renderer.setPixelRatio(dpr); resize(); }
    else if (avg < 1 / 58 && dpr < DPR_MAX) { dpr = Math.min(DPR_MAX, dpr + 0.1); renderer.setPixelRatio(dpr); resize(); }
    ftAcc = 0; frames = 0; perfT = 0;
  }
  const slowOn = nowS() < D.slowUntil;
  D.ts += ((slowOn ? CFG.slowScale : 1) - D.ts) * Math.min(1, rdt * (slowOn ? 20 : 5));
  if (slowOn !== D.lastSlow) { sfx.setSlow(slowOn); D.lastSlow = slowOn; }
  const dt = rdt * D.ts;
  if (G.replay) {
    readInput(); edge.a = edge.b = edge.c = false; aimEdge = null;
    playReplay(rdt);
  }
  if (G.replay) {
    flushPools();
    arena.update(G.t, G.excite, false); sfx.crowd(G.excite);
    replayCamera(rdt); updateHUD(); renderer.render(scene, camera);
    return;
  }
  if (!G.demo && G.phase === 'post' && CFG.replays && G.raid && G.raid.worth && !G.replayDone && G.phaseT > 0.9 && !G.paused) { startReplay(); if (G.replay) return; }
  if (!G.paused) {
    acc += dt; let n = 0;
    while (acc >= STEP && n < 6) {
      readInput();
      input.a = edge.a; input.b = edge.b; input.c = edge.c; edge.a = edge.b = edge.c = false; input.aim = aimEdge; aimEdge = null;
      step(STEP); acc -= STEP; n++;
      input.a = input.b = input.c = false; input.aim = null;
    }
    if (n === 6) acc = 0;
  }
  const alpha = G.paused ? 1 : acc / STEP, t = G.t, raid = G.raid;
  const userChain = raid && G.raidTeam === 1 && G.userDef ? groupOf(G.userDef) : [];
  for (const p of all()) {
    const x = p.px + (p.x - p.px) * alpha, z = p.pz + (p.z - p.pz) * alpha;
    p.rig.setPos(x, z, p.yaw);
    if (!G.paused) {
      if (p.act !== 'held') p.phase += p.speed * dt * 2.3;
      const [pose, rate] = poseFor(p, t);
      p.rig.apply(pose, dt, rate);
      armIK(p, dt);
    }
    const ctrl = !G.demo && raid && G.phase !== 'title' && ((G.raidTeam === 0 && raid.raider === p) || (G.raidTeam === 1 && G.userDef === p));
    const myChain = !ctrl && !G.demo && raid && G.raidTeam === 1 && p.team === 0 && userChain.includes(p);
    const enemyR = !G.demo && raid && G.raidTeam === 1 && raid.raider === p && p.onMat;
    const touched = raid && raid.touched.has(p) && G.phase === 'raid';
    const reachable = !touched && G.camMode < 2 && !G.demo && raid && G.phase === 'raid' && G.raidTeam === 0 && p.team === 1 && p.onMat && dist(p, raid.raider) < CFG.touchReach + 1.0;
    p.rig.ring.visible = !!((ctrl && G.camMode !== 0) || myChain || enemyR || touched || reachable) && p.onMat;
    p.rig.ring.material.color.setHex(reachable ? 0xffffff : ctrl || myChain ? 0xffd23f : enemyR ? 0xff3b3b : 0xff6b6b);
    p.rig.ring.material.opacity = touched && !ctrl ? 0.5 + 0.4 * Math.sin(t * 12) : myChain ? 0.45 : 0.95;
    p.rig.arrow.visible = !!ctrl && p.onMat && G.phase !== 'post' && G.camMode === 2;
    p.rig.setTint(touched ? 0.35 + 0.25 * Math.sin(t * 10) : p.flash * 0.7);
    p.rig.sync();
  }
  flushPools();
  if (!G.demo && raid && ['raid', 'post'].includes(G.phase)) recFrame();
  const camModeNow = updateCamera(rdt);
  const me = ctrlPlayer();
  if (camModeNow === 0 && me) { me.rig.hideParts(); flushPools(); }
  let li = 0;
  if (raid && (G.phase === 'raid' || G.phase === 'pre')) for (const [a, b] of G.links) {
    if (li >= 12) break;
    _l1.set(a.rig.root.position.x, 0.02, a.rig.root.position.z); _l2.set(b.rig.root.position.x, 0.02, b.rig.root.position.z);
    const len = _l1.distanceTo(_l2);
    _lq.setFromAxisAngle(_up, Math.atan2(_l2.x - _l1.x, _l2.z - _l1.z) - Math.PI / 2);
    _lm.compose(_l1.add(_l2).multiplyScalar(0.5), _lq, _ls.set(len, 1, 1 + 0.4 * Math.sin(t * 8 + li)));
    linkMesh.setMatrixAt(li, _lm);
    linkMesh.setColorAt(li, _col.setHex(TEAMS[a.team].glow));
    li++;
  }
  if (raid && G.phase === 'raid') for (const T of G.tight) for (let j = 0; j + 1 < T.mem.length && li < 12; j++) {
    const a = T.mem[j], b = T.mem[j + 1]; if (a.act !== 'tighten' || b.act !== 'tighten') continue;
    _l1.set(a.rig.root.position.x, 0.03, a.rig.root.position.z); _l2.set(b.rig.root.position.x, 0.03, b.rig.root.position.z);
    const len = _l1.distanceTo(_l2);
    _lq.setFromAxisAngle(_up, Math.atan2(_l2.x - _l1.x, _l2.z - _l1.z) - Math.PI / 2);
    _lm.compose(_l1.add(_l2).multiplyScalar(0.5), _lq, _ls.set(len, 1, 2.2));
    linkMesh.setMatrixAt(li, _lm); linkMesh.setColorAt(li, _col.setHex(0xff3030)); li++;
  }
  linkMesh.count = li; linkMesh.instanceMatrix.needsUpdate = true; if (linkMesh.instanceColor) linkMesh.instanceColor.needsUpdate = true;
  let inten = G.phase === 'raid' ? 0.45 + (raid.touched.size ? 0.2 : 0) + (raid.t > CFG.raidTime - 8 ? 0.15 : 0) + (raid.dod ? 0.15 : 0) : G.phase === 'title' ? 0.3 : 0.25;
  if (raid && raid.struggle) inten = 1;
  sfx.setIntensity(inten);
  arena.update(t, G.phase === 'title' ? 0.35 : G.excite, !!(raid && raid.struggle));
  sfx.crowd(G.excite);
  D.speed = Math.max(slowOn && CFG.speedLines && !G.demo ? 0.55 : 0, D.speed - rdt * 1.8);
  const sl = $('speed');
  sl.style.opacity = D.speed.toFixed(2);
  if (D.speed > 0.01 && raid) { const s = toScreen(raid.raider.x, 1, raid.raider.z); sl.style.setProperty('--cx', s.x + 'px'); sl.style.setProperty('--cy', s.y + 'px'); }
  updateHUD();
  renderer.render(scene, camera);
}
applyLook(startLook || 'broadcast');
showTitle();
requestAnimationFrame(frame);
window.__k = { camera, G, players, step, startMatch, input, mat, DIFF, renderer, prepRaid, CFG, D, applyLook, startTighten, groupOf, edge, REC };
