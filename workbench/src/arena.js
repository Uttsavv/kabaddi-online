// Data-driven court + venue. Same look as the game's arena.js, but every
// colour, size, banner and prop comes from an arena entry in the game data.
import * as THREE from 'three';
import { seatFans, pavilion, grain, courtside } from '../../raid/src/pavilion.js';
import { addVillage } from '../../raid/src/village.js';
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
  if(A.venue==='open'||A.venue==='tv')grain(g,A.venue==='open');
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
    // Where the editor camera may go: inside the walls, above the stands (they rise by
    // slope from radius r0, x stretched by sx), and the roof height it cuts away above.
    this.bounds = {
      tv: { rx: 19, rz: 17, ymax: 28, roof: 7.6, stands: { r0: 10.6, slope: 0.62, sx: 1.18 } },
      gym: { rx: 15, rz: 12.5, ymax: 13, stands: { r0: 9, slope: 0.61, sx: 100 } },
      neon: { rx: 15.5, rz: 13, ymax: 28, stands: { r0: 13, slope: 0.8, sx: 1.2 } },
    }[A.venue] || { rx: 30, rz: 26, ymax: 30 };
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
    } else if (A.venue !== 'tv' && A.venue !== 'open') this.stands(A, R, L, HW);
    if (A.venue === 'gym') this.gym(A);
    if (A.venue === 'tv') pavilion(this,A.crowd,A.tiers,A.led || 'RAID LEAGUE');
    if (A.venue === 'open') { addVillage(this.group); courtside(this, A.crowd); }
    // props
    this.props = [];
    for (const p of A.props || []) {
      const it = items[p.item]; if (!it) continue;
      const o = buildItem(it, A.surface); o.position.set(p.x, p.y || 0, p.z); o.rotation.y = (p.rot || 0) * Math.PI / 180; o.scale.multiplyScalar(p.s || 1);
      o.userData.prop = p; this.group.add(o); this.props.push(o);
    }
  }
  crowd(spots) { seatFans(this,spots); }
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
  update(dt, t, tension = 0.3) {
    if (this.crowdUni) { this.crowdUni.uT.value = t; this.crowdUni.uAmp.value = 0.03 + 0.22 * tension; }
    if (this.ledTex) this.ledTex.offset.x = (t * 0.05) % 1;
  }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if(o.isInstancedMesh) o.dispose(); if(o.shadow) o.shadow.dispose(); if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); } } });
  }
}
