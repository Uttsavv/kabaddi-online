import { readFileSync } from 'node:fs';
import { Choreographer, defaultSkeleton, loadMotion } from '../../../src/motion/index.ts';
import { ROSTER } from '../../../src/athlete/roster.ts';
import { Gauge, percentile } from './gauge.ts';
import { play } from './play.ts';

const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url));
const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const seconds = Number(process.argv[2] ?? 60), all: Gauge[] = [];
for (const seed of (process.argv[3] ?? '5,8,13').split(',').map(Number)) {
  const game = await play(seed), skels = game.view.players.map((_, i) => ({ ...defaultSkeleton(1.68 + ((i * 37) % 11) * 0.022), temper: ROSTER[i].temper }));
  const gauge = new Gauge(new Choreographer(db, skels, seed), skels);
  for (let i = 0; i < seconds * 60; i++) {
    const dt = game.step(), poses = gauge.step(game.view, dt, `${seed}@${(i / 60).toFixed(2)}`);
    for (const e of game.events) if (e.kind === 'tag') {
      if (game.view.players[e.actor].act !== 'strike') continue;
      gauge.tag(e.actor, e.target, gauge.troupe.actors[e.actor].limb, poses);
      const p = game.view.players[e.actor], v = game.view.players[e.target];
      console.log(`tag ${seed}@${(i / 60).toFixed(2)} ${e.limb} gap ${gauge.touch.at(-1)!.toFixed(2)} root ${Math.hypot(p.x - v.x, p.z - v.z).toFixed(2)} t ${p.actTime.toFixed(3)} hit ${p.actHit.toFixed(3)} span ${p.actSpan.toFixed(2)} flow ${game.view.flow.toFixed(2)} target ${p.target}/${e.target} act ${p.act} ${v.act} y ${v.y.toFixed(2)}`);
    }
  }
  all.push(gauge);
}
const join = (f: (g: Gauge) => number[]) => all.flatMap(f), show = (name: string, l: number[], ...ps: number[]) => console.log(name.padEnd(8), l.length, ps.map((p) => `p${p * 100}=${percentile(l, p).toFixed(3)}`).join(' '));
show('slide', join((g) => g.slide), 0.5, 0.9, 0.95, 0.99);
for (const act of Object.keys(all[0].byAct)) show(act, join((g) => g.byAct[act] ?? []), 0.5, 0.8, 0.9, 0.95);
show('jolt', join((g) => g.jolt), 0.5, 0.99, 0.999, 1);
show('change', join((g) => g.change), 0.5, 0.99, 0.999, 1);
show('touch', join((g) => g.touch), 0, 0.5, 0.9, 1);
show('grip', join((g) => g.grip), 0, 0.5, 0.9, 1);
show('sink', join((g) => g.sink), 0.5, 0.99, 1);
show('cost', join((g) => g.cost.slice(120)), 0.5, 0.95, 0.99, 1);
console.log('knee', ...all.map((g) => g.knee), 'elbow', ...all.map((g) => g.elbow), 'wrist', ...all.map((g) => g.wrist), 'bad', all.reduce((a, g) => a + g.bad, 0));
for (const w of join((g) => g.worst as never).sort((a: never, b: never) => (b as { size: number }).size - (a as { size: number }).size).slice(0, 25) as unknown as { size: number; what: string }[]) console.log(w.size.toFixed(2), w.what);
