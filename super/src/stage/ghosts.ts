import * as THREE from 'three';
import { OVERLAY, type Ramp, type Shared, uniform } from './shared';

type Uniforms = Record<string, THREE.IUniform>;
interface Source {
  geometry: THREE.BufferGeometry;
  uniforms: Uniforms;
  /** Geometry-bound uniforms as they were when that geometry was attached. */
  frozen: ReadonlyMap<string, unknown>;
  vertex: string;
}
type Through = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
interface Slot {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Lays down his depth first, so that each pixel of him is painted once. */
  mask: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  bones: THREE.DataTexture;
  born: number;
  life: number;
  real: boolean; goes: readonly [number, number];
  /** Whose shape it is, and where he stood. */
  man: number; x: number; z: number;
}

/** Metres the strokes of an afterimage stretch at most, and the share of the way to the man that they go. */
const CHASES = 1.7, SHORT_OF = 0.95;
/** Metres a man must have gone before his strokes begin to show, and show in full, how unevenly they trail off behind, and the share of their length over which they come to a point. */
const FLIES = [0.4, 0.8] as const, TAILS = 0.7, TAPERS = 0.4;
interface Spot { readonly x: number; readonly z: number }
/** Metres to the side of a man at which his afterimage begins to show, and shows in full. */
const CLEAR = [0.3, 0.65] as const;
/** How solid an afterimage is inside its outline, how deep its colour sinks towards ink, and the strokes in a metre of its height that fly after the man one by one. */
const FILLS = 0.82, INKED = 0.95, STROKES = 9;
/** How brightly a hidden man shows through those in front of him, how brightly the line round him, and how far out it lies as a share of the half height of the picture. */
const SOLID = 0.16, LINE = 2.1, WIDE = 0.009;
/** Metres they must be in front of him: men who are hold of him do not count. */
const NEARER = [0.8, 0.22] as const;
const PLAIN = '#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}';

/** Afterimages drawn from the athlete's own mesh in a pose it held a moment ago. */
export class Ghosts {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  private readonly sources: Source[] = [];
  private men: readonly Spot[] = [];

  constructor(private readonly size: number, private readonly shared: Shared) {}

  add(object: THREE.Object3D): void {
    const mesh = object as THREE.Mesh, depth = mesh.customDepthMaterial;
    const shader = { uniforms: {} as Uniforms, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: '' };
    if (mesh.isMesh && depth) depth.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    const skinned = shader.uniforms.uBones?.value instanceof THREE.DataTexture;
    const normal = shader.vertexShader.includes('vec3 turn(') ? 'turn(normal)' : 'normal';
    const vertex = (skinned ? shader.vertexShader : PLAIN)
      .replace('#include <common>', () => '#include <common>\nvarying vec3 vN, vW; varying float vHair; varying vec2 vRow; uniform vec3 uChase;')
      .replace('#include <project_vertex>', () => `float stroke = fract(sin(floor(transformed.y * ${STROKES.toFixed(1)}) * 12.9898) * 43758.5453);\nvec2 way = uChase.xy / max(length(uChase.xy), 0.001);\nfloat fore = length(uChase.xy) < 0.01 ? 1.0 : smoothstep(-0.7, 0.7, dot(normalize(${normal}).xz, way) + 0.3 * (stroke - 0.5));\nvRow = vec2(transformed.y * ${STROKES.toFixed(1)}, fore);\ntransformed.xz += uChase.xy * fore;\n#include <project_vertex>\nmvPosition.xyz *= 1.0 + 0.4 / max(0.6, -mvPosition.z); gl_Position = projectionMatrix * mvPosition;\nvN = normalize(${normal}); vW = transformed; vHair = ${skinned ? 'step(3.5, aKind.x)' : '0.0'};`);
    const frozen = new Map<string, unknown>();
    for (const k in shader.uniforms) if (k.startsWith('uMorph')) frozen.set(k, shader.uniforms[k]!.value);
    this.sources.push({ geometry: mesh.isMesh ? mesh.geometry : new THREE.BufferGeometry(), uniforms: skinned ? shader.uniforms : {}, frozen, vertex });
    if (skinned && !this.through.length) for (let i = 0; i < 2; i++) this.through.push(...this.silhouette(this.sources.at(-1)!));
    if (skinned) while (this.slots.length < this.size) this.slots.push(this.slot(this.sources.at(-1)!));
  }

