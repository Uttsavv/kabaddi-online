/** One kind of array only: a second kind makes every later call of this maths slower. */
export type Nums = Float64Array;

export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const hypot = (x: number, y: number, z = 0, w = 0) => Math.sqrt(x * x + y * y + z * z + w * w);
export const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const KEPT = 1024, TICKS = 4;
const asked = new Float64Array(KEPT * TICKS).fill(-1), answers = new Float64Array(KEPT * TICKS), ticks = new Float64Array(TICKS).fill(-1);
let tick = -1, page = 0;
function turn(dt: number) {
  tick = dt;
  const had = ticks.indexOf(dt);
  if (had >= 0) { page = had * KEPT; return; }
  ticks.copyWithin(1, 0);
  asked.copyWithin(KEPT, 0); answers.copyWithin(KEPT, 0);
  ticks[0] = dt; page = 0;
  asked.fill(-1, 0, KEPT);
}
/** The share of the way covered in `dt`. The same few halflives come again for every man, so their answers are kept for the last few `dt`. */
export const damp = (halflife: number, dt: number) => {
  if (dt !== tick) turn(dt);
  const at = page + ((halflife * 1048576) % KEPT | 0);
  if (asked[at] === halflife) return answers[at];
  asked[at] = halflife;
  return (answers[at] = 1 - Math.exp((-0.6931 * dt) / Math.max(1e-5, halflife)));
};

export function qmul(o: Nums, i: number, a: Nums, j: number, b: Nums, k: number) {
  const ax = a[j], ay = a[j + 1], az = a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3];
  o[i] = aw * bx + ax * bw + ay * bz - az * by;
  o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** o = conjugate(a) * b */
export function qdiv(o: Nums, i: number, a: Nums, j: number, b: Nums, k: number) {
  const ax = -a[j], ay = -a[j + 1], az = -a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3];
  o[i] = aw * bx + ax * bw + ay * bz - az * by;
  o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

export function qrot(o: Nums, i: number, q: Nums, j: number, x: number, y: number, z: number) {
  const a = q[j], b = q[j + 1], c = q[j + 2], w = q[j + 3];
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  o[i] = x + w * tx + b * tz - c * ty;
  o[i + 1] = y + w * ty + c * tx - a * tz;
  o[i + 2] = z + w * tz + a * ty - b * tx;
}

export function qset(o: Nums, i: number, x: number, y: number, z: number, w: number) { o[i] = x; o[i + 1] = y; o[i + 2] = z; o[i + 3] = w; }

export function qcopy(o: Nums, i: number, a: Nums, j: number) { o[i] = a[j]; o[i + 1] = a[j + 1]; o[i + 2] = a[j + 2]; o[i + 3] = a[j + 3]; }

export function qnorm(o: Nums, i: number) {
  const l = 1 / Math.sqrt(o[i] * o[i] + o[i + 1] * o[i + 1] + o[i + 2] * o[i + 2] + o[i + 3] * o[i + 3]);
  o[i] *= l; o[i + 1] *= l; o[i + 2] *= l; o[i + 3] *= l;
}

export function qaxis(o: Nums, i: number, x: number, y: number, z: number, angle: number) {
  const h = angle / 2, s = Math.sin(h);
  o[i] = x * s; o[i + 1] = y * s; o[i + 2] = z * s; o[i + 3] = h > -Math.PI / 2 && h < Math.PI / 2 ? Math.sqrt(1 - s * s) : Math.cos(h);
}

/** The turn about (x, y, z) whose angle has the cosine c and the sine s, each times the same length. */
export function qturn(o: Nums, i: number, x: number, y: number, z: number, c: number, s: number) {
  const r = Math.sqrt(c * c + s * s);
  if (r < 1e-12) { qset(o, i, 0, 0, 0, 1); return; }
  const m = Math.sqrt((1 + Math.abs(c) / r) / 2), n = Math.abs(s) / (2 * r * m), k = (s < 0 ? -1 : 1) * (c < 0 ? m : n);
  o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k; o[i + 3] = c < 0 ? n : m;
}

/** Rotation vector to quaternion. */
export function qexp(o: Nums, i: number, x: number, y: number, z: number) {
  const a = Math.sqrt(x * x + y * y + z * z);
  const s = a < 1e-7 ? 0.5 : Math.sin(a / 2) / a;
  o[i] = x * s; o[i + 1] = y * s; o[i + 2] = z * s; o[i + 3] = Math.cos(a / 2);
}

export function qlog(o: Nums, i: number, q: Nums, j: number) {
  const f = q[j + 3] < 0 ? -1 : 1;
  const x = q[j] * f, y = q[j + 1] * f, z = q[j + 2] * f, w = q[j + 3] * f;
  const n = Math.sqrt(x * x + y * y + z * z);
  const k = n < 1e-7 ? 2 : (2 * Math.atan2(n, w)) / n;
  o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k;
}

/** Normalised lerp, taking the short way round. */
export function qmix(o: Nums, i: number, a: Nums, j: number, b: Nums, k: number, t: number) {
  const d = a[j] * b[k] + a[j + 1] * b[k + 1] + a[j + 2] * b[k + 2] + a[j + 3] * b[k + 3];
  const u = 1 - t, v = d < 0 ? -t : t;
  o[i] = a[j] * u + b[k] * v; o[i + 1] = a[j + 1] * u + b[k + 1] * v; o[i + 2] = a[j + 2] * u + b[k + 2] * v; o[i + 3] = a[j + 3] * u + b[k + 3] * v;
  qnorm(o, i);
}

/** Shortest rotation taking direction a to direction b. Neither needs unit length. */
export function qbetween(o: Nums, i: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const l = Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
  const w = l + ax * bx + ay * by + az * bz;
  if (w < l * 1e-6 || l < 1e-12) { qset(o, i, 0, l < 1e-12 ? 0 : 1, 0, l < 1e-12 ? 1 : 0); return; }
  o[i] = ay * bz - az * by; o[i + 1] = az * bx - ax * bz; o[i + 2] = ax * by - ay * bx; o[i + 3] = w;
  qnorm(o, i);
}

export class Random {
  private s: number;
  constructor(seed: number) { this.s = (seed * 2654435761 + 97) >>> 0; }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
}

/** Lets every number of these objects, and of the lists in them, be a fraction from the start: the first fraction where only whole numbers had been makes the engine throw away all compiled code that reads it, in the middle of play. */
export function fractions(...all: object[]) {
  for (const o of all as Record<string, unknown>[]) for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === 'number') { o[k] = 0.5; o[k] = v; }
    if (!Array.isArray(v) || !v.length) continue;
    if (v.every((x) => typeof x === 'number')) fractions(v); else if (v.every((x) => x && Object.getPrototypeOf(x) === Object.prototype)) fractions(...v);
  }
}
