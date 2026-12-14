import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PRESETS, DEFAULTS, sanitize, resolve, programKey, costEstimate, gradientSteps, matcapPixels, defHash, freeId, libraryGroups, libraryPrograms, GRADIENT_WIDTH } from '../workbench/src/engine/materials_model.js';
import { makeMaterial, makeOutline } from '../workbench/src/engine/materials_factory.js';

test('sanitize fills defaults and clamps every range', () => {
  assert.deepEqual(sanitize(undefined), DEFAULTS);
  const s = sanitize({ model: 'glass', color: 'red', roughness: 9, metalness: -1, opacity: 0, toon: { steps: 12, softness: 3 }, rim: { power: 99, intensity: -2 }, outline: 1, emissiveIntensity: 'x' });
  assert.equal(s.model, 'pbr');
  assert.equal(s.color, DEFAULTS.color);
  assert.equal(s.roughness, 1);
  assert.equal(s.metalness, 0);
  assert.equal(s.opacity, 0.05);
  assert.equal(s.toon.steps, 5);
  assert.equal(s.toon.softness, 1);
  assert.equal(s.rim.power, 8);
  assert.equal(s.rim.intensity, 0);
  assert.equal(s.outline, 0.04);
  assert.equal(s.emissiveIntensity, 0);
  assert.equal(sanitize({ toon: { steps: 1 } }).toon.steps, 2);
});

test('sanitize does not mutate its input and is idempotent', () => {
  const src = { roughness: 4, rim: { on: 1 } }, copy = structuredClone(src);
  const s = sanitize(src);
  assert.deepEqual(src, copy);
  assert.deepEqual(sanitize(s), s);
});

test('every preset is a valid material and the list covers the brief', () => {
  const names = Object.values(PRESETS).map((p) => p.name);
  for (const n of ['Court mat (PBR)', 'Court mat (toon)', 'Skin (PBR)', 'Skin (toon)', 'Jersey fabric', 'Neon line (emissive)', 'Trophy metal', 'Mitti (clay ground)']) assert.ok(names.includes(n), n);
  for (const p of Object.values(PRESETS)) assert.equal(sanitize(p).name, p.name);
});

test('equal features share one program key; colours and amounts do not change it', () => {
  const a = { model: 'toon', color: '#ff0000', rim: { on: true, intensity: 0.4 } };
  const b = { model: 'toon', color: '#00ff00', rim: { on: true, intensity: 1.2, power: 6 }, toon: { steps: 5 } };
  assert.equal(programKey(a, 'mid'), programKey(b, 'mid'));
  assert.notEqual(programKey(a, 'mid'), programKey({ ...a, rim: { on: false } }, 'mid'));
  assert.notEqual(programKey(a, 'mid'), programKey({ ...a, opacity: 0.5 }, 'mid'));
});

test('phone tiers never get sheen or the physical shader', () => {
  const j = PRESETS['@jersey'];
  for (const t of ['low', 'mid']) { assert.equal(resolve(j, t).sheen, false); assert.equal(resolve(j, t).cls, 'MeshStandardMaterial'); }
  assert.equal(resolve(j, 'high').cls, 'MeshPhysicalMaterial');
  assert.equal(resolve(j, 'nonsense').cls, 'MeshPhysicalMaterial');
});

test('cost: toon with outline is two passes and one texture; sheen and transparency are not phone-safe', () => {
  const c = costEstimate(PRESETS['@skin_toon'], 'mid');
  assert.equal(c.programs, 2); assert.equal(c.drawsPerMesh, 2); assert.equal(c.textures, 1); assert.equal(c.phoneSafe, true);
  assert.equal(costEstimate(PRESETS['@jersey'], 'high').phoneSafe, false);
  assert.equal(costEstimate({ opacity: 0.5 }, 'low').phoneSafe, false);
  assert.equal(costEstimate(PRESETS['@neon'], 'low').alu, 1);
  assert.equal(costEstimate({ model: 'matcap' }, 'low').textures, 1);
});

