import * as THREE from 'three';
import { OVERLAY, smooth, type Ramp, type StageTextures, uniform } from './shared';

export const RIBBONS = 28;
const POINTS = 18;
const SPLIT = 2;
const ROWS = (POINTS - 1) * SPLIT + 1;
const STRIDE = 16;
/** Metres a second at which a limb begins to leave a trail, and at which the trail is whole. */
const SLOW = 3, FAST = 7;
/** The share of the way a trail follows its limb each frame, which rounds its corners. */
const EASES = 0.6;
/** Seconds of real time a trail outlives the move that drew it. */
const LINGERS = 0.1;
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

export class Ribbon {
  readonly pts = new Float32Array(POINTS * 4);
  count = 0;
  life = 0;
  /** Real seconds since its limb last moved it. */
  idle = 0;
  width = 0.1;
  bright = 1;
  /** 0 a sheet of light, 1 dry ink. */
  ink = 0.5;
  span = 0.3;
  ramp: Ramp | null = null;
  owner = -1;
  key = '';

  push(x: number, y: number, z: number, now: number): void {
    this.idle = 0;
    const p = this.pts;
    if (this.count > 0) {
      const d = Math.hypot(p[0]! - x, p[1]! - y, p[2]! - z);
      if (d < 0.02) return;
      if (d > 2.5) this.count = 0;
      else { x = lerp(p[0]!, x, EASES); y = lerp(p[1]!, y, EASES); z = lerp(p[2]!, z, EASES); }
    }
    p.copyWithin(4, 0, (POINTS - 1) * 4);
    p[0] = x; p[1] = y; p[2] = z; p[3] = now;
    this.count = Math.min(POINTS, this.count + 1);
  }
}

export class Ribbons {
  readonly mesh: THREE.Mesh;
  readonly pool = Array.from({ length: RIBBONS }, () => new Ribbon());
  private readonly data = new Float32Array(RIBBONS * ROWS * 2 * STRIDE);
  private readonly buffer = new THREE.InterleavedBuffer(this.data, STRIDE);
  private next = 0;

