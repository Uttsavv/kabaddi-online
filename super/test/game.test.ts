import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { GameEvent, Play, PlayerView, RaidView, Tackle } from '../src/contract.ts';

type Kit = typeof import('../src/game/session') & typeof import('../src/game/story') & typeof import('../src/contract') & typeof import('../src/game/match') & typeof import('../src/game/guard') & typeof import('../src/game/moves') & typeof import('../src/sim');

const root = fileURLToPath(new URL('..', import.meta.url)), out = mkdtempSync(join(tmpdir(), 'game-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['game/session', 'game/story', 'game/match', 'game/guard', 'game/moves', 'sim', 'contract'].map((f) => `export * from './src/${f}';`).join('\n'), resolveDir: root, loader: 'ts' },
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

test('the clock says which half it is, and that the last raid is played out', () => {
  assert.equal(kit.clockText({ clock: 124.2, half: 1, extra: 0 }), '1st half 2:05');
  assert.equal(kit.clockText({ clock: 0, half: 2, extra: 0 }), '2nd half, last raid');
  assert.equal(kit.clockText({ clock: 0, half: 2, extra: 1 }), 'Extra raids');
});

test('a match adds up both teams and remembers its biggest moment', () => {
  const m = new kit.Match('normal', 3, 3), at = (score: [number, number], raidingSide: 0 | 1, raider: number) => ({ score, raidingSide, raider, clock: 60, half: 1, extra: 0 });
  assert.deepEqual(m.finish(end('escape', 1), at([1, 0], 0, 3), false), [1, 0]);
  m.finish(end('caught', 2, { side: 0, superTackle: true }), at([3, 0], 1, 10), false);
  assert.match(m.best!.text, /super tackle on Aman/);
  m.finish(end('escape', 5, { superRaid: true }), at([3, 5], 1, 10), true);
  assert.match(m.best!.text, /super raid, 5 points to them/);
  assert.deepEqual([m.tale[0], m.tale[1]], [{ raidPoints: 1, tacklePoints: 2, stops: 1, allOuts: 0 }, { raidPoints: 5, tacklePoints: 0, stops: 0, allOuts: 1 }]);
});

test('a defender is told what his own choice did', () => {
  type V = import('../src/sim').SimView;
  const seat = { ...player(2), human: true, raider: false, touched: false, spent: false, baiting: false, open: 0, hold: 0 };
  const scene = (hold: number, act: PlayerView['act']): V => ({ ...view({ raidingSide: 1 }), raider: 10, me: 2, relief: -1, lobbiesOpen: false, players: Array.from({ length: 14 }, (_, i) => ({ ...seat, ...player(i), human: i === 2, raider: i === 10, hold: i === 2 ? hold : 0, act: i === 2 ? act : 'move' })) } as unknown as V);
  const why = (steps: readonly [number, PlayerView['act'], ...GameEvent[]][], finish: End) => {
    const w = new kit.Watch();
    let v = scene(0, 'move');
    for (const [hold, act, ...events] of steps) { v = scene(hold, act); w.update(v, events, v.players[2]!, 0.5); }
    return w.explain(finish, v);
  };
  const tag: GameEvent = { kind: 'tag', actor: 10, target: 2, limb: 'handR', power: 1, combo: 1, dirX: 0, dirZ: 0, ...at };
  const early = why([[0.1, 'windup'], [0, 'move', tag]], end('escape', 1, { side: 1 })), stood = why([[0, 'move', tag]], end('escape', 1, { side: 1 })), good = why([[0.8, 'windup'], [0.8, 'tackle', { ...grab(2, 'waist') }]], end('caught', 1));
  assert.match(early.why, /^You went when .* he touched you/);
  assert.match(stood.why, /within his reach/);
  assert.match(good.why, /^You went when/);
  assert.equal(good.title, 'Tackled! +1');
});

test('the guided defence always ends in a tackle, for someone who follows it and for someone who hammers everything', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  for (let seed = 1; seed <= 40; seed++) {
    const raid = new kit.Raid(sim, { seed, difficulty: 'easy', humanSide: 0, humanSlot: 3, mode: 'lesson', raidingSide: 1, raiderSlot: 3 }), d = new kit.Drill(), v = raid.view, follows = seed % 2 === 0, parts = new Set<string>();
    raid.teach('watch');
    let result = '';
    for (let i = 0; i < 60 * 90 && !result; i++) {
      const me = v.players[v.me]!, r = v.players[v.raider]!, gap = Math.hypot(r.x - me.x, r.z - me.z) || 1, go = d.part === 'go' && gap > 1.3 ? 1 / gap : 0, on = i % 20 < 3;
      const move = follows ? { moveX: go ? (r.x - me.x) * go : 0, moveZ: go ? (r.z - me.z) * go : d.part === 'move' ? Math.sin(i / 40) : 0 } : { moveX: Math.sin(i * 0.013 + seed), moveZ: Math.cos(i * 0.021 * seed) };
      raid.step({ ...move, touch: follows ? d.want === 'touch' && on : on, dodge: follows ? d.want === 'dodge' : i % 90 < 3 });
      const step = d.update(v, raid.events, v.players[v.me]!, 1 / 60);
      if (step) raid.teach(step);
      parts.add(d.part);
      for (const e of raid.events) if (e.kind === 'raidEnd') result = e.result;
      if (follows) assert.ok(!raid.events.some((e) => e.kind === 'tackleMiss'), `seed ${seed}: the promised tackle missed`);
    }
    assert.equal(result, 'caught', `seed ${seed}, ${follows ? 'following' : 'hammering'}: ${[...parts].join(' ')}`);
    raid.dispose();
  }
});

test('every id the game asks for is on the page', () => {
  const page = readFileSync(join(root, 'src/game/index.html'), 'utf8'), has = new Set([...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  for (const file of ['main', 'hud', 'input']) for (const [, id] of readFileSync(join(root, `src/game/${file}.ts`), 'utf8').matchAll(/\bel(?:<\w+>)?\('([^']+)'\)/g)) assert.ok(has.has(id), `${file}.ts asks for #${id}`);
});

const raiding = (over: Partial<import('../src/sim').SimView> = {}) => {
  const players = Array.from({ length: 14 }, (_, id) => ({ id, side: id < 7 ? 0 : 1, act: 'move', vx: 0, vz: 0, yaw: 0 }));
  return { me: 3, raider: 3, raidingSide: 0, flow: 1, breath: 0.6, players, ...over } as unknown as import('../src/sim').SimView;
};
const spot = { actor: 3, target: 8, x: 0, y: 1, z: 0, dirX: 1, dirZ: 0 };
const tag = (over: object = {}): GameEvent => ({ kind: 'tag', ...spot, limb: 'handR', power: 1, combo: 1, ...over });

test('the more often a move is seen in real highlights, the lower its tier', () => {
  for (const group of [kit.ALL.slice(0, kit.ALL.indexOf('ankle')), kit.ALL.slice(kit.ALL.indexOf('ankle'))]) {
    const seen = group.flatMap((m) => { const it: { seen?: number } = kit.MOVES[m]; return it.seen ? [[it.seen, kit.tierOf(m)] as const] : []; });
    for (const [n, tier] of seen) for (const [k, other] of seen) assert.ok(n <= k || tier <= other, `${n} seen at tier ${tier}, ${k} at ${other}`);
  }
});

test('what led up to a touch gives it its name', () => {
  const v = raiding(), named = (...before: GameEvent[]) => { const r = new kit.Run(); for (const e of before) r.update(v, [e], 0.3); return r.found.at(-1)?.move; };
  assert.equal(named(tag()), 'hand');
  assert.equal(named(tag({ limb: 'footR' })), 'toe');
  assert.equal(named(tag({ limb: 'footR', dirX: -1 })), 'backKick');
  assert.equal(named({ kind: 'feint', actor: 3, x: 0, z: 0 }, tag()), 'feint');
  assert.equal(named({ kind: 'perfect', actor: 3, target: 9, x: 0, z: 0 }, tag()), 'counter');
  assert.equal(named(tag(), tag()), 'hand');
  assert.equal(named(tag(), tag({ target: 9 })), 'double');
  assert.equal(named(tag(), tag({ target: 9 }), tag({ target: 10 })), 'triple');
});

test('a run of different moves is worth more than the same ones apart, and a repeat is worth less', () => {
  const v = raiding(), dubki: GameEvent = { kind: 'dubki', actor: 3, x: 0, z: 0 }, perfect: GameEvent = { kind: 'perfect', actor: 3, target: 9, x: 0, z: 0 };
  const style = (gap: number, ...all: GameEvent[][]): number => { const r = new kit.Run(); for (const e of all) r.update(v, e, gap); return r.style; };
  assert.ok(style(0.5, [dubki, perfect], [tag()]) > style(6, [dubki, perfect], [tag()]));
  assert.ok(style(6, [tag()], [tag({ target: 9 })]) < 2 * style(6, [tag()]));
  assert.equal(kit.rankOf(0), 'C');
  assert.equal(kit.rankOf(1e4), 'S+');
});

test('three perfect dodges in one raid make him untouchable, and defenders have moves of their own', () => {
  const v = raiding(), r = new kit.Run(), perfect: GameEvent = { kind: 'perfect', actor: 3, target: 9, x: 0, z: 0 };
  for (let i = 0; i < 3; i++) r.update(v, [{ kind: 'dodge', actor: 3, x: 0, z: 0 }, perfect], 1);
  assert.equal(r.best, 'untouchable');
  const d = new kit.Run();
  d.update(raiding({ me: 3, raider: 10, raidingSide: 1 }), [{ kind: 'grab', ...spot, target: 10, tackle: 'thigh', holders: 1 }], 1);
  assert.equal(d.best, 'thigh');
});
