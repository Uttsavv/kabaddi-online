import { readFileSync } from 'node:fs';
import { J } from '../../../src/motion/db.ts';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { qrot } from '../../../src/motion/math.ts';
import { realSkeletons } from './audit.ts';
import { play } from './play.ts';

const PALM = 0.09;

function palm({ p, g, scale }: { p: Float32Array; g: Float32Array; scale: number }): number[] {
  const fingers = new Float32Array(3);
  qrot(fingers, 0, g, J.handR * 4, -1, 0, 0);
  return [0, 1, 2].map((i) => p[J.handR * 3 + i]! + fingers[i]! * PALM * scale);
}

/** Metres between the right palms at their nearest in every meeting after a won raid. */
export async function meets(seeds: readonly number[], length: number): Promise<number[]> {
  const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url)), db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), out: number[] = [];
  for (const seed of seeds) {
    const raid = await play(seed), { view } = raid, troupe = new Choreographer(db, realSkeletons(), seed);
    let least = Infinity;
    for (let t = 0; t < length && view.phase !== 'over'; t++) {
      troupe.update(view, raid.step());
      const mate = view.phase === 'result' ? view.greets ?? -1 : -1, a = troupe.actors[mate]?.body, b = troupe.actors[view.players.findIndex((q) => q.raider)]?.body;
      if (a && b) {
        const [x = 0, y = 0, z = 0] = palm(a), [u = 0, v = 0, w = 0] = palm(b);
        least = Math.min(least, Math.hypot(x - u, y - v, z - w));
      } else if (least < Infinity) { out.push(least); least = Infinity; }
    }
  }
  return out;
}
