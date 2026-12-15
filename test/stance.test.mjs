import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { parse } from './lib/glb.mjs';
import { restFrames, measure, violations } from '../raid/src/anatomy.js';
import { stance } from '../workbench/src/stance.js';

const versions = JSON.parse(readFileSync('workbench/versions.json'));
for (const {id,file} of versions.body) {
  test(id+' stance studies preserve foot contact, joint limits and facing', async () => {
    const {scene} = await parse(file);
    scene.position.set(-.76,0,.4);
    const bones = {};
    scene.traverse(b => { if (b.isBone) bones[b.name]=b; });
    const rest = restFrames(scene,bones);
    const initial = Object.values(bones).map(b => [b,b.position.clone(),b.quaternion.clone()]);
    const point = name => bones[name].getWorldPosition(new Vector3());
    const feet = ['foot_l','foot_r','ball_l','ball_r'].map(name => [name,point(name).y]);
    for (const kind of ['relaxed','raider','defender']) {
      for (const [b,p,q] of initial) { b.position.copy(p); b.quaternion.copy(q); }
      const pose = stance(bones,kind);
      const sample = t => {
        pose(t);
        return Object.values(bones).flatMap(b=>[...b.position,...b.quaternion]);
      };
      const before = sample(0);
      bones.pelvis.position.y += 1;
      bones.lowerarm_r.rotateY(1);
      assert.deepEqual(sample(1),before);
      const angles = measure(scene,bones,rest);
      assert.deepEqual(violations(angles),[],kind);
      assert.ok(bones.Head.getWorldDirection(new Vector3()).z>.97,kind+' head forward');
      for (const [name,height] of feet) assert.ok(Math.abs(point(name).y-height)<.001,kind+' '+name);
      for (const s of ['l','r']) {
        const ankle = point('foot_'+s);
        const knee = point('calf_'+s).sub(ankle);
        const toe = point('ball_'+s).sub(ankle);
        assert.ok(toe.z>0 && (s==='l'?toe.x>0:toe.x<0),kind+' toe direction');
        toe.y = 0;
        assert.ok(Math.abs(knee.cross(toe.normalize()).y)<.04,kind+' knee tracks toe');
        assert.ok(Math.abs(angles['lowerarm_'+s][2])<1,kind+' elbow hinge');
      }
    }
  });
}
