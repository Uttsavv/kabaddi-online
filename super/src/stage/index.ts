import * as THREE from 'three';
import { headingOf } from '../contract';
import type { GameEvent, Pose, Quality, RaidView, Side } from '../contract';
import { Arena, parseArena } from './arena';
import { Aura } from './aura';
import { Director } from './director';
import { Effects } from './effects';
import { Floor } from './floor';
import type { Ground } from './ground';
import { HALL } from './hall';
import { MUD } from './mud';
import { Pacer } from './pace';
import { Particles } from './particles';
import { PLACE_FILES, Place, parsePlace, type PlaceTextures, type Scenery } from './place';
import { Post } from './post';
import { SETTINGS, type Setting } from './settings';
import { ALPHA, ARENA_FILES, COMMON_FILES, JOINT, TIERS, clamp, makeShared, ramp, uniform, type Shared, type ArenaTextures, type StageTextures, type Tier } from './shared';

export type { Shared } from './shared';
export { TEAM } from './shared';
export { GROUNDS, type Ground } from './ground';

const MAX_ATHLETES = 14;
/** Half the side of the square of mat that throws shadows, and how far up the court its middle sits in play. */
const SHADE = 8.6, SHADE_AT = 3.4;

interface Body {
  object: THREE.Object3D;
  meshes: THREE.Mesh[];
  sphere: THREE.Sphere;
  veil: THREE.IUniform<number>;
  lead: boolean;
}

