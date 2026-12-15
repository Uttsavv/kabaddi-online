// Direction-based retargeter: any humanoid source (Mixamo/Unity FBX, CMU via BVH) -> Quaternius UE-style rig.
// Works in world space so the two rigs' rest poses (A-pose vs T-pose) don't matter.
import * as THREE from 'three';
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
// source joint name map (Mixamo / Unity humanoid / CMU-BVH names)
const ALIASES = {
  hips: ['Hips', 'hip', 'Hip', 'pelvis'], spine: ['Spine', 'abdomen', 'LowerBack'], chest: ['Spine2', 'Spine1', 'chest', 'Chest', 'Spine'],
  neck: ['Neck', 'neck', 'Neck1'], head: ['Head', 'head'],
  lsh: ['LeftShoulder', 'lCollar', 'LeftCollar'], larm: ['LeftArm', 'lShldr', 'LeftUpArm'], lfore: ['LeftForeArm', 'lForeArm', 'LeftLowArm'], lhand: ['LeftHand', 'lHand'],
  rsh: ['RightShoulder', 'rCollar', 'RightCollar'], rarm: ['RightArm', 'rShldr', 'RightUpArm'], rfore: ['RightForeArm', 'rForeArm', 'RightLowArm'], rhand: ['RightHand', 'rHand'],
  lup: ['LeftUpLeg', 'lThigh', 'LHipJoint', 'LeftHip'], lleg: ['LeftLeg', 'lShin', 'LeftKnee', 'LeftLowLeg'], lfoot: ['LeftFoot', 'lFoot', 'LeftAnkle'], ltoe: ['LeftToeBase', 'LeftToe', 'lToe'],
  rup: ['RightUpLeg', 'rThigh', 'RHipJoint', 'RightHip'], rleg: ['RightLeg', 'rShin', 'RightKnee', 'RightLowLeg'], rfoot: ['RightFoot', 'rFoot', 'RightAnkle'], rtoe: ['RightToeBase', 'RightToe', 'rToe'],
};
export function findSource(root) {
  const byName = {}; root.traverse((o) => { if (o.isBone || o.type === 'Bone' || o.isObject3D) { const n = o.name.replace(/^.*[:_](?=[A-Z])/, '').replace(/^mixamorig/, ''); if (!byName[n]) byName[n] = o; } });
  const J = {};
  for (const [k, list] of Object.entries(ALIASES)) for (const n of list) if (byName[n] && !J[k]) J[k] = byName[n];
  // CMU ASF: thigh joint is 'LeftUpLeg' after LHipJoint; prefer it
  const miss = Object.keys(ALIASES).filter((k) => !J[k]);
  return { J, miss };
}
const T = { pelvis: 'pelvis', s1: 'spine_01', s2: 'spine_02', s3: 'spine_03', neck: 'neck_01', head: 'Head',
  lcl: 'clavicle_l', lua: 'upperarm_l', lla: 'lowerarm_l', lh: 'hand_l', rcl: 'clavicle_r', rua: 'upperarm_r', rla: 'lowerarm_r', rh: 'hand_r',
  lth: 'thigh_l', lca: 'calf_l', lft: 'foot_l', lba: 'ball_l', rth: 'thigh_r', rca: 'calf_r', rft: 'foot_r', rba: 'ball_r' };
