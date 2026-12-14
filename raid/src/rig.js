// Instanced procedural athletes. Every body part of every player is one
// InstancedMesh, so 14 players cost ~12 draw calls (x2 with ink outlines).
// Limbs are solved with 2-bone IK, so the game can put hands and feet exactly
// where they belong: on a partner's hand in a chain, on the raider's ankle,
// on the mat at the midline.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const FIELDS = ['x', 'z', 'yaw', 'crouch', 'lean', 'pitch', 'lift', 'phase', 'stride', 'gdir',
  'hl', 'hlx', 'hly', 'hlz', 'hr', 'hrx', 'hry', 'hrz', 'fk', 'fkx', 'fky', 'fkz', 'sit', 'roll', 'head'];
export const NA = FIELDS.length;
export function newAnim() { const a = {}; for (const f of FIELDS) a[f] = 0; return a; }
export function packAnim(a, arr, off) { for (let i = 0; i < NA; i++) arr[off + i] = a[FIELDS[i]]; }
export function unpackAnim(arr, off, a) { for (let i = 0; i < NA; i++) a[FIELDS[i]] = arr[off + i]; }

const THIGH = 0.46, SHIN = 0.45, ANK = 0.07, TORSO = 0.5, UARM = 0.29, FARM = 0.34, HEADR = 0.112;
export const HIP_H = THIGH + SHIN + ANK;

// ---------- small vector helpers (no allocation in the hot path) ----------
const V = () => new THREE.Vector3();
const _FM = new THREE.Matrix4(), _FT = new THREE.Matrix4().makeTranslation(0, 0.005, 0.112 * 0.93);
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V();

function ik(A, T, l1, l2, pole, outMid, outEnd) {
  _a.subVectors(T, A); let d = _a.length();
  const max = l1 + l2 - 1e-3, min = Math.abs(l1 - l2) + 1e-3;
  if (d < 1e-5) { _a.set(0, -1, 0); d = min; }
  _a.divideScalar(d); d = Math.min(max, Math.max(min, d));
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a));
  if (_b.lengthSq() < 1e-6) _b.set(0, 0, 1).addScaledVector(_a, -_a.z);
  _b.normalize();
  outMid.copy(A).addScaledVector(_a, a).addScaledVector(_b, h);
  outEnd.copy(A).addScaledVector(_a, d);
}

