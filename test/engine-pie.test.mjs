import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRaid, stepRaid, defenderLayout, resultText } from '../workbench/src/engine/pie_sim.js';

// The shipped game data carries every lab_* tuning value (see LAB_SPEC in workbench/src/data.js).
const TUNING = JSON.parse(fs.readFileSync('workbench/gamedata.json', 'utf8')).tuning;
// Default squad shape from the editor's SPOT table: two raiders, two corners, two covers, an all-rounder.
const SPOTS = [[-1.2, 0], [-0.6, 1.4], [4.7, -3.7], [4.7, 3.7], [3.9, -1.7], [3.9, 1.7], [5.6, 0]];
const LAYOUT = defenderLayout(SPOTS, { halfL: 6.5, halfW: 5, baulk: 3.75, bonus: 4.75 });

function play(tuning, policy, seed = 1, seconds = 45) {
  const s = createRaid(tuning, LAYOUT, seed), events = [];
  for (let i = 0; i < seconds * 60 && s.phase !== 'over'; i++) events.push(...stepRaid(s, policy(s), 1 / 60));
  return { s, events, types: events.map((e) => e.type) };
}
const walkIn = () => ({ mx: 1, mz: 0 });
const nearest = (s) => Math.min(...s.defs.map((d) => Math.hypot(d.x - s.raider.x, d.z - s.raider.z)));
// Walk in until a defender is 1.6 m away (in reach at the default tag reach), hand touch, then sprint home.
const touchAndRun = (s) => {
  if (!s.touchSent) { if (nearest(s) < 1.6) { s.touchSent = true; return { hand: true }; } return { mx: 1 }; }
  return { mx: -1, sprint: true };
};

test('every lab_* value the simulation reads is in the game data', () => {
  const src = fs.readFileSync('workbench/src/engine/pie_sim.js', 'utf8');
  for (const k of new Set(src.match(/lab_\w+/g))) assert.equal(typeof TUNING[k], 'number', k);
});

test('defenders take their spots on the far half, mirrored, inside the court', () => {
  assert.equal(LAYOUT.defenders.length, 7);
  for (const d of LAYOUT.defenders) { assert.ok(d.x > 1 && d.x < 6.5, `x ${d.x}`); assert.ok(Math.abs(d.z) < 5); }
  // the left corner (z -3.7 in the editor) stands on the defenders' own left
  assert.ok(Math.abs(LAYOUT.defenders[2].z - 3.7) < 1e-9);
  const keys = new Set(LAYOUT.defenders.map((d) => `${d.x},${d.z}`));
  assert.equal(keys.size, 7, 'no two defenders share a spot');
});

test('a raider who walks into the defenders is tackled', () => {
  const { s, types } = play(TUNING, walkIn);
  assert.equal(s.result.kind, 'caught');
  assert.equal(s.result.def, 1);
  assert.ok(types.includes('pounce'));
  assert.equal(types.at(-1), 'caught');
});

test('touch and run back over the midline scores one point per defender touched', () => {
  const { s, events } = play(TUNING, touchAndRun);
  const touches = events.filter((e) => e.type === 'touch' && e.fresh);
  assert.equal(touches.length, 1);
  assert.equal(s.result.kind, 'returned');
  assert.equal(s.result.att, 1);
  assert.equal(events.at(-1).type, 'returned');
  assert.ok(s.raider.x < 0);
});

test('the raid clock runs out', () => {
  const { s, types } = play(TUNING, (st) => (st.raider.x < 1 ? { mx: 1 } : {}), 1, 60);
  assert.equal(s.result.kind, 'timeout');
  assert.equal(types.at(-1), 'timeout');
  assert.ok(Math.abs(s.t - TUNING.lab_raidTime) < 0.2, `ended at ${s.t}`);
  const short = play({ ...TUNING, lab_raidTime: 10 }, () => ({}), 1, 60);
  assert.ok(Math.abs(short.s.t - 10) < 0.2);
});

test('tuning changes change the outcome', () => {
  // no catch radius: nobody can hold him, the walk-in survives to the clock
  assert.equal(play({ ...TUNING, lab_catchR: 0 }, walkIn).s.result.kind, 'timeout');
  // a defence that springs instantly and lunges far catches the same touch-and-run
  const hard = play({ ...TUNING, lab_windup: 0, lab_lungeSpeed: 10, lab_catchR: 1.5 }, touchAndRun);
  assert.equal(hard.s.result.kind, 'caught');
  // a short tag reach means the hand never lands from where he reached for it
  const short = play({ ...TUNING, lab_tagReach: 0.8 }, touchAndRun);
  assert.notEqual(short.s.result.kind, 'returned');
});

test('edits to the live tuning object apply mid-raid', () => {
  const live = { ...TUNING };
  const s = createRaid(live, LAYOUT, 1);
  for (let i = 0; i < 60; i++) stepRaid(s, { mx: 1 }, 1 / 60);
  const before = s.raider.speed;
  live.lab_walk = 1;
  for (let i = 0; i < 60; i++) stepRaid(s, { mx: 1 }, 1 / 60);
  assert.ok(s.raider.speed < before - 1, `${before} -> ${s.raider.speed}`);
});

test('same seed, same raid', () => {
  const a = play(TUNING, walkIn, 7), b = play(TUNING, walkIn, 7);
  assert.deepEqual(a.events, b.events);
  assert.equal(a.s.t, b.s.t);
});

test('coming back without crossing the baulk line is out', () => {
  const { s } = play(TUNING, (st) => (st.entered ? { mx: -1 } : { mx: 1 }));
  assert.equal(s.result.kind, 'baulk');
  assert.equal(s.result.def, 1);
});

test('result copy uses kabaddi words', () => {
  assert.equal(resultText({ kind: 'returned', att: 2 }).title, '+2 POINTS');
  assert.equal(resultText({ kind: 'caught' }).title, 'TACKLED');
  assert.match(resultText({ kind: 'baulk' }).sub, /baulk line/);
});