// basis rotation from (dir, side) pair
function basis(d, s) { const x = d.clone().normalize(); const z = V().crossVectors(x, s).normalize(); const y = V().crossVectors(z, x); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
function delta(d0, s0, d1, s1) { return basis(d1, s1).multiply(basis(d0, s0).invert()); }

export function makeRetargeter(target /* gltf scene */) {
  const B = {}; target.traverse((o) => { if (o.isBone) B[o.name] = o; });
  target.updateMatrixWorld(true);
  const rest = {}; for (const [k, n] of Object.entries(T)) { const b = B[n]; rest[k] = { q: b.getWorldQuaternion(Q()), p: b.getWorldPosition(V()) }; }
  const P = (k) => rest[k].p;
  const fwd = V().set(0, 0, 1);
  const tr = {
    legLen: P('lth').distanceTo(P('lca')) + P('lca').distanceTo(P('lft')),
    hipY: P('pelvis').y,
    torso0: { d: V().subVectors(P('s3'), P('pelvis')), s: V().subVectors(P('lth'), P('rth')) },
    chest0: { d: V().subVectors(P('neck'), P('s2')), s: V().subVectors(P('lua'), P('rua')) },
  };
  // hinge axes in rest: knee bends so shin goes back (-z); elbow bends so forearm goes forward (+z)
  const hinge0 = (a, b, bentDir) => { const d = V().subVectors(P(b), P(a)).normalize(); return V().crossVectors(d, bentDir).normalize(); };
  const H0 = { l: hinge0('lth', 'lca', fwd.clone().negate()), r: hinge0('rth', 'rca', fwd.clone().negate()), la: hinge0('lua', 'lla', fwd), ra: hinge0('rua', 'rla', fwd) };

  function setWorld(name, qw) { const b = B[name]; const pq = b.parent.getWorldQuaternion(Q()); b.quaternion.copy(pq.invert().multiply(qw)); b.updateMatrixWorld(true); }
  const restQ = (k) => rest[k].q.clone();

  // src: object of world positions per joint key
  return function apply(S, srcScale, offset, flatFeet = false) {
    const sp = (k) => S[k];
    // pelvis
    const dT = delta(tr.torso0.d, tr.torso0.s, V().subVectors(sp('chest'), sp('hips')), V().subVectors(sp('lup'), sp('rup')));
    const hp = sp('hips').clone().multiplyScalar(srcScale).add(offset);
    const pb = B.pelvis; const ppos = hp.clone(); pb.parent.worldToLocal(ppos); pb.position.copy(ppos);
    setWorld(T.pelvis, dT.clone().multiply(restQ('pelvis')));
    const dC = delta(tr.chest0.d, tr.chest0.s, V().subVectors(sp('neck'), sp('chest')), V().subVectors(sp('larm'), sp('rarm')));
    // spine: slerp pelvis->chest
    [['s1', 0.33], ['s2', 0.66], ['s3', 1]].forEach(([k, w]) => setWorld(T[k], dT.clone().slerp(dC, w).multiply(restQ(k))));
    // neck/head: aim with chest side
    const side = V().subVectors(sp('larm'), sp('rarm'));
    const dH = delta(V().subVectors(P('head'), P('neck')), tr.chest0.s, V().subVectors(sp('head'), sp('neck')), side);
    setWorld(T.neck, dC.clone().slerp(dH, 0.5).multiply(restQ('neck')));
    setWorld(T.head, dH.clone().multiply(restQ('head')));
    // swing helper: rotate parentDelta-carried rest so bone points from a to b
    const aim = (k, kChild, dPar, from, to) => { const d0 = V().subVectors(P(kChild), P(k)).normalize().applyQuaternion(dPar); const d1 = V().subVectors(to, from).normalize(); const sw = Q().setFromUnitVectors(d0, d1); const dd = sw.multiply(dPar); setWorld(T[k], dd.clone().multiply(restQ(k))); return dd; };
    // limb with hinge
    const limb = (ka, kb, kc, h0, dPar, A, Bj, C) => {
      const u = V().subVectors(Bj, A), l = V().subVectors(C, Bj);
      const ang = u.angleTo(l);
      const hfb = h0.clone().applyQuaternion(dPar);
      let h = V().crossVectors(u, l).normalize();
      const w = Math.min(1, ang / 0.35);
      if (h.dot(hfb) < 0 && ang < 0.35) h.negate();
      h = h.multiplyScalar(w).add(hfb.clone().multiplyScalar(1 - w)).normalize();
      const u0 = V().subVectors(P(kb), P(ka)), l0 = V().subVectors(P(kc), P(kb));
      const dU = delta(u0, h0, u, h); setWorld(T[ka], dU.clone().multiply(restQ(ka)));
      const dL = delta(l0, h0, l, h); setWorld(T[kb], dL.clone().multiply(restQ(kb)));
      return dL;
    };
    for (const s of ['l', 'r']) {
      // legs
      const dL = limb(s + 'th', s + 'ca', s + 'ft', H0[s], dT, sp(s + 'up'), sp(s + 'leg'), sp(s + 'foot'));
      if (sp(s + 'toe')) {
        // foot: aim foot->ball with leg hinge as side
        const f0 = V().subVectors(P(s + 'ba'), P(s + 'ft'));
        const f1 = V().subVectors(sp(s + 'toe'), sp(s + 'foot'));
        const hh = H0[s].clone().applyQuaternion(dL);
        const up = new THREE.Vector3(0, 1, 0); // flatFeet: the sole stays level however the shin leans
        const dF = flatFeet ? delta(f0, V().crossVectors(up, f0), f1, V().crossVectors(up, f1)) : delta(f0, H0[s], f1, hh); setWorld(T[s + 'ft'], dF.clone().multiply(restQ(s + 'ft')));
        setWorld(T[s + 'ba'], dF.clone().multiply(restQ(s + 'ba')));
      } else setWorld(T[s + 'ft'], dL.clone().multiply(restQ(s + 'ft')));
      // arms
      const dCl = sp(s + 'sh') ? aim(s + 'cl', s + 'ua', dC, sp(s + 'sh'), sp(s + 'arm')) : dC;
      const dA = limb(s + 'ua', s + 'la', s + 'h', H0[s + 'a'], dCl, sp(s + 'arm'), sp(s + 'fore'), sp(s + 'hand'));
      setWorld(T[s + 'h'], dA.clone().multiply(restQ(s + 'h')));
    }
  };
}
