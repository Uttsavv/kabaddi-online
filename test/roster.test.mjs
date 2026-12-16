import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { parse } from './lib/glb.mjs';
import { applyFace } from '../raid/src/face.js';
import { dressPlayer } from '../raid/src/courtKit.js';
import { correctiveRig, driveCorrectives } from '../raid/src/correctives.js';
import { soleHeight } from '../raid/src/posture.js';
import { stance } from '../workbench/src/stance.js';
import { CONTRACT } from '../tools/check-assets.mjs';

const profiles = JSON.parse(readFileSync('studio/athlete/roster.json'));
for (const file of ['roster','roster-detail']) {
  test(file + ' keeps each player distinct through joint correction and clone reuse', async () => {
    const { scene } = await parse('studio/athlete/'+file+'.glb');
    const original = scene.getObjectByName('SuperHero_Court');
    assert.deepEqual(original.userData.roster.map(p=>p.name), profiles.map(p=>p.name));
    const faces = new Set(), builds = new Set();
    for (const [i,p] of profiles.entries()) {
      const root = clone(scene), bones = {};
      const player = dressPlayer(root, p.name, 13-i);
      assert.equal(player.index, i);
      root.traverse(o => { if (o.isBone) bones[o.name] = o; });
      const body = root.getObjectByName('SuperHero_Court');
      const key = body.morphTargetDictionary['Player_'+i];
      const offsets = body.geometry.morphAttributes.position[key];
      const pos = body.geometry.attributes.position;
      let face = 0, mass = 0, tris = 0, top = 0, lift = 0;
      for (let j=0; j<pos.count; j++) {
        const y = pos.getY(j);
        if (y>1.69) {
          top = Math.max(top,y+offsets.getY(j));
          lift = Math.max(lift,Math.abs(offsets.getY(j)));
        }
        if (y>1.57 && y<1.69) face += Math.abs(offsets.getZ(j));
        if (y>.4 && y<1.48) mass += Math.abs(offsets.getX(j));
      }
      // The unscaled MHR crown is 1.777 m above the shoe sole. Catch
      // both a stretched base skull and excess height on an identity key.
      assert.ok(top>1.77 && top<1.8 && lift<.02, p.name+' crown at '+top+' m');
      faces.add(face.toFixed(4)); builds.add(mass.toFixed(4));
      root.traverse(o => { if (o.isMesh) tris += o.geometry.index.count/3; });
      if (file==='roster') assert.ok(tris<=CONTRACT.body.budget.triangles, p.name);
      const rig = correctiveRig(root,bones);
      stance(bones,i%2 ? 'defender' : 'raider')();
      root.scale.setScalar(player.height);
      driveCorrectives(rig);
      assert.ok(Math.abs(soleHeight(player.shoes))<.001,p.name);
      assert.equal(body.morphTargetInfluences[key],1);
      assert.equal(original.morphTargetInfluences[key],0);
      assert.ok(rig.meshes[0].morphTargetInfluences.some((w,j)=>j!==key && w>0));
    }
    assert.equal(faces.size,14);
    assert.equal(builds.size,14);
  });
}

// The two surfaces have independent materials and shape keys. Check their
// actual seams after skinning, including a stance that rotates the neck.
for (const file of ['roster','roster-detail']) {
  test(file + ' closes both eyes against the lid rims on every face', async () => {
    const { scene } = await parse('studio/athlete/'+file+'.glb');
    const { Vector3 } = await import('three');
    const detailed = file==='roster-detail';
    const start = detailed ? 32 : 24, count = detailed ? 26 : 16;
    const rings = detailed ? 5 : 3;
    const contours = new Set();
    for (const [i,p] of profiles.entries()) {
      const root = clone(scene), bones = {};
      const { face } = dressPlayer(root,p.name);
      root.traverse(o => { if (o.isBone) bones[o.name] = o; });
      const body = root.getObjectByName('SuperHero_Court');
      const eyes = root.getObjectByName('Eyes');
      assert.equal(eyes.morphTargetInfluences[eyes.morphTargetDictionary['Player_'+i]],1);
      const hair = root.getObjectByName('Groom');
      assert.equal(hair.parent,bones.Head);
      assert.ok(hair.geometry.index.count>0);
      const key = body.geometry.morphAttributes.position[body.morphTargetDictionary['Player_'+i]];
      const pos = body.geometry.attributes.position;
      // Compare silhouette widths at the jaw, zygoma and temples to the
      // nearest mm, excluding the ears, neck and the top of the haircut.
      const widths = [1.6,1.65,1.704].map(y => {
        let width = 0;
        for (let v=0;v<pos.count;v++) {
          if (Math.abs(pos.getY(v)-y)<.013 && pos.getZ(v)>.063) {
            width = Math.max(width,Math.abs(pos.getX(v)+key.getX(v)));
          }
        }
        return Math.round(2000*width);
      });
      contours.add(widths.join('/'));
      const rig = correctiveRig(root,bones);
      stance(bones,i%2 ? 'defender' : 'raider')();
      driveCorrectives(rig);
      for (const blink of [0,.5,1]) {
        Object.assign(face,{blink,focus:.28,strain:.72});
        applyFace(face);
        assert.equal(hair.morphTargetInfluences[hair.morphTargetDictionary.Strain],.72);
        assert.equal(eyes.morphTargetInfluences[eyes.morphTargetDictionary['Blink_'+i]],blink);
        for (const side of [0,1]) {
          const rim = Array.from({length:count},(_,j)=>body.getVertexPosition(start+side*count+j,new Vector3()));
          const last = side*(rings*count+1)+1+(rings-1)*count;
          for (let j=0;j<count;j++) {
            const point = eyes.getVertexPosition(last+j,new Vector3());
            assert.ok(rim.some(v=>v.distanceTo(point)<.00001), p.name+' lid gap');
          }
        }
      }
    }
    assert.equal(contours.size,profiles.length);
  });
}
