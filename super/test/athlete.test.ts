import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type * as THREE from 'three';
import { BONES, BONE_COUNT, ROLES } from '../src/contract.ts';
import type { PlayerView, Pose } from '../src/contract.ts';

registerHooks({
  resolve: (s, context, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, context),
});
const { solvePalette, PALETTE } = await import('../src/athlete/palette.ts');
const { readLod, POSITION_RANGE } = await import('../src/athlete/kit.ts');
const { HERO, ROSTER } = await import('../src/athlete/roster.ts');
const { Life } = await import('../src/athlete/life.ts');
type Manifest = import('../src/athlete/kit.ts').Manifest;

const dir = new URL('../assets/athletes/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('athletes.json', dir), 'utf8')) as Manifest;
const file = readFileSync(new URL('athletes.bin', dir));
const bin = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer;

const bind = (rest: number[]): Pose => {
  const rot = new Float32Array(BONE_COUNT * 4);
  for (let i = 3; i < rot.length; i += 4) rot[i] = 1;
  return { rot, hips: new Float32Array(rest.slice(0, 3)), world: new Float32Array(rest) };
};

test('bones follow the contract, then the helpers the palette solves', () => {
  assert.deepEqual(manifest.bones.slice(0, BONE_COUNT), BONES.map(([n]) => n));
  assert.deepEqual(manifest.bones.slice(BONE_COUNT), ['shoulderHL', 'elbowHL', 'hipHL', 'kneeHL', 'shoulderHR', 'elbowHR', 'hipHR', 'kneeHR']);
  assert.equal(manifest.bones.length, PALETTE);
  for (const b of manifest.builds) assert.equal(b.rest.length, BONE_COUNT * 3);
});

test('the fourteen players each have their own body and face', () => {
  assert.deepEqual(manifest.builds.map((b) => b.name), ROSTER.map((r) => r.id));
  assert.deepEqual(ROSTER.map((r) => r.build), ROSTER.map((_, i) => i));
  for (const side of [0, 1]) assert.equal(new Set(ROSTER.filter((r) => r.team === side).map((r) => r.number)).size, 7);
  assert.equal(`${ROSTER[HERO].full} ${ROSTER[HERO].number}`, 'Arjun Rao 7');
  ROSTER.forEach((r, i) => assert.ok(Math.abs(manifest.builds[i].height - r.height) < 0.005, `${r.id} ${manifest.builds[i].height}`));
});

test('every man stands where his job puts him', () => {
  const jobs = { corner: 'Corner', cover: 'Cover' } as const;
  ROSTER.forEach((r, i) => {
    const place = ROLES[i % 7].replace(/[LR]$/, ''), job = place === 'corner' || place === 'cover' ? jobs[place] : null;
    assert.ok(job ? r.role === job : r.role === 'Raider' || r.role === 'All-rounder', `${r.full} at ${ROLES[i % 7]}`);
  });
});

test('meshes keep to their budgets with normalised weights and usable frames', () => {
  manifest.builds.forEach((b, who) => ([0, 1] as const).forEach((level) => {
    const { geometry: g, triangles } = readLod(bin, manifest, who, level), count = g.getAttribute('position').count;
    assert.ok(triangles <= [28000, 6500][level], `${b.name} ${level}: ${triangles}`);
    const joints = g.getAttribute('aJoint').array, weights = g.getAttribute('aWeight').array, index = g.index!.array;
    const normal = g.getAttribute('normal').array, tangent = g.getAttribute('aTangent').array;
    for (let v = 0; v < count; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += weights[v * 4 + k];
        assert.ok(joints[v * 4 + k] < PALETTE);
      }
      assert.equal(sum, 255);
      assert.ok(Math.hypot(normal[v * 4], normal[v * 4 + 1], normal[v * 4 + 2]) > 100, `${b.name} ${level} normal ${v}`);
      assert.ok(Math.hypot(tangent[v * 4], tangent[v * 4 + 1], tangent[v * 4 + 2]) > 60, `${b.name} ${level} tangent ${v}`);
    }
    for (const i of index) assert.ok(i < count);
  }));
});

