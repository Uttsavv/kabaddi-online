import * as THREE from 'three';
import { ALPHA, type Shared, hash } from './shared';

const SHEETS = 260, STRIDE = 12;
/** Half the width and height of a sheet in metres. */
const WIDE = 0.032, TALL = 0.055;

/** Paper thrown over a winner. Solid, so the lens keeps it as sharp as the men it falls among. */
export class Paper {
  readonly mesh: THREE.Mesh;
  private readonly data = new Float32Array(SHEETS * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private head = 0;
  private until = 0;

  constructor(private readonly shared: Shared) {
    for (let i = 0; i < SHEETS; i++) this.data[i * STRIDE + 3] = -1e3;
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aFrom', 'aThrow', 'aTint'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = SHEETS;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: shared.time },
      vertexShader: /* glsl */ `
        attribute vec4 aFrom, aThrow, aTint; uniform float uTime; varying vec3 vColor;
        void main() {
          float t = uTime - aFrom.w, seed = aTint.w, k = 1.0 - exp(-2.6 * t);
          vec3 p = aFrom.xyz + aThrow.xyz * k / 2.6;
          p.y -= 1.35 * (t - k / 2.6);
          if (t < 0.0 || t > aThrow.w || p.y < 0.012) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float a = t * (5.0 + 6.0 * seed) + seed * 40.0, b = t * (2.0 + 3.0 * fract(seed * 7.0)) + seed * 90.0;
          p.xz += vec2(sin(a * 0.5), cos(a * 0.43)) * 0.07;
          vec3 u = vec3(cos(b), 0.0, sin(b)), v = vec3(-sin(b) * cos(a), sin(a), cos(b) * cos(a)), n = cross(u, v);
          float left = smoothstep(0.0, 0.25, aThrow.w - t) * min(1.0, distance(p, cameraPosition) / 4.5);
          p += (u * position.x * ${WIDE.toFixed(3)} + v * position.y * ${TALL.toFixed(3)}) * left * (0.75 + 0.6 * fract(seed * 13.0));
          vColor = aTint.rgb * (0.35 + 0.95 * abs(dot(n, vec3(0.31, 0.89, 0.33))));
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = -mv.z < 2.8 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, ${ALPHA.body.toFixed(2)}); }`,
    }));
    this.mesh.frustumCulled = false;
  }

  throw(c: THREE.Color, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, delay = 0): void {
    const d = this.data, now = this.shared.time.value + delay;
    d.set([x, y, z, now, vx, vy, vz, life, c.r, c.g, c.b, hash(this.head, 5)], this.head * STRIDE);
    this.head = (this.head + 1) % SHEETS;
    this.until = Math.max(this.until, now + life);
    this.buffer.needsUpdate = true;
  }

  /** Every sheet still in the air is gone within `left` seconds. */
  sweep(left: number): void {
    const now = this.shared.time.value;
    if (this.until <= now + left) return;
    for (let o = 0; o < this.data.length; o += STRIDE) this.data[o + 7] = Math.min(this.data[o + 7]!, now - this.data[o + 3]! + left);
    this.until = now + left;
    this.buffer.needsUpdate = true;
  }

  flush(): void { this.mesh.visible = this.shared.time.value < this.until; }
}
