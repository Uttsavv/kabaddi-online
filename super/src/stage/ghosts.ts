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
  bones: THREE.DataTexture;
  born: number;
  life: number;
  real: boolean; goes: readonly [number, number];
}

/** Width of the line round a hidden man, as a share of his distance from the lens. */
const RIM = 0.0045;
/** Metres a body must stand in front of him before the line shows. The fill takes his whole hidden shape, so the line can only run round the outside. */
const CLEAR = 0.25;
const PLAIN = '#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}';

/** Afterimages drawn from the athlete's own mesh in a pose it held a moment ago. */
export class Ghosts {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  private readonly sources: Source[] = [];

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
    if (skinned && !this.through.length) this.through.push(this.silhouette(this.sources.at(-1)!, 0, 0.15), this.silhouette(this.sources.at(-1)!, RIM, 9));
    if (skinned) while (this.slots.length < this.size) this.slots.push(this.slot(this.sources.at(-1)!));
  }

  private held({ data, width, height }: { data: ArrayLike<number> | null; width: number; height: number }): THREE.DataTexture {
    return new THREE.DataTexture(new Float32Array(data!.length), width, height, THREE.RGBAFormat, THREE.FloatType);
  }

  private slot(from: Source): Slot {
    const uniforms: Uniforms = { uMain: uniform(new THREE.Color()), uDeep: uniform(new THREE.Color()), uGhost: uniform(new THREE.Vector4()) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    const bones = this.held((from.uniforms.uBones!.value as THREE.DataTexture).image);
    uniforms.uBones = uniform(bones);
    const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms,
      vertexShader: from.vertex,
      fragmentShader: /* glsl */ `
        uniform vec3 uMain, uDeep; uniform vec4 uGhost;
        varying vec3 vN, vW;
        void main() {
          float age = uGhost.x, edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          float keep = (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.10, age) * uGhost.y, line = smoothstep(0.55, 1.0, edge);
          if (keep < 0.01) discard;
          float cut = smoothstep(0.35, 0.65, abs(fract(vW.y * 7.0 + vW.x * 2.0 + uGhost.z) - 0.5) * 2.0 + 0.55 - age), shell = max(0.18 * cut, line);
          vec3 c = mix(uMain * 1.2 + uDeep * 0.3, vec3(1.0, 0.98, 0.95) * 1.6, line * line * line * 0.7);
          gl_FragColor = vec4(c * shell, 0.85 * shell) * min(1.0, 1.3 * keep) * mix(cut, 1.0, 0.35);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this.group.add(mesh);
    return { mesh, bones, born: 0, life: 0, real: false, goes: [0, 0] };
  }

  /** One man's shape, drawn only where somebody stands in front of him. */
  readonly through: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];

  /** One flat tint on what is nearer than he is. Each pixel takes it once, because it leaves behind the alpha of 1 that his own pixels carry; the shape swollen by `rim` then only fills a line round the first. */
  private silhouette(from: Source, rim: number, bright: number): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const uniforms: Uniforms = { uMain: uniform(new THREE.Color()), uPower: uniform(0) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
      ...OVERLAY,
      blendSrc: THREE.OneMinusDstAlphaFactor,
      blendDst: THREE.DstAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.ZeroFactor,
      depthFunc: THREE.GreaterDepth,
      uniforms,
      vertexShader: from.vertex.replace(/mvPosition\.xyz \*= .*\nvN = (.*?); vW/, (_, normal: string) => `vec3 out3 = ${normal}; mvPosition.xyz *= 1.0 - ${(rim > 0 ? CLEAR : 0).toFixed(2)} / max(0.6, -mvPosition.z); mvPosition.xyz += mat3(viewMatrix) * out3 * (${rim.toFixed(5)} * -mvPosition.z); gl_Position = projectionMatrix * mvPosition;\nvN = out3; vW`),
      fragmentShader: /* glsl */ `
        uniform vec3 uMain; uniform float uPower;
        void main() { gl_FragColor = vec4(uMain * (${bright.toFixed(2)} * uPower), 1.0); }`,
    }));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = rim > 0 ? 5.5 : 5;
    mesh.visible = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Keeps the shape of player `index` showing through the men in front of him. */
  reveal(index: number, ramp: Ramp, power: number): void {
    const from = this.sources[index];
    for (const mesh of this.through) {
      mesh.visible = power > 0.01 && !!from?.uniforms.uBones;
      if (!mesh.visible) continue;
      const u = mesh.material.uniforms;
      for (const k in from!.uniforms) if (u[k]) u[k].value = from!.uniforms[k]!.value;
      for (const [k, v] of from!.frozen) if (u[k]) u[k].value = v;
      mesh.geometry = from!.geometry;
      (u.uMain!.value as THREE.Color).copy(ramp.main);
      u.uPower!.value = power;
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
    s.mesh.geometry = from.geometry;
    (u.uMain!.value as THREE.Color).copy(ramp.main);
    (u.uDeep!.value as THREE.Color).copy(ramp.deep);
    s.real = real;
    s.goes = goes;
    s.born = real ? this.shared.time.value : this.shared.worldTime.value;
    s.life = life;
    (u.uGhost!.value as THREE.Vector4).set(0, power, (s.born * 7.3) % 1, 0);
  }

  update(): void {
    for (const s of this.slots) {
      const age = s.life > 0 ? ((s.real ? this.shared.time.value : this.shared.worldTime.value) - s.born) / s.life : 1;
      if (age >= 1 || age < 0) s.life = 0;
      s.mesh.visible = s.life > 0;
      const far = 1 - (1 - age) ** 3;
      s.mesh.matrix.setPosition(s.goes[0] * far, 0, s.goes[1] * far);
      s.mesh.matrixWorldNeedsUpdate = true;
      (s.mesh.material.uniforms.uGhost!.value as THREE.Vector4).x = age;
    }
  }

  clear(): void {
    for (const s of this.slots) s.life = 0;
  }
}
