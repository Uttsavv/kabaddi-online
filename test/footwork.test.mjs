import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { readFileSync } from 'node:fs';
import { parse } from './lib/glb.mjs';
import { shuffle, cycle } from '../workbench/src/footwork.js';
import { groundOffset } from '../workbench/src/groundOffset.js';
import { checkAsset } from '../tools/check-assets.mjs';

const versions = JSON.parse(readFileSync('workbench/versions.json'));
const point = b => b.getWorldPosition(new Vector3());
for (const {file,id} of versions.body) {
  test(id + ' shuffle is seekable, loops and keeps a support foot down', async () => {
    assert.deepEqual(checkAsset(readFileSync(file),'body').errors,[]);
    const {scene} = await parse(file);
    const bones = {};
    let body;
    scene.traverse(o => {
      if (o.isBone) bones[o.name] = o;
      if (o.isSkinnedMesh && /SuperHero|^Shoes$/.test(o.name)) body = o; // a modular body stands on its shoes
    });
    const pose = shuffle(bones);
    const snapshot = t => {
      pose(t);
      return Object.values(bones).flatMap(b => [...b.position,...b.quaternion]);
    };
    const start = snapshot(0), step = snapshot(.41);
    assert.notDeepEqual(step,start);
    let last;
    for (let i=0; i<=96; i++) {
      pose(i*cycle/96);
      const feet = ['l','r'].map(s => point(bones['foot_'+s]));
      if (last) assert.ok(feet.some((p,j)=>p.distanceTo(last[j]) < .00001),'sliding at frame '+i);
      last = feet;
      for (const s of ['l','r']) {
        const elbow = point(bones['lowerarm_'+s]), wrist = point(bones['hand_'+s]);
        assert.ok(wrist.z > elbow.z, 'wrist behind elbow');
      }
    }
    assert.deepEqual(snapshot(cycle),start);
    assert.deepEqual(snapshot(.41),step);
    const offset = groundOffset({root:scene,body});
    scene.position.y += offset + .2;
    assert.ok(Math.abs(groundOffset({root:scene,body})-offset)<1e-6);
  });
}
