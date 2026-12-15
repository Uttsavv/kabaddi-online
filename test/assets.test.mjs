import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONTRACT, checkAsset, readGlb } from '../tools/check-assets.mjs';
import { parse, writeGlb } from './lib/glb.mjs';

const ATHLETE = 'raid/assets/athlete.glb';

const mutate = (file, fn) => { const g = readGlb(fs.readFileSync(file)); fn(g.json); return writeGlb(g); };
const errorsOf = (buf, kind) => checkAsset(buf, kind).errors.join('\n');

for (const [file, kind] of Object.entries(CONTRACT.files)) {
  test(`${file} meets the ${kind} contract`, () => assert.deepEqual(checkAsset(fs.readFileSync(file), kind).errors, []));
}

test('the modular body keeps each part a separate skinned mesh on one skeleton', async () => {
  const { scene } = await parse('studio/athlete/kit.glb');
  const parts = {}; scene.traverse((o) => { if (o.isSkinnedMesh) parts[o.name] = o; });
  for (const n of ['Body', 'Jersey', 'Shorts', 'Shoes', 'Hair']) assert.ok(parts[n], 'missing ' + n);
  const bones = parts.Body.skeleton.bones;
  for (const o of Object.values(parts)) assert.deepEqual(o.skeleton.bones, bones, o.name + ' has its own skeleton');
  assert.equal(parts.Jersey.userData.tint, 'jersey'); assert.equal(parts.Shorts.userData.tint, 'shorts');
});

test('a modular body missing a kit part is rejected', () => {
  const buf = mutate('studio/athlete/kit.glb', (j) => { j.nodes.find((n) => n.name === 'Shorts').name = 'Trunks'; });
  assert.match(errorsOf(buf, 'body'), /modular body has no Shorts mesh/);
});

test('a renamed bone is rejected', () => {
  const buf = mutate(ATHLETE, (j) => { j.nodes.find((n) => n.name === 'Head').name = 'head'; });
  assert.match(errorsOf(buf, 'body'), /missing bones: Head/);
});

test('centimetre scale is rejected', () => {
  const buf = mutate(ATHLETE, (j) => { const a = j.nodes.find((n) => n.name === 'Armature') || j.nodes.find((n) => n.children?.length); a.scale = [100, 100, 100]; });
  assert.match(errorsOf(buf, 'body'), /Head bone at y=/);
});

test('a character facing -Z is rejected', () => {
  const buf = mutate(ATHLETE, (j) => { const a = j.nodes.find((n) => n.name === 'Armature'); a.rotation = [0, 1, 0, 0]; });
  assert.match(errorsOf(buf, 'body'), /must face \+Z|left hand must be on \+X/);
});

test('a missing base clip is rejected', () => {
  const buf = mutate(ATHLETE, (j) => { j.animations.find((a) => a.name === 'Sword_Dash').name = 'Dash'; });
  assert.match(errorsOf(buf, 'body'), /missing clips .*Sword_Dash/);
});

test('a body mesh without SuperHero in its name is rejected', () => {
  const buf = mutate(ATHLETE, (j) => { for (const n of j.nodes) if (/SuperHero/.test(n.name || '')) n.name = 'Mesh'; });
  assert.match(errorsOf(buf, 'body'), /SuperHero/);
});

test('Draco compression is rejected', () => {
  const buf = mutate(ATHLETE, (j) => { j.extensionsUsed = ['KHR_draco_mesh_compression']; });
  assert.match(errorsOf(buf, 'body'), /KHR_draco_mesh_compression/);
});

test('a badly named move clip is rejected', () => {
  const buf = mutate('studio/clips/kabaddi_moves.glb', (j) => { j.animations[0].name = 'raid_toe_touch'; });
  assert.match(errorsOf(buf, 'moves'), /does not match/);
});

test('every base clip the game code names is in the contract', () => {
  const clips = new Set(readGlb(fs.readFileSync(ATHLETE)).json.animations.map((a) => a.name));
  const sources = ['raid/src', 'raidlab/src', 'workbench/src', 'studio/src'].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
  const named = new Set();
  for (const f of sources) for (const [, s] of fs.readFileSync(f, 'utf8').matchAll(/['"`]([A-Za-z0-9_]+)['"`]/g)) if (clips.has(s)) named.add(s);
  const unlisted = [...named].filter((c) => !CONTRACT.body.requiredClips.includes(c));
  assert.deepEqual(unlisted, [], 'add these to body.requiredClips in contract/athlete.contract.json');
});
