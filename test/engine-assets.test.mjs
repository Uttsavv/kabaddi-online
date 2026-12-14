import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildAssetIndex, byId, usedBy, unused, search, clipSourceOf, TYPES, TYPE_TAB } from '../workbench/src/engine/assets_model.js';

const VERSIONS = {
  body: [{ id: 'v1', label: 'Mannequin', date: '2026-12-13', file: 'a.glb' }, { id: 'v2', label: 'Stocky', date: '2026-12-14', file: 'b.glb' }],
  clips: { raider_idle: ['KB_idle_raider_prowl', 'MC_prowl'] },
};
const fixture = () => ({
  arena: 'spike',
  slots: { raider_idle: { clip: 'KB_idle_raider_prowl' }, raider_run: { clip: 'Jog_Fwd_Loop' }, def_block: { clip: 'KB_gone' } },
  items: { trophy: { name: 'League trophy', kind: 'trophy', color: '#f2c14e' }, cone: { name: 'Marker cone', kind: 'cone' }, bottle: { name: 'Water bottle', kind: 'bottle' } },
  arenas: { spike: { name: 'Spike gym', mat: '#e8673a', props: [{ item: 'trophy', x: 1, z: 2 }], material: 'chalk' }, neon: { name: 'Neon', props: [] } },
  sounds: { drum: { name: 'Drum hit', layers: [{}] } },
  music: { theme: { name: 'Main theme', file: 'audio/t.mp3' } },
  materials: { chalk: { name: 'Chalk lines', color: '#fff' }, rubber: { name: 'Rubber mat' } },
  sequences: { intro: { name: 'Raid intro', tracks: [{ clip: 'KB_raid_bonus', at: 0 }, { sound: 'drum', at: 1 }] } },
  animGraphs: { raider: { name: 'Raider graph', states: { idle: { clip: 'KB_idle_raider_prowl' }, run: { anim: 'Jog_Fwd_Loop' } } } },
  looks: { dusk: { name: 'Dusk', mats: ['rubber'] } },
  models: { athlete: { name: 'Athlete', body: 'v2' } },
});
const CLIPS = ['KB_idle_raider_prowl', 'MC_prowl', 'Jog_Fwd_Loop', 'KB_raid_bonus', 'Idle_Loop'];
const build = (D = fixture(), snapshots = []) => buildAssetIndex({ D, VERSIONS, clipNames: CLIPS, meta: { snapshots, slots: [{ id: 'raider_idle', group: 'raider', name: 'Stance (prowl)' }], slotGroups: [['raider', 'Raider']] } });

test('clip source follows the name prefix, as main.js does', () => {
  assert.equal(clipSourceOf('KB_raid_bonus'), 'kabaddi');
  assert.equal(clipSourceOf('MC_prowl'), 'mocap');
  assert.equal(clipSourceOf('Walk_Loop'), 'base');
  const ix = byId(build());
  assert.equal(ix.get('clip:MC_prowl').source, 'mocap');
  assert.equal(ix.get('clip:Idle_Loop').group, 'Base mocap (Quaternius)');
});

test('covers every type and links uses both ways', () => {
  const E = build(fixture(), [{ id: 's2', label: 'After tuning', at: 2 }, { id: 's1', label: 'First', at: 1 }]);
  const types = new Set(E.map((e) => e.type));
  for (const [t] of TYPES) assert.ok(types.has(t), t);
  const ix = byId(E);
  assert.deepEqual(ix.get('action:raider_idle').refs, ['clip:KB_idle_raider_prowl']);
  assert.equal(ix.get('action:raider_idle').group, 'Raider');
  assert.deepEqual(ix.get('arena:spike').refs.sort(), ['item:trophy', 'material:chalk']);
  assert.deepEqual(usedBy(E, 'item:trophy'), ['arena:spike']);
  assert.deepEqual(ix.get('sequence:intro').refs.sort(), ['clip:KB_raid_bonus', 'sound:drum']);
  assert.deepEqual(ix.get('animGraph:raider').refs.sort(), ['clip:Jog_Fwd_Loop', 'clip:KB_idle_raider_prowl']);
  assert.deepEqual(ix.get('look:dusk').refs, ['material:rubber']);
  assert.deepEqual(ix.get('clip:KB_idle_raider_prowl').usedBy.sort(), ['action:raider_idle', 'animGraph:raider']);
  assert.deepEqual(ix.get('model:athlete').refs, ['body:v2']);
  assert.deepEqual(ix.get('body:v2').usedBy, ['model:athlete']);
  assert.deepEqual(ix.get('snapshot:s1').versions.map((v) => v.label), ['First', 'After tuning']);
  for (const e of E) for (const r of e.refs) assert.ok(ix.get(r).usedBy.includes(e.id), `${e.id} -> ${r}`);
});

