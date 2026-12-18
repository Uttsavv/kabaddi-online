// A body's own volumes, fitted to its skin, and a pass that keeps its limbs out of them.
// Each part is a tapered capsule along [bone, child bone]; the trunk is wider than deep
// and its spine runs near the back, so its parts are two capsules side by side, moved
// forward to sit between chest and back. Everything is fitted once per body in bind space,
// so it does not matter what pose the body is in when it is first asked for.
import * as THREE from 'three';

export const PARTS = {
  upperarm_l: ['upperarm_l', 'lowerarm_l'], upperarm_r: ['upperarm_r', 'lowerarm_r'],
  lowerarm_l: ['lowerarm_l', 'hand_l'], lowerarm_r: ['lowerarm_r', 'hand_r'],
  hand_l: ['hand_l', 'middle_02_l'], hand_r: ['hand_r', 'middle_02_r'],
  thigh_l: ['thigh_l', 'calf_l'], thigh_r: ['thigh_r', 'calf_r'],
  calf_l: ['calf_l', 'foot_l'], calf_r: ['calf_r', 'foot_r'],
  foot_l: ['foot_l', 'ball_l'], foot_r: ['foot_r', 'ball_r'],
  belly: ['pelvis', 'spine_02'], chest: ['spine_02', 'neck_01'], head: ['Head', 'Head'],
};
const TRUNK = { belly: true, chest: true };
/** The part a bone's skin belongs to. */
export const partOf = (bone) => /^(index|middle|ring|pinky|thumb)_/.test(bone) ? 'hand' + bone.slice(-2)
  : /^ball_/.test(bone) ? 'foot' + bone.slice(-2)
  : /^(pelvis|spine_01)$/.test(bone) ? 'belly' : /^(spine_0[23]|clavicle_[lr])$/.test(bone) ? 'chest'
  : bone === 'Head' ? 'head' : PARTS[bone] ? bone : null;

const pct = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))] || 0; };
const SHAPES = new WeakMap();

