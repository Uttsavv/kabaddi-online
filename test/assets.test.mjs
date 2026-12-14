import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONTRACT, checkAsset, readGlb } from '../tools/check-assets.mjs';

const ATHLETE = 'raid/assets/athlete.glb';

function writeGlb({ json, bin }) {
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20), chunks = [j, bin && pad(bin, 0)].filter(Boolean);
  const total = 12 + chunks.reduce((n, c) => n + 8 + c.length, 0), out = Buffer.alloc(total);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  let off = 12;
  chunks.forEach((c, i) => { out.writeUInt32LE(c.length, off); out.writeUInt32LE(i ? 0x004e4942 : 0x4e4f534a, off + 4); c.copy(out, off + 8); off += 8 + c.length; });
  return out;
}

const mutate = (file, fn) => { const g = readGlb(fs.readFileSync(file)); fn(g.json); return writeGlb(g); };
const errorsOf = (buf, kind) => checkAsset(buf, kind).errors.join('\n');

for (const [file, kind] of Object.entries(CONTRACT.files)) {
  test(`${file} meets the ${kind} contract`, () => assert.deepEqual(checkAsset(fs.readFileSync(file), kind).errors, []));
}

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
  const buf = mutate(ATHLETE, (j) => { for (const n of j.nodes) if (/SuperHero/.test(n.name || '')) n.name = 'Body'; });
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
