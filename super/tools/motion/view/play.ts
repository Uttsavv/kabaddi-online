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

/** Opens raids in the real simulation. `side` -1 lets robots play both teams. */
export async function sessions(): Promise<(seed: number, side: 0 | -1, difficulty?: 'easy' | 'normal' | 'hard', defenders?: number, mode?: 'raid' | 'match') => Raid> {
  const { loadSim, Raid: Game } = await import('../../../src/sim/index.ts');
  const sim = await loadSim(readFileSync(new URL('../../../assets/sim.wasm', import.meta.url)));
  return (seed, side, difficulty = 'hard', defenders = 7, mode = 'raid') => new Game(sim, { seed, difficulty, humanSide: side, humanSlot: 0, mode, defenders });
}

/** A match played with robots on both sides. */
export async function play(seed: number): Promise<{ view: RaidView; events: Raid['events']; step(): number }> {
  const raid = (await sessions())(seed, -1, 'hard', 7, 'match');
  return {
    view: raid.view,
    events: raid.events,
    step() { raid.step(REST); return raid.view.flow / 60; },
  };
}
