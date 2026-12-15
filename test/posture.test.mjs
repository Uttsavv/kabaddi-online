// Ready stances look like a real athletic stance on every body: knees bent 50-70 degrees with the
// trunk hinged at the hip parallel to the shins, eyes level, hands out at waist height, the centre of
// mass over the feet and the feet on the mat (raid/src/posture.js, studio/mocap/stance.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { CONTRACT } from '../tools/check-assets.mjs';
import { parse } from './lib/glb.mjs';
import { restFrames, clampPose, fitClip, clipFit } from '../raid/src/anatomy.js';
import { mixClean } from '../raid/src/clippose.js';
import { restPosture, posture, outOfRange, soleHeight, STANCE_RANGES, STEP_RANGES } from '../raid/src/posture.js';

const lowestPoint = (m) => { const v = new THREE.Vector3(); let low = Infinity; for (let i = 0; i < m.geometry.attributes.position.count; i++) low = Math.min(low, m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).y); return low; };
const SAMPLES = 24, FOOT_TOL = 0.015, DOWN = 0.005; // m: a foot is down within DOWN of its rest height; none may sink past FOOT_TOL (shoe soles differ by body)
const STANCE_CLIPS = { MC_stance: 'raider', MC_stance_def: 'defender', KB_idle_raider_prowl: 'raider', KB_idle_def_ready: 'defender' };
const files = Object.entries(CONTRACT.files);
const clips = (await Promise.all(files.filter(([, k]) => k !== 'body').map(([f]) => parse(f)))).flatMap((g) => g.animations);

test('every ready-stance clip is in the clip files', () => {
  assert.deepEqual(Object.keys(STANCE_CLIPS).filter((n) => !clips.some((c) => c.name === n)), []);
});

for (const [body] of files.filter(([, k]) => k === 'body')) {
  test(`ready stances on ${body} hit the athletic-stance targets`, async () => {
    const scene = (await parse(body)).scene, bad = [];
    for (const clip of clips.filter((c) => STANCE_CLIPS[c.name])) {
      // a fresh body per clip: nothing of the last clip's pose carries over
      const root = SU.clone(scene), bones = {};
      const feet = []; root.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh) feet.push(o); });
      const sole0 = soleHeight(feet), rest = restFrames(root, bones), rp = restPosture(root, bones), fit = clipFit(bones);
      const ranges = STANCE_RANGES[STANCE_CLIPS[clip.name]];
      const a = new THREE.AnimationMixer(root).clipAction(fitClip(clip, fit.ratio, fit.offset)); a.play();
      const worst = new Map();
      for (let i = 0; i <= SAMPLES; i++) {
        a.time = (clip.duration * i) / SAMPLES; mixClean(a.getMixer(), 0); clampPose(root, bones, rest);
        const m = posture(root, bones, rp), stepping = m.lift > DOWN;
        const r = stepping ? Object.fromEntries(Object.entries({ ...ranges, ...STEP_RANGES }).filter(([k]) => k !== 'width' && k !== 'comMargin')) : ranges;
        const errs = outOfRange(m, r);
        if (m.sink < -FOOT_TOL) errs.push(`a foot ${(-m.sink * 100).toFixed(1)} cm into the mat`);
        const sole = soleHeight(feet) - sole0;
        if (sole < -FOOT_TOL || (!stepping && sole > FOOT_TOL)) errs.push(`soles ${(sole * 100).toFixed(1)} cm off the mat`);
        for (const e of errs) { const k = e.split(' ')[0]; if (!worst.has(k)) worst.set(k, `${clip.name} @${a.time.toFixed(2)}s: ${e}`); }
      }
      bad.push(...worst.values());
    }
    assert.deepEqual(bad, []);
  });
}

test('no studio move puts the reference body through the mat', async () => {
  const g = await parse('raid/assets/athlete.glb'), bad = [];
  for (const clip of clips.filter((c) => c.name.startsWith('KB_'))) {
    const root = SU.clone(g.scene), skin = []; root.traverse((o) => { if (o.isSkinnedMesh) skin.push(o); });
    const a = new THREE.AnimationMixer(root).clipAction(clip); a.play();
    let low = 0, at = 0;
    for (let t = 0; t <= clip.duration + 1e-6; t += 0.05) {
      a.time = t; mixClean(a.getMixer(), 0); root.updateMatrixWorld(true);
      const y = Math.min(...skin.map(lowestPoint)); if (y < low) { low = y; at = t; }
    }
    if (low < -FOOT_TOL) bad.push(`${clip.name} @${at.toFixed(2)}s: ${(-low * 100).toFixed(1)} cm into the mat`);
  }
  assert.deepEqual(bad, []);
});
