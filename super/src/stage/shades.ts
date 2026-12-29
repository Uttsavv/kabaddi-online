import * as THREE from 'three';
import { BONES, type Bone } from '../contract';
import { OVERLAY, type Ramp, type Shared, type StageTextures, uniform } from './shared';

/** How far a fire that changes sides leaps above its height. */
const LEAPS_UP = 0.9;
export const SHADES = 8;
const at = (b: Bone): number => BONES.findIndex(([n]) => n === b) * 3;
export const JOINT = Object.fromEntries(BONES.map(([n], i) => [n, i * 3])) as Record<Bone, number>;

const LIMB: readonly (readonly [Bone, Bone, number, number])[] = [
  ['hips', 'chest', 0.15, 0.17], ['neck', 'head', 0.08, 0.11],
  ['upperArmL', 'foreArmL', 0.07, 0.05], ['upperArmR', 'foreArmR', 0.07, 0.05], ['foreArmL', 'handL', 0.05, 0.035], ['foreArmR', 'handR', 0.05, 0.035],
  ['thighL', 'calfL', 0.1, 0.065], ['thighR', 'calfR', 0.1, 0.065], ['calfL', 'footL', 0.065, 0.045], ['calfR', 'footR', 0.065, 0.045],
];
const SEGS = LIMB.length;
const PAIRS = LIMB.map(([a, b]) => [at(a), at(b)] as const);

class Shade {
  owner = -1;
  power = 0;
  want = 0;
  life = 0;
  seed = 0;
  bolt = 0;
  ramp: Ramp | null = null;
  /** The colour that takes over once the fire he has now is out. */
  next: Ramp | null = null;
  surge = 0;
  readonly world = new Float32Array(BONES.length * 3);
}

