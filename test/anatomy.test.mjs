// Every clip on every body stays inside human ranges of motion (raid/src/anatomy.js):
// knees and elbows bend on their hinge only, the back's bend is spread and limited, ankles
// don't roll, legs never pass through the trunk, and nothing scales a bone. Fix a failing clip with `node tools/bake-anatomy.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { CONTRACT, readGlb } from '../tools/check-assets.mjs';
import { parse } from './lib/glb.mjs';
import { restFrames, measure, violations, legLength, CLIP_LEG, clipFit, fitClip, clampPose, limbClearance } from '../raid/src/anatomy.js';
import { mixClean } from '../raid/src/clippose.js';

const SLACK_DEG = 3.5, SAMPLES = 24; // slack: blending between two in-range keys can bulge a few degrees
const files = Object.entries(CONTRACT.files);
const extra = (await Promise.all(files.filter(([, k]) => k !== 'body').map(([f]) => parse(f)))).flatMap((g) => g.animations);

const rig = (scene) => { const root = SU.clone(scene), bones = {}; root.traverse((o) => { if (o.isBone) bones[o.name] = o; }); return { root, bones, rest: restFrames(root, bones) }; };

test('clips are authored for the reference leg length the game scales them by', async () => {
  const { bones } = rig((await parse('raid/assets/athlete.glb')).scene);
  assert.ok(Math.abs(legLength(bones) - CLIP_LEG) < 0.002, `reference leg is ${legLength(bones).toFixed(3)} m, CLIP_LEG says ${CLIP_LEG}`);
});

for (const [file] of files) {
  test(`${file} never scales a bone`, () => {
    const { json } = readGlb(fs.readFileSync(file));
    const bad = json.nodes.filter((n) => n.scale && n.scale.some((v) => Math.abs(v - n.scale[0]) > 1e-4)).map((n) => n.name);
    for (const a of json.animations || []) for (const c of a.channels) if (c.target.path === 'scale') bad.push(`${a.name}:${json.nodes[c.target.node].name}`);
    assert.deepEqual(bad, []);
  });
}

for (const [body] of files.filter(([, k]) => k === 'body')) {
  test(`every clip on ${body} stays inside human range of motion`, async () => {
    const g = await parse(body), { root, bones, rest } = rig(g.scene), mixer = new THREE.AnimationMixer(root);
    const bad = [];
    for (const clip of [...g.animations, ...extra]) {
      mixer.stopAllAction(); const a = mixer.clipAction(clip); a.reset().play();
      const worst = new Map();
      for (let i = 0; i <= SAMPLES; i++) {
        a.time = (clip.duration * i) / SAMPLES; mixClean(mixer, 0);
        for (const v of violations(measure(root, bones, rest), SLACK_DEG)) {
          const k = `${v.joint} ${v.part}`, over = Math.max(v.range[0] - v.value, v.value - v.range[1]);
          if (over > (worst.get(k) || 0)) worst.set(k, over);
        }
      }
      for (const [k, over] of worst) bad.push(`${clip.name}: ${k} ${over.toFixed(0)}° past range`);
      mixer.uncacheClip(clip);
    }
    assert.deepEqual(bad, []);
  });
}

for (const [body] of files.filter(([, k]) => k === 'body')) {
  test(`no clip on ${body} puts a leg through the trunk once the game clamps it`, async () => {
    const g = await parse(body), { root, bones, rest } = rig(g.scene), mixer = new THREE.AnimationMixer(root);
    const bad = [];
    for (const clip of [...g.animations, ...extra]) {
      mixer.stopAllAction(); const a = mixer.clipAction(clip); a.reset().play();
      let worst = Infinity;
      for (let i = 0; i <= SAMPLES; i++) {
        a.time = (clip.duration * i) / SAMPLES; mixClean(mixer, 0); clampPose(root, bones, rest);
        worst = Math.min(worst, limbClearance(root, bones));
      }
      if (worst < 1) bad.push(`${clip.name}: leg at ${worst.toFixed(2)} of the trunk's edge`);
      mixer.uncacheClip(clip);
    }
    assert.deepEqual(bad, []);
  });
}

test('processed library keeps wrists, fingers and shoulders controlled through each reach', async () => {
  const { root, bones, rest } = rig((await parse('studio/athlete/roster.glb')).scene);
  const mixer = new THREE.AnimationMixer(root);
  const { ratio, offset } = clipFit(bones);
  const base = await parse('raid/assets/athlete.glb');
  const previous = {};
  for (const clip of [...base.animations, ...extra]) {
    const fitted = fitClip(clip, ratio, offset);
    const action = mixer.clipAction(fitted).play();
    for (let frame = 0; frame < 60 * clip.duration; frame++) {
      action.time = frame / 60;
      mixClean(mixer, 0);
      clampPose(root, bones, rest);
      const angles = measure(root, bones, rest);
      for (const side of ['l','r']) {
        const label = clip.name + ' ' + side + ' frame ' + frame;
        const [roll, flex, dev] = angles['hand_' + side].map(Math.abs);
        assert.ok(roll <= 6.01 && flex <= 40.01 && dev <= 20.01, label + ' wrist');
        const curl = digit => angles[digit + '_02_' + side][2] * (side === 'l' ? -1 : 1);
        assert.ok(curl('index') > 1 && curl('pinky') > curl('index'), label + ' passive fingers');
        for (const link of ['upperarm_', 'lowerarm_', 'hand_']) {
          const key = link + side;
          const rotation = bones[key].getWorldQuaternion(new THREE.Quaternion());
          if (frame) assert.ok(rotation.angleTo(previous[key]) < Math.PI / 2, label + ' flipped ' + key);
          previous[key] = rotation;
        }
      }
    }
    mixer.stopAllAction();
    mixer.uncacheClip(fitted);
  }
});

test('a raised arm lifts the socket and a deliberate grasp survives wrist correction', async () => {
  const { root, bones, rest } = rig((await parse('studio/athlete/roster.glb')).scene);
  const set = (n, axis, degrees) => {
    bones[n].quaternion.copy(rest[bones[n].parent.name]).invert()
      .multiply(new THREE.Quaternion().setFromAxisAngle(axis, degrees * Math.PI / 180)).multiply(rest[n]);
  };
  const x = new THREE.Vector3(1,0,0), z = new THREE.Vector3(0,0,1);
  set('upperarm_l', z, 75);
  set('hand_l', x, 23);
  set('index_02_l', z, -72);
  set('ring_03_l', z, -115);
  clampPose(root, bones, rest);
  const a = measure(root, bones, rest);
  assert.ok(a.clavicle_l[2] > 10);
  assert.ok(Math.abs(a.hand_l[0]) < 1 && a.lowerarm_l[0] > 20);
  assert.ok(Math.abs(a.index_02_l[2] + 72) < .01);
  assert.ok(Math.abs(a.ring_03_l[2] + 80) < .01);
});
