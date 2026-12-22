// How online play feels on a worse and worse line: `node super/server/test/feel.ts [seconds]`.
import { setTimeout as sleep } from 'node:timers/promises';
import type { SimView } from '../../src/sim/index.ts';
import { Bot, line, serve, until } from './kit.ts';

const SECONDS = Number(process.argv[2] ?? 60), LINES = [[0, 0], [40, 0.02], [100, 0.02], [200, 0.02]] as const, OLD = 3;
interface Peek { play: { tick: number; truth: { view: SimView }; frame(b: Uint8Array, rtt: number): void } | null }
interface Spot { x: number; z: number; act: string }
const at = (sorted: number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? NaN;
const cm = (m: number): string => (m * 100).toFixed(1).padStart(6);

console.log('Two people a side, both sides moving, robots for the rest. Distances in cm, times in ms.');
console.log('line        | own man moved by a frame    | shown others off by | if shown late | own act | inputs | tackle   | answer  | bytes/s');
console.log('            |   half    95%    99%  >10cm |   half    95%       |  half    95%  | wrong   | late   | seen off | counts  | down  up');
for (const [rtt, loss] of LINES) {
  const server = await serve(), far = await line(server.port, rtt, loss, 7);
  const bots = Array.from({ length: 4 }, (_, i) => new Bot(far.port, `P${i}`));
  const moved: number[] = [], off: number[] = [], stale: number[] = [], tells: number[] = [], leads: number[] = [];
  let acts = 0, wrong = 0, late = 0, frames = 0, down = 0, up = 0;
  bots[0].net.create();
  await until('a room', () => bots[0].net.room);
  for (const b of bots.slice(1)) b.net.join(bots[0].net.room!.code);
  await until('all in', () => bots[0].net.room?.people.length === 4);
  bots[0].net.set({ level: 'normal' });
  for (const b of bots) {
    const shown = new Map<number, Spot[]>(), true_ = new Map<number, Spot[]>(), wound = new Map<number, number>();
    let peeked = false, windup = new Set<number>();
    b.run();
    b.onFrame = (_, ticks) => {
      const { play } = b.net as unknown as Peek, v = b.net.view;
      if (!play || !v) return;
      if (!peeked) {
        peeked = true;
        const frame = play.frame.bind(play);
        play.frame = (bytes, r) => {
          frame(bytes, r);
          const t = play.truth.view, spots = t.players.map((p) => ({ x: p.x, z: p.z, act: p.act })), me = b.net.driving;
          frames++;
          if (((bytes[2] << 24) >> 24) < 0) late++;
          true_.set(t.tick, spots);
          for (const p of t.players) if (p.act === 'windup' && !wound.has(p.id)) wound.set(p.id, t.tick - p.actTime * 60); else if (p.act !== 'windup' && p.act !== 'tackle') wound.delete(p.id);
          if (t.phase !== 'raid' || me < 0) return;
          moved.push(b.net.stats.correction);
          leads.push(b.net.stats.lead);
          const was = shown.get(t.tick), old = true_.get(t.tick - b.net.stats.lead - OLD + (b.net.stats.lead + OLD) % 2);
          if (was) spots.forEach((s, i) => {
            if (!t.players[i].onMat || t.players[i].side === t.raidingSide && !t.players[i].raider) return;
            if (i === me) { acts++; if (was[i].act !== s.act) wrong++; return; }
            off.push(Math.hypot(was[i].x - s.x, was[i].z - s.z));
            if (old) stale.push(Math.hypot(old[i].x - s.x, old[i].z - s.z));
          });
          for (const m of [shown, true_]) for (const k of m.keys()) if (k < t.tick - 120) m.delete(k);
        };
      }
      if (!ticks) return;
      shown.set(play.tick, v.players.map((p) => ({ x: p.x, z: p.z, act: p.act })));
      const now = new Set(v.players.filter((p) => p.act === 'windup' || p.act === 'tackle').map((p) => p.id));
      for (const id of now) if (!windup.has(id) && wound.has(id) && b.net.driving === v.raider) tells.push(play.tick - wound.get(id)!);
      windup = now;
    };
    b.net.ready(true);
  }
  await sleep(300 + rtt * 2);
  bots[0].net.start();
  await until('a match', () => bots.every((b) => b.net.view));
  const before = bots.map((b) => ({ ...b.net.stats }));
  await sleep(SECONDS * 1000);
  bots.forEach((b, i) => { down += (b.net.stats.bytesIn - before[i].bytesIn) / 4 / SECONDS; up += (b.net.stats.bytesOut - before[i].bytesOut) / 4 / SECONDS; });
  for (const l of [moved, off, stale, tells, leads]) l.sort((a, b) => a - b);
  const ms = (ticks: number): string => (ticks * 1000 / 60).toFixed(0).padStart(5), share = (n: number, of: number): string => `${(n / of * 100).toFixed(1).padStart(5)}%`;
  console.log(`${String(rtt).padStart(3)} ms, ${loss * 100}% | ${cm(at(moved, 0.5))} ${cm(at(moved, 0.95))} ${cm(at(moved, 0.99))} ${share(moved.filter((m) => m > 0.1).length, moved.length)} | ${cm(at(off, 0.5))} ${cm(at(off, 0.95))}       |${cm(at(stale, 0.5))} ${cm(at(stale, 0.95))}  | ${share(wrong, acts)}  |${share(late, frames)}  | ${ms(at(tells, 0.5))} of ${tells.length} | ${ms(at(leads, 0.5))}   | ${down.toFixed(0)}  ${up.toFixed(0)}`);
  for (const b of bots) b.stop();
  far.close();
  await server.stop();
}
process.exit();
