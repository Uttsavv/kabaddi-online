import { test } from 'node:test';
import assert from 'node:assert/strict';

// Seeded so a failure replays exactly. game.js reads Math.random when it loads.
let seed = 7;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const { Game } = await import('../raid/src/game.js');
const { COURT } = await import('../raid/src/arena.js');

function match() {
  const g = new Game(); g.auto = true; g.startMatch();
  const log = { kinds: {}, ev: {}, raids: 0, worst: { overlap: 0, out: 0 }, bad: [] };
  for (let f = 0; f < 60 * 60 * 14 && g.phase !== 'end'; f++) {
    g.update(1 / 60, {});
    for (const e of g.events) {
      log.ev[e.type] = (log.ev[e.type] || 0) + 1;
      if (e.type === 'raidEnd') { log.raids++; log.kinds[e.kind] = (log.kinds[e.kind] || 0) + 1; }
      if (e.type === 'raidEnd' && e.kind === 'tackle' && g.phys.grips.length) log.bad.push('grips survive the whistle');
    }
    g.events.length = 0;
    if (g.phase === 'half') g.secondHalf();
    const on = g.onCourt();
    for (const p of on) {
      if (![p.x, p.z, p.vx, p.vz, p.bx, p.bz].every(Number.isFinite)) log.bad.push(`${p.name} left the number line`);
      if (Math.abs(p.z) > COURT.halfW + COURT.lobby + 0.05) log.worst.out = Math.max(log.worst.out, Math.abs(p.z));
    }
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = on[i], b = on[j];
      if (a.mode !== 'stand' || b.mode !== 'stand' || g.phys.gripBetween(a, b)) continue;
      const over = a.r + b.r - Math.hypot(a.x - b.x, a.z - b.z) - (a.duck || b.duck ? 0.15 : 0);
      log.worst.overlap = Math.max(log.worst.overlap, over);
    }
  }
  return { g, log };
}

const { g, log } = match();
const share = (k) => (log.kinds[k] || 0) / log.raids;

test('a CPU match plays to the end with every body finite', () => {
  assert.equal(g.phase, 'end');
  assert.deepEqual([...new Set(log.bad)], []);
  assert.ok(log.raids > 40, `${log.raids} raids`);
});

test('standing bodies never pass through each other', () => {
  assert.ok(log.worst.overlap < 0.12, `overlap ${log.worst.overlap.toFixed(3)} m`);
});

test('nobody leaves the arena', () => assert.equal(log.worst.out, 0));

test('contact is decided by the physics: holds stick and tear, bodies fall', () => {
  for (const t of ['hold', 'pile', 'fall', 'lost']) assert.ok(log.ev[t] > 0, `no ${t} events`);
  assert.ok((log.ev.breakFree || 0) + (log.ev.tornFree || 0) > 0, 'no grip ever tore');
});

test('raids stay a contest: raiders and defences both win often', () => {
  assert.ok(share('success') > 0.15 && share('success') < 0.55, `success ${share('success')}`);
  assert.ok(share('tackle') > 0.15 && share('tackle') < 0.55, `tackle ${share('tackle')}`);
});
