import { bakeKit } from './kit_bake.mjs';
import { studyFace } from '../raid/src/face.js';
// Freeze the same skinned positions used in the game for a Blender contact sheet.
import fs from 'node:fs';
import path from 'node:path';
import { Vector3, Color } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { parse } from '../test/lib/glb.mjs';
import { readGlb } from '../tools/check-assets.mjs';
import { dressPlayer } from '../raid/src/courtKit.js';
import { correctiveRig, driveCorrectives } from '../raid/src/correctives.js';
import { stance } from '../workbench/src/stance.js';

const file = 'studio/athlete/roster-detail.glb';
const { scene } = await parse(file);
const { json, bin } = readGlb(fs.readFileSync(file));
const work = process.argv[2];
const squads = JSON.parse(fs.readFileSync('workbench/gamedata.json')).squads;
const parts = ['SuperHero_Court', 'Shoes', 'Eyes'];
const players = [], meshes = {};
for (const name of parts) {
  const geo = scene.getObjectByName(name).geometry;
  meshes[name] = { uv: Array.from(geo.attributes.uv.array), idx: Array.from(geo.index.array) };
}
for (const [i, image] of json.images.entries()) {
  const view = json.bufferViews[image.bufferView];
  fs.writeFileSync(path.join(work, 'image' + i), bin.subarray(view.byteOffset, view.byteOffset + view.byteLength));
}
for (const team of squads) for (const p of team.players) {
  const root = clone(scene), bones = {};
  root.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const player = dressPlayer(root, p.name, players.length);
  const rig = correctiveRig(root, bones);
  stance(bones, 'relaxed')();
  driveCorrectives(rig);
  root.updateMatrixWorld(true);
  const pos = {};
  for (const name of parts) {
    const m = root.getObjectByName(name), v = new Vector3();
    const coords = [];
    for (let i = 0; i < m.geometry.attributes.position.count; i++) {
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      coords.push(+v.x.toFixed(6), +v.y.toFixed(6), +v.z.toFixed(6));
    }
    pos[name] = coords;
  }
  const groom = root.getObjectByName('Groom');
  const g = groom.geometry.clone().applyMatrix4(groom.matrixWorld);
  const fibres = {
    pos:Array.from(g.attributes.position.array,n=>+n.toFixed(6)),
    idx:Array.from(g.index.array),
    normal:Array.from(g.attributes.normal.array,n=>+n.toFixed(4)),
    color:Array.from(g.attributes.color.array,n=>+n.toFixed(5))
  };
  // Sample the same identity-corrected vertices and player clock as the game.
  // Sparse rows are [vertex, x, y, z] in the posed lineup coordinate system.
  const motion = {}, face = player.face;
  for (const m of [face.body,face.eyes,face.groom]) {
    const keys = motion[m.name] = {};
    const v = new Vector3();
    for (const key of [face.blinkKey,'Focus','Strain','Relief']) {
      const j = m.morphTargetDictionary[key];
      if (j===undefined) continue;
      const delta = m.geometry.morphAttributes.position[j];
      const rows = keys[key===face.blinkKey?'blink':key.toLowerCase()] = [];
      m.morphTargetInfluences[j] = 1;
      for (let k=0;k<delta.count;k++) {
        if (!v.fromBufferAttribute(delta,k).lengthSq()) continue;
        m.getVertexPosition(k,v).applyMatrix4(m.matrixWorld);
        rows.push([k,+v.x.toFixed(6),+v.y.toFixed(6),+v.z.toFixed(6)]);
      }
      m.morphTargetInfluences[j] = 0;
    }
  }
  const frames = [];
  for (let n=0;n<180;n++) {
    studyFace(face,1/30);
    frames.push([face.blink,face.focus,face.strain,face.relief,face.x,face.y].map(x=>+x.toFixed(5)));
  }
  const skin = new Color().setHSL(.07,.35,.36 + .3*p.skin).multiplyScalar(1.9);
  players.push({ pos, fibres, motion, frames, skin:skin.toArray(), team:team.color, shorts:team.alt, name:p.name, num:p.num, id:player.index, height:player.height });
}
fs.writeFileSync(path.join(work,'lineup.json'), JSON.stringify({players,meshes}));
await bakeKit(file,work,players);