/** Flame billboards: each pixel measures its distance to the body's projected limbs, so the shape follows any pose. */
export class Shades {
  readonly mesh: THREE.Mesh;
  readonly pool = Array.from({ length: SHADES }, () => new Shade());
  private readonly segs = new Float32Array(SEGS * SHADES * 4);
  private readonly tex = new THREE.DataTexture(this.segs, SEGS, SHADES, THREE.RGBAFormat, THREE.FloatType);
  private readonly inst = new Float32Array(SHADES * 16);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.inst, 16, 1);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  constructor(tex: StageTextures, shared: Shared) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aBox', 'aForm', 'aDeep', 'aMain'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { tSeg: uniform(this.tex), tNoise: uniform(tex.noise), uTime: shared.time },
      vertexShader: /* glsl */ `
        attribute vec4 aBox, aForm, aDeep, aMain;
        varying vec2 vP, vEdge; flat varying vec4 vForm; flat varying vec4 vDeep, vMain; flat varying int vRow;
        void main() {
          vEdge = position.xy;
          vRow = int(aForm.w);
          vP = position.xy * aBox.w + vec2(0.0, aBox.w * 0.22);
          vForm = aForm; vDeep = aDeep; vMain = aMain;
          vec4 mv = viewMatrix * vec4(aBox.xyz, 1.0);
          mv.xy += vP;
          mv.xyz *= 1.0 + 0.55 / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform highp sampler2D tSeg; uniform sampler2D tNoise; uniform float uTime;
        varying vec2 vP, vEdge; flat varying vec4 vForm; flat varying vec4 vDeep, vMain; flat varying int vRow;
        const vec2 GIRTH[${SEGS}] = vec2[${SEGS}](${LIMB.map(([, , a, b]) => `vec2(${a.toFixed(3)}, ${b.toFixed(3)})`).join(', ')});
        void main() {
          float power = vForm.x, seed = vForm.y, bolt = vDeep.w, low = vForm.z;
          vec2 p = vP;
          float n1 = texture2D(tNoise, vec2(p.x * 0.55 + seed, p.y * 0.30 - uTime * 0.95)).r;
          float d = 9.0, body = 9.0;
          float rise = max(0.0, p.y - vMain.w);
          vec2 q = p + vec2((n1 - 0.5) * 0.16 + (0.05 * sin(p.y * 3.1 - uTime * 6.0 + seed * 9.0) + 0.14 * (n1 - 0.5)) * rise * 0.7, 0.0);
          for (int i = 0; i < ${SEGS}; i++) {
            vec4 s = texelFetch(tSeg, ivec2(i, vRow), 0); vec2 r = GIRTH[i];
            vec2 ba = s.zw - s.xy, pa = q - s.xy;
            float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
            vec2 v = pa - ba * h;
            float rad = mix(r.x, r.y, h);
            body = min(body, length(v) - rad);
            v.y *= v.y > 0.0 ? 0.42 : 1.4;
            d = min(d, length(v) - rad * 0.8 + (i < 2 ? 0.0 : 0.12 * low));
          }
          vec3 deep = vDeep.rgb, mainc = vMain.rgb;
          float st = texture2D(tNoise, vec2(q.x * mix(1.9, 1.05, low) + seed * 3.0 + n1 * 0.25, p.y * 0.26 - uTime * 1.35)).r;
          float st2 = texture2D(tNoise, vec2(q.x * mix(3.6, 1.9, low) - seed + n1 * 0.3, p.y * 0.50 - uTime * 2.3)).r;
          float tongue = smoothstep(0.22, 0.80, st * 0.62 + st2 * 0.38);
          float high = texture2D(tNoise, vec2(q.x * 0.22 + seed * 5.0, uTime * 0.3)).g;
          float w = 0.05 + 0.33 * mix(tongue, 0.4 + 0.6 * tongue, low) * (0.5 + 0.5 * power) * mix(1.0, 0.6 + 0.75 * smoothstep(0.25, 0.75, high), low);
          float f = 1.0 - d / w;
          if (f < 0.0) discard;
          float lick = smoothstep(0.02, 0.26, f - (1.0 - tongue) * 0.30);
          float hot = smoothstep(0.40, 0.95, f * (0.45 + 0.85 * st2));
          float band = smoothstep(0.02, 0.09, lick) * 0.35;
          float cel = smoothstep(0.46, 0.54, lick) * 0.55 + smoothstep(0.52, 0.62, f * (0.45 + 0.85 * tongue)) * 0.7;
          float core = smoothstep(0.60, 0.66, f * (0.55 + 0.75 * tongue));
          vec3 c = deep * (band + lick * 0.45) + mainc * cel * 0.95 + mix(mainc, vec3(1.0, 0.95, 0.8), 0.6) * (hot * hot * 0.5 + core * 0.7);
          float r1 = texture2D(tNoise, p * vec2(0.42, 0.30) + vec2(seed + floor(uTime * 14.0) * 0.37, uTime * 0.2)).b;
          float arc = smoothstep(0.955, 0.985, r1) * smoothstep(1.9, 0.0, body / 0.24) * step(0.0, body);
          c += (mainc * 1.2 + 0.9) * arc * bolt * 1.8;
          float ground = smoothstep(1.0, 0.8, abs(vEdge.x)) * smoothstep(vMain.w - 0.02, vMain.w + mix(0.8, 0.34, low), p.y + 0.34 * (n1 - 0.35) - 0.12 * tongue);
          c *= power * ground;
          c *= 0.35 + 0.65 * smoothstep(-0.10, 0.06, body);
          c *= 1.0 + 0.8 * step(mainc.b, mainc.r);
          gl_FragColor = vec4(c, clamp((lick * 0.8 + cel * 0.5) * power * 2.2, 0.0, 0.92) * ground);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  aura(owner: number, world: Float32Array, ramp: Ramp, want: number, bolt: number): void {
    let s = this.pool.find((q) => q.owner === owner && q.life > 0);
    if (!s) {
      if (want <= 0.01) return;
      s = this.free();
      s.owner = owner; s.power = s.surge = 0; s.ramp = s.next = null; s.seed = owner * 0.31 + 0.13;
    }
    s.life = 1; s.want = want; s.bolt = bolt;
    if (!s.ramp) s.ramp = ramp; else if (want > 0.01) s.next = ramp === s.ramp ? null : ramp;
    s.world.set(world);
  }

  private free(): Shade {
    let best = this.pool[0]!;
    for (const s of this.pool) {
      if (s.life <= 0) return s;
      if (s.power < best.power) best = s;
    }
    return best;
  }

  update(camera: THREE.PerspectiveCamera, dt: number): void {
    const e = camera.matrixWorld.elements;
    this.right.set(e[0]!, e[1]!, e[2]!);
    this.up.set(e[4]!, e[5]!, e[6]!);
    this.fwd.set(-e[8]!, -e[9]!, -e[10]!);
    const cx = e[12]!, cy = e[13]!, cz = e[14]!;
    let n = 0;
    for (const s of this.pool) {
      if (s.life <= 0 || !s.ramp) continue;
      if (s.next && s.power < 0.06) { s.ramp = s.next; s.next = null; s.surge = LEAPS_UP; }
      const goal = s.next ? 0 : s.want + s.surge;
      s.power += (goal - s.power) * Math.min(1, dt * (s.next || s.surge > 0.1 ? 24 : 7));
      s.surge *= Math.exp(-dt * 5);
      if (s.want <= 0.01 && s.power < 0.03) { s.life = 0; s.owner = -1; continue; }
      s.want = 0;
      const w = s.world;
      const px = w[0]!, py = w[1]! + 0.12, pz = w[2]!;
      const depth = (px - cx) * this.fwd.x + (py - cy) * this.fwd.y + (pz - cz) * this.fwd.z;
      if (depth < 0.4) continue;
      const o = n * 16, d = this.inst, row = n * SEGS * 4;
      let far = 0.4;
      for (let i = 0; i < SEGS; i++) {
        const [a, b] = PAIRS[i]!, k = row + i * 4;
        for (let j = 0; j < 2; j++) {
          const q = j ? b : a;
          const x = w[q]! - px, y = w[q + 1]! - py, z = w[q + 2]! - pz;
          const zoom = depth / Math.max(0.3, depth + x * this.fwd.x + y * this.fwd.y + z * this.fwd.z);
          const u = (x * this.right.x + y * this.right.y + z * this.right.z) * zoom;
          let v = (x * this.up.x + y * this.up.y + z * this.up.z) * zoom;
          if (i === 1 && j) v += 0.07;
          this.segs[k + j * 2] = u; this.segs[k + j * 2 + 1] = v;
          far = Math.max(far, Math.abs(u), Math.abs(v));
        }
      }
      d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = far + 0.62;
      d[o + 4] = s.power; d[o + 5] = s.seed;
      d[o + 8] = s.ramp.deep.r; d[o + 9] = s.ramp.deep.g; d[o + 10] = s.ramp.deep.b; d[o + 11] = s.bolt;
      d[o + 12] = s.ramp.main.r; d[o + 13] = s.ramp.main.g; d[o + 14] = s.ramp.main.b; d[o + 15] = -py * this.up.y - 0.05;
      d[o + 6] = Math.min(1, Math.max(0, (0.62 - w[1]!) / 0.3)); d[o + 7] = n; n++;
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.buffer.needsUpdate = true;
      this.tex.needsUpdate = true;
    }
  }
}