  private held({ data, width, height }: { data: ArrayLike<number> | null; width: number; height: number }): THREE.DataTexture {
    return new THREE.DataTexture(new Float32Array(data!.length), width, height, THREE.RGBAFormat, THREE.FloatType);
  }

  private slot(from: Source): Slot {
    const uniforms: Uniforms = { uMain: uniform(new THREE.Color()), uGhost: uniform(new THREE.Vector4()), uChase: uniform(new THREE.Vector3()) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    const bones = this.held((from.uniforms.uBones!.value as THREE.DataTexture).image);
    uniforms.uBones = uniform(bones);
    const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms,
      vertexShader: from.vertex,
      fragmentShader: /* glsl */ `
        uniform vec3 uMain; uniform vec4 uGhost;
        varying vec3 vN, vW; varying float vHair; varying vec2 vRow;
        void main() {
          float age = uGhost.x, edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          float keep = smoothstep(0.04, 0.14, age) * uGhost.y * uGhost.w * (1.0 - smoothstep(0.35, 0.9, age));
          float tail = mix(${TAILS.toFixed(2)} * fract(sin(floor(vRow.x) * 12.9898) * 43758.5453), 1.0, smoothstep(0.1, 0.9, age));
          if (keep < 0.01 || abs(fract(vRow.x) - 0.5) * 2.0 > smoothstep(tail - 0.05, tail + ${TAPERS.toFixed(2)}, vRow.y)) discard;
          float rim = smoothstep(0.55, 0.9, edge) * (1.0 - step(0.01, vHair)), most = max(uMain.r, max(uMain.g, uMain.b));
          vec3 deep = mix(uMain, uMain * uMain / max(most, 0.001), 0.35) * ${INKED.toFixed(2)};
          gl_FragColor = vec4(mix(deep, mix(uMain, vec3(1.0), 0.65) * 1.5, rim), 1.0) * min(1.0, keep) * mix(${FILLS.toFixed(2)}, 0.8, rim);
        }`,
    }));
    const mask = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({ ...OVERLAY, uniforms, vertexShader: mesh.material.vertexShader, fragmentShader: mesh.material.fragmentShader, colorWrite: false, depthWrite: true }));
    for (const m of [mask, mesh]) { m.frustumCulled = m.matrixAutoUpdate = m.visible = false; m.renderOrder = m === mask ? 5.9 : 6; this.group.add(m); }
    return { mesh, mask, bones, born: 0, life: 0, real: false, goes: [0, 0], man: 0, x: 0, z: 0 };
  }

  /** The shapes of the raider and of the player's man, drawn only where somebody stands in front of them. */
  readonly through: Through[] = [];

  /** One flat tint on what is nearer than he is. Each pixel takes it once, because it leaves behind the alpha of 1 that his own pixels carry. */
  /** His shape, and a wider one that shows only outside the first: the alpha that the first leaves behind shuts it out. */
  private silhouette(from: Source): readonly Through[] {
    const uniforms: Uniforms = { uMain: uniform(new THREE.Color()), uPower: uniform(0), uNearer: uniform(NEARER[0]) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    return [[0, SOLID], [WIDE, LINE]].map(([wide, bright], order) => {
      const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
        ...OVERLAY,
        blendSrc: THREE.OneMinusDstAlphaFactor,
        blendDst: THREE.DstAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.ZeroFactor,
        depthFunc: THREE.GreaterDepth,
        uniforms,
        vertexShader: 'uniform float uNearer;\n' + from.vertex.replace(/mvPosition\.xyz \*= .*\n/, `gl_Position = projectionMatrix * mvPosition;\nvec4 before = projectionMatrix * (mvPosition + vec4(0.0, 0.0, uNearer * step(0.0, transformed.y), 0.0));\ngl_Position.z = before.z / before.w * gl_Position.w;\n`)
          .replace(/(vW = transformed;)/, `$1 vec2 off = (viewMatrix * vec4(vN, 0.0)).xy; gl_Position.xy += off / max(length(off), 0.001) * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * ${wide!.toFixed(4)} * gl_Position.w;`),
        fragmentShader: `uniform vec3 uMain; uniform float uPower;\nvoid main() { gl_FragColor = vec4(uMain * ${bright!.toFixed(2)} * uPower, 1.0); }`,
      }));
      mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
      mesh.renderOrder = 5 + order * 0.1;
      this.group.add(mesh);
      return mesh;
    });
  }

  /** Keeps the shape of player `index` showing through the men in front of him. */
  reveal(slot: 0 | 1, index: number, ramp: Ramp, power: number, held = false): void {
    const from = this.sources[index];
    const pair = this.through.slice(slot * 2, slot * 2 + 2), shows = power > 0.01 && !!from?.uniforms.uBones, u = pair[0]?.material.uniforms;
    for (const mesh of pair) { mesh.visible = shows; if (shows) mesh.geometry = from!.geometry; }
    if (!shows || !u) return;
    for (const k in from!.uniforms) if (u[k]) u[k].value = from!.uniforms[k]!.value;
    for (const [k, v] of from!.frozen) if (u[k]) u[k].value = v;
    (u.uMain!.value as THREE.Color).copy(ramp.main);
    u.uPower!.value = power;
    u.uNearer!.value = NEARER[held ? 1 : 0];
  }

  /** `goes` is how far, in metres, it slides on along x and z while it fades. */
  spawn(index: number, ramp: Ramp, life: number, power: number, real = false, goes: readonly [number, number] = [0, 0]): void {
    const from = this.sources[index];
    if (!from?.uniforms.uBones || !this.slots.length) return;
    let s = this.slots[0]!;
    for (const q of this.slots) {
      if (q.life <= 0) { s = q; break; }
      if (q.born + q.life < s.born + s.life) s = q;
    }
    const u = s.mesh.material.uniforms;
    for (const k in from.uniforms) if (k !== 'uBones' && u[k]) u[k].value = from.uniforms[k]!.value;
    for (const [k, v] of from.frozen) if (u[k]) u[k].value = v;
    (s.bones.image.data as Float32Array).set((from.uniforms.uBones.value as THREE.DataTexture).image.data as Float32Array);
    s.bones.needsUpdate = true;
    s.mesh.geometry = s.mask.geometry = from.geometry;
    (u.uMain!.value as THREE.Color).copy(ramp.main);
    s.man = index; s.x = this.men[index]?.x ?? 0; s.z = this.men[index]?.z ?? 0;
    s.real = real;
    s.goes = goes;
    s.born = real ? this.shared.time.value : this.shared.worldTime.value;
    s.life = life;
    (u.uGhost!.value as THREE.Vector4).set(0, power, (s.born * 7.3) % 1, 1);
  }

  /** A shape shows as far as it stands clear of the man himself, seen from `eye`, and never in front of him. */
  update(eye: Spot, men: readonly Spot[]): void {
    this.men = men;
    for (const s of this.slots) {
      const age = s.life > 0 ? ((s.real ? this.shared.time.value : this.shared.worldTime.value) - s.born) / s.life : 1;
      if (age >= 1 || age < 0) s.life = 0;
      s.mesh.visible = s.mask.visible = s.life > 0;
      const far = 1 - (1 - age) ** 3;
      for (const m of [s.mask, s.mesh]) { m.matrix.setPosition(s.goes[0] * far, 0, s.goes[1] * far); m.matrixWorldNeedsUpdate = true; }
      (s.mesh.material.uniforms.uGhost!.value as THREE.Vector4).setX(age).setW(this.apart(s, eye, s.goes[0] * far, s.goes[1] * far));
      const man = this.men[s.man], chase = s.mesh.material.uniforms.uChase!.value as THREE.Vector3;
      if (!man || s.goes[0] || s.goes[1]) { chase.setScalar(0); continue; }
      const dx = (man.x - s.x) * SHORT_OF, dz = (man.z - s.z) * SHORT_OF, long = Math.hypot(dx, dz), near = Math.min(1, CHASES / (long || 1)), seen = s.mesh.material.uniforms.uGhost!.value as THREE.Vector4;
      seen.w *= THREE.MathUtils.smoothstep(long, ...FLIES);
      chase.set(dx * near, dz * near, age);
    }
  }

  private apart(s: Slot, eye: Spot, dx: number, dz: number): number {
    const m = this.men[s.man];
    if (!m) return 1;
    const x = m.x - eye.x, z = m.z - eye.z, l = Math.hypot(x, z) || 1, gx = s.x + dx - m.x, gz = s.z + dz - m.z;
    return THREE.MathUtils.smoothstep(Math.abs(gx * z - gz * x) / l, CLEAR[0], CLEAR[1]) * THREE.MathUtils.smoothstep((gx * x + gz * z) / l, -1.2, -0.3);
  }

  clear(): void {
    for (const s of this.slots) s.life = 0;
  }
}
