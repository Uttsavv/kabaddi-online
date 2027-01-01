import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aside } from '../src/game/aside.ts';

const hit = { x: 1, top: 0.6, foot: 0.1 };

test('the number for a touch stands a head clear of the man touched, near or far', () => {
  for (const tall of [0.15, 0.4, 0.9]) {
    const man = { x: 1, top: 0.05 + tall, foot: 0.05 }, { x, y } = aside(man, [], 1, 0.65, 2);
    assert.ok(x - 0.05 - (1 + 0.16 * tall) > 0.12 * tall && y <= 0.65, `${tall}: ${x} ${y}`);
  }
});

test('it goes away from the raider, unless somebody stands there or the screen ends', () => {
  const raider = { x: 0.8, top: 0.62, foot: 0.05 }, mate = { x: 1.25, top: 0.6, foot: 0.1 };
  assert.equal(aside(hit, [raider], 1, 0.65, 2).side, 1);
  assert.equal(aside({ ...hit, x: 1.9 }, [raider], 1, 0.65, 2).side, -1);
  assert.equal(aside(hit, [mate], 1, 0.65, 2).side, -1);
  assert.equal(aside(hit, [{ ...mate, top: 0.3, foot: 0 }], 1, 0.65, 2).side, 1, 'a man below the number is not in its way');
});
