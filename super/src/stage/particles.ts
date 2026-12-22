import * as THREE from 'three';
import { OVERLAY, type Shared, type StageTextures, uniform } from './shared';

/** Pictures in fx.webp, four to a row. */
export const CELL = { brush: 0, star: 1, needle: 2, dustA: 3, dustB: 4, shard: 5, skid: 6, ember: 7 } as const;
export const FACE = { camera: 0, velocity: 1, ground: 2 } as const;
export const FADE = { erode: 0, soft: 1 } as const;

/** How a kind of mark looks. Made once and reused, so a burst allocates nothing. */
export interface Look {
  grow: number; stretch: number; drag: number;
  bright: number;
  /** 0 covers what is behind it, 1 only adds light. */
  add: number;
  cell: number; gravity: number;
  fade: number; face: number; heat: number; opacity: number;
  /** Metres it is pushed away from the lens without moving on screen, so bodies stand in front of it. */
  behind: number;
}

const STRIDE = 28;
/** Slots that a caller may adjust after `emit`, which returns the mark's place in `data`. */
export const SLOT = { opacity: 25 } as const;
const BLANK: Look = { grow: 1, stretch: 1, drag: 0, bright: 1, add: 1, cell: CELL.star, gravity: 0, fade: FADE.erode, face: FACE.camera, heat: 0, opacity: 1, behind: 0 };
export const look = (over: Partial<Look>): Readonly<Look> => ({ ...BLANK, ...over });

export class Particles {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private head = 0;
  private dirtyFrom = 0;
  private dirtyCount = 0;
  private used = 0;
  private last = 0;

