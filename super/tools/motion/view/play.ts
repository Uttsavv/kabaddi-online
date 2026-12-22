import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import type { RaidView } from '../../../src/contract.ts';
import type { Raid } from '../../../src/sim/index.ts';
import type { Pilot } from './pilots.ts';

registerHooks({
  resolve(specifier, context, next) {
    const local = /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});

const REST = { moveX: 0, moveZ: 0, touch: false, dodge: false };

/** Opens raids in the real simulation. `side` -1 lets robots play both teams. */
export async function sessions(): Promise<(seed: number, side: 0 | -1, difficulty?: 'easy' | 'normal' | 'hard', mode?: 'raid' | 'match') => Raid> {
  const { loadSim, Raid: Game } = await import('../../../src/sim/index.ts');
  const sim = await loadSim(readFileSync(new URL('../../../assets/sim.wasm', import.meta.url)));
  return (seed, side, difficulty = 'hard', mode = 'raid') => new Game(sim, { seed, difficulty, humanSide: side, humanSlot: 0, mode });
}

/** A raid flown by a pilot, or a match between robots when none is named. */
export async function play(seed: number, pilot?: Pilot): Promise<{ view: RaidView; events: Raid['events']; step(): number }> {
  const open = await sessions(), raid = pilot ? open(seed, 0) : open(seed, -1, 'hard', 'match');
  let t = 0;
  return {
    view: raid.view,
    events: raid.events,
    step() {
      const input = { ...REST };
      if (raid.view.phase === 'raid') pilot?.(raid.view, ++t, input); else t++;
      raid.step(input);
      return raid.view.flow / 60;
    },
  };
}
