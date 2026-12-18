// Validate the saved animation and render a progression from ready to release.
// ba --session NAME script art/review_face.ba.js --root WORK --params '{"blend":"/abs/Roster.blend","work":"/abs/WORK"}'
await ba.session.open({path: params.blend});
const scene = D.scenes.get('Raid and tackle');
C.window.scene = scene;
const assert = (ok, what) => { if (!ok) throw new Error('review_face: ' + what); };

assert(scene.frame_end === 180 && scene.render.fps === 30, 'expected 180 frames at 30 fps');
const objects = Array.from(scene.objects);
const bodies = objects.filter((o) => o.name.includes('SuperHero_Court'));
const eyes = objects.filter((o) => o.name.includes('Eyes'));
assert(bodies.length === 14 && eyes.length === 14, 'expected 14 bodies and 14 pairs of eyes');
for (let frame = 1; frame <= 180; frame++) {
  scene.frame_set(frame);
  const deps = C.evaluated_depsgraph_get();
  for (const obj of bodies) {
    const keys = obj.evaluated_get(deps).data.shape_keys.key_blocks;
    for (const k of ['Blink', 'Focus', 'Strain', 'Relief'])
      assert(keys[k].value >= 0 && keys[k].value <= 1, `${obj.name} ${k} out of range at ${frame}`);
    if (frame === 104) assert(keys['Strain'].value > .55, `${obj.name} not straining at 104`);
    if (frame === 157) assert(keys['Relief'].value > .55, `${obj.name} not relieved at 157`);
  }
  for (const obj of eyes) {
    const data = obj.evaluated_get(deps).data;
    const mapping = Array.from(data.materials[0].node_tree.nodes).find((n) => n.type === 'MAPPING');
    const closure = data.shape_keys.key_blocks['Blink'].value;
    assert(Math.abs(mapping.inputs['Scale'].default_value.y + closure - 1) < 1e-5, `${obj.name} iris ignores blink at ${frame}`);
  }
}

const render = async (frame, name) =>
  (await ba.render.frame({path: `${params.work}/${name}${frame}.png`, frame, attach: 'none'})).path;

const studies = [];
for (const frame of [20, 88, 104, 157]) studies.push(await render(frame, 'study'));
scene.camera.location.x = -1.02;
scene.camera.location.z = 1.88;
scene.camera.data.ortho_scale = .306;
scene.cycles.samples = 12;
const w = 360, h = 408;
scene.render.resolution_x = w;
scene.render.resolution_y = h;
const frames = [1, 31, 88, 104, 157];
const pixels = new Float32Array(h * w * frames.length * 4);
const column = new Float32Array(h * w * 4);
for (const [j, frame] of frames.entries()) {
  const image = D.images.load(await render(frame, 'detail'));
  image.pixels.foreach_get(column);
  for (let y = 0; y < h; y++)
    pixels.set(column.subarray(y * w * 4, (y + 1) * w * 4), (y * w * frames.length + j * w) * 4);
  D.images.remove(image);
}
const proof = D.images.new('Expressions', w * frames.length, h);
proof.pixels.foreach_set(pixels);
const sheet = await ba.image.save({image: proof.name, path: `${params.work}/expressions.png`});
export default {bodies: bodies.length, studies, sheet: sheet.path};
