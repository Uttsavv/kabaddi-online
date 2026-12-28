import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

type Kit = typeof import('../src/game/reel') & typeof import('../src/sim');

const root = fileURLToPath(new URL('..', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'reel-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: `export * from './src/game/reel'; export * from './src/sim';`, resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'kit.mjs'), logLevel: 'error',
});
const { CUTS, Raid, Reel, REEL, loadSim } = (await import(pathToFileURL(join(out, 'kit.mjs')).href)) as Kit;
const sim = await loadSim(readFileSync(join(root, 'assets/sim.wasm')));
const reel = new Reel(sim);
reel.scout(150_000);

test('every title shot is found while loading, with a clear view', () => {
  assert.ok(reel.done);
  for (const name of REEL) {
    const { film, name: found } = reel.next();
    assert.equal(found, name);
    assert.ok(film.cost < 0.3, `${name} is blocked: ${film.cost}`);
  }
});

test('a highlight replays the raid it was cut from', () => {
  for (const name of REEL) {
    const { options, snapshot, inputs, from, to, film } = reel.next(), raid = new Raid(sim, options);
    raid.restore(snapshot);
    const lens = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 0, roll: 0 };
    for (let t = 0; t <= to; t++) {
      raid.step(inputs[t]!);
      if (t < from) continue;
      const star = raid.view.players[film.take.star]!, l = film.at(film.take.from + t - from, lens);
      const off = Math.atan2(star.z - l.z, star.x - l.x) - Math.atan2(l.lz - l.z, l.lx - l.x);
      assert.ok(Math.cos(off) > 0.8, `${name}: he leaves the picture at ${t}`);
    }
    raid.dispose();
  }
});

test('a cut nobody ever plays is left out instead of holding up the game', () => {
  const thin = new Reel(sim, { ...CUTS, zone: { ...CUTS.zone, after: 1e6 } });
  for (let n = 0; n < 400 && !thin.done; n++) thin.scout(1000);
  assert.ok(thin.done);
  assert.deepEqual(Array.from({ length: REEL.length - 1 }, () => thin.next().name), REEL.filter((n) => n !== 'zone'));
});
