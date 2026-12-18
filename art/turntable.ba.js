// Render both squads at eight azimuths and two elevations from the saved Blender scene.
// ba --session NAME script art/turntable.ba.js --root WORK --params '{"blend":"/abs/Roster.blend","work":"/abs/WORK"}'
await ba.session.open({path: params.blend});
const turn = D.scenes.get('Head turntables');
C.window.scene = turn;
const radians = (d) => d * Math.PI / 180;
const assert = (ok, what) => { if (!ok) throw new Error('turntable: ' + what); };

const pivots = Array.from(turn.objects).filter((o) => o.type === 'EMPTY');
assert(pivots.length === 14 && pivots.every((o) => o.children.length === 3), 'expected 14 pivots of 3 parts');
assert(Array.from(D.images).every((i) => i.source !== 'FILE' || i.packed_file), 'unpacked image');
assert(D.objects.get('SuperHero_Court').data.shape_keys.key_blocks.length === 64, 'body shape keys');
assert(D.objects.get('Eyes').data.shape_keys.key_blocks.length === 29, 'eye shape keys');
for (let angle = 0; angle < 360; angle++) {
  turn.frame_set(angle + 1);
  const deps = C.evaluated_depsgraph_get();
  for (const o of pivots)
    assert(Math.abs(o.evaluated_get(deps).rotation_euler.z - radians(angle)) < 1e-5, `orientation ${angle}`);
}

const views = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => [a, 0]).concat([[0, 53], [0, -34]]);
const shots = [];
for (const [angle, tilt] of views) {
  turn.frame_set(angle + 1);
  for (const pivot of pivots) pivot.rotation_euler.x = radians(tilt);
  const shot = await ba.render.frame({path: `${params.work}/angle-${String(angle).padStart(3, '0')}-${tilt}.png`, frame: angle + 1, attach: 'none'});
  shots.push(shot.path);
}

// Two proof sheets keep each player in the same column across all angles.
const w = turn.render.resolution_x, h = turn.render.resolution_y / 2;
const frame = new Float32Array(w * h * 2 * 4);
const proofs = [];
for (const [row, name] of [[0, 'Hawks'], [1, 'Cobras']]) {
  const pixels = new Float32Array(w * h * views.length * 4);
  shots.slice().reverse().forEach((path, j) => {
    const image = D.images.load(path);
    image.pixels.foreach_get(frame);
    pixels.set(frame.subarray(row * h * w * 4, (row + 1) * h * w * 4), j * h * w * 4);
    D.images.remove(image);
  });
  const proof = D.images.new(name, w, h * views.length);
  proof.pixels.foreach_set(pixels);
  proofs.push((await ba.image.save({image: proof.name, path: `${params.work}/${name}.png`})).path);
}
export default {players: pivots.length, shots, proofs};
