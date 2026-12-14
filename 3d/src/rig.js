// Anime-style athletes. Each player is a hierarchy of empty joints; the actual
// body parts are drawn by shared InstancedMeshes (one per part type) with a toon
// shader and an inverted-hull ink outline. All 14 players cost ~26 draw calls.
import * as THREE from 'three';

const LT = 0.44, LS = 0.43, FOOT = 0.06;
export const POSE_KEYS = ['lean', 'twist', 'bodyPitch', 'bodyRoll', 'bodyY', 'head',
  'thL', 'thR', 'knL', 'knR', 'hzL', 'hzR', 'shLx', 'shLz', 'elL', 'shRx', 'shRz', 'elR'];
export function blankPose() { const p = {}; for (const k of POSE_KEYS) p[k] = 0; p.bodyY = -1; return p; }

let GRAD = null;
export function toonGradient() {
  if (GRAD) return GRAD;
  const d = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  GRAD = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  GRAD.minFilter = GRAD.magFilter = THREE.NearestFilter; GRAD.needsUpdate = true;
  return GRAD;
}
export function outlineMaterial(width, color = 0x0a0612) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normal * ${width.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => 'outline' + width;
  return m;
}

// muscle-shaped limb: lathe profile [radius, t] with t from 0 (joint) to 1 (next joint)
function limb(len, prof, seg = 12) {
  const pts = prof.map(([r, t]) => new THREE.Vector2(Math.max(0.001, r), -t * len));
  pts.reverse();
  const g = new THREE.LatheGeometry(pts, seg);
  g.computeVertexNormals(); return g;
}
function seg(r, len) {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - r), 3, 10);
  g.translate(0, -len / 2, 0); return g;
}
function merge(list) {
  // tiny merge for non-indexed + indexed mix: convert all to non-indexed
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
function hairSpiky() {
  const parts = [new THREE.SphereGeometry(0.125, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.55)];
  const spikes = [[0, 0.11, -0.04, -0.5, 0], [0.07, 0.09, -0.05, -0.4, -0.5], [-0.07, 0.09, -0.05, -0.4, 0.5], [0.04, 0.1, 0.05, 0.4, -0.3], [-0.04, 0.1, 0.05, 0.45, 0.3], [0, 0.06, -0.11, -1.1, 0], [0.09, 0.03, -0.08, -0.9, -0.8], [-0.09, 0.03, -0.08, -0.9, 0.8]];
  for (const [x, y, z, rx, rz] of spikes) {
    const c = new THREE.ConeGeometry(0.045, 0.16, 5); c.rotateX(rx); c.rotateZ(rz); c.translate(x, y + 0.03, z); parts.push(c);
  }
  const g = merge(parts); g.translate(0, 0.015, -0.01); return g;
}
function hairSwept() {
  const cap = new THREE.SphereGeometry(0.128, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.52); cap.scale(1, 1.08, 1.1);
  const fr = new THREE.ConeGeometry(0.06, 0.2, 5); fr.rotateX(1.9); fr.rotateZ(0.5); fr.translate(0.05, 0.06, 0.1);
  const fr2 = new THREE.ConeGeometry(0.05, 0.17, 5); fr2.rotateX(1.8); fr2.rotateZ(-0.3); fr2.translate(-0.04, 0.07, 0.1);
  const g = merge([cap, fr, fr2]); g.translate(0, 0.01, -0.012); return g;
}
function hairCrop() {
  const g = new THREE.SphereGeometry(0.122, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.48); g.translate(0, 0.012, -0.008); return g;
}

let GEO = null;
function geo() {
  if (GEO) return GEO;
  const STYLE = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('body')) || 'shaped';
  let torso;
  if (STYLE === 'shaped') {
    // waist → ribcage → broad chest → shoulders → neck
    const pts = [[0.02, 0.0], [0.11, 0.02], [0.14, 0.12], [0.15, 0.26], [0.168, 0.38], [0.172, 0.45], [0.155, 0.51], [0.115, 0.56], [0.055, 0.6], [0.048, 0.65], [0.044, 0.7], [0.01, 0.715]].map(([r, y]) => new THREE.Vector2(r, y));
    torso = new THREE.LatheGeometry(pts, 16); torso.scale(1.34, 1, 0.66); torso.translate(0, 0.02, 0);
  } else { torso = new THREE.CapsuleGeometry(0.16, 0.3, 4, 12); torso.scale(1.25, 1, 0.74); torso.translate(0, 0.31, 0); }
  const pelvis = new THREE.CapsuleGeometry(0.14, 0.05, 3, 10); pelvis.scale(1.24, 1, 0.82);
  const foot = new THREE.BoxGeometry(0.1, 0.07, 0.25); foot.translate(0, -0.02, 0.05);
  const eye = new THREE.SphereGeometry(0.026, 8, 6); eye.scale(0.75, 1.35, 0.45);
  const shadow = new THREE.PlaneGeometry(1.1, 1.1); shadow.rotateX(-Math.PI / 2);
  GEO = {
    torso, pelvis, foot, eye, shadow,
    head: new THREE.SphereGeometry(0.115, 14, 10),
    hairA: hairSpiky(), hairB: hairSwept(), hairC: hairCrop(),
    upper: STYLE === 'shaped' ? limb(0.29, [[0.02, -0.06], [0.062, 0], [0.066, 0.2], [0.058, 0.55], [0.046, 0.92], [0.02, 1.04]]) : seg(0.058, 0.29),
    fore: STYLE === 'shaped' ? limb(0.28, [[0.02, -0.04], [0.047, 0.02], [0.052, 0.25], [0.04, 0.7], [0.032, 0.98], [0.01, 1.03]]) : seg(0.05, 0.28),
    hand: (() => { const g = new THREE.SphereGeometry(0.05, 8, 6); g.scale(0.75, 1.25, 0.5); return g; })(),
    thigh: STYLE === 'shaped' ? limb(LT, [[0.03, -0.06], [0.095, 0.02], [0.098, 0.25], [0.08, 0.65], [0.06, 0.95], [0.03, 1.05]]) : seg(0.085, LT),
    shin: STYLE === 'shaped' ? limb(LS, [[0.02, -0.04], [0.058, 0.03], [0.066, 0.25], [0.052, 0.55], [0.038, 0.9], [0.02, 1.02]]) : seg(0.064, LS),
  };
  return GEO;
}

