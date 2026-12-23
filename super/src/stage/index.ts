import * as THREE from 'three';
import { headingOf } from '../contract';
import type { GameEvent, PlayerView, Pose, Quality, RaidView, Side } from '../contract';
import { Arena, parseArena } from './arena';
import { Crowd } from './crowd';
import { Director } from './director';
import { Effects } from './effects';
import { Floor } from './floor';
import { Ghosts } from './ghosts';
import { Pacer } from './pace';
import { Particles } from './particles';
import { Post } from './post';
import { Ribbons } from './ribbons';
import { Shades } from './shades';
import { ALPHA, JOINT, PHANTOM, TEXTURE_FILES, TIERS, clamp, damp, makeShared, ramp, smooth, uniform, type Shared, type StageTextures, type Tier } from './shared';

export type { Shared } from './shared';
export { TEAM } from './shared';

const MASKED = [['hips', 'chest'], ['chest', 'head'], ['upperArmL', 'foreArmL'], ['upperArmR', 'foreArmR'], ['foreArmL', 'handL'], ['foreArmR', 'handR'], ['thighL', 'calfL'], ['thighR', 'calfR'], ['calfL', 'footL'], ['calfR', 'footR']] as const;
const MAX_ATHLETES = 14;
/** Towards the big lights over the raider's half, so the defence is lit in the face. */
const KEY = new THREE.Vector3(-0.5, 1.25, 0.42).normalize();
/** Half the side of the square of mat that throws shadows, and how far up the court its middle sits in play. */
const SHADE = 8.6, SHADE_AT = 3.4;
/** Breath below which the hall starts to go dark around him, and how dark it gets. */
const FADING = 0.35, DARK = 0.5;
const V = new THREE.Vector3(), W = new THREE.Vector3();
const NEUTRAL = new THREE.Color(0.35, 0.5, 1), COLD = new THREE.Color(0.35, 0.2, 1), MIX = new THREE.Color();

interface Body {
  object: THREE.Object3D;
  meshes: THREE.Mesh[];
  sphere: THREE.Sphere;
  veil: THREE.IUniform<number>;
  lead: boolean;
}

interface Loaded {
  arena: Arena;
  crowd: Crowd;
  particles: Particles;
  ribbons: Ribbons;
  shades: Shades;
  floor: Floor;
  ghosts: Ghosts;
  effects: Effects;
  post: Post;
}

