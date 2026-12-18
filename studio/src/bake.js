// Bake studio moves into plain AnimationClips the game can play on the same rig.
// Bones are sampled after clips, pose overlay and IK, so the clip carries the
// finished kabaddi motion. Vertical body offset (crouch drop, jumps) is baked into
// the "root" bone; travel across the mat is returned separately as root motion.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
export function clipName(m, d, i) {
  if (m.actors.length === 1) return 'KB_' + slug(m.id);
  const role = i === 0 && d.team === 0 ? 'raider' : slug(d.name || 'p' + i);
  const dup = m.actors.filter((x) => x.name === d.name).length > 1;
  return 'KB_' + slug(m.id) + '__' + role + (dup ? '_' + (i + 1) : '');
}

export function bakeMove(stage, m, fps = 20) {
  const keepBuild = m.actors.map((d) => d.build);
  stage.build([{ move: m, ox: 0 }], { mat: 'prime' }, () => ({ jersey: '#888', shorts: '#222', skin: new THREE.Color(1, 1, 1) }), () => [1, 1]);
  m.actors.forEach((d, i) => { d.build = keepBuild[i]; });
  const L = stage.lanes[0];
  const n = Math.max(2, Math.round(m.dur * fps) + 1);
  const times = new Float32Array(n);
  const out = L.actors.map((A) => ({ A, q: {}, rootT: [], motion: [] }));
  const names = Object.keys(L.actors[0].bones);
  const inv = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const o of out) { o.skin = []; o.A.root.traverse((x) => { if (x.isSkinnedMesh) o.skin.push(x); }); }
  const lowest = (meshes) => { let low = Infinity; for (const sm of meshes) for (let i = 0; i < sm.geometry.attributes.position.count; i += 3) low = Math.min(low, sm.getVertexPosition(i, v).applyMatrix4(sm.matrixWorld).y); return low; };
  for (let k = 0; k < n; k++) {
    const t = Math.min(m.dur, k / fps); times[k] = t;
    stage.evalLane(L, t);
    for (const o of out) {
      const A = o.A;
      // gravity: nothing goes through the mat (a dive or a fall lands on it)
      A.root.updateMatrixWorld(true); const low = lowest(o.skin);
      if (low < 0) { A.root.position.y -= low; A.root.updateMatrixWorld(true); }
      for (const b of names) (o.q[b] || (o.q[b] = [])).push(...A.bones[b].quaternion.toArray());
      // root bone translation: its rest offset plus the vertical offset in armature space
      const rb = A.bones.root; const arm = rb.parent;
      inv.copy(arm.matrixWorld).invert();
      const base = new THREE.Vector3(A.root.position.x, 0, A.root.position.z).applyMatrix4(inv);
      v.copy(A.root.position).applyMatrix4(inv).sub(base);
      o.rootT.push(rb.position.x + v.x, rb.position.y + v.y, rb.position.z + v.z);
      o.motion.push([+t.toFixed(4), +A.r.x.toFixed(4), +A.r.z.toFixed(4), +(A.r.yaw * 180 / Math.PI).toFixed(2)]);
    }
  }
  return out.map((o, i) => {
    const tracks = [];
    for (const b of names) {
      if (b === 'root') continue;
      if (/(index|middle|pinky|ring|thumb)_/.test(b)) continue; // fingers stay as the game's other clips leave them
      tracks.push(new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, o.q[b]));
    }
    tracks.push(new THREE.VectorKeyframeTrack('root.position', times, o.rootT));
    // pelvis translation comes straight from the source clips (crouch height etc.)
    const pv = []; for (let k = 0; k < n; k++) { stage.evalLane(L, times[k]); pv.push(...o.A.bones.pelvis.position.toArray()); }
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pv));
    const clip = new THREE.AnimationClip(clipName(m, m.actors[i], i), m.dur, tracks).optimize();
    const m0 = o.motion[0];
    const c = Math.cos(m0[3] * Math.PI / 180), s = Math.sin(m0[3] * Math.PI / 180);
    // root motion in the player's start frame: [t, right, forward, turnDeg]
    const motion = o.motion.map(([t, x, z, yaw]) => { const dx = x - m0[1], dz = z - m0[2]; return [t, +(-c * dx + s * dz).toFixed(3), +(s * dx + c * dz).toFixed(3), +(yaw - m0[3]).toFixed(1)]; });
    return { clip, motion, start: [m0[1], m0[2], m0[3]], move: m.id, actor: m.actors[i].name, team: m.actors[i].team };
  });
}

export async function exportGLB(asset, clips) {
  const root = asset.scene.clone(true);
  const drop = []; root.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) drop.push(o); });
  drop.forEach((o) => o.removeFromParent());
  return new Promise((res, rej) => new GLTFExporter().parse(root, res, rej, { binary: true, animations: clips }));
}
export async function loadClips(buf) {
  const g = await new GLTFLoader().parseAsync(buf, '');
  return g.animations;
}
