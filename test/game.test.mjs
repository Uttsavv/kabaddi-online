import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import S, { Match, boot, packConfig, FULL } from '../game/src/engine/engine.js';
import { Guest, Host, packInputs } from '../game/src/session.js';
import { CAREER, LESSONS, TEAMS, fair, squads } from '../game/src/data.js';
import { VENUES } from '../game/src/world/venues.js';

await boot(fs.readFileSync('game/engine.wasm'));
const golden = JSON.parse(fs.readFileSync('engine/golden.json'));
const STICK = { x: 0, z: 0, press: 0, aim: -1 };

test('the shipped engine plays the golden match exactly as the server does', () => {
  const stats = Array.from({ length: 14 }, (_, i) => ({ spd: 50 + 3 * i, str: 51 + 3 * i, rch: 52 + 3 * i, agi: 53 + 3 * i, tkl: 54 + 3 * i }));
  const seats = [{ id: 0, team: 0, slot: 0 }, { id: 5, team: 1, slot: 0 }];
  const config = { seed: 77, perHalf: 2, raidTime: 20, target: 9, golden: true, drill: S.Drill[0], first: 1, level: [1, 3], on: [7, 6], stats };
  assert.deepEqual([...packConfig(config, [])].slice(0, -1), golden.config);
  const m = new Match(config, seats), marks = [];
  let n = 1;
  const script = () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    const part = (v) => ((v & 255) % 5) * 0.5 - 1, b = n >>> 24;
    return { x: part(n >>> 8), z: part(n >>> 16), press: b < 40 ? 1 << (b % 4) : 0, aim: -1 };
  };
  for (let t = 1; t <= 6000; t++) {
    for (const s of seats) m.input(s.id, script());
    m.step();
    if (t % 500 === 0) marks.push(m.save().reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5));
  }
  assert.deepEqual(marks, golden.marks, 'run "npm run build:engine"');
});

/** Two pages with a delay between them, in ticks each way. */
function pair(delay) {
  const seats = [{ id: 0, team: 0, slot: 0 }, { id: 1, team: 1, slot: 0 }], config = packConfig({ ...FULL, seed: 9, perHalf: 1, first: 1, level: [2, 2], stats: fair() }, []).slice(0, -1);
  let now = 0;
  const post = [], later = (f) => post.push([now + delay, f]);
  const host = new Host({ config, seats, me: 0, team: 0 }, (snap, done) => later(() => guest.receive(done[1] ?? 0, snap)));
  const guest = new Guest({ config, seats, me: 1, team: 1 }, (sent) => { const b = packInputs(sent.slice(-12)); later(() => host.take(1, b)); });
  return { host, guest, run(ticks, act, onGuest = () => {}) { for (let i = 0; i < ticks; i++, now++) { while (post[0]?.[0] <= now) post.shift()[1](); host.advance(1 / 60, STICK, () => {}); guest.advance(1 / 60, act(i), onGuest); } } };
}

test('a guest sees every event once and ends up where the host says', () => {
  const { host, guest, run } = pair(6), heard = [], told = [];
  const tick = host.after.bind(host);
  host.after = () => { told.push(...host.match.events.map((e) => e.id)); tick(); };
  run(1500, (i) => ({ x: Math.sin(i / 40), z: Math.cos(i / 25), press: i % 50 === 0 ? 1 : 0, aim: -1 }), (m) => heard.push(...m.events.filter((e) => e.type !== 'swing').map((e) => e.id)));
  assert.equal(new Set(heard).size, heard.length);
  assert.ok(heard.length > 5 && heard.every((id) => told.includes(id)));
  run(40, () => STICK);
  for (const p of guest.match.players) { const q = host.match.players[p.id]; assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 0.9, `player ${p.id}`); }
});

test('a guest who hears nothing stops guessing', () => {
  const { guest } = pair(6);
  for (let i = 0; i < 400; i++) guest.advance(1 / 60, STICK, () => {});
  assert.ok(guest.stuck);
});

test('nonsense from the network changes nothing', () => {
  const { host, guest } = pair(0), rnd = (n) => Uint8Array.from({ length: n }, () => Math.random() * 256);
  for (let i = 0; i < 400; i++) { host.take(1, rnd(i % 70)); guest.receive(1, rnd(i * 3)); guest.advance(1 / 60, STICK, () => {}); host.advance(1 / 60, STICK, () => {}); }
  const was = host.match.h.tick;
  for (let i = 0; i < 50; i++) host.take(1, packInputs(Array.from({ length: 12 }, (_, k) => ({ seq: (i * 12 + k) & 0xffff, i: [100, 0, 15, -1] }))));
  assert.equal(host.match.h.tick, was);
  assert.ok(host.lines.get(1).wait.length <= 12);
  for (const p of host.match.players) assert.ok(Math.abs(p.x) < 9 && Math.abs(p.z) < 6.5);
});

test('career, lessons and teams only use what exists', () => {
  assert.equal(new Set(TEAMS.map((t) => t.id)).size, TEAMS.length);
  for (const m of CAREER) { assert.ok(VENUES[m.venue]); assert.equal(m.goals.length, 2); assert.ok(m.level < 5 && m.raids <= 20); }
  for (const l of LESSONS) assert.ok(S.Drill.includes(l.drill));
  const { stats, looks } = squads(TEAMS[0], TEAMS[1]);
  assert.equal(new Set(looks.map((l) => l.face)).size, 14);
  assert.ok(stats.every((s) => Object.values(s).every((v) => v >= 40 && v <= 99)));
});
