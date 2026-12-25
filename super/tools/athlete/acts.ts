import { readFileSync, writeFileSync } from 'node:fs';
import { BONE_COUNT } from '../../src/contract.ts';
import { Choreographer, defaultSkeleton, loadMotion } from '../../src/motion/index.ts';
import { play } from '../motion/view/play.ts';

/** node acts.ts <poses.json>: moments of real matches, for weights.py to fit the skin to. */
const file = readFileSync(new URL('../../assets/motion.bin', import.meta.url)), db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const rot: number[][] = [], acts: string[] = [];
for (const seed of [5, 8, 13]) {
  const game = await play(seed), troupe = new Choreographer(db, game.view.players.map(() => defaultSkeleton(1.8)), seed);
  for (let i = 0; i < 60 * 60; i++) {
    const poses = troupe.update(game.view, game.step());
    if (i % 70 === 0) game.view.players.forEach((p, k) => { rot.push([...poses[k].rot.subarray(0, BONE_COUNT * 4)]); acts.push(p.act); });
  }
}
writeFileSync(process.argv[2], JSON.stringify({ rot, acts }));
