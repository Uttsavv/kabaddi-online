import * as THREE from 'three';
import type { GameEvent, PlayerView, Pose, Quality, RaidView, Side } from '../contract';
import { athleteGlobals } from '../athlete/shader';
import { Arena, parseArena } from './arena';
import { Crowd } from './crowd';
import { Director } from './director';
import { Effects } from './effects';
import { CLOSING, Floor, REACH } from './floor';
import { Ghosts } from './ghosts';
import { Pacer } from './pace';
import { Particles } from './particles';
import { Post } from './post';
import { Ribbons } from './ribbons';
import { JOINT, Shades } from './shades';
import { layered } from './surface';
import { ALPHA, PHANTOM, TEXTURE_FILES, TIERS, clamp, damp, makeShared, ramp, smooth, uniform, type Shared, type StageTextures, type Tier } from './shared';

export type { Shared } from './shared';
const PALE = new THREE.Color(1, 1, 1);
export { TEAM, PHANTOM } from './shared';

/** How fast the speed lines wear off while the rush lasts, how fast they are fresh again after it, and how much of them wears off. */
const WEARS = [5, 1.2, 0.9] as const;
/** Seconds the hall stays dark after a catch. */
const HUSHES = 0.6;
/** The same for the marks on the floor after a touch. */
const HUSHED_FLOOR = 0.2;
/** How bright the edges of a raider glow in his own colour while men pile on him. */
const OUTLINED = 1.6;
/** How far everybody else is dimmed while the raider is held, so that the eye finds him. */
const SHADED = 0.5;
/** Seconds the boards stay wordless after the last defender in reach. */
const WORDLESS = 1.5;
const MASKED = [['hips', 'chest'], ['chest', 'head'], ['upperArmL', 'foreArmL'], ['upperArmR', 'foreArmR'], ['foreArmL', 'handL'], ['foreArmR', 'handR'], ['thighL', 'calfL'], ['thighR', 'calfR'], ['calfL', 'footL'], ['calfR', 'footR']] as const;
const MAX_ATHLETES = 14;
/** Shares of the opening by which the colour is gone, the light goes, all is black, and the line of light starts. */
const DRAIN = { drained: 0.5, falls: 0.3, black: 0.58, line: 0.66 } as const;
const V = new THREE.Vector3(), W = new THREE.Vector3();
const NEUTRAL = new THREE.Color(0.35, 0.5, 1), COLD = new THREE.Color(0.35, 0.2, 1), MIX = new THREE.Color();

