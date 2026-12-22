import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { GameEvent, Play, PlayerView, RaidView, Tackle } from '../src/contract.ts';

type Kit = typeof import('../src/game/session') & typeof import('../src/game/story') & typeof import('../src/contract') & typeof import('../src/game/match') & typeof import('../src/game/guard') & typeof import('../src/game/campaign') & typeof import('../src/game/credits') & typeof import('../src/game/settings') & typeof import('../src/sim');

const root = fileURLToPath(new URL('..', import.meta.url)), out = mkdtempSync(join(tmpdir(), 'game-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['game/session', 'game/story', 'game/match', 'game/guard', 'game/campaign', 'game/credits', 'game/settings', 'sim', 'contract'].map((f) => `export * from './src/${f}';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'kit.mjs'), logLevel: 'error',
});
const kit = (await import(pathToFileURL(join(out, 'kit.mjs')).href)) as Kit;

type Fixture = import('../src/game/campaign').Fixture;
type Deed = import('../src/game/campaign').Deed;
type GoalKind = import('../src/game/campaign').GoalKind;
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
  const m = new kit.Match(kit.quick('normal', 3, 3)), at = (score: [number, number], raidingSide: 0 | 1, raider: number) => ({ score, raidingSide, raider, clock: 60, half: 1, extra: 0 });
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
  for (const file of ['main', 'hud', 'input', 'road']) for (const [, id] of readFileSync(join(root, `src/game/${file}.ts`), 'utf8').matchAll(/\bel(?:<\w+>)?\('([^']+)'\)/g)) assert.ok(has.has(id), `${file}.ts asks for #${id}`);
});

const playable = (f: Fixture): Fixture['play'] & object | null => (typeof f.play === 'number' ? null : f.play);

test('every campaign match opens when the one before it is won, and the road ends', () => {
  let p = kit.NEW;
  for (const [i, f] of kit.FIXTURES.entries()) {
    assert.equal(kit.nextUp(p), f);
    assert.deepEqual(kit.FIXTURES.filter((g) => kit.isOpen(p, g)), kit.FIXTURES.slice(0, i + 1));
    assert.equal(kit.record(p, new kit.Tracker(f), false).won.length, i, 'a loss opens nothing');
    p = kit.record(p, new kit.Tracker(f), true);
  }
  assert.equal(kit.nextUp(p), null);
  assert.equal(kit.record(p, new kit.Tracker(kit.FIXTURES[0]!), true).won.length, kit.FIXTURES.length, 'winning again counts once');
});

test('the campaign gets harder, on every setting, and no two sides are alike', () => {
  const skill = ['idle', 'rookie', 'competent', 'expert'], hard = (f: Fixture, l: 'easy' | 'normal' | 'hard') => skill.indexOf(kit.skillOf(f, l)) + kit.LEVELS.indexOf(kit.guardOf(f, l));
  for (const l of kit.LEVELS) assert.ok(hard(kit.FIXTURES[0]!, l) <= hard(kit.FIXTURES.at(-1)!, l));
  for (const f of kit.FIXTURES) assert.ok(hard(f, 'easy') <= hard(f, 'normal') && hard(f, 'normal') <= hard(f, 'hard') && hard(f, 'easy') < hard(f, 'hard'), f.id);
  assert.equal(new Set(kit.FIXTURES.map((f) => [f.style, f.raids, f.guards, f.star].join())).size, kit.FIXTURES.length);
  assert.deepEqual(new Set(kit.FIXTURES.map((f) => f.style)), new Set(['any', 'reach', 'sprinter', 'dubki', 'patient']));
  assert.equal(new Set(kit.FIXTURES.map((f) => f.id)).size, kit.FIXTURES.length);
});

