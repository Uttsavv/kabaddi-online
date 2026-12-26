import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Pose, Skeleton } from '../src/contract.ts';
import type { Manifest } from '../src/athlete/kit.ts';

registerHooks({ resolve: (s, context, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, context) });
const { solvePalette, PALETTE } = await import('../src/athlete/palette.ts');
const { carriers, girthOf, POSITION_RANGE, readLod, readMuscles } = await import('../src/athlete/kit.ts');
const { ROSTER } = await import('../src/athlete/roster.ts');
const { alone, HANDS, moment, repertoire } = await import('../src/body/moves.ts');
const { Body } = await import('../src/motion/body.ts');
const { J, JOINTS } = await import('../src/motion/db.ts');
const { Choreographer, loadMotion } = await import('../src/motion/index.ts');

const read = (at: string): ArrayBuffer => { const f = readFileSync(new URL(at, import.meta.url)); return f.buffer.slice(f.byteOffset, f.byteOffset + f.length) as ArrayBuffer; };
const manifest = JSON.parse(readFileSync(new URL('../assets/athletes/athletes.json', import.meta.url), 'utf8')) as Manifest;
const bin = read('../assets/athletes/athletes.bin'), db = loadMotion(read('../assets/motion.bin')), muscles = readMuscles(bin, manifest), by = carriers(manifest);
const clips = repertoire(read('../src/body/moves.bin'), JSON.parse(readFileSync(new URL('../src/body/moves.json', import.meta.url), 'utf8')) as { clips: [] }, db);

type Region = 'armL' | 'armR' | 'legL' | 'legR' | 'trunk';
const region = (j: number): Region => (j >= J.foreArmL && j <= J.handL ? 'armL' : j >= J.foreArmR && j <= J.handR ? 'armR' : j >= J.thighR ? 'legR' : j >= J.thighL ? 'legL' : 'trunk');

/** One man's drawn mesh, posed, and how far his arms and legs are inside the rest of him. */
class Man {
  readonly skeleton: Skeleton;
  private readonly rest: Float64Array;
  private readonly joint: ArrayLike<number>;
  private readonly weight: ArrayLike<number>;
  private readonly walls: Readonly<Record<'arms' | 'legL' | 'legR', number[]>> = { arms: [], legL: [], legR: [] };
  private readonly feelers: Readonly<Record<'armL' | 'armR' | 'legL' | 'legR', number[]>> = { armL: [], armR: [], legL: [], legR: [] };
  private readonly posed: Float64Array;
  private readonly palette = new Float32Array(PALETTE * 12);
  readonly who: number;

  constructor(who: number) {
    this.who = who;
    const lod = readLod(bin, manifest, who, 1), info = manifest.builds[who], g = lod.geometry, p = g.getAttribute('position').array, kind = g.getAttribute('aKind').array;
    this.joint = g.getAttribute('aJoint').array;
    this.weight = g.getAttribute('aWeight').array;
    this.skeleton = { rest: new Float32Array(info.rest), height: info.height, temper: ROSTER[who].temper, girth: girthOf(manifest, who, lod) };
    this.rest = Float64Array.from({ length: (p.length / 4) * 3 }, (_, i) => (p[Math.floor(i / 3) * 4 + (i % 3)] / 32767) * POSITION_RANGE);
    this.posed = new Float64Array(this.rest.length);
    const of = (v: number): Region => { let most = 0; for (let k = 1; k < 4; k++) if (this.weight[v * 4 + k] > this.weight[v * 4 + most]) most = k; return region(by[this.joint[v * 4 + most]]); };
    const index = g.index!.array, seen = new Set<number>();
    for (let f = 0; f < index.length; f += 3) {
      const t = [index[f], index[f + 1], index[f + 2]];
      if (t.some((v) => kind[v * 4] > 2)) continue;
      const r = t.map(of), upper = t.some((v) => { const j = this.joint[v * 4]; return by[j] === J.upperArmL || by[j] === J.upperArmR; });
      if (r.every((x) => x !== 'armL' && x !== 'armR') && !upper) this.walls.arms.push(...t);
      if (r.every((x) => x === 'legL')) this.walls.legL.push(...t);
      if (r.every((x) => x === 'legR')) this.walls.legR.push(...t);
      for (const v of t) { if (seen.has(v)) continue; seen.add(v); const x = of(v), low = this.rest[v * 3 + 1] < info.rest[1] * 0.75; if (x === 'armL' || x === 'armR' || (x !== 'trunk' && low)) this.feelers[x].push(v); }
    }
  }

  /** The deepest point of any limb, in metres, and which. */
  deepest(pose: Pose): { deep: number; what: string } {
    const { rest, joint, weight, posed, palette } = this;
    solvePalette(pose, this.skeleton.rest, muscles, this.skeleton.height / manifest.muscles.size, palette);
    for (let v = 0; v < posed.length / 3; v++) for (let k = 0; k < 3; k++) {
      let s = 0;
      for (let w = 0; w < 4; w++) { const o = joint[v * 4 + w] * 12 + k * 4; s += (weight[v * 4 + w] / 255) * (palette[o] * rest[v * 3] + palette[o + 1] * rest[v * 3 + 1] + palette[o + 2] * rest[v * 3 + 2] + palette[o + 3]); }
      posed[v * 3 + k] = s;
    }
    let deep = 0, what = '';
    for (const [limb, wall] of [['armL', 'arms'], ['armR', 'arms'], ['legL', 'legR'], ['legR', 'legL']] as const) {
      const f = this.feelers[limb], step = Math.max(1, Math.floor(f.length / 40));
      for (let i = 0; i < f.length; i += step) {
        const d = this.inside(f[i], this.walls[wall], deep);
        if (d > deep) { deep = d; what = `${this.bone(f[i])} in ${this.bone(this.met)}`; }
      }
    }
    return { deep, what };
  }

