// Data-driven court + venue. Same look as the game's arena.js, but every
// colour, size, banner and prop comes from an arena entry in the game data.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildItem } from './items.js';

let _grad;
export function toonGrad() {
  if (_grad) return _grad;
  const d = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  _grad = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); _grad.minFilter = _grad.magFilter = THREE.NearestFilter; _grad.needsUpdate = true; return _grad;
}
export function surfMat(surface, o = {}) {
  if (surface === 'toon') return new THREE.MeshToonMaterial({ gradientMap: toonGrad(), ...o });
  if (surface === 'lambert') return new THREE.MeshLambertMaterial(o);
  return new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02, ...o });
}

function courtTexture(A) {
  const C = A.court, PX = 90;
  const W = C.halfL * 2 + 2, H = (C.halfW + C.lobby) * 2 + 1;
  const c = document.createElement('canvas'); c.width = Math.round(W * PX); c.height = Math.round(H * PX); const g = c.getContext('2d');
  const X = (x) => (x + W / 2) * PX, Z = (z) => (z + H / 2) * PX;
  g.fillStyle = A.floor; g.fillRect(0, 0, c.width, c.height);
  const HW = C.halfW + C.lobby;
  g.fillStyle = A.lobby; g.fillRect(X(-C.halfL), Z(-HW), 2 * C.halfL * PX, 2 * HW * PX);
  for (let i = -C.halfL; i < C.halfL - 0.01; i += 1) for (let j = -C.halfW; j < C.halfW - 0.01; j += 1) {
    g.fillStyle = (Math.round(i + j + 40)) % 2 ? A.mat : A.mat2; g.fillRect(X(i), Z(j), Math.min(1, C.halfL - i) * PX + 1, Math.min(1, C.halfW - j) * PX + 1);
  }
  const line = (x0, z0, x1, z1, w, col) => { g.strokeStyle = col; g.lineWidth = w; if (A.glow) { g.shadowColor = col; g.shadowBlur = 18; } g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); g.shadowBlur = 0; };
  const L = C.halfL;
  line(-L, -HW, L, -HW, 5, A.line); line(-L, HW, L, HW, 5, A.line); line(-L, -HW, -L, HW, 5, A.line); line(L, -HW, L, HW, 5, A.line);
  line(-L, -C.halfW, L, -C.halfW, 4, A.line); line(-L, C.halfW, L, C.halfW, 4, A.line);
  line(0, -HW, 0, HW, 12, A.midline);
  for (const s of [-1, 1]) { line(s * C.baulk, -C.halfW, s * C.baulk, C.halfW, 5, A.line); line(s * C.bonus, -C.halfW, s * C.bonus, C.halfW, 4, A.bonusLine); }
  if (A.logo) for (const s of [-1, 1]) {
    g.save(); g.globalAlpha = A.glow ? 0.25 : 0.16; g.fillStyle = A.line; g.font = `900 ${Math.round(PX * 1.1)}px Arial Black, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.translate(X(s * C.baulk * 0.5), Z(0)); g.rotate(s * Math.PI / 2); g.fillText(A.logo, 0, 0); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { t, W, H };
}
export function textTexture(text, bg, fg, w = 1024, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = Math.round(h * 0.66); g.font = `900 ${fs}px Arial Black, Arial`;
  while (g.measureText(text).width > w * 0.94 && fs > 10) { fs -= 2; g.font = `900 ${fs}px Arial Black, Arial`; }
  g.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function woodTexture(col) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  const base = new THREE.Color(col); const hsl = {}; base.getHSL(hsl);
  for (let i = 0; i < 16; i++) { g.fillStyle = `hsl(${hsl.h * 360},${hsl.s * 100}%,${hsl.l * 100 + (i * 37 % 9) - 4}%)`; g.fillRect(0, i * 32, 512, 32); g.fillStyle = 'rgba(60,30,10,.18)'; g.fillRect(0, i * 32, 512, 2); g.fillRect((i * 197) % 512, i * 32, 2, 32); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// deterministic random so the crowd doesn't reshuffle on every edit
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export class Arena {
  constructor(scene, A, items, opt = {}) {
    this.scene = scene; this.A = A; this.group = new THREE.Group(); scene.add(this.group);
    const R = rng(7);
    scene.background = new THREE.Color(A.bg);
    scene.fog = opt.noFog ? null : new THREE.Fog(A.bg, A.fogNear, A.fogFar);
    const hemi = new THREE.HemisphereLight(A.sky, A.ground, A.hemi); this.group.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, A.sun); sun.position.set(-4, 12, 6); this.group.add(sun);
    if (A.venue === 'tv') { const s2 = new THREE.DirectionalLight(0x9fb8ff, 0.8); s2.position.set(6, 8, -8); this.group.add(s2); }
    const { t, W, H } = courtTexture(A);
    const court = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: t }));
    court.rotation.x = -Math.PI / 2; court.position.y = 0.002; this.group.add(court);
    let floorMat;
    if (A.venue === 'gym') floorMat = new THREE.MeshLambertMaterial({ map: woodTexture(A.floor) });
    else if (A.venue === 'tv') floorMat = new THREE.MeshStandardMaterial({ color: A.floor, roughness: 0.35, metalness: 0.3 });
    else if (A.venue === 'open') floorMat = new THREE.MeshLambertMaterial({ color: A.floor });
    else floorMat = new THREE.MeshBasicMaterial({ color: A.floor });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 90), floorMat); floor.rotation.x = -Math.PI / 2; this.group.add(floor);
    const L = A.court.halfL, HW = A.court.halfW + A.court.lobby;
    if (A.venue === 'neon') {
      const gr = new THREE.GridHelper(80, 80, 0x3a1f6b, 0x1c1038); gr.position.y = 0.001; this.group.add(gr);
      const spots = []; for (let i = 0; i < 400 * A.crowd; i++) { const a = R() * Math.PI * 2, r = 14 + R() * 6; spots.push([Math.cos(a) * r * 1.2, R() * 3, Math.sin(a) * r, -a]); }
      this.crowd(spots, R);
    } else if (A.venue !== 'open' || A.crowd > 0) this.stands(A, R, L, HW);
    if (A.venue === 'gym') this.gym(A);
    if (A.venue === 'tv') this.tv(A, L, HW);
    if (A.venue === 'open') this.open(A, R);
    // props
    this.props = [];
    for (const p of A.props || []) {
      const it = items[p.item]; if (!it) continue;
      const o = buildItem(it, A.surface); o.position.set(p.x, p.y || 0, p.z); o.rotation.y = (p.rot || 0) * Math.PI / 180; o.scale.multiplyScalar(p.s || 1);
      o.userData.prop = p; this.group.add(o); this.props.push(o);
    }
  }
  crowd(spots, R) {
    if (!spots.length) return;
    const body = new THREE.BoxGeometry(0.42, 0.55, 0.3); body.translate(0, 0.28, 0);
    const head = new THREE.SphereGeometry(0.13, 8, 6); head.translate(0, 0.7, 0);
    const g = mergeGeometries([body.toNonIndexed(), head.toNonIndexed()]);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const uni = { uT: { value: 0 }, uAmp: { value: 0.05 } }; this.crowdUni = uni;
    mat.onBeforeCompile = (s) => { Object.assign(s.uniforms, uni); s.vertexShader = 'uniform float uT; uniform float uAmp;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n float ph = float(gl_InstanceID) * 1.731; transformed.y += max(0.0, sin(uT * (6.0 + mod(ph, 3.0)) + ph)) * uAmp * (0.6 + 0.4 * sin(ph));`); };
    const m = new THREE.InstancedMesh(g, mat, spots.length); m.frustumCulled = false;
    const o = new THREE.Object3D(); const col = new THREE.Color();
    const pal = this.A.surface === 'toon' ? [0x2d3a8c, 0xe8e2d0, 0x1d1d1d, 0xd94f2b, 0x3f6e4a, 0xf0b23c] : [0xff7a1a, 0x2f7bff, 0xffffff, 0xffd23f, 0x1a1a1a, 0xff3fa4, 0x22c7a9];
    spots.forEach((s, i) => { o.position.set(s[0], s[1], s[2]); o.rotation.y = s[3]; o.scale.setScalar(0.92 + R() * 0.2); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, col.setHex(pal[(R() * pal.length) | 0]).multiplyScalar(0.75 + R() * 0.3)); });
    this.group.add(m);
  }
  stands(A, R, L, HW) {
    const spots = []; const tierMat = A.venue === 'gym' ? new THREE.MeshLambertMaterial({ color: 0xc89a62 }) : new THREE.MeshStandardMaterial({ color: 0x151a2a, roughness: 0.8 });
    const tiers = A.tiers | 0, len = 2 * L + 13;
    for (const side of [-1, 1]) {
      for (let t = 0; t < tiers; t++) {
        const z = side * (HW + 3.2 + t * 0.9), y = t * 0.55;
        const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.55, 0.9), tierMat); b.position.set(0, y + 0.27, z); this.group.add(b);
        for (let x = -len / 2 + 0.5; x <= len / 2 - 0.5; x += 0.62) if (R() < A.crowd) spots.push([x + (R() - 0.5) * 0.15, y + 0.55, z, side > 0 ? Math.PI : 0]);
      }
      if (A.venue === 'tv') for (let t = 0; t < tiers; t++) {
        const x = side * (L + 6 + t * 0.9), y = t * 0.55, w = 2 * HW + 4;
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, w), tierMat); b.position.set(x, y + 0.27, 0); this.group.add(b);
        for (let z = -w / 2 + 0.5; z <= w / 2 - 0.5; z += 0.62) if (R() < A.crowd) spots.push([x, y + 0.55, z + (R() - 0.5) * 0.15, side > 0 ? -Math.PI / 2 : Math.PI / 2]);
      }
    }
    if (A.venue === 'open') for (let i = 0; i < 160 * A.crowd; i++) { const a = R() * Math.PI * 2, r = Math.max(L, HW) + 3 + R() * 3; spots.push([Math.cos(a) * r * 1.15, 0, Math.sin(a) * r, Math.PI / 2 - a + Math.PI]); }
    this.crowd(spots, R);
  }
  gym(A) {
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xe9ddc6 }), winMat = new THREE.MeshBasicMaterial({ color: 0xfffbf0 });
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(60, 14), wallMat); w.position.set(0, 7, side * 13.5); w.rotation.y = side > 0 ? Math.PI : 0; this.group.add(w);
      for (let i = -5; i <= 5; i++) { const win = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.2), winMat); win.position.set(i * 4.2, 9.2, side * 13.45); win.rotation.y = side > 0 ? Math.PI : 0; this.group.add(win); }
      const e = new THREE.Mesh(new THREE.PlaneGeometry(30, 14), wallMat); e.position.set(side * 16, 7, 0); e.rotation.y = -side * Math.PI / 2; this.group.add(e);
    }
    if (A.banner1) { const b = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.1), new THREE.MeshBasicMaterial({ map: textTexture(A.banner1, '#1d2457', '#ffffff', 2048, 160) })); b.position.set(0, 6.2, -13.4); this.group.add(b); }
    if (A.banner2) { const b = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.1), new THREE.MeshBasicMaterial({ map: textTexture(A.banner2, '#8c1d1d', '#fff3d6', 2048, 160) })); b.position.set(0, 6.2, 13.4); b.rotation.y = Math.PI; this.group.add(b); }
    const shaftMat = new THREE.MeshBasicMaterial({ color: 0xfff1c9, transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (let i = -3; i <= 3; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 16), shaftMat); s.position.set(i * 4.2 + 2, 5, 6); s.rotation.set(0.55, 0, 0.18); this.group.add(s); }
  }
  tv(A, L, HW) {
    if (A.led) {
      const c = document.createElement('canvas'); c.width = 2048; c.height = 64; const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 2048, 0); grd.addColorStop(0, '#ff2d7a'); grd.addColorStop(0.5, '#ff9a1f'); grd.addColorStop(1, '#ff2d7a');
      g.fillStyle = grd; g.fillRect(0, 0, 2048, 64); g.fillStyle = '#fff'; g.font = '900 44px Arial Black, Arial'; g.textBaseline = 'middle';
      for (let x = 0; x < 2048; x += 512) g.fillText(A.led, x + 10, 34);
      const tex = new THREE.CanvasTexture(c); tex.wrapS = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; this.ledTex = tex;
      const lm = new THREE.MeshBasicMaterial({ map: tex });
      for (const side of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(2 * L + 13, 0.7), lm); b.position.set(0, 0.36, side * (HW + 2.4)); b.rotation.y = side > 0 ? Math.PI : 0; this.group.add(b);
        const b2 = new THREE.Mesh(new THREE.PlaneGeometry(2 * HW + 4, 0.7), lm); b2.position.set(side * (L + 5.1), 0.36, 0); b2.rotation.y = -side * Math.PI / 2; this.group.add(b2);
      }
    }
    const cone = new THREE.MeshBasicMaterial({ color: 0x9fc0ff, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (const x of [-6, -2, 2, 6]) for (const z of [-4, 4]) { const m = new THREE.Mesh(new THREE.ConeGeometry(2.4, 14, 16, 1, true), cone); m.position.set(x, 7, z); this.group.add(m); }
  }
  open(A, R) {
    const trunk = new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), leaf = new THREE.MeshLambertMaterial({ color: 0x3f7a3a });
    for (let i = 0; i < 26; i++) {
      const a = R() * Math.PI * 2, r = 22 + R() * 20, h = 3 + R() * 3, t = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, h, 6), trunk); tr.position.y = h / 2; t.add(tr);
      const lf = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 + R(), 0), leaf); lf.position.y = h + 0.6; t.add(lf);
      t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); this.group.add(t);
    }
  }
  update(dt, t, tension = 0.3) {
    if (this.crowdUni) { this.crowdUni.uT.value = t; this.crowdUni.uAmp.value = 0.03 + 0.22 * tension; }
    if (this.ledTex) this.ledTex.offset.x = (t * 0.05) % 1;
  }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); } } });
  }
}