test('campaign names and texts fit the shirts, the cards and the voice of the game', () => {
  const ours = new Set(['Dev', 'Kiran', 'Manoj', 'Arjun', 'Rohit', 'Vivek', 'Sanjay']);
  for (const f of kit.FIXTURES) {
    assert.equal(f.men.length, 7);
    assert.equal(new Set(f.men.map((m) => m.number)).size, 7, `${f.id}: two men share a number`);
    assert.equal(new Set(f.men.map((m) => m.full.split(' ')[0])).size, 7);
    for (const { full, number } of f.men) {
      assert.match(full, /^[A-Z][a-z]+ [A-Z][a-z]{1,8}$/);
      assert.ok(!ours.has(full.split(' ')[0]!) && number > 0 && number < 100, full);
    }
    assert.ok(f.team.length <= 13 && f.round.length <= 22 && f.before.length <= 125 && f.after.length <= 125, f.id);
    assert.ok(kit.winText(f).length <= 44);
    for (const g of f.goals) assert.ok(kit.goalText(g, f).length <= 38 && !kit.goalText(g, f).includes('undefined') && kit.HOW[g.kind].length <= 66);
  }
  for (const n of [...Object.values(kit.RAIDING), ...Object.values(kit.GUARDING)]) assert.ok(n.expect.length <= 54 && n.answer.length <= 50, n.expect);
});

test('where a match is picked up is a position kabaddi can be in', () => {
  for (const f of kit.FIXTURES) {
    const at = playable(f);
    if (!at) continue;
    for (const side of [at.mine, at.theirs]) if (side) assert.ok(side.length > 0 && side.length < 7 && new Set(side).size === side.length && side.every((s) => s >= 0 && s < 7));
    assert.ok(at.seconds >= 120 && at.seconds <= 300 && at.score.every((s) => s >= 0) && (at.empties ?? 0) <= 2);
  }
});

const deed = (over: Partial<Deed>): Deed => ({ end: { result: 'escape', superTackle: false }, ours: true, raider: 3, doOrDie: false, mine: 0, theirs: 0, swept: false, bonus: false, beaten: 0, lead: 0, ...over });
const DOES: Record<GoalKind, (f: Fixture) => Deed> = {
  bonus: () => deed({ bonus: true, mine: 1 }), pair: () => deed({ mine: 2 }), beat: () => deed({ mine: 1, beaten: 1 }), doOrDie: () => deed({ doOrDie: true, mine: 1 }), allOut: () => deed({ mine: 3, swept: true }),
  stop: (f) => deed({ ours: false, raider: 7 + f.star, mine: 1, end: { result: 'caught', superTackle: false } }), nothing: () => deed({ ours: false, end: { result: 'empty', superTackle: false } }),
  superTackle: () => deed({ ours: false, mine: 2, end: { result: 'caught', superTackle: true } }), behind: () => deed({ ours: false, theirs: 1, lead: -1 }),
};

test('each side goal is reached by doing it as often as it asks, and by nothing else', () => {
  for (const f of kit.FIXTURES) for (const i of [0, 1] as const) {
    const t = new kit.Tracker(f), { kind, n } = f.goals[i];
    for (const theirs of [deed({ ours: false, raider: 99, theirs: 1, bonus: true, beaten: 1, doOrDie: true, lead: 1 }), deed({ end: { result: 'caught', superTackle: true }, theirs: 5, bonus: true, beaten: 1, doOrDie: true, swept: true, lead: 1 })]) t.settle(theirs);
    assert.equal(t.count(i), 0, `${f.id} ${kind}`);
    for (let k = 0; k < n; k++) { assert.equal(t.done(i), false); t.settle(DOES[kind](f)); }
    t.whistle(true);
    assert.equal(t.done(i), true, `${f.id} ${kind}`);
    assert.equal(kit.reached(kit.record(kit.NEW, t, false), f, i), true);
  }
});

