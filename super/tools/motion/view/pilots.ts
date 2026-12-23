import type { Input } from '../../../src/contract.ts';
import type { SimView } from '../../../src/sim/index.ts';

export type Pilot = (v: SimView, tick: number, out: Input) => void;

const nearest = (v: SimView) => {
  const r = v.players[v.raider];
  let at = -1, best = 1e9;
  for (const p of v.players) {
    if (p.side === r.side || !p.onMat || p.spent || p.act === 'blown' || p.act === 'down') continue;
    const d = Math.hypot(p.x - r.x, p.z - r.z);
    if (d < best) { best = d; at = p.id; }
  }
  return { r, foe: at >= 0 ? v.players[at] : undefined, d: best };
};
const go = (o: Input, x: number, z: number, k = 1) => { const l = Math.hypot(x, z) || 1; o.moveX = (x / l) * k; o.moveZ = (z / l) * k; };

export const PILOTS: Record<string, Pilot> = {
  /** Walks up to the defenders, stops, waits, steps, stops again. */
  loiter(v, t, o) {
    const { r, foe, d } = nearest(v);
    if (r.x < 2.2) { o.moveX = 1; return; }
    if (!foe) { o.moveX = -1; return; }
    const beat = Math.floor(t / 40) % 5;
    if (r.act === 'struggle') { o.moveX = -1; return; }
    if (d < 1.4) go(o, r.x - foe.x, r.z - foe.z, 0.8);
    else if (beat === 1) go(o, foe.x - r.x, foe.z - r.z, 0.4);
    else if (beat === 3) go(o, foe.z - r.z, r.x - foe.x, 0.5);
    o.evade = foe.act === 'tackle' && t % 7 === 0;
  },
  /** Runs into the crowd, is caught, drags them all toward the line and twists out on the beat. */
  martyr(v, t, o) {
    const { r, foe } = nearest(v);
    if (r.act === 'struggle' || v.tags > 1) { o.moveX = -1; o.moveZ = Math.sin(t / 25) * 0.4; o.attack = v.heave > 0.95; return; }
    if (r.x < 3) { o.moveX = 1; return; }
    if (foe) go(o, foe.x - r.x, foe.z - r.z, 0.7);
  },
  /** Walks into the only man left and twists out of his hold, again and again. */
  wrestler(v, t, o) {
    const { r, foe } = nearest(v);
    if (r.act === 'struggle') { o.moveX = -1; o.attack = v.heave > 0.95; return; }
    if (v.breath < 0.25) o.moveX = -1;
    else if (r.x < 2.5) o.moveX = 1;
    else if (foe) go(o, foe.x + 1.1 - r.x, foe.z - r.z, Math.hypot(foe.x - r.x, foe.z - r.z) < 1.5 ? 0 : 0.7);
    else go(o, Math.cos(t / 30), Math.sin(t / 30), 0.4);
  },
  /** Touches everything in reach, fakes, and cuts for home at full speed. */
  brawler(v, t, o) {
    const { r, foe, d } = nearest(v);
    if (v.tags >= 4 || v.breath < 0.3 || r.act === 'struggle') { o.moveX = -1; o.attack = r.act === 'struggle' && v.heave > 0.95; return; }
    if (r.x < 1) { o.moveX = 1; return; }
    if (!foe) { o.moveX = -1; return; }
    go(o, foe.x - r.x, foe.z - r.z, d < 1 ? -0.6 : 1);
    const beat = t % 90;
    o.attack = v.tags % 2 ? beat < 55 : t % 24 < 3 && d < 2.2;
    o.evade = foe.act === 'tackle' && t % 5 === 0;
  },
  /** Full speed one way, then the other. */
  weaver(_v, t, o) { const a = Math.floor(t / 38) * 2.1; o.moveX = 0.45 + Math.cos(a) * 0.8; o.moveZ = Math.sin(a); go(o, o.moveX, o.moveZ); },
};
