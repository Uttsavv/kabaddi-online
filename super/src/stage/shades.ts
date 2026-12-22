import * as THREE from 'three';
import { BONES, type Bone } from '../contract';
import { OVERLAY, type Ramp, type Shared, type StageTextures, uniform } from './shared';

export const SHADES = 16;
const at = (b: Bone): number => BONES.findIndex(([n]) => n === b) * 3;
export const JOINT = Object.fromEntries(BONES.map(([n], i) => [n, i * 3])) as Record<Bone, number>;

const LIMB: readonly (readonly [Bone, Bone, number, number])[] = [
  ['hips', 'spine2', 0.15, 0.14], ['spine2', 'chest', 0.14, 0.17], ['chest', 'neck', 0.17, 0.08], ['neck', 'head', 0.07, 0.11],
  ['clavL', 'upperArmL', 0.09, 0.08], ['clavR', 'upperArmR', 0.09, 0.08],
  ['upperArmL', 'foreArmL', 0.07, 0.05], ['upperArmR', 'foreArmR', 0.07, 0.05], ['foreArmL', 'handL', 0.05, 0.035], ['foreArmR', 'handR', 0.05, 0.035],
  ['thighL', 'calfL', 0.1, 0.065], ['thighR', 'calfR', 0.1, 0.065], ['calfL', 'footL', 0.065, 0.045], ['calfR', 'footR', 0.065, 0.045],
  ['footL', 'toeL', 0.05, 0.04], ['footR', 'toeR', 0.05, 0.04],
];
const SEGS = LIMB.length;
const PAIRS = LIMB.map(([a, b]) => [at(a), at(b)] as const);

export type ShadeKind = 'aura' | 'ghost';

class Shade {
  owner = -1;
  kind: ShadeKind = 'aura';
  power = 0;
  want = 0;
  born = 0;
  life = 0;
  seed = 0;
  bolt = 0;
  vx = 0;
  vz = 0;
  ramp: Ramp | null = null;
  readonly world = new Float32Array(BONES.length * 3);
}

