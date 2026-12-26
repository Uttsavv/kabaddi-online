import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { BONES, BONE_COUNT } from '../src/contract.ts';
import type { PlayerView, Pose } from '../src/contract.ts';

registerHooks({
  resolve: (s, context, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, context),
});
const { solvePalette, PALETTE } = await import('../src/athlete/palette.ts');
const { readLod, readMuscles } = await import('../src/athlete/kit.ts');
const { ROSTER } = await import('../src/athlete/roster.ts');
const { RULES } = await import('../src/body/ruler.ts');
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

const muscles = readMuscles(bin, manifest);
const solve = (pose: Pose, who = 0): Float32Array => {
  const out = new Float32Array(PALETTE * 12), { rest, height } = manifest.builds[who];
  solvePalette(pose, new Float32Array(rest), muscles, height / manifest.muscles.size, out);
  return out;
};

test('bones follow the contract, then the muscles the palette solves', () => {
  assert.deepEqual(manifest.bones.slice(0, BONE_COUNT), BONES.map(([n]) => n));
  assert.equal(manifest.bones.length - BONE_COUNT, manifest.muscles.wiring.length);
  for (const [frame, joint, driver, limb] of manifest.muscles.wiring) for (const b of [frame, joint, driver, limb]) assert.ok(b < BONE_COUNT);
  assert.equal(manifest.bones.length, PALETTE);
  for (const b of manifest.builds) assert.equal(b.rest.length, BONE_COUNT * 3);
});

test('every man of the roster has his own face, height and place', () => {
  assert.deepEqual(manifest.builds.map((m) => m.name), ROSTER.map((p) => p.id));
  assert.deepEqual(manifest.builds.map((m) => m.height), ROSTER.map((p) => p.height));
  assert.deepEqual(ROSTER.map((p) => p.man), ROSTER.map((_, i) => i));
  const faces = ROSTER.map((p) => readFileSync(new URL(`head_${p.id}_c.webp`, dir)).toString('base64'));
  assert.equal(new Set(faces).size, ROSTER.length);
});

test('joints sit where they do in men', () => {
  for (const { name, rest, height } of manifest.builds) for (const [what, low, high, of] of RULES) {
    const v = of({ rest: new Float32Array(rest), height });
    assert.ok(v >= low && v <= high, `${name} ${what} ${v.toFixed(1)}, men have ${low} to ${high}`);
  }
});

type Spot = readonly [number, number];
/** Length in centimetres of a tape pulled round points. */
function tape(points: Spot[]): number {
  const p = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o: Spot, a: Spot, b: Spot) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Spot[]) => list.reduce<Spot[]>((h, q) => { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); return h; }, []);
  const round = [...half(p), ...half([...p].reverse())];
  return round.reduce((s, q, i) => s + Math.hypot(q[0] - round[(i + 1) % round.length][0], q[1] - round[(i + 1) % round.length][1]), 0) * 100;
}

/** Shares of a man's height. The limbs are the middle 98% of 4,082 men in ANSUR II; the seat is that of the kabaddi players in https://intjmorphol.com/wp-content/uploads/2025/11/Art_40_435_2025.pdf, and the waist is over a hanging shirt. */
const LIFE = { arm: [0.159, 0.255], forearm: [0.149, 0.207], wrist: [0.085, 0.112], waist: [0.42, 0.59], seat: [0.50, 0.60], thigh: [0.283, 0.435], calf: [0.188, 0.265], ankle: [0.113, 0.151], head: [0.115, 0.140] } as const;