/** Volumes of the body skinned by `mesh`: { part: { r0, r1, offset?, centre? } } in bind units. */
export function bodyShape(mesh, worn = []) {
  if (SHAPES.has(mesh.geometry)) return SHAPES.get(mesh.geometry);
  const { skeleton, geometry, bindMatrix } = mesh, names = skeleton.bones.map((b) => b.name);
  const bind = {}, rot = {};
  skeleton.bones.forEach((b, i) => {
    const m = new THREE.Matrix4().copy(skeleton.boneInverses[i]).invert(), p = new THREE.Vector3(), q = new THREE.Quaternion();
    m.decompose(p, q, new THREE.Vector3());
    bind[b.name] = p; rot[b.name] = q;
  });
  if (!Object.values(PARTS).flat().every((n) => bind[n])) return null;
  const si = geometry.attributes.skinIndex, sw = geometry.attributes.skinWeight, pos = geometry.attributes.position;
  const side = bind.thigh_l.clone().sub(bind.thigh_r).normalize(), up = bind.neck_01.clone().sub(bind.pelvis).normalize();
  const ahead = new THREE.Vector3().crossVectors(side, up).normalize();
  const near = {}, far = {}, lat = {}, fwd = {}, head = [], v = new THREE.Vector3(), d = new THREE.Vector3();
  for (const k in PARTS) { near[k] = []; far[k] = []; lat[k] = []; fwd[k] = []; }
  for (let i = 0; i < si.count; i++) {
    let best = -1, w = 0;
    for (let j = 0; j < 4; j++) if (sw.getComponent(i, j) > w) { w = sw.getComponent(i, j); best = si.getComponent(i, j); }
    const k = partOf(names[best]);
    // A trunk's skin is shared between its bones on some bodies: take what each bone leads.
    if (!k || w < (TRUNK[k] ? 0.4 : 0.7) || (k.startsWith('hand') && names[best] !== k)) continue;
    v.fromBufferAttribute(pos, i).applyMatrix4(bindMatrix);
    const [p, q] = PARTS[k], A = bind[p], B = bind[q];
    if (k === 'head') { head.push(v.clone()); continue; }
    d.subVectors(B, A);
    const u = THREE.MathUtils.clamp(v.clone().sub(A).dot(d) / d.lengthSq(), 0, 1), off = v.clone().sub(A).addScaledVector(d, -u);
    if (TRUNK[k]) { lat[k].push(off.dot(side)); fwd[k].push(off.dot(ahead)); }
    else if (u < 0.35) near[k].push(off.length());
    else if (u > 0.65) far[k].push(off.length());
  }
  const shape = {};
  for (const k in PARTS) {
    if (TRUNK[k]) {
      const lo = pct(fwd[k], 0.1), hi = pct(fwd[k], 0.9), r = (hi - lo) / 2, half = Math.max(0, (pct(lat[k], 0.9) - pct(lat[k], 0.1)) / 2 - r);
      const inv = rot[PARTS[k][0]].clone().invert();
      shape[k] = { r0: r, r1: r, offset: [1, -1].map((s) => ahead.clone().multiplyScalar((lo + hi) / 2).addScaledVector(side, s * half).applyQuaternion(inv)),
        frame: inv.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, new THREE.Vector3().crossVectors(ahead, side), ahead))) };
    } else if (k === 'head') {
      const c = head.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(head.length), r = pct(head.map((p) => p.distanceTo(c)), 0.5);
      shape[k] = { r0: r, r1: r, centre: c.sub(bind.Head).applyQuaternion(rot.Head.clone().invert()) };
    } else shape[k] = { r0: pct(near[k], 0.5), r1: pct(far[k].length ? far[k] : near[k], 0.5) };
  }
  // How far a standing foot's volumes sit above the mat: the sole is wherever a foot is lowest by this.
  let floor = Infinity;
  for (const m of [mesh, ...worn]) {
    const at = m.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) floor = Math.min(floor, v.fromBufferAttribute(at, i).applyMatrix4(m.bindMatrix).dot(up));
  }
  shape.sole = Math.min(...['foot_l', 'foot_r'].flatMap((k) => PARTS[k].map((b, i) => bind[b].dot(up) - (i ? shape[k].r1 : shape[k].r0)))) - floor;
  // where a straight middle finger ends, in the hand's frame: a clip with no finger keys plays it straight
  shape.tip = Object.fromEntries(['l', 'r'].filter((x) => bind['middle_04_leaf_' + x]).map((x) =>
    [x, bind['middle_04_leaf_' + x].clone().sub(bind['hand_' + x]).applyQuaternion(rot['hand_' + x].clone().invert())]));
  SHAPES.set(mesh.geometry, shape);
  return shape;
}

