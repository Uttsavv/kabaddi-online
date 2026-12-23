import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GameEvent, Pose, Quality, Side } from '../contract.ts';
import { Athlete, loadAthletes } from '../athlete/index.ts';
import type { AthleteKit } from '../athlete/index.ts';
import { ROSTER } from '../athlete/roster.ts';
import { loadMotion } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import type { Sound } from '../sound/index.ts';
import { Stage } from '../stage/index.ts';
import { Marks } from './marks.ts';
import { blend, emptyPose, sideOf } from './take.ts';
import type { Frame } from './take.ts';

const bytes = async (url: string): Promise<ArrayBuffer> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
};
export type View = readonly [from: readonly [number, number, number], at: readonly [number, number, number], fov: number];

/** A hand-held camera that takes over from the game's own whenever `on` is set. */
export class FreeCamera {
  on = true;
  readonly lens = new THREE.PerspectiveCamera(40, 1, 0.05, 90);
  readonly orbit: OrbitControls;
  moved = true;
  private readonly held = new THREE.Vector3();

  constructor(stage: Stage, canvas: HTMLElement) {
    this.orbit = new OrbitControls(this.lens, canvas);
    Object.assign(this.orbit, { enableDamping: true, dampingFactor: 0.12, minDistance: 0.35, maxDistance: 12, maxPolarAngle: 1.62, zoomSpeed: 0.8 });
    this.orbit.addEventListener('change', () => { this.moved = true; });
    const { director } = stage, play = director.update.bind(director);
    director.update = (raid, events, dt) => {
      play(raid, events, dt);
      if (!this.on) return;
      const { lens } = this;
      director.position.copy(lens.position);
      director.quaternion.copy(lens.quaternion);
      director.look.copy(this.orbit.target);
      director.fov = lens.fov;
      director.focus = 0;
      director.veil.fill(0);
      const l = lens.matrixWorld.elements;
      director.controlYaw = Math.atan2(-l[10], -l[8]);
    };
  }

  place([from, at, fov]: View): void {
    this.lens.position.set(...from);
    this.orbit.target.set(...at);
    this.lens.fov = fov;
    this.held.set(...at);
    this.orbit.update();
    this.moved = true;
  }

  /** Slides along with whatever it was pointed at. */
  follow(x: number, y: number, z: number): void {
    const { held, lens, orbit } = this, dx = x - held.x, dy = y - held.y, dz = z - held.z;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 1e-5) return;
    held.set(x, y, z);
    lens.position.x += dx; lens.position.y += dy; lens.position.z += dz;
    orbit.target.x += dx; orbit.target.y += dy; orbit.target.z += dz;
  }

  hold(x: number, y: number, z: number): void { this.held.set(x, y, z); }

  /** Returns whether the picture changed. */
  update(dt: number): boolean {
    this.orbit.update(dt);
    this.lens.position.y = Math.max(0.06, this.lens.position.y);
    this.lens.updateMatrixWorld();
    const moved = this.moved;
    this.moved = false;
    return moved && this.on;
  }
}

export class World {
  readonly stage: Stage;
  readonly athletes: Athlete[] = [];
  readonly camera: FreeCamera;
  readonly marks = new Marks();
  kit!: AthleteKit;
  motion!: MotionDb;
  sound: Sound | null = null;
  /** Overrides how wet the skin is, 0 to 1. */
  sweat: number | null = null;
  width = 1;
  height = 1;
  private readonly flash = new Float32Array(ROSTER.length);
  private readonly mixed: Pose[] = ROSTER.map(emptyPose);
  private readonly ready: (Pose | undefined)[] = ROSTER.map(() => undefined);
  private readonly spot = new THREE.Vector3();
  private readonly gaze = new THREE.Vector3();
  private readonly sides: Side[] = ROSTER.map((p) => p.team);

  private constructor(readonly canvas: HTMLCanvasElement, readonly quality: Quality) {
    this.stage = new Stage(canvas, quality);
    this.camera = new FreeCamera(this.stage, canvas);
  }

