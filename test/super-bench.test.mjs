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
      contents: ['bench/moves', 'bench/effects', 'bench/voices', 'bench/knobs', 'bench/take', 'contract', 'motion/index', 'sound/bank', 'sound/score', 'sim/index', 'sim/abi', 'athlete/roster'].map((m) => `export * as ${m.replace('/', '_')} from './${m}.ts';`).join('\n')
        + "\nexport { playerGroups } from './bench/players.ts';\nexport { effectGroups, moveGroups } from './bench/theatre.ts';",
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

test('the workbench has a move for every way to win or lose', () => {
  const db = b.motion_index.loadMotion(new Uint8Array(read('assets/motion.bin')).buffer);
  for (const act of ['celebrate', 'dejected']) {
    const shown = new Set(b.bench_moves.MOVES[act].map((m) => m.clip));
    for (const c of db.byAct.get(act)) assert.ok(shown.has(c.style || c.take), `no move shows ${act} "${c.style || c.take}"`);
  }
});

test('a move that promises a clip gets it, whoever plays it', () => {
  const db = b.motion_index.loadMotion(new Uint8Array(read('assets/motion.bin')).buffer), skeletons = b.athlete_roster.ROSTER.map(() => b.motion_index.defaultSkeleton());
  for (const m of Object.values(b.bench_moves.MOVES).flat().filter((x) => x.clip)) for (const [lead, partner] of [[0, 9], [13, 6]]) for (const seed of [1, 2]) {
    assert.ok(b.bench_take.shoot(db, skeletons, { scene: m.scene, cast: { lead, partner }, seed, at: 2, clip: m.clip }).frames.length, m.id);
  }
});

test('every game event has an effect in the workbench that raises it', async () => {
  const { EFFECTS, SHOWS } = b.bench_effects, kinds = b.sim_abi.EVENT;
  unique(EFFECTS.map((e) => e.id), 'effect ids');
  assert.deepEqual(Object.keys(SHOWS).sort(), [...kinds].sort());
  const db = b.motion_index.loadMotion(new Uint8Array(read('assets/motion.bin')).buffer), skeletons = b.athlete_roster.ROSTER.map(() => b.motion_index.defaultSkeleton());
  for (const k of kinds) {
    const e = EFFECTS.find((x) => x.id === SHOWS[k]);
    assert.ok(e, `${k} points at an effect that does not exist`);
    const t = b.bench_take.shoot(db, skeletons, { scene: e.script, cast: { lead: 0, partner: 9 }, seed: 1, at: e.at ?? 2 });
    assert.ok(t.frames.some((f) => f.events.some((x) => x.kind === k)), `"${e.name}" never raises ${k}`);
  }
});

test('every sound, chant word and music layer can be played in the workbench', () => {
  const { VOICES, takesOf, crowdRoar, LAYER_NAMES } = b.bench_voices, played = [...Object.keys(VOICES).flatMap((v) => takesOf(v)), ...crowdRoar];
  assert.deepEqual([...played].sort(), Object.keys(b.sound_bank.SHOTS).sort());
  assert.deepEqual(Object.keys(LAYER_NAMES).sort(), Object.keys(b.sound_bank.LOOPS).sort());
  for (const w of b.sound_score.WORDS.flat()) assert.ok(played.includes(w));
});

test('every tunable number has a slider that holds its value, and every slider a number', async () => {
  const sim = await b.sim_index.loadSim(read('src/bench/lab.wasm')), t = new b.bench_knobs.Tuning(sim.raw), { KNOBS } = b.bench_knobs;
  assert.deepEqual([...KNOBS.keys()].sort(), [...t.names].sort());
  for (const [name, k] of KNOBS) assert.ok(t.base.get(name) >= k.min && t.base.get(name) <= k.max, `${name} is ${t.base.get(name)}, outside ${k.min} to ${k.max}`);
  t.set('feint_range', 4.5);
  assert.equal(t.text(), `feint_range: 4.5, // was ${t.base.get('feint_range')}`);
});

test('the workbench raid is the game\'s raid until something is tuned, and rewinds exactly', async () => {
  const { loadSim, Raid } = b.sim_index, rest = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
  const [game, lab] = await Promise.all(['assets/sim.wasm', 'src/bench/lab.wasm'].map(async (f) => loadSim(read(f)))), options = { seed: 11, difficulty: 'hard', humanSide: -1, humanSlot: 0, mode: 'raid', defenders: 7 };
  const a = new Raid(game, options), c = new Raid(lab, options), hashes = [];
  let save;
  for (let i = 0; i < 900; i++) {
    if (i === 300) save = c.snapshot();
    a.step(rest); c.step(rest);
    hashes.push(c.hash);
    assert.equal(c.hash, a.hash, `tick ${i}: rebuild with node super/sim/build.mjs`);
  }
  c.restore(save);
  for (let i = 300; i < 900; i++) { c.step(rest); assert.equal(c.hash, hashes[i], `tick ${i} after the rewind`); }
  const before = new Raid(lab, options);
  new b.bench_knobs.Tuning(lab.raw).set('raider.forward', 3.5);
  const slow = new Raid(lab, options);
  for (let i = 0; i < 300; i++) slow.step(rest);
  assert.notEqual(slow.hash, hashes[299]);
  before.dispose();
});
