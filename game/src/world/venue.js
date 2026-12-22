import * as THREE from 'three';
import { courtside, grain, pavilion } from '../../../raid/src/pavilion.js';
import { addVillage } from '../../../raid/src/village.js';
import S from '../engine/engine.js';
import { VENUES } from './venues.js';

const PX = 96, W = 16, H = 13;
function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function court(v) {
  const { halfL: L, halfW, lobby, baulk, bonus } = S.C, HW = halfW + lobby;
  return canvasTexture(W * PX, H * PX, (g, w, h) => {
    const X = (x) => (x + W / 2) * PX, Z = (z) => (z + H / 2) * PX;
    g.fillStyle = '#' + new THREE.Color(v.floor).getHexString();
    g.fillRect(0, 0, w, h);
    g.fillStyle = v.lobby;
    g.fillRect(X(-L), Z(-HW), 2 * L * PX, 2 * HW * PX);
    if (v.open) { g.fillStyle = v.mat[0]; g.fillRect(X(-L), Z(-halfW), 2 * L * PX, 2 * halfW * PX); } else {
      for (let i = 0; i < 13; i++) for (let j = 0; j < 8; j++) { g.fillStyle = v.mat[(i + j) % 2]; g.fillRect(X(-L + i), Z(-halfW + j), PX + 1, PX + 1); }
    }
    if (v.open) grain(g, true);
    if (!v.open) for (const s of [-1, 1]) {
      g.save();
      g.globalAlpha = 0.13; g.fillStyle = v.line; g.font = `italic 900 ${PX * 1.25}px Archivo, Arial`; g.fontStretch = 'extra-condensed'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.translate(X(s * 2), Z(0)); g.rotate(s * Math.PI / 2); g.fillText('KABADDI', 0, 0);
      g.restore();
    }
    // Chalk on clay is never quite straight or quite solid.
    const line = (x0, z0, x1, z1, width) => {
      g.strokeStyle = v.line; g.lineWidth = width; g.lineCap = 'round';
      if (!v.open) { g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); return; }
      const n = Math.hypot(x1 - x0, z1 - z0) * 14;
      for (let i = 0; i < n; i++) {
        const u = i / n, k = Math.sin(i * 12.9 + x0 * 7) * 43758.5, r = k - Math.floor(k);
        g.globalAlpha = 0.45 + 0.5 * r; g.lineWidth = width * (0.8 + 0.5 * r);
        g.beginPath(); g.moveTo(X(x0 + (x1 - x0) * u) + r * 2, Z(z0 + (z1 - z0) * u) + r * 2); g.lineTo(X(x0 + (x1 - x0) * (u + 1 / n)) + r, Z(z0 + (z1 - z0) * (u + 1 / n)) + r); g.stroke();
      }
      g.globalAlpha = 1;
    };
    line(-L, -HW, L, -HW, 6); line(-L, HW, L, HW, 6); line(-L, -HW, -L, HW, 6); line(L, -HW, L, HW, 6);
    line(-L, -halfW, L, -halfW, 5); line(-L, halfW, L, halfW, 5);
    line(0, -HW, 0, HW, 11);
    for (const s of [-1, 1]) { line(s * baulk, -halfW, s * baulk, halfW, 6); line(s * bonus, -halfW, s * bonus, halfW, 5); }
    const fall = g.createRadialGradient(w / 2, h / 2, PX * 3, w / 2, h / 2, PX * 9);
    fall.addColorStop(0, 'rgba(0,0,0,0)'); fall.addColorStop(1, v.open && !v.night ? 'rgba(70,40,10,.12)' : 'rgba(0,0,0,.42)');
    g.fillStyle = fall; g.fillRect(0, 0, w, h);
  });
}

function dome([top, low]) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new THREE.Color(top) }, b: { value: new THREE.Color(low) } },
    vertexShader: 'varying float vY; void main(){ vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 a,b; varying float vY; void main(){ gl_FragColor = vec4(mix(b,a,smoothstep(-.02,.5,vY)),1.);\n#include <colorspace_fragment>\n}',
  });
  const d = new THREE.Mesh(new THREE.SphereGeometry(110, 24, 12), m);
  d.renderOrder = -10;
  return d;
}

