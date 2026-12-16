// Sample the same local rotations, corrective weights and facial controls as Models.
// The Blender importer can reorient bone axes, so transfer character-space deltas.
import fs from 'node:fs';
import { parse } from '../test/lib/glb.mjs';
import { restFrames } from '../raid/src/anatomy.js';
import { movementRig, movements } from '../raid/src/movement.js';
import { correctiveRig, driveCorrectives } from '../raid/src/correctives.js';
import { dressPlayer } from '../raid/src/courtKit.js';
import { updateFace } from '../raid/src/face.js';

const fps = 25,
  tracks = [];
const round = (x) => +x.toFixed(7);
for (const [file, lead, index] of [
  ['roster-detail', 'r', 0],
  ['roster', 'l', 8],
]) {
  const { scene } = await parse('studio/athlete/' + file + '.glb');
  const bones = {};
  scene.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
  });
  const player = dressPlayer(scene, '', index);
  const rest = restFrames(scene, bones),
    rig = movementRig(scene, bones);
  const correct = correctiveRig(scene, bones);
  const names = Object.keys(bones).filter((n) => n !== 'root' && !n.includes('leaf'));
  const frames = [],
    markers = {};
  const bind = bones.pelvis.position.clone();
  for (const [name, motion] of Object.entries(movements)) {
    markers[frames.length + 1] = motion.label;
    const count = Math.round(motion.duration * fps);
    for (let i = 0; i < count; i++) {
      rig.sample(name, (motion.duration * i) / count, lead);
      driveCorrectives(correct);
      updateFace(player.face, 1 / fps, { active: !!motion.role });
      const pos = bones.pelvis.position.clone().sub(bind).applyQuaternion(rest.root);
      const rotations = names.map((n) => {
        const bone = bones[n];
        const delta = rest[bone.parent.name].clone().multiply(bone.quaternion).multiply(rest[n].clone().invert());
        return [delta.w, delta.x, -delta.z, delta.y].map(round);
      });
      const keys = { ...correct.w, [player.face.blinkKey]: player.face.blink, Focus: player.face.focus };
      frames.push({ offset: [pos.x, -pos.z, pos.y].map(round), rotations, keys });
    }
  }
  tracks.push({ file, names, frames, markers, index });
}
fs.writeFileSync(process.argv[2], JSON.stringify({ fps, tracks }));
