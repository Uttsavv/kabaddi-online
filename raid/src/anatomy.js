// The standard human for every body and every clip in the repo.
//
// Joint angles are measured the same way for any body that meets the bone contract: each
// bone's rotation away from its rest pose, taken relative to its parent and expressed in
// the character's own axes (+X the athlete's left, +Y up, +Z forward), split into a twist
// about the joint's long axis and a swing about the other two. LIMITS are human ranges of
// motion in those terms; clampPose() pulls a posed skeleton back inside them after every
// clip, procedural lean and IK has been applied, so no layer can produce a broken joint.
import * as THREE from 'three';
import { easeReversals, gesture, handShape, kabaddiClip, squat, supportFeet } from './kabaddiPose.js';
import { memoryOf, separateArms, separateLegs, shapeOf } from './selfcontact.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// [twist axis, [min,max] twist, swing axis A, [min,max], swing axis B, [min,max]] in degrees.
// Signs: a positive swing about +X tips a bone that points up forward (spine flexion) and
// a bone that points down backward (knee flexion); a positive twist about +Z rolls the
// sole; ranges that are not symmetric give the left and right side their own numbers.
// Spine limits are per vertebra bone; the whole back gets SPINE_TOTAL, shared across the chain (a
// back bends along its length, a hunch is all of it at one vertebra).
const SPINE_TOTAL = ['Y', [-40, 40], 'X', [-25, 40], 'Z', [-30, 30]];
const SPINE = ['Y', [-16, 16], 'X', [-11, 18], 'Z', [-14, 14]]; // a third of SPINE_TOTAL, plus what twist and bend add to each other
const side = (s, l, r) => (s === 'l' ? l : r);
// The knuckles fan about Y and curl toward the palm about Z. The two
// smaller joints are hinges. Thumb opposition has its own axes and limits.
const DIGITS = ['index', 'middle', 'ring', 'pinky'];
function fingerLimits(s) {
  const flex = (lo, hi) => side(s, [-hi, -lo], [lo, hi]);
  return [
    ...DIGITS.flatMap(n => [
      [n+'_01_'+s, ['X', [-10, 10], 'Y', [-25, 25], 'Z', flex(-25, 90)]],
      [n+'_02_'+s, ['X', [-5, 5], 'Y', [-5, 5], 'Z', flex(-4, 110)]],
      [n+'_03_'+s, ['X', [-5, 5], 'Y', [-5, 5], 'Z', flex(-12, 80)]],
    ]),
    ['thumb_01_'+s, ['X', [-35, 50], 'Y', [-45, 45], 'Z', [-45, 45]]],
    ['thumb_02_'+s, ['X', [-10, 10], 'Y', flex(-60, 15), 'Z', [-15, 15]]],
    ['thumb_03_'+s, ['X', [-6, 6], 'Y', flex(-80, 15), 'Z', [-8, 8]]],
  ];
}
const fingers = { l: fingerLimits('l'), r: fingerLimits('r') };
const rX = new THREE.Quaternion(), rY = rX.clone(), rZ = rX.clone();
const rx = a => rX.setFromAxisAngle(X,a), ry = a => rY.setFromAxisAngle(Y,a), rz = a => rZ.setFromAxisAngle(Z,a);

// Shared relaxed grasp. The little finger closes farther than the index.
// The writer consumes the rotation immediately, including on the phone path.
export function articulateHand(joint, s, side, curl, fan) {
  for (const [i, name] of DIGITS.entries()) {
    const flex = (0.21 + i * 0.047) * curl;
    const digit = (j) => name + '_0' + j + '_' + s;
    joint(digit(1), ry(side * (i - 1.35) * fan).multiply(rz(-side * flex)));
    joint(digit(2), rz(-side * flex * 1.28));
    joint(digit(3), rz(-side * flex * 0.58));
  }
  joint('thumb_01_' + s, ry(side * (0.24 * curl - 2 * fan)).multiply(rx(0.15 * curl)));
  joint('thumb_02_' + s, ry(side * 0.13 * curl));
  joint('thumb_03_' + s, ry(side * 0.17 * curl));
}