/** Acts in which a man is part of the fight and stays solid. */
const BUSY: ReadonlySet<string> = new Set(['windup', 'tackle', 'hold', 'whiff']);
/** Metres from the raider within which a teammate of those who hold him belongs to the picture of the pile. */
const AMONG = 2;
/** What a tackler does in the picture in which the raider beats him. */
const BEATEN: ReadonlySet<PlayerView['act']> = new Set(['stagger', 'whiff', 'rise', 'blown', 'tackle', 'hold', 'down', 'dejected']);
/** What a raider does under other men, who then stay in front of him. */
const HELD_DOWN: ReadonlySet<string> = new Set(['struggle', 'pinned', 'down']);
/** The part of the depth range that a man drawn over everyone gets. */
const IN_FRONT = 0.02;
/** Metres from the raider within which the man he reaches for is solid before the hand lands. */
const REACHED = 2;
/** Seconds a man stays gone or solid before he may change again. */
const DWELLS = 0.6;
/** How far a man who covers the player's man thins out: a whole step of the samples, or he would be drawn in dots. */
const THINS = 1;
/** A man this close to the player's man, in metres, is part of the action and stays, unless he is this close to the camera. */
const BESIDE = 1.1, LENS = 1.7;
/** Metres from the player's man, while he holds, within which a teammate who comes to help stays in the picture. */
const HELPS = 2.5;
/** The share of a held raider that a man right beside him may hide before he thins out. */
const CROWDS = 0.85;
/** The same while his man is held, when the camera comes in close and must see him. */
const LOOMS = 1.6;
/** The same for a man who has no part in it: beside the raider in the picture, in front of him, and during a hold. */
const STANDS = [2.2, 2.2, 2.4] as const;
/** Metres from a pinned raider within which those who brought him down stay in the picture. */
const ONLOOKS = 2.8;
/** While the player defends, a man this close to the raider, in metres, is part of the fight, and stays unless he is this close to the camera. */
const PILED = [1.8, 1.2] as const;
/** The share of a caught raider that a man may cover to come back into the picture. */
const STEPS_ASIDE = 0.15;
/** Square metres the camera moves in one picture only when it cuts. */
const CUTS = 0.5;
/** How much wider the space in front of a held man is kept clear: he lies across the picture, and the camera is close. */
const SPRAWLS = 1.6;
interface Body {
  object: THREE.Object3D;
  meshes: THREE.Mesh[];
  sphere: THREE.Sphere;
  veil: THREE.IUniform<number>;
  /** How far he is thinned out because he covers the player's man. */
  thin: number;
  /** 1 when the director wants him out of the picture. */
  away: number;
  /** Whether he is gone, and for how long he has been as he is. */
  gone: boolean;
  /** Whether he was out of the picture when the raid ended, and would stand before the raider if he came back. */
  blocks: boolean;
  since: number;
  /** How far his colour drains once he is touched, the flash of the touch itself, how far he steps back out of the light, and red while he comes for the player. */
  tell: THREE.IUniform<THREE.Vector4>;
  /** The light on his edges. */
  glow: THREE.IUniform<THREE.Color>;
  lead: boolean;
  /** Drawn over everyone, as in a comic panel. */
  foremost: boolean;
  /** His share of the figure mask: 1 when the picture is about him, and a little less for each next man of a pile, so that the ink can draw the seam between them. */
  mark: number;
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
  private readonly rimWarm = new THREE.DirectionalLight(0xff8a48, 1.5);
  private readonly rimCool = new THREE.DirectionalLight(0x4aa2ff, 1.9);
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
  /** Which way the orange end lies on screen: 1 left, -1 right. */
  private split = 1;
  private parts: Loaded | null = null;
  private width = 844;
  private height = 390;
  private dpr = 1;
  private beat = 0;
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
    s.camera.left = s.camera.bottom = -5.2;
    s.camera.right = s.camera.top = 5.2;
    s.camera.near = 1;
    s.camera.far = 24;
    s.bias = -0.0006;
    s.normalBias = 0.02;
    s.intensity = 0.85;
    s.radius = 3;
    this.rimWarm.position.set(-9, 4, 2);
    this.rimCool.position.set(9, 4, -2);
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
    tex.surface = layered(tex.surface, this.tier.surface);
    const data = parseArena(bin);
    const arena = new Arena(data, tex, this.shared, Math.min(this.tier.anisotropy, this.renderer.capabilities.getMaxAnisotropy()));
    const crowd = new Crowd(data.seats, tex, this.shared, this.tier.crowd);
    const particles = new Particles(this.tier.particles, tex, this.shared);
    const ribbons = new Ribbons(tex);
    const shades = new Shades(tex, this.shared);
    const floor = new Floor(this.shared);
    const ghosts = new Ghosts(this.tier.ghosts, this.shared);
    const effects = new Effects(particles, ribbons, shades, ghosts, this.shared);
    const post = new Post(this.renderer, tex, this.tier, this.shared.time);
    crowd.mesh.renderOrder = -2;
    this.scene.add(arena.group, crowd.mesh);
    this.light();
    this.scene.add(floor.mesh, ghosts.group, shades.mesh, ribbons.mesh, particles.mesh, effects.paper.mesh);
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
    const { excitement, show, spot, wordless } = this.shared, was = [excitement.value, show.value, spot.value.z, wordless.value] as const;
    [excitement.value, show.value, spot.value.z, wordless.value] = [0.25, 1, 0, 0];
    const gen = new THREE.PMREMGenerator(this.renderer);
    const env = gen.fromScene(this.scene, 0.02, 0.1, 80);
    [excitement.value, show.value, spot.value.z, wordless.value] = was;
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
    const { shades, ribbons, particles, floor, ghosts, effects } = p;
    const all = [shades.mesh, ribbons.mesh, particles.mesh, floor.mesh, effects.paper.mesh, ...ghosts.slots.map((s) => s.mesh), ...ghosts.through], skins = new Set<THREE.Material>();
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
    this.renderer.setClearColor(0x000000, 0);
    if (!this.parts) return;
    this.light();
    await this.onRestore?.();
    await this.warm();
    this.last = 0;
    this.lost = false;
  }

  /** Athletes go in the same order as `raid.players`. */
  addAthlete(object: THREE.Object3D, team: Side): void {
    const body: Body = { object, meshes: [], sphere: new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.35), veil: uniform(0), tell: uniform(new THREE.Vector4(0, 0, 0, 0)), glow: uniform(new THREE.Color(0, 0, 0)), lead: false, blocks: false, foremost: false, mark: ALPHA.body, thin: 0, gone: false, since: 1, away: 0 };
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

  /** Opaque athlete materials write a constant alpha that the post pass reads as its figure mask, and can thin out smoothly. */
  private stamp(mesh: THREE.Mesh, body: Body): void {
    const layers = (this.parts?.post.format ?? this.tier).samples || 1;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m.transparent) continue;
      m.alphaToCoverage = layers > 1;
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.OneFactor;
      m.blendDst = THREE.ZeroFactor;
      m.blendSrcAlpha = THREE.ConstantAlphaFactor;
      m.blendDstAlpha = THREE.ZeroFactor;
      const build = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.customProgramCacheKey = () => `${key}|veil|tell`;
      m.onBeforeCompile = (s: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
        build.call(m, s, r);
        s.uniforms.uVeil = body.veil;
        s.uniforms.uTell = body.tell;
        s.uniforms.uGlow = body.glow;
        const shaped = s.fragmentShader.includes('#include <normal_pars_fragment>');
        s.fragmentShader = s.fragmentShader.replace('void main() {', () => `uniform float uVeil;
          uniform vec4 uTell;
          uniform vec3 uGlow;
          void main() {
            float shows = 1.0;
            if (uVeil > 0.004) {
              vec2 at = floor(mod(gl_FragCoord.xy, 2.0));
              shows = floor((1.0 - uVeil) * ${layers}.0 + (at.x == at.y ? at.x * 0.25 : 0.5 + at.x * 0.25) + 0.125) / ${layers}.0;
              if (shows <= 0.0) discard;
            }`);
        const edge = shaped ? 'pow(1.0 - clamp(abs(normalize(vNormal).z), 0.0, 1.0), 2.5)' : '0.25';
        s.fragmentShader = s.fragmentShader.replace(/}\s*$/, () => `
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(dot(gl_FragColor.rgb, vec3(0.25, 0.65, 0.10))) * 0.35, uTell.z);
            gl_FragColor.a = shows;
            float tell = ${edge};
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.55, 0.15))), gl_FragColor.rgb, 0.7) * 0.4, uTell.x * (1.0 - uTell.w));
            gl_FragColor.rgb += vec3(1.0, 0.82, 0.6) * tell * tell * 1.8 * uTell.y;
            gl_FragColor.rgb += vec3(1.0, 0.06, 0.03) * 2.2 * smoothstep(0.5, 0.85, tell) * uTell.w;
            gl_FragColor.rgb += uGlow * smoothstep(0.12, 0.6, tell);
          }`);
      };
    }
    const before = mesh.onBeforeRender;
    mesh.onBeforeRender = (...a) => {
      before.apply(mesh, a);
      if (!a[4].transparent) a[4].blendAlpha = body.mark;
      if (body.foremost) a[0].getContext().depthRange(0, IN_FRONT);
    };
    const after = mesh.onAfterRender;
    mesh.onAfterRender = (...a) => {
      after.apply(mesh, a);
      if (body.foremost) a[0].getContext().depthRange(0, 1);
    };
  }

  /** How clearly the raider and the player's man show through men in front of them. */
  private shown = 0;
  private wordless = 0;
  /** The player the camera belongs to while his side defends, or -1 to follow the raider. */
  follow = -1;
  /** The player a touch or grab would land on now, or -1. */
  target = -1;

  /** Forgets the last raid, so the next frame is a clean cut. */
  reset(): void {
    this.director.reset();
    this.parts?.effects.reset();
    this.parts?.floor.clear();
  }

  update(raid: RaidView, events: readonly GameEvent[], poses: readonly Pose[], realDt: number): void {
    const p = this.parts;
    if (!p) return;
    const dt = clamp(realDt, 0, 0.1), s = this.shared;
    if (raid.tick < this.tick || (raid.phase === 'intro' && this.phase !== 'intro')) this.reset();
    this.phase = raid.phase;
    this.tick = raid.tick;
    s.time.value += dt;
    s.worldTime.value += dt * clamp(raid.flow, 0, 1.5);
    s.danger.value = damp(s.danger.value, raid.danger, 6, dt);
    p.effects.lens.copy(this.camera.matrixWorld);
    p.effects.unseen = this.unseen;
    p.effects.wide = this.camera.aspect * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    p.effects.update(raid, events, poses, dt);
    this.director.aspect = this.width / this.height;
    for (let i = 0; i < raid.players.length && i < MAX_ATHLETES; i++) {
      const w = poses[i]?.world;
      this.director.chest[i] = w ? Math.atan2(w[JOINT.upperArmL]! - w[JOINT.upperArmR]!, w[JOINT.upperArmR + 2]! - w[JOINT.upperArmL + 2]!) : NaN;
      this.director.heads[i * 2] = w?.[JOINT.head] ?? NaN;
      this.director.heads[i * 2 + 1] = w?.[JOINT.head + 2] ?? NaN;
    }
    this.director.follow = this.follow;
    this.director.target = this.target;
    this.director.update(raid, events, dt);
    this.frameCamera();
    let raider: PlayerView | undefined, pose: Pose | undefined;
    for (let i = 0; i < raid.players.length; i++) if (raid.players[i]!.raider) { raider = raid.players[i]; pose = poses[i]; }
    this.lights(raid, raider, dt);

    for (const e of events) if (e.kind === 'tag') this.marked = e.target;
    this.sort(raid, poses, dt);
    p.ribbons.update(s.worldTime.value, dt);
    const preyAt = poses[raid.players.findIndex((q) => q.raider)]?.world;
    p.shades.won = raid.phase === 'result';
    p.shades.update(this.camera, dt, (id) => (this.unseen[raid.players.findIndex((q) => q.id === id)] ?? 0) > 0.5, (id) => raid.players.some((q) => q.id === id && q.act === 'hold'), preyAt, raid.players.flatMap((q, i) => {
      const w = poses[i]?.world;
      return w && preyAt && !q.raider && (q.act === 'hold' || q.act === 'tackle' || q.act === 'windup') && Math.hypot(w[0]! - preyAt[0]!, w[2]! - preyAt[2]!) < AMONG ? [w] : [];
    }));
    if (this.director.cut) p.ghosts.clear();
    p.ghosts.update(this.camera.position, raid.players);
    const lead = raid.players.findIndex((q) => q.raider), held = raid.players.some((q) => q.act === 'hold'), seen = (raid.phase === 'raid' ? this.director.staged !== 'hero' : raid.phase === 'result' && !this.director.staged) && !raid.still && !p.effects.ink;
    this.shown = p.effects.ink ? 0 : damp(this.shown, seen && !held ? 1 : 0, held ? 30 : 14, dt);
    p.ghosts.reveal(0, lead, ramp(raid.players[lead]?.side ?? 0), this.shown);
    p.ghosts.reveal(1, this.follow === lead ? -1 : this.follow, ramp(raid.players[this.follow]?.side ?? 0), this.shown);
    p.floor.update(raid, poses, dt, this.follow, this.target, this.unseen);
    p.floor.flush();
    this.tell(raid, events, dt);
    p.particles.flush();
    this.screen(raid, raider, pose, dt);
  }

  /** How used the eye is to the speed lines, 0 to 1. */
  private wears = 0;
  /** Seconds the hall still stays dark after a catch. */
  private hush = 0;

  /** Whose moment it is: the man just touched, or the men in the grip. */
  private hit = -1;
  /** The man last touched, until the ink picture of it is over. */
  private marked = -1;

  private tell(raid: RaidView, events: readonly GameEvent[], dt: number): void {
    this.hush = Math.max(0, this.hush - dt);
    if (events.some((e) => e.kind === 'raidEnd' && e.result === 'caught')) this.hush = HUSHES;
    const live = raid.phase === 'raid', caught = raid.players.some((q) => q.raider && q.act === 'struggle'), crowd = raid.players.filter((q) => q.act === 'hold').length;
    for (const e of events) if (e.kind === 'tag') { this.parts?.floor.hush(HUSHED_FLOOR); this.hit = e.target; const b = this.athletes[e.target]; if (b) b.tell.value.y = 1; }
    if (!raid.still || caught) this.hit = -1;
    for (let i = 0; i < this.athletes.length && i < raid.players.length; i++) {
      const q = raid.players[i]!, t = this.athletes[i]!.tell.value;
      const apart = raid.still && this.hit >= 0 && !q.raider && i !== this.hit ? 0.75 : 0;
      t.x = damp(t.x, live && caught && !q.raider ? SHADED : live && q.touched ? 0.5 : 0, live ? 8 : 4, dt);
      t.y = damp(t.y, raid.still && i === this.hit ? 0.8 : 0, 5, dt);
      t.z = damp(t.z, apart, apart > t.z ? 22 : 4, dt);
      const comes = live && !caught && !q.touched && raid.warning?.by === i && raid.warning.eta < CLOSING[1] ? 1 : 0;
      t.w = damp(t.w, comes, comes ? 25 : q.touched ? 60 : 8, dt);
      const { value: glow } = this.athletes[i]!.glow, lit = live && q.raider && caught && crowd > 1 ? OUTLINED : 0, { main } = ramp(q.side);
      glow.setRGB(damp(glow.r, main.r * lit, 8, dt), damp(glow.g, main.g * lit, 8, dt), damp(glow.b, main.b * lit, 8, dt));
    }
  }

  /** Bounds and orders the bodies: nearest drawn first, only the nearest few reflected. */
  /** How squarely he stands between the camera and the player's man. */
  private covers(i: number, own: PlayerView): number {
    const e = this.camera.position, him = this.athletes[i]!.sphere.center, me = this.athletes[own.id]!.sphere.center, x = me.x - e.x, z = me.z - e.z, far = Math.hypot(x, z) || 1, dx = him.x - e.x, dz = him.z - e.z, held = own.act === 'struggle' || own.act === 'pinned';
    const wide = held ? SPRAWLS : 1;
    return smooth(0.6 * wide, 0.3 * wide, Math.abs(dx * z - dz * x) / far) * smooth(held ? 0.1 : 0.25, held ? 0.3 : 0.6, far - (dx * x + dz * z) / far);
  }

  private among(i: number, prey: number, poses: readonly Pose[]): boolean {
    const a = poses[i]?.world, b = poses[prey]?.world;
    return !!a && !!b && Math.hypot(a[JOINT.hips]! - b[JOINT.hips]!, a[JOINT.hips + 2]! - b[JOINT.hips + 2]!) < AMONG;
  }

  private readonly unseen = new Float32Array(MAX_ATHLETES);
  /** Where the camera was in the last picture. */
  private readonly stoodAt = new THREE.Vector3();

  private sort(raid: RaidView, poses: readonly Pose[], dt: number): void {
    const own = raid.players[this.follow];
    const { athletes, order, camera } = this, n = Math.min(athletes.length, raid.players.length, MAX_ATHLETES);
    const held = own?.act === 'struggle' || own?.act === 'pinned', grips = own?.act === 'hold', cuts = this.stoodAt.distanceToSquared(camera.position) > CUTS;
    this.stoodAt.copy(camera.position);
    const caught = own?.raider ? undefined : athletes[raid.players.findIndex((q) => q.raider)]?.sphere.center;
    const prey = raid.players.find((q) => q.raider);
    if (this.parts!.effects.ink <= 0 && !raid.still) this.marked = -1;
    const slips = this.shared.phantom.value > 0.3 ? raid.players.find((q) => q.raider) : undefined;
    for (let i = 0; i < n; i++) {
      const b = athletes[i]!, q = raid.players[i]!, h = poses[i]?.hips, busy = BUSY.has(q.act) && !(held && q.act === 'windup');
      const { ink, inkPack } = this.parts!.effects;
      b.lead = (ink > 0 && inkPack ? q.act === 'hold' || !!prey && q.side !== prey.side && this.among(i, raid.players.indexOf(prey), poses) : q.raider) || !ink && (q.id === raid.players[this.follow]?.id || raid.still && i === this.hit);
      b.mark = b.lead ? ALPHA.raider - (ink > 0 && inkPack ? 0.01 * (i % 7) : 0) : ink > 0 && (inkPack ? q === prey : this.marked >= 0 ? i === this.marked : !!prey && q.side !== prey.side && BEATEN.has(q.act) && this.among(i, raid.players.indexOf(prey), poses)) ? ALPHA.prey : ALPHA.body;
      b.foremost = q.raider && ink > 0 && !inkPack && !HELD_DOWN.has(q.act);
      const struck = raid.still && this.hit >= 0 && i !== this.hit && !q.raider ? raid.players[this.hit] : undefined;
      b.thin = damp(b.thin, own && raid.phase === 'raid' && (!b.lead || slips && !q.raider) && Math.max(busy || grips && q.side === own.side ? 0 : this.covers(i, own), slips && q.act !== 'hold' ? this.covers(i, slips) : 0, struck ? this.covers(i, struck) : 0) > (b.thin > 0.3 ? 0.15 : held && Math.hypot(q.x - own.x, q.z - own.z) < BESIDE ? CROWDS : 0.45) ? THINS : 0, cuts ? 1e3 : 45, dt);
      if (Math.abs(b.thin - THINS) < 0.04) b.thin = THINS;
      const far = Math.hypot(b.sphere.center.x - camera.position.x, b.sphere.center.z - camera.position.z);
      const beside = own && raid.phase === 'raid' && far > (caught && Math.hypot(b.sphere.center.x - caught.x, b.sphere.center.z - caught.z) < PILED[0] ? PILED[1] : busy || Math.hypot(q.x - own.x, q.z - own.z) < (grips && q.side === own.side ? HELPS : BESIDE) ? q.act === 'hold' ? PILED[1] : held ? LOOMS : LENS : held ? STANDS[2] : this.covers(i, own) > 0.2 ? STANDS[1] : STANDS[0]);
      const stays = raid.phase === 'result' && prey?.act === 'pinned' && Math.hypot(q.x - prey.x, q.z - prey.z) < ONLOOKS && this.covers(i, prey) < 0.45 && this.director.staged !== 'hero' && this.director.staged !== 'finale' && far > PILED[1];
      const meant = !!prey && raid.phase === 'raid' && (i === this.marked || prey.target === q.id && (prey.act === 'strike' || prey.act === 'feint')) && Math.hypot(q.x - prey.x, q.z - prey.z) < REACHED;
      if ((beside || meant) && !struck) b.thin = 0;
      const veil = q === own && raid.phase === 'raid' || beside || stays || meant ? 0 : this.director.veil[i]!;
      b.away = clamp(damp(b.away, veil > (b.away > 0.5 ? 0.18 : 0.32) ? 1.02 : 0, cuts ? 1e3 : 45, dt), 0, 1);
      b.since = cuts ? 1 : b.since + dt;
      if (raid.phase === 'raid') b.blocks = b.gone && q !== own;
      else if (b.blocks && (cuts || ink <= 0 && (!prey || this.covers(i, prey) < STEPS_ASIDE))) b.blocks = false;
      if (b.blocks && raid.phase !== 'raid') b.away = 1;
      const gone = Math.max(b.thin, b.away) > 0.5;
      if (raid.phase !== 'raid') { b.gone = gone; b.since = DWELLS; }
      else if (gone !== b.gone && (b.since > DWELLS || beside || struck || meant)) { b.gone = gone; b.since = cuts || !gone && (busy || meant) ? DWELLS / 2 : 0; }
      b.veil.value = this.unseen[i] = raid.phase !== 'raid' ? ink > 0 ? gone ? 1 : 0 : Math.max(b.thin, b.away) : b.gone ? Math.min(1, b.since * 20) : Math.max(0, 1 - b.since * 20);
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
        m.castShadow = b.veil.value < 0.5;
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
    const ph = s.phantom.value;
    this.key.intensity = 3.1 * (1 - 0.25 * ph);
    const spot = s.spot.value, on = raider && raid.phase === 'raid' ? 1 - ph : 0;
    spot.set(spot.z < 0.05 ? x : damp(spot.x, x, 9, dt), spot.z < 0.05 ? z : damp(spot.y, z, 9, dt), damp(spot.z, on, 3, dt));
    s.spotColor.value.setRGB(1, 0.92, 0.8).lerp(ramp(raid.raidingSide).hot, 0.35);
    this.edges(dt);
    this.energy.position.copy(s.energyPoint.value).addScaledVector(V.set(fx, 0.55, fz), 1.15);
    this.energy.color.copy(s.energyColor.value).lerp(MIX.setRGB(1, 0.85, 0.7), 0.25);
    this.energy.intensity = s.energy.value * 6;
    const d = this.director, team = d.staged === 'finale', fill = team ? 1 : d.staged === 'hero' || d.staged === 'film' ? d.focus : d.staged === 'clinch' && !raid.still ? 0.8 : 0;
    if (fill > 0.01) {
      this.energy.position.lerpVectors(d.look, d.position, 0.55).setY(2.1);
      this.energy.color.setRGB(1, 0.86, 0.72);
      this.energy.intensity = (team ? 15 : 7) * fill;
      if (team) this.energy.position.z += 3.2;
    }
    this.energy.distance = team ? 14 : 7;
    MIX.copy(NEUTRAL).lerp(ramp(raid.raidingSide).main, smooth(0.45, 0.9, s.excitement.value) * 0.9).lerp(COLD, ph);
    s.show.value = damp(s.show.value, raid.phase === 'raid' ? 0 : 1, 3, dt);
    const reached = raid.phase === 'raid' && raider && raid.players.some((q) => q.side !== raider.side && q.onMat && Math.hypot(q.x - x, q.z - z) < REACH);
    this.wordless = reached ? WORDLESS : Math.max(0, this.wordless - dt);
    s.wordless.value = this.wordless > 0 ? 1 : 0;
    p.arena.update(MIX, 1);
    p.crowd.wash.value.lerp(MIX, Math.min(1, dt * 4));
  }

  /** The orange end lights one edge of every man and the blue end the other, wherever the camera stands. */
  private edges(dt: number): void {
    const { uRimDirA, uRimDirB, uRimA, uRimB, uRimStrength, uBounce, uFill } = athleteGlobals;
    const right = this.camera.matrixWorld.elements[0]!;
    this.split = this.director.cut ? Math.sign(right) || 1 : damp(this.split, clamp(right * 4, -1, 1), 4, dt);
    uRimDirA.value.set(-0.85 * this.split, 0.4, -0.42).normalize();
    uRimDirB.value.set(0.85 * this.split, 0.4, -0.42).normalize();
    uRimA.value.setRGB(1.5, 0.52, 0.12);
    uRimB.value.setRGB(0.16, 0.72, 1.6);
    uRimStrength.value = 1.2;
    uBounce.value.setRGB(0.30, 0.46, 1.05);
    uFill.value.setRGB(0.26, 0.29, 0.44);
  }

  project(x: number, y: number, z: number, out: THREE.Vector2): boolean {
    W.set(x, y, z).project(this.camera);
    out.set(W.x * 0.5 + 0.5, W.y * 0.5 + 0.5);
    return W.z < 1;
  }

  private readonly q = new THREE.Vector2();

  private screen(raid: RaidView, r: PlayerView | undefined, pose: Pose | undefined, dt: number): void {
    const { zone, still } = raid, { effects: e, post } = this.parts!, L = post.look, s = this.shared, d = this.director, q = this.q;
    if (r) {
      const h = pose ? pose.world[JOINT.chest + 1]! : 1.1;
      this.project(r.x, h, r.z, q);
      L.focus.value.set(clamp(q.x, 0.15, 0.85), clamp(q.y, 0.2, 0.8));
    }
    L.speed.value = d.cut ? 0 : e.rip;
    const strike = r?.act === 'strike' && r.charge > 0.4 ? 0.25 + 0.4 * r.charge : 0;
    const rushes = d.staged === 'hero' || zone > 0 ? 0 : Math.max(r?.awake ? 0.4 * smooth(0.6, 1, d.rush) : 0, strike, e.slipped ? 0.45 : 0, e.breaking * 0.7, s.phantom.value * 0.35);
    this.wears = damp(this.wears, rushes > 0.05 ? 1 : 0, rushes > 0.05 ? WEARS[0] : WEARS[1], dt);
    L.lines.value = damp(L.lines.value, rushes * (1 - WEARS[2] * this.wears), 12, dt);
    if (r) L.linesColor.value.copy(s.phantom.value > 0.5 ? PHANTOM.hot : ramp(r.side).hot).lerp(PALE, 0.25);
    L.dof.value = 0.55 + 0.45 * d.focus;
    L.heat.value = damp(L.heat.value, r?.awake ? 0.7 : 0, 8, dt);
    L.ink.value = e.ink;
    L.inkLaid.value = e.inkLaid;
    if (e.ink === 1 || e.ink === 2) this.parts!.shades.mesh.visible = false;
    L.inkColor.value.copy(e.inkColor);
    L.inkMan.value.copy(e.inkMan);
    L.inkPrey.value.copy(e.inkPrey);
    L.inkPack.value = e.inkPack ? 1 : 0;
    this.project(e.inkAt.x, e.inkAt.y, e.inkAt.z, L.inkCenter.value);
    L.flash.value = e.flash;
    L.flashColor.value.copy(s.phantom.value > 0.5 ? PHANTOM.main : s.hitColor.value);
    L.phantom.value = s.phantom.value;
    L.zone.value = raid.opening > 0 ? 1 : damp(L.zone.value, zone > 0 ? 1 : 0, zone > 0 ? 7 : 5, dt);
    const gone = raid.opening > 0 ? 1 - raid.opening : 0;
    L.drain.value = smooth(0, DRAIN.drained, gone);
    L.dark.value = smooth(DRAIN.falls, DRAIN.black, gone);
    L.line.value = 1.1 * smooth(DRAIN.line, 1, gone);
    if (gone > 0 && r && pose) {
      this.project(pose.world[JOINT.head]!, pose.world[JOINT.head + 1]! + 0.09, pose.world[JOINT.head + 2]!, q);
      L.lineAt.value.set(clamp(q.x, 0.2, 0.8), clamp(q.y, 0.3, 0.75));
      L.lineColor.value.copy(ramp(r.side).main);
    }
    const dim = this.hush > 0 ? 0.85 : still && (!d.staged || d.staged === 'clinch' || d.staged === 'film') ? (r?.act === 'struggle' ? 0.6 + 0.3 * e.fury : 1) : 0.75 * e.fury;
    L.still.value = damp(L.still.value, dim, dim > L.still.value ? 18 : 15, dt);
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

    const danger = d.staged ? 0 : s.danger.value;
    this.beat = (this.beat + dt * (1.1 + 1.5 * danger)) % 1;
    const b = this.beat;
    L.beat.value = Math.exp(-b * 9) + 0.65 * Math.exp(-Math.max(0, b - 0.24) * 11) * (b > 0.24 ? 1 : 0);
    L.danger.value = 0.35 * danger;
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
