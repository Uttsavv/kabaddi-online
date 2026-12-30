import type { Girth, GirthPart as Part } from '../contract.ts';
import type { Body } from './body.ts';
import { J } from './db.ts';
import { clamp, hypot, qrot } from './math.ts';

type Name = keyof typeof J;
const ALONG = 8, ROUND = 16;

/** Parts an arm or a leg can sink into: the joint that carries each, the joint its middle line runs to, and the shares of that line it covers. */
const PARTS: readonly { by: Name; from: Name; to: Name; lo: number; hi: number; of: readonly Name[] }[] = [
  { by: 'hips', from: 'hips', to: 'spine1', lo: -0.9, hi: 1.5, of: ['hips', 'spine1', 'spine2'] },
  { by: 'spine2', from: 'spine1', to: 'chest', lo: -0.35, hi: 0.8, of: ['spine1', 'spine2', 'chest'] },
  { by: 'chest', from: 'spine2', to: 'neck', lo: 0.35, hi: 0.95, of: ['spine2', 'chest', 'clavL', 'clavR'] },
  ...(['L', 'R'] as const).flatMap((s) => [
    { by: `thigh${s}`, from: `thigh${s}`, to: `calf${s}`, lo: 0.04, hi: 1.1, of: [`thigh${s}`, `calf${s}`] },
    { by: `calf${s}`, from: `calf${s}`, to: `foot${s}`, lo: 0, hi: 0.95, of: [`calf${s}`, `foot${s}`] },
    { by: `foot${s}`, from: `foot${s}`, to: `toe${s}`, lo: -0.3, hi: 1.5, of: [`foot${s}`, `toe${s}`] },
  ] as const),
];
/** The first parts are the trunk and the last is the head. */
export const TRUNK = 3, SKULL = PARTS.length, PART_COUNT = SKULL + 1;

/** What measuring a man needs of his mesh: points in metres, the joint that moves each most, and the corners of the triangles over his flesh and cloth. */
export interface Flesh { readonly rest: (j: Name) => readonly [number, number, number]; readonly corners: readonly number[]; at(i: number, k: number): number; joint(i: number): number }

/** How thick a man is all round each part of him, taken from the mesh he is drawn with. */
export function measured(flesh: Flesh): Girth {
  const parts: Part[] = PARTS.map(({ by, from, to, lo, hi, of }) => {
    const a = flesh.rest(from), b = flesh.rest(to), d = [0, 1, 2].map((k) => b[k] - a[k]), l = hypot(d[0], d[1], d[2]), axis = Float64Array.from(d, (v) => v / l), own = new Set<number>(of.map((n) => J[n]));
    const start = Float64Array.from(a, (v, k) => v + d[k] * lo), length = l * (hi - lo), up = axis[2], ahead = Float64Array.of(-axis[0] * up, -axis[1] * up, 1 - axis[2] * up), al = hypot(ahead[0], ahead[1], ahead[2]);
    for (let k = 0; k < 3; k++) ahead[k] /= al;
    const side = Float64Array.of(axis[1] * ahead[2] - axis[2] * ahead[1], axis[2] * ahead[0] - axis[0] * ahead[2], axis[0] * ahead[1] - axis[1] * ahead[0]), found: [number, number, number][] = [];
    for (let f = 0; f < flesh.corners.length; f += 3) {
      const t = flesh.corners.slice(f, f + 3);
      if (!t.every((i) => own.has(flesh.joint(i)))) continue;
      for (const [x, y, z] of SPREAD) {
        const p = [0, 1, 2].map((k) => flesh.at(t[0], k) * x + flesh.at(t[1], k) * y + flesh.at(t[2], k) * z - start[k]), u = p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2];
        if (u > -0.02 && u < length + 0.02) found.push([u / length, p[0] * side[0] + p[1] * side[1] + p[2] * side[2], p[0] * ahead[0] + p[1] * ahead[1] + p[2] * ahead[2]]);
      }
    }
    const middle = (k: 1 | 2): number => { const s = found.map((f) => f[k]).sort((x, y) => x - y), n = s.length; return n ? (s[Math.floor(n * 0.02)] + s[Math.floor(n * 0.98)]) / 2 : 0; }, mx = middle(1), mz = middle(2);
    for (let k = 0; k < 3; k++) start[k] += side[k] * mx + ahead[k] * mz;
    const radius = new Float64Array(ALONG * ROUND);
    for (const [t, x, z] of found) {
      const i = clamp(Math.round(t * (ALONG - 1)), 0, ALONG - 1), o = i * ROUND + bin(Math.round(turned(x - mx, z - mz)));
      radius[o] = Math.max(radius[o], hypot(x - mx, z - mz));
    }
    for (let n = 0; n < ROUND; n++) for (let o = 0; o < radius.length; o++) if (!radius[o]) { const i = o - (o % ROUND); radius[o] = Math.max(radius[i + bin(o + 1)], radius[i + bin(o - 1)]); }
    return { by: J[by], start: start.map((v, k) => v - flesh.rest(by)[k]), axis, ahead, side, length, radius };
  });
  return { parts: [...parts, skull(flesh)] };
}