const _q = new THREE.Quaternion(), _s = new THREE.Vector3();
/** Posed volumes in world space: { part: [[start, end, r0, r1], ...] }, each part's radii times `fill`. */
export function volumes(bones, shape, fill = 1) {
  const out = {}, scale = bones.pelvis.getWorldScale(_s).y;
  for (const [k, [p, q]] of Object.entries(PARTS)) {
    const { r0, r1, offset, centre } = shape[k], A = bones[p].getWorldPosition(new THREE.Vector3()), B = bones[q].getWorldPosition(new THREE.Vector3());
    if (centre) { bones.Head.localToWorld(A.copy(centre)); B.copy(A); }
    const R0 = r0 * fill * scale, R1 = r1 * fill * scale;
    if (offset) {
      bones[p].getWorldQuaternion(_q);
      out[k] = offset.map((o) => { const w = o.clone().applyQuaternion(_q).multiplyScalar(scale); return [A.clone().add(w), B.clone().add(w), R0, R1]; });
    } else out[k] = [[A, B, R0, R1]];
  }
  return out;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
/** How deep (world units) a sphere of radius `r` at `p` is inside a part; under 0 outside. Also leaves the push direction in `normal`. */
export function depthIn(p, r, caps, normal) {
  let best = -Infinity;
  for (const [A, B, r0, r1] of caps) {
    const d = _c.subVectors(B, A), L = d.lengthSq(), u = L > 1e-12 ? THREE.MathUtils.clamp(_a.subVectors(p, A).dot(d) / L, 0, 1) : 0;
    _b.copy(A).addScaledVector(d, u);
    const dist = _b.distanceTo(p), depth = r + r0 + (r1 - r0) * u - dist;
    if (depth > best) { best = depth; if (normal) { normal.subVectors(p, _b); if (normal.lengthSq() < 1e-12) normal.set(0, 1, 0); normal.normalize(); } }
  }
  return best;
}

// Where a limb is checked: [part, along it], and what it must stay out of.
const ARM_SAMPLES = [['upperarm', 0.6], ['upperarm', 0.85], ['lowerarm', 0], ['lowerarm', 0.3], ['lowerarm', 0.6], ['lowerarm', 1], ['hand', 0.5], ['hand', 1]];
const LEG_SAMPLES = [['thigh', 0.45], ['thigh', 0.7], ['calf', 0], ['calf', 0.3], ['calf', 0.6]];
const other = (s) => (s === 'l' ? 'r' : 'l');
const ARM_KEEP_OUT = (s) => ['chest', 'belly', 'head', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'upperarm_' + other(s), 'lowerarm_' + other(s)];
const LEG_KEEP_OUT = (s) => ['thigh_' + other(s), 'calf_' + other(s)];
// Skin may press this far (bind units) into another part, as flesh does on contact.
export const PRESS = 0.008;

// Fingertips reach past the palm's capsule, so they are checked on their own.
const TIPS = ['index_04_leaf', 'middle_04_leaf', 'pinky_04_leaf', 'thumb_03'], TIP = 0.012;
function samples(bones, shape, s, list, scale) {
  const out = list.map(([seg, u]) => {
    const [p, q] = PARTS[seg + '_' + s], { r0, r1 } = shape[seg + '_' + s];
    // A raised upper arm lies against the side of the head, as it does in a high five; hands
    // meet the other wrist in a clap or a namaste.
    const skip = seg === 'upperarm' ? 'head' : seg === 'hand' || u >= 1 ? 'lowerarm_' + other(s) : null;
    return [bones[p].getWorldPosition(new THREE.Vector3()).lerp(bones[q].getWorldPosition(_a), u), (r0 + (r1 - r0) * u) * scale, skip];
  });
  if (list === ARM_SAMPLES) for (const n of TIPS) if (bones[n + '_' + s]) out.push([bones[n + '_' + s].getWorldPosition(new THREE.Vector3()), TIP * scale, 'lowerarm_' + other(s)]);
  return out;
}
// A limb deep inside a part comes out on its own side of the body and a little forward,
// so the way out does not flip as the limb crosses the part's axis, and stays across the
// arm (straight forward would run along an arm that reaches forward, and give no lever).
function contacts(points, vols, keep, press, ahead) {
  const out = [], n = new THREE.Vector3();
  // Each capsule on its own: taking the deepest of two would switch normals where they tie.
  for (const [p, r, skip] of points) for (const k of keep) if (k !== skip) for (const cap of vols[k]) {
    const depth = depthIn(p, r, [cap], n) - press;
    if (depth <= 0) continue;
    if (ahead) {
      const w = THREE.MathUtils.smoothstep(depth / (r + cap[2]), 0.2, 0.7);
      n.multiplyScalar(1 - w).addScaledVector(ahead, w).normalize();
    }
    out.push([p, n.clone(), depth]);
  }
  return out;
}
const depthOf = (points, vols, keep) => Math.max(0, ...contacts(points, vols, keep, 0).map((c) => c[2]));
function turnWorld(bone, q) {
  bone.getWorldQuaternion(_q).premultiply(q);
  bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(_q));
  bone.updateMatrixWorld(true);
}

const _r = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Quaternion();
// Radians: the most an arm may be swung clear, and how far per frame a swing may move
// toward the one this frame's pose needs on its own.
const MAX_SWING = 1.2, FOLLOW = 0.1, UP = new THREE.Vector3(0, 1, 0), JOINED = 0.12;
/**
 * Swing each arm about its shoulder until no part of it is inside the trunk, head, legs or
 * the other arm. Solved from the clip's own arm, each frame the same for the same pose. A
 * swing jumps where the pose's contacts switch, so `memory` carries last frame's swing and
 * moves it toward this frame's by at most FOLLOW: the arm slides into the new answer.
 * Returns how many arms moved.
 */
