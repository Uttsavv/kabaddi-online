import type { PlayerView, RaidView } from '../contract.ts';
import type { Actor } from './actor.ts';
import { J } from './db.ts';
import { clamp, damp, smooth } from './math.ts';

/** Metres the raider must keep away before two men take hands, and how fast either may be going. */
const CLEAR = 1.7;
const BRISK = 3;
const line: number[] = [];
const goal = new Float64Array(32);

const steady = (p: PlayerView, r: PlayerView) => (p.act === 'move' || p.act === 'ready') && p.onMat && !p.human && Math.hypot(p.vx, p.vz) < BRISK && Math.hypot(p.x - r.x, p.z - r.z) > CLEAR && Math.abs(Math.sin(p.yaw - Math.atan2(r.z - p.z, r.x - p.x))) < 0.85;

/** Neighbours in the chain hold hands while the raider is out of reach, and let go the moment one of them goes for him. */
export function link(raid: RaidView, actors: readonly Actor[], dt: number) {
  const r = raid.players.find((p) => p.raider), n = Math.min(raid.players.length, actors.length);
  if (!r) return;
  line.length = 0;
  goal.fill(0);
  for (let i = 0; i < n; i++) {
    const p = raid.players[i]!;
    if (p.side !== r.side && p.onMat) line.push(i);
  }
  if (raid.phase !== 'raid' && raid.phase !== 'intro' || r.act === 'struggle') line.length = 0;
  line.sort((a, b) => raid.players[a]!.z - raid.players[b]!.z);
  for (let k = 1; k < line.length; k++) {
    const i = line[k - 1]!, j = line[k]!, p = raid.players[i]!, q = raid.players[j]!;
    if (!steady(p, r) || !steady(q, r)) continue;
    const a = actors[i]!, b = actors[j]!, way = Math.sign(r.x - p.x) || 1, ea = way < 0 ? 0 : 1, eb = 1 - ea;
    const s = (J.upperArmL + ea * 4) * 3, t = (J.upperArmL + eb * 4) * 3, u = a.body.p, v = b.body.p;
    const apart = Math.hypot(u[s]! - v[t]!, u[s + 2]! - v[t + 2]!), reach = a.body.arm + b.body.arm, w = smooth(apart, reach * 1.04, reach * 0.94);
    if (w <= 0) continue;
    const x = (u[s]! + v[t]!) / 2, z = (u[s + 2]! + v[t + 2]!) / 2, hang = clamp(Math.sqrt(Math.max(0, (reach / 2) ** 2 - (apart / 2) ** 2)) * 0.8, 0.08, 0.4), y = (u[s + 1]! + v[t + 1]!) / 2 - hang;
    for (const [m, e] of [[a, ea], [b, eb]] as const) {
      const c = m.clasp, o = e * 4, ease = c[o + 3] < 0.05 ? 1 : damp(0.04, dt);
      c[o] += (x - c[o]) * ease; c[o + 1] += (y - c[o + 1]) * ease; c[o + 2] += (z - c[o + 2]) * ease;
      goal[(m.index * 2 + e) & 31] = w;
    }
  }
  for (let i = 0; i < n; i++) for (let e = 0; e < 2; e++) {
    const c = actors[i]!.clasp, w = goal[(i * 2 + e) & 31]!;
    c[e * 4 + 3] += (w - c[e * 4 + 3]!) * damp(w > 0 ? 0.09 : 0.05, dt);
  }
}
