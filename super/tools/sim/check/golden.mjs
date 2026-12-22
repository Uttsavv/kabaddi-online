// Runs the same raids in wasm and natively and compares every snapshot hash; also times the wasm tick.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../..');
const out = await build({ entryPoints: [path.join(root, 'src/sim/index.ts')], bundle: true, format: 'esm', write: false });
const { loadSim, Raid } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const module = await loadSim(readFileSync(path.join(root, 'assets/sim.wasm')));

/** Mirrors `scripted` in super/tools/sim/src/lib.rs. */
const scripted = (tick, k) => {
  const n = Math.imul(tick >> 3, 2654435761) + k >>> 0;
  return { moveX: ((n >>> 3) % 5 - 2) / 2, moveZ: ((n >>> 9) % 5 - 2) / 2, attack: (n >>> 13) % 3 === 0, evade: (n >>> 17) % 7 === 0, awaken: (n >>> 20) % 5 === 0 };
};

const native = execFileSync('cargo', ['run', '-q', '--release', '-p', 'super-sim-tools', '--bin', 'golden'], { cwd: path.join(root, 'sim'), encoding: 'utf8' })
  .trim().split('\n').map((l) => l.split(' ').map(Number));

let ticks = 0;
for (const [seed, hash] of native) {
  const raid = new Raid(module, { seed, difficulty: ['easy', 'normal', 'hard'][seed % 3], humanSide: 0, humanSlot: 0, mode: 'match', defenders: 7, raiderSkill: 'expert' });
  for (let t = 0; t < 6000; t++, ticks++) {
    const inputs = new Array(14).fill(null);
    if (seed % 2) inputs[0] = scripted(t, 1), inputs[9] = scripted(t, 2);
    raid.stepAll(inputs);
  }
  assert.equal(raid.hash, hash, `seed ${seed} differs between wasm and native`);
  const idle = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
  raid.step(idle);
  const saved = raid.snapshot();
  const there = raid.hash;
  for (let t = 0; t < 200; t++) raid.step(idle);
  const after = raid.hash;
  raid.restore(saved);
  assert.equal(raid.hash, there);
  for (let t = 0; t < 200; t++) raid.step(idle);
  assert.equal(raid.hash, after, 'replay from a snapshot differs');
  assert.throws(() => raid.restore(saved.map((b, i) => (i === 50 ? b ^ 1 : b))));
  raid.restore(saved);
  assert.equal(saved.length < 4096, true);
  if (seed === native[0][0]) console.log('snapshot bytes', saved.length, JSON.stringify(raid.view.score));
  raid.dispose();
}
console.log(`${native.length} matches agree over ${ticks} ticks`);

const raid = new Raid(module, { seed: 5, difficulty: 'normal', humanSide: -1, humanSlot: 0, mode: 'match', defenders: 7 });
const idle = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
const start = performance.now();
let n = 0;
while (raid.view.phase !== 'over' && n < 60000) raid.step(idle), n++;
console.log(`${(((performance.now() - start) * 1000) / n).toFixed(2)} us per tick with decoding, match of ${n} ticks, ${raid.view.raidNumber} raids, score ${raid.view.score}`);