export const LIMITS = {
  spine_01: SPINE, spine_02: SPINE, spine_03: SPINE,
  neck_01: ['Y', [-35, 35], 'X', [-35, 35], 'Z', [-25, 25]],
  Head: ['Y', [-40, 40], 'X', [-25, 25], 'Z', [-20, 20]],
  ...Object.fromEntries(['l', 'r'].flatMap((s) => [
    ...fingers[s],
    // hip: flexion is a negative X swing (the thigh points down, its end goes forward)
    [`thigh_${s}`, ['Y', [-40, 40], 'X', [-140, 25], 'Z', side(s, [-25, 50], [-50, 25])]],
    // knee: a hinge, a little play off it
    [`calf_${s}`, ['Y', [-20, 20], 'X', [-2, 150], 'Z', [-6, 6]]],
    // ankle: twist about the foot's long axis is inversion/eversion
    [`foot_${s}`, ['Z', [-20, 20], 'X', [-30, 50], 'Y', [-25, 25]]],
    [`ball_${s}`, ['Z', [-8, 8], 'X', [-60, 30], 'Y', [-8, 8]]],
    [`clavicle_${s}`, ['X', [-25, 25], 'Y', [-30, 30], 'Z', [-35, 35]]],
    // elbow: a hinge about Y (sign flips with the side), forearm roll is the twist about X
    [`lowerarm_${s}`, ['X', [-90, 90], 'Y', side(s, [-150, 2], [-2, 150]), 'Z', [-12, 12]]],
    [`hand_${s}`, ['X', [-25, 25], 'Z', [-75, 75], 'Y', [-35, 35]]],
  ])),
};
const AX = { X, Y, Z };
export const JOINTS = Object.keys(LIMITS);

// Per-skeleton cache: rest world rotation of every joint in character space.
export function restFrames(root, bones) {
  root.updateMatrixWorld(true);
  const rootInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  const rest = {};
  for (const n in bones) rest[n] = rootInv.clone().multiply(bones[n].getWorldQuaternion(new THREE.Quaternion()));
  return rest;
}

const _qp = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _j = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _tw = new THREE.Quaternion(), _sw = new THREE.Quaternion(), _rv = new THREE.Vector3();
const R2D = 180 / Math.PI, D2R = Math.PI / 180;

function decompose(j, axisName, a, b) {
  const ax = AX[axisName];
  const d = j.x * ax.x + j.y * ax.y + j.z * ax.z;
  _tw.set(ax.x * d, ax.y * d, ax.z * d, j.w);
  if (_tw.lengthSq() < 1e-12) _tw.identity(); else _tw.normalize();
  _sw.copy(j).multiply(_inv.copy(_tw).invert());
  if (_sw.w < 0) { _sw.x = -_sw.x; _sw.y = -_sw.y; _sw.z = -_sw.z; _sw.w = -_sw.w; }
  if (_tw.w < 0) { _tw.x = -_tw.x; _tw.y = -_tw.y; _tw.z = -_tw.z; _tw.w = -_tw.w; }
  const tw = 2 * Math.atan2(_tw.x * ax.x + _tw.y * ax.y + _tw.z * ax.z, _tw.w) * R2D;
  const sAng = 2 * Math.acos(Math.min(1, _sw.w)), s = Math.sqrt(Math.max(0, 1 - _sw.w * _sw.w));
  _rv.set(0, 0, 0); if (s > 1e-6) _rv.set(_sw.x / s, _sw.y / s, _sw.z / s).multiplyScalar(sAng * R2D);
  return [tw, _rv.dot(AX[a]), _rv.dot(AX[b])];
}

// Joint rotation of `name` relative to its parent, in the character's rest axes.
function jointRotation(root, bones, rest, name, out) {
  // The parent's current world frame cancels. Evaluating locally also
  // avoids walking up the entire skeleton for every finger segment.
  const b = bones[name];
  return out.copy(rest[b.parent.name]).multiply(b.quaternion).multiply(_inv.copy(rest[name]).invert()).normalize();
}

/** Angles of every limited joint: { name: [twist, swingA, swingB] } in degrees. */
export function measure(root, bones, rest) {
  root.updateMatrixWorld(true);
  const out = {};
  for (const n of JOINTS) {
    if (!bones[n] || !rest[bones[n].parent?.name]) continue;
    const L = LIMITS[n];
    out[n] = decompose(jointRotation(root, bones, rest, n, _j), L[0], L[2], L[4]);
  }
  return out;
}

/** Joints outside their range: [{ joint, part, value, range }] with `slack` degrees of grace. */
export function violations(angles, slack = 0) {
  const bad = [];
  for (const n in angles) {
    const L = LIMITS[n], parts = ['twist', 'swing' + L[2], 'swing' + L[4]], rng = [L[1], L[3], L[5]];
    angles[n].forEach((v, i) => { if (v < rng[i][0] - slack || v > rng[i][1] + slack) bad.push({ joint: n, part: parts[i], value: v, range: rng[i] }); });
  }
  return bad;
}

const clampN = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qe = new THREE.Quaternion();
const _S = new THREE.Vector3(), _M = new THREE.Vector3(), _H = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
const _n = new THREE.Vector3(), _h = new THREE.Vector3(), _g = new THREE.Vector3(), _t = new THREE.Vector3();

