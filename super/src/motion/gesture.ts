import type { PlayerView } from '../contract.ts';
import type { Hand, Body } from './body.ts';
import { J } from './db.ts';
import { len2, lerp, qaxis, qbetween, qrot, smooth } from './math.ts';

const q = new Float64Array(4);
const v = new Float64Array(3);
const f = new Float64Array(3);

const put = (b: Body, e: number, x: number, y: number, z: number, w: number, px: number, py: number, pz: number) => {
  const a = J.upperArmL + e * 4, h = (a + 2) * 3;
  b.limb(a, lerp(b.p[h], x, w), lerp(b.p[h + 1], y, w), lerp(b.p[h + 2], z, w), px, py, pz, 0.6 * w, 0.985);
};
/** Lays the hand along (x, y, z). */
const aim = (b: Body, e: number, x: number, y: number, z: number, w: number) => {
  const h = J.handL + e * 4;
  qrot(v, 0, b.g, h * 4, e === 0 ? 1 : -1, 0, 0);
  qbetween(q, 0, v[0], v[1], v[2], lerp(v[0], x, w), lerp(v[1], y, w), lerp(v[2], z, w));
  b.swing(h, h + 1, q);
};
const lay = (hand: Hand, curl: number, thumb: number, point: number) => { hand.curl = curl; hand.thumb = thumb; hand.point = point; hand.spread = 0.1; };

/** The hands and trunk of a named celebration or defeat over a captured stance. `rx, rz` points at the nearest man of his side, `near` metres off. */
export function gesture(b: Body, style: string, p: PlayerView, hands: readonly [Hand, Hand], side: number, rx: number, rz: number, near: number) {
  const t = p.actTime, w = smooth(t, 0.1, 0.35), s = b.scale;
  qrot(f, 0, b.g, J.chest * 4, 0, 0, 1);
  const l = len2(f[0], f[2]) || 1, fx = f[0] / l, fz = f[2] / l, lx = fz, lz = -fx;
  const bend = (j: number, angle: number) => { qaxis(q, 0, lx, 0, lz, angle); b.swing(j, j >= J.neck ? J.clavL : J.thighL, q); };
  const m = side === 0 ? 1 : -1, other = 1 - side;
  if (style === 'slap') {
    const beat = t % 1.15, up = smooth(beat, 0.05, 0.34) * (1 - smooth(beat, 0.42, 0.52)), held = t > 3.4 ? smooth(t, 3.4, 3.7) : 0, rise = Math.max(up, held);
    bend(J.spine1, 0.2 - 0.3 * rise);
    const k = (J.thighL + side * 4) * 3, n = k + 3, a = (J.upperArmL + side * 4) * 3;
    qrot(v, 0, b.g, (J.thighL + side * 4) * 4, 0, 0, 1);
    const tx = lerp(b.p[k], b.p[n], 0.62) + v[0] * 0.13 * s, ty = lerp(b.p[k + 1], b.p[n + 1], 0.62) + v[1] * 0.13 * s, tz = lerp(b.p[k + 2], b.p[n + 2], 0.62) + v[2] * 0.13 * s;
    put(b, side, lerp(tx, b.p[a] + (lx * m * 0.32 + fx * 0.12) * s, rise), lerp(ty, b.p[a + 1] + 0.5 * s, rise), lerp(tz, b.p[a + 2] + (lz * m * 0.32 + fz * 0.12) * s, rise), w, lx * m, 0.1, lz * m);
    put(b, other, b.p[0] - lx * m * 0.26 * s, b.p[1] + 0.08 * s, b.p[2] - lz * m * 0.26 * s, w, -lx * m, 0.2, -lz * m);
    lay(hands[side], 0.12, 0.1, 0); lay(hands[other], 1.3, 0.8, 0);
  } else if (style === 'roar') {
    const roar = smooth(t, 1.9, 2.15) * (1 - smooth(t, 3.6, 4.1)), beat = t * 8.4;
    bend(J.spine1, -0.12 - 0.16 * roar + 0.03 * Math.sin(beat * 2));
    bend(J.neck, -0.22 * roar);
    for (let e = 0; e < 2; e++) {
      const n = e === 0 ? 1 : -1, hit = Math.max(0, Math.sin(beat + e * Math.PI)), c = J.chest * 3, a = (J.upperArmL + e * 4) * 3;
      const cx = b.p[c] + lx * n * 0.09 * s + fx * (0.2 + 0.24 * hit) * s, cy = b.p[c + 1] + (0.03 + 0.05 * hit) * s, cz = b.p[c + 2] + lz * n * 0.09 * s + fz * (0.2 + 0.24 * hit) * s;
      const ox = b.p[a] + (lx * n * 0.42 + fx * 0.16) * s, oy = b.p[a + 1] - 0.28 * s, oz = b.p[a + 2] + (lz * n * 0.42 + fz * 0.16) * s;
      put(b, e, lerp(cx, ox, roar), lerp(cy, oy, roar), lerp(cz, oz, roar), w, lx * n, -0.25, lz * n);
      lay(hands[e], 1.4, 0.9, 0);
    }
  } else if (style === 'twirl') {
    const h = J.head * 3, up = smooth(t, 0.15, 0.5), beat = t < 2.4 ? Math.sin(t * 19) * smooth(t, 0.5, 0.6) : 0, off = smooth(t, 3.2, 3.7);
    qrot(v, 0, b.g, J.head * 4, 0, 0, 1);
    bend(J.spine1, -0.14 * up); bend(J.neck, -0.2 * up);
    const hx = b.p[h] + v[0] * 0.15 * s, hy = b.p[h + 1] - 0.045 * s, hz = b.p[h + 2] + v[2] * 0.15 * s, k = w * (1 - off);
    put(b, side, hx + lx * m * (0.085 + 0.012 * beat) * s, hy + 0.01 * beat * s, hz + lz * m * (0.085 + 0.012 * beat) * s, k, lx * m, -0.35, lz * m);
    aim(b, side, -lx * m, 0.25 + 0.3 * beat, -lz * m, k);
    put(b, other, b.p[0] - lx * m * 0.22 * s + fx * 0.03, b.p[1] + 0.12 * s, b.p[2] - lz * m * 0.22 * s + fz * 0.03, w, -lx * m - fx * 0.3, 0.1, -lz * m - fz * 0.3);
    lay(hands[side], 1.1, 0.7, 0.35); lay(hands[other], 0.9, 0.5, 0);
  } else if (style === 'five') {
    const beat = t % 1.5, up = smooth(beat, 0.1, 0.42) * (1 - smooth(beat, 0.56, 0.95)), a = (J.upperArmL + side * 4) * 3, far = near > 0 ? near * 0.5 - 0.03 : 0.42 * s;
    bend(J.spine1, 0.08 * up);
    put(b, side, lerp(b.p[a] + (lx * m * 0.16 + fx * 0.16) * s, b.p[0] + rx * far, up), lerp(b.p[a + 1] - 0.36 * s, 1.68, up), lerp(b.p[a + 2] + (lz * m * 0.16 + fz * 0.16) * s, b.p[2] + rz * far, up), w, lx * m, -0.5, lz * m);
    aim(b, side, rx * 0.35, 1, rz * 0.35, w * up);
    lay(hands[side], 0.08, 0.1, 0);
  } else if (style === 'head') {
    bend(J.spine1, 0.16 * w); bend(J.neck, 0.3 * w);
    const h = J.head * 3;
    for (let e = 0; e < 2; e++) {
      const n = e === 0 ? 1 : -1;
      put(b, e, b.p[h] + (lx * n * 0.1 - fx * 0.05) * s, b.p[h + 1] + 0.17 * s, b.p[h + 2] + (lz * n * 0.1 - fz * 0.05) * s, w, lx * n, 0.2, lz * n);
      lay(hands[e], 0.5, 0.2, 0);
    }
  } else if (style === 'knees') {
    const heave = Math.sin(t * 3.1) * 0.05;
    bend(J.spine1, heave - 0.12);
    for (let e = 0; e < 2; e++) {
      const n = e === 0 ? 1 : -1, k = (J.calfL + e * 4) * 3;
      put(b, e, b.p[k] + fx * 0.09 * s, b.p[k + 1] + 0.1 * s, b.p[k + 2] + fz * 0.09 * s, w, lx * n, 0.1, lz * n);
      lay(hands[e], 0.7, 0.4, 0);
    }
  } else if (style === 'squat') bend(J.neck, 0.25 * w);
}