test('robots finish every campaign match in the real rules, and between them reach every side goal', async () => {
  const sim = await kit.loadSim(readFileSync(join(root, 'assets/sim.wasm')));
  for (const f of kit.FIXTURES) {
    const got = new Set<number>();
    for (let seed = 1; seed <= 40 && got.size < 2; seed++) {
      const m = new kit.Match(kit.planOf(f, 'normal', kit.FIRST)), raid = new kit.Raid(sim, { ...m.options(seed), humanSide: -1 }), t = new kit.Tracker(f), v = raid.view;
      let beaten = 0, ticks = 0;
      for (; !m.over(v) && ticks < 60 * 1500; ticks++) {
        raid.step({ moveX: 0, moveZ: 0, touch: false, dodge: false });
        for (const e of raid.events) {
          if (e.kind === 'perfect' || e.kind === 'tackleMiss') beaten++;
          if (e.kind !== 'raidEnd') continue;
          const swept = kit.sweeps(e, v), [mine, theirs] = m.finish(e, v, swept), [a, b] = m.score(v);
          t.settle({ end: e, ours: v.raidingSide === 0, raider: v.raider, doOrDie: v.doOrDie, mine, theirs, swept, bonus: v.bonusTaken, beaten, lead: a - b });
          beaten = 0;
        }
      }
      assert.ok(m.over(v), `${f.id} never ends`);
      t.whistle(kit.winsIt(f, m.score(v)));
      for (const i of [0, 1] as const) if (t.done(i)) got.add(i);
      raid.dispose();
    }
    assert.equal(got.size, 2, `${f.id}: reached only ${[...got].map((i) => f.goals[i as 0 | 1].kind).join()}`);
  }
});

test('a save from any version, or half a save, still opens the game', () => {
  const fresh = kit.readSaved(null);
  for (const text of ['', '{', 'null', '[]', '7', '"x"', '{"match":null,"hints":[],"words":{},"campaign":3,"volume":"loud"}', '{"campaign":{"version":99,"won":["river"]}}', '{"campaign":{"version":1,"won":{"0":"river"},"goals":null,"level":4,"raider":-1}}']) assert.deepEqual(kit.readSaved(text), fresh, text);
  const old = kit.readSaved('{"volume":0.3,"taught":true,"level":4,"match":{"level":"hard","minutes":5,"raider":1},"hints":{"first":2,"bad":"x"}}');
  assert.deepEqual([old.volume, old.taught, old.level, old.match, old.hints, old.campaign], [0.3, true, 4, { level: 'hard', minutes: 5, raider: 1 }, { first: 2 }, kit.NEW]);
  const p = kit.readProgress({ version: 1, level: 'hard', raider: 5, won: ['akhada', 'river', 'nobody', 'mill', 'capital'], goals: ['mill.0', 'mill.0', 'mill.7', 'capital.1', 4] });
  assert.deepEqual(p, { version: 1, level: 'hard', raider: 3, won: ['river', 'mill', 'akhada'], goals: ['mill.0'] });
  assert.deepEqual(kit.readProgress(JSON.parse(JSON.stringify(p))), p);
});

test('a man can be sent in once his match is won', () => {
  assert.deepEqual(kit.squad(kit.NEW), [kit.FIRST]);
  assert.deepEqual(kit.squad({ won: kit.FIXTURES.map((f) => f.id) }), [3, 1, 5, 4]);
  for (const s of kit.squad({ won: kit.FIXTURES.map((f) => f.id) })) assert.doesNotMatch(kit.raiderText(s) + kit.joinText(s), /undefined/);
});

test('a match picked up late counts from its score and ends at the first whistle', () => {
  const m = new kit.Match(kit.planOf(kit.FIXTURES.find((f) => f.id === 'fort')!, 'normal', 3)), v = { score: [4, 0], phase: 'result', clock: 0, half: 1, extra: 0 } as const;
  assert.deepEqual(m.score(v), [16, 15]);
  assert.equal(m.over(v), true);
  assert.equal(m.over({ ...v, clock: 3 }), false);
  assert.equal(kit.clockText({ clock: 240, half: 1, extra: 0 }, true), '2nd half 4:00');
  const q = new kit.Match(kit.quick('easy', 2, 3));
  assert.equal(q.over(v), false, 'half time is not the end');
  assert.equal(q.over({ ...v, half: 2 }), true);
  assert.equal(q.over({ ...v, half: 2, score: [4, 4] }), false, 'level at full time goes to extra raids');
});

test('every licensed asset is in the credits', () => {
  const all = JSON.parse(readFileSync(join(root, 'assets/licences.json'), 'utf8')) as { source: string; licence: string }[];
  for (const l of all) assert.ok(kit.CREDITS.some((c) => c.source === l.source && c.licence === l.licence), l.source);
});
