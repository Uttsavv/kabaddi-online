import * as THREE from 'three';
import { OVERLAY, type Shared, type StageTextures, uniform } from './shared';

export const CELL = {
  brush: 0, splat: 1, star: 2, needle: 3, dustA: 4, dustB: 5, shard: 6, drops: 7,
  flame: 8, ring: 9, crack: 10, skid: 11, glow: 12, arc: 13, ember: 14, ripple: 15,
} as const;
export const FACE = { camera: 0, velocity: 1, ground: 2, upright: 3 } as const;
export const FADE = { erode: 0, soft: 1, reveal: 2, line: 3, star: 4, stroke: 5, puff: 6, slash: 7 } as const;

/** How a kind of mark looks. Made once and reused, so a burst allocates nothing. */
export interface Look {
  grow: number; stretch: number; drag: number;
  bright: number;
  /** 0 covers what is behind it, 1 only adds light. */
  add: number;
  cell: number; gravity: number;
  /** 0 follows the world's dilated clock, 1 real time. */
  real: number;
  fade: number; face: number; heat: number; opacity: number;
  /** Metres it is pushed away from the lens without moving on screen, so bodies stand in front of it. */
  behind: number;
}

/** Metres from the lens at which a mark that is drawn in front of the bodies stops coming nearer. */
const CLOSEST = 1.7;
const STRIDE = 28;
/** Slots that a caller may adjust after `emit`, which returns the mark's place in `data`. */
export const SLOT = { delay: 3, grow: 9, stretch: 10, gravity: 19, opacity: 25 } as const;
const BLANK: Look = { grow: 1, stretch: 1, drag: 0, bright: 1, add: 1, cell: CELL.glow, gravity: 0, real: 0, fade: FADE.erode, face: FACE.camera, heat: 0, opacity: 1, behind: 0 };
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
  private lastWorld = 0;
  private lastReal = 0;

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
      side: THREE.DoubleSide,
      uniforms: { tFx: uniform(tex.fx), uTime: shared.time, uWorld: shared.worldTime },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aVel, aSize, aColor, aForm, aMode, aLook;
        uniform float uTime, uWorld;
        varying vec2 vUv, vAt; varying vec4 vColor; varying vec4 vAge; varying float vSeed; flat varying vec2 vLens; flat varying vec2 vDown;
        void main() {
          vSeed = fract(aForm.y * 7.13); vLens = vDown = vec2(0.0);
          float t = mix(uWorld, uTime, aMode.x) - aPos.w;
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
            vec3 side = normalize(cross(cameraPosition - p, dir) + 1e-4);
            float st = 1.0 + aSize.z * length(vel) * 0.055;
            mv = viewMatrix * vec4(p + dir * q.x * size * st + side * q.y * size, 1.0);
          } else if (aMode.z < 2.5) {
            q.x *= aSize.z;
            vec2 lens = cameraPosition.xz - p.xz; vLens = normalize(vec2((lens.x * cos(a) + lens.y * sin(a)) / aSize.z, lens.x * sin(a) - lens.y * cos(a)));
            mv = viewMatrix * vec4(p + vec3(q.x * cos(a) + q.y * sin(a), 0.0, q.x * sin(a) - q.y * cos(a)) * size, 1.0);
            mv.xyz *= 0.998;
          } else {
            vec3 toCam = cameraPosition - p; toCam.y = 0.0;
            vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x));
            mv = viewMatrix * vec4(p + side * q.x * size + vec3(0.0, (q.y + 1.0) * size * aSize.z, 0.0), 1.0);
          }
          float away = 1.0 + aLook.z / max(0.6, -mv.z);
          if (aMode.z < 0.5 && aLook.z > 0.0 && aMode.y != ${FADE.star.toFixed(1)}) {
            float below = -dot(viewMatrix[1].xyz, mv.xyz);
            if (below > 0.0) away = min(away, (cameraPosition.y - 0.02) / below);
          }
          if (aLook.z < 0.0) away = max(away, min(1.0, ${CLOSEST.toFixed(1)} / max(0.1, -mv.z)));
          mv.xyz *= away;
          if (aMode.z < 0.5 && aMode.y == ${FADE.star.toFixed(1)}) vDown = vec2(sin(a) * aSize.z, cos(a)) * viewMatrix[1].y * size * away / max(0.05, cameraPosition.y + (p.y - cameraPosition.y) * away);
          vAt = position.xy;
          if (aMode.y == ${FADE.puff.toFixed(1)} && dot(vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x), aVel.xyz) > 0.0) vAt.x = -vAt.x;
          vUv = (vec2(mod(aForm.x, 4.0), 3.0 - floor(aForm.x / 4.0)) + 0.5 + position.xy * 0.494) / 4.0;
          vColor = vec4(aColor.rgb * aColor.a, aMode.w);
          vAge = vec4(k, aMode.y, aLook.x, aLook.y * (rests && aMode.z < 1.5 ? 0.6 : 1.0));
          if (aMode.z < 1.5 && -mv.z < ${(CLOSEST - 0.1).toFixed(1)}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFx;
        varying vec2 vUv, vAt; varying vec4 vColor; varying vec4 vAge; varying float vSeed; flat varying vec2 vLens; flat varying vec2 vDown;
        float jag(float i) { return fract(sin(i * 12.9898 + floor(vSeed * 997.0 + 0.5) * 0.0785) * 43758.5453); }
        void main() {
          vec3 t = texture2D(tFx, vUv).rgb;
          float k = vAge.x, a = t.r;
          if (vAge.y < 0.5) { float th = k * k * 1.12 - 0.06; a *= smoothstep(th - 0.05, th + 0.09, t.g) * (1.0 - pow(k, 6.0)); }
          else if (vAge.y < 1.5) a *= smoothstep(0.0, 0.12, k) * (1.0 - k) * (1.0 - k * 0.5);
          else if (vAge.y > 6.5) {
            vec2 q = vAt - vec2(0.0, -1.15); float r = length(q), th = atan(q.x, q.y) / 0.72, soft = fwidth(r) + 1e-4, born = k * 6.0 - 0.7, gone = (k - 0.3) * 2.9 - 1.0; a = 0.0; t.b = 0.0;
            for (float i = 0.0; i < 3.5; i++) {
              float from = i < 0.5 ? -1.0 : -0.9 + 0.7 * jag(i), to = i < 0.5 ? 1.0 : 0.95 - 0.7 * jag(i + 5.0), at = clamp((th - from) / (to - from), 0.0, 1.0);
              float wide = (i < 0.5 ? 0.1 : 0.022) * pow(4.0 * at * (1.0 - at), 0.8) * (1.0 - 0.5 * k), off = abs(r - (1.3 - 0.11 * i - 0.05 * jag(i + 11.0) * step(0.5, i))) - wide;
              float on = smoothstep(soft, -soft, off) * step(0.002, wide) * step(th, born - 0.12 * i) * step(gone + 0.3 * jag(floor(r * 40.0)), th);
              a = max(a, on); if (i < 0.5) t.b = on * smoothstep(-0.35, -0.7, off / max(wide, 0.001)) * (1.0 - k);
            }
          } else if (vAge.y > 5.5) {
            vec2 q = vec2(vAt.x * 2.2, vAt.y); float n = floor(k * 9.0) / 9.0, soft = fwidth(vAt.y) + 1e-4, d = 9.0, lit = 9.0;
            q += 0.07 * vec2(sin(q.y * 9.0 + vSeed * 31.0 + n * 5.0), sin(q.x * 7.0 + vSeed * 17.0) + 0.5 * sin(q.x * 15.0 - n * 7.0));
            for (float i = 0.0; i < 5.0; i++) {
              float f = i / 4.0, r = (0.62 - 0.4 * f) * (0.7 + 0.6 * jag(i + 2.0)) * min(1.0, 0.5 + 2.4 * n);
              vec2 c = vec2(-1.3 + 2.5 * f * (0.7 + 0.3 * jag(i + 23.0)) * min(1.0, 0.55 + 1.6 * n), -0.96 + r * (0.55 + 0.7 * jag(i + 13.0) * (1.0 - f)));
              float near = length((q - c) * vec2(0.8, 1.0)) - r, h = clamp(0.5 + 0.5 * (d - near) / 0.22, 0.0, 1.0), high = length((q - c - r * vec2(-0.16, 0.42)) * vec2(0.8, 1.0)) - r * 0.72, g = clamp(0.5 + 0.5 * (lit - high) / 0.22, 0.0, 1.0);
              d = mix(d, near, h) - 0.22 * h * (1.0 - h); lit = mix(lit, high, g) - 0.22 * g * (1.0 - g);
            }
            float strip = q.y * 7.0 + 0.6 * sin(q.x * 2.1 + vSeed * 20.0), torn = mix(jag(floor(strip) + 31.0), jag(floor(strip) + 32.0), smoothstep(0.35, 0.65, fract(strip)));
            float rip = q.x - mix(2.6, -2.9, smoothstep(0.2, 1.0, n)) - 0.7 * (torn - 0.5);
            a = smoothstep(0.02 + soft, -0.2, max(d, rip * 0.35)); t.b = mix(0.2, 0.52, smoothstep(0.08, -0.14, lit)); a *= (1.0 - 0.55 * k) * smoothstep(-0.97, -0.7, vAt.y + 0.14 * sin(q.x * 3.1 + vSeed * 19.0) * smoothstep(-1.0, -0.8, vAt.y));
          } else if (vAge.y > 4.5) {
            float along = vAt.x * 0.5 + 0.5, u = clamp((along - k * k) / (1.0 - k * k), 0.0, 1.0), wide = 0.95 * min(1.0, u * 3.0) * pow(1.0 - along, 0.85) * (1.0 - k);
            float off = abs(vAt.y) - wide, soft = fwidth(vAt.y) + 1e-4;
            a = smoothstep(soft, -soft, off) * step(0.004, wide); t.b = smoothstep(0.0, -0.3, off + 0.14);
          } else if (vAge.y > 3.5) {
            float laid = dot(vLens, vLens), near = max(0.0, dot(vAt, vLens) / max(1e-3, length(vAt)));
            float r = length(vAt), way = (atan(vAt.y, vAt.x) / 6.2832 + 0.5) * mix(9.0, 15.0, laid), i = floor(way), f = abs(fract(way) - 0.35 - 0.3 * jag(i + 40.0));
            float aims = ((i + 0.35 + 0.3 * jag(i + 40.0)) / mix(9.0, 15.0, laid) - 0.5) * 6.2832, room = -0.94 / min(-0.01, dot(vec2(cos(aims), sin(aims)), vDown));
            float tip = (0.5 + 0.35 * jag(i)) * (0.8 + 0.4 * max(0.0, cos(atan(vAt.y, vAt.x)))), born = min(1.0, k * 9.0 + 0.45), thin = smoothstep(0.12, 0.85, k), dark = 1.0 - step(0.5, vAge.z), gone = smoothstep(0.35 - 0.15 * dark, 0.8 - 0.2 * dark, k) * (0.85 + 0.25 * jag(i + 60.0));
            float edge = mix(min(min(0.96, tip), room), min(0.24, 0.7 * room) * (1.0 - thin), pow(min(1.0, f * (2.1 + 7.0 * thin + 1.6 * laid)), 0.55)) * born * (1.0 - 0.68 * smoothstep(0.1, 0.8, near)) * (1.0 - 0.2 * dark * smoothstep(0.15, 0.45, k)), soft = fwidth(vAt.x) * 1.5 + 1e-4;
            a = smoothstep(edge + soft, edge - soft, r) * smoothstep(gone * 0.95 - soft, gone * 0.95 + soft, r + 1e-3);
            t.b = smoothstep(edge * mix(0.8, 0.5, thin), edge * mix(0.45, 0.15, thin), r);
          } else if (vAge.y > 2.5) {
            float way = atan(vAt.y, vAt.x), wide = mix(0.065, 0.045, vAge.z) * pow(1.0 - k, 1.7) * smoothstep(-0.35, 0.75, sin(way * 2.0) * 0.6 + sin(way * 5.0 + 1.7) * 0.5 + vAge.z * (1.0 - k) * 2.0);
            float off = abs(length(vAt) - mix(0.92, 0.78, vAge.z)) - wide, soft = fwidth(length(vAt)) + 1e-4;
            a = wide < 0.004 ? 0.0 : smoothstep(soft, -soft, off); t.b = 0.0;
            float inner = clamp((0.78 + wide - length(vAt)) / max(1e-4, 2.0 * wide), 0.0, 1.0);
            t.b = vAge.z * smoothstep(0.35, 0.0, inner);
            a *= mix(1.0, smoothstep(0.0, 0.2, 1.25 - k - inner * (0.7 + 0.5 * sin(way * 7.0 + vSeed * 40.0) * sin(way * 11.0))), vAge.z);
          }
          else a *= smoothstep(1.02 - k * 30.0, 1.12 - k * 30.0, t.g + 0.05) * (1.0 - smoothstep(0.55, 1.0, k + (1.0 - t.g) * 0.25));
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
    // Slots are drawn in order, so the black behind a star must not sit in the last one, with the star itself in the first.
    if (k.fade === FADE.star && k.add === 0 && this.head === this.capacity - 1) this.take();
    const at = this.head * STRIDE, d = this.data;
    let o = at;
    d[o++] = x; d[o++] = y; d[o++] = z;
    d[o++] = k.real ? this.shared.time.value : this.shared.worldTime.value;
    d[o++] = vx; d[o++] = vy; d[o++] = vz; d[o++] = life;
    d[o++] = size; d[o++] = k.grow; d[o++] = k.stretch; d[o++] = k.drag;
    d[o++] = c.r; d[o++] = c.g; d[o++] = c.b; d[o++] = bright;
    d[o++] = k.cell; d[o++] = angle; d[o++] = spin; d[o++] = k.gravity;
    d[o++] = k.real; d[o++] = k.fade; d[o++] = k.face; d[o++] = k.add;
    d[o++] = k.heat; d[o++] = k.opacity; d[o] = k.behind;
    const end = d[at + 3]! + life + 0.3;
    if (k.real) this.lastReal = Math.max(this.lastReal, end);
    else this.lastWorld = Math.max(this.lastWorld, end);
    this.take();
    return at;
  }

  private take(): void {
    if (this.dirtyCount === 0) this.dirtyFrom = this.head;
    this.dirtyCount = Math.min(this.capacity, this.dirtyCount + 1);
    this.head = (this.head + 1) % this.capacity;
    this.used = Math.min(this.capacity, this.used + 1);
  }

  alive(): number {
    let n = 0;
    for (let i = 0; i < this.used; i++) {
      const o = i * STRIDE;
      const t = (this.data[o + 20] ? this.shared.time.value : this.shared.worldTime.value) - this.data[o + 3]!;
      if (t < this.data[o + 7]!) n++;
    }
    return n;
  }

  /** Puts the mark that starts at `slot` elsewhere. */
  move(slot: number, x: number, y: number, z: number): void {
    this.data[slot] = x; this.data[slot + 1] = y; this.data[slot + 2] = z;
    this.buffer.addUpdateRange(slot, 3);
    this.buffer.needsUpdate = true;
  }

  flush(): void {
    this.mesh.visible = this.used > 0 && Math.max(this.lastWorld - this.shared.worldTime.value, this.lastReal - this.shared.time.value) > 0;
    this.geometry.instanceCount = this.used;
    if (this.dirtyCount === 0) return;
    const tail = Math.min(this.dirtyCount, this.capacity - this.dirtyFrom);
    this.buffer.addUpdateRange(this.dirtyFrom * STRIDE, tail * STRIDE);
    if (tail < this.dirtyCount) this.buffer.addUpdateRange(0, (this.dirtyCount - tail) * STRIDE);
    this.buffer.needsUpdate = true;
    this.dirtyCount = 0;
  }
}