  constructor(tex: StageTextures) {
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    ['position', 'aDir', 'aTint', 'aEdge'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, i === 0 ? 3 : 4, i * 4)));
    const idx: number[] = [];
    for (let r = 0; r < RIBBONS; r++)
      for (let i = 0; i < ROWS - 1; i++) {
        const o = (r * ROWS + i) * 2;
        idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { tFx: uniform(tex.fx), tNoise: uniform(tex.noise) },
      vertexShader: /* glsl */ `
        attribute vec4 aDir, aTint, aEdge; varying vec4 vTint; varying vec4 vE;
        void main() {
          vec3 side = normalize(cross(aDir.xyz + 1e-5, cameraPosition - position));
          vec3 p = position + side * aEdge.x * aDir.w;
          vTint = aTint; vE = aEdge;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFx, tNoise; varying vec4 vTint; varying vec4 vE;
        void main() {
          float v = vE.x, u = vE.y;
          float br = texture2D(tNoise, vec2(u * 0.35 + vE.w * 0.17, v * 0.9 + vE.w)).a * 0.35 + texture2D(tNoise, vec2(u * 0.10 + vE.w, v * 0.42 + vE.w)).r * 0.65;
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(v) + (br - 0.5) * 0.7 * vE.z);
          float dry = smoothstep(u * 1.15 - 0.15, u * 1.15 + 0.16, br + (1.0 - abs(v)) * 0.18);
          float a = edge * mix(1.0 - u, dry, vE.z) * smoothstep(0.0, 0.05, u + 0.02);
          float core = smoothstep(0.55, 0.0, abs(v - 0.15)) * (1.0 - u) * (1.0 - u);
          vec3 c = mix(vTint.rgb * mix(1.0, 0.45, u), vec3(1.0, 0.97, 0.9) * max(max(vTint.r, vTint.g), vTint.b) * 1.3, core * 0.85);
          a *= min(1.0, vTint.a);
          gl_FragColor = vec4(c * a * vTint.a, a * 0.35 * vE.z);
        }`,
      side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
  }

  /** The live ribbon with this key, or a recycled one. */
  take(owner: number, key: string): Ribbon {
    for (const r of this.pool) if (r.owner === owner && r.key === key && r.life > 0) return r;
    for (let i = 0; i < RIBBONS; i++) {
      const r = this.pool[(this.next + i) % RIBBONS]!;
      if (r.life <= 0 || i === RIBBONS - 1) {
        this.next = (this.next + i + 1) % RIBBONS;
        r.owner = owner; r.key = key; r.count = 0; r.life = 1; r.idle = 0;
        return r;
      }
    }
    return this.pool[0]!;
  }

  /** Lets whatever this man still trails go out at once. */
  drop(owner: number): void {
    for (const r of this.pool) if (r.owner === owner) r.idle = Math.max(r.idle, LINGERS * 0.7);
  }

  update(now: number, dt: number): void {
    const d = this.data;
    let any = false;
    for (let r = 0; r < RIBBONS; r++) {
      const b = this.pool[r]!;
      b.idle += dt;
      if (b.idle > LINGERS) b.count = 0;
      const base = r * ROWS * 2 * STRIDE;
      while (b.count > 0 && now - b.pts[(b.count - 1) * 4 + 3]! > b.span) b.count--;
      if (b.count < 2 || !b.ramp) {
        if (b.count < 2) b.life = Math.max(0, b.life - 0.1);
        for (let i = 0; i < ROWS * 2; i++) d[base + i * STRIDE + 7] = 0;
        continue;
      }
      any = true;
      const p = b.pts, n = b.count, c = b.ramp.main;
      let whole = 1 - b.idle / LINGERS * 0.8;
      for (let i = 0; i < ROWS; i++) {
        const f = Math.min(i / SPLIT, n - 1);
        const k = Math.min(n - 2, Math.floor(f)), t = f - k;
        const i0 = Math.max(0, k - 1) * 4, i1 = k * 4, i2 = (k + 1) * 4, i3 = Math.min(n - 1, k + 2) * 4;
        const age = (now - (p[i1 + 3]! * (1 - t) + p[i2 + 3]! * t)) / b.span;
        const ax = p[i0]! - p[i1]!, ay = p[i0 + 1]! - p[i1 + 1]!, az = p[i0 + 2]! - p[i1 + 2]!, bx = p[i1]! - p[i2]!, by = p[i1 + 1]! - p[i2 + 1]!, bz = p[i1 + 2]! - p[i2 + 2]!;
        const long = Math.hypot(bx, by, bz), turn = i0 === i1 ? 1 : (ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * long || 1);
        const quick = smooth(SLOW, FAST, long / Math.max(1e-3, p[i1 + 3]! - p[i2 + 3]!));
        const width = b.width * Math.min(1, 0.15 + f * 0.35) * Math.sqrt(Math.max(0, 1 - f / (n - 1))) * Math.pow(Math.max(0, 1 - age), 0.8);
        whole = Math.min(whole, i < SPLIT ? whole : quick * smooth(0.2, 0.85, turn));
        for (let s = 0; s < 2; s++) {
          const o = base + (i * 2 + s) * STRIDE;
          for (let a = 0; a < 3; a++) {
            const v0 = p[i0 + a]!, v1 = p[i1 + a]!, v2 = p[i2 + a]!, v3 = p[i3 + a]!;
            d[o + a] = 0.5 * (2 * v1 + (v2 - v0) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (3 * v1 - v0 - 3 * v2 + v3) * t * t * t);
            d[o + 4 + a] = v1 - v2 + (v0 - v3) * 0.3;
          }
          d[o + 7] = width * whole;
          d[o + 8] = c.r; d[o + 9] = c.g; d[o + 10] = c.b; d[o + 11] = b.bright;
          d[o + 12] = s ? 1 : -1; d[o + 13] = Math.min(1, Math.max(0, age)); d[o + 14] = b.ink; d[o + 15] = r * 0.137;
        }
      }
    }
    this.mesh.visible = any;
    if (any) this.buffer.needsUpdate = true;
  }
}
