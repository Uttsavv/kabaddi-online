import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { findSource, makeRetargeter } from './retarget.js';
import { solveStance, STANCES, STANCE_BONES } from './stance.js';
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
const KEYS = ['hips','spine','chest','neck','head','lsh','larm','lfore','lhand','rsh','rarm','rfore','rhand','lup','lleg','lfoot','ltoe','rup','rleg','rfoot','rtoe'];
let tgt;
window.loadTarget = async (glb64) => { tgt = await new GLTFLoader().parseAsync(b64(glb64), ''); return Object.keys(tgt.animations).length; };
window.retarget = async (kind, data64, name, opts = {}) => {
  let root, clip;
  if (kind === 'pos') return retargetPos(data64, name, opts);
  if (kind === 'stance') return retargetStance(data64, name, opts);
  if (kind === 'fbx') { root = new FBXLoader().parse(b64(data64), ''); clip = root.animations[0]; }
  else { const r = new BVHLoader().parse(atob(data64)); root = new THREE.Group(); root.add(r.skeleton.bones[0]); clip = r.clip; }
  const { J, miss } = findSource(root);
  const mixer = new THREE.AnimationMixer(root); const act = mixer.clipAction(clip); act.play();
  const t0 = opts.start || 0, t1 = Math.min(clip.duration, opts.end || clip.duration);
  const sample = (t) => { mixer.setTime(t0 + t); root.updateMatrixWorld(true); const S = {}; for (const k of KEYS) if (J[k]) S[k] = J[k].getWorldPosition(new THREE.Vector3()); return S; };
  const r = bakeFrom(sample, t1 - t0, name, opts); r.miss = miss; return r;
};
function bakeFrom(sample0, dur, name, opts) {
  const fps = opts.fps || 30;
  const sample = opts.at != null ? () => sample0(opts.at) : sample0; if (opts.at != null) dur = opts.hold || 1;
  const S0 = sample(0);
  const srcLeg = S0.lup.distanceTo(S0.lleg) + S0.lleg.distanceTo(S0.lfoot);
  const scene = tgt.scene; const B = {}; scene.traverse((o) => { if (o.isBone) B[o.name] = o; });
  // reset to rest
  scene.traverse((o) => { if (o.isBone && o.userData.rq) { o.quaternion.copy(o.userData.rq); o.position.copy(o.userData.rp); } else if (o.isBone) { o.userData.rq = o.quaternion.clone(); o.userData.rp = o.position.clone(); } });
  scene.updateMatrixWorld(true);
  const tgtLeg = B.thigh_l.getWorldPosition(new THREE.Vector3()).distanceTo(B.calf_l.getWorldPosition(new THREE.Vector3())) + B.calf_l.getWorldPosition(new THREE.Vector3()).distanceTo(B.foot_l.getWorldPosition(new THREE.Vector3()));
  const sc = tgtLeg / srcLeg;
  // face +z at start: source forward = left x up
  const sideV = new THREE.Vector3().subVectors(S0.lup, S0.rup); const fw = new THREE.Vector3().crossVectors(sideV, new THREE.Vector3(0, 1, 0)).setY(0).normalize();
  const yaw = Math.atan2(fw.x, fw.z) - (opts.yaw || 0) * Math.PI / 180; const R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  const h0 = S0.hips.clone().applyQuaternion(R);
  // ground: lowest toe over clip start
  const ground = Math.min(S0.ltoe ? S0.ltoe.y : S0.lfoot.y, S0.rtoe ? S0.rtoe.y : S0.rfoot.y);
  const off = new THREE.Vector3(-h0.x * sc, -ground * sc + (opts.lift || 0.02), -h0.z * sc);
  const apply = makeRetargeter(scene);
  // loop: find end time whose pose (joints relative to hips) best matches the start
  let durUse = dur;
  if (opts.loop) {
    const rel = (S) => Object.keys(S).filter((k) => k !== 'hips').map((k) => S[k].clone().sub(S.hips));
    const A0 = rel(S0); let best = 1e9;
    for (let t = Math.max(0.5, dur * 0.4); t <= dur; t += 1 / 60) { const B1 = rel(sample(t)); let d = 0; for (let i = 0; i < A0.length; i++) d += A0[i].distanceToSquared(B1[i]); if (d < best) { best = d; durUse = t; } }
  }
  const Send = sample(durUse).hips.clone().applyQuaternion(R);
  const travel = Send.clone().sub(h0).multiplyScalar(sc); travel.y = 0;
  const n = Math.round(durUse * fps) + 1; const times = []; const Qs = {}; const pp = [];
  const names = Object.values(B).filter((b) => !/(index|middle|pinky|ring|thumb)_/.test(b.name) && b.name !== 'root').map((b) => b.name);
  for (let i = 0; i < n; i++) {
    const t = Math.min(durUse, i / fps); const S = sample(t);
    for (const k in S) S[k].applyQuaternion(R);
    if (opts.inplace) { const f = t / durUse; const dx = travel.x * f / sc, dz = travel.z * f / sc; for (const k in S) { S[k].x -= dx; S[k].z -= dz; } }
    apply(S, sc, off, opts.flatFeet); times.push(i / fps);
    for (const nm of names) (Qs[nm] || (Qs[nm] = [])).push(...B[nm].quaternion.toArray());
    pp.push(...B.pelvis.position.toArray());
  }
  const tracks = names.map((nm) => new THREE.QuaternionKeyframeTrack(nm + '.quaternion', times, Qs[nm]));
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pp));
  const c = new THREE.AnimationClip(name, (n - 1) / fps, tracks); c.optimize();
  (window.__clips || (window.__clips = [])).push(c);
  return { name, dur: c.duration, sc: +sc.toFixed(4), speed: +(travel.length() / durUse).toFixed(3), travel: travel.toArray().map((v) => +v.toFixed(3)) };
}
window.exportClips = async () => {
  const root = tgt.scene.clone(true); const drop = []; root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) drop.push(o); }); drop.forEach((o) => o.removeFromParent());
  root.traverse((o) => { if (o.isBone && o.userData.rq) { o.quaternion.copy(o.userData.rq); o.position.copy(o.userData.rp); } });
  const ab = await new Promise((res, rej) => new GLTFExporter().parse(root, res, rej, { binary: true, animations: window.__clips }));
  let s = ''; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s);
};