export function separateArms(bones, shape, memory = {}) {
  const scale = bones.pelvis.getWorldScale(_s).y, press = PRESS * scale;
  const chest = bones.spine_02.getWorldQuaternion(new THREE.Quaternion()).multiply(shape.chest.frame);
  const id = new THREE.Quaternion(), mat = floorUnder(bones, shape, scale);
  // Hands held together (a clap, a namaste) stay together: swinging either arm would part them.
  const joined = bones.hand_l.getWorldPosition(_w).distanceTo(bones.hand_r.getWorldPosition(_r)) < JOINED * scale;
  let moved = 0;
  for (const s of ['l', 'r']) {
    const U = bones['upperarm_' + s], keep = ARM_KEEP_OUT(s), q0 = U.quaternion.clone();
    const ahead = new THREE.Vector3(s === 'l' ? 1 : -1, 0, 0.4).normalize().applyQuaternion(chest);
    // the mat is a part too: an arm swung clear of the body must not go into it
    const hits = () => {
      const pts = samples(bones, shape, s, ARM_SAMPLES, scale), found = contacts(pts, volumes(bones, shape), keep, press, ahead);
      if (shape.tip[s]) pts.push([bones['hand_' + s].localToWorld(shape.tip[s].clone()), TIP * scale]);
      for (const [p, r] of pts) if (r - p.y + mat > press) found.push([p, UP, r - p.y + mat - press]);
      return found;
    };
    const set = (q) => { U.quaternion.copy(q).multiply(q0); U.updateMatrixWorld(true); };
    const solve = (from, steps = 12) => {
      set(from);
      for (let k = 0; k < steps; k++) {
        const found = hits();
        if (!found.length) break;
        U.getWorldPosition(_w);
        const turn = new THREE.Vector3();
        for (const [p, n, depth] of found) {
          // a push along the arm has no lever: it would take a huge swing to answer a small contact
          const reach = _r.subVectors(p, _w).length(), axis = _r.cross(n), lever = axis.length();
          if (lever > 1e-4) turn.addScaledVector(axis, depth / lever / Math.max(lever, 0.5 * reach));
        }
        const angle = Math.min(0.2, turn.length());
        if (angle < 1e-4) break;
        turnWorld(U, _t.setFromAxisAngle(turn.normalize(), angle));
      }
      const swing = U.quaternion.clone().multiply(q0.clone().invert());
      if (swing.angleTo(id) > MAX_SWING) swing.slerp(id, 1 - MAX_SWING / swing.angleTo(id));
      return swing;
    };
    const want = joined ? id : solve(id), clear = !joined && !hits().length, last = memory[s];
    let swing = last ? last.clone() : want.clone();
    const gap = swing.angleTo(want);
    swing.slerp(want, gap > FOLLOW ? FOLLOW / gap : 1);
    // Still on its way to a clear arm: push out of what it passes on the way, as long as the
    // arm keeps closing on where it is going (an arm caught on the far side of the body
    // goes back through it rather than stay there).
    if (gap > FOLLOW && clear) {
      const pushed = solve(swing, 4);
      if (pushed.angleTo(want) < gap - FOLLOW / 2) swing = pushed;
    }
    set(swing);
    memory[s] = swing;
    if (swing.angleTo(id) > 1e-3) moved++;
  }
  return moved;
}

// The body is set on the mat after it is posed: where feet have sunk below y = 0, so will the mat.
function floorUnder(bones, shape, scale) {
  const v = volumes(bones, shape);
  let low = 0;
  for (const k of ['foot_l', 'foot_r']) for (const [A, B, r0, r1] of v[k]) low = Math.min(low, A.y - r0, B.y - r1);
  return Math.min(0, low - shape.sole * scale);
}

