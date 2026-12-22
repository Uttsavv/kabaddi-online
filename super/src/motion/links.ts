import type { RaidView } from '../contract.ts';
import type { Actor } from './actor.ts';
import { damp, len2, lerp, smooth } from './math.ts';

const MEN = 14;

/** Where joined hands meet. Solved once a frame so that both men reach for the same place. */
export class Links {
  private readonly weight = new Float64Array(MEN * MEN);
  private readonly points = new Float64Array(MEN * MEN * 3);
  /** Pairs that have a hold or are letting one go, as low * MEN + high. */
  private readonly pairs = new Int16Array(MEN * 2);
  private count = 0;

  update(raid: RaidView, actors: readonly Actor[], n: number, leader: number, dt: number) {
    const r = leader >= 0 ? raid.players[leader] : undefined;
    this.count = 0;
    for (let i = 0; i < n; i++) actors[i].tug.fill(0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = raid.players[i], b = raid.players[j], k = i * MEN + j;
      if (a.side !== b.side) continue;
      const joined = (a.link === j || b.link === i) && a.onMat && b.onMat, w0 = this.weight[k];
      if (!joined && w0 < 0.01) { this.weight[k] = 0; continue; }
      const A = actors[i], B = actors[j], dx = B.x - A.x, dz = B.z - A.z, d = len2(dx, dz) || 1, most = (A.body.arm + B.body.arm) * 0.97 + 0.62;
      const w = w0 + ((joined ? 1 - smooth(d, most, most + 0.2) : 0) - w0) * damp(joined ? 0.09 : 0.05, dt), o = k * 3, first = w0 < 0.02;
      const under = r && r.act === 'slide' ? 1 - smooth(len2((A.x + B.x) / 2 - r.x, (A.z + B.z) / 2 - r.z), 0.9, 1.7) : 0;
      const s = (Math.sin(A.facing) + Math.sin(B.facing)) / 2, c = (Math.cos(A.facing) + Math.cos(B.facing)) / 2, ahead = lerp(0.3, 0.05, smooth(d, 1, 1.5));
      const y = lerp(0.84 + 0.04 * Math.sin(raid.time * 2.3 + k), 1.2, under), f = first ? 1 : damp(0.045, dt), p = this.points;
      p[o] = (A.x + B.x) / 2 + s * ahead; p[o + 2] = (A.z + B.z) / 2 + c * ahead;
      p[o + 1] = first ? y : p[o + 1] + (y - p[o + 1]) * f;
      const tug = Math.min(0.16, Math.max(0, d - 1.22) / 2) * w;
      A.tug[0] += (dx / d) * tug; A.tug[1] += (dz / d) * tug; B.tug[0] -= (dx / d) * tug; B.tug[1] -= (dz / d) * tug;
      this.weight[k] = w;
      if (this.count < this.pairs.length) this.pairs[this.count++] = k;
    }
  }

  /** Calls the holder once for each hand of his that is in another's. */
  reach(actor: Actor) {
    for (let q = 0; q < this.count; q++) {
      const k = this.pairs[q], i = Math.floor(k / MEN), j = k % MEN, w = this.weight[k];
      if ((actor.index === i || actor.index === j) && w > 0.01) actor.clasp(actor.index === i ? j : i, this.points[k * 3], this.points[k * 3 + 1], this.points[k * 3 + 2], w);
    }
  }
}
