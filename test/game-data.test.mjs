import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as GD from '../workbench/gamedata.js';
import { SPEC, C } from '../raid/src/cfg.js';
import { readGlb } from '../tools/check-assets.mjs';
import { validateMoves } from '../data/moves/schema.mjs';

const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const data = json('workbench/gamedata.json');
const versions = json('workbench/versions.json');
const specKeys = new Set(Object.values(SPEC).flatMap((g) => Object.keys(g)));
const clipsIn = (f) => new Set(readGlb(fs.readFileSync(f)).json.animations.map((a) => a.name));

function target() {
  return { C: { ...C }, T: {}, SQUADS: [], STYLES: {}, COURT: {} };
}
function useEveryExport(d) {
  GD.applyGameData(d, target());
  for (const a of Object.keys(d.slots || {})) GD.clipFor(d, a);
  GD.bodyFile(d); GD.musicFor(d, 'raid'); GD.propsFor(d);
}

test('gamedata.json is a kabaddi-gamedata file', () => assert.equal(data.format, 'kabaddi-gamedata'));

test('an empty gamedata file changes nothing', () => {
  const t = target(), before = JSON.stringify(t);
  GD.applyGameData({}, t);
  assert.equal(JSON.stringify(t), before);
  useEveryExport({});
});

for (const section of Object.keys(data).filter((k) => !['format', 'version'].includes(k))) {
  test(`gamedata section "${section}" works on its own`, () => {
    const only = { format: data.format, version: data.version, [section]: data[section] };
    if (section === 'arenas') only.arena = data.arena;
    useEveryExport(only);
  });
}

test('every tuning key in gamedata.json is a real game or Raid Lab setting', () => {
  const lab = fs.readFileSync('raidlab/src/lab.js', 'utf8').match(/const T = \{([\s\S]*?)\n\};/)[1];
  const labKeys = new Set([...lab.matchAll(/(\w+)\s*:/g)].map((m) => m[1]));
  const unknown = Object.keys(data.tuning).filter((k) => (k.startsWith('lab_') ? !labKeys.has(k.slice(4)) : !specKeys.has(k)));
  assert.deepEqual(unknown, []);
});

test('every C.<name> the game reads has a dev-panel spec entry in raid/src/cfg.js', () => {
  const read = new Set();
  for (const f of fs.readdirSync('raid/src').filter((f) => f.endsWith('.js') && f !== 'cfg.js')) {
    for (const [, k] of fs.readFileSync(`raid/src/${f}`, 'utf8').matchAll(/\bC\.([A-Za-z_]\w*)/g)) read.add(k);
  }
  assert.deepEqual([...read].filter((k) => !specKeys.has(k)), []);
});

test('every clip a gamedata slot plays exists in a clip file', () => {
  const all = new Set(['raid/assets/athlete.glb', 'studio/clips/kabaddi_moves.glb', 'studio/mocap/kabaddi_mocap.glb'].flatMap((f) => [...clipsIn(f)]));
  const missing = Object.entries(data.slots).filter(([, s]) => !all.has(s.clip)).map(([a, s]) => `${a}: ${s.clip}`);
  assert.deepEqual(missing, []);
});

test('versions.json: ids are unique and every file exists', () => {
  const lists = [['body', versions.body], ...Object.entries(versions.clips).map(([k, v]) => [`clips.${k}`, v])];
  for (const [name, list] of lists) {
    const ids = list.map((v) => v.id);
    assert.equal(new Set(ids).size, ids.length, `${name} has duplicate ids`);
    for (const v of list) assert.ok(fs.existsSync(v.file), `${name} ${v.id}: ${v.file} does not exist`);
  }
  for (const m of versions.music) assert.ok(fs.existsSync(m.file), `${m.file} does not exist`);
});

test('versions.json: every clip version names a clip that is in its file', () => {
  for (const [slot, list] of Object.entries(versions.clips)) for (const v of list) assert.ok(clipsIn(v.file).has(v.clip), `${slot} ${v.id}: ${v.clip} is not in ${v.file}`);
});

test('every body version is wired into the loader and the workbench build', () => {
  const build = fs.readFileSync('workbench/build.mjs', 'utf8');
  assert.deepEqual(GD.BODY_FILES, Object.fromEntries(versions.body.map((b) => [b.id, b.file])));
  for (const b of versions.body) assert.ok(build.includes(`'../${b.file}'`), `workbench/build.mjs does not inline ${b.file}`);
});

test('the moves table matches its schema', () => {
  assert.deepEqual(validateMoves(fs.readFileSync('data/moves/kabaddi_moves.csv', 'utf8')), []);
});