let SHADOW_TEX = null;
function shadowTex() {
  if (SHADOW_TEX) return SHADOW_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,10,0.6)'); g.addColorStop(0.55, 'rgba(0,0,10,0.45)'); g.addColorStop(0.75, 'rgba(0,0,10,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  SHADOW_TEX = new THREE.CanvasTexture(c); return SHADOW_TEX;
}

// ---- instanced pools
const POOLS = {};
const Z = new THREE.Matrix4().makeScale(0, 0, 0);
let quality = 'low';
const LOOKS = ['broadcast', 'anime', 'clean'];
let MATS = null, LOOK = 'broadcast';
export function initPools(scene, cap, q, look) {
  const g = geo();
  quality = q;
  MATS = {
    broadcast: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 }),
    anime: new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient() }),
    clean: new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    eye: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  const ol = outlineMaterial(0.014), olThin = outlineMaterial(0.008);
  const mk = (key, count, outline = ol, mat = MATS.anime) => {
    const m = new THREE.InstancedMesh(g[key], mat, count);
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) { m.setMatrixAt(i, Z); m.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(m);
    let o = null;
    if (outline) {
      o = new THREE.InstancedMesh(g[key], outline, count); o.frustumCulled = false;
      o.instanceMatrix = m.instanceMatrix; scene.add(o);
    }
    POOLS[key] = { m, o, n: 0, body: mat === MATS.anime };
  };
  for (const k of ['torso', 'pelvis', 'head']) mk(k, cap);
  for (const k of ['hairA', 'hairB', 'hairC']) mk(k, cap);
  for (const k of ['upper', 'fore', 'hand', 'thigh', 'shin', 'foot']) mk(k, cap * 2, k === 'hand' || k === 'foot' ? olThin : ol);
  mk('eye', cap * 2, outlineMaterial(0.006), MATS.eye);
  mk('shadow', cap, null, new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false }));
  POOLS.shadow.m.castShadow = false; POOLS.shadow.m.renderOrder = 1;
  setLook(look);
}
// switch the whole cast between looks at runtime (materials swap, no rebuild)
export function setLook(look) {
  if (!LOOKS.includes(look)) look = 'broadcast';
  LOOK = look;
  for (const k in POOLS) {
    const P = POOLS[k];
    if (P.body) { P.m.material = MATS[look]; P.m.castShadow = look === 'broadcast'; }
    if (P.o) P.o.visible = look === 'anime';
  }
  MATS.eye.color.setHex(look === 'anime' ? 0xffffff : 0x1a1210);
  for (const m of [MATS.broadcast, MATS.anime, MATS.clean]) m.needsUpdate = true;
  return look;
}
export const getLook = () => LOOK;
export { LOOKS };
// replay support: every pool's instance matrices, in a fixed order
export function poolArrays() { return Object.keys(POOLS).sort().map((k) => POOLS[k].m.instanceMatrix); }
export function flushPools() {
  for (const k in POOLS) { POOLS[k].m.instanceMatrix.needsUpdate = true; }
}
function alloc(key, color) {
  const p = POOLS[key], i = p.n++;
  p.m.setColorAt(i, new THREE.Color(color));
  p.m.instanceColor.needsUpdate = true;
  return i;
}

