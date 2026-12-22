import type { Input, Quality } from '../../../src/contract.ts';
import { Athlete, loadAthletes } from '../../../src/athlete/index.ts';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { loadSim, Raid } from '../../../src/sim/index.ts';
import { Stage } from '../../../src/stage/index.ts';

const NAMES = ['VIKRAM', 'ARJUN', 'BHEEMA', 'JAGGA', 'DEVRAJ', 'KARNA', 'SAMAR', 'ROHAN'], BUILDS = [0, 2, 1, 4, 3, 2, 1, 3];
const bytes = async (u: string): Promise<ArrayBuffer> => (await fetch(u)).arrayBuffer();
const REST: Input = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };

/** The real simulation, motion and stage with athletes in them. */
export async function startMatch(quality: Quality, seed: number, width: number, height: number, dpr: number) {
  const canvas = document.createElement('canvas');
  document.body.replaceChildren(canvas);
  const stage = new Stage(canvas, quality);
  const [kit, motion, wasm] = await Promise.all([loadAthletes('/assets/athletes', quality), bytes('/assets/motion.bin'), bytes('/assets/sim.wasm'), stage.load('/assets/stage/')]);
  const raid = new Raid(await loadSim(new Uint8Array(wasm)), { seed, difficulty: 'hard', humanSide: -1, humanSlot: 0, mode: 'match', defenders: 7 });
  const players = raid.view.players;
  const athletes = players.map((p, i) => new Athlete(kit, { build: p.raider ? 0 : BUILDS[i % 8], team: p.side, number: [7, 11, 45, 3, 88, 21, 10, 4][i % 8], name: NAMES[i % 8] }));
  const troupe = new Choreographer(loadMotion(motion), athletes.map((a) => a.skeleton), seed);
  athletes.forEach((a, i) => stage.addAthlete(a.object, players[i].side));
  stage.resize(width, height, dpr);
  stage.adaptive = false;
  let solve = 0, frames = 0;
  return {
    step(n: number) {
      for (let i = 0; i < n; i++) {
        raid.step(REST);
        const dt = raid.view.flow / 60, poses = troupe.update(raid.view, dt);
        stage.update(raid.view, raid.events, poses, 1 / 60);
        const t = performance.now();
        athletes.forEach((a, k) => a.apply(poses[k], players[k], dt, stage.camera));
        solve += performance.now() - t;
        frames++;
      }
      const r = players.find((p) => p.raider)!;
      return { act: r.act, charge: r.charge, awake: r.awake, phase: raid.view.phase, applyMs: +(solve / frames).toFixed(3) };
    },
    draw() { stage.render(); return stage.stats; },
  };
}
