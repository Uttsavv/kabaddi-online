import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_POST, PRESETS, TIER_POLICY, normalizePost, basePost, planPasses, fullscreenCount, gradeColor, gradeIsIdentity, bakeLut, lutToStrip, toCube, parseCube } from '../workbench/src/engine/post_lib.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('old and partial data fill in defaults', () => {
  assert.deepEqual(normalizePost(undefined), normalizePost({}));
  const p = normalizePost({ tone: 'agx', grade: { saturation: 0.5, lift: [0.1] }, aa: 'bogus', exposure: NaN });
  assert.equal(p.tone, 'agx'); assert.equal(p.grade.saturation, 0.5); assert.equal(p.grade.contrast, 1);
  assert.deepEqual(p.grade.lift, [0.1, 0, 0]); assert.equal(p.aa, DEFAULT_POST.aa); assert.equal(p.exposure, 1);
  assert.equal(normalizePost({ tone: 'filmic' }).tone, DEFAULT_POST.tone);
});

test('customising starts from what renders today: nothing to compose', () => {
  for (const tier of ['low', 'mid', 'high']) for (const tone of ['aces', 'none']) {
    const plan = planPasses(basePost(tone), tier);
    assert.equal(plan.composer, false, `${tier}/${tone}`); assert.equal(plan.cssVignette, 0);
  }
  assert.equal(planPasses(null, 'high').composer, false);
});

test('identity grade bakes an identity LUT', () => {
  const n = 16, lut = bakeLut(DEFAULT_POST.grade, n);
  assert.equal(lut.length, n * n * n * 3);
  assert.ok(gradeIsIdentity(DEFAULT_POST.grade));
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { near(lut[i++], r / (n - 1)); near(lut[i++], g / (n - 1)); near(lut[i++], b / (n - 1)); }
});

test('saturation 0 gives grey; contrast pivots on mid grey; warm temperature lifts red over blue', () => {
  const g = (o) => normalizePost({ grade: o }).grade;
  const lut = bakeLut({ saturation: 0 }, 8);
  for (let i = 0; i < lut.length; i += 3) { near(lut[i], lut[i + 1], 1e-6); near(lut[i + 1], lut[i + 2], 1e-6); }
  const mid = gradeColor([0.5, 0.5, 0.5], g({ contrast: 1.6 }));
  mid.forEach((v) => near(v, 0.5));
  const dark = gradeColor([0.2, 0.2, 0.2], g({ contrast: 1.6 }))[0]; assert.ok(dark < 0.2);
  const w = gradeColor([0.5, 0.5, 0.5], g({ temperature: 0.5 })); assert.ok(w[0] > w[2]);
  const t = gradeColor([0.5, 0.5, 0.5], g({ tint: 0.5 })); assert.ok(t[1] < t[0]);
  for (const v of bakeLut(PRESETS.cinematic.post.grade, 8)) assert.ok(v >= 0 && v <= 1);
});

test('vibrance boosts dull colours more than saturated ones', () => {
  const g = normalizePost({ grade: { vibrance: 0.8 } }).grade;
  const spread = (c) => Math.max(...c) - Math.min(...c);
  const dull = [0.5, 0.45, 0.4], vivid = [0.9, 0.1, 0.1];
  const gainDull = spread(gradeColor(dull, g)) / spread(dull), gainVivid = spread(gradeColor(vivid, g)) / spread(vivid);
  assert.ok(gainDull > gainVivid, `${gainDull} vs ${gainVivid}`);
});

test('strip texture puts blue in tiles across, green down', () => {
  const n = 4, lut = bakeLut({}, n), px = lutToStrip(lut, n), w = n * n;
  assert.equal(px.length, w * n * 4);
  const at = (r, g, b) => { const d = (g * w + b * n + r) * 4; return [px[d], px[d + 1], px[d + 2]]; };
  assert.deepEqual(at(3, 0, 0), [255, 0, 0]); assert.deepEqual(at(0, 3, 0), [0, 255, 0]); assert.deepEqual(at(0, 0, 3), [0, 0, 255]);
});

test('.cube export is valid Adobe text and round-trips', () => {
  const n = 8, lut = bakeLut(PRESETS.cinematic.post.grade, n), txt = toCube(lut, n, 'Cinematic "x"');
  const lines = txt.trim().split('\n');
  assert.match(lines[0], /^TITLE "Cinematic 'x'"$/);
  assert.equal(lines[1], 'LUT_3D_SIZE 8');
  assert.equal(lines.length, 4 + n * n * n);
  assert.match(lines[4], /^\d\.\d{6} \d\.\d{6} \d\.\d{6}$/);
  const back = parseCube(txt); assert.equal(back.size, n); assert.equal(back.data.length, lut.length);
  for (let i = 0; i < lut.length; i++) near(back.data[i], lut[i], 1e-6);
  const id = toCube(bakeLut({}, 2), 2).trim().split('\n').slice(4);
  assert.deepEqual(id, ['0.000000 0.000000 0.000000', '1.000000 0.000000 0.000000', '0.000000 1.000000 0.000000', '1.000000 1.000000 0.000000', '0.000000 0.000000 1.000000', '1.000000 0.000000 1.000000', '0.000000 1.000000 1.000000', '1.000000 1.000000 1.000000']);
});

test('tier policy: low never composes, mid stays within one full-screen pass, high gets everything', () => {
  const all = normalizePost({ grade: { saturation: 1.3 }, vignette: 0.4, grain: 0.2, bloom: { on: true }, ao: { on: true }, ssr: { on: true }, aa: 'smaa' });
  const low = planPasses(all, 'low');
  assert.equal(low.composer, false); assert.deepEqual(low.passes, []); assert.equal(low.cssVignette, 0.4);
  const mid = planPasses(all, 'mid');
  assert.ok(mid.composer); assert.ok(fullscreenCount(mid) <= 1); assert.deepEqual(mid.passes, ['render', 'grade', 'fxaa']);
  const high = planPasses(all, 'high');
  assert.deepEqual(high.passes, ['ssr', 'ao', 'bloom', 'grade', 'smaa']);
  for (const p of Object.values(PRESETS)) assert.ok(fullscreenCount(planPasses(p.post, 'mid')) <= 1);
  for (const t of Object.values(TIER_POLICY)) assert.ok(t.aa.includes('none'));
  assert.equal(TIER_POLICY.low.composer, false); assert.equal(TIER_POLICY.mid.bloom, false);
  assert.deepEqual(planPasses(normalizePost({ aa: 'fxaa' }), 'mid').passes, ['render', 'grade', 'fxaa']);
  assert.deepEqual(planPasses(normalizePost({ aa: 'none' }), 'high', { compare: true }).passes, ['render', 'grade']);
  assert.equal(planPasses(normalizePost({ bloom: { on: true } }), 'mid').composer, false);
});

test('presets are complete settings with distinct looks', () => {
  assert.deepEqual(Object.keys(PRESETS), ['broadcast', 'anime', 'cinematic', 'neutral']);
  for (const p of Object.values(PRESETS)) assert.deepEqual(normalizePost(p.post), p.post);
  assert.ok(PRESETS.anime.post.grade.saturation > PRESETS.broadcast.post.grade.saturation);
  assert.ok(PRESETS.cinematic.post.vignette > 0);
  const c = PRESETS.cinematic.post.grade; assert.ok(c.lift[2] > c.lift[0] && c.gain[0] > c.gain[2], 'teal shadows, orange highlights');
});