  constructor(capacity: number, tex: StageTextures, private readonly shared: Shared) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) this.data[i * STRIDE + 3] = -1e3;
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aPos', 'aVel', 'aSize', 'aColor', 'aForm', 'aMode', 'aLook'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { tFx: uniform(tex.fx), uWorld: shared.worldTime },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aSize, aColor, aForm, aMode, aLook;
        uniform float uWorld;
        varying vec2 vUv; varying vec4 vColor; varying vec4 vAge;
        void main() {
          float t = uWorld - aPos.w;
          float k = t / aVel.w;
          if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = aSize.w;
          float s = drag > 0.001 ? (1.0 - exp(-drag * t)) / drag : t;
          vec3 p = aPos.xyz + aVel.xyz * s;
          p.y -= 0.5 * aForm.w * t * t * (drag > 0.001 ? 1.0 / (1.0 + drag * t * 0.5) : 1.0);
          vec3 vel = aVel.xyz * exp(-drag * t) - vec3(0.0, aForm.w * t, 0.0);
          bool rests = aForm.w > 0.0 && p.y < 0.02;
          if (rests) p.y = 0.02;
          float size = aSize.x * mix(1.0, aSize.y, 1.0 - pow(1.0 - k, 3.0));
          float a = aForm.y + aForm.z * t;
          vec2 q = position.xy;
          vec2 r = vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
          vec4 mv;
          if (aMode.z < 0.5) {
            mv = viewMatrix * vec4(p, 1.0);
            q.x *= aSize.z;
            mv.xy += vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)) * size;
          } else if (aMode.z < 1.5) {
            vec3 dir = length(vel) > 0.01 ? normalize(vel) : vec3(1.0, 0.0, 0.0);
            vec3 side = normalize(cross(dir, cameraPosition - p) + 1e-4);
            float st = 1.0 + aSize.z * length(vel) * 0.055;
            mv = viewMatrix * vec4(p + dir * q.x * size * st + side * q.y * size, 1.0);
          } else {
            q.x *= aSize.z;
            mv = viewMatrix * vec4(p + vec3(q.x * cos(a) + q.y * sin(a), 0.0, q.x * sin(a) - q.y * cos(a)) * size, 1.0);
            mv.xyz *= 0.998;
          }
          mv.xyz *= 1.0 + aLook.z / max(0.6, -mv.z);
          vUv = (vec2(mod(aForm.x, 4.0), 1.0 - floor(aForm.x / 4.0)) + 0.5 + position.xy * 0.488) / vec2(4.0, 2.0);
          vColor = vec4(aColor.rgb * aColor.a, aMode.w);
          vAge = vec4(k, aMode.y, aLook.x, aLook.y * (rests && aMode.z < 1.5 ? 0.6 : 1.0));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFx;
        varying vec2 vUv; varying vec4 vColor; varying vec4 vAge;
        void main() {
          vec3 t = texture2D(tFx, vUv).rgb;
          float k = vAge.x, a = t.r;
          if (vAge.y < 0.5) { float th = k * k * 1.12 - 0.06; a *= smoothstep(th - 0.05, th + 0.09, t.g) * (1.0 - pow(k, 6.0)); }
          else a *= smoothstep(0.0, 0.12, k) * (1.0 - k) * (1.0 - k * 0.5);
          a *= vAge.w;
          if (a < 0.004) discard;
          vec3 c = vColor.rgb * mix(1.0, 0.35 + 1.1 * t.b, step(vColor.a, 0.5));
          c = mix(c, vec3(1.0, 0.98, 0.94) * max(max(vColor.r, vColor.g), vColor.b) * 1.35, clamp(t.b * vAge.z * (1.0 - k * 0.7), 0.0, 1.0));
          gl_FragColor = vec4(c * a, a * (1.0 - vColor.a));
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
  }

  emit(k: Readonly<Look>, c: THREE.Color, x: number, y: number, z: number, size: number, life: number, vx = 0, vy = 0, vz = 0, angle = 0, spin = 0, bright = k.bright): number {
    const at = this.head * STRIDE, d = this.data;
    let o = at;
    d[o++] = x; d[o++] = y; d[o++] = z;
    d[o++] = this.shared.worldTime.value;
    d[o++] = vx; d[o++] = vy; d[o++] = vz; d[o++] = life;
    d[o++] = size; d[o++] = k.grow; d[o++] = k.stretch; d[o++] = k.drag;
    d[o++] = c.r; d[o++] = c.g; d[o++] = c.b; d[o++] = bright;
    d[o++] = k.cell; d[o++] = angle; d[o++] = spin; d[o++] = k.gravity;
    d[o++] = 0; d[o++] = k.fade; d[o++] = k.face; d[o++] = k.add;
    d[o++] = k.heat; d[o++] = k.opacity; d[o] = k.behind;
    const end = d[at + 3]! + life + 0.3;
    this.last = Math.max(this.last, end);
    if (this.dirtyCount === 0) this.dirtyFrom = this.head;
    this.dirtyCount = Math.min(this.capacity, this.dirtyCount + 1);
    this.head = (this.head + 1) % this.capacity;
    this.used = Math.min(this.capacity, this.used + 1);
    return at;
  }

  clear(): void {
    this.used = this.head = this.last = this.dirtyCount = 0;
  }

  alive(): number {
    let n = 0;
    for (let i = 0; i < this.used; i++) {
      const o = i * STRIDE;
      const t = this.shared.worldTime.value - this.data[o + 3]!;
      if (t < this.data[o + 7]!) n++;
    }
    return n;
  }

  flush(): void {
    this.mesh.visible = this.used > 0 && this.last > this.shared.worldTime.value;
    this.geometry.instanceCount = this.used;
    if (this.dirtyCount === 0) return;
    const tail = Math.min(this.dirtyCount, this.capacity - this.dirtyFrom);
    this.buffer.addUpdateRange(this.dirtyFrom * STRIDE, tail * STRIDE);
    if (tail < this.dirtyCount) this.buffer.addUpdateRange(0, (this.dirtyCount - tail) * STRIDE);
    this.buffer.needsUpdate = true;
    this.dirtyCount = 0;
  }
}
