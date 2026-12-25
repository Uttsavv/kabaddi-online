import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Athlete as Now, loadAthletes as Load } from '../athlete/index.ts';
import type { ROSTER as Roster } from '../athlete/roster.ts';
import type { Act, PlayerView, RaidView } from '../contract.ts';
import { Body } from '../motion/body.ts';
import { J, JOINTS } from '../motion/db.ts';
import type { MotionDb } from '../motion/db.ts';
import { Choreographer, loadMotion } from '../motion/index.ts';
import { qexp, qmul } from '../motion/math.ts';
import { claims } from './ruler.ts';

interface Release { id: string; name: string; note: string; girdle: boolean }
interface Clip { name: string; frames: number; read(frame: number, rot: Float64Array, hips: Float64Array): void; face: Act; live?: true }
interface Module { Athlete: typeof Now; loadAthletes: typeof Load; ROSTER: typeof Roster }
interface Figure { release: Release; athlete: Now; body: Body; troupe: Choreographer; x: number; label: HTMLElement }

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const DEG = Math.PI / 180;
const FPS = 30;
const VIEWS = ['Kit', 'Grey', 'Shadow', 'Bones'] as const;
const JOINT_NAMES: readonly (readonly [string, number])[] = [
  ['Hips', J.hips], ['Lower back', J.spine1], ['Ribs', J.chest], ['Neck', J.neck], ['Head', J.head], ['Left shoulder', J.upperArmL], ['Left elbow', J.foreArmL], ['Left wrist', J.handL], ['Right shoulder', J.upperArmR], ['Right elbow', J.foreArmR], ['Right wrist', J.handR],
  ['Left hip', J.thighL], ['Left knee', J.calfL], ['Left ankle', J.footL], ['Right hip', J.thighR], ['Right knee', J.calfR], ['Right ankle', J.footR],
];
type Turns = Readonly<Partial<Record<keyof typeof J, readonly [number, number, number]>>>;
const STILLS: readonly (readonly [string, Turns, number])[] = [
  ['Stand', { spine1: [0, 0, 2], chest: [0, -4, 1], neck: [0, 6, 0], upperArmL: [6, -12, -78], upperArmR: [2, 6, 80], foreArmL: [0, -26, 0], foreArmR: [0, 16, 0], thighL: [0, 4, 4], thighR: [-7, -14, -7], calfR: [12, 0, 0], footL: [0, 6, -4], footR: [-5, -8, 7] }, 0.955],
  ['Arms out', {}, 0.96],
  ['Arms up', { upperArmL: [0, -10, 78], upperArmR: [0, 10, -78], foreArmL: [0, -10, 0], foreArmR: [0, 10, 0] }, 0.96],
  ['Reach', { upperArmL: [0, -88, -4], upperArmR: [0, 88, 4] }, 0.96],
  ['Arms back', { upperArmL: [0, 55, -62], upperArmR: [0, -55, 62], foreArmL: [0, -20, 0], foreArmR: [0, 20, 0] }, 0.96],
  ['Sprint, frozen', { hips: [14, 0, 0], chest: [0, 18, 0], thighL: [-78, 0, 0], calfL: [92, 0, 0], thighR: [16, 0, 0], calfR: [38, 0, 0], footR: [24, 0, 0], upperArmL: [0, 44, -58], foreArmL: [0, -92, 0], upperArmR: [0, 52, 60], foreArmR: [0, 95, 0] }, 0.93],
  ['Squat', { hips: [34, 0, 0], chest: [-14, 0, 0], neck: [-14, 0, 0], thighL: [-122, 26, 10], thighR: [-122, -26, -10], calfL: [116, 0, 0], calfR: [116, 0, 0], footL: [-28, 0, 0], footR: [-28, 0, 0], upperArmL: [0, -70, -26], upperArmR: [0, 70, 26], foreArmL: [0, -30, 0], foreArmR: [0, 30, 0] }, 0.48],
  ['Lunge', { hips: [18, 0, 0], thighL: [-92, 0, 6], calfL: [80, 0, 0], footL: [-6, 0, 0], thighR: [28, 0, -6], calfR: [26, 0, 0], footR: [-20, 0, 0], toeR: [-30, 0, 0], upperArmL: [0, -80, 0], upperArmR: [0, -20, 40], foreArmR: [0, 60, 0] }, 0.66],
];
const ACTS: readonly (readonly [string, Act])[] = [['Raid touch', 'strike'], ['Tackle', 'tackle'], ['Dodge', 'dodge'], ['Leap', 'leap'], ['Struggle', 'struggle'], ['Celebrate', 'celebrate']];

