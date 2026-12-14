// Court + venue, one look per style. The background registers its materials so
// the Haikyuu-style "hyperfocus" can fade the venue while players stay lit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const COURT = { halfL: 6.5, halfW: 5, lobby: 1, baulk: 3.75, bonus: 4.75 };

export const STYLES = {
  spike: {
    name: 'Spike', tag: 'Anime gym · ink outlines · big callouts',
    bg: 0xf3e2c4, fog: [0xf3e2c4, 26, 70], mat: '#e8673a', mat2: '#d9542c', lobby: '#f2c48d', line: '#fff7e8',
    hemi: [0xfff3e0, 0x8a6a50, 1.35], sun: [0xffffff, 1.4], amb: 0,
  },
  prime: {
    name: 'Prime Time', tag: 'TV arena · broadcast graphics',
    bg: 0x05070f, fog: [0x05070f, 30, 90], mat: '#1f4fd6', mat2: '#1a45bf', lobby: '#f08a24', line: '#ffffff',
    hemi: [0xbfd4ff, 0x20242e, 1.0], sun: [0xffffff, 2.2], amb: 0,
  },
  neon: {
    name: 'Neon', tag: 'Fast, minimal, glowing lines',
    bg: 0x07040f, fog: [0x07040f, 20, 55], mat: '#0d0b1d', mat2: '#120f27', lobby: '#1b0f2c', line: '#3ff5ff',
    hemi: [0x9a8cff, 0x120a20, 1.4], sun: [0xffffff, 1.0], amb: 0,
  },
  pro: {
    name: 'Pro', tag: 'Real arena · filmic light · shadows',
    bg: 0x090b11, fog: [0x090b11, 22, 64], mat: '#1f6a62', mat2: '#1d655d', lobby: '#2b2f3a', line: '#fff6ea',
    hemi: [0xc9d6ff, 0x2b1d14, 0.3], sun: [0xfff0da, 3.0], amb: 0, pbr: true,
    look: { toneMapping: THREE.ACESFilmicToneMapping, exposure: 1.0, env: 0.28, vignette: true },
  },
};

function courtTexture(st) {
  const PX = 100, W = 15, H = 13;
  const c = document.createElement('canvas'); c.width = W * PX; c.height = H * PX; const g = c.getContext('2d');
  const X = (x) => (x + W / 2) * PX, Z = (z) => (z + H / 2) * PX;
  g.fillStyle = st.lobby; g.fillRect(X(-6.5), Z(-6), 13 * PX, 12 * PX);
  // mat with subtle tile pattern
  for (let i = -6.5; i < 6.5; i += 1) for (let j = -5; j < 5; j += 1) { g.fillStyle = ((i + j + 20) | 0) % 2 ? st.mat : st.mat2; g.fillRect(X(i), Z(j), PX + 1, PX + 1); }
  const glow = st === STYLES.neon;
  const line = (x0, z0, x1, z1, w = 5, col = st.line) => {
    g.strokeStyle = col; g.lineWidth = w; if (glow) { g.shadowColor = col; g.shadowBlur = 18; }
    g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); g.shadowBlur = 0;
  };
  // boundary + lobbies
  line(-6.5, -6, 6.5, -6); line(-6.5, 6, 6.5, 6); line(-6.5, -6, -6.5, 6); line(6.5, -6, 6.5, 6);
  line(-6.5, -5, 6.5, -5, 4); line(-6.5, 5, 6.5, 5, 4);
  // midline: thick
  line(0, -6, 0, 6, 12, glow ? '#ff3fd2' : st.line);
  for (const s of [-1, 1]) {
    line(s * COURT.baulk, -5, s * COURT.baulk, 5, 5);
    line(s * COURT.bonus, -5, s * COURT.bonus, 5, 4, glow ? '#ffe14d' : st.line);
  }
  // centre logo text on each half
  g.save(); g.globalAlpha = glow ? 0.25 : 0.16; g.fillStyle = st.line; g.font = '900 110px Arial Black, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.translate(X(-1.9), Z(0)); g.rotate(-Math.PI / 2); g.fillText('KABADDI', 0, 0); g.restore();
  g.save(); g.globalAlpha = glow ? 0.25 : 0.16; g.fillStyle = st.line; g.font = '900 110px Arial Black, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.translate(X(1.9), Z(0)); g.rotate(Math.PI / 2); g.fillText('KABADDI', 0, 0); g.restore();
  if (st.pbr) {
    // baked falloff: the rig lights the centre of the mat harder than its edges
    const v = g.createRadialGradient(X(0), Z(0), 2 * PX, X(0), Z(0), 8.5 * PX);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.38)'); g.fillStyle = v; g.fillRect(0, 0, c.width, c.height);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// Greyscale noise used as a roughness map so the mat catches light unevenly, like vinyl.
