import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type * as THREE from 'three';
import { BONES, BONE_COUNT } from '../src/contract.ts';
import type { PlayerView, Pose } from '../src/contract.ts';

registerHooks({
  resolve: (s, context, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, context),
});
const { solvePalette, PALETTE, SKINNED } = await import('../src/athlete/palette.ts');
const { readLod } = await import('../src/athlete/kit.ts');
const { Barber } = await import('../src/athlete/looks.ts');
const { ROSTER } = await import('../src/athlete/roster.ts');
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
  assert.deepEqual(manifest.bones.slice(0, SKINNED), BONES.slice(0, SKINNED).map(([n]) => n));
  assert.deepEqual(manifest.bones.slice(SKINNED), ['shoulderHL', 'elbowHL', 'hipHL', 'kneeHL', 'shoulderHR', 'elbowHR', 'hipHR', 'kneeHR']);
  assert.equal(manifest.bones.length, PALETTE);
  assert.deepEqual([...new Set(ROSTER.map((p) => p.build))].sort(), manifest.builds.map((_, i) => i));
  for (const b of manifest.builds) assert.ok(b.rest.length === BONE_COUNT * 3 && b.rest.every(Number.isFinite), b.name);
});

test('meshes keep to their budgets with normalised weights and usable frames', () => {
  manifest.builds.forEach((b, i) => ([0, 1] as const).forEach((level) => {
    const info = b.lods[level];
    assert.ok(info.triangles <= [22000, 6400][level], `${b.name} ${level}: ${info.triangles}`);
    const { geometry: g } = readLod(bin, manifest, i, level);
    const joints = g.getAttribute('aJoint').array, weights = g.getAttribute('aWeight').array, index = g.index!.array;
    const normal = g.getAttribute('normal').array, tangent = g.getAttribute('aTangent').array;
    for (let v = 0; v < info.vertices; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += weights[v * 4 + k];
        assert.ok(joints[v * 4 + k] < PALETTE);
      }
      assert.equal(sum, 255);
      assert.ok(Math.hypot(normal[v * 4], normal[v * 4 + 1], normal[v * 4 + 2]) > 100, `${b.name} ${level} normal ${v}`);
      assert.ok(Math.hypot(tangent[v * 4], tangent[v * 4 + 1], tangent[v * 4 + 2]) > 60, `${b.name} ${level} tangent ${v}`);
    }
    for (const v of index) assert.ok(v < info.vertices);
  }));
});

test('every man has a head of his own, whole and with his hair on it', () => {
  assert.equal(new Set(ROSTER.map(({ build, look: { tone, sides, ...shape } }) => JSON.stringify([build, shape]))).size, ROSTER.length);
  const crown = (p: THREE.TypedArray): number => { let top = 0; for (let i = 1; i < p.length; i += 4) top = Math.max(top, p[i]); return top; };
  for (const level of [0, 1] as const) {
    const barber = new Barber(bin, manifest, level);
    for (const { full, build, look } of ROSTER) {
      const { lod: { geometry: g, morphs, morphCount, triangles }, eyes } = barber.make(build, look), index = g.index!.array, position = g.getAttribute('position').array, count = position.length / 4;
      assert.ok(triangles > [15000, 5000][level] && triangles <= [22000, 6600][level], `${full} ${level}: ${triangles}`);
      assert.ok(index.every((v) => v < count) && morphCount < count, full);
      assert.ok(morphs.image.width * morphs.image.height >= morphCount * manifest.expressions.length, full);
      const { height } = manifest.builds[build], top = (crown(position) / 32767) * 2.2;
      assert.ok(top > height - 0.03 && top < height + 0.09, `${full} ${level}: ${top.toFixed(3)} m at the crown`);
      for (const [i, eye] of eyes.entries()) assert.ok(Math.hypot(...[0, 1, 2].map((k) => eye[k] - manifest.builds[build].eyes[i][k])) < 0.03, `${full} eye ${eye}`);
    }
  }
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
  const view = { act: 'move', raider: true, stamina: 0.2, intent: 0, charge: 0, dirX: 0, dirZ: 0 } as PlayerView;
  for (let i = 0; i < 400; i++) {
    const jump = i % 90 === 0 ? 8 : 0.09;
    for (let k = 0; k < pose.world.length; k += 3) pose.world[k] += jump;
    life.step(pose, view, i % 7 === 0 ? 0 : 1 / 60);
    for (const v of [life.hair.at, life.hem.at, life.tail]) assert.ok(v.length() < 2.1, `${i}`);
    for (const f of life.face) assert.ok(f >= -0.6 && f <= 1.01);
  }
  assert.ok(life.sweat > 0.5);
});