const LIVE: readonly (readonly [string, Act])[] = [['Himself, waiting', 'watch'], ['Himself, ready', 'ready'], ['On guard', 'move'], ['Himself, celebrating', 'celebrate']];

const state = { man: 0, view: 0, clip: 0, frame: 0, speed: 1, playing: true, all: true, joint: 5 };
const extra = new Float64Array(JOINTS * 3);
const modules = new Map<string, Promise<{ module: Module; kit: Awaited<ReturnType<typeof Load>> }>>();
const look = { value: 0 };
let releases: Release[] = [];
let shown = new Set<string>();
let clips: Clip[] = [];
let figures: Figure[] = [];
let db: MotionDb;
let turn = 0;

const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('stage'), antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 0.1, 60), orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.minDistance = 0.6;
orbit.maxDistance = 16;
const key = new THREE.DirectionalLight(0xfff0dc, 3), bones = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffc53d, depthTest: false, transparent: true }));

function hall(): void {
  const box = new THREE.Scene(), panel = (w: number, h: number, c: THREE.Color, x: number, y: number, z: number): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 1, 0);
    box.add(m);
  };
  box.background = new THREE.Color(0.09, 0.1, 0.13);
  panel(9, 3, new THREE.Color(9, 8.4, 7.5), 0, 9, 3);
  panel(3, 5, new THREE.Color(2.6, 3.4, 5), 9, 4, -5);
  panel(3, 5, new THREE.Color(5, 3, 1.8), -9, 4, -5);
  scene.background = new THREE.Color(0x3a4150);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(box, 0.02).texture;
  scene.environmentIntensity = 0.7;
  const rim = new THREE.DirectionalLight(0x9cc8ff, 1.4), floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a4150, roughness: 0.9 }));
  key.position.set(-3.5, 7.5, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 1, far: 20 });
  rim.position.set(6, 5, -6);
  floor.receiveShadow = true;
  bones.renderOrder = 9;
  bones.frustumCulled = false;
  const grid = new THREE.GridHelper(12, 12, 0x5a6478, 0x4a5264);
  grid.position.y = 0.002;
  scene.add(key, key.target, rim, new THREE.HemisphereLight(0xdfe8ff, 0x5a4a40, 0.5), floor, grid, bones);
}

