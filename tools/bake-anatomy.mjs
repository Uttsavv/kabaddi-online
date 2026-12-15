#!/usr/bin/env node
// Rewrites every rotation key of every clip in the contract's GLB files so each pose is
// inside the human ranges of raid/src/anatomy.js (knees and elbows on their hinge, the back's
// bend spread out, joints clamped). Runtime clamping already guards anything layered on top;
// this keeps the clip data itself honest, which test/anatomy.test.mjs checks.
//   node tools/bake-anatomy.mjs            rewrite in place
//   node tools/bake-anatomy.mjs a.glb ...  only these files
import fs from 'node:fs';
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { CONTRACT, readGlb } from './check-assets.mjs';
import { parse, writeGlb } from '../test/lib/glb.mjs';
import { restFrames, clampPose } from '../raid/src/anatomy.js';
import { mixClean } from '../raid/src/clippose.js';

const REFERENCE = 'raid/assets/athlete.glb';

// Drop accessors and buffer views nothing refers to any more and pack the rest.
function compact(json, bin) {
  const accUsed = new Set();
  for (const m of json.meshes || []) for (const p of m.primitives) {
    Object.values(p.attributes).forEach((i) => accUsed.add(i)); if (p.indices != null) accUsed.add(p.indices);
    for (const t of p.targets || []) Object.values(t).forEach((i) => accUsed.add(i));
  }
  for (const sk of json.skins || []) if (sk.inverseBindMatrices != null) accUsed.add(sk.inverseBindMatrices);
  for (const an of json.animations || []) for (const sa of an.samplers) { accUsed.add(sa.input); accUsed.add(sa.output); }
  const accKeep = [...accUsed].sort((x, y) => x - y), accIdx = new Map(accKeep.map((i, k) => [i, k]));
  json.accessors = accKeep.map((i) => json.accessors[i]);
  for (const m of json.meshes || []) for (const p of m.primitives) {
    for (const k in p.attributes) p.attributes[k] = accIdx.get(p.attributes[k]);
    if (p.indices != null) p.indices = accIdx.get(p.indices);
    for (const t of p.targets || []) for (const k in t) t[k] = accIdx.get(t[k]);
  }
  for (const sk of json.skins || []) if (sk.inverseBindMatrices != null) sk.inverseBindMatrices = accIdx.get(sk.inverseBindMatrices);
  for (const an of json.animations || []) for (const sa of an.samplers) { sa.input = accIdx.get(sa.input); sa.output = accIdx.get(sa.output); }
  const used = new Set(json.accessors.map((x) => x.bufferView).filter((v) => v != null));
  for (const im of json.images || []) if (im.bufferView != null) used.add(im.bufferView);
  const keep = [...used].sort((x, y) => x - y), idx = new Map(keep.map((i, k) => [i, k])), parts = [];
  let size = 0;
  const views = keep.map((i) => {
    const bv = json.bufferViews[i], pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size += pad; }
    parts.push(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
    const out = { ...bv, byteOffset: size }; size += bv.byteLength; return out;
  });
  json.bufferViews = views;
  for (const x of json.accessors) if (x.bufferView != null) x.bufferView = idx.get(x.bufferView);
  for (const im of json.images || []) if (im.bufferView != null) im.bufferView = idx.get(im.bufferView);
  return Buffer.concat(parts);
}

function rig(scene) {
  const root = SU.clone(scene), bones = {};
  root.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  return { root, bones, rest: restFrames(root, bones), mixer: new THREE.AnimationMixer(root) };
}

async function bake(file, skeleton) {
  const glb = readGlb(fs.readFileSync(file)), { json } = glb;
  const parsed = await parse(file);
  const R = skeleton || rig(parsed.scene);
  let bin = Buffer.from(glb.bin);
  const floatsAt = (acc) => { const a = json.accessors[acc], bv = json.bufferViews[a.bufferView]; return { off: (bv.byteOffset || 0) + (a.byteOffset || 0), count: a.count }; };
  let moved = 0;
  const chunks = [bin];
  let size = bin.length;
  const append = (buf, extra) => {
    const pad = (4 - (size % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: buf.length }); chunks.push(buf); size += buf.length;
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, ...extra });
    return json.accessors.length - 1;
  };
  json.animations.forEach((anim, ai) => {
    const clip = parsed.animations[ai];
    const rot = anim.channels.filter((c) => c.target.path === 'rotation' && R.bones[json.nodes[c.target.node].name]);
    const times = new Set();
    for (const c of rot) { const s = anim.samplers[c.sampler], { off, count } = floatsAt(s.input); for (let i = 0; i < count; i++) times.add(bin.readFloatLE(off + i * 4)); }
    const T = [...times].sort((x, y) => x - y);
    R.mixer.stopAllAction(); const act = R.mixer.clipAction(clip); act.reset().play();
    const out = Object.fromEntries(rot.map((c) => [json.nodes[c.target.node].name, new Float32Array(T.length * 4)]));
    const changed = new Set();
    T.forEach((t, i) => {
      act.time = Math.min(t, clip.duration); mixClean(R.mixer, 0); R.root.updateMatrixWorld(true);
      const before = Object.fromEntries(Object.keys(out).map((n) => [n, R.bones[n].quaternion.clone()]));
      moved += clampPose(R.root, R.bones, R.rest) ? 1 : 0;
      for (const n in out) if (before[n].angleTo(R.bones[n].quaternion) > 1e-4) changed.add(n);
      for (const n in out) {
        const q = R.bones[n].quaternion, o = out[n];
        const sign = i && o[i * 4 - 4] * q.x + o[i * 4 - 3] * q.y + o[i * 4 - 2] * q.z + o[i * 4 - 1] * q.w < 0 ? -1 : 1; // same hemisphere as the last key
        o.set([q.x * sign, q.y * sign, q.z * sign, q.w * sign], i * 4);
      }
    });
    R.mixer.uncacheClip(clip);
    // corrected channels share one dense time track; the rest keep their keys
    if (!changed.size) return;
    const input = append(Buffer.from(new Float32Array(T).buffer), { count: T.length, type: 'SCALAR', min: [T[0]], max: [T[T.length - 1]] });
    for (const c of rot.filter((ch) => changed.has(json.nodes[ch.target.node].name))) {
      const s = anim.samplers[c.sampler] = { ...anim.samplers[c.sampler] };
      s.input = input; s.interpolation = 'LINEAR';
      s.output = append(Buffer.from(out[json.nodes[c.target.node].name].buffer), { count: T.length, type: 'VEC4' });
    }
  });
  bin = Buffer.concat(chunks);
  bin = compact(json, bin);
  json.buffers[0].byteLength = bin.length;
  fs.writeFileSync(file, writeGlb({ json, bin }));
  console.log(`${file}: ${json.animations.length} clips, ${moved} poses corrected`);
}

const ref = rig((await parse(REFERENCE)).scene);
const only = process.argv.slice(2);
for (const [file, kind] of Object.entries(CONTRACT.files)) if (!only.length || only.includes(file)) await bake(file, kind === 'body' ? null : ref);