function clampJoint(root, bones, rest, n, L = LIMITS[n]) {
  const b = bones[n]; if (!b || !rest[b.parent?.name]) return 0;
  const [tw, sa, sb] = decompose(jointRotation(root, bones, rest, n, _j), L[0], L[2], L[4]);
  const ct = clampN(tw, L[1]), ca = clampN(sa, L[3]), cb = clampN(sb, L[5]);
  if (ct === tw && ca === sa && cb === sb) return 0;
  _rv.copy(AX[L[2]]).multiplyScalar(ca).addScaledVector(AX[L[4]], cb);
  const ang = _rv.length() * D2R;
  _qa.setFromAxisAngle(ang > 1e-9 ? _rv.normalize() : X, ang);
  setJoint(bones, rest, n, _qa.multiply(_qb.setFromAxisAngle(AX[L[0]], ct * D2R)));
  return 1;
}

// Set the joint rotation of `n` (relative to its parent, character axes). A hand, foot or toe
// below it keeps its world orientation so clamping a wrist does not swing the fingers about.
function setJoint(bones, rest, n, j) {
  const b = bones[n], end = b.children.filter((c) => c.isBone);
  const keep = end.length === 1 && /^(hand|foot|ball)_/.test(end[0].name) ? end[0] : null;
  if (keep) keep.getWorldQuaternion(_qe);
  b.quaternion.copy(rest[b.parent.name]).invert().multiply(j).multiply(rest[n]);
  b.updateMatrixWorld(true);
  if (keep) { keep.quaternion.copy(b.getWorldQuaternion(_qa).invert().multiply(_qe)); keep.updateMatrixWorld(true); }
}

// Knees and elbows are hinges. Clips (and IK) often bend them in a plane the joint can't
// bend in and hide it with a twist of the bone above. Turn the bone above about its own
// axis until the hinge faces the bend, then bend the lower bone about the hinge alone, so
// the hand or foot stays exactly where the clip put it.
const HINGES = { calf: ['thigh', 'X', { l: 1, r: 1 }], lowerarm: ['upperarm', 'Y', { l: -1, r: 1 }] };
export function fixHinge(root, bones, rest, lowerName) {
  const [kind, s] = lowerName.split('_'), [upName, axis, sg] = HINGES[kind], sigma = sg[s];
  const U = bones[`${upName}_${s}`], Lo = bones[lowerName], E = Lo?.children.find((c) => c.isBone);
  if (!U || !Lo || !E || !rest[U.name] || !rest[Lo.name]) return;
  U.getWorldPosition(_S); Lo.getWorldPosition(_M); E.getWorldPosition(_H);
  _u.subVectors(_M, _S).normalize(); _f.subVectors(_H, _M).normalize();
  _n.crossVectors(_u, _f); if (_n.length() < 0.1) return; // nearly straight: the generic clamp is enough
  _n.normalize().multiplyScalar(sigma);
  // hinge axis of the upper bone in world space
  _h.copy(AX[axis]).applyQuaternion(_qa.copy(rest[U.name]).invert()).applyQuaternion(U.getWorldQuaternion(_qb));
  _h.addScaledVector(_u, -_h.dot(_u)); _t.copy(_n).addScaledVector(_u, -_n.dot(_u));
  const phi = Math.atan2(_u.dot(_g.crossVectors(_h, _t)), _h.dot(_t));
  const twistLo = decompose(jointRotation(root, bones, rest, lowerName, _j), LIMITS[lowerName][0], LIMITS[lowerName][2], LIMITS[lowerName][4])[0];
  E.getWorldQuaternion(_qe);
  // turn the upper bone about its own axis (the joint below stays put)
  _qa.setFromAxisAngle(_u, phi);
  U.getWorldQuaternion(_qb); _qb.premultiply(_qa);
  U.quaternion.copy(U.parent.getWorldQuaternion(_qc).invert().multiply(_qb)); U.updateMatrixWorld(true);
  // bend about the hinge only: J = hinge(theta) * twist, theta chosen to aim the lower bone at the old end
  const tw = _qb.setFromAxisAngle(AX[LIMITS[lowerName][0]], twistLo * D2R);
  _g.copy(E.position).normalize().applyQuaternion(rest[Lo.name]).applyQuaternion(tw); // lower bone dir, rest char space, twisted
  // wanted dir in the upper bone's rest char space
  _t.subVectors(_H, _M).normalize().applyQuaternion(U.getWorldQuaternion(_qa).invert()).applyQuaternion(rest[U.name]);
  const A = AX[axis];
  _g.addScaledVector(A, -_g.dot(A)); _t.addScaledVector(A, -_t.dot(A));
  const theta = Math.atan2(A.dot(_n.crossVectors(_g, _t)), _g.dot(_t));
  const j = _qa.setFromAxisAngle(A, theta).multiply(tw);
  Lo.quaternion.copy(rest[U.name]).invert().multiply(j).multiply(rest[Lo.name]); Lo.updateMatrixWorld(true);
  E.quaternion.copy(Lo.getWorldQuaternion(_qa).invert().multiply(_qe)); E.updateMatrixWorld(true);
}