/** Grey and shadow looks, laid over whatever shader a version was built with. */
function dress(material: THREE.Material, version: string): void {
  const before = material.onBeforeCompile.bind(material), id = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${id()}-${version}`;
  material.onBeforeCompile = (s, r) => {
    before(s, r);
    s.uniforms.uLook = look;
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uLook;\nvoid main() {')
      .replace('#include <lights_physical_fragment>', 'if (uLook > 0.5) { diffuseColor.rgb = vec3(0.4); roughnessFactor = 0.62; }\n#include <lights_physical_fragment>')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (uLook > 1.5 && uLook < 2.5) gl_FragColor.rgb = vec3(0.01);');
  };
  material.needsUpdate = true;
}

const open = (r: Release): Promise<{ module: Module; kit: Awaited<ReturnType<typeof Load>> }> => {
  const had = modules.get(r.id) ?? (async () => {
    const at = `versions/${r.id}/`, module = await import(new URL(`${at}athlete.js`, document.baseURI).href) as Module;
    return { module, kit: await module.loadAthletes(`${at}athletes`, matchMedia('(pointer: coarse)').matches ? 'medium' : 'high') };
  })();
  modules.set(r.id, had);
  return had;
};

async function cast(): Promise<void> {
  const mine = ++turn, list = releases.filter((r) => shown.has(r.id)), loaded = await Promise.all(list.map(open));
  if (mine !== turn) return;
  for (const f of figures) { scene.remove(f.athlete.object); f.athlete.dispose(); f.label.remove(); }
  const gap = 1.25;
  figures = list.map((release, i) => {
    const { module, kit } = loaded[i], id = loaded[loaded.length - 1].module.ROSTER[state.man].id, spec = module.ROSTER.find((p) => p.id === id) ?? module.ROSTER[state.man], athlete = new module.Athlete(kit, spec), label = document.createElement('span');
    dress(athlete.object.material as THREE.Material, release.id);
    athlete.object.customDepthMaterial!.customProgramCacheKey = () => `depth-${release.id}`;
    scene.add(athlete.object);
    label.textContent = release.name;
    $('labels').append(label);
    return { release, athlete, body: new Body(db, athlete.skeleton), troupe: new Choreographer(db, [{ ...athlete.skeleton, temper: spec.temper }, athlete.skeleton], state.man), x: (i - (list.length - 1) / 2) * gap, label };
  });
  frameUp();
  measure();
}

const rot = new Float64Array(JOINTS * 4), next = new Float64Array(JOINTS * 4), hips = new Float64Array(3), hipsNext = new Float64Array(3), q = new Float64Array(4);
const HANDS = [{ curl: 0.45, spread: 0.04, thumb: 0.3 }, { curl: 0.45, spread: 0.04, thumb: 0.3 }] as const;

/** The game's own acting, one man at a time. */
function act(face: Act, dt: number): void {
  time += dt;
  for (const { athlete, troupe, x } of figures) {
    const guarding = face === 'move', man: PlayerView = { ...PLAYER, act: face, actTime: time, x, intent: guarding ? 1 : 0 };
    const raider: PlayerView = { ...PLAYER, id: 1, side: 1, raider: true, act: 'move', x, z: 2.4, yaw: -Math.PI / 2, onMat: guarding };
    const [p] = troupe.update({ ...RAID, phase: guarding ? 'raid' : 'over', time, players: [man, raider] }, dt);
    athlete.apply(p, face === 'watch' ? { ...man, act: 'bench' } : man, Math.max(dt, 1e-4), camera);
  }
}
let time = 0;

function pose(dt: number): void {
  const c = clips[state.clip], f = Math.floor(state.frame), u = state.frame - f;
  if (c.live) { act(c.face, dt); return; }
  c.read(f, rot, hips);
  c.read(Math.min(c.frames - 1, f + 1), next, hipsNext);
  for (let j = 0; j < JOINTS; j++) {
    let d = 0, n = 0;
    for (let k = 0; k < 4; k++) d += rot[j * 4 + k] * next[j * 4 + k];
    for (let k = 0; k < 4; k++) n += (rot[j * 4 + k] = rot[j * 4 + k] * (1 - u) + next[j * 4 + k] * (d < 0 ? -u : u)) ** 2;
    for (let k = 0; k < 4; k++) rot[j * 4 + k] /= Math.sqrt(n);
    if (extra[j * 3] || extra[j * 3 + 1] || extra[j * 3 + 2]) { qexp(q, 0, extra[j * 3] * DEG, extra[j * 3 + 1] * DEG, extra[j * 3 + 2] * DEG); qmul(rot, j * 4, rot, j * 4, q, 0); }
  }
  const lines: number[] = [];
  for (const { athlete, body, release, x } of figures) {
    const at = (k: 0 | 2): number => (hips[k] * (1 - u) + hipsNext[k] * u) * body.legScale;
    body.fk(rot, x + at(0) * (figures.length > 1 ? 0.35 : 1), body.hipHeight(hips[1] * (1 - u) + hipsNext[1] * u), at(2) * (figures.length > 1 ? 0.35 : 1));
    body.write(HANDS, 0, release.girdle);
    athlete.apply(body.pose, { ...PLAYER, act: c.face }, Math.max(dt, 1e-4), camera);
    if (state.view === 3) for (const [a, b] of LINKS) lines.push(...body.p.subarray(a * 3, a * 3 + 3), ...body.p.subarray(b * 3, b * 3 + 3));
  }
  bones.visible = state.view === 3;
  if (bones.visible) bones.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
}
const LINKS: readonly (readonly [number, number])[] = [
  [J.hips, J.spine1], [J.spine1, J.spine2], [J.spine2, J.chest], [J.chest, J.neck], [J.neck, J.head],
  ...[0, 4].flatMap((s) => [[J.chest, J.clavL + s], [J.clavL + s, J.upperArmL + s], [J.upperArmL + s, J.foreArmL + s], [J.foreArmL + s, J.handL + s], [J.hips, J.thighL + s], [J.thighL + s, J.calfL + s], [J.calfL + s, J.footL + s], [J.footL + s, J.toeL + s]] as const),
];
const PLAYER: PlayerView = { id: 0, side: 0, slot: 0, raider: false, human: false, onMat: true, touched: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: Math.PI / 2, act: 'ready', actTime: 1, actSpan: 0, actHit: 0, dirX: 0, dirZ: 1, target: -1, limb: 'handR', tackle: 'ankle', stamina: 1, aura: 0, awake: false, intent: 0, charge: 0 };

const RAID: RaidView = { tick: 0, time: 0, flow: 1, phase: 'over', raidingSide: 0, breath: 1, meter: 0, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false, tags: 0, chain: 0, struggle: 0, zone: 0, opening: 0, broke: 0, still: false, low: 0, score: [0, 0], players: [] };

function frameUp(angle = 0.35, height = 1.15): void {
  const wide = Math.max(1.5, (figures.length - 1) * 1.25 + 1.5), high = 2.35, t = Math.tan((camera.fov * DEG) / 2), d = Math.max(high / (2 * t), wide / (2 * t * camera.aspect)) * 1.02;
  orbit.target.set(0, 0.95, 0);
  camera.position.set(Math.sin(angle) * d, height, Math.cos(angle) * d);
  orbit.update();
}

function measure(): void {
  const list = $('ruler');
  list.replaceChildren();
  for (const c of claims(figures.map((f) => f.athlete.skeleton))) {
    const row = document.createElement('tr'), cell = (text: string, bad = false): void => { const d = document.createElement('td'); d.textContent = text; if (bad) d.className = 'off'; row.append(d); };
    cell(c.name);
    for (const v of c.values) cell(v.toFixed(1), v < c.low || v > c.high);
    cell(`${c.low} to ${c.high}`);
    list.append(row);
  }
  const head = $('rulerHead');
  head.replaceChildren(...['Share of height, %', ...figures.map((f) => f.release.name), 'Real men'].map((t) => { const e = document.createElement('th'); e.textContent = t; return e; }));
}

function chips(id: string, names: readonly string[], on: (i: number) => boolean, pick: (i: number) => void): void {
  const box = $(id);
  box.replaceChildren(...names.map((n, i) => {
    const b = document.createElement('button');
    b.textContent = n;
    b.setAttribute('aria-pressed', String(on(i)));
    b.onclick = () => { pick(i); chips(id, names, on, pick); };
    return b;
  }));
}

function sliders(): void {
  const j = JOINT_NAMES[state.joint][1];
  ['Bend', 'Turn', 'Tilt'].forEach((n, k) => { const e = $<HTMLInputElement>(`turn${k}`); e.value = String(extra[j * 3 + k]); e.title = n; });
}

function wire(): void {
  chips('players', modulesRoster.map((p) => `${p.number} ${p.full.split(' ')[0]}`), (i) => i === state.man, (i) => { state.man = i; void cast(); });
  chips('moves', clips.map((c) => c.name), (i) => i === state.clip, (i) => { state.clip = i; state.frame = 0; state.playing = true; });
  chips('views', VIEWS, (i) => i === state.view, (i) => { state.view = i; look.value = i === 3 ? 1 : i; for (const f of figures) { const m = f.athlete.object.material as THREE.Material; m.transparent = i === 3; m.opacity = i === 3 ? 0.55 : 1; m.needsUpdate = true; } });
  chips('versions', releases.map((r) => r.name), (i) => shown.has(releases[i].id), (i) => { const { id } = releases[i]; if (shown.has(id) && shown.size > 1) shown.delete(id); else shown.add(id); void cast(); });
  chips('angles', ['Front', 'Side', 'Back', 'Above', 'Low'], () => false, (i) => frameUp([0, Math.PI / 2, Math.PI, 0.5, 0.4][i], [1.1, 1.1, 1.1, 4.2, 0.35][i]));
  chips('joints', JOINT_NAMES.map(([n]) => n), (i) => i === state.joint, (i) => { state.joint = i; sliders(); });
  for (let k = 0; k < 3; k++) $(`turn${k}`).addEventListener('input', (e) => { extra[JOINT_NAMES[state.joint][1] * 3 + k] = Number((e.target as HTMLInputElement).value); });
  $('straight').onclick = () => { extra.fill(0); sliders(); };
  $('play').onclick = () => { state.playing = !state.playing; };
  $('scrub').addEventListener('input', (e) => { state.playing = false; state.frame = Number((e.target as HTMLInputElement).value) * (clips[state.clip].frames - 1); });
  $('speed').addEventListener('change', (e) => { state.speed = Number((e.target as HTMLSelectElement).value); });
  document.querySelectorAll<HTMLElement>('nav button').forEach((b) => { b.onclick = () => { document.body.dataset.panel = b.dataset.panel; document.querySelectorAll('nav button').forEach((o) => o.setAttribute('aria-pressed', String(o === b))); }; });
}
let modulesRoster: typeof Roster = [];

function repertoire(bin: ArrayBuffer, index: { clips: { name: string; frames: number; at: number }[] }): Clip[] {
  const wide = 3 + JOINTS * 4;
  return [
    ...LIVE.map(([name, face]): Clip => ({ name, face, frames: 600, live: true, read: () => {} })),
    ...index.clips.map(({ name, frames, at }): Clip => {
      const a = new Int16Array(bin, at, frames * wide), [x, y, z, w] = Array.from(a.subarray(3, 7), (v) => v / 32767);
      const yaw = -Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), c = Math.cos(yaw), s = Math.sin(yaw), ahead = new Float64Array(4);
      qexp(ahead, 0, 0, yaw, 0);
      return { name, frames, face: 'ready', read(f, r, h) { for (let k = 0; k < 3; k++) h[k] = a[f * wide + k] / 4000; for (let k = 0; k < JOINTS * 4; k++) r[k] = a[f * wide + 3 + k] / 32767; qmul(r, 0, ahead, 0, r, 0); [h[0], h[2]] = [h[0] * c + h[2] * s, h[2] * c - h[0] * s]; } };
    }),
    ...STILLS.map(([name, turns, y]): Clip => ({ name, frames: 1, face: 'ready', read(_, r, h) {
      h[0] = 0; h[1] = y; h[2] = 0;
      for (let j = 0; j < JOINTS; j++) for (let k = 0; k < 4; k++) r[j * 4 + k] = k === 3 ? 1 : 0;
      for (const [n, [x, yy, z]] of Object.entries(turns)) {
        const o = J[n as keyof typeof J] * 4;
        qexp(r, o, 0, yy * DEG, 0); qexp(q, 0, x * DEG, 0, 0); qmul(r, o, r, o, q, 0); qexp(q, 0, 0, 0, z * DEG); qmul(r, o, r, o, q, 0);
      }
    } })),
    ...ACTS.flatMap(([name, act]): Clip[] => {
      const c = db.byAct.get(act)?.[0];
      return c ? [{ name, frames: c.n, face: act, read(f, r, h) { const at = c.at + Math.min(c.n - 1, f); for (let k = 0; k < 3; k++) h[k] = db.hips[at * 3 + k]; for (let k = 0; k < JOINTS * 4; k++) r[k] = db.rot[at * JOINTS * 4 + k]; } }] : [];
    }),
  ];
}

function resize(): void {
  const box = renderer.domElement.parentElement!, w = box.clientWidth, h = box.clientHeight;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

const spot = new THREE.Vector3();
function draw(dt: number): void {
  const c = clips[state.clip];
  if (state.playing && c.frames > 1) state.frame = (state.frame + dt * FPS * state.speed) % (c.frames - 1);
  if (state.frame > c.frames - 1) state.frame = 0;
  pose(dt);
  orbit.update();
  renderer.render(scene, camera);
  $<HTMLInputElement>('scrub').value = String(c.frames > 1 ? state.frame / (c.frames - 1) : 0);
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  const { clientWidth: w, clientHeight: h } = renderer.domElement;
  for (const f of figures) {
    spot.set(f.body.p[0], 0, f.body.p[2]).project(camera);
    f.label.style.transform = `translate(-50%, 0) translate(${(spot.x * 0.5 + 0.5) * w}px, ${Math.min(h - 26, (0.5 - spot.y * 0.5) * h + 10)}px)`;
  }
}

async function start(): Promise<void> {
  hall();
  resize();
  new ResizeObserver(() => { const wide = camera.aspect; resize(); if (Math.abs(wide - camera.aspect) > 0.05) frameUp(); }).observe(renderer.domElement.parentElement!);
  const get = async (u: string): Promise<Response> => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r; };
  const [list, motion, moves, index] = await Promise.all([get('versions.json').then((r) => r.json() as Promise<Release[]>), get('motion.bin').then((r) => r.arrayBuffer()), get('moves.bin').then((r) => r.arrayBuffer()), get('moves.json').then((r) => r.json() as Promise<Parameters<typeof repertoire>[1]>)]);
  releases = list;
  db = loadMotion(motion);
  clips = repertoire(moves, index);
  const last = releases[releases.length - 1];
  shown = new Set([releases[releases.length - 2]?.id ?? last.id, last.id]);
  modulesRoster = (await open(last)).module.ROSTER;
  wire();
  sliders();
  await cast();
  document.body.dataset.state = 'ready';
  let then = performance.now();
  const loop = (now: number): void => { if (!held) draw(Math.min(0.1, Math.max(0, now - then) / 1000)); then = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
let held = false;
/** For pictures: stops the clock and draws one exact moment. */
Object.assign(window, { lab: {
  async shoot(o: { man?: number; clip: string; at?: number; view?: number; versions?: string[]; angle?: number; height?: number; aim?: number; side?: number; follow?: boolean; zoom?: number }) {
    held = true;
    state.clip = clips.findIndex((c) => c.name === o.clip);
    state.playing = false;
    state.view = o.view ?? 0; look.value = state.view === 3 ? 1 : state.view;
    if (o.man !== undefined && o.man !== state.man || o.versions) { state.man = o.man ?? state.man; if (o.versions) shown = new Set(o.versions); await cast(); }
    state.frame = (o.at ?? 0) * (clips[state.clip].frames - 1);
    frameUp(o.angle, o.height);
    if (o.aim) { orbit.target.y = o.aim; camera.position.y = o.aim + 0.1; }
    if (o.follow) pose(1 / 30);
    const [dx, dz] = o.follow ? [figures[0].body.p[0], figures[0].body.p[2]] : [o.side ?? 0, 0];
    orbit.target.x += dx; camera.position.x += dx; orbit.target.z += dz; camera.position.z += dz;
    if (o.zoom) camera.position.lerp(orbit.target, 1 - 1 / o.zoom);
    for (let i = clips[state.clip].live ? 30 * (o.at ?? 2) : 4; i > 0; i--) pose(1 / 30);
    draw(1 / 30);
    return renderer.domElement.toDataURL('image/png');
  },
  clips: () => clips.map((c) => c.name),
} });
start().catch((e: unknown) => { $('wait').textContent = `The workbench could not load: ${e instanceof Error ? e.message : String(e)}`; });