/** Flame and silhouette billboards: each pixel measures its distance to the body's projected limbs, so the shape follows any pose. */
export class Shades {
  readonly mesh: THREE.Mesh;
  readonly pool = Array.from({ length: SHADES }, () => new Shade());
  private readonly segs = new Float32Array(SEGS * 2 * SHADES * 4);
  private readonly tex = new THREE.DataTexture(this.segs, SEGS * 2, SHADES, THREE.RGBAFormat, THREE.FloatType);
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
        varying vec2 vP; flat varying vec4 vForm; flat varying vec4 vDeep, vMain; flat varying int vRow;
        void main() {
          vRow = gl_InstanceID;
          vP = position.xy * aBox.w + vec2(0.0, aBox.w * 0.22);
          vForm = aForm; vDeep = aDeep; vMain = aMain;
          vec4 mv = viewMatrix * vec4(aBox.xyz, 1.0);
          mv.xy += vP;
          mv.xyz *= 1.0 + 0.38 / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform highp sampler2D tSeg; uniform sampler2D tNoise; uniform float uTime;
        varying vec2 vP; flat varying vec4 vForm; flat varying vec4 vDeep, vMain; flat varying int vRow;
        void main() {
          float power = vForm.x, seed = vForm.y, ghost = vForm.z, age = vForm.w, bolt = vDeep.w;
          vec2 p = vP;
          float n1 = texture2D(tNoise, vec2(p.x * 0.55 + seed, p.y * 0.30 - uTime * 0.95)).r;
          float d = 9.0, body = 9.0;
          float amp = ghost > 0.5 ? 0.03 : 0.16;
          float rise = max(0.0, p.y - vMain.w) * step(ghost, 0.5);
          vec2 q = p + vec2((n1 - 0.5) * amp + (0.05 * sin(p.y * 3.1 - uTime * 6.0 + seed * 9.0) + 0.14 * (n1 - 0.5)) * rise * 0.7, 0.0);
          for (int i = 0; i < ${SEGS}; i++) {
            vec4 s = texelFetch(tSeg, ivec2(i * 2, vRow), 0), r = texelFetch(tSeg, ivec2(i * 2 + 1, vRow), 0);
            vec2 ba = s.zw - s.xy, pa = q - s.xy;
            float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
            vec2 v = pa - ba * h;
            float rad = mix(r.x, r.y, h);
            body = min(body, length(v) - rad);
            v.y *= v.y > 0.0 ? 0.42 : 1.4;
            d = min(d, length(v) - rad * 0.8);
          }
          vec3 deep = vDeep.rgb, mainc = vMain.rgb;
          if (ghost > 0.5) {
            float brush = texture2D(tNoise, vec2(p.x * 0.8 + p.y * 0.25 + seed, p.y * 3.4)).r * 0.6 + n1 * 0.4;
            float fill = smoothstep(0.015, -0.025, body);
            float rim = smoothstep(0.055, 0.0, abs(body + 0.012));
            float keep = smoothstep(age * 1.15 - 0.12, age * 1.15 + 0.12, brush);
            vec3 c = mainc * (fill * (0.22 + 0.45 * brush) + rim * 1.5) + deep * fill * 0.35;
            float a = max(fill * 0.55, rim * 0.8) * keep * power;
            gl_FragColor = vec4(c * keep * power, a * 0.6);
            return;
          }
          float st = texture2D(tNoise, vec2(q.x * 1.9 + seed * 3.0 + n1 * 0.25, p.y * 0.26 - uTime * 1.35)).r;
          float st2 = texture2D(tNoise, vec2(q.x * 3.6 - seed + n1 * 0.3, p.y * 0.50 - uTime * 2.3)).r;
          float tongue = smoothstep(0.22, 0.80, st * 0.62 + st2 * 0.38);
          float w = 0.05 + 0.33 * tongue * (0.5 + 0.5 * power);
          float f = 1.0 - d / w;
          if (f < 0.0) discard;
          float lick = smoothstep(0.02, 0.26, f - (1.0 - tongue) * 0.30);
          float hot = smoothstep(0.40, 0.95, f * (0.45 + 0.85 * st2));
          float band = smoothstep(0.02, 0.09, lick) * 0.35;
          float cel = smoothstep(0.46, 0.54, lick) * 0.55 + smoothstep(0.52, 0.62, f * (0.45 + 0.85 * tongue)) * 0.7;
          vec3 c = deep * (band + lick * 0.45) + mainc * cel * 0.75 + mix(mainc, vec3(1.0, 0.95, 0.85), 0.45) * hot * hot * 0.6;
          float r1 = texture2D(tNoise, p * vec2(0.42, 0.30) + vec2(seed + floor(uTime * 14.0) * 0.37, uTime * 0.2)).b;
          float arc = smoothstep(0.955, 0.985, r1) * smoothstep(1.9, 0.0, body / 0.24) * step(0.0, body);
          c += (mainc * 1.2 + 0.9) * arc * bolt * 1.8;
          float ground = smoothstep(vMain.w - 0.02, vMain.w + 0.34, p.y + 0.10 * n1);
          c *= power * ground;
          gl_FragColor = vec4(c, clamp(lick * 0.42 * power, 0.0, 0.5) * ground);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  aura(owner: number, world: Float32Array, ramp: Ramp, want: number, bolt: number): void {
    let s = this.pool.find((q) => q.kind === 'aura' && q.owner === owner && q.life > 0);
    if (!s) {
      if (want <= 0.01) return;
      s = this.free();
      s.kind = 'aura'; s.owner = owner; s.power = 0; s.seed = owner * 0.31 + 0.13;
    }
    s.life = 1; s.want = want; s.ramp = ramp; s.bolt = bolt;
    s.world.set(world);
  }

  ghost(owner: number, world: Float32Array, ramp: Ramp, now: number, life: number, power: number, vx = 0, vz = 0): void {
    const s = this.free();
    s.kind = 'ghost'; s.owner = owner; s.born = now; s.life = life; s.power = power; s.ramp = ramp; s.seed = (now * 7.3) % 1; s.vx = vx; s.vz = vz;
    s.world.set(world);
  }

  private free(): Shade {
    let best = this.pool[0]!;
    for (const s of this.pool) {
      if (s.life <= 0) return s;
      if (s.kind === 'ghost' && (best.kind !== 'ghost' || s.born < best.born)) best = s;
    }
    return best;
  }

  update(camera: THREE.PerspectiveCamera, now: number, dt: number): void {
    const e = camera.matrixWorld.elements;
    this.right.set(e[0]!, e[1]!, e[2]!);
    this.up.set(e[4]!, e[5]!, e[6]!);
    this.fwd.set(-e[8]!, -e[9]!, -e[10]!);
    const cx = e[12]!, cy = e[13]!, cz = e[14]!;
    let n = 0;
    for (const s of this.pool) {
      if (s.life <= 0 || !s.ramp) continue;
      let age = 0;
      if (s.kind === 'aura') {
        s.power += (s.want - s.power) * Math.min(1, dt * 7);
        if (s.want <= 0.01 && s.power < 0.03) { s.life = 0; s.owner = -1; continue; }
        s.want = 0;
      } else {
        age = (now - s.born) / s.life;
        if (age >= 1) { s.life = 0; continue; }
      }
      const w = s.world, dx = s.vx * age * s.life, dz = s.vz * age * s.life;
      const px = w[0]! + dx, py = w[1]! + 0.12, pz = w[2]! + dz;
      const depth = (px - cx) * this.fwd.x + (py - cy) * this.fwd.y + (pz - cz) * this.fwd.z;
      if (depth < 0.4) continue;
      const o = n * 16, d = this.inst, row = n * SEGS * 8;
      let far = 0.4;
      for (let i = 0; i < SEGS; i++) {
        const [a, b] = PAIRS[i]!, k = row + i * 8;
        for (let j = 0; j < 2; j++) {
          const q = j ? b : a;
          const x = w[q]! + dx - px, y = w[q + 1]! - py, z = w[q + 2]! + dz - pz;
          const zoom = depth / Math.max(0.3, depth + x * this.fwd.x + y * this.fwd.y + z * this.fwd.z);
          const u = (x * this.right.x + y * this.right.y + z * this.right.z) * zoom;
          let v = (x * this.up.x + y * this.up.y + z * this.up.z) * zoom;
          if (i === 3 && j) v += 0.07;
          this.segs[k + j * 2] = u; this.segs[k + j * 2 + 1] = v;
          this.segs[k + 4 + j] = LIMB[i]![2 + j]! as number;
          far = Math.max(far, Math.abs(u), Math.abs(v));
        }
      }
      d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = far + (s.kind === 'aura' ? 0.7 : 0.2);
      d[o + 4] = s.power; d[o + 5] = s.seed; d[o + 6] = s.kind === 'ghost' ? 1 : 0; d[o + 7] = age;
      d[o + 8] = s.ramp.deep.r; d[o + 9] = s.ramp.deep.g; d[o + 10] = s.ramp.deep.b; d[o + 11] = s.bolt;
      d[o + 12] = s.ramp.main.r; d[o + 13] = s.ramp.main.g; d[o + 14] = s.ramp.main.b; d[o + 15] = -py * this.up.y - 0.05;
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

export const FEET = 3;

/** Contact darkening under each foot and the hips. */
export class Contacts {
  readonly mesh: THREE.Mesh;
  private readonly data: Float32Array;
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();

  constructor(private readonly capacity: number) {
    this.data = new Float32Array(capacity * FEET * 4);
    this.attr = new THREE.InstancedBufferAttribute(this.data, 4);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aAt', this.attr);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      vertexShader: `attribute vec4 aAt; varying vec2 vP; varying float vA;
        void main() { vP = position.xz; vA = aAt.w; vec4 mv = viewMatrix * vec4(aAt.x + position.x * aAt.y, 0.008, aAt.z + position.z * aAt.y, 1.0); mv.xyz *= 0.999; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vP; varying float vA; void main() { float d = max(0.0, 1.0 - length(vP)); gl_FragColor = vec4(0.0, 0.0, 0.0, min(0.92, d * d * vA)); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  update(worlds: readonly Float32Array[]): void {
    const d = this.data, n = Math.min(this.capacity, worlds.length);
    for (let i = 0; i < n; i++) {
      const w = worlds[i]!;
      let k = 0;
      for (const [b, size, dark] of [['footL', 0.3, 1.25], ['footR', 0.3, 1.25], ['hips', 0.75, 0.7]] as const) {
        const j = JOINT[b], o = (i * FEET + k++) * 4;
        const h = Math.max(0, w[j + 1]! - (b === 'hips' ? 0.15 : 0.08));
        const toe = b === 'hips' ? 0 : 0.5;
        const t = b === 'footL' ? JOINT.toeL : JOINT.toeR;
        d[o] = w[j]! * (1 - toe) + w[t]! * toe;
        d[o + 1] = size + h * 0.35;
        d[o + 2] = w[j + 2]! * (1 - toe) + w[t + 2]! * toe;
        d[o + 3] = dark / (1 + h * (b === 'hips' ? 1.1 : 6));
      }
    }
    this.geometry.instanceCount = n * FEET;
    this.attr.needsUpdate = true;
  }
}