interface Loaded {
  tex: StageTextures;
  particles: Particles;
  aura: Aura;
  floor: Floor;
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

/** The same for a picture with holes in it, whose colours a canvas would lose where it is clear. */
async function shrinkClear(tex: THREE.Texture, size: number): Promise<THREE.Texture> {
  const image = tex.image as HTMLImageElement;
  if (image.width <= size) return tex;
  const small = new THREE.Texture(await createImageBitmap(image, { resizeWidth: size, resizeHeight: Math.round((image.height * size) / image.width), resizeQuality: 'high', premultiplyAlpha: 'none', imageOrientation: 'flipY' }));
  small.flipY = false;
  small.needsUpdate = true;
  tex.dispose();
  return small;
}

const bytes = (url: string): Promise<ArrayBuffer> => fetch(url).then((r) => {
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
});

/** Fetches pictures by name. If one is missing, those that came are given back. */
async function pictures<K extends string>(base: string, names: readonly K[]): Promise<Record<K, THREE.Texture>> {
  const got = await Promise.allSettled(names.map((n) => new THREE.TextureLoader().loadAsync(`${base}${n}.webp`)));
  const lost = got.find((g) => g.status === 'rejected');
  if (lost) {
    for (const g of got) if (g.status === 'fulfilled') g.value.dispose();
    throw lost.reason;
  }
  return Object.fromEntries(names.map((n, i) => [n, (got[i] as PromiseFulfilledResult<THREE.Texture>).value])) as Record<K, THREE.Texture>;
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
  private readonly key = new THREE.DirectionalLight();
  private readonly rim = new THREE.DirectionalLight();
  /** Rides with the lens, so faces never fall into the dark. */
  private readonly fill = new THREE.DirectionalLight();
  private readonly sky = new THREE.HemisphereLight();
  private readonly athletes: Body[] = [];
  private readonly order = new Float32Array(MAX_ATHLETES);
  private readonly pacer: Pacer;
  /** Called when the graphics context comes back empty. Resolve once everything the caller uploaded is back in place. */
  onRestore: (() => Promise<void> | void) | null = null;
  private lost = false;
  private frames = 0;
  private parts: Loaded | null = null;
  private base = '';
  private scenery: Scenery | null = null;
  private where: Ground = 'arena';
  private setting: Setting = SETTINGS.arena;
  private readonly from = new THREE.Vector3();
  private panorama: THREE.WebGLRenderTarget | null = null;
  /** Counts requests for a ground, so that only the last one asked for is shown. */
  private asked = 0;
  private width = 844;
  private height = 390;
  private dpr = 1;
  private last = 0;
  private tick = -1;
  private phase: RaidView['phase'] = 'over';

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.tier = TIERS[quality];
    this.pacer = new Pacer(this.tier.minScale);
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
    this.scene.add(this.key, this.key.target, this.rim, this.fill, this.fill.target, this.sky);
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

  get stats(): { calls: number; triangles: number; particles: number; scale: number; programs: number; passes: Post['tally'] } {
    const { render, programs } = this.renderer.info, p = this.parts;
    return { calls: render.calls, triangles: render.triangles, particles: p?.particles.alive() ?? 0, scale: p?.post.scale ?? 1, programs: programs?.length ?? 0, passes: p?.post.tally ?? {} };
  }

  /** Splits `stats` by pass. */
  set counting(on: boolean) {
    if (this.parts) this.parts.post.counting = on;
  }

  async load(baseUrl: string): Promise<void> {
    this.base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const [tex, scenery] = await Promise.all([pictures(this.base, COMMON_FILES), this.build(this.where)]);
    tex.noise.premultiplyAlpha = false;
    tex.noise.wrapS = tex.noise.wrapT = THREE.RepeatWrapping;
    const particles = new Particles(this.tier.particles, tex, this.shared), aura = new Aura(tex, this.shared), floor = new Floor(this.shared);
    const effects = new Effects(particles, this.shared), post = new Post(this.renderer, tex, this.tier, this.shared.time);
    this.scene.add(floor.mesh, aura.mesh, particles.mesh);
    this.parts = { tex, particles, aura, floor, effects, post };
    this.show(this.where, scenery(tex));
    this.resize(this.width, this.height, this.dpr);
  }

  /** Where the next raid is played. Fetches what it needs, builds it out of sight, then takes the old one away. If two are asked for, the last wins. */
  async ground(name: Ground): Promise<void> {
    const turn = ++this.asked, p = this.parts;
    if (!p) throw new Error('load the stage first');
    if (name === this.where) return;
    const next = (await this.build(name))(p.tex);
    if (turn === this.asked) await this.renderer.compileAsync(next.group, this.camera, this.scene);
    if (turn === this.asked) this.show(name, next);
    else next.dispose();
  }

  get place(): Ground {
    return this.where;
  }

  private async build(name: Ground): Promise<(tex: StageTextures) => Scenery> {
    const { tier, shared, base } = this, sharp = Math.min(tier.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    if (name === 'arena') {
      const [bin, tex] = await Promise.all([bytes(`${base}arena.bin`), pictures(base, ARENA_FILES)]);
      tex.crowd.premultiplyAlpha = false;
      tex.signs = shrink(tex.signs, tier.signs);
      return () => new Arena(parseArena(bin), tex as ArenaTextures, shared, sharp, tier.crowd);
    }
    const own = `${base}${name}/`, is = name === 'mud' ? MUD : HALL;
    const [bin, tex, people] = await Promise.all([bytes(`${own}place.bin`), pictures(own, PLACE_FILES), pictures(is.people === 'own' ? own : base, [is.people === 'own' ? 'people' : 'crowd'])]);
    const all: PlaceTextures = { ...tex, people: Object.values(people)[0]! };
    all.atlas = await shrinkClear(all.atlas, tier.signs);
    all.people.premultiplyAlpha = all.atlas.premultiplyAlpha = false;
    return (common) => new Place(parsePlace(bin), all, common.noise, shared, is, sharp, tier.crowd);
  }

  private show(name: Ground, next: Scenery): void {
    if (this.scenery) this.scene.remove(this.scenery.group);
    this.scenery?.dispose();
    this.scenery = next;
    this.where = name;
    const is = this.setting = SETTINGS[name];
    for (const k of ['key', 'rim', 'fill', 'sky'] as const) {
      this[k].color.set(is[k].colour);
      this[k].intensity = is[k].power;
    }
    this.sky.groundColor.set(is.sky.ground);
    this.from.set(...is.key.from).normalize();
    this.scene.add(next.group);
    this.parts!.post.look.exposure.value = is.exposure;
    this.parts!.effects.ground(is);
    this.light();
  }

  /** One panorama of the finished place lights every athlete, so skin and cloth pick up what stands round them. */
  private light(): void {
    const old = this.panorama, { roof, round } = this.setting;
    this.scene.environment = null;
    const hidden = this.scene.children.filter((o) => o.visible && !(o as THREE.Light).isLight && o !== this.scenery?.group);
    for (const o of hidden) o.visible = false;
    const box = new THREE.Mesh(new THREE.PlaneGeometry(20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(...(roof ?? [0, 0, 0])), side: THREE.DoubleSide }));
    box.position.set(-1, 12, 0);
    box.rotation.x = Math.PI / 2;
    if (roof) this.scene.add(box);
    this.scene.position.y = -1.1;
    const gen = new THREE.PMREMGenerator(this.renderer);
    this.panorama = gen.fromScene(this.scene, 0.02, 0.1, 90);
    old?.dispose();
    this.scene.position.y = 0;
    this.scene.remove(box);
    box.geometry.dispose();
    box.material.dispose();
    gen.dispose();
    this.scene.environment = this.panorama.texture;
    this.scene.environmentIntensity = round;
    for (const o of hidden) o.visible = true;
  }

  /** Draws every kind of thing once, out of sight, so no shader is left to build when play starts. Call after the athletes are added. */
  async warm(): Promise<void> {
    const p = this.parts;
    if (!p) return;
    const { aura, particles, floor } = p;
    const all = [aura.mesh, particles.mesh, floor.mesh] as THREE.Mesh[], skins = new Set<THREE.Material>();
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
    for (const b of this.athletes) b.sphere.radius = 1e3;
    this.renderer.info.reset();
    // Athlete skins swap between two programs by distance, so both are drawn once. The program key follows the order the defines were added in, and a swap adds NEAR last.
    for (const m of skins) if (m.defines && 'NEAR' in m.defines) {
      delete m.defines.NEAR;
      m.defines.NEAR = '';
      m.needsUpdate = true;
    }
    for (let i = 0; i < 2; i++) {
      p.post.look.focus.value = i;
      p.post.render(this.scene, this.camera, true);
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
      body.meshes.push(o);
      this.stamp(o, body);
    });
    this.athletes.push(body);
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
    const d = this.director;
    d.aspect = this.width / this.height;
    for (let i = 0; i < raid.players.length && i < MAX_ATHLETES; i++) {
      const w = poses[i]?.world;
      d.chest[i] = w ? Math.atan2(w[JOINT.upperArmL]! - w[JOINT.upperArmR]!, w[JOINT.upperArmR + 2]! - w[JOINT.upperArmL + 2]!) : NaN;
    }
    d.update(raid, events, dt, p.effects.earned !== null);
    this.frameCamera();
    this.lights(headingOf(raid));
    const earned = p.effects.earned, star = earned ? raid.players.findIndex((q) => q.id === earned.id) : -1;
    p.aura.update(star >= 0 ? poses[star]?.world : undefined, ramp(earned?.side ?? 0), d.staged === 'hero' ? 0.55 : 0, this.camera, dt);
    p.floor.update(raid, poses, dt, d.staged !== null);
    p.floor.flush();
    this.sort(raid, poses);
    p.particles.flush();
    p.post.look.focus.value = d.focus;
    p.post.look.hush.value = d.hush;
  }