  static async open(canvas: HTMLCanvasElement, quality: Quality, step: () => void): Promise<World> {
    const w = new World(canvas, quality), count = <T>(p: Promise<T>): Promise<T> => p.then((v) => { step(); return v; });
    const [kit, motion] = await Promise.all([count(loadAthletes('assets/athletes', quality)), count(bytes('assets/motion.bin')), count(w.stage.load('assets/stage/'))]);
    w.kit = kit;
    w.motion = loadMotion(motion);
    for (const spec of ROSTER) {
      const a = new Athlete(kit, spec);
      w.athletes.push(a);
      w.stage.addAthlete(a.object, spec.team);
    }
    w.stage.scene.add(w.marks.mesh);
    await w.stage.warm();
    w.stage.onRestore = async () => {
      const fresh = await loadAthletes('assets/athletes', quality);
      for (const a of w.athletes) a.restore(fresh);
    };
    step();
    return w;
  }

  resize(width: number, height: number): void {
    if (width < 2 || height < 2) return;
    this.width = width;
    this.height = height;
    this.stage.resize(width, height, devicePixelRatio);
    this.camera.lens.aspect = width / height;
    this.camera.lens.updateProjectionMatrix();
    this.camera.moved = true;
  }

  /** Puts a man in the other team's kit by borrowing the colours of a stand-in dressed for that side. */
  dress(slot: number, side: Side): void {
    if (this.sides[slot] === side) return;
    this.sides[slot] = side;
    const donor = new Athlete(this.kit, { ...ROSTER[slot], team: side }), mine = this.athletes[slot].uniforms;
    mine.uTeam.value = donor.uniforms.uTeam.value;
    for (const [k, u] of Object.entries(donor.uniforms)) if (u.value instanceof THREE.Color) (mine[k as keyof typeof mine].value as THREE.Color).copy(u.value);
    donor.dispose();
  }

  undress(): void { ROSTER.forEach((_, i) => this.dress(i, sideOf(i))); }

  blink(slot: number): void { this.flash[slot] = 1; }

  /** Shows `a`, or the pose `u` of the way to `b`. `dt` is how much of the world's time has passed on screen. `quick` leaves the bodies as they are. */
  present(a: Frame, b: Frame | null, u: number, events: readonly GameEvent[], dt: number, quick = false): void {
    const { stage, ready } = this, v = a.view;
    a.poses.forEach((p, i) => {
      const next = b?.poses[i];
      ready[i] = p ? (next && u > 0 ? (blend(p, next, u, this.mixed[i]), this.mixed[i]) : p) : undefined;
      this.athletes[i].object.visible = p !== null;
    });
    stage.update(v, events, ready as Pose[], dt);
    if (quick) return;
    for (const e of events) if (e.kind === 'tag') this.flash[e.target] = 1;
    this.athletes.forEach((m, i) => {
      const pose = ready[i], look = a.gaze[i];
      if (!pose) return;
      m.lookAt(look ? this.gaze.fromArray(look) : null);
      this.flash[i] = Math.max(0, this.flash[i] - dt * 15);
      m.uniforms.uFlash.value.w = this.flash[i];
      m.apply(pose, v.players[i], dt * Math.min(1, v.flow), stage.camera);
      if (this.sweat !== null) m.uniforms.uLife.value.z = this.sweat;
    });
    const eye = stage.camera.matrixWorld.elements;
    if (dt > 0) this.sound?.update(v, events, stage.heartbeat, dt, Math.atan2(-eye[10], -eye[8]));
  }

  pose(slot: number): Pose | undefined { return this.ready[slot]; }

  /** Where a place in the hall is on the canvas, or null when it is out of sight. */
  project(x: number, y: number, z: number): readonly [number, number] | null {
    const v = this.spot.set(x, y, z).project(this.stage.camera);
    return v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1 ? null : [(v.x * 0.5 + 0.5) * this.width, (0.5 - v.y * 0.5) * this.height];
  }

  render(): void { this.stage.render(); }

  wire(on: boolean): void {
    for (const a of this.athletes) (a.object.material as THREE.MeshStandardMaterial).wireframe = on;
  }

  dispose(): void {
    this.camera.orbit.dispose();
    for (const a of this.athletes) a.dispose();
    this.kit.dispose();
    this.stage.renderer.dispose();
    this.stage.renderer.forceContextLoss();
  }
}
