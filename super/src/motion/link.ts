import type { RaidView } from '../contract.ts';
import type { Actor } from './actor.ts';
import { J } from './db.ts';
import { clamp, damp } from './math.ts';

const goal = new Float64Array(32);
/** Metres by which the other hands must be nearer. */
const KEEP = 0.25;
/** How far apart two men take hands, and let go, as a share of both their arms. */
const TAKES = 1.05, LOSES = 1.4;

/** Joins the hands of every pair the simulation has linked, at a height their arms can hang from. */
export function link(raid: RaidView, actors: readonly Actor[], dt: number) {
  const n = Math.min(raid.players.length, actors.length), r = raid.players.find((p) => p.raider);
  goal.fill(0);
  for (let i = 0; i < n; i++) {
    const p = raid.players[i]!, j = p.mate ?? -1;
    if (j <= i || j >= n || !r) continue;
    const q = raid.players[j]!, a = actors[i]!, b = actors[j]!;
    // The hands on the sides they have towards each other, kept until the other two are clearly nearer.
    const gap = (e: number) => { const s = (J.upperArmL + e * 4) * 3, t = (J.upperArmL + (1 - e) * 4) * 3; return Math.hypot(a.body.p[s]! - b.body.p[t]!, a.body.p[s + 2]! - b.body.p[t + 2]!) + (a.clasp[e * 4 + 3]! > 0.3 ? 0 : KEEP); };
    const ea = gap(0) < gap(1) ? 0 : 1, eb = 1 - ea;
    const s = (J.upperArmL + ea * 4) * 3, t = (J.upperArmL + eb * 4) * 3, u = a.body.p, v = b.body.p;
    const apart = Math.hypot(u[s]! - v[t]!, u[s + 2]! - v[t + 2]!), reach = a.body.arm + b.body.arm, joined = a.clasp[ea * 4 + 3]! > 0.3, w = apart < reach * (joined ? LOSES : TAKES) ? 1 : 0;
    if (w <= 0) continue;
    const x = (u[s]! + v[t]!) / 2, z = (u[s + 2]! + v[t + 2]!) / 2, hang = clamp(Math.sqrt(Math.max(0, (reach / 2) ** 2 - (apart / 2) ** 2)) * 0.8, 0.08, 0.4), y = (u[s + 1]! + v[t + 1]!) / 2 - hang;
    const onX = ((p.vx + q.vx) / 2) * dt, onZ = ((p.vz + q.vz) / 2) * dt;
    for (const [m, e] of [[a, ea], [b, eb]] as const) {
      const c = m.clasp, o = e * 4, ease = c[o + 3] < 0.05 ? 1 : damp(0.04, dt);
      c[o] += onX; c[o + 2] += onZ;
      c[o] += (x - c[o]) * ease; c[o + 1] += (y - c[o + 1]) * ease; c[o + 2] += (z - c[o + 2]) * ease;
      goal[(m.index * 2 + e) & 31] = w;
    }
  }
  for (let i = 0; i < n; i++) for (let e = 0; e < 2; e++) {
    const c = actors[i]!.clasp, w = goal[(i * 2 + e) & 31]!;
    c[e * 4 + 3] += (w - c[e * 4 + 3]!) * damp(w > 0 ? 0.09 : 0.05, dt);
  }
}