// Hinge around the line through both femoral heads, not the pelvis bone's
// origin. Hold each thigh's orientation and the hip midpoint in world space.
// Neither ankle should move when the trunk takes weight over planted legs.
const hipMid = (thighs) => thighs[0].getWorldPosition(new THREE.Vector3())
  .lerp(thighs[1].getWorldPosition(_p), .5);

function hingePelvis(bones, rest, thighs, angle) {
  const pelvis = bones.pelvis;
  const before = hipMid(thighs);
  const keep = thighs.map(t => t.getWorldQuaternion(new THREE.Quaternion()));
  const tip = new THREE.Quaternion().setFromAxisAngle(X, angle);
  const next = pelvis.quaternion.clone().multiply(rest.pelvis.clone().invert()).multiply(tip).multiply(rest.pelvis);
  pelvis.quaternion.copy(next);
  pelvis.updateMatrixWorld(true);
  const after = hipMid(thighs);
  pelvis.position.add(pelvis.parent.worldToLocal(before).sub(pelvis.parent.worldToLocal(after)));
  const inverse = pelvis.getWorldQuaternion(_qp).invert();
  thighs.forEach((t,i) => t.quaternion.copy(inverse).multiply(keep[i]));
  pelvis.updateMatrixWorld(true);
  return tip;
}

const SPINE_CHAIN = ['spine_01', 'spine_02', 'spine_03'];
// Distribute flexion toward the lower back and rotation toward the ribs.
// These are cumulative pose weights for the three links in this rig.
const BEND = [.38, .72, 1], TURN = [.25, .61, 1];
export function spreadSpine(root, bones, rest) {
  if (SPINE_CHAIN.some(n => !bones[n] || !rest[n] || !rest[bones[n].parent.name])) return;
  followReach(root,bones,rest,'l',1);
  followReach(root,bones,rest,'r',-1);
  const tot = new THREE.Quaternion(), L = SPINE_TOTAL;
  for (const n of SPINE_CHAIN) tot.multiply(jointRotation(root, bones, rest, n, _j));
  const pitch = decompose(tot, L[0], L[2], L[4])[1];
  const thighs = [bones.thigh_l,bones.thigh_r];
  if (pitch > 10 && bones.pelvis && rest.pelvis && thighs.every(t => t && rest[t.name])) {
    const hips = thighs.map(t => jointRotation(root,bones,rest,t.name,new THREE.Quaternion()));
    const angles = hips.map(q => decompose(q,'Y','X','Z'));
    const flex = angles.map(v => -v[1]);
    const room = Math.min(...flex.map((f,i) => -LIMITS[thighs[i].name][3][0]-f));
    // As the leading hip closes, ease off the transfer. Keep a margin
    // for combined abduction and rotation during a dubki or toe touch.
    const share = (pitch - 10 - .19*Math.max(0,...flex))/1.19;
    let tip = Math.min(Math.max(share, pitch-L[3][1]), room-5);
    // A widely abducted leg can run out of twist before flexion. Test the
    // counter-rotation first so the later hip clamp won't drag a planted foot.
    for (let i=0;i<2 && tip>.01;i++) {
      const predicted = _qa.setFromAxisAngle(X,-tip*D2R).multiply(hips[i]);
      const to = decompose(predicted,'Y','X','Z'), from = angles[i];
      const limits = LIMITS[thighs[i].name];
      let ratio = 1;
      for (const j of [0,2]) {
        const d = to[j]-from[j];
        if (Math.abs(d)<.001) continue;
        const end = limits[1+2*j][d>0 ? 1 : 0];
        ratio = Math.min(ratio,Math.max(0,(end-from[j])/d));
      }
      tip *= ratio;
    }
    if (tip > .01) tot.premultiply(hingePelvis(bones,rest,thighs,tip*D2R).invert());
  }
  const [tw, pitchLeft, roll] = decompose(tot, L[0], L[2], L[4]);
  _rv.set(clampN(pitchLeft,L[3]),0,clampN(roll,L[5]));
  const angle = _rv.length()*D2R, axis = angle>1e-9 ? _rv.normalize() : X;
  const twist = clampN(tw,L[1])*D2R;
  const previous = new THREE.Quaternion();
  for (let i=0;i<SPINE_CHAIN.length;i++) {
    const next = _qa.setFromAxisAngle(axis,angle*BEND[i]).multiply(_qb.setFromAxisAngle(Y,twist*TURN[i]));
    setJoint(bones,rest,SPINE_CHAIN[i],previous.invert().multiply(next));
    previous.copy(next);
  }
  // Coupled swing and twist can exceed a single link's envelope.
  for (const name of SPINE_CHAIN) clampJoint(root,bones,rest,name);
}