export const GESTURES: ReadonlySet<string> = new Set(['slap', 'roar', 'twirl', 'five', 'head', 'knees', 'squat']);

/** Out: one arm straight up for the referee, chin on his chest, then the arm falls as he jogs off. */
export function concede(b: Body, p: PlayerView, hands: readonly [Hand, Hand], side: number) {
  const t = p.actTime, up = smooth(t, 0.08, 0.34) * (1 - smooth(t, 1.25, 1.75)), sad = smooth(t, 0.2, 0.7), s = b.scale, m = side === 0 ? 1 : -1, a = (J.upperArmL + side * 4) * 3;
  qrot(v, 0, b.g, J.chest * 4, 1, 0, 0);
  const l = len2(v[0], v[2]) || 1, lx = v[0] / l, lz = v[2] / l;
  qaxis(q, 0, lx, 0, lz, 0.2 * sad); b.swing(J.spine2, J.thighL, q);
  qaxis(q, 0, lx, 0, lz, 0.8 * sad); b.swing(J.neck, J.clavL, q);
  put(b, side, b.p[a] + lx * m * 0.1 * s, b.p[a + 1] + 0.52 * s, b.p[a + 2] + lz * m * 0.1 * s, up, lx * m, 0, lz * m);
  aim(b, side, 0, 1, 0, up);
  lay(hands[side], lerp(0.5, 0.1, up), 0.15, 0); lay(hands[1 - side], 0.5, 0.2, 0);
}

/** A corner's dare: three claps at the raider, then arms spread wide and low. */
export function dare(b: Body, clock: number, w: number, theta: number) {
  const s = b.scale, beat = clock % 2.8, clap = 1 - smooth(beat, 1.15, 1.4) + smooth(beat, 2.6, 2.8), gap = 0.04 + 0.2 * Math.abs(Math.sin(beat * Math.PI * 2.4)), fx = Math.sin(theta), fz = Math.cos(theta), lx = fz, lz = -fx, c = J.chest * 3;
  for (let e = 0; e < 2; e++) {
    const m = e === 0 ? 1 : -1, a = (J.upperArmL + e * 4) * 3;
    const x = lerp(b.p[a] + (lx * m * 0.44 + fx * 0.2) * s, b.p[c] + (lx * m * gap + fx * 0.4) * s, clap), y = lerp(b.p[a + 1] - 0.3 * s, b.p[c + 1] - 0.1 * s, clap), z = lerp(b.p[a + 2] + (lz * m * 0.44 + fz * 0.2) * s, b.p[c + 2] + (lz * m * gap + fz * 0.4) * s, clap);
    put(b, e, x, y, z, w, lx * m, -0.6, lz * m);
    aim(b, e, fx + lx * m * lerp(0.5, 0, clap), lerp(0.1, 0.5, clap), fz + lz * m * lerp(0.5, 0, clap), w * 0.8);
  }
}
