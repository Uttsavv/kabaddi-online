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

interface Spot { readonly x: number; readonly z: number }
/** Metres to the side of a man at which his afterimage begins to show, and shows in full. */
const CLEAR = [0.3, 0.65] as const;
/** How strongly a hidden man shows through those in front of him. */
const TINT = 0.3, RIM = 5;
/** The same for a man under a pile, where edges alone would be a tangle. */
const SOLID = [1.15, 0.5] as const;
/** That man is hatched: pixels from one stroke to the next, and how much of that is ink. */
const HATCH = [9, 0.6] as const;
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
      .replace('#include <common>', () => '#include <common>\nvarying vec3 vN, vW;')
      .replace('#include <project_vertex>', () => `#include <project_vertex>\nmvPosition.xyz *= 1.0 + 0.4 / max(0.6, -mvPosition.z); gl_Position = projectionMatrix * mvPosition;\nvN = normalize(${normal}); vW = transformed;`);
    const frozen = new Map<string, unknown>();
    for (const k in shader.uniforms) if (k.startsWith('uMorph')) frozen.set(k, shader.uniforms[k]!.value);
    this.sources.push({ geometry: mesh.isMesh ? mesh.geometry : new THREE.BufferGeometry(), uniforms: skinned ? shader.uniforms : {}, frozen, vertex });
    if (skinned && !this.through.length) this.through.push(this.silhouette(this.sources.at(-1)!));
    if (skinned) while (this.slots.length < this.size) this.slots.push(this.slot(this.sources.at(-1)!));
  }

  private held({ data, width, height }: { data: ArrayLike<number> | null; width: number; height: number }): THREE.DataTexture {
    return new THREE.DataTexture(new Float32Array(data!.length), width, height, THREE.RGBAFormat, THREE.FloatType);
  }

  private slot(from: Source): Slot {
    const uniforms: Uniforms = { uMain: uniform(new THREE.Color()), uGhost: uniform(new THREE.Vector4()) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    const bones = this.held((from.uniforms.uBones!.value as THREE.DataTexture).image);
    uniforms.uBones = uniform(bones);
    const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms,
      vertexShader: from.vertex,
      fragmentShader: /* glsl */ `
        uniform vec3 uMain; uniform vec4 uGhost;
        varying vec3 vN, vW;
        void main() {
          float age = uGhost.x, edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          float keep = smoothstep(0.04, 0.14, age) * uGhost.y * uGhost.w * (1.0 - smoothstep(0.2, 1.0, age));
          if (keep < 0.01) discard;
          float rim = smoothstep(0.55, 0.9, edge);
          gl_FragColor = vec4(mix(uMain * 0.9, mix(uMain, vec3(1.0), 0.65) * 1.5, rim), 1.0) * min(1.0, keep) * mix(0.16, 0.8, rim);
        }`,
    }));
    const mask = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({ ...OVERLAY, uniforms, vertexShader: mesh.material.vertexShader, fragmentShader: mesh.material.fragmentShader, colorWrite: false, depthWrite: true }));
    for (const m of [mask, mesh]) { m.frustumCulled = m.matrixAutoUpdate = m.visible = false; m.renderOrder = m === mask ? 5.9 : 6; this.group.add(m); }
    return { mesh, mask, bones, born: 0, life: 0, real: false, goes: [0, 0], man: 0, x: 0, z: 0 };
  }

  /** One man's shape, drawn only where somebody stands in front of him. */
  readonly through: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];

  /** One flat tint on what is nearer than he is. Each pixel takes it once, because it leaves behind the alpha of 1 that his own pixels carry. */
  private silhouette(from: Source): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const uniforms: Uniforms = { uMain: uniform(new THREE.Color()), uPower: uniform(new THREE.Vector3()) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
      ...OVERLAY,
      blendSrc: THREE.OneMinusDstAlphaFactor,
      blendDst: THREE.DstAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.ZeroFactor,
      depthFunc: THREE.GreaterDepth,
      uniforms,
      vertexShader: from.vertex.replace(/mvPosition\.xyz \*= .*\n/, 'gl_Position = projectionMatrix * mvPosition;\n'),
      fragmentShader: /* glsl */ `
        uniform vec3 uMain; uniform vec3 uPower;
        varying vec3 vN, vW;
        void main() {
          float edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          if (fract((gl_FragCoord.x + gl_FragCoord.y) / ${HATCH[0].toFixed(1)}) > mix(1.0, ${HATCH[1].toFixed(2)}, uPower.z)) discard;
          gl_FragColor = vec4(uMain * (uPower.x + uPower.y * smoothstep(0.74, 0.9, edge)), 1.0);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 5;
    mesh.visible = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Keeps the shape of player `index` showing through the men in front of him. */
  reveal(index: number, ramp: Ramp, power: number, solid: number): void {
    const from = this.sources[index];
    for (const mesh of this.through) {
      mesh.visible = power > 0.01 && !!from?.uniforms.uBones;
      if (!mesh.visible) continue;
      const u = mesh.material.uniforms;
      for (const k in from!.uniforms) if (u[k]) u[k].value = from!.uniforms[k]!.value;
      for (const [k, v] of from!.frozen) if (u[k]) u[k].value = v;
      mesh.geometry = from!.geometry;
      (u.uMain!.value as THREE.Color).copy(ramp.main);
      (u.uPower!.value as THREE.Vector3).set(power * (TINT + (SOLID[0] - TINT) * solid), power * (RIM + (SOLID[1] - RIM) * solid), solid);
    }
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
