// Skin must never show through cloth. In the bind pose, find every skin vertex that lies under
// a garment (the garment's surface is right above it along the cloth's normal). Then pose the
// body through every clip, as the game does (clip, clampPose, then pose correctives), and report each such skin
// vertex that has come out through the cloth.
//   node tools/kit-layers.mjs studio/athlete/kit.glb   -> worst clips, worst frames
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { restFrames, clampPose } from '../raid/src/anatomy.js';
import { mixClean } from '../raid/src/clippose.js';
import { correctiveRig, driveCorrectives } from '../raid/src/correctives.js';

export const CLOTH = ['Jersey', 'Shorts', 'Shoes'];
// each layer and what is worn over it: the skin under all the kit, the shirt tucked into the shorts
export const LAYERS = [['Body', CLOTH], ['Jersey', ['Shorts']]];
const UNDER = 0.02, POKE = 0.001, CELL = 0.03, EDGE = 0.02, CONTACT = 0.03, APART = 0.12; // m: how close cloth must be to count as covering; how far out is a poke;
// how far inside an opening skin has to be (at a cuff or collar the arm or neck comes out of the cloth: that is not a poke);
// skin that far apart in the bind pose and this close now is a fold of the body, which hides what is in it

const _v = new THREE.Vector3();
function posed(mesh, idx, out) {
  for (let k = 0; k < idx.length; k++) { mesh.getVertexPosition(idx[k], _v); _v.applyMatrix4(mesh.matrixWorld); out[3 * k] = _v.x; out[3 * k + 1] = _v.y; out[3 * k + 2] = _v.z; }
  return out;
}
const all = (n) => Int32Array.from({ length: n }, (_, i) => i);

// cloth triangles in a hash grid; closest point with its signed distance along the face normal
function clothField(meshes) {
  const tris = []; const P = [];
  for (const m of meshes) {
    const pos = posed(m, all(m.geometry.attributes.position.count), new Float32Array(m.geometry.attributes.position.count * 3));
    const base = P.length / 3; for (const x of pos) P.push(x);
    const ix = m.geometry.index.array, nrm = m.geometry.attributes.normal;
    for (let t = 0; t < ix.length; t += 3) tris.push([base + ix[t], base + ix[t + 1], base + ix[t + 2], m.name, nrm ? ix[t] : -1, m]);
  }
  const grid = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  tris.forEach((t, ti) => {
    const lo = [0, 1, 2].map((a) => Math.floor(Math.min(P[3 * t[0] + a], P[3 * t[1] + a], P[3 * t[2] + a]) / CELL));
    const hi = [0, 1, 2].map((a) => Math.floor(Math.max(P[3 * t[0] + a], P[3 * t[1] + a], P[3 * t[2] + a]) / CELL));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = key(x, y, z); (grid.get(k) || grid.set(k, []).get(k)).push(ti);
    }
  });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cp = new THREE.Vector3(), n = new THREE.Vector3(), tri = new THREE.Triangle();
  const near = (p) => {
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL), out = new Set();
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) for (const ti of grid.get(key(x, y, z)) || []) out.add(ti);
    return out;
  };
  // only = the patch of cloth that covered this point in the bind pose: a limb pressed against another
  // part of the garment (an arm against the side of the shirt, a fold at the hip) is outside that part, rightly
  const closest = (p, only) => {
    let best = null;
    {
      for (const ti of only || near(p)) {
        const t = tris[ti]; a.fromArray(P, 3 * t[0]); b.fromArray(P, 3 * t[1]); c.fromArray(P, 3 * t[2]);
        tri.set(a, b, c).closestPointToPoint(p, cp); const d2 = cp.distanceToSquared(p);
        if (!best || d2 < best.d2) { tri.getNormal(n); best = { d2, cp: cp.clone(), n: n.clone(), part: t[3], ti, inside: Math.abs(_v.subVectors(p, cp).dot(n)) ** 2 > d2 - 1e-12 }; }
      }
    }
    if (!best) return null;
    best.dist = Math.sqrt(best.d2); best.signed = _v.subVectors(p, best.cp).dot(best.n); return best;
  };
  const byVert = new Map();
  tris.forEach((t, ti) => { for (const v of t.slice(0, 3)) (byVert.get(v) || byVert.set(v, []).get(v)).push(ti); });
  // the triangle a point lies under and the ring round it: the patch of cloth that covers it
  closest.patch = (ti) => [...new Set(tris[ti].slice(0, 3).flatMap((v) => byVert.get(v)))];
  closest.near = near; return closest;
}

export function rig(gltf) {
  const root = SU.clone(gltf.scene), bones = {}, meshes = {};
  root.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh) meshes[o.name] = o; });
  root.updateMatrixWorld(true);
  return { root, bones, meshes, rest: restFrames(root, bones) };
}

// the openings of the cloth (hems, cuffs, collar): edges with one face, not seams where two pieces
// meet. Their vertices, by mesh, and where they are now.
function rims(cloth) {
  return cloth.map((m) => {
    const pa = m.geometry.attributes.position, ix = m.geometry.index.array, key = (i) => `${pa.getX(i).toFixed(5)},${pa.getY(i).toFixed(5)},${pa.getZ(i).toFixed(5)}`;
    const count = new Map(), first = new Map();
    for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = ix[t + k], b = ix[t + (k + 1) % 3], e = [key(a), key(b)].sort().join('|');
      count.set(e, (count.get(e) || 0) + 1); first.set(e, [a, b]);
    }
    const idx = new Set(); for (const [e, c] of count) if (c === 1) for (const v of first.get(e)) idx.add(v);
    return { m, idx: Int32Array.from(idx) };
  });
}
function rimPoints(rs) {
  return rs.flatMap(({ m, idx }) => { const f = posed(m, idx, new Float32Array(3 * idx.length)); return Array.from(idx, (_, k) => new THREE.Vector3().fromArray(f, 3 * k)); });
}