test('every man measures like a man, part by part', () => {
  const l = manifest.lods[0], faces = new Uint16Array(bin, l.index, l.triangles * 3), bone = (n: string) => manifest.bones.indexOf(n) * 3;
  const shapes = manifest.builds.map((b) => {
    const p = new Int16Array(bin, b.lods[0].position, l.vertices * 3), at = (n: string, k: number) => b.rest[bone(n) + k], along = (a: string, c: string, k: number, t: number) => at(a, k) + (at(c, k) - at(a, k)) * t;
    const cut = (names: string[], axis: 0 | 1, where: number, left = axis === 0) => {
      const found: Spot[] = [], v = (i: number, k: number) => (p[i * 3 + k] / 32767) * 2.2;
      for (const { first, count } of l.parts.filter((q) => names.includes(q.name))) for (let f = first * 3; f < (first + count) * 3; f++) {
        const i = faces[f], j = faces[f % 3 === 2 ? f - 2 : f + 1], a = v(i, axis) - where, c = v(j, axis) - where;
        if (a * c >= 0) continue;
        const q = [0, 1, 2].map((k) => v(i, k) + ((v(j, k) - v(i, k)) * a) / (a - c));
        if (!left || q[0] > 0.01) found.push(axis ? [q[0], q[2]] : [q[1], q[2]]);
      }
      return tape(found) / (b.height * 100);
    };
    return {
      arm: cut(['skin'], 0, along('upperArmL', 'foreArmL', 0, 0.62)), forearm: cut(['skin'], 0, along('foreArmL', 'handL', 0, 0.3)), wrist: cut(['skin'], 0, at('handL', 0) - 0.012),
      waist: Math.min(...[0, 0.25, 0.5, 0.75, 1].map((t) => cut(['jersey'], 1, along('spine1', 'spine2', 1, t)))), seat: cut(['shorts'], 1, at('thighL', 1) - 0.02),
      thigh: cut(['tightsL'], 1, along('thighL', 'calfL', 1, 0.42), true), calf: cut(['skin'], 1, along('calfL', 'footL', 1, 0.3), true), ankle: cut(['skin', 'sockL'], 1, along('calfL', 'footL', 1, 0.86), true),
      head: (b.height - at('head', 1) + 0.03) / b.height,
    };
  });
  shapes.forEach((s, i) => { for (const k of Object.keys(LIFE) as (keyof typeof LIFE)[]) assert.ok(s[k] >= LIFE[k][0] && s[k] <= LIFE[k][1], `${ROSTER[i].id} ${k} ${s[k].toFixed(3)}, a man has ${LIFE[k].join(' to ')}`); });
  const spread = (k: keyof typeof LIFE) => Math.max(...shapes.map((s, i) => s[k] * ROSTER[i].height)) / Math.min(...shapes.map((s, i) => s[k] * ROSTER[i].height));
  assert.ok((['arm', 'waist', 'thigh'] as const).every((k) => spread(k) > 1.2), 'the squad is of different shapes');
});

test('meshes keep to their budgets with normalised weights and usable frames', () => {
  manifest.builds.forEach((b, who) => ([0, 1] as const).forEach((level) => {
    const { geometry: g, triangles, morphCount } = readLod(bin, manifest, who, level), vertices = g.getAttribute('position').count;
    assert.ok(triangles <= [29500, 7000][level], `${b.name} ${level}: ${triangles}`);
    assert.ok(morphCount < vertices);
    const joints = g.getAttribute('aJoint').array, weights = g.getAttribute('aWeight').array, index = g.index!.array;
    const normal = g.getAttribute('normal').array, tangent = g.getAttribute('aTangent').array;
    for (let v = 0; v < vertices; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += weights[v * 4 + k];
        assert.ok(joints[v * 4 + k] < PALETTE);
      }
      assert.equal(sum, 255);
      assert.ok(Math.hypot(normal[v * 4], normal[v * 4 + 1], normal[v * 4 + 2]) > 100, `${b.name} ${level} normal ${v}`);
      assert.ok(Math.hypot(tangent[v * 4], tangent[v * 4 + 1], tangent[v * 4 + 2]) > 60, `${b.name} ${level} tangent ${v}`);
    }
    for (const i of index) assert.ok(i < vertices);
  }));
});

test('everything fits in nine megabytes', () => {
  const size = readdirSync(dir).reduce((s, f) => s + statSync(new URL(f, dir)).size, 0);
  assert.ok(size < 9e6, `${size}`);
});

test('the bind pose leaves every bone where it is', () => {
  const out = solve(bind(manifest.builds[0].rest));
  for (let i = 0; i < BONE_COUNT * 12; i++) assert.ok(Math.abs(out[i] - (i % 12 % 5 === 0 ? 1 : 0)) < 1e-5, `${i}: ${out[i]}`);
});