/** Length of a tape round the part of the mesh that crosses `axis = at`, in centimetres. */
function tape(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: ArrayLike<number>, axis: number, at: number, within: (p: number[]) => boolean): number {
  const points: number[][] = [], get = (i: number): number[] => [position.getX(i), position.getY(i), position.getZ(i)].map((v) => v * POSITION_RANGE);
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = get(index[i + k]), b = get(index[i + ((k + 1) % 3)]);
    if ((a[axis] - at) * (b[axis] - at) >= 0 || !within(a) || !within(b)) continue;
    const t = (at - a[axis]) / (b[axis] - a[axis]);
    points.push([0, 1, 2].filter((x) => x !== axis).map((x) => a[x] + (b[x] - a[x]) * t));
  }
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (list: number[][]): number[][] => {
    const h: number[][] = [];
    for (const p of list) {
      while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const hull = [...chain(points), ...chain([...points].reverse())];
  return 100 * hull.reduce((s, p, i) => s + Math.hypot(p[0] - hull[(i + 1) % hull.length][0], p[1] - hull[(i + 1) % hull.length][1]), 0);
}

test('builds are those of kabaddi players, not bodybuilders', () => {
  const span = (a: number, b: number, f: (x: number) => number): number[] => Array.from({ length: 7 }, (_, i) => f(a + ((b - a) * i) / 6));
  const all = ROSTER.map((r, i) => {
    const { geometry: g } = readLod(bin, manifest, i, 0), p = g.getAttribute('position'), { rest } = manifest.builds[i], at = (n: string, axis: number): number => rest[manifest.bones.indexOf(n) * 3 + axis];
    const round = (axis: number, x: number, within: (q: number[]) => boolean): number => tape(p, g.index!.array, axis, x, within);
    const shoulder = at('upperArmR', 0), elbow = at('foreArmR', 0), wrist = at('handR', 0), knee = at('calfR', 1), ankle = at('footR', 1), hip = at('thighR', 1), trunk = (q: number[]): boolean => Math.abs(q[0]) < Math.abs(shoulder) + 0.03;
    const limb = (q: number[]): boolean => q[0] < -0.05, leg = (q: number[]): boolean => q[0] < -0.002 && q[1] < hip;
    // over the kit, which adds about three centimetres to the trunk
    return {
      id: r.id, role: r.role, height: r.height,
      arm: Math.max(...span(shoulder + (elbow - shoulder) * 0.62, shoulder + (elbow - shoulder) * 0.8, (x) => round(0, x, limb))),
      forearm: Math.max(...span(elbow + (wrist - elbow) * 0.32, elbow + (wrist - elbow) * 0.55, (x) => round(0, x, limb))),
      calf: Math.max(...span(knee + (ankle - knee) * 0.25, knee + (ankle - knee) * 0.45, (y) => round(1, y, leg))),
      thigh: Math.max(...span(hip - 0.19, hip - 0.23, (y) => round(1, y, leg))),
      chest: Math.max(...span(at('upperArmR', 1) - 0.13, at('upperArmR', 1) - 0.09, (y) => round(1, y, trunk))),
      waist: Math.min(...span(at('hips', 1) + 0.12, at('hips', 1) + 0.24, (y) => round(1, y, trunk))),
    };
  });
  const range = { arm: [27, 38], forearm: [25, 32], calf: [34, 43.5], thigh: [47, 64], chest: [90, 116], waist: [70, 97] } as const;
  for (const m of all) {
    for (const [k, [lo, hi]] of Object.entries(range)) assert.ok(m[k as keyof typeof range] >= lo && m[k as keyof typeof range] <= hi, `${m.id} ${k} ${m[k as keyof typeof range].toFixed(1)}`);
    assert.ok(m.chest / m.waist < 1.34 && m.chest / m.waist > 1.1, `${m.id} chest to waist ${(m.chest / m.waist).toFixed(2)}`);
  }
  const mean = (role: string, k: keyof typeof range): number => { const s = all.filter((m) => m.role === role); return s.reduce((t, m) => t + m[k] / m.height, 0) / s.length; };
  for (const k of ['arm', 'thigh', 'chest', 'waist'] as const) assert.ok(mean('Corner', k) > mean('Raider', k) * 1.04, k);
  if (process.env.GIRTHS) console.table(all.map((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v]))));
});

test('everything fits in nine megabytes', () => {
  const size = readdirSync(dir).reduce((s, f) => s + statSync(new URL(f, dir)).size, 0);
  assert.ok(size < 9e6, `${size}`);
});

test('the bind pose leaves every vertex where it is', () => {
  const out = new Float32Array(PALETTE * 12), { rest } = manifest.builds[0];
  solvePalette(bind(rest), new Float32Array(rest), out);
  for (let i = 0; i < out.length; i++) assert.ok(Math.abs(out[i] - (i % 12 % 5 === 0 ? 1 : 0)) < 1e-5, `${i}: ${out[i]}`);
});

test('rolling the hand turns the forearm twist bone and leaves the elbow alone', () => {
  const { rest } = manifest.builds[0], pose = bind(rest), out = new Float32Array(PALETTE * 12), at = (n: string): number => manifest.bones.indexOf(n);
  pose.rot.set([Math.SQRT1_2, 0, 0, Math.SQRT1_2], at('handL') * 4);
  solvePalette(pose, new Float32Array(rest), out);
  assert.ok(Math.abs(out[at('foreTwistL') * 12 + 5]) < 1e-5);
  assert.ok(Math.abs(out[at('foreArmL') * 12 + 5] - 1) < 1e-5);
});

test('secondary motion stays finite and bounded through teleports and stopped time', () => {
  const { rest } = manifest.builds[0], pose = bind(rest), life = new Life(3);
  const view = { act: 'move', raider: true, stamina: 0.2, intent: 0, dirX: 0, dirZ: 0 } as PlayerView;
  for (let i = 0; i < 400; i++) {
    const jump = i % 90 === 0 ? 8 : 0.09;
    for (let k = 0; k < pose.world.length; k += 3) pose.world[k] += jump;
    life.step(pose, view, i % 7 === 0 ? 0 : 1 / 60);
    for (const v of [life.hair.at, life.hem.at]) assert.ok(v.length() < 2.1, `${i}`);
    for (const f of life.face) assert.ok(f >= -0.6 && f <= 1.01);
  }
  assert.ok(life.sweat > 0.5 && life.flush > 0.5);
});