function skull(flesh: Flesh): Part {
  const own = flesh.corners.filter((i) => flesh.joint(i) === J.head), rest = flesh.rest('head'), ends = [0, 1, 2].map((k) => { const s = own.map((i) => flesh.at(i, k)).sort((a, b) => a - b); return [s[Math.floor(s.length * 0.03)], s[Math.ceil(s.length * 0.97) - 1]]; });
  return { by: J.head, start: Float64Array.from(ends, ([a, b], k) => (a + b) / 2 - rest[k]), axis: Float64Array.of(0, 1, 0), ahead: Float64Array.of(0, 0, 1), side: Float64Array.of(1, 0, 0), length: 0, radius: Float64Array.from(ends, ([a, b]) => (b - a) / 2), egg: true };
}
/** Shares of the corners of a triangle that spread points evenly over it. */
const SPREAD: readonly (readonly [number, number, number])[] = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 - i }, (_x, j) => [i / 5, j / 5, (5 - i - j) / 5] as const)).flat();
const bin = (k: number): number => ((k % ROUND) + ROUND) % ROUND;
const turned = (x: number, z: number): number => (Math.atan2(x, z) / (2 * Math.PI)) * ROUND;

export const spare = { x: 0, y: 0, z: 0 };
const v = new Float64Array(3), w = new Float64Array(3), u = new Float64Array(3);

/** How deep a ball sits in part `i` of `b`, with the way out left in `spare`. */
export function sunk(b: Body, girth: Girth, i: number, x: number, y: number, z: number, r: number): number {
  const part = girth.parts[i], f = part.by * 4, { frame } = b, o = part.by * 3;
  qrot(v, 0, frame, f, part.start[0], part.start[1], part.start[2]);
  const px = x - b.p[o] - v[0], py = y - b.p[o + 1] - v[1], pz = z - b.p[o + 2] - v[2];
  if (part.egg) return within(frame, f, part.radius, px, py, pz, r);
  qrot(w, 0, frame, f, part.axis[0], part.axis[1], part.axis[2]);
  const t = px * w[0] + py * w[1] + pz * w[2], over = Math.max(-t, t - part.length, 0);
  if (over > 0.1) return -1;
  const cx = px - w[0] * t, cy = py - w[1] * t, cz = pz - w[2] * t, l = hypot(cx, cy, cz);
  if (l > 0.35 || l < 1e-5) return -1;
  spare.x = cx / l; spare.y = cy / l; spare.z = cz / l;
  qrot(v, 0, frame, f, part.side[0], part.side[1], part.side[2]);
  const s = cx * v[0] + cy * v[1] + cz * v[2];
  qrot(v, 0, frame, f, part.ahead[0], part.ahead[1], part.ahead[2]);
  return thick(part, t, turned(s, cx * v[0] + cy * v[1] + cz * v[2])) + r - hypot(l, over * 2.5);
}

function within(frame: Float64Array, f: number, half: Float64Array, x: number, y: number, z: number, r: number): number {
  qrot(v, 0, frame, f, 1, 0, 0); qrot(w, 0, frame, f, 0, 1, 0); qrot(u, 0, frame, f, 0, 0, 1);
  const a = half[0] + r, b = half[1] + r, c = half[2] + r, p = x * v[0] + y * v[1] + z * v[2], q = x * w[0] + y * w[1] + z * w[2], s = x * u[0] + y * u[1] + z * u[2], k = hypot(p / a, q / b, s / c);
  if (k >= 1 || k < 1e-3) return -1;
  const g = p / (a * a), h = q / (b * b), i = s / (c * c), l = hypot(g, h, i);
  spare.x = (v[0] * g + w[0] * h + u[0] * i) / l; spare.y = (v[1] * g + w[1] * h + u[1] * i) / l; spare.z = (v[2] * g + w[2] * h + u[2] * i) / l;
  return ((1 - k) * k) / l;
}

function thick(part: Part, t: number, turn: number): number {
  const u = clamp((t / part.length) * (ALONG - 1), 0, ALONG - 1.001), i = Math.floor(u), a = u - i, k = Math.floor(turn), c = turn - k, p = bin(k), q = bin(k + 1), R = part.radius, o = i * ROUND;
  return (R[o + p] * (1 - c) + R[o + q] * c) * (1 - a) + (R[o + ROUND + p] * (1 - c) + R[o + ROUND + q] * c) * a;
}

/** The skin of part `i` a share along it, `turn` radians round from straight ahead toward the man's left and `off` metres clear, from the joint that carries it and in its own frame. On the head the turn is from the crown down. */
export function onSkin(girth: Girth, i: number, share: number, turn: number, off: number, out: Float64Array): void {
  const part = girth.parts[i];
  if (part.egg) {
    const [a, b, c] = part.radius, up = Math.cos(turn);
    out[0] = part.start[0] + (a + off) * Math.sin(turn); out[1] = part.start[1] + (b + off) * up; out[2] = part.start[2] - c * 0.15;
    return;
  }
  const t = share * part.length, r = thick(part, t, (turn / (2 * Math.PI)) * ROUND) + off, s = Math.sin(turn) * r, a = Math.cos(turn) * r;
  for (let k = 0; k < 3; k++) out[k] = part.start[k] + part.axis[k] * t + part.side[k] * s + part.ahead[k] * a;
}
/** The thigh of each leg, with its calf and foot next after it. */
export const THIGH_PARTS: readonly [number, number] = [3, 6];
