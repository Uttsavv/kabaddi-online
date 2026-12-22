import type { Input } from '../../../src/contract.ts';
import type { SimView } from '../../../src/sim/index.ts';

export type Pilot = (v: SimView, tick: number, out: { -readonly [K in keyof Input]: Input[K] }) => void;

const nearest = (v: SimView) => {
  const r = v.players[v.raider];
  let at = -1, best = 1e9;
  for (const p of v.players) {
    if (p.side === r.side || !p.onMat || p.spent || p.act === 'touched' || p.act === 'down') continue;
    const d = Math.hypot(p.x - r.x, p.z - r.z);
    if (d < best) { best = d; at = p.id; }
  }
  return { r, foe: at >= 0 ? v.players[at] : undefined, d: best };
};
type Out = Parameters<Pilot>[2];
const go = (o: Out, x: number, z: number, k = 1) => { const l = Math.hypot(x, z) || 1; o.moveX = (x / l) * k; o.moveZ = (z / l) * k; };

export const PILOTS: Record<string, Pilot> = {
  /** Walks up to the defenders, stops, waits, steps, feints, stops again. */
  loiter(v, t, o) {
    const { r, foe, d } = nearest(v);
    if (r.act === 'struggle') { o.moveX = -1; return; }
    if (r.x < 3.8) { o.moveX = 1; return; }
    if (!foe) { o.moveX = -1; return; }
    const beat = Math.floor(t / 40) % 5;
    if (d < 1.4) go(o, r.x - foe.x, r.z - foe.z, 0.8);
    else if (beat === 1) go(o, foe.x - r.x, foe.z - r.z, 0.5);
    else if (beat === 3) go(o, foe.z - r.z, r.x - foe.x, 0.8);
    o.touch = t % 110 === 0 && v.mark < 0;
    o.dodge = v.tackler >= 0 && t % 9 === 0;
  },
  /** Runs into the crowd, is caught, and drags them all toward the line. */
  martyr(v, t, o) {
    const { r, foe } = nearest(v);
    if (r.act === 'struggle' || v.tags > 1) { o.moveX = -1; o.moveZ = Math.sin(t / 25) * 0.4; o.touch = t % 34 === 0; return; }
    if (r.x < 3) { o.moveX = 1; return; }
    if (foe) go(o, foe.x - r.x, foe.z - r.z, 0.7);
  },
  /** Touches whoever he can reach, then turns and runs for it. */
  toucher(v, t, o) {
    const { r, foe } = nearest(v);
    if (v.tags >= 1 || v.breath < 0.3 || r.act === 'struggle') { o.moveX = -1; o.touch = r.act === 'struggle' && t % 30 === 0; o.dodge = v.tackler >= 0 && t % 5 === 0; return; }
    if (r.x < 2) { o.moveX = 1; return; }
    if (!foe) { o.moveX = -1; return; }
    go(o, foe.x - r.x, foe.z - r.z);
    o.touch = v.mark >= 0 && t % 12 === 0;
    o.dodge = v.tackler >= 0 && t % 7 === 0;
  },
  /** Straight for the bonus line and back. */
  bonus(v, _t, o) { const r = v.players[v.raider]; if (v.bonusTaken || r.act === 'struggle') { o.moveX = -1; return; } o.moveX = 1; o.moveZ = r.z < 2.2 && r.x < 4 ? 0.5 : 0; },
  /** Full speed one way, then the other. */
  weaver(_v, t, o) { const a = Math.floor(t / 38) * 2.1; go(o, 0.45 + Math.cos(a) * 0.8, Math.sin(a)); },
};
