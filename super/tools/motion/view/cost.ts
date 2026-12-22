import { readFileSync } from 'node:fs';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { realSkeletons } from './audit.ts';
import { percentile } from './gauge.ts';
import { Stage } from './stage.ts';

/** cost.ts [frames] : milliseconds a frame for fourteen men, seven in play and seven waiting, and the bytes each frame leaves behind. */
export function cost(frames = 3000): { median: number; p95: number; p99: number; bytes: number } {
  const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url)), db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), skels = realSkeletons();
  const s = new Stage(), r = s.add(3, 0, 0, true);
  s.shape(r);
  while (s.men.length < 14) { const m = s.add(-6, s.men.length - 11, 0); m.side = 0; m.act = s.men.length % 2 ? 'ready' : 'bench'; }
  r.mind = (m, st) => { const t = st.view.time; m.stickX = 0.6 * Math.cos(t * 0.9); m.stickZ = Math.sin(t * 1.3); m.face = t % 9 > 7 ? null : 0; };
  const troupe = new Choreographer(db, skels, 3), ms: number[] = [];
  for (let i = 0; i < frames; i++) {
    s.step(1 / 60);
    const t = performance.now();
    troupe.update(s.view, 1 / 60);
    ms.push(performance.now() - t);
  }
  const start = process.memoryUsage().heapUsed, still = 200;
  for (let i = 0; i < still; i++) troupe.update(s.view, 1 / 60);
  const bytes = (process.memoryUsage().heapUsed - start) / still;
  const late = ms.slice(frames / 3);
  return { median: percentile(late, 0.5), p95: percentile(late, 0.95), p99: percentile(late, 0.99), bytes };
}

if (process.argv[1]?.endsWith('cost.ts')) { console.log(cost(Number(process.argv[2] ?? 3000))); }