  private met = 0;
  private bone(v: number): string { let most = 0; for (let k = 1; k < 4; k++) if (this.weight[v * 4 + k] > this.weight[v * 4 + most]) most = k; return manifest.bones[this.joint[v * 4 + most]]; }

  /** How far vertex `v` is under the surface of `wall`, or 0 when it is outside or no deeper than `least`. */
  private inside(v: number, wall: readonly number[], least: number): number {
    const p = this.posed, x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
    let near = Infinity, turns = 0;
    for (const w of wall) { const d = (p[w * 3] - x) ** 2 + (p[w * 3 + 1] - y) ** 2 + (p[w * 3 + 2] - z) ** 2; if (d < near) { near = d; this.met = w; if (near <= least * least) return 0; } }
    if (near > 0.0225) return 0;
    for (let f = 0; f < wall.length; f += 3) {
      const [a, b, c] = [wall[f] * 3, wall[f + 1] * 3, wall[f + 2] * 3], ax = p[a] - x, ay = p[a + 1] - y, az = p[a + 2] - z, bx = p[b] - x, by_ = p[b + 1] - y, bz = p[b + 2] - z, cx = p[c] - x, cy = p[c + 1] - y, cz = p[c + 2] - z;
      const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by_, bz), lc = Math.hypot(cx, cy, cz);
      turns += 2 * Math.atan2(ax * (by_ * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by_ * cx), la * lb * lc + (ax * bx + ay * by_ + az * bz) * lc + (bx * cx + by_ * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb);
    }
    if (turns <= 2 * Math.PI) return 0;
    let deep = Infinity;
    for (let f = 0; f < wall.length; f += 3) deep = Math.min(deep, this.gap(x, y, z, wall[f] * 3, wall[f + 1] * 3, wall[f + 2] * 3));
    return deep;
  }

  /** Metres from a point to a triangle of the posed mesh. */
  private gap(x: number, y: number, z: number, a: number, b: number, c: number): number {
    const p = this.posed, side = (i: number, j: number): [number, number, number] => [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]], dot = (u: readonly number[], v: readonly number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const u = side(a, b), v = side(a, c), w = [x - p[a], y - p[a + 1], z - p[a + 2]], uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), wu = dot(w, u), wv = dot(w, v), area = uu * vv - uv * uv;
    if (area > 1e-14) {
      const s = (vv * wu - uv * wv) / area, t = (uu * wv - uv * wu) / area;
      if (s >= 0 && t >= 0 && s + t <= 1) return Math.hypot(...w.map((q, k) => q - s * u[k] - t * v[k]));
    }
    return Math.min(...([[a, b], [b, c], [c, a]] as const).map(([i, j]) => {
      const e = side(i, j), o = [x - p[i], y - p[i + 1], z - p[i + 2]], t = Math.min(1, Math.max(0, dot(o, e) / (dot(e, e) || 1)));
      return Math.hypot(...o.map((q, k) => q - t * e[k]));
    }));
  }
}

/** Metres a limb may press into cloth and flesh, and one thigh into the other. */
const PRESS = 0.02, SQUEEZE = 0.03;
/** Frames a wrist may take to roll round to a pose it did not come from. */
const SETTLE = 8;

test('no arm, hand or leg passes through the body, for any man in any move of the workbench', () => {
  const through: { deep: number; text: string }[] = [], rot = new Float64Array(JOINTS * 4), hips = new Float64Array(3), still = new Float64Array(JOINTS * 3);
  for (let who = 0; who < ROSTER.length; who++) {
    const man = new Man(who), body = new Body(db, man.skeleton);
    const look = (pose: Pose, name: string, at: number): void => { const { deep, what } = man.deepest(pose); if (deep > (what.startsWith('t') && !what.startsWith('thumb') ? SQUEEZE : PRESS)) through.push({ deep, text: `${(deep * 100).toFixed(1)} cm ${ROSTER[who].id} ${name} at ${at}: ${what}` }); };
    for (const c of clips) {
      if (c.live) {
        const troupe = new Choreographer(db, [man.skeleton, man.skeleton], who);
        for (let f = 1; f <= 600; f++) { const [pose] = troupe.update(alone(c.face, f / 30, 0).raid, 1 / 30); if (f % 45 === 0) look(pose, c.name, f); }
        continue;
      }
      for (let f = 0; f < c.frames; f += Math.max(1, Math.ceil(c.frames / 8))) {
        moment(c, f, still, rot, hips);
        for (let n = 0; n < SETTLE; n++) { body.fk(rot, 0, body.hipHeight(hips[1]), 0); body.write(HANDS, 0); }
        look(body.pose, c.name, f);
      }
    }
  }
  through.sort((a, b) => b.deep - a.deep);
  assert.equal(through.length, 0, `${through.length} times\n${through.slice(0, Number(process.env.WORST ?? 12)).map((t) => t.text).join('\n')}`);
});
