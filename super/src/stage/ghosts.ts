import * as THREE from 'three';
import { OVERLAY, type Ramp, type Shared, type StageTextures, uniform } from './shared';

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
  real: boolean;
}

const PLAIN = '#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}';

/** Afterimages drawn from the athlete's own mesh in a pose it held a moment ago. */
export class Ghosts {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  private readonly sources: Source[] = [];

  constructor(private readonly size: number, private readonly tex: StageTextures, private readonly shared: Shared) {}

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
    if (skinned) while (this.slots.length < this.size) this.slots.push(this.slot(this.sources.at(-1)!));
  }

  private held({ data, width, height }: { data: ArrayLike<number> | null; width: number; height: number }): THREE.DataTexture {
    return new THREE.DataTexture(new Float32Array(data!.length), width, height, THREE.RGBAFormat, THREE.FloatType);
  }

  private slot(from: Source): Slot {
    const uniforms: Uniforms = { tNoise: uniform(this.tex.noise), uMain: uniform(new THREE.Color()), uDeep: uniform(new THREE.Color()), uGhost: uniform(new THREE.Vector4()) };
    for (const k in from.uniforms) uniforms[k] = uniform(from.uniforms[k]!.value);
    const bones = this.held((from.uniforms.uBones!.value as THREE.DataTexture).image);
    uniforms.uBones = uniform(bones);
    const mesh = new THREE.Mesh(from.geometry, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms,
      vertexShader: from.vertex,
      fragmentShader: /* glsl */ `
        uniform sampler2D tNoise; uniform vec3 uMain, uDeep; uniform vec4 uGhost;
        varying vec3 vN, vW;
        void main() {
          float age = uGhost.x, edge = 1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          float brush = texture2D(tNoise, vec2(vW.x * 0.9 + vW.z * 0.8 + uGhost.z, vW.y * 2.6)).r * 0.65 + texture2D(tNoise, vec2(vW.z - vW.x, vW.y * 0.7) * 1.3).r * 0.35;
          float keep = smoothstep(age * 1.1 - 0.10, age * 1.1 + 0.10, brush) * smoothstep(0.0, 0.10, age) * uGhost.y;
          if (keep < 0.01) discard;
          float line = smoothstep(0.35, 0.95, edge);
          gl_FragColor = vec4((uMain * (0.10 + 1.7 * line * line) + uDeep * 0.16) * keep, (0.34 - 0.24 * line) * keep);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this.group.add(mesh);
    return { mesh, bones, born: 0, life: 0, real: false };
  }

  spawn(index: number, ramp: Ramp, life: number, power: number, real = false): void {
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
    s.born = real ? this.shared.time.value : this.shared.worldTime.value;
    s.life = life;
    (u.uGhost!.value as THREE.Vector4).set(0, power, (s.born * 7.3) % 1, 0);
  }

  update(): void {
    for (const s of this.slots) {
      const age = s.life > 0 ? ((s.real ? this.shared.time.value : this.shared.worldTime.value) - s.born) / s.life : 1;
      if (age >= 1 || age < 0) s.life = 0;
      s.mesh.visible = s.life > 0;
      (s.mesh.material.uniforms.uGhost!.value as THREE.Vector4).x = age;
    }
  }

  clear(): void {
    for (const s of this.slots) s.life = 0;
  }
}
