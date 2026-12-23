import * as THREE from 'three';
import { CHEST, HEAD, JOINTS } from './palette.ts';
import type { AthleteUniforms } from './shader.ts';

const WISPS = 22;
let quads: THREE.InstancedBufferGeometry | null = null;

function geometry(): THREE.InstancedBufferGeometry {
  if (quads) return quads;
  const g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(WISPS * 4);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < seed.length; i++) seed[i] = (i * 0.754877666 + 0.137 * (i % 5)) % 1;
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = WISPS;
  return (quads = g);
}

/** Heat rolling off the shoulders and back of a charged athlete. One draw call, and none at all when calm. */
export class Steam {
  readonly object: THREE.Mesh;
  private readonly from = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly power = { value: 0 };

  constructor(u: AthleteUniforms) {
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uFrom: { value: this.from }, uPower: this.power, uLife: u.uLife, uEnergyColor: u.uEnergyColor, uEnergyCore: u.uEnergyCore },
      vertexShader: /* glsl */`
        attribute vec4 aSeed;
        uniform vec3 uFrom[4];
        uniform vec4 uLife;
        uniform float uPower;
        varying vec2 vAt;
        varying vec3 vPuff;
        void main() {
          float run = uLife.y * (0.75 + 0.6 * aSeed.x) + aSeed.y * 9.0, t = fract(run), turn = floor(run);
          vec4 s = fract(aSeed + turn * vec4(0.618, 0.387, 0.271, 0.829));
          vec3 a = uFrom[int(s.x * 3.99)], b = uFrom[int(s.y * 3.99)], p = mix(a, b, 0.6 * s.z);
          p += vec3(s.w - 0.5, 0.35 * (s.z - 0.3), s.y - 0.5) * 0.16;
          p.y += t * (0.34 + 0.42 * s.w) * (0.6 + 0.6 * uPower);
          p.xz += vec2(sin(t * 5.0 + s.x * 40.0), cos(t * 4.0 + s.y * 40.0)) * 0.05 * t;
          vec4 v = viewMatrix * vec4(p, 1.0);
          float c = cos(s.z * 6.28 + t * 1.5), q = sin(s.z * 6.28 + t * 1.5), size = (0.10 + 0.20 * t) * (0.7 + 0.7 * s.x);
          v.xy += mat2(c, q, -q, c) * position.xy * size * vec2(0.85, 1.35);
          vAt = position.xy * 2.0;
          vPuff = vec3(smoothstep(0.0, 0.18, t) * (1.0 - t) * (1.0 - t), t, s.w * 30.0);
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */`
        uniform float uPower;
        uniform vec3 uEnergyColor, uEnergyCore;
        varying vec2 vAt;
        varying vec3 vPuff;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 p = vAt * 1.6 + vPuff.z;
          float d = n(p + n(p * 1.7) * 1.2) * 0.65 + n(p * 2.6 - vPuff.y * 2.0) * 0.35;
          float a = smoothstep(0.30, 0.85, d + 0.35 - dot(vAt, vAt) * 0.62) * vPuff.x * uPower;
          vec3 c = mix(vec3(0.34, 0.32, 0.31), mix(uEnergyColor, uEnergyCore, 0.35 * (1.0 - vPuff.y)), 0.72 - 0.35 * vPuff.y);
          gl_FragColor = vec4(c * a * 0.55, a * 0.30);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.object = new THREE.Mesh(geometry(), material);
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.object.renderOrder = 3;
    this.object.customDepthMaterial = new THREE.MeshDepthMaterial({ depthWrite: false, colorWrite: false });
  }

  /** Stays visible while `warm`, so its program is built during loading. */
  update(world: Float32Array, power: number, warm: boolean): void {
    this.power.value = power;
    this.object.visible = warm || power > 0.02;
    if (!this.object.visible) return;
    const [a, b, c, d] = this.from;
    a.fromArray(world, JOINTS.arms[0][0] * 3);
    b.fromArray(world, JOINTS.arms[1][0] * 3);
    c.fromArray(world, CHEST * 3);
    d.fromArray(world, HEAD * 3);
    d.y += 0.08;
  }

  dispose(): void {
    (this.object.material as THREE.Material).dispose();
    this.object.customDepthMaterial?.dispose();
  }
}
