import { readFileSync, writeFileSync } from 'node:fs';
import type { Input } from '../../../src/contract.ts';
import { J } from '../../../src/motion/db.ts';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { realSkeletons } from './audit.ts';
import { PILOTS } from './pilots.ts';
import { sessions } from './play.ts';

/** node snap.ts out.json pilot/seed@tick#man[:view] ... writes shots of men in real raids for athlete/view/render.mjs. Views: front, side, back. */
const [out, ...wants] = process.argv.slice(2), file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url));
const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), open = await sessions(), skels = realSkeletons(), shots: Record<string, unknown> = {};
const TURN: Record<string, number> = { front: 0.6, side: 1.57, back: 2.7, left: -0.9 };
const asked = wants.map((w) => { const m = /^(\w+)\/(\d+)@(\d+)#(\d+)(?::(\w+))?$/.exec(w)!; return { w, name: m[1], seed: +m[2], tick: +m[3], man: +m[4], view: m[5] ?? 'front' }; });
for (const run of new Set(asked.map((a) => `${a.name}/${a.seed}`))) {
  const mine = asked.filter((a) => `${a.name}/${a.seed}` === run), { name, seed } = mine[0];
  const raid = open(seed, name === 'robot' ? -1 : 0, 'hard', 7), t = new Choreographer(db, skels, seed), input: { -readonly [K in keyof Input]: Input[K] } = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
  for (let k = 1; k <= Math.max(...mine.map((a) => a.tick)); k++) {
    input.moveX = input.moveZ = 0; input.attack = input.evade = false;
    if (raid.view.phase === 'raid') PILOTS[name]?.(raid.view, k, input);
    raid.step(input);
    t.update(raid.view, raid.view.flow / 60);
    for (const a of mine.filter((m) => m.tick === k)) {
      const w = (i: number) => t.actors[i].body.pose.world, c = [w(a.man)[0], 0.95, w(a.man)[2]], g = t.actors[a.man].body.g, q = J.chest * 4;
      const yaw = Math.atan2(2 * (g[q] * g[q + 2] + g[q + 3] * g[q + 1]), 1 - 2 * (g[q] ** 2 + g[q + 1] ** 2)) + TURN[a.view];
      const figures = raid.view.players.flatMap((p, i) => (i === a.man || Math.hypot(w(i)[0] - c[0], w(i)[2] - c[2]) < 0.9 ? [{ man: i, stance: 'stand', act: p.act, view: { raider: p.raider }, pose: { rot: [...t.actors[i].body.pose.rot], world: Array.from(w(i), (v, n) => v - (n % 3 === 1 ? 0 : c[n % 3])), hips: [...t.actors[i].body.pose.hips].map((v, n) => (n === 1 ? v : v - c[n])) } }] : []));
      shots[`raid-${a.w.replace(/\W/g, '-')}`] = { figures, eye: [Math.sin(yaw) * 4.2, 1.35, Math.cos(yaw) * 4.2], at: [0, 0.92, 0], fov: 28, width: 560, height: 620 };
    }
  }
  raid.dispose();
}
writeFileSync(out, JSON.stringify(shots));