/** Large pictures cost four times their size in memory once unpacked, so small tiers keep a smaller copy. Only for pictures without alpha. */
function shrink(tex: THREE.Texture, size: number): THREE.Texture {
  const image = tex.image as HTMLImageElement;
  if (image.width <= size) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = Math.round((image.height * size) / image.width);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  tex.dispose();
  return new THREE.CanvasTexture(canvas);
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
  private readonly athletes: Body[] = [];
  private readonly order = new Float32Array(MAX_ATHLETES);
  private readonly pacer: Pacer;
  /** Called when the graphics context comes back empty. Resolve once everything the caller uploaded is back in place. */
  onRestore: (() => Promise<void> | void) | null = null;
  private lost = false;
  private frames = 0;
  private readonly mirrorCam = new THREE.PerspectiveCamera();
  private parts: Loaded | null = null;
  private width = 844;
  private height = 390;
  private dpr = 1;
  private dusk = 0;
  private last = 0;
  private tick = -1;
  private phase: RaidView['phase'] = 'over';

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.tier = TIERS[quality];
    this.pacer = new Pacer(this.tier.minScale, this.tier.mirror ? 2 : 1);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.autoClear = false;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    // Asking for shader errors blocks the main thread, so only automated runs do it.
    r.debug.checkShaderErrors = navigator.webdriver;
    canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => void this.restore());
    this.key.castShadow = true;
    const s = this.key.shadow;
    s.mapSize.set(this.tier.shadow, this.tier.shadow);
    s.camera.left = s.camera.bottom = -SHADE;
    s.camera.right = s.camera.top = SHADE;
    s.camera.near = 1;
    s.camera.far = 32;
    s.bias = -0.0006;
    s.normalBias = 0.02;
    s.radius = 2.5;
    this.mirrorCam.layers.set(1);
    this.mirrorCam.matrixAutoUpdate = this.mirrorCam.matrixWorldAutoUpdate = false;
    for (const l of [this.key, this.rimWarm, this.rimCool, this.sky, this.energy]) l.layers.enable(1);
    this.scene.add(this.key, this.key.target, this.rimWarm, this.rimCool, this.sky, this.energy);
  }

  get cameraYaw(): number {
    return this.director.yaw;
  }

  /** Speed to play the bodies at. Below 1 only in the shot of an earned moment, after the raid is over. */
  get pace(): number {
    return this.director.pace;
  }

  /** Id of the man a touch would go for now, or -1. */
  get aim(): number {
    return this.parts?.floor.aim ?? -1;
  }

  /** 0 to 1, how hot the raider's run of good moves burns. */
  set heat(heat: number) {
    if (this.parts) this.parts.effects.heat = heat;
  }

  get stats(): { calls: number; triangles: number; particles: number; scale: number; programs: number; passes: Post['tally'] } {
    const { render, programs } = this.renderer.info, p = this.parts;
    return { calls: render.calls, triangles: render.triangles, particles: p?.particles.alive() ?? 0, scale: p?.post.scale ?? 1, programs: programs?.length ?? 0, passes: p?.post.tally ?? {} };
  }

  /** Splits `stats` by pass. */
  set counting(on: boolean) {
    if (this.parts) this.parts.post.counting = on;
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
    tex.fx = shrink(tex.fx, this.tier.fx);
    tex.signs = shrink(tex.signs, this.tier.signs);
    const data = parseArena(bin);
    const arena = new Arena(data, tex, this.shared, Math.min(this.tier.anisotropy, this.renderer.capabilities.getMaxAnisotropy()));
    const crowd = new Crowd(data.seats, tex, this.shared, this.tier.crowd);
    const particles = new Particles(this.tier.particles, tex, this.shared);
    const ribbons = new Ribbons(tex);
    const shades = new Shades(tex, this.shared);
    const floor = new Floor(this.shared);
    const ghosts = new Ghosts(this.tier.ghosts, tex, this.shared);
    const effects = new Effects(particles, ribbons, shades, ghosts, this.shared);
    const post = new Post(this.renderer, tex, this.tier, this.shared.time);
    crowd.mesh.renderOrder = -2;
    this.scene.add(arena.group, crowd.mesh);
    this.light();
    this.scene.add(floor.mesh, ghosts.group, shades.mesh, ribbons.mesh, particles.mesh);
    arena.mirror.value = post.mirror.texture;
    arena.mirrorOn.value = this.tier.mirror ? 1 : 0;
    this.parts = { arena, crowd, particles, ribbons, shades, floor, ghosts, effects, post };
    this.resize(this.width, this.height, this.dpr);
  }

  /** One panorama of the finished arena lights every athlete, so skin and cloth pick up the boards, stands and rigs. */
  private light(): void {
    this.scene.environment?.dispose();
    this.scene.environment = null;
    const hidden = this.scene.children.filter((o) => o.visible && !(o as THREE.Light).isLight && o !== this.parts?.arena.group && o !== this.parts?.crowd.mesh && this.parts);
    for (const o of hidden) o.visible = false;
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
    for (const o of hidden) o.visible = true;
  }

  /** Draws every kind of thing once, out of sight, so no shader is left to build when play starts. Call after the athletes are added. */
  async warm(): Promise<void> {
    const p = this.parts;
    if (!p) return;
    const { shades, ribbons, particles, floor, ghosts } = p;
    const all = [shades.mesh, ribbons.mesh, particles.mesh, floor.mesh, ...ghosts.slots.map((s) => s.mesh)], skins = new Set<THREE.Material>();
    for (const b of this.athletes) b.object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (o.material.transparent) all.push(o);
      else skins.add(o.material);
    });
    const was = all.map((m) => m.visible), counts = all.map((m) => (m.geometry as THREE.InstancedBufferGeometry).instanceCount);
    const show = () => all.forEach((m) => { m.visible = true; if (m.geometry instanceof THREE.InstancedBufferGeometry) m.geometry.instanceCount = Math.max(1, m.geometry.instanceCount); });
    show();
    const { position, quaternion } = this.camera, from = position.clone(), facing = quaternion.clone();
    position.set(-8, 3, 0);
    this.camera.lookAt(0, 0.8, 0);
    this.camera.updateMatrixWorld();
    await this.renderer.compileAsync(this.scene, this.camera);
    show();
    for (const b of this.athletes) { b.sphere.radius = 1e3; for (const m of b.meshes) m.layers.enable(1); }
    this.renderer.info.reset();
    // Athlete skins swap between two programs by distance, so both are drawn once. The program key follows the order the defines were added in, and a swap adds NEAR last.
    for (const m of skins) if (m.defines && 'NEAR' in m.defines) {
      delete m.defines.NEAR;
      m.defines.NEAR = '';
      m.needsUpdate = true;
    }
    for (let i = 0; i < 2; i++) {
      p.post.render(this.scene, this.camera, this.tier.mirror ? this.mirrorCam : null, true);
      for (const m of skins) {
        const d = (m.defines ??= {});
        if ('NEAR' in d) delete d.NEAR;
        else d.NEAR = '';
        m.needsUpdate = true;
      }
    }
    position.copy(from);
    quaternion.copy(facing);
    this.camera.updateMatrixWorld();
    all.forEach((m, i) => { m.visible = was[i]!; if (m.geometry instanceof THREE.InstancedBufferGeometry) m.geometry.instanceCount = counts[i]!; });
  }

  private async restore(): Promise<void> {
    if (!this.parts) return;
    this.light();
    await this.onRestore?.();
    await this.warm();
    this.last = 0;
    this.lost = false;
  }

  /** Athletes go in the same order as `raid.players`. */
  addAthlete(object: THREE.Object3D, team: Side): void {
    const body: Body = { object, meshes: [], sphere: new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.35), veil: uniform(0), lead: false };
    object.userData.team = team;
    object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const solid = !(o.material as THREE.Material).transparent;
      o.castShadow = solid;
      o.frustumCulled = true;
      Object.assign(o, { boundingSphere: body.sphere });
      if (!solid) return;
      o.layers.enable(1);
      body.meshes.push(o);
      this.stamp(o, body);
    });
    this.athletes.push(body);
    this.parts?.ghosts.add(object);
    this.scene.add(object);
  }

  /** Opaque athlete materials write a constant alpha that the post pass reads as its figure mask, and can thin out to a screen of dots with only the outline kept. */
  private stamp(mesh: THREE.Mesh, body: Body): void {
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m.transparent) continue;
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.OneFactor;
      m.blendDst = THREE.ZeroFactor;
      m.blendSrcAlpha = THREE.ConstantAlphaFactor;
      m.blendDstAlpha = THREE.ZeroFactor;
      const build = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.customProgramCacheKey = () => `${key}|veil`;
      m.onBeforeCompile = (s: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
        build.call(m, s, r);
        s.uniforms.uVeil = body.veil;
        const rim = s.fragmentShader.includes('#include <normal_pars_fragment>') ? '0.30 * smoothstep(0.55, 0.95, 1.0 - abs(normalize(vNormal).z)) * step(uVeil, 0.97)' : '0.0';
        s.fragmentShader = s.fragmentShader.replace('void main() {', () => `uniform float uVeil;
          void main() {
            if (uVeil > 0.004) {
              float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
              if (dots >= 1.0 - uVeil + ${rim}) discard;
            }`);
      };
    }
    const before = mesh.onBeforeRender;
    mesh.onBeforeRender = (...a) => {
      before.apply(mesh, a);
      if (!a[4].transparent) a[4].blendAlpha = body.lead ? ALPHA.raider : ALPHA.body;
    };
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], realDt: number): void {
    const p = this.parts;
    if (!p) return;
    const dt = clamp(realDt, 0, 0.1), s = this.shared;
    if (raid.tick < this.tick || (raid.phase === 'intro' && this.phase !== 'intro')) {
      this.director.reset();
      p.effects.reset();
      p.floor.clear();
    }
    this.phase = raid.phase;
    this.tick = raid.tick;
    s.time.value += dt;
    s.worldTime.value += dt * clamp(raid.flow, 0, 1.5) * this.director.pace;
    p.effects.update(raid, events, poses, dt, this.director.star, this.camera.position);
    this.director.aspect = this.width / this.height;
    for (let i = 0; i < raid.players.length && i < MAX_ATHLETES; i++) {
      const w = poses[i]?.world;
      this.director.chest[i] = w ? Math.atan2(w[JOINT.upperArmL]! - w[JOINT.upperArmR]!, w[JOINT.upperArmR + 2]! - w[JOINT.upperArmL + 2]!) : NaN;
    }
    this.director.update(raid, events, dt, p.effects.earned !== null);
    this.frameCamera();
    let raider: PlayerView | undefined, pose: Pose | undefined;
    for (let i = 0; i < raid.players.length; i++) if (raid.players[i]!.raider) { raider = raid.players[i]; pose = poses[i]; }
    this.lights(raid, raider, dt);

    p.ribbons.update(s.worldTime.value);
    p.shades.update(this.camera, dt);
    p.ghosts.update();
    p.floor.update(raid, poses, dt, this.director.staged !== null);
    p.floor.flush();
    const man = raid.me !== undefined && raid.me >= 0 ? raid.players[raid.me] : raider;
    p.arena.bound(raid.lobbiesOpen ?? raid.tags > 0, man?.x ?? 0, man?.z ?? 0, raid.phase === 'raid' && !this.director.staged && man?.onMat ? 1 : 0, dt);
    this.sort(raid, poses);
    p.particles.flush();
    this.screen(raid, raider, pose, dt);
  }

  /** Bounds and orders the bodies: nearest drawn first, only the nearest few reflected. */
  private sort(raid: RaidView, poses: readonly Pose[]): void {
    const { athletes, order, camera } = this, n = Math.min(athletes.length, raid.players.length, MAX_ATHLETES);
    for (let i = 0; i < n; i++) {
      const b = athletes[i]!, q = raid.players[i]!, h = poses[i]?.hips;
      b.lead = q.raider;
      b.veil.value = this.director.veil[i]!;
      b.sphere.radius = 1.35;
      if (h) b.sphere.center.set(h[0]!, h[1]!, h[2]!);
      else b.sphere.center.set(q.x, q.y + 1, q.z);
      order[i] = b.sphere.center.distanceTo(camera.position);
    }
    for (let i = 0; i < n; i++) {
      let nearer = 0;
      for (let k = 0; k < n; k++) if (order[k]! < order[i]!) nearer++;
      const b = athletes[i]!, shown = nearer < this.tier.reflected && b.veil.value < 0.5;
      for (const m of b.meshes) {
        m.renderOrder = nearer - 60;
        m.castShadow = b.lead || nearer < this.tier.casters;
        if (shown) m.layers.enable(1);
        else m.layers.disable(1);
      }
    }
  }

  private frameCamera(): void {
    const c = this.camera, d = this.director;
    c.position.copy(d.position);
    c.quaternion.copy(d.quaternion);
    c.aspect = this.width / this.height;
    c.fov = d.fov;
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
    const s = this.shared, p = this.parts!, d = this.director, f = Math.cos(d.yaw), ph = s.phantom.value;
    // The patch of shadow stands still through play, so its edges never crawl.
    if (d.staged) this.key.target.position.set(d.look.x, 0, d.look.z);
    else this.key.target.position.set(headingOf(raid) * SHADE_AT, 0, 0);
    this.key.position.copy(KEY);
    this.key.position.x *= f;
    this.key.position.multiplyScalar(16).add(this.key.target.position);
    this.rimWarm.position.set(-7 * f, 5.5, 8);
    this.rimCool.position.set(8 * f, 6, -7);
    const spent = raid.phase === 'raid' ? smooth(FADING, 0.05, raid.breath) : 0;
    this.dusk = damp(this.dusk, spent, 3, dt);
    this.key.intensity = 3.1 * (1 - 0.25 * ph);
    this.energy.position.copy(s.energyPoint.value).addScaledVector(V.set(f, 0.55, 0), 1.15);
    this.energy.color.copy(s.energyColor.value).lerp(MIX.setRGB(1, 0.85, 0.7), 0.25);
    this.energy.intensity = s.energy.value * (s.hitFlash.value > 0.05 ? 3 : 5);
    if (d.focus > 0.01) {
      this.energy.position.lerpVectors(d.look, d.position, 0.55).setY(2.1);
      this.energy.color.setRGB(1, 0.86, 0.72);
      this.energy.intensity = 8 * d.focus;
    } else if (raider && this.dusk > 0.01) {
      this.energy.position.set(raider.x - 0.8 * f, 3, raider.z);
      this.energy.color.setRGB(1, 0.9, 0.78);
      this.energy.intensity = Math.max(this.energy.intensity, 7 * this.dusk);
    }
    MIX.copy(NEUTRAL).lerp(ramp(raid.raidingSide).main, smooth(0.45, 0.9, s.excitement.value) * 0.9).lerp(COLD, ph);
    p.arena.update(MIX, 1 - DARK * this.dusk);
    p.crowd.wash.value.lerp(MIX, Math.min(1, dt * 4));
    p.crowd.house.value = 1 - DARK * this.dusk;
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
    L.speed.value = d.cut ? 0 : e.rip;
    const run = r && raid.phase === 'raid' ? smooth(4, 5.2, Math.hypot(r.vx, r.vz)) * (0.12 + 0.25 * e.heat) : 0;
    L.lines.value = damp(L.lines.value, d.staged ? 0 : Math.max(run, s.phantom.value * 0.3), 8, dt);
    L.dof.value = 0.3 + 0.7 * d.focus;
    L.heat.value = damp(L.heat.value, raid.phase === 'raid' ? 0.5 * e.heat : 0, 8, dt);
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
  }

  render(): void {
    const p = this.parts;
    if (!p) return;
    if (this.lost) return;
    const now = performance.now(), ms = now - this.last;
    this.last = now;
    if (this.adaptive) this.pacer.frame(ms);
    p.post.scale = this.adaptive ? this.pacer.scale : 1;
    const relief = this.adaptive ? this.pacer.relief : 0, mirror = this.tier.mirror && relief < 1;
    p.arena.mirrorOn.value = mirror ? 1 : 0;
    this.renderer.info.reset();
    p.arena.mirrorSize.value.set(p.post.width, p.post.height);
    p.post.render(this.scene, this.camera, mirror ? this.mirrorCam : null, relief < (this.tier.mirror ? 2 : 1) || (this.frames++ & 1) === 0);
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
