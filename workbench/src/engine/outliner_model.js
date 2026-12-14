// Pure scene-graph helpers for the Scene tab (World Outliner). No DOM; tested in node.
import * as THREE from 'three';

export const KINDS = ['Mesh', 'Skinned', 'Light', 'Group', 'Camera', 'Helper', 'Bone'];

export function kindOf(o) {
  if (o.isBone) return 'Bone';
  if (o.isSkinnedMesh) return 'Skinned';
  if (o.isLight) return 'Light';
  if (o.isCamera) return 'Camera';
  if (o.isLine || o.isPoints || /Helper$/.test(o.type || '')) return 'Helper';
  if (o.isMesh || o.isSprite) return 'Mesh';
  return 'Group';
}

export function triCount(g) {
  if (!g || !g.attributes?.position) return 0;
  const n = g.index ? g.index.count : g.attributes.position.count;
  const dr = g.drawRange;
  const used = dr && Number.isFinite(dr.count) ? Math.min(n, dr.count) : n;
  return Math.floor(used / 3);
}

// Triangles one object draws by itself (instanced meshes count every instance).
export function ownTris(o) {
  if (!(o.isMesh) || !o.geometry) return 0;
  return triCount(o.geometry) * (o.isInstancedMesh ? o.count : 1);
}

export function displayName(o, idx = 0) {
  return o.name || `${o.type || kindOf(o)} ${idx}`;
}

// Depth-first list of what the outliner shows. Bones (and anything under them)
// are skipped unless showBones; with a filter, matches are listed with their
// ancestors and collapse is ignored so a hit is never hidden.
// opts: { showBones, filter, isOpen(obj, depth) -> bool, skip(obj) -> bool }
export function flattenTree(root, opts = {}) {
  const { showBones = false, filter = '', isOpen = () => true, skip = () => false } = opts;
  const q = String(filter).trim().toLowerCase();
  const keep = (o) => !skip(o) && (showBones || !o.isBone);
  const subTris = new Map(), hit = new Map();
  (function sum(o, idx) {
    let t = ownTris(o), m = !!q && displayName(o, idx).toLowerCase().includes(q);
    o.children.forEach((c, i) => { if (!keep(c)) return; sum(c, i); t += subTris.get(c); if (hit.get(c)) m = true; });
    subTris.set(o, t); hit.set(o, m);
  })(root, 0);
  const out = [];
  (function walk(o, depth, idx) {
    if (q && !hit.get(o)) return;
    const kids = o.children.filter(keep);
    const kind = kindOf(o);
    out.push({ obj: o, depth, kind, tris: kind === 'Mesh' || kind === 'Skinned' ? ownTris(o) : subTris.get(o), name: displayName(o, idx), kids: kids.length });
    if (!kids.length || (!q && !isOpen(o, depth))) return;
    o.children.forEach((c, i) => { if (keep(c)) walk(c, depth + 1, i); });
  })(root, 0, 0);
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
// A capsule (three's CapsuleGeometry runs along +Y) spanning two points.
export function capsuleBetween(a, b, radius = 0.05) {
  const d = new THREE.Vector3().subVectors(b, a);
  const length = d.length();
  const quaternion = new THREE.Quaternion();
  if (length > 1e-9) quaternion.setFromUnitVectors(UP, d.clone().divideScalar(length));
  return { center: new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), length, quaternion, radius };
}

// Athlete collision approximation: bone pairs by name (contract/athlete.contract.json) and radius in metres at build 1x.
export const CAPSULES = [
  ['pelvis', 'neck_01', 0.15, 'torso'],
  ['neck_01', 'Head', 0.06, 'neck'],
  ['upperarm_l', 'lowerarm_l', 0.05, 'upper arm L'], ['lowerarm_l', 'hand_l', 0.045, 'forearm L'],
  ['upperarm_r', 'lowerarm_r', 0.05, 'upper arm R'], ['lowerarm_r', 'hand_r', 0.045, 'forearm R'],
  ['thigh_l', 'calf_l', 0.08, 'thigh L'], ['calf_l', 'foot_l', 0.06, 'shin L'], ['foot_l', 'ball_l', 0.045, 'foot L'],
  ['thigh_r', 'calf_r', 0.08, 'thigh R'], ['calf_r', 'foot_r', 0.06, 'shin R'], ['foot_r', 'ball_r', 0.045, 'foot R'],
];

// Court markings from D.arenas[key].court as 2D segments on the floor (x along the court, z across).
export function courtLines(c) {
  const L = c.halfL, W = c.halfW, HW = c.halfW + (c.lobby || 0);
  const rect = (x0, z0, x1, z1) => [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
  return {
    boundary: rect(-L, -W, L, W),
    lobby: c.lobby ? [...rect(-L, -HW, L, -W), ...rect(-L, W, L, HW)] : [],
    midline: [[0, -HW, 0, HW]],
    baulk: [[-c.baulk, -W, -c.baulk, W], [c.baulk, -W, c.baulk, W]],
    bonus: [[-c.bonus, -W, -c.bonus, W], [c.bonus, -W, c.bonus, W]],
  };
}
