// Every clip, played through the game's pose pipeline on the game's body, frame by frame
// (tools/pose-audit.mjs). Joints must stay in human range. Limbs inside the body, skin
// below the mat, players inside each other and snaps may not appear or get worse than
// the recorded ceiling; when a fix shrinks one, `node tools/pose-audit.mjs --write-baseline`
// lowers the ceiling to match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { audit, auditPairs, BASELINE, key } from '../tools/pose-audit.mjs';

const ceiling = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const { findings } = await audit();
const all = [...findings, ...await auditPairs()];
// metres for contacts, degrees for joints and snaps
const slack = (f) => (f.kind === 'pop' || f.kind === 'joint range' ? 1 : 0.005);

test('knees, elbows and every other joint stay in human range in every frame the game shows', () => {
  assert.deepEqual(findings.filter((f) => f.kind === 'joint range').map(key), []);
});

test('no clip passes a limb through a body, the mat or another player beyond its recorded ceiling', () => {
  const worse = all.filter((f) => !(key(f) in ceiling) || f.amount > ceiling[key(f)] + slack(f));
  assert.deepEqual(worse.map((f) => `${key(f)}: ${f.amount} at ${f.t}s (ceiling ${ceiling[key(f)] ?? 'none'})`), []);
});

test('the ceiling lists only what still happens, so it can only come down', () => {
  const now = new Set(all.map(key));
  assert.deepEqual(Object.keys(ceiling).filter((k) => !now.has(k)), [], 'fixed: run node tools/pose-audit.mjs --write-baseline');
});
