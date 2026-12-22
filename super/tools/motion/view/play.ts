import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import type { RaidView } from '../../../src/contract.ts';
import type { Raid } from '../../../src/sim/index.ts';

registerHooks({
  resolve(specifier, context, next) {
    const local = /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});

const REST = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };

/** A raid played by the real simulation with robots on both sides. */
export async function play(seed: number, defenders = 7, mode = 'match'): Promise<{ view: RaidView; events: Raid['events']; step(): number }> {
  const { loadSim, Raid: Game } = await import('../../../src/sim/index.ts');
  const sim = await loadSim(readFileSync(new URL('../../../assets/sim.wasm', import.meta.url)));
  const raid = new Game(sim, { seed, difficulty: 'hard', humanSide: -1, humanSlot: 0, mode: mode as 'match', defenders });
  return {
    view: raid.view,
    events: raid.events,
    step() { raid.step(REST); return raid.view.flow / 60; },
  };
}
