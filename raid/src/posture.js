// Whole-body posture of a posed skeleton, measured the way sports science reports it: knee and hip
// flexion, trunk and shin lean from vertical, where the eyes point, hand height, the centre of mass
// against the feet, and whether the feet stay on the mat. STANCE_RANGES are the targets a ready
// stance must hit (kabaddi/research/human_modelling_for_athletes.md, section 3).
import * as THREE from 'three';

const R2D = 180 / Math.PI;
const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);

export const STANCE_RANGES = {
  raider: { knee: [50, 66], hip: [55, 80], trunkShin: [-4, 14], trunk: [15, 40], gaze: [-20, 8], hand: [0.85, 1.15], elbow: [30, 100], comMargin: [0, 1], width: [0.35, 0.8] },
  defender: { knee: [52, 72], hip: [60, 85], trunkShin: [-2, 18], trunk: [20, 45], gaze: [-15, 12], hand: [0.85, 1.25], elbow: [25, 100], comMargin: [0, 1], width: [0.55, 0.95] },
};
// while one foot is in the air the support leg takes the weight: it bends further and the shin tips
// past the trunk; the stance width and the base of support only count with both feet down
export const STEP_RANGES = { knee: [45, 76], trunkShin: [-10, 20] };

// Winter (2009) segment mass fractions, by the bones at each end of the segment
const SEGMENTS = [['pelvis', 'neck_01', 0.497], ['neck_01', 'Head', 0.081],
  ...['l', 'r'].flatMap((s) => [[`upperarm_${s}`, `lowerarm_${s}`, 0.028], [`lowerarm_${s}`, `hand_${s}`, 0.016], [`hand_${s}`, `hand_${s}`, 0.006],
    [`thigh_${s}`, `calf_${s}`, 0.1], [`calf_${s}`, `foot_${s}`, 0.0465], [`foot_${s}`, `ball_${s}`, 0.0145]])];

// rest: the skeleton's world positions and rotations at its rest pose (posture.rest)
export function restPosture(root, bones) {
  root.updateMatrixWorld(true);
  const p = {}, q = {};
  for (const n in bones) { p[n] = bones[n].getWorldPosition(V()); q[n] = bones[n].getWorldQuaternion(new THREE.Quaternion()); }
  return { p, q, hip: (p.thigh_l.y + p.thigh_r.y) / 2, legLen: p.thigh_l.distanceTo(p.calf_l) + p.calf_l.distanceTo(p.foot_l) };
}

const angle = (a, b) => a.angleTo(b) * R2D;

export function posture(root, bones, rest) {
  root.updateMatrixWorld(true);
  const P = (n) => bones[n].getWorldPosition(V());
  const lat = P('thigh_l').sub(P('thigh_r')).setY(0).normalize();
  const fwd = V().crossVectors(lat, UP).normalize();
  // lean of a vector from vertical in the sagittal plane, forward positive
  const lean = (v) => Math.atan2(v.dot(fwd), v.y) * R2D;
  const sag = (v) => v.clone().addScaledVector(lat, -v.dot(lat));
  const trunkV = P('neck_01').sub(P('pelvis'));
  const m = { trunk: lean(trunkV) };
  const per = ['l', 'r'].map((s) => {
    const hip = P(`thigh_${s}`), knee = P(`calf_${s}`), ank = P(`foot_${s}`), ball = P(`ball_${s}`);
    return {
      knee: 180 - angle(hip.clone().sub(knee), ank.clone().sub(knee)),
      hip: 180 - angle(sag(trunkV), sag(knee.clone().sub(hip))),
      shin: lean(knee.clone().sub(ank)),
      sink: Math.min(ank.y - rest.p[`foot_${s}`].y, ball.y - rest.p[`ball_${s}`].y),
      lift: Math.max(ank.y - rest.p[`foot_${s}`].y, ball.y - rest.p[`ball_${s}`].y),
      elbow: 180 - angle(P(`upperarm_${s}`).sub(P(`lowerarm_${s}`)), P(`hand_${s}`).sub(P(`lowerarm_${s}`))),
      hand: P(`hand_${s}`).y / rest.hip,
    };
  });
  for (const k of ['knee', 'hip', 'shin', 'elbow', 'hand']) m[k] = (per[0][k] + per[1][k]) / 2;
  m.sink = Math.min(per[0].sink, per[1].sink); m.lift = Math.max(per[0].lift, per[1].lift);
  m.trunkShin = m.trunk - m.shin;
  // gaze: the head's own forward axis, carried from rest, as elevation above horizontal
  const hq = bones.Head.getWorldQuaternion(new THREE.Quaternion()).multiply(rest.q.Head.clone().invert());
  const look = FWD.clone().applyQuaternion(hq);
  m.gaze = Math.asin(Math.max(-1, Math.min(1, look.y))) * R2D;
  m.width = P('foot_l').distanceTo(P('foot_r')) / rest.legLen;
  // centre of mass over the base of support: signed distance inside the feet's outline (m)
  const com = V(); let M = 0;
  for (const [a, b, w] of SEGMENTS) { com.addScaledVector(P(a).add(P(b)).multiplyScalar(0.5), w); M += w; }
  com.multiplyScalar(1 / M);
  m.comMargin = supportMargin(['foot_l', 'ball_l', 'ball_r', 'foot_r'].map(P), com);
  return m;
}

// signed distance of p inside the convex hull of the points, on the ground plane
function supportMargin(pts, p) {
  const xs = pts.map((v) => [v.x, v.z]);
  const hull = convexHull(xs);
  let inside = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, az] = hull[i], [bx, bz] = hull[(i + 1) % hull.length];
    const ex = bx - ax, ez = bz - az, len = Math.hypot(ex, ez);
    inside = Math.min(inside, ((p.x - ax) * ez - (p.z - az) * ex) / len * -1);
  }
  return inside;
}
function convexHull(P) {
  const pts = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1)); // counter-clockwise
}

export function outOfRange(m, ranges) {
  return Object.entries(ranges).filter(([k, [lo, hi]]) => !(m[k] >= lo && m[k] <= hi)).map(([k, r]) => `${k} ${m[k].toFixed(2)} not in [${r}]`);
}

// lowest point of the feet's skin (shoes on a dressed body): what actually touches the mat
const SOLES = new WeakMap();
export function soleHeight(meshes) {
  return Math.min(...[].concat(meshes).map(sole));
}
function sole(mesh) {
  const g = mesh.geometry;
  if (!SOLES.has(g)) {
    const foot = mesh.skeleton.bones.map((b) => /^(foot|ball)_[lr]$/.test(b.name)), si = g.attributes.skinIndex, sw = g.attributes.skinWeight, ids = [];
    for (let i = 0; i < si.count; i++) { let w = 0; for (let j = 0; j < 4; j++) if (foot[si.getComponent(i, j)]) w += sw.getComponent(i, j); if (w > 0.5) ids.push(i); }
    SOLES.set(g, ids);
  }
  mesh.updateMatrixWorld(true); const v = V(); let low = Infinity;
  for (const i of SOLES.get(g)) low = Math.min(low, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
  return low;
}