const glow = (tint) => canvasTexture(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, tint); r.addColorStop(0.2, tint.replace('1)', '.4)')); r.addColorStop(1, tint.replace('1)', '0)'));
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});
/** Strings of bulbs on poles round the court, for a night at the fair. */
function bulbs(group) {
  const at = [], pole = [];
  const corners = [[-9.3, -7.6], [0, -8.1], [9.3, -7.6], [9.3, 7.6], [0, 8.1], [-9.3, 7.6]];
  corners.forEach(([x, z], i) => {
    pole.push([x, z]);
    const [u, w] = corners[(i + 1) % 6];
    for (let k = 0; k <= 14; k++) { const t = k / 14; at.push(x + (u - x) * t, 5 - 1.1 * 4 * t * (1 - t), z + (w - z) * t); }
  });
  for (const s of [-1, 1]) for (let k = 0; k <= 18; k++) { const t = k / 18; at.push(-9.3 + 18.6 * t, 5 - 0.7 * 4 * t * (1 - t), s * (7.6 - 15.2 * t)); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  group.add(new THREE.Points(g, new THREE.PointsMaterial({ map: glow('rgba(255,205,120,1)'), size: 0.75, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
  const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 5, 6), new THREE.MeshLambertMaterial({ color: 0x3a2a1c }), pole.length);
  pole.forEach(([x, z], i) => m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 2.5, z)));
  group.add(m);
}
function board(text) {
  const t = canvasTexture(2048, 96, (g) => {
    g.fillStyle = '#0B0D11'; g.fillRect(0, 0, 2048, 96);
    for (let i = 0; i < 4; i++) {
      const x = i * 512, warm = i % 2 === 0;
      g.fillStyle = warm ? '#FF7A1A' : '#38C8F5';
      for (let j = 0; j < 3; j++) { const d = x + j * 20; g.beginPath(); g.moveTo(d, 80); g.lineTo(d + 26, 16); g.lineTo(d + 38, 16); g.lineTo(d + 12, 80); g.fill(); }
      g.fillStyle = '#F2F0EC'; g.font = 'italic 900 58px Archivo, Arial'; g.fillText(warm ? text : 'RAID. TOUCH. RUN.', x + 98, 69, 390);
    }
  });
  t.wrapS = THREE.RepeatWrapping; t.repeat.x = -4; t.anisotropy = 4;
  return t;
}

export class Venue {
  constructor(scene, key, pipe) {
    const v = this.v = VENUES[key];
    this.key = key; this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    pipe.setLook(scene, { toneMapping: THREE.ACESFilmicToneMapping, exposure: v.exposure, env: v.open ? 0.22 : 0.3, vignette: true });
    scene.background = null;
    scene.fog = new THREE.Fog(...v.fog);
    this.group.add(dome(v.sky), new THREE.HemisphereLight(...v.hemi));
    const [color, power, at] = v.sun, sun = this.sun = new THREE.DirectionalLight(color, power);
    sun.position.set(...at);
    const size = pipe.shadowSize();
    if (size) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(size, size);
      Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 7, bottom: -7, near: 2, far: 26 });
      sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
    }
    const rim = new THREE.DirectionalLight(v.open && !v.night ? 0xbfd8ff : 0x9cc2ff, v.open && !v.night ? 0.8 : 1.7);
    rim.position.set(-at[0], 6, -10);
    this.group.add(sun, sun.target, rim);
    const map = court(v);
    map.anisotropy = 8;
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map, roughness: v.open ? 1 : 0.62 }));
    mat.rotation.x = -Math.PI / 2; mat.position.y = 0.004; mat.receiveShadow = !!size;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshLambertMaterial({ color: v.floor }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.01;
    this.group.add(mat, floor);
    if (v.open) { addVillage(this.group); courtside(this, v.crowd * pipe.crowd); if (v.night) bulbs(this.group); } else {
      pavilion(this, v.crowd * pipe.crowd, v.tiers, v.board);
      const old = this.ledTex, next = this.ledTex = board(v.board);
      this.group.traverse((o) => { if (o.material?.map === old) o.material.map = next; });
      old.dispose();
    }
    if (v.beams) {
      const m = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.045, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
      this.beams = [-1, 1].flatMap((x) => [-1, 1].map((z) => {
        const b = new THREE.Mesh(new THREE.ConeGeometry(1.7, 12, 20, 1, true).translate(0, -6, 0), m);
        b.position.set(x * 7, 10.5, z * 6);
        this.group.add(b);
        return b;
      }));
    }
  }
  update(time, noise) {
    if (this.crowdUni) { this.crowdUni.uT.value = time; this.crowdUni.uAmp.value = 0.03 + 0.24 * noise; }
    if (this.ledTex) this.ledTex.offset.x = (time * 0.03) % 1;
    this.beams?.forEach((b, i) => { b.rotation.set(0.42 * Math.sin(time * 0.5 + i * 1.7), 0, 0.42 * Math.cos(time * 0.43 + i * 2.1)); });
  }
  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); o.shadow?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); if (o.isInstancedMesh) o.dispose(); });
  }
}
