import test from 'node:test';
import assert from 'node:assert/strict';
import { kelvinToRgb, sunDirection, azElFromVector, lightingDefaults, sanitize, applyPreset, PRESETS, shadowSizeFor, fitShadowBox } from '../workbench/src/engine/lighting_model.js';
import { TIERS } from '../raid/src/budget.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const arena = { venue: 'tv', sky: '#bfd4ff', ground: '#20242e', hemi: 1.0, sun: 2.2, court: { halfL: 6.5, halfW: 5, lobby: 1 } };

test('kelvinToRgb matches known black-body colours', () => {
  const [r, g, b] = kelvinToRgb(6500);
  near(r, 1, 0.01, '6500 r'); near(g, 0.996, 0.02, '6500 g'); near(b, 0.98, 0.03, '6500 b');
  const o = kelvinToRgb(2000); // Helland: 255, 137, 14
  near(o[0], 1, 1e-9, '2000 r'); near(o[1], 137 / 255, 0.02, '2000 g'); near(o[2], 14 / 255, 0.03, '2000 b');
  const blue = kelvinToRgb(12000); assert.ok(blue[2] === 1 && blue[0] < 0.8, 'cool light is blue');
  const candle = kelvinToRgb(1000); assert.ok(candle[2] === 0 && candle[0] === 1);
  for (const k of [-5, 0, NaN, 1e9]) for (const c of kelvinToRgb(k)) assert.ok(c >= 0 && c <= 1);
});

test('warmer light always has less blue', () => {
  let prev = -1;
  for (let k = 1500; k <= 12000; k += 500) { const b = kelvinToRgb(k)[2]; assert.ok(b >= prev, `${k} K`); prev = b; }
});

test('sunDirection is a unit vector and round-trips through azElFromVector', () => {
  const up = sunDirection(0, 90); near(up[1], 1, 1e-9, 'zenith');
  const z = sunDirection(0, 0); near(z[2], 1, 1e-9, 'az 0 is +Z');
  const x = sunDirection(90, 0); near(x[0], 1, 1e-9, 'az 90 is +X');
  for (const [a, e] of [[0, 10], [123, 45], [300, 80]]) {
    const d = sunDirection(a, e); near(Math.hypot(...d), 1, 1e-9, 'unit');
    const back = azElFromVector(...d); near(back.az, a, 0.11, 'az'); near(back.el, e, 0.11, 'el');
  }
});

test('defaults reproduce the arena and studio lights', () => {
  const L = lightingDefaults(arena);
  assert.equal(L.sky.sky, '#bfd4ff'); assert.equal(L.sky.intensity, 1); assert.equal(L.sun.intensity, 2.2);
  assert.ok(L.rim.intensity > 0, 'TV arena keeps its blue rim');
  const d = sunDirection(L.sun.az, L.sun.el), want = [-4, 12, 6], n = Math.hypot(...want);
  for (let i = 0; i < 3; i++) near(d[i], want[i] / n, 0.01, 'sun matches arena.js position');
  assert.equal(lightingDefaults({ ...arena, venue: 'gym' }).rim.intensity, 0);
  const S = lightingDefaults(null); assert.equal(S.sun.intensity, 2.2); assert.equal(S.sky.sky, '#dfe8ff');
  assert.deepEqual(sanitize(L, L), L, 'defaults are already clean');
});

test('sanitize clamps junk and keeps good values', () => {
  const s = sanitize({ sun: { az: -90, el: 200, intensity: -3, kelvin: 'hot', tint: 'red' }, sky: { sky: '#ABCDEF' }, ibl: { mode: 'hdr', intensity: 99 }, shadows: { on: 1, size: 3000, bias: 1 }, probe: { sh: [1, 2, 3] } });
  assert.equal(s.sun.az, 270); assert.equal(s.sun.el, 89); assert.equal(s.sun.intensity, 0); assert.equal(s.sun.kelvin, 6500); assert.equal(s.sun.tint, '#ffffff');
  assert.equal(s.sky.sky, '#abcdef'); assert.equal(s.ibl.mode, 'none'); assert.equal(s.ibl.intensity, 3);
  assert.equal(s.shadows.on, true); assert.equal(s.shadows.size, 2048); assert.equal(s.shadows.bias, 0.01);
  assert.equal(s.probe.sh, null, 'a probe needs all 27 coefficients');
  const sh = Array.from({ length: 27 }, (_, i) => i / 10);
  assert.deepEqual(sanitize({ probe: { sh } }).probe.sh, sh);
  assert.doesNotThrow(() => sanitize(null)); assert.doesNotThrow(() => sanitize('x'));
});

test('presets set several fields and keep the baked probe', () => {
  const sh = Array(27).fill(0.5);
  for (const k of Object.keys(PRESETS)) {
    const L = applyPreset({ probe: { sh } }, k, lightingDefaults(arena));
    assert.deepEqual(L.probe.sh, sh, k);
    assert.equal(L.sun.kelvin, PRESETS[k].look.sun.kelvin, k);
    assert.deepEqual(sanitize(L), L, `${k} is in range`);
  }
  assert.ok(applyPreset({}, 'golden').sun.el < 20 && applyPreset({}, 'golden').sun.kelvin < 3500);
  assert.ok(applyPreset({}, 'overcast').shadows.radius > applyPreset({}, 'noon').shadows.radius, 'overcast shadows are softer');
});

test('shadow map size never beats the tier; low tier means blob shadows only', () => {
  const L = sanitize({ shadows: { on: true, size: 4096 } });
  assert.equal(shadowSizeFor(L, TIERS.low.shadowMap), 0);
  assert.equal(shadowSizeFor(L, TIERS.mid.shadowMap), 1024);
  assert.equal(shadowSizeFor(L, TIERS.high.shadowMap), 2048);
  assert.equal(shadowSizeFor(sanitize({ shadows: { on: false } }), 2048), 0);
});

test('fitted shadow box covers the court from any sun angle', () => {
  for (const [a, e] of [[30, 60], [250, 12], [0, 89]]) {
    const d = sunDirection(a, e), b = fitShadowBox(d, 7.5, 6, 2.5, 30);
    assert.ok(b.left < b.right && b.bottom < b.top && b.near > 0 && b.far > b.near);
    near(b.left + b.right, 0, 1e-6, 'centred on the court (left/right)');
    const area = (b.right - b.left) * (b.top - b.bottom);
    assert.ok(area < 2.6 * 15 * 12 / Math.sin(e * Math.PI / 180) + 40, 'not wastefully large');
  }
  const top = fitShadowBox(sunDirection(0, 89), 7.5, 6, 2.5, 30);
  near(top.right - top.left, 15, 0.5, 'overhead sun sees the court length');
});