test('versions: clip takes per action and body versions', () => {
  const ix = byId(build());
  const v = ix.get('action:raider_idle').versions;
  assert.deepEqual(v.map((x) => [x.id, x.cur]), [['clip:KB_idle_raider_prowl', true], ['clip:MC_prowl', false]]);
  assert.deepEqual(ix.get('clip:MC_prowl').versionOf, ['action:raider_idle']);
  assert.deepEqual(ix.get('body:v1').versions.map((x) => x.cur), [false, true]);
});

test('missing clips are kept as missing, not dropped', () => {
  const ix = byId(build());
  assert.equal(ix.get('clip:KB_gone').missing, true);
  assert.deepEqual(ix.get('clip:KB_gone').usedBy, ['action:def_block']);
});

test('unused finds only referable assets nothing uses', () => {
  const ids = unused(build()).map((e) => e.id).sort();
  assert.deepEqual(ids, ['body:v1', 'clip:Idle_Loop', 'item:bottle', 'item:cone', 'look:dusk']);
});

test('search matches every word, filters by type', () => {
  const E = build();
  assert.deepEqual(search(E, 'trophy').map((e) => e.id), ['item:trophy']);
  assert.deepEqual(search(E, 'raid bonus', ['clip']).map((e) => e.id), ['clip:KB_raid_bonus']);
  assert.equal(search(E, '', new Set(['item'])).length, 3);
  assert.equal(search(E, 'trophy', ['clip']).length, 0);
});

test('old files without the engine sections still index', () => {
  const D = fixture(); delete D.looks; delete D.materials; delete D.sequences; delete D.animGraphs; delete D.models;
  const E = build(D);
  assert.ok(E.length > 5);
  assert.equal(E.filter((e) => e.type === 'look').length, 0);
});

test('every type opens a real workbench tab', () => {
  const tabs = new Set(['animations', 'players', 'models', 'items', 'arenas', 'sounds', 'tuning', 'videos', 'design', 'versions', 'data', 'materials', 'sequencer', 'animgraph', 'lighting', 'post']);
  for (const [t] of TYPES) assert.ok(tabs.has(TYPE_TAB[t]), t);
});

test('the shipped gamedata.json indexes cleanly', () => {
  const D = JSON.parse(readFileSync(new URL('../workbench/gamedata.json', import.meta.url), 'utf8'));
  const meta = JSON.parse(readFileSync(new URL('../workbench/src/clipmeta.json', import.meta.url), 'utf8'));
  const names = [...new Set([...Object.keys(meta), ...Object.values(D.slots).map((s) => s.clip)])];
  const E = buildAssetIndex({ D, VERSIONS, clipNames: names });
  const ix = byId(E);
  assert.equal(E.filter((e) => e.type === 'action').length, Object.keys(D.slots).length);
  assert.equal(E.filter((e) => e.type === 'item').length, Object.keys(D.items).length);
  for (const [id, a] of Object.entries(D.arenas)) for (const p of a.props || []) assert.ok(ix.get('item:' + p.item)?.usedBy.includes('arena:' + id));
  for (const e of E) for (const r of e.refs) assert.ok(ix.has(r), r);
});
