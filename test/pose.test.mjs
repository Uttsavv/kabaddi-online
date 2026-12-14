// Procedural layers (spine twist, stance lean, hand/foot IK) must sit on top of the clip
// for one frame only. Drive every athlete implementation with every clip of every model
// in the contract, layers on, then layers off: the body has to come back to the clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONTRACT, readGlb } from '../tools/check-assets.mjs';

const IMPLS = ['raid/src/athletes.js', 'raidlab/src/athletes.js', 'workbench/src/athletes_lab.js', 'studio/src/athletes.js'];
const BONES = Object.keys(CONTRACT.bones).filter((b) => !/^(index|middle|pinky|ring|thumb)_|leaf/.test(b));
const DT = 1 / 60, ON = 90, OFF = 60, TOLERANCE_DEG = 1;

// GLTFLoader without a DOM: drop textures, keep meshes, skins and animations.
async function parse(file) {
  const { json, bin } = readGlb(fs.readFileSync(file));
  for (const k of ['images', 'textures', 'samplers']) delete json[k];
  for (const m of json.materials || []) {
    for (const k of ['normalTexture', 'emissiveTexture', 'occlusionTexture']) delete m[k];
    if (m.pbrMetallicRoughness) { delete m.pbrMetallicRoughness.baseColorTexture; delete m.pbrMetallicRoughness.metallicRoughnessTexture; }
  }
  const j = Buffer.from(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4));
  const b = bin ? Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]) : null;
  const out = Buffer.alloc(12 + 8 + j.length + (b ? 8 + b.length : 0));
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16); j.copy(out, 20);
  if (b) { out.writeUInt32LE(b.length, 20 + j.length); out.writeUInt32LE(0x004e4942, 24 + j.length); b.copy(out, 28 + j.length); }
  return new GLTFLoader().parseAsync(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '');
}

const files = Object.entries(CONTRACT.files);
const bodies = files.filter(([, k]) => k === 'body').map(([f]) => f);
const clipFiles = files.filter(([, k]) => k !== 'body').map(([f]) => f);
const extraClips = (await Promise.all(clipFiles.map(parse))).flatMap((g) => g.animations);

const layersOn = (x, z, yaw) => ({
  x, z, bodyYaw: yaw, faceYaw: yaw + 1.2, pitch: 0.3,
  hl: new THREE.Vector3(x + 0.6, 1.3, z + 0.5), hr: new THREE.Vector3(x - 0.2, 0.4, z + 0.7), fr: new THREE.Vector3(x + 0.4, 0.3, z + 0.6),
  stance: { lean: 0.5, drop: 0.1, width: 0.2 }, step: true, vx: 0.8, vz: 0,
});

function worstDeviation(ath) {
  const a = ath.list[0].bones, b = ath.list[1].bones;
  let worst = 0, at = '';
  for (const n of BONES) {
    if (!a[n]) continue;
    const d = THREE.MathUtils.radToDeg(a[n].quaternion.angleTo(b[n].quaternion));
    if (d > worst) { worst = d; at = n; }
  }
  return { worst, at };
}

for (const body of bodies) {
  const g = await parse(body);
  const clips = {}; for (const c of [...g.animations, ...extraClips]) clips[c.name] = c;
  for (const impl of IMPLS) {
    test(`${impl} with ${body}: layers never stick to the clip pose`, async () => {
      const { Athletes } = await import(`../${impl}`);
      const players = [0, 1].map(() => ({ teamColor: 0x2266ff, teamAlt: 0xffffff, skinTone: 0.5 }));
      const ath = new Athletes(new THREE.Scene(), 'pro', players, { scene: g.scene, clips });
      const bad = [];
      for (const [k, name] of Object.keys(clips).entries()) {
        // a fast one-shot that clamps on its last frame: the stillest case there is
        const d = { clip: name, once: true, speed: 3, fade: 0.01, key: k };
        for (let f = 0; f < ON + OFF; f++) {
          ath.play(0, d); ath.update(0, DT, f < ON ? layersOn(0, 0, 0.4) : { x: 0, z: 0, bodyYaw: 0.4 });
          ath.play(1, d); ath.update(1, DT, { x: 0, z: 0, bodyYaw: 0.4 });
        }
        const { worst, at } = worstDeviation(ath);
        if (worst > TOLERANCE_DEG) bad.push(`${name}: ${at} off the clip by ${worst.toFixed(0)}°`);
      }
      assert.deepEqual(bad, []);
    });
  }
}