// CMU positions (packed int16 x10, keys|fps|b64) -> same retarget path
function retargetPos(txt64, name, opts) {
  const [keys, fpsS, b] = atob(txt64).trim().split('|'); const K = keys.split(' '); const fps = +fpsS;
  const u = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); const a = new Int16Array(u.buffer);
  const NF = a.length / (K.length * 3);
  const frame = (i) => { const S = {}; K.forEach((k, j) => { const o = (i * K.length + j) * 3; S[k] = new THREE.Vector3(a[o] / 10, a[o + 1] / 10, a[o + 2] / 10); }); return S; };
  const lerpF = (t) => { const x = t * fps, i = Math.min(NF - 1, Math.floor(x)), j = Math.min(NF - 1, i + 1), w = x - i; const A = frame(i), B = frame(j); for (const k in A) A[k].lerp(B[k], w); return A; };
  const dur = (NF - 1) / fps;
  const drop = opts.drop || 0;
  const lerpD = !drop ? lerpF : (t) => {
    const S = lerpF(t); const fwd = new THREE.Vector3().subVectors(S.lup, S.rup).cross(new THREE.Vector3(0, 1, 0)).normalize();
    const L = {}; for (const s of ['l', 'r']) L[s] = [S[s + 'up'].distanceTo(S[s + 'leg']), S[s + 'leg'].distanceTo(S[s + 'foot'])];
    for (const k in S) if (!/foot|toe/.test(k)) S[k].y -= drop;
    for (const s of ['l', 'r']) { // re-solve knee with feet planted
      const h = S[s + 'up'], a = S[s + 'foot'], [l1, l2] = L[s]; const d = new THREE.Vector3().subVectors(a, h); let dist = Math.min(l1 + l2 - 1e-3, d.length()); d.normalize();
      const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), hh = Math.sqrt(Math.max(0, l1 * l1 - x * x));
      const pole = fwd.clone().addScaledVector(d, -fwd.dot(d)).normalize(); S[s + 'leg'] = h.clone().addScaledVector(d, x).addScaledVector(pole, hh);
    }
    if (opts.lean) { const piv = S.hips.clone(); const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3().subVectors(S.lup, S.rup).normalize(), opts.lean * Math.PI / 180); for (const k of ['chest','spine','neck','head','lsh','larm','lfore','lhand','rsh','rarm','rfore','rhand']) if (S[k]) S[k].sub(piv).applyQuaternion(q).add(piv); }
    return S;
  };
  return bakeFrom(lerpD, dur, name, opts);
}

// a ready stance solved from targets (stance.js), held still
function retargetStance(which, name, opts) {
  tgt.scene.traverse((o) => { if (o.isBone && o.userData.rq) { o.quaternion.copy(o.userData.rq); o.position.copy(o.userData.rp); } });
  tgt.scene.updateMatrixWorld(true); const rest = {};
  tgt.scene.traverse((o) => { if (o.isBone && STANCE_BONES.includes(o.name)) rest[o.name] = o.getWorldPosition(new THREE.Vector3()); });
  const { S, metrics, feet, hands } = solveStance(rest, STANCES[which]);
  const clone = () => Object.fromEntries(Object.entries(S).map(([k, v]) => [k, v.clone()]));
  const r = bakeFrom(clone, opts.hold || 1, name, { ...opts, lift: Math.min(S.ltoe.y, S.rtoe.y), flatFeet: true });
  return { ...r, metrics, stance: { feet, hands } };
}