// Limbs can't pass through the trunk. A clip authored on one body, or IK, can fold a knee into
// the chest of a deeper-chested body. The trunk is an elliptic capsule from the lower ribs
// (spine_02) to the neck, sized from the hip spacing, and the thigh and upper shin are
// spheres along the leg. A leg inside the trunk first swings its knee out about the hip-ankle
// line (the foot stays planted, as a real deep crouch opens the knees). Whatever is left lifts
// the chest. TRUNK is in hip spacings: half width, half depth, limb radius.
export const TRUNK = { halfWidth: 0.72, halfDepth: 0.5, limb: 0.3 };
const LEG_SAMPLES = [['thigh', 0.45], ['thigh', 0.65], ['thigh', 0.85], ['calf', 0], ['calf', 0.2], ['calf', 0.4]];
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _up = new THREE.Vector3(), _lf = new THREE.Vector3(), _fw = new THREE.Vector3();
const _p = new THREE.Vector3(), _k0 = new THREE.Vector3(), _k1 = new THREE.Vector3(), _ax = new THREE.Vector3(), _hip = new THREE.Vector3(), _ank = new THREE.Vector3();
function trunkFrame(bones) {
  bones.spine_03.getWorldPosition(_A); bones.neck_01.getWorldPosition(_B);
  _up.subVectors(_B, _A).normalize();
  bones.thigh_l.getWorldPosition(_lf); _lf.sub(bones.thigh_r.getWorldPosition(_p));
  const h = _lf.length();
  _lf.addScaledVector(_up, -_lf.dot(_up)).normalize(); _fw.crossVectors(_lf, _up);
  return h;
}
// <1 inside the trunk (scaled ellipse distance squared); the smallest over the leg's samples
export function legDepth(bones, s, h) {
  const T = bones[`thigh_${s}`], C = bones[`calf_${s}`], F = bones[`foot_${s}`];
  const X2 = (TRUNK.halfWidth + TRUNK.limb) * h, Z2 = (TRUNK.halfDepth + TRUNK.limb) * h, len = _A.distanceTo(_B);
  let worst = Infinity;
  for (const [seg, u] of LEG_SAMPLES) {
    (seg === 'thigh' ? T : C).getWorldPosition(_k0); (seg === 'thigh' ? C : F).getWorldPosition(_k1);
    _p.copy(_k0).lerp(_k1, u).sub(_A);
    const t = _p.dot(_up); if (t < 0) continue; // below the ribs a thigh meets the belly, as in any deep squat
    const dy = t > len ? t - len : 0;
    const e = (_p.dot(_lf) / X2) ** 2 + (_p.dot(_fw) / Z2) ** 2 + (dy / Z2) ** 2;
    if (e < worst) worst = e;
  }
  return worst;
}
/** Smallest legDepth of either leg: under 1 means a leg is inside the trunk. */
export function limbClearance(root, bones) {
  root.updateMatrixWorld(true); const h = trunkFrame(bones);
  return Math.min(legDepth(bones, 'l', h), legDepth(bones, 'r', h));
}
function inRange(root, bones, rest, n) {
  const L = LIMITS[n], a = decompose(jointRotation(root, bones, rest, n, _j), L[0], L[2], L[4]);
  return a.every((v, i) => v >= L[1 + 2 * i][0] && v <= L[1 + 2 * i][1]);
}
function turnWorld(bone, q) {
  bone.getWorldQuaternion(_qb).premultiply(q);
  bone.quaternion.copy(bone.parent.getWorldQuaternion(_qc).invert().multiply(_qb)); bone.updateMatrixWorld(true);
}
/** Push legs out of the trunk. Returns how many legs or trunks it moved. */
export function separateLimbs(root, bones, rest) {
  if (!['spine_03', 'neck_01', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r'].every((n) => bones[n])) return 0;
  root.updateMatrixWorld(true);
  let moved = 0;
  for (const s of ['l', 'r']) {
    let h = trunkFrame(bones);
    if (legDepth(bones, s, h) >= 1) continue;
    const T = bones[`thigh_${s}`], F = bones[`foot_${s}`], out = s === 'l' ? 1 : -1;
    const q0 = T.quaternion.clone(), fq = F.getWorldQuaternion(new THREE.Quaternion());
    T.getWorldPosition(_hip); F.getWorldPosition(_ank); _ax.subVectors(_ank, _hip).normalize();
    bones[`calf_${s}`].getWorldPosition(_k0);
    const knee0 = _k0.clone(), side = _lf.clone().multiplyScalar(out);
    let best = { e: legDepth(bones, s, h), q: q0.clone(), outward: false };
    for (let deg = 4; deg <= 48 && !(best && best.e >= 1); deg += 4) {
      for (const sg of [1, -1]) {
        T.quaternion.copy(q0); T.updateMatrixWorld(true);
        turnWorld(T, _qa.setFromAxisAngle(_ax, sg * deg * D2R));
        bones[`calf_${s}`].getWorldPosition(_k1);
        const e = inRange(root, bones, rest, T.name) ? legDepth(bones, s, h) : -1, outward = _k1.sub(knee0).dot(side) > 0;
        if ((e >= 1 && (best.e < 1 || (outward && !best.outward))) || (best.e < 1 && e > best.e)) best = { e, q: T.quaternion.clone(), outward };
      }
    }
    T.quaternion.copy(best.e >= 0 ? best.q : q0); T.updateMatrixWorld(true);
    F.quaternion.copy(F.parent.getWorldQuaternion(_qc).invert().multiply(fq)); F.updateMatrixWorld(true);
    moved++;
    // still inside: bring the chest up over the thigh, a little at a time
    for (let k = 0; k < 10 && legDepth(bones, s, h = trunkFrame(bones)) < 1; k++) {
      _qa.setFromAxisAngle(_lf, -3 * D2R);
      for (const n of ['spine_01', 'spine_02', 'spine_03']) if (bones[n]) { turnWorld(bones[n], _qa.clone().slerp(_qe.identity(), 2 / 3)); }
      root.updateMatrixWorld(true);
    }
  }
  return moved;
}

// In a reach the clavicle carries the socket forward and upward. Preserve
// the upper arm's direction in chest space as the socket moves. Run before
// contact IK so the new shoulder is the origin of the reach.
const socket = new THREE.Quaternion(), arm = socket.clone(), chestArm = socket.clone();
const direction = new THREE.Vector3();
function followReach(root, bones, rest, s, sign) {
  const c = 'clavicle_'+s, u = 'upperarm_'+s;
  if (!bones[c] || !bones[u] || !rest[bones[c].parent.name]) return;
  jointRotation(root,bones,rest,c,socket);
  jointRotation(root,bones,rest,u,arm);
  chestArm.multiplyQuaternions(socket,arm);
  direction.set(sign,0,0).applyQuaternion(chestArm);
  // Bound extension in chest space, independent of axial roll. Avoid an
  // Euler clamp on the humerus, which flips at a cross-body tag.
  const behind = direction.z < -Math.sin(62*D2R);
  if (behind) {
    _t.set(direction.x,direction.y,0);
    if (_t.lengthSq()<1e-8) _t.set(sign,0,0);
    _t.setLength(Math.cos(62*D2R)).z = -Math.sin(62*D2R);
    chestArm.premultiply(_qa.setFromUnitVectors(direction,_t));
    direction.copy(_t);
  }
  const [tw, yaw, lift] = decompose(socket,'X','Y','Z');
  const forward = Math.max(0,direction.z);
  const elevation = THREE.MathUtils.smoothstep(direction.y,-.7,.95);
  const reach = Math.max(-yaw*sign, 10*forward - 3);
  const rise = Math.max(lift*sign, 19*elevation - 5);
  if (!behind && Math.abs(reach+yaw*sign)+Math.abs(rise-lift*sign)<.01) return;
  _rv.set(0,-sign*reach,sign*rise);
  const angle = _rv.length()*D2R;
  socket.setFromAxisAngle(_rv.normalize(),angle).multiply(rx(tw*D2R));
  setJoint(bones,rest,c,socket);
  setJoint(bones,rest,u,socket.invert().multiply(chestArm));
}

// With a nearly straight elbow the cross product of the two links is
// unreliable. Unwind a reversed bend plane around the shoulder-wrist line.
// Rotating the entire chain about this line keeps a tag or hold in place.
function unwindArm(root, bones, rest, s, sign) {
  const U = bones['upperarm_'+s], L = bones['lowerarm_'+s], H = bones['hand_'+s];
  if (!U || !L || !H) return;
  U.getWorldPosition(_S); L.getWorldPosition(_M); H.getWorldPosition(_H);
  _u.subVectors(_M,_S).normalize(); _f.subVectors(_H,_M).normalize();
  const straight = THREE.MathUtils.smoothstep(_u.dot(_f),.966,.998);
  if (!straight) return;
  // For a hanging arm, the elbow should flex forward, with the normal
  // across the chest. Fade out before an overhead or cross-body reach.
  const chest = bones.spine_03;
  if (!chest) return;
  _ax.subVectors(_H,_S).normalize();
  _qa.copy(rest[chest.name]).invert().premultiply(chest.getWorldQuaternion(_qb));
  const hang = THREE.MathUtils.smoothstep(-_ax.dot(_t.copy(Y).applyQuaternion(_qa)),.65,.94);
  if (!hang) return;
  _t.set(sign,0,0).applyQuaternion(_qa);
  _t.addScaledVector(_ax,-_t.dot(_ax)).normalize();
  _h.copy(Y).applyQuaternion(_qa.copy(rest[U.name]).invert()).applyQuaternion(U.getWorldQuaternion(_qb));
  _h.addScaledVector(_ax,-_ax.dot(_h)).normalize();
  // The sine of the error is continuous even at the signed angle seam.
  const correction = _ax.dot(_g.crossVectors(_h,_t));
  turnWorld(U,_qa.setFromAxisAngle(_ax,correction*straight*hang*.8));
}

// Pronation belongs in the forearm. Transfer available axial twist there
// first, preserving the palm orientation. Limit residual twist and deviation
// more tightly during playback than in the imported source files.
const wrist = new THREE.Quaternion(), forearm = wrist.clone();
function finishHand(root, bones, rest, s, sign, shape, weight) {
  const h = 'hand_'+s, l = 'lowerarm_'+s;
  if (!bones[h] || !bones[l]) return;
  jointRotation(root,bones,rest,h,wrist);
  const [tw] = decompose(wrist,'X','Z','Y');
  if (Math.abs(tw) > .05) {
    jointRotation(root,bones,rest,l,forearm);
    const roll = decompose(forearm,'X','Y','Z')[0];
    const shift = THREE.MathUtils.clamp(roll+tw,-90,90)-roll;
    forearm.multiply(rx(shift*D2R));
    setJoint(bones,rest,l,forearm);
  }
  clampJoint(root,bones,rest,h,WRIST);
  // Leave authored fingers alone. A bind-pose hand has no expression
  // tracks, so shape it according to whether it hangs or reaches out.
  let expression = 0;
  for (const [name] of fingers[s]) {
    if (!bones[name]) continue;
    expression = Math.max(expression,1-Math.abs(jointRotation(root,bones,rest,name,_j).w));
  }
  // Crossfade through the first few degrees so the last mixer frame
  // cannot suddenly open or close the hand as a finger track fades out.
  const relaxed = 1-THREE.MathUtils.smoothstep(expression,0,.002);
  if (relaxed) {
    const U = bones['upperarm_'+s];
    if (!U) return;
    U.getWorldPosition(_S); bones[h].getWorldPosition(_H);
    _up.copy(Y).applyQuaternion(root.getWorldQuaternion(_qa));
    const hang = THREE.MathUtils.smoothstep(_u.subVectors(_S,_H).normalize().dot(_up),.15,.94);
    const blend = shape ? shape[2]*weight : 0;
    const curl = THREE.MathUtils.lerp(.26+.73*hang,shape?.[0] ?? 0,blend);
    const fan = THREE.MathUtils.lerp(.065-.044*hang,shape?.[1] ?? 0,blend);
    articulateHand((n,q) => {
      const b = bones[n];
      if (b) b.quaternion.slerp(_qa.copy(rest[b.parent.name]).invert().multiply(q).multiply(rest[n]),relaxed);
    },s,sign,curl,fan);
  } else {
    for (const [name] of fingers[s]) clampJoint(root,bones,rest,name);
  }
}
const WRIST = ['X', [-6,6], 'Z', [-40,40], 'Y', [-20,20]];

const ORDER = ['~spine', 'neck_01', 'Head',
  ...['l', 'r'].flatMap((s) => [`!calf_${s}`, `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`, `clavicle_${s}`, `!lowerarm_${s}`, `lowerarm_${s}`, `hand_${s}`])];

const TOUCH_MAT_PITCH = 2.695; // rad from the rest pelvis, at the bottom of the respect squat
/** Put knees and elbows on their hinge, then pull every joint inside LIMITS, parent first. */
export function clampPose(root, bones, rest, torsoReady = false, hingesSolved = false, action = null) {
  root.updateMatrixWorld(true);
  const name = action?.getClip().name;
  const weight = name && kabaddiClip(name) ? action.getEffectiveWeight() : 0;
  // In a four-player huddle a full bow puts every head at the same point.
  if (weight && name.startsWith('KB_cel_team_huddle__'))
    hingePelvis(bones,rest,[bones.thigh_l,bones.thigh_r],-.35*weight);
  if (weight && name==='KB_cel_touch_mat') {
    const t = action.time;
    const dip = weight*THREE.MathUtils.smoothstep(t,.3,.75)*(1-THREE.MathUtils.smoothstep(t,1,1.52));
    if (dip) {
      squat(root,bones,rest,dip);
      // Bow to a set pelvis pitch, whatever lean the clip brings, or the hips run out of flexion and the feet slide.
      const q = bones.pelvis.quaternion.clone().multiply(rest.pelvis.clone().invert());
      hingePelvis(bones,rest,[bones.thigh_l,bones.thigh_r],(TOUCH_MAT_PITCH-2*Math.atan2(q.x,q.w))*dip);
    }
  }
  let moved = 0;
  for (const n of ORDER) {
    if (n === '~spine') { if (!torsoReady) spreadSpine(root, bones, rest); }
    else if (n[0] === '!') {
      if (weight && n.startsWith('!lowerarm')) gesture(root,bones,rest,name,action.time,n.at(-1),weight);
      if (!hingesSolved) fixHinge(root, bones, rest, n.slice(1));
    }
    else moved += clampJoint(root, bones, rest, n);
  }
  for (const s of ['l','r']) {
    const sign = s==='l' ? 1 : -1;
    if (!hingesSolved) unwindArm(root,bones,rest,s,sign);
    finishHand(root,bones,rest,s,sign,weight && handShape(name,action.time,s),weight);
  }
  const separated = separateLimbs(root,bones,rest);
  if (separated) moved++;
  if (weight) supportFeet(root,bones,rest,weight);
  // Legs, then arms, clear the body last, once nothing else will move the legs or trunk.
  const shape = shapeOf(root), legs = shape ? separateLegs(bones,shape,n => inRange(root,bones,rest,n)) : 0;
  if (legs) moved++;
  if (weight || separated || legs) for (const n of ['foot_l','ball_l','foot_r','ball_r']) if (bones[n]) clampJoint(root,bones,rest,n);
  if (shape && separateArms(bones,shape,memoryOf(root))) moved++;
  return moved;
}

// Clips are authored on the reference body (raid/assets/athlete.glb), whose leg (hip to
// ankle) is CLIP_LEG metres; test/anatomy.test.mjs keeps this number honest. On a body with
// other proportions the clip's hip height and travel must scale with the leg, or a shorter
// body hangs its hips too high and locks its knees.
export const CLIP_LEG = 0.888;
export function legLength(bones) {
  const p = (n) => bones[n].getWorldPosition(new THREE.Vector3());
  bones.thigh_l.parent.updateWorldMatrix(true, true);
  return p('thigh_l').distanceTo(p('calf_l')) + p('calf_l').distanceTo(p('foot_l'));
}
// On the clip rig the pelvis bone sits this far above the hip joints; a body whose pelvis bone sits
// elsewhere would carry its legs that much higher or lower (feet in the air or in the mat).
export const CLIP_PELVIS_ABOVE_HIP = -0.022, CLIP_ANKLE = 0.086; // and its ankle stands this high at rest
/** How to play the clips on this body: their translation scaled by the leg, the pelvis moved to the body's own hip offset. */
export function clipFit(bones) {
  const p = (n) => bones[n].getWorldPosition(new THREE.Vector3());
  const ratio = legLength(bones) / CLIP_LEG;
  const lift = p('pelvis').y - (p('thigh_l').y + p('thigh_r').y) / 2 - ratio * CLIP_PELVIS_ABOVE_HIP + p('foot_l').y - ratio * CLIP_ANKLE;
  const up = new THREE.Vector3(0, lift, 0).applyQuaternion(bones.pelvis.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
  return { ratio, offset: up.toArray() };
}
const FITTED = new WeakMap();
/** The clip with its root and pelvis translation scaled by `ratio` and the pelvis moved by `offset` (cached). */
export function fitClip(clip, ratio, offset = [0, 0, 0]) {
  if (!kabaddiClip(clip.name) && Math.abs(ratio - 1) < 0.005 && offset.every((v) => Math.abs(v) < 0.002)) return clip;
  const key = ratio.toFixed(3) + offset.map((v) => v.toFixed(3)).join(), cache = FITTED.get(clip) || {};
  FITTED.set(clip, cache);
  if (!cache[key]) {
    const c = clip.clone();
    if (kabaddiClip(c.name)) easeReversals(c);
    for (const t of c.tracks) {
      if (/^(root|pelvis)\.position$/.test(t.name)) t.values = t.values.map((v) => v * ratio);
      if (t.name === 'pelvis.position') t.values = t.values.map((v, i) => v + offset[i % 3]);
    }
    cache[key] = c;
  }
  return cache[key];
}

// A second arm solve after both partners have been placed only needs to
// repair the elbow and wrist. Never reapply the body's hip/spine pass.
export function constrainReach({root,bones,rest},s) {
  fixHinge(root,bones,rest,'lowerarm_'+s);
  clampJoint(root,bones,rest,'lowerarm_'+s);
  finishHand(root,bones,rest,s,s==='l'?1:-1,null,0);
}