// segment matrix: geometry is built along +Y from 0..len
function segMat(A, B, fwd, len, sx, sz, out) {
  _y.subVectors(B, A); const l = _y.length() || 1e-4; _y.divideScalar(l);
  _z.copy(fwd).addScaledVector(_y, -fwd.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _z.normalize(); _x.crossVectors(_y, _z);
  out.makeBasis(_x.multiplyScalar(sx), _y.multiplyScalar(l / len), _z.multiplyScalar(sz)).setPosition(A);
  return out;
}

function limbGeo(r0, r1, len) {
  const g = new THREE.CylinderGeometry(r1, r0, len, 9, 1, true); g.translate(0, len / 2, 0);
  const s0 = new THREE.SphereGeometry(r0, 9, 6); const s1 = new THREE.SphereGeometry(r1, 9, 6); s1.translate(0, len, 0);
  return mergeGeometries([g.toNonIndexed(), s0.toNonIndexed(), s1.toNonIndexed()]);
}

function hairGeo(style) {
  const parts = [];
  const cap = new THREE.SphereGeometry(HEADR * 1.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55); cap.translate(0, 0.012, -0.008);
  parts.push(cap.toNonIndexed());
  if (style === 'spike') {
    // anime spikes: a crown of cones swept back
    const n = 9;
    for (let i = 0; i < n; i++) {
      const c = new THREE.ConeGeometry(0.045, 0.16, 5); c.translate(0, 0.08, 0);
      const ang = (i / n) * Math.PI * 2;
      const tilt = 0.9 + 0.25 * Math.sin(i * 2.3);
      c.rotateX(-tilt); c.rotateY(ang); c.translate(Math.sin(ang) * 0.03, HEADR * 0.75, Math.cos(ang) * 0.03 - 0.02);
      parts.push(c.toNonIndexed());
    }
    const fr = new THREE.ConeGeometry(0.05, 0.13, 5); fr.rotateX(1.9); fr.translate(0, 0.08, 0.1); parts.push(fr.toNonIndexed());
  }
  return mergeGeometries(parts);
}

function faceTex(style) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 64);
  if (style === 'spike') {
    for (const sx of [38, 90]) {
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(sx, 34, 13, 15, 0, 0, 7); g.fill();
      g.fillStyle = '#1a1020'; g.beginPath(); g.ellipse(sx + (sx < 64 ? 2 : -2), 36, 8, 12, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(sx + (sx < 64 ? 5 : 1), 30, 3.2, 0, 7); g.fill();
      g.strokeStyle = '#120a10'; g.lineWidth = 6; g.beginPath(); g.moveTo(sx - 16, sx < 64 ? 12 : 18); g.lineTo(sx + 16, sx < 64 ? 18 : 12); g.stroke();
    }
  } else {
    g.fillStyle = '#140c0c';
    for (const sx of [42, 86]) { g.beginPath(); g.ellipse(sx, 34, 6, 7, 0, 0, 7); g.fill(); g.fillRect(sx - 12, 16, 24, 5); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function numberAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 72px Arial Black, Arial, sans-serif';
  for (let i = 0; i < 100; i++) {
    const x = (i % 10) * 102.4 + 51.2, y = Math.floor(i / 10) * 102.4 + 54;
    g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(String(i), x, y);
    g.fillStyle = '#fff'; g.fillText(String(i), x, y);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function toonGradient(steps) {
  const d = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => { d.set([v, v, v, 255], i * 4); });
  const t = new THREE.DataTexture(d, steps.length, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}

function outlineMat(color, w, useInst) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normal * ${w.toFixed(4)};`);
  };
  if (useInst) m.vertexColors = false;
  return m;
}

export function makeMaterial(style, opts = {}) {
  if (style === 'spike') return new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient([90, 175, 255]), ...opts });
  if (style === 'neon') return new THREE.MeshLambertMaterial({ color: 0xffffff, ...opts });
  return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.02, ...opts });
}

// ---------------------------------------------------------------------------
export class Crowd {
  // 14 athletes
  constructor(scene, style, players) {
    this.scene = scene; this.style = style; this.players = players; const N = players.length; this.N = N;
    const parts = {
      torso: (() => { const g = new THREE.CylinderGeometry(0.235, 0.165, TORSO, 12, 1); g.translate(0, TORSO / 2, 0); g.scale(1, 1, 0.62); return g; })(),
      shorts: (() => { const g = new THREE.CylinderGeometry(0.175, 0.2, 0.3, 12, 1); g.translate(0, -0.12, 0); g.scale(1, 1, 0.78); return g; })(),
      head: (() => { const g = new THREE.SphereGeometry(HEADR, 14, 10); g.scale(0.92, 1.08, 1); return g; })(),
      neck: new THREE.CylinderGeometry(0.05, 0.06, 0.14, 8).translate(0, 0.07, 0),
      hair: hairGeo(style),
      uarm: limbGeo(0.072, 0.056, UARM),
      farm: limbGeo(0.055, 0.045, FARM),
      thigh: limbGeo(0.105, 0.072, THIGH),
      shin: limbGeo(0.07, 0.05, SHIN),
      foot: (() => { const g = new THREE.BoxGeometry(0.1, 0.07, 0.25); g.translate(0, -0.035, 0.07); return g; })(),
    };
    const count = { torso: N, shorts: N, head: N, neck: N, hair: N, uarm: 2 * N, farm: 2 * N, thigh: 2 * N, shin: 2 * N, foot: 2 * N };
    this.meshes = {}; this.outlines = [];
    const ow = style === 'spike' ? 0.016 : style === 'neon' ? 0.02 : 0;
    for (const k in parts) {
      const mat = makeMaterial(style);
      const m = new THREE.InstancedMesh(parts[k], mat, count[k]);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false;
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      scene.add(m); this.meshes[k] = m;
      if (ow > 0) {
        const o = new THREE.InstancedMesh(parts[k], outlineMat(style === 'neon' ? 0xffffff : 0x0a0710, ow), count[k]);
        o.instanceMatrix = m.instanceMatrix; o.frustumCulled = false;
        if (style === 'neon') { o.material = new THREE.MeshBasicMaterial({ side: THREE.BackSide }); o.material.onBeforeCompile = outlineMat(0, ow).onBeforeCompile; o.setColorAt(0, new THREE.Color()); }
        scene.add(o); this.outlines.push(o); this.meshes[k + '_o'] = o;
      }
    }
    // face + back number decals
    const fgeo = new THREE.PlaneGeometry(0.15, 0.075);
    this.face = new THREE.InstancedMesh(fgeo, new THREE.MeshBasicMaterial({ map: faceTex(style), transparent: true, depthWrite: false, alphaTest: 0.1 }), N);
    this.face.frustumCulled = false; scene.add(this.face);
    const atlas = numberAtlas();
    const ngeo = new THREE.PlaneGeometry(0.2, 0.2);
    const cells = new Float32Array(N * 2);
    players.forEach((p, i) => { const n = p.num % 100; cells[i * 2] = n % 10; cells[i * 2 + 1] = 9 - Math.floor(n / 10); });
    ngeo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2));
    this.nums = new THREE.InstancedMesh(ngeo, new THREE.ShaderMaterial({
      uniforms: { map: { value: atlas } }, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec2 aCell; varying vec2 vUv; void main(){ vUv=(uv+aCell)/10.0; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ vec4 c=texture2D(map,vUv); if(c.a<0.2) discard; gl_FragColor=c; }',
    }), N);
    this.nums.frustumCulled = false; scene.add(this.nums);
    this.applyColors();
    this.J = {}; for (const k of ['hip', 'hipL', 'hipR', 'neck', 'shL', 'shR', 'head', 'kneeL', 'kneeR', 'ankL', 'ankR', 'elL', 'elR', 'wrL', 'wrR', 'fwd', 'up', 'right', 'tUp', 'tmp']) this.J[k] = V();
  }
  applyColors() {
    const col = new THREE.Color();
    const neon = this.style === 'neon';
    this.players.forEach((p, i) => {
      const team = new THREE.Color(p.teamColor), alt = new THREE.Color(p.teamAlt);
      const skin = new THREE.Color().setHSL(0.07, 0.45, 0.22 + 0.22 * p.skinTone);
      const hair = new THREE.Color(0x15100e);
      const set = (k, c, j = i) => this.meshes[k].setColorAt(j, c);
      if (neon) {
        const body = team.clone().multiplyScalar(0.28); const sk = new THREE.Color(0x1d1f2c);
        set('torso', body); set('shorts', sk); set('head', sk); set('neck', sk); set('hair', team.clone().multiplyScalar(0.6));
        for (const k of ['uarm', 'farm', 'thigh', 'shin', 'foot']) { set(k, sk, i * 2); set(k, sk, i * 2 + 1); }
        for (const k in this.meshes) if (k.endsWith('_o')) { const m = this.meshes[k]; const n = m.count / this.N; for (let s = 0; s < n; s++) m.setColorAt(i * n + s, team); }
      } else {
        set('torso', team); set('shorts', alt); set('head', skin); set('neck', skin); set('hair', hair);
        for (const k of ['uarm', 'farm', 'thigh', 'shin']) { set(k, skin, i * 2); set(k, skin, i * 2 + 1); }
        col.set(p.team === 0 ? 0xf5f5f5 : 0x222222);
        set('foot', col, i * 2); set('foot', col, i * 2 + 1);
      }
    });
    for (const k in this.meshes) if (this.meshes[k].instanceColor) this.meshes[k].instanceColor.needsUpdate = true;
  }
  dispose() {
    for (const k in this.meshes) { const m = this.meshes[k]; this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    for (const m of [this.face, this.nums]) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
  }

  // Solve one player's skeleton from its anim record and write instance matrices.
  pose(i, a) {
    const J = this.J; const M = this.meshes;
    const f = J.fwd.set(Math.cos(a.yaw), 0, Math.sin(a.yaw));
    const up = J.up.set(0, 1, 0);
    const r = J.right.set(-f.z, 0, f.x);
    const c = a.crouch, sit = a.sit;
    // body pitch/roll pivot around the hip
    const hipY = sit ? 0.47 : HIP_H * (1 - 0.3 * c) + a.lift;
    const P = (u, v, w, out) => {
      // local (forward u, up v, right w) relative to hip, apply pitch around right axis then roll
      const cp = Math.cos(a.pitch), sp = Math.sin(a.pitch);
      let uu = u * cp + v * sp, vv = -u * sp + v * cp;
      const cr = Math.cos(a.roll), sr = Math.sin(a.roll);
      const ww = w * cr - vv * sr; vv = w * sr + vv * cr;
      return out.set(a.x, hipY, a.z).addScaledVector(f, uu).addScaledVector(up, vv).addScaledVector(r, ww);
    };
    const lean = a.lean + c * 0.62 + (sit ? -0.12 : 0);
    const tu = Math.sin(lean), tv = Math.cos(lean);
    P(0, 0, 0, J.hip);
    P(tu * TORSO, tv * TORSO, 0, J.neck);
    const shu = tu * (TORSO - 0.05), shv = tv * (TORSO - 0.05);
    P(shu, shv, -0.2, J.shL); P(shu, shv, 0.2, J.shR);
    P(0, -0.02, -0.1, J.hipL); P(0, -0.02, 0.1, J.hipR);
    // torso & shorts
    const fwdT = _c.copy(f);
    segMat(J.hip, J.neck, fwdT, TORSO, 1, 1, _m); M.torso.setMatrixAt(i, _m);
    P(0, 0.06, 0, _a); P(0, 1.06, 0, _b);
    segMat(_a, _b, fwdT, 1, 1, 1, _m); M.shorts.setMatrixAt(i, _m);
    // neck + head
    const hl = lean * 0.45 + a.head;
    P(tu * TORSO, tv * TORSO, 0, _a); P(tu * TORSO + Math.sin(hl) * 0.14, tv * TORSO + Math.cos(hl) * 0.14, 0, _b);
    segMat(_a, _b, fwdT, 0.14, 1, 1, _m); M.neck.setMatrixAt(i, _m);
    P(tu * TORSO + Math.sin(hl) * 0.24, tv * TORSO + Math.cos(hl) * 0.24, 0, J.head);
    _d.subVectors(_b, _a).normalize(); // head up
    _e.copy(J.head).addScaledVector(_d, 1);
    segMat(J.head, _e, fwdT, 1, 1, 1, _m); M.head.setMatrixAt(i, _m); M.hair.setMatrixAt(i, _m);
    // face decal sits on the front of the head
    _z.copy(f); // direction for decal
    _FM.copy(_m).multiply(_FT); this.face.setMatrixAt(i, _FM);
    // ---------- legs ----------
    const sw = 0.12 + 0.13 * c;
    const sl = (0.28 + 0.42 * Math.min(1, a.stride)) * Math.min(1, a.stride * 2.2);
    const gd = a.gdir; const gu = Math.cos(gd), gw = Math.sin(gd);
    for (let s = 0; s < 2; s++) {
      const side = s ? 1 : -1;
      const ph = a.phase + (s ? Math.PI : 0);
      let off = Math.sin(ph) * sl, lift = Math.max(0, Math.cos(ph)) * 0.16 * Math.min(1, a.stride * 2);
      const stag = c * 0.16 * side * -1; // left foot forward in stance
      const hipJ = s ? J.hipR : J.hipL;
      const foot = _a;
      if (sit) { P(0.48, -0.47 + ANK, side * 0.15, foot); }
      else {
        // feet are planted in world (ignore pitch for planted feet unless body is diving)
        const planted = Math.abs(a.pitch) < 0.5;
        if (planted) {
          foot.set(a.x, ANK + lift, a.z).addScaledVector(f, off * gu + stag).addScaledVector(r, side * sw + off * gw);
        } else P(-0.2 - c * 0.2, -HIP_H + 0.05 + lift, side * sw, foot);
      }
      if (s === 1 && a.fk > 0) { _b.set(a.fkx, a.fky, a.fkz); foot.lerp(_b, Math.min(1, a.fk)); }
      // knee pole: forward
      _d.copy(f).multiplyScalar(1).addScaledVector(r, side * 0.15);
      if (sit) _d.addScaledVector(up, 0.6);
      ik(hipJ, foot, THIGH, SHIN, _d, s ? J.kneeR : J.kneeL, s ? J.ankR : J.ankL);
      const kn = s ? J.kneeR : J.kneeL, an = s ? J.ankR : J.ankL;
      segMat(hipJ, kn, f, THIGH, 1, 1, _m); M.thigh.setMatrixAt(i * 2 + s, _m);
      segMat(kn, an, f, SHIN, 1, 1, _m); M.shin.setMatrixAt(i * 2 + s, _m);
      // foot: flat, pointing forward
      _e.copy(an).addScaledVector(up, 1);
      _m.makeBasis(r, up, f).setPosition(an); M.foot.setMatrixAt(i * 2 + s, _m);
    }
    // ---------- arms ----------
    for (let s = 0; s < 2; s++) {
      const side = s ? 1 : -1, sh = s ? J.shR : J.shL;
      const on = s ? a.hr : a.hl;
      const hand = _b;
      if (on > 0) hand.set(s ? a.hrx : a.hlx, s ? a.hry : a.hly, s ? a.hrz : a.hlz);
      else if (sit) P(0.35, -0.08, side * 0.25, hand);
      else {
        // guard (defender stance) blended with run swing
        const swing = -Math.sin(a.phase + (s ? 0 : Math.PI)) * 0.32 * Math.min(1, a.stride * 1.5) * (1 - c);
        const gu2 = 0.3 + 0.18 * c + swing, gv = shv - 0.42 + 0.08 * c, gw = side * (0.25 + 0.05 * c);
        P(shu + gu2, gv, gw, hand);
      }
      // elbow pole: back, out and down
      _d.copy(f).multiplyScalar(-0.7).addScaledVector(r, side * 0.6).addScaledVector(up, -0.4);
      ik(sh, hand, UARM, FARM, _d, s ? J.elR : J.elL, s ? J.wrR : J.wrL);
      const el = s ? J.elR : J.elL, wr = s ? J.wrR : J.wrL;
      _e.subVectors(sh, el).cross(r).normalize(); if (_e.lengthSq() < 0.1) _e.copy(f);
      segMat(sh, el, f, UARM, 1, 1, _m); M.uarm.setMatrixAt(i * 2 + s, _m);
      segMat(el, wr, f, FARM, 1, 1, _m); M.farm.setMatrixAt(i * 2 + s, _m);
    }
    // jersey number on the back
    _a.subVectors(J.neck, J.hip).normalize();
    P(tu * TORSO * 0.62 - Math.cos(lean) * 0.135, tv * TORSO * 0.62 + Math.sin(lean) * 0.135, 0, _b);
    _z.copy(f).multiplyScalar(-1);
    // basis: x = right flipped (we look from behind), y = torso up, z = backward normal
    _x.crossVectors(_a, _z).normalize(); _z.crossVectors(_x, _a);
    _m.makeBasis(_x, _a, _z).setPosition(_b); this.nums.setMatrixAt(i, _m);
  }
  commit() {
    for (const k in this.meshes) this.meshes[k].instanceMatrix.needsUpdate = true;
    this.face.instanceMatrix.needsUpdate = true; this.nums.instanceMatrix.needsUpdate = true;
  }
  // joint world positions are left in this.J after pose(); expose for hand targets
}
