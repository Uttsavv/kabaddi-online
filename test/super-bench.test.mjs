import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-')), src = path.resolve('super/src');
let b;
before(async () => {
  await build({
    stdin: {
      contents: ['bench/moves', 'bench/effects', 'bench/voices', 'bench/knobs', 'bench/take', 'bench/mind', 'bench/drills', 'contract', 'motion/index', 'motion/gesture', 'sound/bank', 'sound/score', 'sim/index', 'sim/abi', 'athlete/roster', 'stage/effects', 'stage/director'].map((m) => `export * as ${m.replace('/', '_')} from './${m}.ts';`).join('\n')
        + "\nexport { playerGroups } from './bench/players.ts';\nexport { effectGroups, EVENT_NAMES, moveGroups } from './bench/theatre.ts';\nexport { DRIVERS, LAYERS, LEVELS, playGroups, ROLE_NAMES } from './bench/raid.ts';\nexport { SCENES } from '../tools/motion/view/scenes.ts';",
      resolveDir: src, loader: 'ts',
    },
    bundle: true, format: 'esm', platform: 'node', outfile: path.join(dir, 'b.mjs'), define: { OLD_SKIN: '{}' }, logLevel: 'warning',
  });
  b = await import(pathToFileURL(path.join(dir, 'b.mjs')));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const unique = (list, what) => assert.equal(new Set(list).size, list.length, `${what} repeat`);
const read = (f) => fs.readFileSync(path.resolve('super', f));

test('the workbench lists every player of the game once', () => {
  const shown = b.playerGroups.flatMap((g) => g.items.map((i) => i.name));
  assert.deepEqual(shown, b.athlete_roster.ROSTER.map((p) => p.full));
  assert.equal(shown.length, 14);
  assert.match(read('src/game/main.ts').toString(), /from '\.\.\/athlete\/roster\.ts'/);
});

test('the workbench has a scene for every act, and that scene really shows it', () => {
  const { MOVES } = b.bench_moves, { ACTS } = b.contract;
  unique(b.moveGroups.flatMap((g) => g.items.map((i) => i.id)), 'move ids');
  for (const act of ACTS) {
    const seen = new Set();
    for (const m of MOVES[act]) {
      const s = m.scene(() => {});
      for (let t = 0; t < s.length; t += 1 / 60) { s.stage.step(1 / 60); for (const man of s.stage.men) seen.add(man.act); }
    }
    assert.ok(seen.has(act), `no scene under "${act}" ever shows that act`);
  }
});

test('the workbench has a move for every gesture', () => {
  const clips = new Set(Object.values(b.bench_moves.MOVES).flat().map((m) => m.clip));
  for (const g of b.motion_gesture.GESTURES) assert.ok(clips.has(g), `no move shows the gesture "${g}"`);
});

test('a move that promises a clip gets it, whoever plays it', () => {
  const db = b.motion_index.loadMotion(new Uint8Array(read('assets/motion.bin')).buffer), skeletons = b.athlete_roster.ROSTER.map(() => b.motion_index.defaultSkeleton());
  for (const m of Object.values(b.bench_moves.MOVES).flat().filter((x) => x.clip)) for (const [lead, partner] of [[0, 9], [13, 6]]) for (const seed of [1, 2]) {
    assert.ok(b.bench_take.shoot(db, skeletons, { scene: m.scene, cast: { lead, partner }, seed, clip: m.clip }).frames.length, m.id);
  }
});

test('every scene the motion makers work with can be seen in the workbench', () => {
  const used = read('src/bench/moves.ts').toString() + read('src/bench/effects.ts');
  for (const n of Object.keys(b.SCENES).filter((x) => x !== 'moods')) assert.ok(new RegExp(`scene\\('${n}'|SCENES\\.${n}\\b`).test(used) || (/^(grab|miss)_/.test(n) && b.contract.TACKLES.some((t) => n.endsWith(t))), `the scene "${n}" is not shown`);
});

test('every game event is named, and every one that is drawn has an effect that raises it', () => {
  const { EFFECTS, SHOWS } = b.bench_effects, kinds = b.sim_abi.EVENT;
  unique(EFFECTS.map((e) => e.id), 'effect ids');
  assert.deepEqual(Object.keys(SHOWS).sort(), [...kinds].sort());
  assert.deepEqual(Object.keys(b.EVENT_NAMES).sort(), [...kinds].sort());
  const drawn = new Set([...(read('src/stage/effects.ts').toString() + read('src/stage/director.ts')).matchAll(/(?:case|e\.kind ===) '(\w+)'/g)].map((m) => m[1]).filter((k) => kinds.includes(k)));
  assert.ok(drawn.size > 8);
  for (const k of drawn) assert.ok(SHOWS[k], `the stage draws ${k}, the workbench does not show it`);
  const db = b.motion_index.loadMotion(new Uint8Array(read('assets/motion.bin')).buffer), skeletons = b.athlete_roster.ROSTER.map(() => b.motion_index.defaultSkeleton());
  for (const lead of [0, 10]) {
    const raised = new Map(EFFECTS.map((e) => [e.id, b.bench_take.shoot(db, skeletons, { scene: e.script, cast: { lead, partner: 9 - lead / 2 }, seed: 1 }).frames.flatMap((f) => f.events)]));
    for (const k of kinds) if (SHOWS[k]) assert.ok(raised.get(SHOWS[k])?.some((x) => x.kind === k), `"${SHOWS[k]}" never raises ${k}`);
    const ends = [...raised.values()].flat().filter((e) => e.kind === 'raidEnd');
    assert.ok(ends.some((e) => e.superRaid) && ends.some((e) => e.superTackle) && ends.some((e) => e.result === 'caught'), 'an ending is missing');
  }
});

test('every sound, chant word and music layer can be played in the workbench', () => {
  const { VOICES, takesOf, crowdRoar, LAYER_NAMES } = b.bench_voices, played = [...Object.keys(VOICES).flatMap((v) => takesOf(v)), ...crowdRoar];
  assert.deepEqual([...played].sort(), Object.keys(b.sound_bank.SHOTS).sort());
  assert.deepEqual(Object.keys(LAYER_NAMES).sort(), Object.keys(b.sound_bank.LOOPS).sort());
  assert.deepEqual(Object.keys(LAYER_NAMES).filter((n) => LAYER_NAMES[n][1] === 'Breath').sort(), Object.keys(b.sound_score.LAYERS).sort());
  const heard = [...read('src/sound/score.ts').toString().matchAll(/^    (\w+): \(/gm)].map((m) => m[1]);
  for (const k of b.bench_voices.SILENT) assert.ok(!heard.includes(k), `${k} does make a sound`);
  for (const k of b.sim_abi.EVENT) assert.ok(b.bench_voices.SILENT.has(k) || heard.includes(k), `${k} makes no sound`);
});

test('every tunable number has a slider that holds its value, and every slider a number', async () => {
  const sim = await b.sim_index.loadSim(read('src/bench/lab.wasm')), t = new b.bench_knobs.Tuning(sim), { KNOBS } = b.bench_knobs;
  assert.deepEqual([...KNOBS.keys()].sort(), [...t.names].sort());
  for (const [name, k] of KNOBS) assert.ok(t.base.get(name) >= k.min && t.base.get(name) <= k.max, `${name} is ${t.base.get(name)}, outside ${k.min} to ${k.max}`);
  for (const [name, k] of KNOBS) { const n = (t.base.get(name) - k.min) / k.step; assert.ok(Math.abs(n - Math.round(n)) < 0.01, `${name} is ${t.base.get(name)}, which its slider cannot stand on`); }
  t.set('lunge', 3.5);
  assert.equal(t.text(), `lunge: 3.5, // was ${t.base.get('lunge')}`);
});

test('the workbench raid is the game\'s raid until something is tuned, and rewinds exactly', async () => {
  const { loadSim, Raid } = b.sim_index, slots = [...b.contract.ROLES.keys()];
  const [game, lab] = await Promise.all(['assets/sim.wasm', 'src/bench/lab.wasm'].map(async (f) => loadSim(read(f)))), options = { seed: 11, difficulty: 'hard', humanSide: 0, humanSlot: 3, raiderSlot: 3, mode: 'raid', raiderSkill: 'expert', onMat: [null, slots] };
  const a = new Raid(game, options), c = new Raid(lab, options), hashes = [];
  let save;
  for (let i = 0; i < 900; i++) {
    if (i === 300) save = c.snapshot();
    a.stepAll([]); c.stepAll([]);
    hashes.push(c.hash);
    assert.equal(c.hash, a.hash, `tick ${i}: rebuild with node super/sim/build.mjs`);
  }
  c.restore(save);
  for (let i = 300; i < 900; i++) { c.stepAll([]); assert.equal(c.hash, hashes[i], `tick ${i} after the rewind`); }
  const before = new Raid(lab, options);
  new b.bench_knobs.Tuning(lab).set('prowl.forward', 1.5);
  const slow = new Raid(lab, options);
  for (let i = 0; i < 300; i++) slow.stepAll([]);
  assert.notEqual(slow.hash, hashes[299]);
  before.dispose();
});

test('every play has a drill that brings it on and then shows its answer, at every level', async () => {
  const { DRILLS, ORDER, rehearse } = b.bench_drills, { PLAYS } = b.contract, sim = await b.sim_index.loadSim(read('src/bench/lab.wasm'));
  assert.deepEqual([...ORDER].sort(), [...PLAYS].sort());
  assert.deepEqual(b.playGroups[1].items.map((i) => i.id), [...PLAYS]);
  assert.deepEqual(b.LEVELS.map(([l]) => l), [...b.sim_abi.DIFFICULTY]);
  for (const play of PLAYS) {
    const d = DRILLS[play];
    for (const line of [d.when, d.tell, d.answer]) assert.ok(line.length > 20 && line.length < 150, `${play}: "${line}"`);
    for (const [level] of b.LEVELS) {
      const found = rehearse(sim, d, level);
      assert.ok(found, `nothing brings on the ${play} at ${level}`);
      const raid = new b.sim_index.Raid(sim, b.bench_drills.drillRaid(d, found.seed, level)), lead = new b.bench_drills.Lead(d), after = [];
      let at = -1;
      for (let i = 1; i < 2400 && raid.view.phase !== 'over'; i++) { if (at < 0) { if (lead.step(raid)) { at = i; assert.equal(raid.view.play, play); } } else { raid.stepAll([]); after.push(...raid.events.map((e) => ({ ...e }))); } }
      assert.equal(at, found.called);
      assert.ok(d.answered(after, raid.view), `${play} at ${level}: the robot never shows the answer`);
      raid.dispose();
    }
  }
});

test('the workbench always knows why a play was called, and where each man is going', async () => {
  const { Reader, why, GIFTS, GIFT_NAMES, JOBS } = b.bench_mind, sim = await b.sim_index.loadSim(read('src/bench/lab.wasm')), reader = new Reader(sim), seen = new Set(), jobs = new Set();
  assert.deepEqual(Object.keys(GIFT_NAMES).sort(), [...GIFTS].sort());
  assert.deepEqual(Object.keys(b.ROLE_NAMES), [...b.contract.ROLES]);
  assert.deepEqual(b.DRIVERS.map(([d]) => d).filter((d) => d !== 'me').sort(), [...b.sim_abi.SKILL].sort());
  for (const [difficulty] of b.LEVELS) for (const raiderSkill of ['expert', 'competent', 'rookie', 'idle']) for (let seed = 1; seed <= 12; seed++) {
    const raid = new b.sim_index.Raid(sim, { seed, difficulty, humanSide: 0, humanSlot: 3, raiderSlot: 3, mode: 'raid', raiderSkill, onMat: [null, seed % 4 ? [0, 1, 2, 3, 4, 5, 6] : [0, 3, 6]] });
    let was = reader.read(raid);
    for (let i = 0; i < 2000 && raid.view.phase !== 'over'; i++) {
      raid.stepAll([]);
      const now = reader.read(raid);
      assert.equal(now.play, raid.view.play);
      for (const p of raid.view.players) if (p.side === 1 && p.onMat) { const e = now.errands[p.id]; jobs.add(e.job); assert.ok(Math.abs(e.x) < 12 && Math.abs(e.z) < 9, `a man is sent to ${e.x}, ${e.z}`); }
      if (now.play !== was.play) { const text = why(now.play, was, now); seen.add(now.play); assert.notEqual(text, 'A mistake they punished.', `seed ${seed}, ${difficulty}, ${raiderSkill}, tick ${i}`); }
      was = now;
    }
    raid.dispose();
  }
  assert.deepEqual([...jobs].sort(), [...JOBS].sort());
  for (const p of ['shape', 'bait', 'dash', 'gate']) assert.ok(seen.has(p), `no raid had a ${p}`);
});
