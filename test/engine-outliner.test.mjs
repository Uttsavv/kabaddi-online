import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { kindOf, triCount, flattenTree, capsuleBetween, courtLines, displayName } from '../workbench/src/engine/outliner_model.js';

function rig() {
  const scene = new THREE.Scene(); scene.name = 'Scene';
  const athlete = new THREE.Group(); athlete.name = 'Raider · Pawan'; scene.add(athlete);
  const root = new THREE.Bone(); root.name = 'root'; const pelvis = new THREE.Bone(); pelvis.name = 'pelvis'; root.add(pelvis); athlete.add(root);
  const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1)); body.name = 'Body'; athlete.add(body);
  const prop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1)); scene.add(prop);
  scene.add(new THREE.DirectionalLight());
  return { scene, athlete, body, prop, pelvis };
}

test('kindOf names every badge', () => {
  assert.equal(kindOf(new THREE.Mesh()), 'Mesh');
  assert.equal(kindOf(new THREE.SkinnedMesh()), 'Skinned');
  assert.equal(kindOf(new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 2)), 'Mesh');
  assert.equal(kindOf(new THREE.HemisphereLight()), 'Light');
  assert.equal(kindOf(new THREE.Group()), 'Group');
  assert.equal(kindOf(new THREE.Object3D()), 'Group');
  assert.equal(kindOf(new THREE.PerspectiveCamera()), 'Camera');
  assert.equal(kindOf(new THREE.GridHelper(2, 2)), 'Helper');
  assert.equal(kindOf(new THREE.BoxHelper(new THREE.Mesh(new THREE.BoxGeometry()))), 'Helper');
  assert.equal(kindOf(new THREE.Bone()), 'Bone');
});

test('triCount handles indexed, non-indexed, draw range and empty geometry', () => {
  assert.equal(triCount(new THREE.BoxGeometry(1, 1, 1)), 12);
  assert.equal(triCount(new THREE.BoxGeometry(1, 1, 1).toNonIndexed()), 12);
  const g = new THREE.BoxGeometry(1, 1, 1); g.setDrawRange(0, 9); assert.equal(triCount(g), 3);
  assert.equal(triCount(new THREE.BufferGeometry()), 0);
  assert.equal(triCount(null), 0);
});

test('flattenTree skips bones by default and shows them on request', () => {
  const { scene } = rig();
  const names = flattenTree(scene).map((r) => r.name);
  assert.ok(!names.includes('root') && !names.includes('pelvis'));
  assert.deepEqual(names.slice(0, 3), ['Scene', 'Raider · Pawan', 'Body']);
  const withBones = flattenTree(scene, { showBones: true });
  const pel = withBones.find((r) => r.name === 'pelvis');
  assert.equal(pel.kind, 'Bone'); assert.equal(pel.depth, 3);
});

test('flattenTree depths, fallback names, subtree triangle sums and collapse', () => {
  const { scene, athlete } = rig();
  const rows = flattenTree(scene);
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by['Mesh 1'].tris, 2);
  assert.equal(by['DirectionalLight 2'].kind, 'Light');
  assert.equal(by['Raider · Pawan'].tris, 12);
  assert.equal(by.Scene.tris, 14);
  assert.equal(by.Body.depth, 2);
  assert.equal(by['Raider · Pawan'].kids, 1);
  const shut = flattenTree(scene, { isOpen: (o) => o !== athlete });
  assert.ok(!shut.some((r) => r.name === 'Body'));
  assert.ok(shut.some((r) => r.name === 'Raider · Pawan'));
});

test('flattenTree filter keeps ancestors of a match and ignores collapse', () => {
  const { scene, athlete } = rig();
  const rows = flattenTree(scene, { filter: 'body', isOpen: (o) => o !== athlete });
  assert.deepEqual(rows.map((r) => r.name), ['Scene', 'Raider · Pawan', 'Body']);
  assert.equal(flattenTree(scene, { filter: 'nothing here' }).length, 0);
  assert.equal(flattenTree(scene, { filter: 'pelvis' }).length, 0, 'bones stay hidden when not shown');
  assert.equal(flattenTree(scene, { filter: 'pelvis', showBones: true }).at(-1).name, 'pelvis');
});

test('flattenTree skip() hides editor helpers', () => {
  const { scene } = rig();
  const h = new THREE.Group(); h.name = 'editor'; h.userData.editorOnly = true; h.add(new THREE.Mesh(new THREE.BoxGeometry())); scene.add(h);
  const rows = flattenTree(scene, { skip: (o) => o.userData.editorOnly });
  assert.ok(!rows.some((r) => r.name === 'editor'));
  assert.equal(rows[0].tris, 14);
});

test('instanced meshes count every instance', () => {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 5);
  assert.equal(flattenTree(m)[0].tris, 60);
});

test('displayName falls back to type and index', () => {
  assert.equal(displayName(new THREE.Mesh(), 4), 'Mesh 4');
  const g = new THREE.Group(); g.name = 'Arena'; assert.equal(displayName(g, 1), 'Arena');
});

test('capsuleBetween spans the two points along +Y', () => {
  const a = new THREE.Vector3(1, 0, 0), b = new THREE.Vector3(1, 0, 2);
  const c = capsuleBetween(a, b, 0.1);
  assert.equal(c.length, 2); assert.equal(c.radius, 0.1);
  assert.ok(c.center.distanceTo(new THREE.Vector3(1, 0, 1)) < 1e-9);
  const tip = new THREE.Vector3(0, c.length / 2, 0).applyQuaternion(c.quaternion).add(c.center);
  assert.ok(tip.distanceTo(b) < 1e-6, 'top of the capsule lands on b');
  const z = capsuleBetween(a, a.clone(), 0.1);
  assert.equal(z.length, 0); assert.ok(z.quaternion.equals(new THREE.Quaternion()));
});

test('courtLines follow the arena court numbers', () => {
  const l = courtLines({ halfL: 6.5, halfW: 5, lobby: 1, baulk: 3.75, bonus: 4.75 });
  assert.equal(l.boundary.length, 4);
  assert.equal(l.lobby.length, 8);
  assert.deepEqual(l.baulk[1], [3.75, -5, 3.75, 5]);
  assert.deepEqual(l.bonus[0], [-4.75, -5, -4.75, 5]);
  assert.deepEqual(l.midline[0], [0, -6, 0, 6]);
  assert.equal(courtLines({ halfL: 6, halfW: 4, lobby: 0, baulk: 3, bonus: 4 }).lobby.length, 0);
});
