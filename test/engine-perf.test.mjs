import test from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_BUDGET, TIERS, makeGovernor, stepGovernor } from '../raid/src/budget.js';
import { PHONE_VIEW, level, ema, megapixels, fmtCount, initialTier, tierPlan, letterbox, budgetRows } from '../workbench/src/engine/perf_budget.js';

test('level grades a number against its budget', () => {
  assert.equal(level(60, 120), 'ok');
  assert.equal(level(90, 120), 'ok');
  assert.equal(level(100, 120), 'warn');
  assert.equal(level(120, 120), 'warn');
  assert.equal(level(121, 120), 'bad');
  assert.equal(level(NaN, 120), 'ok');
  assert.equal(level(5, 0), 'ok');
});

test('ema starts at the first sample and moves toward new ones', () => {
  assert.equal(ema(null, 16), 16);
  assert.equal(ema(10, 20, 0.5), 15);
  assert.equal(ema(10, NaN), 10);
  let v = null;
  for (let i = 0; i < 200; i++) v = ema(v, 33.3);
  assert.ok(Math.abs(v - 33.3) < 1e-9);
});

test('the phone preview at mid tier fits the pixel budget, high would not', () => {
  assert.ok(megapixels(PHONE_VIEW.w, PHONE_VIEW.h, TIERS.mid.maxDpr) <= PHONE_BUDGET.megapixels);
  assert.ok(megapixels(PHONE_VIEW.w, PHONE_VIEW.h, TIERS.high.maxDpr) > PHONE_BUDGET.megapixels);
  assert.equal(level(megapixels(PHONE_VIEW.w, PHONE_VIEW.h, 1.5), PHONE_BUDGET.megapixels), 'warn');
});

test('fmtCount keeps HUD numbers short', () => {
  assert.equal(fmtCount(87), '87');
  assert.equal(fmtCount(1234), '1.2k');
  assert.equal(fmtCount(300000), '300k');
  assert.equal(fmtCount(2_500_000), '2.5M');
  assert.equal(fmtCount(undefined), 'n/a');
});

test('initial tier: URL beats saved choice beats device guess', () => {
  assert.equal(initialTier({ url: 'low', saved: 'high', touch: false }), 'low');
  assert.equal(initialTier({ url: 'junk', saved: 'mid', touch: false }), 'mid');
  assert.equal(initialTier({ url: null, saved: null, touch: false }), 'high');
  assert.equal(initialTier({ url: null, saved: 'nope', touch: true, cores: 8, memoryGB: 8 }), 'mid');
  assert.equal(initialTier({ touch: true, cores: 4, memoryGB: 2 }), 'low');
});

test('tierPlan caps the pixel ratio and switches shadows per tier', () => {
  assert.deepEqual(
    [tierPlan('low', 3).dpr, tierPlan('mid', 3).dpr, tierPlan('high', 3).dpr, tierPlan('high', 1).dpr],
    [1, 1.5, 2, 1]);
  assert.equal(tierPlan('low', 2).shadows, false);
  assert.equal(tierPlan('mid', 2).shadows, true);
  assert.equal(tierPlan('high', 2).shadowMapSize, 2048);
  assert.equal(tierPlan('bogus', 2).tier, 'high');
  const p = tierPlan('mid', 1, { govDpr: 1.2, phoneScale: 2 });
  assert.equal(p.dpr, 1.2);
  assert.ok(Math.abs(p.pixelRatio - 2.4) < 1e-9);
});

test('phone scale makes the preview buffer the phone pixel count at any letterbox size', () => {
  for (const [vw, vh] of [[1000, 700], [390, 330], [1800, 500]]) {
    const b = letterbox(vw, vh);
    const { pixelRatio } = tierPlan('mid', 1, { govDpr: 1.5, phoneScale: PHONE_VIEW.w / b.width });
    assert.ok(Math.abs(b.width * pixelRatio - PHONE_VIEW.w * 1.5) < 1e-6);
  }
});

test('letterbox fits the phone aspect inside the viewport, centred', () => {
  const aspect = PHONE_VIEW.w / PHONE_VIEW.h;
  for (const [vw, vh] of [[1000, 800], [390, 380], [1800, 400], [844, 390]]) {
    const b = letterbox(vw, vh);
    assert.ok(b.width <= vw && b.height <= vh, `${vw}x${vh}`);
    assert.ok(Math.abs(b.width / b.height - aspect) < 0.02, `${vw}x${vh}: ${b.width}x${b.height}`);
    assert.ok(b.width === vw || b.height === vh || b.width === vw - 1 || b.height === vh - 1);
    assert.ok(Math.abs(b.left * 2 + b.width - vw) <= 1 && Math.abs(b.top * 2 + b.height - vh) <= 1);
  }
});

test('budget rows use PHONE_BUDGET and clamp the bar', () => {
  const rows = budgetRows({ calls: 240, triangles: 150_000, mp: 0.7 });
  assert.deepEqual(rows.map((r) => r.label), ['Calls', 'Tris', 'MPix']);
  assert.deepEqual(rows.map((r) => r.budget), [PHONE_BUDGET.drawCalls, PHONE_BUDGET.triangles, PHONE_BUDGET.megapixels]);
  assert.deepEqual(rows.map((r) => r.level), ['bad', 'ok', 'warn']);
  assert.equal(rows[0].fill, 1);
  assert.equal(rows[1].fill, 0.5);
});

test('the preview governor drops resolution under load, as in the game', () => {
  const g = makeGovernor('mid', 3);
  assert.equal(g.dpr, 1.5);
  let ch = null;
  for (let i = 0; i < 200 && !ch; i++) ch = stepGovernor(g, 40);
  assert.ok(ch && ch.dpr < 1.5);
});
