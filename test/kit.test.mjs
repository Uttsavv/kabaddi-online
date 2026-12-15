// The kit is layered like real clothes: skin never shows through cloth, and the shirt tucked into
// the shorts never shows through them, in any frame of any clip, on any modular body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT } from '../tools/check-assets.mjs';
import { parse } from './lib/glb.mjs';
import { auditClips } from '../tools/kit-layers.mjs';

const files = Object.entries(CONTRACT.files);
const extra = (await Promise.all(files.filter(([, k]) => k !== 'body').map(([f]) => parse(f)))).flatMap((g) => g.animations);

for (const [body] of files.filter(([, k]) => k === 'body')) {
  const g = await parse(body);
  if (!g.scene.getObjectByName('Body')) continue; // one-piece bodies have no layers
  test(`no layer of ${body} shows through the cloth over it`, () => {
    const { covered, report } = auditClips(g, [...g.animations, ...extra]);
    assert.ok(covered > 50, `only ${covered} vertices found under cloth: the check has nothing to check`);
    assert.deepEqual(report.map((x) => `${x.clip} @${x.t.toFixed(2)}s: ${x.n} verts, up to ${x.mm.toFixed(1)} mm (${x.parts.join(', ')})`), []);
  });
}
