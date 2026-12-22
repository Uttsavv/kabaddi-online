// Fourteen dressed athletes from one roster body. Faces and builds are baked into each man's own vertices, and the joint
// correctives live in one shared texture that only samples the few shapes in use, so a full court stays cheap on a phone.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { courtKit, dressPlayer } from '../../../raid/src/courtKit.js';
import { correctiveRig, driveCorrectives } from '../../../raid/src/correctives.js';
import { updateFace } from '../../../raid/src/face.js';
import { Body } from './body.js';

const SHAPES = 12;
const PERSONAL = /^(Player|Blink)_/;

function bake(geometry, dict, index) {
  const g = new THREE.BufferGeometry();
  for (const n in geometry.attributes) g.setAttribute(n, geometry.attributes[n]);
  g.setIndex(geometry.index);
  const own = dict['Player_' + index];
  for (const n of ['position', 'normal']) {
    const base = geometry.attributes[n], add = geometry.morphAttributes[n]?.[own];
    if (!add) continue;
    const a = new Float32Array(base.count * 3);
    for (let i = 0; i < base.count; i++) {
      a[i * 3] = base.getX(i) + add.getX(i); a[i * 3 + 1] = base.getY(i) + add.getY(i); a[i * 3 + 2] = base.getZ(i) + add.getZ(i);
    }
    g.setAttribute(n, new THREE.BufferAttribute(a, 3));
  }
  return g;
}

/** Two layers per shape, place then normal, in half floats. */
function shapeTexture(geometry, names) {
  const n = geometry.attributes.position.count, w = 256, h = Math.ceil(n / w);
  const data = new Uint16Array(w * h * 4 * names.length * 2);
  names.forEach(([, at], k) => ['position', 'normal'].forEach((kind, j) => {
    const a = geometry.morphAttributes[kind]?.[at];
    if (!a) return;
    const o = (k * 2 + j) * w * h * 4;
    for (let i = 0; i < n; i++) {
      data[o + i * 4] = THREE.DataUtils.toHalfFloat(a.getX(i));
      data[o + i * 4 + 1] = THREE.DataUtils.toHalfFloat(a.getY(i));
      data[o + i * 4 + 2] = THREE.DataUtils.toHalfFloat(a.getZ(i));
    }
  }));
  const t = new THREE.DataArrayTexture(data, w, h, names.length * 2);
  t.type = THREE.HalfFloatType;
  t.needsUpdate = true;
  return t;
}
const SHAPE_HEAD = `uniform highp sampler2DArray uShapes; uniform vec2 uUse[${SHAPES}]; uniform int uCount;\n`;
const shape = (target, layer) => `
  for (int i = 0; i < ${SHAPES}; i++) { if (i >= uCount) break;
    ${target} += texelFetch(uShapes, ivec3(gl_VertexID % 256, gl_VertexID / 256, int(uUse[i].x) * 2 + ${layer}), 0).xyz * uUse[i].y; }`;
function morphable(material, uniforms) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (s) => {
    before?.call(material, s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = SHAPE_HEAD + s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>' + shape('objectNormal', 1))
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + shape('transformed', 0));
  };
  material.customProgramCacheKey = () => 'shaped' + material.type;
  return material;
}

export async function loadRoster(buffer) {
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  const body = scene.getObjectByName('SuperHero_Court');
  const names = Object.entries(body.morphTargetDictionary).filter(([n]) => !n.startsWith('Player_'));
  return { scene, names, shapes: shapeTexture(body.geometry, names), baked: new Map(), roster: body.userData.roster };
}

export class Athlete {
  constructor(asset, look) {
    const root = this.root = SkeletonUtils.clone(asset.scene);
    const profile = dressPlayer(root, look.name, look.face);
    const body = this.mesh = root.getObjectByName('SuperHero_Court');
    const tone = new THREE.Color().setHSL(0.068, 0.36, 0.36 + 0.3 * look.tone).multiplyScalar(1.9);
    const kit = courtKit(body, 'pro', { jersey: look.kit[0], shorts: look.kit[1], skin: tone }, look.num, look.name, profile);
    const index = profile.index;
    if (!asset.baked.has(index)) asset.baked.set(index, bake(body.geometry, body.morphTargetDictionary, index));
    body.geometry = asset.baked.get(index);
    this.use = { uShapes: { value: asset.shapes }, uUse: { value: Array.from({ length: SHAPES }, () => new THREE.Vector2()) }, uCount: { value: 0 } };
    body.material = morphable(kit, this.use);
    body.customDepthMaterial = morphable(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), this.use);
    body.morphTargetInfluences = body.morphTargetInfluences.slice();
    this.slots = asset.names.map(([n, at], k) => [k, at, PERSONAL.test(n) && n !== 'Blink_' + index]).filter((s) => !s[2]);
    this.flash = kit.userData.U.uFlash;
    this.eyes = root.getObjectByName('Eyes');
    this.groom = root.getObjectByName('Groom');
    this.shoes = root.getObjectByName('Shoes');
    root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    body.castShadow = true;
    this.face = profile.face;
    this.body = new Body(root, profile.height);
    this.fix = correctiveRig(root, this.body.rig.bones);
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 1.35);
  }
  /** Skips what nobody can see. `distance` is to the camera. */
  show(frustum, distance) {
    const b = this.body;
    this.sphere.center.set(b.x, b.y + 0.8, b.z);
    const seen = frustum.intersectsSphere(this.sphere);
    this.root.visible = seen;
    if (!seen) return false;
    this.eyes.visible = distance < 9;
    if (distance < 16) driveCorrectives(this.fix);
    const inf = this.mesh.morphTargetInfluences, use = this.use.uUse.value, most = distance < 7 ? SHAPES : 5;
    let n = 0;
    for (const [k, at] of this.slots) {
      const w = inf[at];
      if (w < 0.06 && w > -0.06) continue;
      if (n < most) use[n++].set(k, w);
      else { // keep the strongest
        let low = 0;
        for (let i = 1; i < n; i++) if (Math.abs(use[i].y) < Math.abs(use[low].y)) low = i;
        if (Math.abs(use[low].y) < Math.abs(w)) use[low].set(k, w);
      }
    }
    this.use.uCount.value = n;
    return true;
  }
  express(dt, o) { updateFace(this.face, dt, o); }
  dispose() {
    this.root.removeFromParent();
    this.mesh.material.dispose();
    this.shoes.material.dispose();
    this.eyes.material.dispose();
    this.mesh.skeleton.dispose();
  }
}
