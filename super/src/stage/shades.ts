import * as THREE from 'three';
import { BONES, type Bone } from '../contract';
import { OVERLAY, type Ramp, type Shared, type StageTextures, uniform } from './shared';

/** How far a fire that changes sides leaps above its height. */
const LEAPS_UP = 1.5;
/** How far the old fire flares while the new one climbs over it. */
const HOLDS_UP = 0.9;
/** Seconds the fire of the other side takes to burn up over the old one. */
const TAKES = 0.17;
/** Pictures a second the fire is drawn at, as on paper. */
const DRAWN = 20;
/** Metres behind a man that his fire stands. */
const BEHIND = 0.55;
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
  /** The colour that burns up from the ground over the one he has now. */
  next: Ramp | null = null;
  taken = 0;
  surge = 0;
  readonly world = new Float32Array(BONES.length * 3);
}

/** Flame billboards: each pixel measures its distance to the body's projected limbs, so the shape follows any pose. */
export class Shades {
  readonly mesh: THREE.Mesh;
  readonly pool = Array.from({ length: SHADES }, () => new Shade());
  private readonly segs = new Float32Array(SEGS * SHADES * 4);
  private readonly tex = new THREE.DataTexture(this.segs, SEGS, SHADES, THREE.RGBAFormat, THREE.FloatType);
  private readonly inst = new Float32Array(SHADES * 24);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.inst, 24, 1);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  constructor(tex: StageTextures, shared: Shared) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aBox', 'aForm', 'aDeep', 'aMain', 'aNextDeep', 'aNextMain'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { tSeg: uniform(this.tex), tNoise: uniform(tex.noise), uTime: shared.time },
      vertexShader: /* glsl */ `
        attribute vec4 aBox, aForm, aDeep, aMain, aNextDeep, aNextMain;
        varying vec2 vP, vEdge; flat varying vec4 vForm; flat varying vec4 vDeep, vMain, vNextDeep, vNextMain; flat varying int vRow;
        void main() {
          vEdge = position.xy;
          vRow = int(aForm.w);
          vP = position.xy * aBox.w + vec2(0.0, aBox.w * 0.22);
          vForm = aForm; vDeep = aDeep; vMain = aMain; vNextDeep = aNextDeep; vNextMain = aNextMain;
          vec4 mv = viewMatrix * vec4(aBox.xyz, 1.0);
          mv.xy += vP;
          mv.xyz *= 1.0 + ${BEHIND} / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform highp sampler2D tSeg; uniform sampler2D tNoise; uniform float uTime;
        varying vec2 vP, vEdge; flat varying vec4 vForm; flat varying vec4 vDeep, vMain, vNextDeep, vNextMain; flat varying int vRow;
        const vec2 GIRTH[${SEGS}] = vec2[${SEGS}](${LIMB.map(([, , a, b]) => `vec2(${a.toFixed(3)}, ${b.toFixed(3)})`).join(', ')});
        void main() {
          float power = vForm.x, seed = vForm.y, bolt = vDeep.w, low = vForm.z, now = floor(uTime * ${DRAWN}.0) / ${DRAWN}.0;
          vec2 p = vP;
          float n1 = texture2D(tNoise, vec2(p.x * 0.55 + seed, p.y * 0.30 - now * 0.95)).r;
          float d = 9.0, body = 9.0;
          float rise = max(0.0, p.y - vMain.w);
          vec2 q = p + vec2((n1 - 0.5) * 0.16 + (0.05 * sin(p.y * 3.1 - now * 6.0 + seed * 9.0) + 0.14 * (n1 - 0.5)) * rise * 0.7, 0.0);
          for (int i = 0; i < ${SEGS}; i++) {
            vec4 s = texelFetch(tSeg, ivec2(i, vRow), 0); vec2 r = GIRTH[i];
            vec2 ba = s.zw - s.xy, pa = q - s.xy;
            float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
            vec2 v = pa - ba * h;
            float rad = mix(r.x, r.y, h);
            body = min(body, length(v) - rad);
            v.y *= v.y > 0.0 ? mix(0.42, 0.42 / (1.0 + 1.1 * power), low) : 1.4;
            d = min(d, length(v) - rad * 0.8 + (i < 2 ? 0.0 : 0.12 * low));
          }
          float front = vNextDeep.w - p.y + (n1 - 0.5) * 0.7, turned = step(0.0, front), edge = turned * step(front, 0.05) * step(0.001, vNextMain.w);
          vec3 deep = mix(vDeep.rgb, vNextDeep.rgb, turned), mainc = mix(vMain.rgb, vNextMain.rgb, turned);
          float st = texture2D(tNoise, vec2(q.x * mix(1.9, 1.05, low) + seed * 3.0 + n1 * 0.25, p.y * 0.26 - now * 1.35)).r;
          float st2 = texture2D(tNoise, vec2(q.x * mix(3.6, 1.9, low) - seed + n1 * 0.3, p.y * 0.50 - now * 2.3)).r;
          float tongue = smoothstep(0.22, 0.80, st * 0.62 + st2 * 0.38);
          float high = texture2D(tNoise, vec2(q.x * 0.22 + seed * 5.0, now * 0.3)).g;
          float lit = smoothstep(0.0, 0.5, power), w = 0.05 + 0.33 * lit * mix(tongue, 0.4 + 0.6 * tongue, low) * (0.5 + 0.5 * power) * mix(1.0, 0.45 + 0.65 * smoothstep(0.25, 0.75, high), low);
          float spire = texture2D(tNoise, vec2(q.x * 0.62 + seed * 7.0, now * 0.22)).r * 0.7 + texture2D(tNoise, vec2(q.x * 1.7 - seed, now * 0.5)).g * 0.3;
          float reach = (mix(0.3, 0.42, low) + mix(2.1, 0.72, low) * smoothstep(0.34, 0.66, spire)) * (0.85 + 0.25 * power) * lit * (1.0 - pow(min(1.0, abs(vEdge.x) / 0.86), 2.0));
          float f = 1.0 - d / w - low * smoothstep(0.3, 1.0, rise / max(0.05, reach));
          if (f < 0.0) discard;
          float lick = smoothstep(0.02, 0.10, f - (1.0 - tongue) * 0.34);
          float gap = low * (1.0 - smoothstep(0.34, 0.58, st * 0.4 + st2 * 0.6)) * smoothstep(0.05, 0.5, rise);
          float body2 = f * (0.45 + 0.85 * tongue) - 0.4 * gap, cel = smoothstep(0.34, 0.40, body2 - low * (0.08 + 0.22 * smoothstep(0.3, 1.4, rise))), core = smoothstep(0.70, 0.76, f * (0.42 + 0.90 * tongue) * mix(1.0, 0.86 - 0.6 * min(1.0, rise), low) - 0.3 * gap);
          float inked = lick * (1.0 - smoothstep(0.10, 0.16, body2 + 0.4 * f));
          vec3 c = mix(deep * mix(1.1, 0.42, low) * lick, mainc * 1.15, cel * lick);
          c = mix(c, mix(mainc, vec3(1.0, 0.95, 0.8), 0.6) * 1.5, core * lick);
          c = mix(c, mainc * 0.6 + 1.3, edge * lick);
          float r1 = texture2D(tNoise, p * vec2(0.42, 0.30) + vec2(seed + floor(now * 14.0) * 0.37, now * 0.2)).b;
          float arc = smoothstep(0.955, 0.985, r1) * smoothstep(1.9, 0.0, body / 0.24) * step(0.0, body);
          c += (mainc * 1.2 + 0.9) * arc * bolt * 1.8;
          float ground = smoothstep(1.0, 0.8, abs(vEdge.x)) * smoothstep(vMain.w - 0.02, vMain.w + mix(0.8, 0.34, low), p.y + 0.34 * (n1 - 0.35) - 0.12 * tongue) * smoothstep(vMain.w + 0.02, vMain.w + 0.16, p.y - 0.1 * n1);
          c *= clamp(0.55 + power * 1.1, 0.0, 1.15) * smoothstep(0.0, 0.06, power) * ground;
          c *= 0.35 + 0.65 * smoothstep(-0.10, 0.06, body);
          c *= (1.35 + 0.45 * step(mainc.b, mainc.r)) * mix(1.0, 0.66, low);
          c = mix(c, deep * 0.05, inked);
          gl_FragColor = vec4(c, clamp(lick * smoothstep(0.0, 0.06, power), 0.0, 0.94) * ground);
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
      s.owner = owner; s.power = s.surge = s.taken = 0; s.ramp = s.next = null; s.seed = owner * 0.31 + 0.13;
    }
    s.life = 1; s.want = want; s.bolt = bolt;
    if (!s.ramp) s.ramp = ramp; else if (want > 0.01 && !s.next && ramp !== s.ramp) { s.next = ramp; s.taken = 0; s.surge = Math.max(s.surge, HOLDS_UP); }
    s.world.set(world);
  }

  /** The fire on this man leaps up. */
  leap(owner: number, by: number): void {
    for (const s of this.pool) if (s.owner === owner && s.life > 0) s.surge = Math.max(s.surge, by);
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
      if (s.next && (s.taken += dt / TAKES) >= 1) { s.ramp = s.next; s.next = null; s.surge = LEAPS_UP; }
      const goal = s.want + s.surge;
      s.power += (goal - s.power) * Math.min(1, dt * (s.surge > 0.1 ? 24 : 7));
      s.surge *= Math.exp(-dt * 5);
      if (s.want <= 0.01 && s.power < 0.03) { s.life = 0; s.owner = -1; continue; }
      s.want = 0;
      const w = s.world;
      const px = w[0]!, py = w[1]! + 0.12, pz = w[2]!;
      const depth = (px - cx) * this.fwd.x + (py - cy) * this.fwd.y + (pz - cz) * this.fwd.z;
      if (depth < 0.4) continue;
      const o = n * 24, d = this.inst, row = n * SEGS * 4;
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
      const low = Math.min(1, Math.max(0, (0.62 - w[1]!) / 0.3));
      d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = far + 0.62 + 0.5 * Math.min(1.4, s.power) * low;
      d[o + 4] = s.power; d[o + 5] = s.seed;
      d[o + 8] = s.ramp.deep.r; d[o + 9] = s.ramp.deep.g; d[o + 10] = s.ramp.deep.b; d[o + 11] = s.bolt;
      d[o + 12] = s.ramp.main.r; d[o + 13] = s.ramp.main.g; d[o + 14] = s.ramp.main.b; d[o + 15] = (cy * (1 - 1 / (1 + BEHIND / Math.max(0.5, depth))) - py) / Math.max(0.3, this.up.y);
      d[o + 6] = low; d[o + 7] = n;
      const { deep, main } = s.next ?? s.ramp, foot = d[o + 15]!, top = far * 1.5;
      d[o + 16] = deep.r; d[o + 17] = deep.g; d[o + 18] = deep.b; d[o + 19] = s.next ? foot - 0.4 + (top - foot + 0.8) * s.taken : -99;
      d[o + 20] = main.r; d[o + 21] = main.g; d[o + 22] = main.b; d[o + 23] = s.next ? 1 : 0;
      n++;
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.buffer.needsUpdate = true;
      this.tex.needsUpdate = true;
    }
  }
}
