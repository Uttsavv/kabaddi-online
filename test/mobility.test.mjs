import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { parse } from './lib/glb.mjs';
import { clampPose, clipFit, fitClip, limbClearance, measure, restFrames, spreadSpine, violations } from '../raid/src/anatomy.js';
import { mixClean } from '../raid/src/clippose.js';
import { dressPlayer } from '../raid/src/courtKit.js';

const moves = (await parse('studio/clips/kabaddi_moves.glb')).animations;
const mocap = (await parse('studio/mocap/kabaddi_mocap.glb')).animations;
// Baked studio moves already carry the hip hinge (the studio poses through spreadSpine), so only these still need it at runtime.
const reaches = new Set(['KB_def_waist_hold__defender']);
const pos = bone => bone.getWorldPosition(new Vector3());
const rotation = bone => bone.getWorldQuaternion(new Quaternion());

for (const file of ['roster','roster-detail']) {
  const {scene,animations} = await parse('studio/athlete/'+file+'.glb');
  test(file+' keeps the raised trim skinned and the dye coordinates continuous', () => {
    const geo = scene.getObjectByName('SuperHero_Court').geometry;
    const {position,_pattern:pattern,skinWeight} = geo.attributes;
    assert.equal(pattern.count,position.count);
    assert.equal(pattern.itemSize,4);
    let collar = 0, cuff = 0, hem = 0;
    for (let i=0;i<pattern.count;i++) {
      const w = skinWeight.getX(i)+skinWeight.getY(i)+skinWeight.getZ(i)+skinWeight.getW(i);
      assert.ok(Math.abs(w-1)<.0001 && Number.isFinite(pattern.getW(i)));
      if (Math.abs(pattern.getW(i)-.002)<.00001) {
        if (pattern.getY(i)<1) hem++;
        else if (Math.abs(pattern.getX(i))>.2) cuff++;
        else collar++;
      }
    }
    assert.ok(collar>20 && cuff>20 && hem>20);
  });

  test(file+' keeps the waist trim continuous and skin folds off the shorts', () => {
    const mesh = scene.getObjectByName('SuperHero_Court'), geo = mesh.geometry;
    const {_pattern:pattern,normal} = geo.attributes;
    const rings = [.985,.991,1.019,1.028,1.033].map(y=>({y,quadrants:new Set()}));
    const keys = Object.entries(mesh.morphTargetDictionary)
      .filter(([name])=>/^(hip|knee)/.test(name)).map(([,index])=>geo.morphAttributes.normal[index]);
    assert.ok(keys.length>0);
    let front = 0;
    for (let i=0;i<pattern.count;i++) {
      const x = pattern.getX(i), y = pattern.getY(i), z = pattern.getZ(i);
      for (const ring of rings) {
        if (Math.abs(y-ring.y)<.00001) ring.quadrants.add(Number(x>0)+2*Number(z>0));
      }
      if (z>.076 && y>.885 && y<.93 && Math.abs(x)<.069) {
        front++;
        assert.ok(normal.getZ(i)>.9);
        for (const key of keys) assert.ok(new Vector3().fromBufferAttribute(key,i).length()<.001);
      }
    }
    assert.ok(front>=4);
    for (const ring of rings) assert.equal(ring.quadrants.size,4);
  });

  test(file+' transfers reach to the hips without moving planted feet', () => {
    const root = clone(scene), bones = {};
    dressPlayer(root,'',0);
    root.traverse(o=>{ if (o.isBone) bones[o.name] = o; });
    const rest = restFrames(root,bones), fit = clipFit(bones);
    root.rotation.y = 1.13;
    root.scale.setScalar(1.05);
    const hinged = new Set();
    for (const clip of [...moves,...mocap,...animations]) {
      const {name} = clip;
      const mixer = new AnimationMixer(root);
      const action = mixer.clipAction(fitClip(clip,fit.ratio,fit.offset)).play();
      let hinge = 0;
      for (let n=0;n<24;n++) {
        action.time = clip.duration*n/24;
        mixClean(mixer,0);
        const feet = [bones.foot_l,bones.foot_r], before = feet.map(pos);
        const pelvis = rotation(bones.pelvis);
        spreadSpine(root,bones,rest);
        hinge = Math.max(hinge,pelvis.angleTo(rotation(bones.pelvis)));
        for (const [i,foot] of feet.entries()) {
          const mm = before[i].distanceTo(pos(foot))*1000;
          assert.ok(mm<1,name+' hinge shifted ankle by '+mm+' mm');
        }
        clampPose(root,bones,rest,true);
        assert.deepEqual(violations(measure(root,bones,rest),.5),[],name+' frame '+n);
        assert.ok(limbClearance(root,bones)>=.999,name+' leg entered chest');
      }
      if (hinge>.035 && reaches.has(name)) hinged.add(name);
      mixClean(mixer,0);
      mixer.stopAllAction();
    }
    assert.deepEqual(hinged,reaches);
  });
}