/** Swing each knee about its hip-ankle line, feet planted, until the legs are clear of each other. Returns how many legs moved. */
export function separateLegs(bones, shape, allowed = () => true) {
  const scale = bones.pelvis.getWorldScale(_s).y, press = PRESS * scale;
  let moved = 0;
  for (const s of ['l', 'r']) {
    const T = bones['thigh_' + s], F = bones['foot_' + s], keep = LEG_KEEP_OUT(s);
    const depth = () => depthOf(samples(bones, shape, s, LEG_SAMPLES, scale), volumes(bones, shape), keep);
    let d0 = depth();
    if (d0 <= press) continue;
    const q0 = T.quaternion.clone(), foot = F.getWorldQuaternion(new THREE.Quaternion());
    const hip = T.getWorldPosition(new THREE.Vector3()), axis = F.getWorldPosition(new THREE.Vector3()).sub(hip).normalize();
    // Knees part outward: turn the way that takes this knee away from the other one.
    const knee = bones['calf_' + s].getWorldPosition(new THREE.Vector3()), away = knee.clone().sub(bones['calf_' + other(s)].getWorldPosition(_a));
    const sg = new THREE.Vector3().crossVectors(axis, knee.clone().sub(hip)).dot(away) > 0 ? 1 : -1;
    const at = (deg) => { T.quaternion.copy(q0); T.updateMatrixWorld(true); turnWorld(T, _t.setFromAxisAngle(axis, sg * deg * Math.PI / 180)); return allowed(T.name) ? depth() : Infinity; };
    let best = { d: d0, q: q0 }, lo = 0, hi = 0;
    for (let deg = 4; deg <= 48; deg += 4) { const d = at(deg); if (d <= press) { hi = deg; break; } lo = deg; if (d < best.d) best = { d, q: T.quaternion.clone() }; }
    if (hi) {
      for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (at(mid) <= press) hi = mid; else lo = mid; }
      at(hi); best = { d: press, q: T.quaternion.clone() };
    }
    T.quaternion.copy(best.q); T.updateMatrixWorld(true);
    F.quaternion.copy(F.parent.getWorldQuaternion(_q).invert().multiply(foot)); F.updateMatrixWorld(true);
    moved++;
  }
  return moved;
}

const BODIES = new WeakMap(), MEMORY = new WeakMap();
/** Per-body state separateArms carries from frame to frame. */
export const memoryOf = (root) => { if (!MEMORY.has(root)) MEMORY.set(root, {}); return MEMORY.get(root); };
/** The fitted shape of the skinned body under `root`, if it has one. */
export function shapeOf(root) {
  if (!BODIES.has(root)) {
    let mesh = null;
    const worn = [];
    root.traverse((o) => { if (!mesh && o.isSkinnedMesh && /SuperHero/i.test(o.name)) mesh = o; else if (/^Shoes/.test(o.name) && o.isSkinnedMesh) worn.push(o); });
    BODIES.set(root, mesh && bodyShape(mesh, worn));
  }
  return BODIES.get(root);
}

// Closest points of segments [p1,q1] and [p2,q2]: written to c1 and c2; returns [s, t] along each.
export function closestPoints(p1, q1, p2, q2, c1, c2) {
  const d1 = new THREE.Vector3().subVectors(q1, p1), d2 = new THREE.Vector3().subVectors(q2, p2), r = new THREE.Vector3().subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), clamp = THREE.MathUtils.clamp;
  let s = 0, t = 0;
  if (a < 1e-12 && e < 1e-12) s = t = 0;
  else if (a < 1e-12) t = clamp(f / e, 0, 1);
  else {
    const c = d1.dot(r);
    if (e < 1e-12) s = clamp(-c / a, 0, 1);
    else {
      const b = d1.dot(d2), den = a * e - b * b;
      s = den > 1e-12 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  c1.copy(p1).addScaledVector(d1, s); c2.copy(p2).addScaledVector(d2, t);
  return [s, t];
}

// What of a body another body can't move into. Arms are left to reach and hold.
export const SOLID = ['belly', 'chest', 'head', 'thigh_l', 'thigh_r'];
/**
 * How far to move each of a group of bodies across the mat so their trunks, heads and
 * thighs don't overlap: one horizontal Vector3 per body. `roots` are the bodies' roots;
 * each gets half of every push it shares. Contact up to `press` (world units) is allowed.
 */
export function separation(roots, press = 0.02) {
  const shapes = roots.map(shapeOf), bones = roots.map((r) => { const b = {}; r.traverse((o) => { if (o.isBone) b[o.name] = o; }); return b; });
  const vols = roots.map((r, i) => shapes[i] && volumes(bones[i], shapes[i]));
  const push = roots.map(() => new THREE.Vector3()), c1 = new THREE.Vector3(), c2 = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < roots.length; i++) for (let j = i + 1; j < roots.length; j++) {
    if (!vols[i] || !vols[j]) continue;
    for (const x of SOLID) for (const [A1, B1, a0, a1] of vols[i][x]) for (const y of SOLID) for (const [A2, B2, b0, b1] of vols[j][y]) {
      const [s, t] = closestPoints(A1, B1, A2, B2, c1, c2);
      const depth = a0 + (a1 - a0) * s + b0 + (b1 - b0) * t - c1.distanceTo(c2) - press;
      if (depth <= 0) continue;
      n.subVectors(c1, c2).setY(0);
      if (n.lengthSq() < 1e-8) n.subVectors(roots[i].position, roots[j].position).setY(0);
      if (n.lengthSq() < 1e-8) n.set(1, 0, 0);
      n.normalize().multiplyScalar(depth / 2);
      push[i].add(n); push[j].sub(n);
    }
  }
  return push;
}

