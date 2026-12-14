// The standard human for every body and every clip in the repo.
//
// Joint angles are measured the same way for any body that meets the bone contract: each
// bone's rotation away from its rest pose, taken relative to its parent and expressed in
// the character's own axes (+X the athlete's left, +Y up, +Z forward), split into a twist
// about the joint's long axis and a swing about the other two. LIMITS are human ranges of
// motion in those terms; clampPose() pulls a posed skeleton back inside them after every
// clip, procedural lean and IK has been applied, so no layer can produce a broken joint.
import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// [twist axis, [min,max] twist, swing axis A, [min,max], swing axis B, [min,max]] in degrees.
// Signs: a positive swing about +X tips a bone that points up forward (spine flexion) and
// a bone that points down backward (knee flexion); a positive twist about +Z rolls the
// sole; ranges that are not symmetric give the left and right side their own numbers.
// Spine limits are per vertebra bone; the whole back gets SPINE_TOTAL, spread evenly (a
// back bends along its length, a hunch is all of it at one vertebra).
const SPINE_TOTAL = ['Y', [-40, 40], 'X', [-25, 40], 'Z', [-30, 30]];
const SPINE = ['Y', [-16, 16], 'X', [-11, 18], 'Z', [-14, 14]]; // a third of SPINE_TOTAL, plus what twist and bend add to each other
const side = (s, l, r) => (s === 'l' ? l : r);
export const LIMITS = {
  spine_01: SPINE, spine_02: SPINE, spine_03: SPINE,
  neck_01: ['Y', [-35, 35], 'X', [-35, 35], 'Z', [-25, 25]],
  Head: ['Y', [-40, 40], 'X', [-25, 25], 'Z', [-20, 20]],
  ...Object.fromEntries(['l', 'r'].flatMap((s) => [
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

const _qr = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _j = new THREE.Quaternion();
const _tw = new THREE.Quaternion(), _sw = new THREE.Quaternion(), _rv = new THREE.Vector3();
const R2D = 180 / Math.PI, D2R = Math.PI / 180;

function decompose(j, axisName, a, b) {
  const ax = AX[axisName];
  const d = j.x * ax.x + j.y * ax.y + j.z * ax.z;
  _tw.set(ax.x * d, ax.y * d, ax.z * d, j.w);
  if (_tw.lengthSq() < 1e-12) _tw.identity(); else _tw.normalize();
  _sw.copy(j).multiply(_tw.clone().invert());
  if (_sw.w < 0) { _sw.x = -_sw.x; _sw.y = -_sw.y; _sw.z = -_sw.z; _sw.w = -_sw.w; }
  if (_tw.w < 0) { _tw.x = -_tw.x; _tw.y = -_tw.y; _tw.z = -_tw.z; _tw.w = -_tw.w; }
  const tw = 2 * Math.atan2(_tw.x * ax.x + _tw.y * ax.y + _tw.z * ax.z, _tw.w) * R2D;
  const sAng = 2 * Math.acos(Math.min(1, _sw.w)), s = Math.sqrt(Math.max(0, 1 - _sw.w * _sw.w));
  _rv.set(0, 0, 0); if (s > 1e-6) _rv.set(_sw.x / s, _sw.y / s, _sw.z / s).multiplyScalar(sAng * R2D);
  return [tw, _rv.dot(AX[a]), _rv.dot(AX[b])];
}

// Joint rotation of `name` relative to its parent, in the character's rest axes.
function jointRotation(root, bones, rest, name, out) {
  const b = bones[name], p = b.parent;
  root.getWorldQuaternion(_qr).invert();
  const dc = _qr.clone().multiply(b.getWorldQuaternion(_qc)).multiply(rest[name].clone().invert());
  const dp = _qr.clone().multiply(p.getWorldQuaternion(_qp)).multiply(rest[p.name].clone().invert());
  return out.copy(dp.invert().multiply(dc));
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

function clampJoint(root, bones, rest, n) {
  const b = bones[n]; if (!b || !rest[b.parent?.name]) return 0;
  const L = LIMITS[n];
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
function fixHinge(root, bones, rest, lowerName) {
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

// Spread the back's bend evenly over its three bones and keep the total in the back's range
// (a hunch is all of the bend at one vertebra, with the neck cranked back to look forward).
function spreadSpine(root, bones, rest) {
  const names = ['spine_01', 'spine_02', 'spine_03'], P = bones.pelvis;
  if (names.some((n) => !bones[n] || !rest[n] || !rest[bones[n].parent.name])) return;
  const tot = new THREE.Quaternion();
  for (const n of names) tot.multiply(jointRotation(root, bones, rest, n, _j));
  const L = SPINE_TOTAL, sa = decompose(tot, L[0], L[2], L[4])[1];
  // past the back's range, hinge at the hips as far as the hips can still flex (a flat-backed
  // dive keeps its reach); whatever is left brings the chest up
  const thighs = ['thigh_l', 'thigh_r'].map((n) => bones[n]).filter((t) => t && rest[t.name]);
  const room = Math.min(...thighs.map((t) => decompose(jointRotation(root, bones, rest, t.name, _j), 'Y', 'X', 'Z')[1] - LIMITS[t.name][3][0]));
  const tipDeg = Math.max(0, Math.min(sa - L[3][1], room - 5));
  if (P && rest[P.name] && tipDeg > 0.01) {
    const keep = thighs.map((t) => t.getWorldQuaternion(new THREE.Quaternion()));
    root.getWorldQuaternion(_qr).invert();
    const tip = new THREE.Quaternion().setFromAxisAngle(X, tipDeg * D2R);
    const dP = _qr.clone().multiply(P.getWorldQuaternion(_qp)).multiply(rest[P.name].clone().invert()).multiply(tip);
    const world = root.getWorldQuaternion(_qc).multiply(dP).multiply(rest[P.name]);
    P.quaternion.copy(P.parent.getWorldQuaternion(_qp).invert().multiply(world)); P.updateMatrixWorld(true);
    thighs.forEach((t, i) => { t.quaternion.copy(P.getWorldQuaternion(_qp).invert().multiply(keep[i])); t.updateMatrixWorld(true); });
    tot.premultiply(tip.invert());
  }
  const [tw, sa2, sb] = decompose(tot, L[0], L[2], L[4]);
  _rv.copy(AX[L[2]]).multiplyScalar(clampN(sa2, L[3])).addScaledVector(AX[L[4]], clampN(sb, L[5]));
  const ang = _rv.length() * D2R;
  const total = new THREE.Quaternion().setFromAxisAngle(ang > 1e-9 ? _rv.normalize() : X, ang).multiply(_qb.setFromAxisAngle(AX[L[0]], clampN(tw, L[1]) * D2R));
  const third = new THREE.Quaternion().slerp(total, 1 / 3);
  for (const n of names) setJoint(bones, rest, n, third);
}

const ORDER = ['~spine', 'neck_01', 'Head',
  ...['l', 'r'].flatMap((s) => [`!calf_${s}`, `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`, `clavicle_${s}`, `!lowerarm_${s}`, `lowerarm_${s}`, `hand_${s}`])];

/** Put knees and elbows on their hinge, then pull every joint inside LIMITS, parent first. */
export function clampPose(root, bones, rest) {
  root.updateMatrixWorld(true);
  let moved = 0;
  for (const n of ORDER) {
    if (n === '~spine') spreadSpine(root, bones, rest);
    else if (n[0] === '!') fixHinge(root, bones, rest, n.slice(1));
    else moved += clampJoint(root, bones, rest, n);
  }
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
const FITTED = new WeakMap();
/** The clip with its root and pelvis translation scaled by `ratio` (cached per clip and ratio). */
export function fitClip(clip, ratio) {
  if (Math.abs(ratio - 1) < 0.005) return clip;
  const key = ratio.toFixed(3), cache = FITTED.get(clip) || {};
  FITTED.set(clip, cache);
  if (!cache[key]) {
    const c = clip.clone();
    for (const t of c.tracks) if (/^(root|pelvis)\.position$/.test(t.name)) t.values = t.values.map((v) => v * ratio);
    cache[key] = c;
  }
  return cache[key];
}