/** Vertices of a layer under the cloth over it in the bind pose, away from its openings. Cloth faces are wound outward. */
export function coveredSkin(r, inner = 'Body', over = CLOTH) {
  const body = r.meshes[inner], cloth = over.map((n) => r.meshes[n]).filter(Boolean);
  for (const m of [body, ...cloth]) m.skeleton.pose();
  r.root.updateMatrixWorld(true);
  const field = clothField(cloth), n = body.geometry.attributes.position.count, pos = posed(body, all(n), new Float32Array(3 * n)), rs = rims(cloth), rim = rimPoints(rs);
  const p = new THREE.Vector3(), out = [], tris = [];
  for (let i = 0; i < n; i++) {
    const h = field(p.fromArray(pos, 3 * i));
    if (h && h.dist < UNDER && h.signed < 0 && h.inside && rim.every((q) => q.distanceToSquared(p) > EDGE * EDGE)) { out.push(i); tris.push(field.patch(h.ti)); }
  }
  const covered = Int32Array.from(out); covered.tris = tris; covered.inner = inner; covered.over = over; covered.rims = rs;
  covered.bind = out.map((i) => new THREE.Vector3().fromArray(pos, 3 * i));
  r.bindBody ||= posed(r.meshes.Body, all(r.meshes.Body.geometry.attributes.position.count), new Float32Array(3 * r.meshes.Body.geometry.attributes.position.count));
  return covered;
}

/** Vertices of a layer that are through the cloth over it in the current pose, where they can be
 * seen: a poke pressed against another part of the body (a thigh folded onto the belly) is hidden by it. */
export function pokes(r, covered) {
  r.root.updateMatrixWorld(true);
  const field = clothField(covered.over.map((n) => r.meshes[n]).filter(Boolean)), pos = posed(r.meshes[covered.inner], covered, new Float32Array(3 * covered.length));
  const p = new THREE.Vector3(), out = [];
  for (let k = 0; k < covered.length; k++) { const h = field(p.fromArray(pos, 3 * k), covered.tris[k]); if (h && h.inside && h.signed > POKE && h.dist < 2 * UNDER) out.push({ v: covered[k], k, at: p.clone(), part: `${covered.inner} through ${h.part}`, mm: h.signed * 1000 }); }
  if (!out.length) return out;
  const rim = rimPoints(covered.rims); // cloth that has ridden up shows what is under it: no poke within EDGE of an opening
  const open = out.filter((o) => rim.every((q) => q.distanceToSquared(o.at) > EDGE * EDGE));
  if (!open.length) return open;
  const body = r.meshes.Body, n = body.geometry.attributes.position.count, bind = r.bindBody, now = posed(body, all(n), new Float32Array(3 * n)), q = new THREE.Vector3();
  return open.filter((o) => {
    const b = covered.bind[o.k];
    for (let i = 0; i < n; i++) {
      if (q.fromArray(now, 3 * i).distanceToSquared(o.at) < CONTACT * CONTACT && q.fromArray(bind, 3 * i).distanceToSquared(b) > APART * APART) return false;
    }
    return true;
  });
}

/** For each clip, the frame where most skin shows through cloth. */
export function auditClips(gltf, clips, samples = 12) {
  const r = rig(gltf), layers = LAYERS.filter(([i]) => r.meshes[i]).map(([i, o]) => coveredSkin(r, i, o)), mixer = new THREE.AnimationMixer(r.root), report = [], crig = correctiveRig(r.root, r.bones);
  for (const clip of clips) {
    mixer.stopAllAction(); const a = mixer.clipAction(clip); a.reset().play();
    let worst = { n: 0 };
    for (let i = 0; i <= samples; i++) {
      a.time = (clip.duration * i) / samples; mixClean(mixer, 0); clampPose(r.root, r.bones, r.rest); driveCorrectives(crig);
      const bad = layers.flatMap((c) => pokes(r, c));
      if (bad.length > worst.n) worst = { n: bad.length, t: a.time, mm: Math.max(...bad.map((b) => b.mm)), parts: [...new Set(bad.map((b) => b.part))] };
    }
    if (worst.n) report.push({ clip: clip.name, ...worst });
    mixer.uncacheClip(clip);
  }
  return { covered: layers.reduce((n, c) => n + c.length, 0), report };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { parse } = await import('../test/lib/glb.mjs');
  const [file, ...clipFiles] = process.argv.slice(2);
  const g = await parse(file), extra = (await Promise.all(clipFiles.map(parse))).flatMap((x) => x.animations);
  const { covered, report } = auditClips(g, [...g.animations, ...extra]);
  report.sort((x, y) => y.n - x.n);
  console.log(`${covered} vertices under cloth; ${report.length} clips show a layer through the cloth over it`);
  for (const x of report.slice(0, 25)) console.log(`${x.clip} @${x.t.toFixed(2)}s: ${x.n} verts, up to ${x.mm.toFixed(1)} mm: ${x.parts.join(', ')}`);
}