/**
 * Arms that hold another player wrap around them: swing each elbow about its shoulder-wrist
 * line, hand kept where it is, until the arm is clear of `others` (posed volumes of other
 * bodies) and its own trunk. Returns how many arms moved.
 */
export function wrapArms(bones, shape, others) {
  const scale = bones.pelvis.getWorldScale(_s).y, press = PRESS * scale * 2;
  let moved = 0;
  for (const s of ['l', 'r']) {
    const U = bones['upperarm_' + s], H = bones['hand_' + s];
    const arm = [['upperarm', 0.6], ['upperarm', 0.9], ['lowerarm', 0], ['lowerarm', 0.35], ['lowerarm', 0.7]];
    const depth = () => {
      const pts = samples(bones, shape, s, arm, scale), own = volumes(bones, shape);
      let d = depthOf(pts, own, ['chest', 'belly', 'head']);
      for (const v of others) d = Math.max(d, depthOf(pts, v, SOLID));
      return d;
    };
    const d0 = depth();
    if (d0 <= press) continue;
    const q0 = U.quaternion.clone(), hand = H.getWorldQuaternion(new THREE.Quaternion());
    const axis = H.getWorldPosition(new THREE.Vector3()).sub(U.getWorldPosition(_w)).normalize();
    const at = (deg) => { U.quaternion.copy(q0); U.updateMatrixWorld(true); turnWorld(U, _t.setFromAxisAngle(axis, deg * Math.PI / 180)); return depth(); };
    // the elbow goes out the way that clears it soonest; the smallest swing that does
    let best = { d: d0, deg: 0 };
    for (let deg = 6; deg <= 120 && best.d > press; deg += 6) for (const sg of [1, -1]) {
      const d = at(sg * deg);
      if (d < best.d - 1e-4) best = { d, deg: sg * deg };
    }
    if (best.d <= press && best.deg) {
      let lo = best.deg - Math.sign(best.deg) * 6, hi = best.deg;
      for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (at(mid) <= press) hi = mid; else lo = mid; }
      best.deg = hi;
    }
    at(best.deg);
    H.quaternion.copy(H.parent.getWorldQuaternion(_q).invert().multiply(hand)); H.updateMatrixWorld(true);
    if (best.deg) moved++;
  }
  return moved;
}

const BONES = new WeakMap();
/** Height (world) of the lowest point of the body's volumes, hands and feet aside (they press on the mat); Infinity without a fitted body. */
export function lowestPoint(root) {
  const shape = shapeOf(root);
  if (!shape) return Infinity;
  if (!BONES.has(root)) { const b = {}; root.traverse((o) => { if (o.isBone) b[o.name] = o; }); BONES.set(root, b); }
  root.updateMatrixWorld(true);
  let low = Infinity;
  for (const [k, caps] of Object.entries(volumes(BONES.get(root), shape))) if (!/^(hand|foot)/.test(k)) for (const [A, B, r0, r1] of caps) low = Math.min(low, A.y - r0, B.y - r1);
  return low;
}
