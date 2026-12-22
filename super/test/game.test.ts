import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { GameEvent, Play, PlayerView, RaidView, Tackle } from '../src/contract.ts';

type Kit = typeof import('../src/game/session') & typeof import('../src/game/story') & typeof import('../src/contract');

const root = fileURLToPath(new URL('..', import.meta.url)), out = mkdtempSync(join(tmpdir(), 'game-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['game/session', 'game/story', 'contract'].map((f) => `export * from './src/${f}';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'kit.mjs'), logLevel: 'error',
});
const kit = (await import(pathToFileURL(join(out, 'kit.mjs')).href)) as Kit;

type End = Extract<GameEvent, { kind: 'raidEnd' }>;
const end = (result: End['result'], points = 0, over: Partial<End> = {}): End => ({ kind: 'raidEnd', result, points, side: 0, superRaid: points > 2, superTackle: false, ...over });

const ALL = [0, 1, 2, 3, 4, 5, 6];
const left = (...onMat: number[]) => ({ onMat: [ALL, onMat] as const, empties: 0 });

test('who is out and how many raids came home empty reach the next raid', () => {
  const s = new kit.Session(0);
  s.finish('escape', [2, 0], left(0, 1, 2, 4, 6));
  assert.deepEqual(s.carry, { onMat: [null, [0, 1, 2, 4, 6]], empties: 0 });
  const t = s.finish('caught', [0, 1], left(0, 1, 2, 3, 4, 6));
  assert.deepEqual([t.back, [...s.score]], [1, [2, kit.Session.deficit(0) + 1]]);
  s.finish('empty', [0, 0], { ...left(...ALL), empties: 2 });
  assert.equal(s.doOrDie, true);
});

test('all seven coming back after a touch is an all out', () => {
  const s = new kit.Session(0);
  assert.equal(s.finish('escape', [1, 0], left(6)).allOut, false);
  assert.equal(s.finish('escape', [3, 0], left(...ALL)).allOut, true);
});

test('difficulty follows results within a match and across matches', () => {
  const order = ['easy', 'normal', 'hard'], rank = (s: InstanceType<Kit['Session']>): number => order.indexOf(s.difficulty);
  for (let level = 0; level < 6; level++) {
    const up = new kit.Session(level), down = new kit.Session(level);
    for (let i = 0; i < 3; i++) { up.finish('escape', [1, 0], left(...ALL)); down.finish('caught', [0, 1], left(...ALL)); }
    assert.ok(rank(up) > rank(down));
  }
  assert.ok(rank(new kit.Session(9)) > rank(new kit.Session(0)));
});

const player = (id: number): PlayerView => ({
  id, side: id < 7 ? 0 : 1, slot: id % 7, role: kit.ROLES[id % 7], link: -1, raider: id === 0, human: id === 0, onMat: id === 0 || id > 6, x: 5, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, act: 'move', actTime: 0, actSpan: 0, actHit: 0,
  dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', aura: 0, intent: 0, stamina: 1,
});
const view = (over: Partial<RaidView> = {}): RaidView => ({
  tick: 1, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 0.6, play: 'shape', bonusOn: true, superTackleOn: false, doOrDie: false, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: true, bonusTaken: false, tags: 0, struggle: 0,
  score: [0, 0], players: Array.from({ length: 14 }, (_, i) => player(i)), ...over,
});
const at = { x: 5, y: 1, z: 0 };
const grab = (actor: number, tackle: Tackle): GameEvent => ({ kind: 'grab', actor, target: 0, tackle, holders: 1, ...at });
const reach = (target: number): GameEvent => ({ kind: 'strike', actor: 0, target, limb: 'footR', power: 1, x: 5, z: 0 });
const told = (steps: readonly [play: Play, ...events: GameEvent[]][], finish: End, over: Partial<RaidView> = {}, doOrDie = false) => {
  const s = new kit.Story(doOrDie);
  for (const [play, ...events] of steps) s.update(view({ play, ...over }), events, 12);
  return kit.explain(s, finish, new kit.Session(0).finish(finish.result, [finish.points, 0], left(...ALL)));
};

test('reaching for the bait is named as the reason', () => {
  const a = told([['bait'], ['bait', reach(13)], ['bait', grab(11, 'dash')]], end('caught'));
  assert.equal(a.title, 'Caught by the cover on your left');
  assert.match(a.why, /corner.s foot: that was the bait/);
});

test('each way of being caught gets its own reason and tip', () => {
  const tag: GameEvent = { kind: 'tag', actor: 0, target: 9, limb: 'handR', power: 1, combo: 1, dirX: 0, dirZ: 0, ...at };
  const all = [
    told([['shape', grab(7, 'ankle')]], end('caught')), told([['shape', reach(9)], ['shape', grab(9, 'thigh')]], end('caught')), told([['squeeze', grab(8, 'block')]], end('caught')),
    told([['dash', grab(9, 'dash')]], end('caught')), told([['shape', tag], ['gate', grab(13, 'ankle')]], end('caught')), told([['gate', grab(13, 'ankle')]], end('caught')), told([['box', grab(10, 'waist')]], end('caught')),
  ];
  assert.equal(new Set(all.map((a) => a.why)).size, all.length);
  assert.equal(new Set(all.map((a) => a.tip)).size, all.length);
});

test('a raid that comes home early, empty or over the edge says which', () => {
  assert.match(told([['shape']], end('out'), { crossedBaulk: false, players: [{ ...player(0), x: -0.5 }] }).why, /without crossing the baulk line/);
  assert.match(told([['shape']], end('out'), { players: [{ ...player(0), x: -0.5 }] }, true).title, /Do-or-die/);
  assert.match(told([['shape']], end('out')).title, /side line/);
  assert.match(told([['shape']], end('empty')).why, /nobody is out/);
});

test('every id the game asks for is on the page', () => {
  const page = readFileSync(join(root, 'src/game/index.html'), 'utf8'), has = new Set([...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  for (const file of ['main', 'hud', 'input']) for (const [, id] of readFileSync(join(root, `src/game/${file}.ts`), 'utf8').matchAll(/\bel(?:<\w+>)?\('([^']+)'\)/g)) assert.ok(has.has(id), `${file}.ts asks for #${id}`);
});
