import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatter } from '../tools/motion/view/chatter.ts';
import { kinks } from '../tools/motion/view/twitch.ts';

const all = await kinks([1, 2, 3, 4, 5, 6], ['brawler', 'wrestler', 'robot'], 900);
const twitches = (act: string) => { const l = all.filter((k) => k.act === act); return { n: l.length, rate: (1000 * l.filter((k) => k.cm > 1).length) / l.length }; };

test('no limb goes out, back and out again within a tenth of a second', () => {
  const most: Record<string, number> = { move: 7, hold: 14, struggle: 32, celebrate: 4, dejected: 5, ready: 0.5 };
  for (const [act, v] of Object.entries(most)) {
    const { n, rate } = twitches(act);
    assert.ok(n > 2000 && rate < v, `${act}: ${rate.toFixed(1)} in a thousand over ${n} samples, at most ${v}`);
  }
});

test('nobody turns or runs one way, back and the same way again frame by frame', async () => {
  for (const [who, { n, push, turn }] of Object.entries(await chatter([1, 2, 3, 4], ['weaver', 'robot']))) {
    assert.ok(n > 1000 && turn < 1 && push < 25, `${who}: ${turn.toFixed(1)} turns and ${push.toFixed(1)} runs in a thousand frames, over ${n}`);
  }
});
