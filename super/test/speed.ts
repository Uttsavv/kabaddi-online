import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BONE_COUNT } from '../src/contract.ts';
import { Choreographer, loadMotion } from '../src/motion/index.ts';
import { Gauge, odd, percentile } from '../tools/motion/view/gauge.ts';
import { Stage } from '../tools/motion/view/stage.ts';

const file = readFileSync(new URL('../assets/motion.bin', import.meta.url));
const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

test('fourteen athletes cost little', () => {
  const s = new Stage();
  for (let i = 0; i < 14; i++) { const m = s.add((i % 7) - 3, i < 7 ? -2 : 2, i, i === 0); m.face = null; m.mind = (o, st) => { o.stickX = Math.cos(st.view.time * 1.7 + i); o.stickZ = Math.sin(st.view.time * 2.3 + i * 2); }; }
  const skels = s.men.map((_, i) => odd(i)), g = new Gauge(new Choreographer(db, skels), skels);
  for (let i = 0; i < 900; i++) { s.step(1 / 60); g.step(s.view, 1 / 60); }
  const ms = percentile(g.cost.slice(300), 0.5);
  assert.ok(ms < 1.2, `${ms.toFixed(2)} ms`);
  assert.equal(g.bad, 0);
  assert.equal(BONE_COUNT * 4, g.troupe.actors[0].body.pose.rot.length);
});

test('the motion code measures lengths with the quick hypot of math.ts', () => {
  const at = new URL('../src/motion/', import.meta.url);
  assert.deepEqual(readdirSync(at).filter((f) => readFileSync(new URL(f, at), 'utf8').includes('Math.hypot(')), []);
});
