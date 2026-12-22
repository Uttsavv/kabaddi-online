import * as THREE from 'three';
import type { Act, PlayerView, Quality, Side } from '../../../src/contract.ts';
import { Athlete, athleteGlobals, loadAthletes, ROSTER } from '../../../src/athlete/index.ts';
import { startMatch } from './match.ts';
import { emptyPose, player, setPose, STANCES } from './poses.ts';

interface Figure {
  build: number;
  team?: Side;
  stance: string;
  x?: number;
  z?: number;
  yaw?: number;
  lift?: number;
  act?: Act;
  view?: Partial<PlayerView>;
}
interface Shot {
  figures: Figure[];
  eye: [number, number, number];
  at: [number, number, number];
  fov: number;
  width: number;
  height: number;
  quality?: Quality;
  settle?: number;
  flash?: number;
  ink?: number;
  stats?: boolean;
  dim?: number;
  /** Even light, to judge likeness rather than mood. */
  studio?: boolean;
  /** Sets the five expressions by hand. */
  face?: number[];
}

THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */`
vec3 CustomToneMapping(vec3 x) {
  x *= 0.82;
  float peak = max(max(x.r, x.g), max(x.b, 1e-4));
  vec3 a = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  float m = (peak * (2.51 * peak + 0.03)) / (peak * (2.43 * peak + 0.59) + 0.14);
  vec3 c = clamp(mix(a, mix(x / peak, vec3(1.0), 0.92 * smoothstep(1.6, 9.0, peak)) * m, 0.72), 0.0, 1.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c * vec3(0.90, 0.98, 1.12), c * vec3(1.05, 1.0, 0.94), smoothstep(0.05, 0.6, l));
  c = mix(vec3(l), c, 1.14);
  return c * c * (3.0 - 2.0 * c) * 0.42 + c * 0.58;
}`);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.CustomToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.style.margin = '0';
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0.018, 0.021, 0.03);

const box = new THREE.Scene();
const panel = (w: number, h: number, c: THREE.Color, x: number, y: number, z: number): void => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
  m.position.set(x, y, z);
  m.lookAt(0, 1, 0);
  box.add(m);
};
box.background = new THREE.Color(0.05, 0.055, 0.075);
panel(9, 3, new THREE.Color(9, 8.4, 7.5), 0, 9, 3);
panel(3, 5, new THREE.Color(2.2, 3.2, 5), 9, 4, -5);
panel(3, 5, new THREE.Color(5, 2.6, 1.2), -9, 4, -5);
panel(30, 30, new THREE.Color(0.13, 0.07, 0.045), 0, -1.5, 0.01);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(box, 0.02).texture;
scene.environmentIntensity = 0.42;
const key = new THREE.DirectionalLight(0xfff0dc, 3.1), warm = new THREE.DirectionalLight(0xffb27a, 1), cool = new THREE.DirectionalLight(0x7ab4ff, 1.5);
key.position.set(-4.4, 10.4, 5.2);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.012;
warm.position.set(-7, 5.5, -6);
cool.position.set(8, 6, -7);
const fill = new THREE.HemisphereLight(0xffffff, 0xb09a90, 0.18);
scene.add(key, key.target, warm, cool, fill);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.1, 0.045, 0.028), roughness: 0.62 }));
floor.receiveShadow = true;
scene.add(floor);

const kits = new Map<Quality, ReturnType<typeof loadAthletes>>();
let shown: Athlete[] = [];

async function shoot(shot: Shot): Promise<unknown> {
  const q = shot.quality ?? 'high';
  if (!kits.has(q)) kits.set(q, loadAthletes('/assets/athletes', q));
  const kit = await kits.get(q)!;
  for (const a of shown) { scene.remove(a.object); a.dispose(); }
  renderer.setSize(shot.width, shot.height, true);
  const camera = new THREE.PerspectiveCamera(shot.fov, shot.width / shot.height, 0.05, 80);
  camera.position.set(...shot.eye);
  camera.lookAt(...shot.at);
  camera.updateMatrixWorld();
  const span = Math.max(1.6, ...shot.figures.map((f) => Math.hypot(f.x ?? 0, f.z ?? 0) + 1.3));
  Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 30 });
  key.shadow.camera.updateProjectionMatrix();
  scene.environmentIntensity = shot.studio ? 1.5 : 0.42;
  fill.intensity = shot.studio ? 1.6 : 0.18;
  athleteGlobals.uFlashAll.value.w = shot.flash ?? 0;
  athleteGlobals.uInk.value = shot.ink ?? 0;
  shown = shot.figures.map((f, i) => {
    const a = new Athlete(kit, { ...ROSTER[f.build], team: f.team ?? ROSTER[f.build].team });
    const pose = emptyPose();
    setPose(pose, a.skeleton, STANCES[f.stance], f.x ?? 0, f.z ?? 0, f.yaw ?? 0, f.lift ?? 0);
    const view = player(i, f.team ?? ROSTER[f.build].team, f.act ?? 'ready', f.view);
    const n = Math.round((shot.settle ?? 0.6) * 30);
    for (let k = 0; k < n; k++) a.apply(pose, view, 1 / 30, camera);
    if (shot.face) a.life.face.set(shot.face);
    scene.add(a.object);
    return a;
  });
  renderer.info.autoReset = false;
  renderer.info.reset();
  renderer.render(scene, camera);
  renderer.getContext().finish();
  return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, error: renderer.getContext().getError() };
}
Object.assign(window, { shoot, startMatch });
document.title = 'ready';