function noiseTexture(size = 256, lo = 150, hi = 215) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); const d = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = lo + Math.random() * (hi - lo); d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0); g.globalAlpha = 0.5; g.drawImage(c, 0, 0, size / 4, size / 4, 0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// Baked light pool for the floor around the court: bright under the rig, falling off into the stands.
function lightPoolTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.35, '#b9b2a8'); grd.addColorStop(0.7, '#3a3836'); grd.addColorStop(1, '#141414');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Static meshes that share a material become one draw call.
function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  for (const o of group.children) if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.userData.dynamic) {
    if (!byMat.has(o.material)) byMat.set(o.material, []); byMat.get(o.material).push(o);
  }
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue;
    const geos = list.map((o) => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrixWorld); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; });
    const merged = mergeGeometries(geos); if (!merged) continue;
    const m = new THREE.Mesh(merged, mat); m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; m.renderOrder = list[0].renderOrder;
    m.matrixAutoUpdate = false;
    for (const o of list) { group.remove(o); o.geometry.dispose(); }
    for (const g of geos) g.dispose();
    group.add(m);
  }
  for (const o of group.children) { o.matrixAutoUpdate = false; o.updateMatrix(); }
}

function woodTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    const l = 62 + Math.random() * 8; g.fillStyle = `hsl(32,52%,${l}%)`; g.fillRect(0, i * 32, 512, 32);
    g.fillStyle = 'rgba(90,50,20,.18)'; g.fillRect(0, i * 32, 512, 2);
    g.fillRect(((i * 197) % 512), i * 32, 2, 32);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function textTexture(text, bg, fg, w = 1024, h = 128, font = '900 84px Arial Black, Arial') {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Arena {
  // pipe (optional): the render pipeline from render.js, for tone mapping, environment light and shadows.
  constructor(scene, styleKey, pipe = null) {
    this.scene = scene; this.group = new THREE.Group(); scene.add(this.group);
    const st = STYLES[styleKey]; this.st = st; this.style = styleKey; this.pipe = pipe;
    this.density = pipe ? pipe.crowd : 1;
    if (pipe) pipe.setLook(scene, st.look);
    this.fadeMats = []; // [material, baseColor]
    scene.background = new THREE.Color(st.bg);
    this.bgBase = new THREE.Color(st.bg);
    scene.fog = new THREE.Fog(st.fog[0], st.fog[1], st.fog[2]);
    const hemi = new THREE.HemisphereLight(st.hemi[0], st.hemi[1], st.hemi[2]); this.group.add(hemi);
    const sun = new THREE.DirectionalLight(st.sun[0], st.sun[1]); sun.position.set(-4, 12, 6); this.group.add(sun);
    const shadow = pipe && st.pbr ? pipe.shadowSize() : 0;
    if (shadow) {
      sun.castShadow = true; sun.shadow.mapSize.set(shadow, shadow);
      Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 8, bottom: -8, near: 2, far: 30 });
      sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    }
    if (styleKey === 'pro') { const rim = new THREE.DirectionalLight(0x9cc2ff, 2.2); rim.position.set(5, 6, -10); this.group.add(rim); }
    if (styleKey === 'prime') { const s2 = new THREE.DirectionalLight(0x9fb8ff, 0.8); s2.position.set(6, 8, -8); this.group.add(s2); }
    // court
    const courtMat = st.pbr
      ? new THREE.MeshStandardMaterial({ map: courtTexture(st), roughness: 1, roughnessMap: noiseTexture(256, 95, 150), metalness: 0 })
      : new THREE.MeshBasicMaterial({ map: courtTexture(st) });
    if (st.pbr) courtMat.roughnessMap.repeat.set(6, 6);
    const court = new THREE.Mesh(new THREE.PlaneGeometry(15, 13), courtMat);
    court.rotation.x = -Math.PI / 2; court.position.y = 0.002; court.receiveShadow = !!shadow; this.group.add(court);
    // surround floor
    let floorMat;
    if (styleKey === 'spike') floorMat = new THREE.MeshLambertMaterial({ map: woodTexture() });
    else if (styleKey === 'prime') floorMat = new THREE.MeshStandardMaterial({ color: 0x0b0f1c, roughness: 0.35, metalness: 0.3 });
    else if (styleKey === 'pro') floorMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.4, metalness: 0, lightMap: lightPoolTexture(), lightMapIntensity: 0.9 });
    else floorMat = new THREE.MeshBasicMaterial({ color: 0x07040f });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = !!shadow; this.group.add(floor);
    this.reg(floorMat);
    if (styleKey === 'neon') this.neonGrid(); else this.stands(styleKey);
    if (styleKey === 'spike') this.gym();
    if (styleKey === 'prime' || styleKey === 'pro') this.tvArena(styleKey);
    if (styleKey === 'pro') this.lightRig();
    mergeStatic(this.group);
  }
  reg(m) { if (m.color) this.fadeMats.push([m, m.color.clone()]); }
  setFocus(f, col) {
    // f: 0 normal, 1 full hyperfocus. Background drifts to a flat tone.
    const fc = col || this.focusColor || new THREE.Color(this.style === 'spike' ? 0xffffff : 0x000000);
    for (const [m, base] of this.fadeMats) m.color.copy(base).lerp(fc, f);
    this.scene.background.copy(this.bgBase).lerp(fc, f);
    this.scene.fog.color.copy(this.bgBase).lerp(fc, f);
    if (this.crowdMat) this.crowdMat.userData.focus = f;
  }
  crowd(spots, ttl) {
    // spots: array of [x,y,z,yaw]
    const body = new THREE.BoxGeometry(0.42, 0.55, 0.3); body.translate(0, 0.28, 0);
    const head = new THREE.SphereGeometry(0.13, 6, 4); head.translate(0, 0.7, 0);
    const g = mergeGeometries([body.toNonIndexed(), head.toNonIndexed()]);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const uni = { uT: { value: 0 }, uAmp: { value: 0.05 } };
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uni);
      s.vertexShader = 'uniform float uT; uniform float uAmp;\n' + s.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>\n float ph = float(gl_InstanceID) * 1.731; transformed.y += max(0.0, sin(uT * (6.0 + mod(ph, 3.0)) + ph)) * uAmp * (0.6 + 0.4 * sin(ph));`);
    };
    this.crowdUni = uni; this.crowdMat = mat;
    const m = new THREE.InstancedMesh(g, mat, spots.length); m.frustumCulled = false;
    const o = new THREE.Object3D(); const col = new THREE.Color();
    const pal = this.style === 'spike' ? [0x2d3a8c, 0xe8e2d0, 0x1d1d1d, 0xd94f2b, 0x3f6e4a, 0xf0b23c] : this.style === 'pro' ? [0x2a3550, 0x5a1f1f, 0xb9b4a8, 0x1c1c1c, 0x7a4f26, 0xb8561f, 0x24443a, 0x3a3a46] : [0xff7a1a, 0x2f7bff, 0xffffff, 0xffd23f, 0x1a1a1a, 0xff3fa4, 0x22c7a9];
    spots.forEach((s, i) => {
      o.position.set(s[0], s[1], s[2]); o.rotation.y = s[3]; o.scale.setScalar(0.92 + Math.random() * 0.2); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, col.setHex(pal[(Math.random() * pal.length) | 0]).multiplyScalar(0.75 + Math.random() * 0.3));
    });
    this.group.add(m); this.reg(mat);
  }
  stands(styleKey) {
    const spots = []; const tierMat = styleKey === 'spike' ? new THREE.MeshLambertMaterial({ color: 0xc89a62 }) : new THREE.MeshStandardMaterial({ color: 0x151a2a, roughness: 0.8 });
    this.reg(tierMat);
    const tiers = styleKey === 'spike' ? 4 : 9;
    const ends = styleKey === 'prime' || styleKey === 'pro';
    for (const side of [-1, 1]) {
      // long sides (z)
      for (let t = 0; t < tiers; t++) {
        const z = side * (9.2 + t * 0.9), y = t * 0.55;
        const b = new THREE.Mesh(new THREE.BoxGeometry(26, 0.55, 0.9), tierMat); b.position.set(0, y + 0.27, z); this.group.add(b);
        for (let x = -12.5; x <= 12.5; x += 0.62) if (Math.random() < (styleKey === 'spike' ? 0.55 : 0.92) * this.density) spots.push([x + (Math.random() - 0.5) * 0.15, y + 0.55, z, side > 0 ? Math.PI : 0]);
      }
      if (ends) for (let t = 0; t < tiers; t++) {
        // end stands (x) only behind the far ends
        const x = side * (12.5 + t * 0.9), y = t * 0.55;
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 16), tierMat); b.position.set(x, y + 0.27, 0); this.group.add(b);
        for (let z = -7.5; z <= 7.5; z += 0.62) if (Math.random() < 0.9 * this.density) spots.push([x, y + 0.55, z + (Math.random() - 0.5) * 0.15, side > 0 ? -Math.PI / 2 : Math.PI / 2]);
      }
    }
    this.crowd(spots);
  }
  gym() {
    // pale walls, high windows of light, banners and a scoreboard: a school gym
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xe9ddc6 }); this.reg(wallMat);
    const winMat = new THREE.MeshBasicMaterial({ color: 0xfffbf0 }); this.reg(winMat);
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(60, 14), wallMat); w.position.set(0, 7, side * 13.5); w.rotation.y = side > 0 ? Math.PI : 0; this.group.add(w);
      for (let i = -5; i <= 5; i++) { const win = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.2), winMat); win.position.set(i * 4.2, 9.2, side * 13.45); win.rotation.y = side > 0 ? Math.PI : 0; this.group.add(win); }
      const e = new THREE.Mesh(new THREE.PlaneGeometry(30, 14), wallMat); e.position.set(side * 16, 7, 0); e.rotation.y = -side * Math.PI / 2; this.group.add(e);
    }
    const bannerTex = textTexture('限界突破  ·  BREAK YOUR LIMIT', '#1d2457', '#ffffff', 2048, 160, '900 110px Arial Black, Arial');
    const bm = new THREE.MeshBasicMaterial({ map: bannerTex }); this.reg(bm);
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.1), bm); ban.position.set(0, 6.2, -13.4); this.group.add(ban);
    const bm2 = new THREE.MeshBasicMaterial({ map: textTexture('一球入魂  ·  ONE RAID, ONE SOUL', '#8c1d1d', '#fff3d6', 2048, 160, '900 100px Arial Black, Arial') }); this.reg(bm2);
    const ban2 = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.1), bm2); ban2.position.set(0, 6.2, 13.4); ban2.rotation.y = Math.PI; this.group.add(ban2);
    // warm sun shafts (cheap additive planes)
    const shaftMat = new THREE.MeshBasicMaterial({ color: 0xfff1c9, transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (let i = -3; i <= 3; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 16), shaftMat); s.position.set(i * 4.2 + 2, 5, 6); s.rotation.set(0.55, 0, 0.18); this.group.add(s); }
  }
  lightRig() {
    // Overhead light panels with a soft additive halo each: the look of bloom without a post pass.
    const geo = new THREE.BoxGeometry(1.6, 0.12, 0.7);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1dd).multiplyScalar(4), fog: false });
    const spots = []; for (const z of [-5.5, 5.5]) for (let x = -7.5; x <= 7.5; x += 2.5) spots.push([x, 11, z]);
    const m = new THREE.InstancedMesh(geo, mat, spots.length); const o = new THREE.Object3D();
    spots.forEach((p, i) => { o.position.set(...p); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    const hc = document.createElement('canvas'); hc.width = hc.height = 64; const hg = hc.getContext('2d');
    const grd = hg.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, 'rgba(255,240,215,0.9)'); grd.addColorStop(0.25, 'rgba(255,225,190,0.35)'); grd.addColorStop(1, 'rgba(255,220,180,0)');
    hg.fillStyle = grd; hg.fillRect(0, 0, 64, 64);
    const pts = new THREE.BufferGeometry(); pts.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap((p) => [p[0], p[1] - 0.15, p[2]]), 3));
    const halos = new THREE.Points(pts, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(hc), size: 4.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    this.group.add(halos);
    const truss = new THREE.Mesh(new THREE.BoxGeometry(20, 0.25, 0.25), new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.6, metalness: 0.6 }));
    for (const z of [-5.5, 5.5]) { const t = truss.clone(); t.position.set(0, 11.2, z); this.group.add(t); }
    this.group.add(m);
  }
  tvArena(styleKey) {
    // LED ribbon boards around the court + roof truss lights
    const c = document.createElement('canvas'); c.width = 2048; c.height = 64; const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 2048, 0); grd.addColorStop(0, '#ff2d7a'); grd.addColorStop(0.5, '#ff9a1f'); grd.addColorStop(1, '#ff2d7a');
    const pro = styleKey === 'pro';
    g.fillStyle = pro ? '#0b0d14' : grd; g.fillRect(0, 0, 2048, 64); g.fillStyle = pro ? '#ff8a33' : '#fff'; g.font = '900 40px Arial Black, Arial'; g.textBaseline = 'middle';
    const msg = '★ RAID   ★ TACKLE   ★ DO OR DIE   ', step = Math.ceil(g.measureText(msg).width);
    for (let x = 0; x < 2048; x += step) g.fillText(msg, x, 34);
    const tex = new THREE.CanvasTexture(c); tex.wrapS = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; this.ledTex = tex;
    const lm = new THREE.MeshBasicMaterial({ map: tex }); if (pro) lm.color.setScalar(1.6); this.reg(lm);
    for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.7), lm); b.position.set(0, 0.36, side * 8.4); b.rotation.y = side > 0 ? Math.PI : 0; this.group.add(b);
      const b2 = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.7), lm); b2.position.set(side * 11.6, 0.36, 0); b2.rotation.y = -side * Math.PI / 2; this.group.add(b2);
    }
    if (styleKey === 'pro') return;
    const cone = new THREE.MeshBasicMaterial({ color: 0x9fc0ff, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (const x of [-6, -2, 2, 6]) for (const z of [-4, 4]) { const m = new THREE.Mesh(new THREE.ConeGeometry(2.4, 14, 16, 1, true), cone); m.position.set(x, 7, z); this.group.add(m); }
  }
  neonGrid() {
    const g = new THREE.GridHelper(80, 80, 0x3a1f6b, 0x1c1038); g.position.y = 0.001; this.group.add(g);
    const pm = new THREE.MeshBasicMaterial({ color: 0x3ff5ff });
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(15, 0.05, 0.05), pm); p.position.set(0, 0.03, side * 6.02); this.group.add(p);
    }
    // a ring of light-dot spectators
    const spots = []; for (let i = 0; i < 360; i++) { const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 6; spots.push([Math.cos(a) * r * 1.2, Math.random() * 3, Math.sin(a) * r, -a]); }
    this.crowd(spots);
    this.focusColor = new THREE.Color(0x000000);
  }
  update(dt, t, tension) {
    if (this.crowdUni) { this.crowdUni.uT.value = t; this.crowdUni.uAmp.value = 0.03 + 0.22 * tension; }
    if (this.ledTex) this.ledTex.offset.x = (t * 0.05) % 1;
  }
  dispose() {
    this.scene.remove(this.group); this.scene.environment = null;
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  }
}
