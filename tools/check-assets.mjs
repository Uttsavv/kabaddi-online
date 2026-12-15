#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Matrix4, Quaternion, Vector3 } from 'three';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONTRACT = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/athlete.contract.json'), 'utf8'));
const KINDS = ['body', 'moves', 'mocap'];

/** @param {Buffer} buf */
export function readGlb(buf) {
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error('not a binary glTF (.glb) file');
  if (buf.readUInt32LE(4) !== 2) throw new Error(`glTF version ${buf.readUInt32LE(4)}, expected 2`);
  let off = 12, json, bin;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4), data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

function floats(glb, accessorIndex) {
  const a = glb.json.accessors[accessorIndex], bv = glb.json.bufferViews[a.bufferView];
  if (a.componentType !== 5126 || a.type !== 'SCALAR') return null;
  const start = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || 4, out = new Float32Array(a.count);
  for (let i = 0; i < a.count; i++) out[i] = glb.bin.readFloatLE(start + i * stride);
  return out;
}

function worldPositions(json) {
  const parent = new Map();
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const local = (n) => n.matrix ? new Matrix4().fromArray(n.matrix)
    : new Matrix4().compose(new Vector3(...(n.translation || [0, 0, 0])), new Quaternion(...(n.rotation || [0, 0, 0, 1])), new Vector3(...(n.scale || [1, 1, 1])));
  const cache = new Map();
  const world = (i) => {
    if (!cache.has(i)) cache.set(i, parent.has(i) ? world(parent.get(i)).clone().multiply(local(json.nodes[i])) : local(json.nodes[i]));
    return cache.get(i);
  };
  const pos = {};
  json.nodes.forEach((n, i) => { if (n.name) pos[n.name] = new Vector3().setFromMatrixPosition(world(i)); });
  return { parent, pos };
}

function imageSize(buf) {
  if (buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf.readUInt16BE(0) === 0xffd8) {
    for (let o = 2; o < buf.length - 9;) {
      const marker = buf.readUInt16BE(o), len = buf.readUInt16BE(o + 2);
      if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) return [buf.readUInt16BE(o + 7), buf.readUInt16BE(o + 5)];
      o += 2 + len;
    }
  }
  return null;
}

const inRange = (v, [lo, hi]) => v >= lo && v <= hi;
const f2 = (v) => v.toFixed(2);

