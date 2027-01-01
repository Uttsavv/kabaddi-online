import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve: (specifier, context, next) => next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context) });
const { audit } = await import('../tools/motion/view/audit.ts');
const { percentile } = await import('../tools/motion/view/gauge.ts');

/** Moves too short for the matches in motion.test.ts to judge. */
const real = await audit(Array.from({ length: 18 }, (_, i) => i + 1));

test('real raids: nobody has a hunched back in a feint', () => {
  const list = real.round['feint']!, bent = percentile(list, 0.99);
  assert.ok(list.length > 200 && bent < 18, `${bent.toFixed(1)} degrees in ${list.length} pictures`);
});

for (const act of ['stagger', 'whiff']) test(`real raids: arms do not tremble in a ${act}`, () => {
  const list = real.tremble[act]!, share = list.reduce((a, x) => a + x, 0) / list.length;
  assert.ok(list.length > 2000 && share < 0.01, `${(share * 100).toFixed(2)}% of ${list.length} pictures`);
});
