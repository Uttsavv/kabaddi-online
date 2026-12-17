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
      clampPose(root, bones, rest, false, false, action);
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

test('kabaddi support, flight, contact and grip survive a seek on the roster', async () => {
  const { groundOffset } = await import('../workbench/src/groundOffset.js');
  const { soleHeight } = await import('../raid/src/posture.js');
  const { root, bones, rest } = rig((await parse('studio/athlete/roster.glb')).scene);
  const mixer = new THREE.AnimationMixer(root),
    fit = clipFit(bones),
    body = root.getObjectByName('Shoes');
  const point = (n) => bones[n].getWorldPosition(new THREE.Vector3());
  const sample = (name, t) => {
    mixer.stopAllAction();
    root.position.y = 0;
    const clip = extra.find((c) => c.name === name);
    const action = mixer.clipAction(fitClip(clip, fit.ratio, fit.offset)).play();
    action.time = t;
    mixClean(mixer, 0);
    clampPose(root, bones, rest, false, false, action);
    root.position.y = groundOffset({ root, body }, action);
    root.updateMatrixWorld(true);
    const angles = measure(root, bones, rest);
    assert.deepEqual(violations(angles, 0.1), [], name);
    return angles;
  };
  for (const name of ['KB_react_dejected', 'KB_idle_raider_walkin', 'KB_mc_walk', 'MC_walk']) {
    for (const t of [0.1, 0.35, 0.55]) {
      sample(name, t);
      assert.ok(Math.abs(soleHeight(body)) < 0.001, name);
    }
  }
  sample('KB_cel_team_huddle__cover', 0.9);
  assert.ok(point('Head').z < 0.39, 'space between heads');
  assert.ok(point('hand_l').y > point('upperarm_l').y && point('hand_r').x < -0.39, 'linked shoulders');
  sample('KB_cel_touch_mat', 0.9);
  assert.ok(Math.abs(point('middle_04_leaf_r').y) < 0.015);
  sample('KB_cel_namaste', 1);
  assert.ok(point('hand_l').x > point('hand_r').x);
  assert.ok(point('middle_04_leaf_l').distanceTo(point('middle_04_leaf_r')) < 0.06);
  assert.ok(sample('KB_cel_fist_pump', 0.7).index_02_l[2] < -40);
  assert.ok(sample('KB_def_ankle_hold__corner', 1.1).index_02_r[2] > 30);
  assert.ok(sample('KB_raid_hand_touch__raider', 0.65).index_02_r[2] < 5);
  sample('KB_raid_frog_jump__raider', 0.95);
  assert.ok(soleHeight(body) > 0.3);
});

test('high-five approaches from opposite sides and the palms meet above the shoulders', async () => {
  const meta = JSON.parse(fs.readFileSync('workbench/src/clipmeta.json'));
  const travel = JSON.parse(fs.readFileSync('studio/clips/kabaddi_moves_rootmotion.json'));
  const scene = (await parse('studio/athlete/roster.glb')).scene;
  const palms = [];
  for (const n of [1, 2]) {
    const name = 'KB_cel_team_highfive__defender_' + n;
    const { root, bones, rest } = rig(scene);
    const [x, z, yaw] = meta[name].start;
    const fit = clipFit(bones),
      mixer = new THREE.AnimationMixer(root);
    const clip = extra.find((c) => c.name === name);
    const action = mixer.clipAction(fitClip(clip, fit.ratio, fit.offset)).play();
    action.time = 0.9;
    mixClean(mixer, 0);
    const [, dx, dz] = travel[name].motion.find(([t]) => t === action.time);
    root.position.set(x, 0, z);
    root.rotation.y = THREE.MathUtils.degToRad(yaw);
    root.translateX(-dx).translateZ(dz);
    clampPose(root, bones, rest, false, false, action);
    const palm = bones.middle_01_r.getWorldPosition(new THREE.Vector3());
    assert.ok(palm.y > 1.85);
    palms.push(palm);
  }
  assert.ok(palms[0].distanceTo(palms[1]) < 0.075);
});