const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
export class Rig {
  constructor(scene, o) {
    this.parts = [];
    const part = (key, parent, color, x = 0, y = 0, z = 0) => {
      const ob = new THREE.Object3D(); ob.position.set(x, y, z); parent.add(ob);
      this.parts.push({ key, ob, i: alloc(key, color), color });
      return ob;
    };
    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.root.add(this.body);
    part('pelvis', this.body, o.shorts);
    this.spine = new THREE.Group(); this.spine.position.y = 0.05; this.body.add(this.spine);
    part('torso', this.spine, o.jersey);
    this.neck = new THREE.Group(); this.neck.position.y = 0.7; this.spine.add(this.neck);
    part('head', this.neck, o.skin, 0, 0.065, 0);
    part(o.hair, this.neck, o.hairColor, 0, 0.065, 0);
    part('eye', this.neck, 0xfff8ee, 0.043, 0.072, 0.098);
    part('eye', this.neck, 0xfff8ee, -0.043, 0.072, 0.098);
    const arm = (s) => {
      const sh = new THREE.Group(); sh.position.set(0.22 * s, 0.53, 0); this.spine.add(sh);
      part('upper', sh, o.jersey);
      const el = new THREE.Group(); el.position.y = -0.29; sh.add(el);
      part('fore', el, o.skin);
      const hand = part('hand', el, o.skin, 0, -0.29, 0);
      return [sh, el, hand];
    };
    [this.shL, this.elL, this.handL] = arm(1);
    [this.shR, this.elR, this.handR] = arm(-1);
    const leg = (s) => {
      const h = new THREE.Group(); h.position.set(0.1 * s, -0.03, 0); this.body.add(h);
      part('thigh', h, o.shorts);
      const k = new THREE.Group(); k.position.y = -LT; h.add(k);
      part('shin', k, o.skin);
      const f = new THREE.Group(); f.position.y = -LS; k.add(f);
      part('foot', f, o.shoe);
      return [h, k, f];
    };
    [this.hipL, this.knL, this.ftL] = leg(1);
    [this.hipR, this.knR, this.ftR] = leg(-1);
    this.shadowI = alloc('shadow', 0xffffff);
    this.shadowM = new THREE.Matrix4();
    // markers (rarely visible, ordinary meshes)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.95, depthWrite: false }));
    this.ring.position.y = 0.02; this.ring.visible = false; this.ring.renderOrder = 2; scene.add(this.ring);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.26, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
    this.arrow.visible = false; scene.add(this.arrow);
    this.cur = blankPose(); this.cur.bodyY = 0.9;
    this.visible = true; this.tint = 0;
    this.jersey = o.jersey;
  }
  setPos(x, z, yaw) {
    this.root.position.set(x, 0, z); this.root.rotation.y = yaw;
    this.ring.position.x = x; this.ring.position.z = z;
    this.arrow.position.set(x, 2.2 + Math.sin(performance.now() / 180) * 0.06, z);
  }
  apply(target, dt, rate = 14) {
    const k = 1 - Math.exp(-dt * rate), c = this.cur;
    for (const key of POSE_KEYS) { if (key !== 'bodyY') c[key] += (target[key] - c[key]) * k; }
    const drop = (th, kn) => LT * Math.cos(th) + LS * Math.cos(th + kn);
    const auto = Math.max(drop(c.thL, c.knL), drop(c.thR, c.knR)) + FOOT;
    const want = target.bodyY >= 0 ? target.bodyY : auto * Math.cos(c.bodyPitch * 0.6);
    c.bodyY += (want - c.bodyY) * k;
    this.write();
  }
  write() {
    const c = this.cur;
    this.body.position.y = c.bodyY;
    this.body.rotation.set(c.bodyPitch, 0, c.bodyRoll);
    this.spine.rotation.set(c.lean, c.twist, 0);
    this.neck.rotation.x = c.head - c.lean * 0.6;
    this.hipL.rotation.set(c.thL, 0, c.hzL); this.hipR.rotation.set(c.thR, 0, -c.hzR);
    this.knL.rotation.x = c.knL; this.knR.rotation.x = c.knR;
    this.ftL.rotation.x = -(c.thL + c.knL) * 0.8; this.ftR.rotation.x = -(c.thR + c.knR) * 0.8;
    this.shL.rotation.set(c.shLx, 0, c.shLz); this.elL.rotation.x = c.elL;
    this.shR.rotation.set(c.shRx, 0, -c.shRz); this.elR.rotation.x = c.elR;
  }
  // Point an arm at a world position (analytic 2-angle IK, elbow almost straight)
  aimArm(left, wx, wy, wz, k = 0.35) {
    this.root.updateMatrixWorld(true);
    _inv.copy(this.spine.matrixWorld).invert();
    _v.set(wx, wy, wz).applyMatrix4(_inv);
    const sh = left ? this.shL : this.shR;
    _v.sub(sh.position);
    const len = _v.length() || 1; _v.divideScalar(len);
    const tz = Math.asin(Math.max(-1, Math.min(1, _v.x))), tx = Math.atan2(-_v.z, -_v.y);
    const c = this.cur, bend = Math.max(0, Math.min(1.2, (0.57 - len) * 3));
    if (left) { c.shLx += (tx - c.shLx) * k; c.shLz += (tz - c.shLz) * k; c.elL += (-bend - c.elL) * k; }
    else { c.shRx += (tx - c.shRx) * k; c.shRz += (-tz - c.shRz) * k; c.elR += (-bend - c.elR) * k; }
    this.write();
  }
  handPos(left, out) { (left ? this.handL : this.handR).getWorldPosition(out); return out; }
  sync() {
    const vis = this.visible;
    if (vis) this.root.updateMatrixWorld(true);
    for (const p of this.parts) POOLS[p.key].m.setMatrixAt(p.i, vis ? p.ob.matrixWorld : Z);
    if (vis) {
      const c = this.cur, s = 0.75 + Math.min(0.6, Math.abs(c.bodyPitch) * 0.5);
      _m.makeRotationY(this.root.rotation.y).scale(_v.set(s, 1, s + Math.abs(c.bodyPitch) * 0.6)).setPosition(this.root.position.x, 0.012, this.root.position.z);
      POOLS.shadow.m.setMatrixAt(this.shadowI, _m);
    } else POOLS.shadow.m.setMatrixAt(this.shadowI, Z);
  }
  // first person: the camera's own body is not drawn (the shadow blob stays)
  hideParts() { for (const p of this.parts) POOLS[p.key].m.setMatrixAt(p.i, Z); }
  setTint(t, r = 1, g = 0.25, b = 0.15) {
    if (Math.abs(t - this.tint) < 0.02 && t !== 0) return;
    if (t === 0 && this.tint === 0) return;
    this.tint = t;
    const col = new THREE.Color();
    for (const p of this.parts) {
      if (p.key !== 'torso' && p.key !== 'upper') continue;
      col.setHex(p.color); col.r += (r - col.r) * t; col.g += (g - col.g) * t; col.b += (b - col.b) * t;
      POOLS[p.key].m.setColorAt(p.i, col); POOLS[p.key].m.instanceColor.needsUpdate = true;
    }
  }
  setVisible(v) { this.visible = v; if (!v) { this.ring.visible = false; this.arrow.visible = false; } }
}
