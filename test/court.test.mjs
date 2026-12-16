import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './lib/glb.mjs';
import { stance } from '../workbench/src/stance.js';
import { correctiveRig, driveCorrectives } from '../raid/src/correctives.js';
import { soleHeight } from '../raid/src/posture.js';

for (const file of ['court', 'court-detail']) {
  test(file + ' applies joint corrections in a loaded stance and releases them at rest', async () => {
    const { scene } = await parse('studio/athlete/' + file + '.glb');
    const bones = {};
    scene.traverse(o => { if (o.isBone) bones[o.name] = o; });
    const body = scene.getObjectByName('SuperHero_Court');
    const shoes = scene.getObjectByName('Shoes');
    const rig = correctiveRig(scene, bones);
    assert.ok(rig);
    const rest = Object.values(bones).map(b => [b, b.position.clone(), b.quaternion.clone()]);
    for (const pose of ['raider', 'defender']) {
      stance(bones, pose)();
      driveCorrectives(rig);
      assert.ok(Math.abs(soleHeight(shoes)) < .001, pose + ' shoe contact');
      for (const side of ['l', 'r']) {
        for (const joint of ['knee', 'hipflex', 'elbow', 'armdown']) {
          const keys = rig.drivers[joint + '_' + side];
          const total = keys.reduce((sum, [key]) => sum + body.morphTargetInfluences[body.morphTargetDictionary[key]], 0);
          assert.ok(total > 0 && total <= 1.00001, pose + ' ' + joint + '_' + side);
        }
      }
      for (const [b, p, q] of rest) { b.position.copy(p); b.quaternion.copy(q); }
      driveCorrectives(rig);
      assert.ok(body.morphTargetInfluences.every(w => Math.abs(w) < 1e-6));
    }
  });
}
