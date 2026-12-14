import test from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_BUDGET, TIERS, pickTier, makeGovernor, stepGovernor } from '../raid/src/budget.js';

const PHONE_CSS = { w: 844, h: 390 };
const run = (g, ms, n) => { const out = []; for (let i = 0; i < n; i++) { const c = stepGovernor(g, ms); if (c) out.push(c); } return out; };

test('phone tiers fit the phone pixel budget at their top resolution', () => {
  for (const t of ['low', 'mid']) {
    const mp = (PHONE_CSS.w * TIERS[t].maxDpr * PHONE_CSS.h * TIERS[t].maxDpr) / 1e6;
    assert.ok(mp <= PHONE_BUDGET.megapixels, `${t}: ${mp.toFixed(2)} MP`);
  }
});

test('touch devices never get the desktop tier unless asked', () => {
  assert.equal(pickTier({ touch: true, cores: 8, memoryGB: 8 }), 'mid');
  assert.equal(pickTier({ touch: true, cores: 4, memoryGB: 2 }), 'low');
  assert.equal(pickTier({ touch: false }), 'high');
  assert.equal(pickTier({ touch: true, override: 'high' }), 'high');
  assert.equal(pickTier({ touch: true, override: 'nonsense', cores: 8, memoryGB: 8 }), 'mid');
});

test('governor lowers resolution when frames run long, then drops shadows at the floor', () => {
  const g = makeGovernor('mid', 3);
  assert.equal(g.dpr, TIERS.mid.maxDpr);
  run(g, 1000 / 60, 120);
  const changes = run(g, 40, 400);
  assert.ok(changes.some((c) => c.dpr), 'resolution dropped');
  assert.equal(g.dpr, TIERS.mid.minDpr);
  assert.ok(changes.some((c) => c.shadows === false), 'shadows dropped once resolution hit the floor');
});

test('governor raises resolution again with headroom, never above the tier cap', () => {
  const g = makeGovernor('mid', 3); g.dpr = TIERS.mid.minDpr;
  run(g, 1000 / 60, 2000);
  assert.equal(g.dpr, TIERS.mid.maxDpr);
});

test('governor learns a 120 Hz display and treats 60 fps there as slow', () => {
  const g = makeGovernor('mid', 3);
  run(g, 1000 / 120, 600);
  assert.ok(g.refreshMs < 9.5, `refresh ${g.refreshMs}`);
  const changes = run(g, 1000 / 60, 200);
  assert.ok(changes.some((c) => c.dpr), '60 fps on a 120 Hz screen lowers resolution');
});

test('governor ignores stalls such as a backgrounded tab', () => {
  const g = makeGovernor('mid', 3);
  assert.equal(stepGovernor(g, 5000), null);
  assert.equal(g.dpr, TIERS.mid.maxDpr);
});
