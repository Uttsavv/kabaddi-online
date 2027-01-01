import assert from 'node:assert/strict';
import { test } from 'node:test';
import { percentile } from '../tools/motion/view/gauge.ts';
import { meets } from '../tools/motion/view/meets.ts';

test('a raider who comes home with points slaps the hand of the man who meets him', async () => {
  const gaps = await meets([1, 2, 3, 4], 4000);
  assert.ok(gaps.length > 10 && percentile(gaps, 0.9) < 0.1, `${gaps.length} meetings: ${gaps.map((x) => x.toFixed(2)).join(' ')}`);
});