test('library program count dedupes equal variants', () => {
  assert.equal(libraryPrograms([PRESETS['@court_pbr'], PRESETS['@mitti']], 'mid'), 1);
  assert.equal(libraryPrograms(Object.values(PRESETS), 'low') < libraryPrograms(Object.values(PRESETS), 'high'), true);
});

test('gradientSteps: N hard bands, monotonic, ends fully lit; softness blends edges', () => {
  for (let n = 2; n <= 5; n++) {
    const g = gradientSteps(n, 0);
    assert.equal(g.length, GRADIENT_WIDTH);
    assert.equal(new Set(g).size, n);
    assert.equal(g[g.length - 1], 255);
    for (let i = 1; i < g.length; i++) assert.ok(g[i] >= g[i - 1]);
  }
  const soft = gradientSteps(3, 1);
  assert.ok(new Set(soft).size > 3);
  for (let i = 1; i < soft.length; i++) assert.ok(soft[i] >= soft[i - 1]);
  assert.equal(new Set(gradientSteps(9, 0)).size, 5);
});

test('matcap pixels are RGBA and brighter on the lit side', () => {
  const p = matcapPixels(32, 0.5);
  assert.equal(p.length, 32 * 32 * 4);
  const at = (x, y) => p[((31 - y) * 32 + x) * 4];
  assert.ok(at(10, 10) > at(22, 22)); // y counts down from the top: upper-left is lit
});

test('ids and hashes are stable', () => {
  assert.equal(defHash({ color: '#FFFFFF' }, 'mid'), defHash({ color: '#ffffff' }, 'mid'));
  assert.notEqual(defHash({}, 'mid'), defHash({}, 'high'));
  assert.equal(freeId('Court mat (toon)', {}), 'court_mat_toon');
  assert.equal(freeId('Court mat (toon)', { court_mat_toon: {} }), 'court_mat_toon_2');
});

test('library groups by model with presets first', () => {
  const g = libraryGroups({ mine: { name: 'Mine', model: 'toon' } });
  const toon = g.find(([m]) => m === 'toon')[1];
  assert.equal(toon[toon.length - 1][0], 'mine');
  assert.ok(g.every(([, l]) => l.length > 0));
});

test('factory: class per model and tier, cache hits, shared program key', () => {
  assert.ok(makeMaterial(PRESETS['@court_toon'], 'low', THREE) instanceof THREE.MeshToonMaterial);
  assert.ok(makeMaterial(PRESETS['@neon'], 'low', THREE) instanceof THREE.MeshBasicMaterial);
  assert.ok(makeMaterial({ model: 'matcap' }, 'low', THREE) instanceof THREE.MeshMatcapMaterial);
  assert.equal(makeMaterial(PRESETS['@jersey'], 'mid', THREE).type, 'MeshStandardMaterial');
  assert.equal(makeMaterial(PRESETS['@jersey'], 'high', THREE).type, 'MeshPhysicalMaterial');
  const a = makeMaterial(PRESETS['@skin_toon'], 'mid', THREE);
  assert.equal(makeMaterial(structuredClone(PRESETS['@skin_toon']), 'mid', THREE), a);
  const b = makeMaterial({ ...PRESETS['@skin_toon'], color: '#223344' }, 'mid', THREE);
  assert.notEqual(a, b);
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
  assert.equal(a.gradientMap, b.gradientMap);
  assert.ok(makeOutline(PRESETS['@skin_toon'], 'mid', THREE));
  assert.equal(makeOutline(PRESETS['@court_pbr'], 'mid', THREE), null);
});

test('factory: rim and toon specular inject into the stock shaders', () => {
  const m = makeMaterial(PRESETS['@skin_toon'], 'high', THREE);
  const sh = { uniforms: {}, fragmentShader: THREE.ShaderLib.toon.fragmentShader, vertexShader: '' };
  m.onBeforeCompile(sh);
  assert.match(sh.fragmentShader, /kbRimColor \* kbRim/);
  assert.match(sh.fragmentShader, /#define RE_Direct RE_Direct_ToonSpec/);
  assert.ok(!sh.fragmentShader.includes('#include <lights_toon_pars_fragment>\n#include'));
  assert.equal(sh.uniforms.kbRimPower.value, 3);
});