/**
 * @param {Buffer} buf
 * @param {'body'|'moves'|'mocap'} kind
 * @param {typeof CONTRACT} [contract]
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function checkAsset(buf, kind, contract = CONTRACT) {
  const errors = [], warnings = [];
  let glb;
  try { glb = readGlb(buf); } catch (e) { return { errors: [e.message], warnings }; }
  const { json } = glb;
  const used = [...(json.extensionsUsed || []), ...(json.extensionsRequired || [])];
  for (const ext of contract.format.forbiddenExtensions) if (used.includes(ext)) errors.push(`uses ${ext}, which the game's loaders do not decode`);

  const { parent, pos } = worldPositions(json);
  const nodeIndex = new Map(json.nodes.map((n, i) => [n.name, i]));
  const bones = contract.bones;

  const checkTrackTargets = () => {
    for (const a of json.animations || []) {
      const stray = new Set();
      for (const ch of a.channels) { const n = json.nodes[ch.target.node]?.name; if (!(n in bones)) stray.add(n); }
      if (stray.size) errors.push(`clip ${a.name} animates bones outside the rig: ${[...stray].join(', ')}`);
    }
  };

  if (kind === 'body') {
    const skins = json.skins || [];
    if (!skins.length) errors.push('no skin: the body must be a skinned mesh');
    for (const [si, skin] of skins.entries()) {
      const names = skin.joints.map((j) => json.nodes[j].name);
      const missing = Object.keys(bones).filter((b) => !names.includes(b));
      const extra = names.filter((b) => !(b in bones));
      if (missing.length) errors.push(`skin ${si} is missing bones: ${missing.join(', ')}`);
      if (extra.length) errors.push(`skin ${si} has bones not in the rig: ${extra.join(', ')}`);
    }
    for (const [b, p] of Object.entries(bones)) {
      if (p === null || !nodeIndex.has(b)) continue;
      const actual = json.nodes[parent.get(nodeIndex.get(b))]?.name;
      if (actual !== p) errors.push(`bone ${b} has parent ${actual}, expected ${p}`);
    }

    const meshNodes = json.nodes.filter((n) => n.mesh !== undefined && n.skin !== undefined);
    const bodyRe = new RegExp(contract.body.meshNamePattern, 'i');
    if (!meshNodes.some((n) => bodyRe.test(n.name || ''))) errors.push(`no skinned mesh named like /${contract.body.meshNamePattern}/i (found: ${meshNodes.map((n) => n.name).join(', ') || 'none'}); kit colours are painted on that mesh`);
    if (meshNodes.some((n) => n.name === 'Body')) for (const part of contract.body.modularParts) if (!meshNodes.some((n) => n.name === part)) errors.push(`modular body has no ${part} mesh (a Body mesh means the kit is separate meshes: ${contract.body.modularParts.join(', ')})`);

    const r = contract.body.restPose;
    if (pos.Head && !inRange(pos.Head.y, r.headY)) errors.push(`Head bone at y=${f2(pos.Head.y)} m, expected ${r.headY[0]} to ${r.headY[1]} (wrong units or scale?)`);
    if (pos.hand_l && !inRange(pos.hand_l.x, r.handX)) errors.push(`hand_l at x=${f2(pos.hand_l.x)} m, expected ${r.handX[0]} to ${r.handX[1]} (the left hand must be on +X in a T-pose)`);
    if (pos.hand_r && !inRange(-pos.hand_r.x, r.handX)) errors.push(`hand_r at x=${f2(pos.hand_r.x)} m, expected -${r.handX[1]} to -${r.handX[0]}`);
    for (const f of ['foot_l', 'foot_r']) if (pos[f] && Math.abs(pos[f].y) > r.footMaxY) errors.push(`${f} at y=${f2(pos[f].y)} m: feet must stand on y=0`);
    if (r.rootAtOrigin && pos.root && pos.root.length() > 1e-3) errors.push(`root bone at ${pos.root.toArray().map(f2)}, expected the origin`);
    if (r.toesForward) for (const s of ['l', 'r']) if (pos[`ball_leaf_${s}`] && pos[`foot_${s}`] && pos[`ball_leaf_${s}`].z <= pos[`foot_${s}`].z) errors.push(`toes of foot_${s} point to -Z: the character must face +Z`);
    if (r.armsAlongX) for (const s of ['l', 'r']) {
      const a = pos[`upperarm_${s}`], h = pos[`hand_${s}`]; if (!a || !h) continue;
      const d = h.clone().sub(a).normalize();
      if (Math.abs(d.x) < 0.9) errors.push(`arm ${s} is not along ±X in the rest pose (direction ${d.toArray().map(f2)}): bind in a T-pose`);
    }

    const clips = new Set((json.animations || []).map((a) => a.name));
    const missingClips = contract.body.requiredClips.filter((c) => !clips.has(c));
    if (missingClips.length) errors.push(`missing clips the game plays by name: ${missingClips.join(', ')}`);
    checkTrackTargets();

    let tris = 0;
    for (const n of meshNodes) for (const p of json.meshes[n.mesh].primitives) tris += (p.indices !== undefined ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION].count) / 3;
    if (tris > contract.body.budget.triangles) warnings.push(`${tris} triangles, budget is ${contract.body.budget.triangles} per athlete (15 on screen, phones)`);
    for (const m of json.materials || []) if (m.normalTexture || m.occlusionTexture || m.pbrMetallicRoughness?.metallicRoughnessTexture) warnings.push(`material ${m.name} has normal/roughness/occlusion maps; the toon, Lambert and PBR looks only use the base colour texture`);
    for (const [i, img] of (json.images || []).entries()) {
      if (img.bufferView === undefined) { errors.push(`image ${i} is not embedded`); continue; }
      const bv = json.bufferViews[img.bufferView], size = imageSize(glb.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
      if (size && Math.max(...size) > contract.body.budget.textureSize) warnings.push(`image ${img.name || i} is ${size.join('x')}, budget is ${contract.body.budget.textureSize}px`);
    }
  } else if (kind === 'moves' || kind === 'mocap') {
    const spec = contract.clips[kind], re = new RegExp(spec.pattern);
    if (!(json.animations || []).length) errors.push('no animation clips');
    for (const a of json.animations || []) {
      if (!re.test(a.name)) errors.push(`clip name ${a.name} does not match ${spec.pattern}`);
      if (spec.fps) {
        const longest = a.samplers.reduce((m, sm) => (json.accessors[sm.input].count > json.accessors[m.input].count ? sm : m), a.samplers[0]);
        const t = floats(glb, longest.input);
        // keys sit on the fps grid (repeated keys may be dropped; the last key may end off-grid)
        const off = t ? Array.from(t.slice(0, -1)).find((x) => Math.abs(x * spec.fps - Math.round(x * spec.fps)) > 0.02) : undefined;
        if (t && t.length > 2 && off !== undefined) errors.push(`clip ${a.name} has a key at ${off.toFixed(3)} s, off the ${spec.fps} fps grid`);
      }
    }
    checkTrackTargets();
    if (spec.rootMotion) {
      const rm = JSON.parse(fs.readFileSync(path.join(ROOT, spec.rootMotion), 'utf8'));
      const names = new Set((json.animations || []).map((a) => a.name));
      const noMotion = [...names].filter((n) => !(n in rm)), orphan = Object.keys(rm).filter((n) => !names.has(n));
      if (noMotion.length) errors.push(`clips without root motion in ${spec.rootMotion}: ${noMotion.join(', ')}`);
      if (orphan.length) errors.push(`root motion for clips not in the file: ${orphan.join(', ')}`);
    }
  } else {
    errors.push(`unknown kind ${kind}; use one of ${KINDS.join(', ')}`);
  }
  return { errors, warnings };
}

function main(argv) {
  const usage = `usage: check-assets [<file.glb> --as ${KINDS.join('|')}]\nWith no file, checks every asset listed in contract/athlete.contract.json.`;
  if (argv.includes('-h') || argv.includes('--help')) { console.log(usage); return 0; }
  let jobs;
  if (argv.length) {
    const asAt = argv.indexOf('--as'), kind = asAt >= 0 ? argv[asAt + 1] : 'body';
    jobs = argv.filter((a, i) => asAt < 0 || (i !== asAt && i !== asAt + 1)).map((f) => [f, kind]);
  } else {
    jobs = Object.entries(CONTRACT.files).map(([f, k]) => [path.join(ROOT, f), k]);
  }
  let failed = 0;
  for (const [file, kind] of jobs) {
    const { errors, warnings } = checkAsset(fs.readFileSync(file), kind);
    console.log(`${errors.length ? 'FAIL' : 'ok  '} ${path.relative(process.cwd(), file)} (${kind})`);
    for (const e of errors) console.log(`  error: ${e}`);
    for (const w of warnings) console.log(`  warning: ${w}`);
    if (errors.length) failed++;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exitCode = main(process.argv.slice(2));
