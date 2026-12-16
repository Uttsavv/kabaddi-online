// MHR pose correctives: the body's morph targets restore the volume plain skinning loses at the
// knees, hips, elbows and shoulders. Each driver is a joint angle measured from bone positions
// (the same measure as features() in studio/athlete/mhr_body.py); its morphs were baked at
// key angles and blend linearly between them.
import * as THREE from 'three';

const _p = {}, NAMES = ['pelvis', 'spine_01', 'spine_03', 'neck_01'];
for (const s of ['l', 'r']) NAMES.push(...['thigh', 'calf', 'foot', 'clavicle', 'upperarm', 'lowerarm', 'hand'].map((b) => `${b}_${s}`));
const v = () => new THREE.Vector3();
const lat = v(), up = v(), fw = v(), d = v(), a = v(), b = v();
const DEG = 180 / Math.PI;

function frame(l, r, lo, hi) {
  lat.subVectors(_p[l], _p[r]).normalize();
  up.subVectors(_p[hi], _p[lo]); up.addScaledVector(lat, -up.dot(lat)).normalize();
  fw.crossVectors(lat, up);
}
const bend = (p, q, r) => a.subVectors(_p[q], _p[p]).angleTo(b.subVectors(_p[r], _p[q])) * DEG;

/** Joint angles in degrees, keyed like the morph drivers (knee_l, hipflex_r, armdown_l, ...). */
export function features(bones, out = {}) {
  for (const n of NAMES) (_p[n] ||= v()).setFromMatrixPosition(bones[n].matrixWorld);
  for (const [s, sg] of [['l', 1], ['r', -1]]) {
    out['knee_' + s] = bend('thigh_' + s, 'calf_' + s, 'foot_' + s);
    out['elbow_' + s] = bend('upperarm_' + s, 'lowerarm_' + s, 'hand_' + s);
    frame('thigh_l', 'thigh_r', 'pelvis', 'spine_01');
    d.subVectors(_p['calf_' + s], _p['thigh_' + s]).normalize();
    out['hipflex_' + s] = Math.atan2(d.dot(fw), -d.dot(up)) * DEG;
    out['hipabd_' + s] = Math.atan2(sg * d.dot(lat), -d.dot(up)) * DEG;
    frame('clavicle_l', 'clavicle_r', 'spine_03', 'neck_01');
    d.subVectors(_p['lowerarm_' + s], _p['upperarm_' + s]).normalize();
    out['armdown_' + s] = Math.atan2(-d.dot(up), sg * d.dot(lat)) * DEG;
    out['armfwd_' + s] = Math.atan2(d.dot(fw), sg * d.dot(lat)) * DEG;
  }
  return out;
}

/** Weights for keys [[morph, angle], ...] at angle x: linear between neighbouring keys on x's side of 0. */
export function keyWeights(keys, x, out = {}) {
  for (const [n] of keys) out[n] = 0;
  const side = keys.filter(([, k]) => Math.sign(k) === Math.sign(x) && k !== 0).sort((p, q) => Math.abs(p[1]) - Math.abs(q[1]));
  const ax = Math.abs(x);
  for (let i = 0; i < side.length; i++) {
    const k = Math.abs(side[i][1]), prev = i ? Math.abs(side[i - 1][1]) : 0, next = i + 1 < side.length ? Math.abs(side[i + 1][1]) : Infinity;
    if (ax <= k) { out[side[i][0]] = (ax - prev) / (k - prev); if (i) out[side[i - 1][0]] = 1 - out[side[i][0]]; break; }
    if (next === Infinity) out[side[i][0]] = 1;
  }
  return out;
}

/** Find the meshes with correctives under root; call driveCorrectives(rig) after the pose is final. */
export function correctiveRig(root, bones) {
  const meshes = []; let drivers = null;
  root.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && o.morphTargetInfluences) { meshes.push(o); if (o.userData.correctives) drivers = o.userData.correctives; } });
  if (!drivers || !NAMES.every((n) => bones[n])) return null;
  root.updateMatrixWorld(true);
  // Eyelids and facial hair have their own morphs but no joint drivers.
  const keys = Object.values(drivers).flat().map(([name]) => name);
  const driven = meshes.filter(m => keys.some(name => name in m.morphTargetDictionary));
  return { root, meshes: driven, drivers, bones, rest: { ...features(bones) }, f: {}, w: {} };
}

export function driveCorrectives(rig) {
  if (!rig) return;
  rig.root.updateMatrixWorld(true);
  features(rig.bones, rig.f);
  for (const k in rig.drivers) keyWeights(rig.drivers[k], rig.f[k] - rig.rest[k], rig.w);
  for (const m of rig.meshes) for (const n in rig.w) { const i = m.morphTargetDictionary[n]; if (i !== undefined) m.morphTargetInfluences[i] = rig.w[n]; }
}
