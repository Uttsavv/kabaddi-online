import * as THREE from 'three';
import type { GameEvent, PlayerView, Pose, Quality, RaidView, Side } from '../contract';
import { Arena, parseArena } from './arena';
import { Crowd } from './crowd';
import { Director } from './director';
import { Effects } from './effects';
import { Particles } from './particles';
import { Post } from './post';
import { Ribbons } from './ribbons';
import { Contacts, JOINT, Shades } from './shades';
import { PHANTOM, TEAM, TEXTURE_FILES, TIERS, clamp, damp, makeShared, ramp, smooth, type Shared, type StageTextures, type Tier } from './shared';

export type { Shared } from './shared';
export { TEAM, PHANTOM } from './shared';

const MASKED = [['hips', 'chest'], ['chest', 'head'], ['upperArmL', 'foreArmL'], ['upperArmR', 'foreArmR'], ['foreArmL', 'handL'], ['foreArmR', 'handR'], ['thighL', 'calfL'], ['thighR', 'calfR'], ['calfL', 'footL'], ['calfR', 'footR']] as const;
const MAX_ATHLETES = 14;
const V = new THREE.Vector3(), W = new THREE.Vector3();
const NEUTRAL = new THREE.Color(0.35, 0.5, 1), COLD = new THREE.Color(0.35, 0.2, 1), MIX = new THREE.Color();