test('rolling the hand turns the forearm twist bone and leaves the elbow alone', () => {
  const pose = bind(manifest.builds[0].rest), at = (n: string): number => manifest.bones.indexOf(n);
  pose.rot.set([Math.SQRT1_2, 0, 0, Math.SQRT1_2], at('handL') * 4);
  const out = solve(pose);
  assert.ok(Math.abs(out[at('foreTwistL') * 12 + 5]) < 1e-5);
  assert.ok(Math.abs(out[at('foreArmL') * 12 + 5] - 1) < 1e-5);
});

test('no muscle collapses, balloons or turns inside out wherever an arm or leg goes', () => {
  const turn = (x: number, y: number, z: number) => { const a = Math.hypot(x, y, z) || 1, k = Math.sin(a / 2) / a; return [x * k, y * k, z * k, Math.cos(a / 2)]; };
  for (const [limb, ways] of [['upperArm', [[0, 0, -1.3], [0, 0, 1.2], [0, -1.5, 0], [0, 0.7, -0.9], [0, -0.8, 0.8]]], ['thigh', [[-1.9, 0, 0], [0.5, 0, 0], [0, 0, 0.8], [-1.4, 0, 0.6]]]] as const) for (const [x, y, z] of ways) for (let who = 0; who < manifest.builds.length; who++) {
    const pose = bind(manifest.builds[who].rest);
    pose.rot.set(turn(x, y, z), manifest.bones.indexOf(`${limb}L`) * 4);
    pose.rot.set(turn(x, -y, -z), manifest.bones.indexOf(`${limb}R`) * 4);
    const out = solve(pose, who);
    for (let b = BONE_COUNT; b < PALETTE; b++) {
      const m = out.subarray(b * 12, b * 12 + 12), volume = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);
      assert.ok(volume > 0.3 && volume < 2.5, `${manifest.bones[b]} is ${volume.toFixed(2)} times its size with ${limb} at ${[x, y, z].join()}`);
    }
  }
});

test('secondary motion stays finite and bounded through teleports and stopped time', () => {
  const { rest } = manifest.builds[0], pose = bind(rest), life = new Life(3);
  const view = { act: 'move', raider: true, stamina: 0.2, intent: 0, charge: 0, dirX: 0, dirZ: 0 } as PlayerView;
  for (let i = 0; i < 400; i++) {
    const jump = i % 90 === 0 ? 8 : 0.09;
    for (let k = 0; k < pose.world.length; k += 3) pose.world[k] += jump;
    life.step(pose, view, i % 7 === 0 ? 0 : 1 / 60);
    for (const v of [life.hair.at, life.hem.at]) assert.ok(v.length() < 2.1, `${i}`);
    for (const f of life.face) assert.ok(f >= -0.6 && f <= 1.01);
  }
  assert.ok(life.sweat > 0.5);
});

test('eyes stay open enough to read, with the pupil clear of both lids, whatever he does and however his head tips', () => {
  const acts = ['celebrate', 'dejected', 'move', 'ready', 'bench', 'struggle', 'burst', 'strike', 'blown'] as const, rot = new Float32Array(BONE_COUNT * 4);
  for (const { rest, blink } of manifest.builds) for (const temper of ['locked', 'serious', 'loose', 'joker'] as const) for (const act of acts) for (const tip of [-0.7, 0, 0.5]) {
    const pose = bind(rest), life = new Life(3, 0.04, temper, blink);
    rot.set(pose.rot);
    rot.set([Math.sin(tip / 2), 0, 0, Math.cos(tip / 2)], manifest.bones.indexOf('head') * 4);
    pose.rot.set(rot);
    solve(pose);
    life.gazing = true;
    life.target.set(3, 1, 4);
    for (let i = 0; i < 90; i++) {
      life.step(pose, { act, raider: false, stamina: 0.6, intent: 0, charge: 0, dirX: 0, dirZ: 1 } as PlayerView, 1 / 30);
      if (i < 20 || life.closing) continue;
      const { x: low, y: high } = life.slit, y = Math.sin(life.gaze.y), where = `${act} ${temper} ${tip}`;
      assert.ok((high - low) * 13 > (act === 'dejected' ? 4.4 : 5), `${where}: ${((high - low) * 13).toFixed(1)} mm open`);
      assert.ok(y - low > 0.1 && high - y > 0.1, `${where}: pupil at ${y.toFixed(2)} between ${low.toFixed(2)} and ${high.toFixed(2)}`);
      assert.ok(life.face[0] >= -0.6 && life.face[0] <= 1);
    }
  }
});