  /** Bounds and orders the bodies: nearest drawn first, only the nearest few throwing shadows. */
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
      const b = athletes[i]!;
      for (const m of b.meshes) {
        m.renderOrder = nearer - 60;
        m.castShadow = b.lead || nearer < this.tier.casters;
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
  }

  private lights(heading: number): void {
    const { director: d, camera: c, key, fill } = this;
    // The patch of shadow stands still through play, so its edges never crawl.
    if (d.staged) key.target.position.set(d.look.x, 0, d.look.z);
    else key.target.position.set(heading * SHADE_AT, 0, 0);
    key.position.copy(this.from);
    if (this.setting.key.turns) key.position.x *= Math.cos(d.yaw);
    key.position.multiplyScalar(16).add(key.target.position);
    this.rim.position.set(9 * Math.cos(d.yaw), 7, -5);
    fill.position.copy(c.position).setY(c.position.y + 1.5);
    fill.target.position.copy(d.look);
  }

  render(): void {
    const p = this.parts;
    if (!p) return;
    if (this.lost) return;
    const now = performance.now(), ms = now - this.last;
    this.last = now;
    if (this.adaptive) this.pacer.frame(ms);
    p.post.scale = this.adaptive ? this.pacer.scale : 1;
    this.renderer.info.reset();
    p.post.render(this.scene, this.camera, !this.adaptive || this.pacer.relief < 1 || (this.frames++ & 1) === 0);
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
