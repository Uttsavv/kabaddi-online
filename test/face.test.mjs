import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Texture } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { parse } from './lib/glb.mjs';
import { dressPlayer } from '../raid/src/courtKit.js';
import { animateFaces, studyFace, updateFace } from '../raid/src/face.js';

const { scene } = await parse('studio/athlete/roster.glb');
scene.getObjectByName('Eyes').material.map = new Texture();

function player(i) {
  const root = clone(scene);
  const { face } = dressPlayer(root,'',i);
  root.updateMatrixWorld(true);
  return {root,face};
}

test('individual blink clocks, gaze and materials are independent after cloning', () => {
  const starts = new Set();
  for (let i=0;i<14;i++) {
    const {face:f} = player(i);
    starts.add(f.blinkAt);
    const frames = [];
    for (let n=0;n<180;n++) {
      studyFace(f,1/30);
      frames.push({...f});
    }
    assert.ok(frames[30].x>2 && frames[65].x< -2);
    assert.ok(frames.slice(85,90).some(v=>v.blink>.96));
    assert.ok(frames[103].strain>.6 && frames[103].focus<.35);
    assert.ok(frames[156].relief>.6 && frames[156].strain<.03);
  }
  assert.equal(starts.size,14);
  const {face:f,root} = player(1), {face:other} = player(1);
  root.rotation.y = Math.PI;
  root.updateMatrixWorld(true);
  const target = new Vector3(1,1.67,2).applyMatrix4(f.bind).applyMatrix4(f.head.matrixWorld);
  updateFace(f,.25,{target,active:true});
  assert.ok(f.x>3 && f.iris.offset.x<0);
  assert.equal(other.iris.offset.x,0);
  assert.equal(other.iris.repeat.y,1);
});

test('raider follows the intended tag, then the holder and ignores benched players', () => {
  const players = [0,1,1,1,0].map(team=>({team}));
  const [raider,near,tag,bench,mate] = players;
  const list = players.map((_,i)=>player(i));
  for (const [i,p] of list.entries()) p.root.position.z = [0,1,3,.1,.15][i];
  bench.state = 'bench';
  const tick = (live=true,hold=null) => animateFaces({players,list},1/15,raider,live,hold,p=>p.team===1);
  tick();
  const f = list[0].face;
  assert.equal(f.watching,near);
  raider.act = {tgt:tag};
  tick();
  assert.equal(f.watching,tag);
  tick(true,{holders:[near]});
  assert.equal(f.watching,near);
  assert.ok(f.contact && list[1].face.contact && !list[2].face.contact);
  assert.equal(list[players.indexOf(mate)].face.focus,0);
  assert.equal(list[3].face.focus,0);
  tick(false);
  assert.ok(!f.contact && list[1].face.relief>0 && !f.relief);
});
