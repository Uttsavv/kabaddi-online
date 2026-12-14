import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  sampleCamera, activeCut, sampleShot, warpTime, unwarpTime, rateAt, sampleActor, clipLen, clipTime,
  applyMotion, validate, defaultSequences, normalizeSequence, exportSequence, hermite, XFADE,
} from '../workbench/src/engine/sequencer.js';

const META = JSON.parse(fs.readFileSync(new URL('../workbench/src/clipmeta.json', import.meta.url)));
const ROOT = JSON.parse(fs.readFileSync(new URL('../studio/clips/kabaddi_moves_rootmotion.json', import.meta.url)));
const BASE = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
const NAMES = new Set([...Object.keys(META), ...BASE]);
const dur = (n) => META[n]?.dur ?? 2;
const near = (a, b, e = 1e-6, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} vs ${b}`);
const nearV = (a, b, e = 1e-6) => a.forEach((v, i) => near(v, b[i], e));

const cam = { name: 'A', keys: [
  { t: 0, pos: [0, 1, 0], target: [0, 0, 0], fov: 40 },
  { t: 1, pos: [2, 1, 0], target: [1, 0, 0], fov: 30 },
  { t: 3, pos: [2, 3, 4], target: [1, 1, 1], fov: 20 },
] };

test('camera passes through every key and holds outside them', () => {
  for (const k of cam.keys) { const s = sampleCamera(cam, k.t); nearV(s.pos, k.pos); nearV(s.target, k.target); near(s.fov, k.fov); }
  nearV(sampleCamera(cam, -1).pos, cam.keys[0].pos);
  nearV(sampleCamera(cam, 9).pos, cam.keys[2].pos);
  assert.equal(sampleCamera({ keys: [] }, 0), null);
  nearV(sampleCamera({ keys: [cam.keys[1]] }, 5).pos, cam.keys[1].pos);
});

test('camera fov is linear and position is smooth across keys', () => {
  near(sampleCamera(cam, 0.5).fov, 35);
  near(sampleCamera(cam, 2).fov, 25);
  // velocity is continuous at the middle key (no kink in the dolly)
  const e = 1e-4, v = (t) => sampleCamera(cam, t + e).pos.map((x, i) => (x - sampleCamera(cam, t - e).pos[i]) / (2 * e));
  const left = v(1 - 1e-3), right = v(1 + 1e-3);
  left.forEach((x, i) => near(x, right[i], 0.02));
  // eases in and out at the ends
  const v0 = v(0.001); v0.forEach((x) => near(x, 0, 0.02));
});

test('hermite on two keys is an ease between them and stays in range', () => {
  const K = [{ t: 0, p: [0] }, { t: 2, p: [10] }];
  near(hermite(K, 1, (k) => k.p)[0], 5);
  for (let t = 0; t <= 2; t += 0.1) { const x = hermite(K, t, (k) => k.p)[0]; assert.ok(x >= -1e-9 && x <= 10 + 1e-9); }
});

test('active cut follows cut times and resolves names', () => {
  const seq = { cameras: [{ name: 'Wide', keys: [] }, { name: 'Low', keys: [] }], cuts: [{ t: 0, cam: 0 }, { t: 2, cam: 'Low' }, { t: 4, cam: 0 }] };
  assert.equal(activeCut(seq, 1).cam, 0);
  assert.equal(activeCut(seq, 2).cam, 1);
  assert.equal(activeCut(seq, 3.9).cam, 1);
  assert.equal(activeCut(seq, 5).cam, 0);
  assert.equal(activeCut(seq, -1).cam, 0);
  assert.deepEqual(activeCut({ cameras: [{}], cuts: [] }, 1), { i: -1, cam: 0 });
  assert.equal(activeCut({ cameras: [], cuts: [] }, 1).cam, -1);
});

test('time warp: identity without keys, slow inside the warp, inverse round-trips', () => {
  assert.equal(warpTime({}, 3), 3);
  const seq = { timeWarp: [{ t: 1, rate: 1 }, { t: 2, rate: 0.25 }, { t: 4, rate: 0.25 }, { t: 5, rate: 1 }] };
  near(warpTime(seq, 1), 1);
  near(warpTime(seq, 2), 1 + 0.625);
  near(warpTime(seq, 4), 1.625 + 0.5);
  near(warpTime(seq, 5), 2.125 + 0.625);
  near(warpTime(seq, 7), 2.75 + 2);
  near(rateAt(seq, 3), 0.25);
  near(rateAt(seq, 1.5), 0.625);
  let prev = -Infinity;
  for (let t = 0; t < 8; t += 0.05) { const s = warpTime(seq, t); assert.ok(s > prev); prev = s; near(unwarpTime(seq, s), t, 1e-6); }
  // held constant rate before the first key
  const slow = { timeWarp: [{ t: 3, rate: 0.5 }] };
  near(warpTime(slow, 2), 1); near(warpTime(slow, 5), 2.5);
});

test('clip timing honours in, out, speed and loop', () => {
  const c = { clip: 'KB_raid_toe_touch__raider', start: 1, speed: 2, in: 0.2, out: 1.2 };
  near(clipLen(c, dur), 0.5);
  near(clipTime(c, 1, dur), 0.2);
  near(clipTime(c, 1.25, dur), 0.7);
  near(clipTime(c, 9, dur), 1.2 - 1e-4);
  near(clipTime(c, 0, dur), 0.2);
  const l = { clip: 'KB_idle_def_ready', start: 0, speed: 1, in: 0, out: 1, loop: true };
  near(clipTime(l, 2.5, dur), 0.5);
});

test('actor crossfades between clips with weights that sum to 1', () => {
  const a = { path: [{ t: 0, x: 1, z: 2, yaw: 90 }], clips: [{ clip: 'KB_idle_raider_prowl', start: 0, speed: 1 }, { clip: 'KB_raid_toe_touch__raider', start: 1, speed: 1 }] };
  const o = { dur };
  const s0 = sampleActor(a, 0.5, o);
  assert.equal(s0.entries.length, 1); assert.equal(s0.entries[0].clip, 'KB_idle_raider_prowl'); near(s0.x, 1); near(s0.z, 2); near(s0.yaw, 90);
  const s1 = sampleActor(a, 1 + XFADE / 2, o);
  assert.equal(s1.entries.length, 2);
  assert.equal(s1.entries[0].clip, 'KB_raid_toe_touch__raider');
  near(s1.entries[0].w + s1.entries[1].w, 1);
  near(s1.entries[0].w, 0.5);
  const s2 = sampleActor(a, 1.5, o);
  assert.deepEqual(s2.entries.map((e) => e.clip), ['KB_raid_toe_touch__raider']);
  near(s2.entries[0].time, 0.5);
  assert.deepEqual(sampleActor({ clips: [], path: [] }, 1, o), { entries: [], x: 0, z: 0, yaw: 0 });
});

test('actor path interpolates position and yaw', () => {
  const a = { clips: [], path: [{ t: 0, x: 0, z: 0, yaw: 0 }, { t: 2, x: 4, z: -2, yaw: 90 }] };
  const s = sampleActor(a, 1, { dur });
  near(s.x, 2); near(s.z, -1); near(s.yaw, 45);
});

test('root motion carries over between clips with no jump', () => {
  const rm = (clip, t) => {
    const M = ROOT[clip]?.motion; if (!M) return null;
    let i = 0; while (i < M.length - 2 && M[i + 1][0] <= t) i++;
    const A = M[i], B = M[i + 1] || A, u = B[0] > A[0] ? Math.min(1, Math.max(0, (t - A[0]) / (B[0] - A[0]))) : 0;
    return [1, 2, 3].map((j) => A[j] + (B[j] - A[j]) * u);
  };
  const a = { path: [{ t: 0, x: 0, z: 0, yaw: 180 }], clips: [{ clip: 'KB_def_thigh_dive__defender', start: 0, speed: 1 }, { clip: 'KB_cel_super_tackle__defender_3', start: 2.6, speed: 1 }] };
  const o = { dur, rootMotion: rm };
  const end = sampleActor(a, 2.6 - 1e-3, o), next = sampleActor(a, 2.6 + 1e-3, o), after = sampleActor(a, 2.6 + XFADE + 0.01, o);
  near(end.x, next.x, 0.01); near(end.z, next.z, 0.01);
  near(end.z, -1.55, 0.02, 'dived forward along -z');
  assert.ok(after.z < end.z && after.z > end.z - 0.6, 'celebration runs on from where the dive ended');
  // applyMotion: forward at yaw 90 is +x, side is +z
  const p = applyMotion({ x: 0, z: 0, yaw: 90 }, [0.5, 1, 10]);
  near(p.x, 1); near(p.z, 0.5); near(p.yaw, 100);
});

test('default replays are valid and only use clips that exist', () => {
  const D = defaultSequences();
  assert.deepEqual(Object.keys(D).map((k) => D[k].name), ['Toe touch replay', 'Super tackle replay']);
  for (const s of Object.values(D)) {
    assert.deepEqual(validate(s, NAMES), [], s.name);
    assert.ok(s.timeWarp.some((k) => k.rate < 0.5), 'has slow motion');
    assert.ok(s.cuts.length >= 2, 'cuts between cameras');
    for (let t = 0; t <= s.duration; t += 0.25) { const sh = sampleShot(s, t); assert.ok(sh && sh.pos.every(Number.isFinite)); }
  }
  assert.equal(D.super_tackle_replay.actors.filter((a) => a.kit.team === 1).length, 3, 'three defenders');
  const toe = D.toe_touch_replay;
  assert.equal(toe.timeWarp.find((k) => k.rate === 0.35)?.rate, 0.35);
  assert.equal(activeCut(toe, 0.5).cam, 0); assert.equal(activeCut(toe, 3).cam, 1);
  // slot overrides flow into the default clips
  const custom = defaultSequences({ raider_toe_touch: { clip: 'KB_raid_hand_touch__raider' } });
  assert.ok(custom.toe_touch_replay.actors[0].clips.some((c) => c.clip === 'KB_raid_hand_touch__raider'));
});

test('validate reports broken references', () => {
  const s = normalizeSequence({ duration: 0, cameras: [{ name: 'X', keys: [] }], cuts: [{ t: 0, cam: 4 }], actors: [{ name: 'R', clips: [{ clip: 'nope', start: 0, speed: 0 }] }], timeWarp: [{ t: 0, rate: 0 }], events: [{ t: 9, name: 'late' }] });
  const v = validate(s, NAMES).join('\n');
  for (const w of ['Duration', 'X has no keys', 'does not exist', '"nope" is not loaded', 'speed above 0', 'rate above 0', 'outside']) assert.ok(v.includes(w), w);
  assert.ok(validate({ duration: 1, fps: 30, cameras: [] }, NAMES).some((x) => x.includes('at least one camera')));
});

test('normalize fills defaults and sorts; export rounds and round-trips', () => {
  const s = normalizeSequence({ cuts: [{ t: 2, cam: 0 }, { t: 1, cam: 0 }] });
  assert.equal(s.fps, 30); assert.deepEqual(s.cuts.map((c) => c.t), [1, 2]);
  const j = JSON.parse(exportSequence({ a: 1.23456789, b: [0.1 + 0.2] }));
  assert.deepEqual(j, { a: 1.235, b: [0.3] });
  assert.match(exportSequence({ pos: [1, -2.5, 3] }), /"pos": \[1, -2\.5, 3\]/);
  const d = defaultSequences().toe_touch_replay;
  assert.deepEqual(validate(JSON.parse(exportSequence(d)), NAMES), []);
});