interface Loaded {
  arena: Arena;
  crowd: Crowd;
  particles: Particles;
  ribbons: Ribbons;
  shades: Shades;
  contacts: Contacts;
  effects: Effects;
  post: Post;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 844 / 390, 0.1, 90);
  readonly shared: Shared = makeShared();
  readonly director = new Director();
  readonly renderer: THREE.WebGLRenderer;
  /** Hold the frame rate by shrinking the rendered area. */
  adaptive = true;
  private readonly tier: Tier;
  private readonly key = new THREE.DirectionalLight(0xfff0dc, 3.1);
  private readonly rimWarm = new THREE.DirectionalLight(0xffb27a, 1.0);
  private readonly rimCool = new THREE.DirectionalLight(0x7ab4ff, 1.5);
  private readonly sky = new THREE.HemisphereLight(0xaec4ff, 0x2a2436, 0.18);
  private readonly energy = new THREE.PointLight(0xff8030, 0, 7, 1.6);
  private readonly worlds: Float32Array[] = [];
  private readonly athletes: THREE.Object3D[] = [];
  private readonly mirrorCam = new THREE.PerspectiveCamera();
  private parts: Loaded | null = null;
  private width = 844;
  private height = 390;
  private dpr = 1;
  private beat = 0;
  private threat = 0;
  private frame = 16.7;
  private last = 0;
  private held = 0;
  private tick = -1;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.tier = TIERS[quality];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.autoClear = false;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    this.key.castShadow = true;
    const s = this.key.shadow;
    s.mapSize.set(this.tier.shadow, this.tier.shadow);
    s.camera.left = s.camera.bottom = -5.2;
    s.camera.right = s.camera.top = 5.2;
    s.camera.near = 1;
    s.camera.far = 24;
    s.bias = -0.0006;
    s.normalBias = 0.02;
    s.radius = 3;
    this.rimWarm.position.set(-7, 5.5, 8);
    this.rimCool.position.set(8, 6, -7);
    this.mirrorCam.layers.set(1);
    this.mirrorCam.matrixAutoUpdate = this.mirrorCam.matrixWorldAutoUpdate = false;
    for (const l of [this.key, this.rimWarm, this.rimCool, this.sky, this.energy]) l.layers.enable(1);
    this.scene.add(this.key, this.key.target, this.rimWarm, this.rimCool, this.sky, this.energy);
  }

  get cameraYaw(): number {
    return this.director.controlYaw;
  }

  /** Phase of the heartbeat, 0 at the first thump and 0.24 at the second. */
  get heartbeat(): number {
    return this.beat;
  }

  get stats(): { calls: number; triangles: number; particles: number; scale: number } {
    const i = this.renderer.info.render;
    return { calls: i.calls, triangles: i.triangles, particles: this.parts?.particles.alive() ?? 0, scale: this.parts?.post.scale ?? 1 };
  }

  async load(baseUrl: string): Promise<void> {
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const loader = new THREE.TextureLoader();
    const [bin, ...images] = await Promise.all([
      fetch(`${base}arena.bin`).then((r) => {
        if (!r.ok) throw new Error(`arena.bin: ${r.status}`);
        return r.arrayBuffer();
      }),
      ...TEXTURE_FILES.map((f) => loader.loadAsync(`${base}${f}.webp`)),
    ]);
    const tex = Object.fromEntries(TEXTURE_FILES.map((f, i) => [f, images[i]!])) as unknown as StageTextures;
    tex.crowd.premultiplyAlpha = false;
    tex.noise.premultiplyAlpha = false;
    const data = parseArena(bin);
    const arena = new Arena(data, tex, this.shared, this.renderer);
    const crowd = new Crowd(data.seats, tex, this.shared, this.tier.crowd);
    const particles = new Particles(this.tier.particles, tex, this.shared);
    const ribbons = new Ribbons(tex);
    const shades = new Shades(tex, this.shared);
    const contacts = new Contacts(MAX_ATHLETES);
    const effects = new Effects(particles, ribbons, shades, this.shared);
    const post = new Post(this.renderer, tex, this.tier, this.shared.time);
    this.scene.add(arena.group, crowd.mesh);
    this.light();
    this.scene.add(contacts.mesh, shades.mesh, ribbons.mesh, particles.mesh);
    arena.mirror.value = post.mirror.texture;
    arena.mirrorOn.value = this.tier.mirror ? 1 : 0;
    this.parts = { arena, crowd, particles, ribbons, shades, contacts, effects, post };
    this.resize(this.width, this.height, this.dpr);
  }

  /** One panorama of the finished arena lights every athlete, so skin and cloth pick up the boards, stands and rigs. */
  private light(): void {
    const box = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.7, 4.3), side: THREE.DoubleSide }));
    box.position.set(-3, 9, 3.4);
    box.rotation.x = Math.PI / 2;
    this.scene.add(box);
    this.scene.position.y = -1.1;
    const gen = new THREE.PMREMGenerator(this.renderer);
    const env = gen.fromScene(this.scene, 0.02, 0.1, 80);
    this.scene.position.y = 0;
    this.scene.remove(box);
    box.geometry.dispose();
    box.material.dispose();
    gen.dispose();
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = 0.42;
  }

  /** Athletes go in the same order as `raid.players`. */
  addAthlete(object: THREE.Object3D, team: Side): void {
    object.userData.team = team;
    object.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.frustumCulled = false;
        o.layers.enable(1);
        this.stamp(o, object);
      }
    });
    this.athletes.push(object);
    this.scene.add(object);
  }

  /** Opaque athlete materials write a constant alpha, 1 for the raider and 0.6 for the rest, which the post pass reads as its figure mask. */
  private stamp(mesh: THREE.Mesh, athlete: THREE.Object3D): void {
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m.transparent) continue;
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.OneFactor;
      m.blendDst = THREE.ZeroFactor;
      m.blendSrcAlpha = THREE.ConstantAlphaFactor;
      m.blendDstAlpha = THREE.ZeroFactor;
    }
    const before = mesh.onBeforeRender;
    mesh.onBeforeRender = (...a) => {
      before.apply(mesh, a);
      if (!a[4].transparent) a[4].blendAlpha = athlete.userData.lead ? 1 : 0.6;
    };
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], realDt: number): void {
    const p = this.parts;
    if (!p) return;
    const dt = clamp(realDt, 0, 0.1), s = this.shared;
    if (raid.tick < this.tick) this.director.reset();
    this.tick = raid.tick;
    s.time.value += dt;
    s.worldTime.value += dt * clamp(raid.flow, 0, 1.5);
    s.danger.value = damp(s.danger.value, raid.danger, 6, dt);
    p.effects.update(raid, events, poses, dt);
    this.director.update(raid, events, dt);
    this.frameCamera();
    const raider = raid.players.find((q) => q.raider);
    const pose = raider ? poses[raid.players.indexOf(raider)] : undefined;
    this.lights(raid, raider, dt);

    p.ribbons.update(s.worldTime.value);
    p.shades.update(this.camera, s.time.value, dt);
    this.worlds.length = 0;
    raid.players.forEach((q, i) => {
      const w = poses[i]?.world;
      if (w && this.worlds.length < MAX_ATHLETES) this.worlds.push(w);
      const a = this.athletes[i];
      if (a) a.userData.lead = q.raider;
    });
    p.contacts.update(this.worlds);
    p.particles.flush();
    this.screen(raid, raider, pose, dt);
  }

  private frameCamera(): void {
    const c = this.camera, d = this.director;
    c.position.copy(d.position);
    c.quaternion.copy(d.quaternion);
    c.aspect = this.width / this.height;
    const wide = clamp(1.78 / c.aspect, 1, 1.7);
    c.fov = clamp(2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(d.fov / 2)) * Math.sqrt(wide))), 30, 95);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const m = this.mirrorCam, flip = this.flip.makeScale(1, -1, 1);
    m.matrixWorld.multiplyMatrices(flip, c.matrixWorld);
    m.matrixWorldInverse.multiplyMatrices(c.matrixWorldInverse, flip);
    m.projectionMatrix.multiplyMatrices(flip.makeScale(-1, 1, 1), c.projectionMatrix);
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
  }

  private readonly flip = new THREE.Matrix4();

  private lights(raid: RaidView, raider: PlayerView | undefined, dt: number): void {
    const s = this.shared, p = this.parts!;
    const x = raider?.x ?? 0, z = raider?.z ?? 0;
    const texel = 10.4 / this.tier.shadow;
    const fx = Math.cos(this.director.yaw), fz = Math.sin(this.director.yaw);
    const tx = Math.round((x + fx * 1.6) / texel) * texel, tz = Math.round((z + fz * 1.6) / texel) * texel;
    this.key.target.position.set(tx, 0, tz);
    this.key.position.copy(s.keyLight.value).multiplyScalar(12).add(this.key.target.position);
    const ph = s.phantom.value, dim = 1 - 0.28 * smooth(0.2, 1, s.energy.value) * (raider?.act === 'charge' ? 1 : 0);
    this.key.intensity = 3.1 * dim * (1 - 0.25 * ph);
    this.energy.position.copy(s.energyPoint.value).addScaledVector(V.set(fx, 0.55, fz), 1.15);
    this.energy.color.copy(s.energyColor.value).lerp(MIX.setRGB(1, 0.85, 0.7), 0.25);
    this.energy.intensity = s.energy.value * 10;
    MIX.copy(NEUTRAL).lerp(ramp(raid.raidingSide).main, smooth(0.45, 0.9, s.excitement.value) * 0.9).lerp(COLD, ph);
    p.arena.update(MIX, 1);
    p.crowd.wash.value.lerp(MIX, Math.min(1, dt * 4));
  }

  private project(x: number, y: number, z: number, out: THREE.Vector2): boolean {
    W.set(x, y, z).project(this.camera);
    out.set(W.x * 0.5 + 0.5, W.y * 0.5 + 0.5);
    return W.z < 1;
  }

  private readonly q = new THREE.Vector2();

  private screen(raid: RaidView, r: PlayerView | undefined, pose: Pose | undefined, dt: number): void {
    const { effects: e, post } = this.parts!, L = post.look, s = this.shared, d = this.director, q = this.q;
    if (r) {
      const h = pose ? pose.world[JOINT.chest + 1]! : 1.1;
      this.project(r.x, h, r.z, q);
      L.focus.value.set(clamp(q.x, 0.15, 0.85), clamp(q.y, 0.2, 0.8));
    }
    L.speed.value = d.cut ? 0 : damp(L.speed.value, clamp(d.rush * 0.75 + e.flash * 0.8 + (r?.act === 'strike' ? 0.35 + 0.65 * (r?.charge ?? 0) : 0), 0, 1.4), 12, dt);
    const lines = Math.max(smooth(0.45, 1, d.rush) * (r?.awake ? 1 : 0.55), r?.act === 'strike' ? 0.4 + 0.6 * r.charge : 0, 0);
    L.lines.value = damp(L.lines.value, d.staged === 'hero' ? 0 : lines, 10, dt);
    L.heat.value = damp(L.heat.value, r ? Math.max(r.act === 'charge' ? r.charge : 0, r.awake ? 0.7 : 0) : 0, 8, dt);
    L.ink.value = e.ink;
    L.inkColor.value.copy(e.inkColor);
    this.project(e.inkAt.x, e.inkAt.y, e.inkAt.z, L.inkCenter.value);
    L.flash.value = e.flash;
    L.flashColor.value.copy(s.phantom.value > 0.5 ? PHANTOM.main : s.hitColor.value);
    L.phantom.value = s.phantom.value;
    if (r && s.phantom.value > 0.01 && pose) {
      MASKED.forEach(([a, b], i) => {
        const w = pose.world, m = L.mask.value[i]!;
        this.project(w[JOINT[a]]!, w[JOINT[a] + 1]!, w[JOINT[a] + 2]!, q);
        const ax = q.x, ay = q.y;
        const lift = b === 'head' ? 0.12 : 0;
        this.project(w[JOINT[b]]!, w[JOINT[b] + 1]! + lift, w[JOINT[b] + 2]!, q);
        m.set(ax, ay, q.x, q.y);
      });
      V.set(r.x, 1, r.z);
      L.maskRadius.value = 0.17 / (2 * Math.max(0.5, V.distanceTo(this.camera.position)) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    }
    e.shocks.forEach((k, i) => {
      const v = L.shock.value[i]!, t = k.age / k.span;
      if (t >= 1 || !this.project(k.x, k.y, k.z, q)) { v.w = 0; return; }
      v.set(q.x, q.y, k.reach * (1 - (1 - t) ** 2.2), k.amp * (1 - t) ** 1.4 * smooth(0, 0.22, t));
    });

    const danger = d.staged === 'hero' ? 0 : s.danger.value;
    this.beat = (this.beat + dt * (1.1 + 1.5 * danger)) % 1;
    const b = this.beat;
    L.beat.value = Math.exp(-b * 9) + 0.65 * Math.exp(-Math.max(0, b - 0.24) * 11) * (b > 0.24 ? 1 : 0);
    L.danger.value = danger;
    const mag = Math.hypot(raid.threatX, raid.threatZ);
    this.threat = damp(this.threat, mag > 0.01 && !d.staged ? clamp(0.6 + 0.5 * raid.danger, 0, 1) : 0, 8, dt);
    if (mag > 0.01) {
      const y = d.yaw, side = (-Math.sin(y) * raid.threatX + Math.cos(y) * raid.threatZ) / mag, front = (Math.cos(y) * raid.threatX + Math.sin(y) * raid.threatZ) / mag;
      L.threat.value.set(side, Math.min(front, 0), this.threat);
      const n = Math.hypot(L.threat.value.x, L.threat.value.y) || 1;
      L.threat.value.x /= n;
      L.threat.value.y /= n;
    } else L.threat.value.z = this.threat;
    L.threatColor.value.copy(TEAM[(1 - raid.raidingSide) as Side].main).lerp(MIX.setRGB(0.9, 0.03, 0.02), 0.93);
  }

  render(): void {
    const p = this.parts;
    if (!p) return;
    this.pace(p.post);
    this.renderer.info.reset();
    p.arena.mirrorSize.value.set(p.post.width, p.post.height);
    p.post.render(this.scene, this.camera, this.tier.mirror ? this.mirrorCam : null);
  }

  private pace(post: Post): void {
    const now = performance.now(), ms = now - this.last;
    this.last = now;
    if (!this.adaptive || ms > 250) return;
    this.frame += (ms - this.frame) * 0.06;
    if (++this.held < 45) return;
    if (this.frame > 18.2 && post.scale > this.tier.minScale) {
      post.scale = Math.max(this.tier.minScale, post.scale - 0.08);
      this.held = 0;
    } else if (this.frame < 17.0 && post.scale < 1 && this.held > 240) {
      post.scale = Math.min(1, post.scale + 0.05);
      this.held = 0;
    }
  }

  resize(w: number, h: number, dpr: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.dpr = dpr;
    const ratio = Math.min(dpr, this.tier.dpr);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.parts?.post.resize(Math.round(this.width * ratio), Math.round(this.height * ratio));
  }
}
