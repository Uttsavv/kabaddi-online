import * as THREE from 'three';
import { BONES, type Bone } from '../contract';
import { OVERLAY, type Ramp, type Shared, type StageTextures, uniform } from './shared';

/** How fast a fire that nothing feeds goes out. */
const DIES = 20;
/** How far a fire that changes sides leaps above its height. */
const LEAPS_UP = 0.9;
/** Seconds nothing burns between the fire of one side and that of the other. */
const BARE = 0.05;
/** Pictures a second the fire is drawn at, as on paper. */
const DRAWN = 20;
/** Metres behind a man that his fire stands. */
const BEHIND = 0.55;
/** And behind a man who lies and holds on to one who still stands. */
const HUGS = 0.12;
/** Metres from the camera at which the fire of a holder burns in full, and the least share of it that is left nearer by: it would fill the picture. */
const NEARBY = [4.2, 0.72] as const;
/** Metres further back for the men who hold the raider, past those on his far side. */
const PILE_DEEP = 0.1;
/** Metres behind the farthest man on the pile, and at most. */
const FARTHEST = [0.35, 2] as const;
/** Metres behind the middle of the pile once it has won: the fire then comes up between the men. */
const ROOTED = 0.05;
/** Numbers each fire hands to the shader. */
const STRIDE = 19;
/** How far a fire bends back for each metre a second its man runs, and the speed at which it burns as one sheet. */
const STREAMS = [0.2, 4.5] as const;
/** Metres to either side of his chest that a man's fire may tower, how fast it thins beyond them if he stands, and how much lower it is there if he lies. */
const STRAYS = [0.34, 7, 0.7] as const;
/** Strengths between which a standing man's fire grows into a blaze, its tongues to the metre by then, and how many metres broader it is at his shoulders. */
const BLAZE = [0.55, 1.15, 3.3, 0.24] as const;
/** How much lower the blaze of a pile burns at its sides, and the metres from its middle at which that starts and ends. */
const PEAKS = [0.8, 0.2, 0.95] as const;
export const SHADES = 8;
const at = (b: Bone): number => BONES.findIndex(([n]) => n === b) * 3;
export const JOINT = Object.fromEntries(BONES.map(([n], i) => [n, i * 3])) as Record<Bone, number>;

const LIMB: readonly (readonly [Bone, Bone, number, number])[] = [
  ['hips', 'chest', 0.15, 0.17], ['neck', 'head', 0.08, 0.11],
  ['upperArmL', 'foreArmL', 0.07, 0.05], ['upperArmR', 'foreArmR', 0.07, 0.05], ['foreArmL', 'handL', 0.05, 0.035], ['foreArmR', 'handR', 0.05, 0.035],
  ['thighL', 'calfL', 0.1, 0.065], ['thighR', 'calfR', 0.1, 0.065], ['calfL', 'footL', 0.065, 0.045], ['calfR', 'footR', 0.065, 0.045],
];
const SEGS = LIMB.length;
/** The segment from which on they are legs, which burn lower. */
const LEGS = LIMB.findIndex(([a]) => a === 'thighL');
const TO = new THREE.Vector3();
const PAIRS = LIMB.map(([a, b]) => [at(a), at(b)] as const);

class Shade {
  owner = -1;
  power = 0;
  want = 0;
  life = 0;
  seed = 0;
  bolt = 0;
  ramp: Ramp | null = null;
  /** The colour that breaks out once the one he has now is out. */
  next: Ramp | null = null;
  out = 0;
  surge = 0;
  /** Metres behind him that his fire stands now. */
  back: number = BEHIND;
  readonly world = new Float32Array(BONES.length * 3);
  readonly was = new THREE.Vector3(NaN, 0, 0);
  readonly runs = new THREE.Vector3();
}

/** Strength from which a fire starts to tower and at which it stands highest, and how much taller it is by then. */
const TOWERS = [0.85, 1.5, 0.9] as const;
/** Flame billboards: each pixel measures its distance to the body's projected limbs, so the shape follows any pose. */
export class Shades {
  readonly mesh: THREE.Mesh;
  readonly pool = Array.from({ length: SHADES }, () => new Shade());
  private readonly segs = new Float32Array(SEGS * SHADES * 4);
  private readonly tex = new THREE.DataTexture(this.segs, SEGS, SHADES, THREE.RGBAFormat, THREE.FloatType);
  private readonly inst = new Float32Array(SHADES * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.inst, STRIDE, 1);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  /** Whether the men who held the raider have won. */
  won = false;

  constructor(tex: StageTextures, shared: Shared) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aBox', 'aForm', 'aDeep', 'aMain'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.setAttribute('aFlow', new THREE.InterleavedBufferAttribute(this.buffer, 3, 16));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { tSeg: uniform(this.tex), tNoise: uniform(tex.noise), uTime: shared.time },
      vertexShader: /* glsl */ `
        attribute vec4 aBox, aForm, aDeep, aMain; attribute vec3 aFlow;
        varying vec2 vP, vEdge; flat varying vec4 vForm; flat varying vec4 vDeep, vMain; flat varying int vRow; flat varying vec2 vFlow;
        void main() {
          vEdge = position.xy;
          vRow = int(aForm.w);
          vP = position.xy * aBox.w + vec2(0.0, aBox.w * 0.22);
          vFlow = aFlow.xy; vForm = aForm; vDeep = aDeep; vMain = aMain;
          vec4 mv = viewMatrix * vec4(aBox.xyz, 1.0);
          mv.xy += vP;
          mv.xyz *= 1.0 + aFlow.z / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform highp sampler2D tSeg; uniform sampler2D tNoise; uniform float uTime;
        varying vec2 vP, vEdge; flat varying vec4 vForm; flat varying vec4 vDeep, vMain; flat varying int vRow; flat varying vec2 vFlow;
        const vec2 GIRTH[${SEGS}] = vec2[${SEGS}](${LIMB.map(([, , a, b]) => `vec2(${a.toFixed(3)}, ${b.toFixed(3)})`).join(', ')});
        void main() {
          float power = vForm.x, seed = vForm.y, bolt = vDeep.w, low = vForm.z, now = floor(uTime * ${DRAWN}.0) / ${DRAWN}.0;
          vec2 p = vP;
          float n1 = texture2D(tNoise, vec2(p.x * 0.55 + seed, p.y * 0.30 - now * 0.95)).r;
          float d = 9.0, body = 9.0;
          float rise = max(0.0, p.y - vMain.w);
          vec2 q = p + vec2((n1 - 0.5) * 0.16 + (0.05 * sin(p.y * 3.1 - now * 6.0 + seed * 9.0) + 0.14 * (n1 - 0.5)) * rise * 0.7, 0.0);
          vec2 dir = vec2(0.0, 1.0) - vFlow * ${STREAMS[0].toFixed(2)} * (1.0 - low); dir = normalize(vec2(dir.x, max(0.3, dir.y)));
          float runs = smoothstep(0.0, ${STREAMS[1].toFixed(1)}, length(vFlow)) * (1.0 - low), side = q.x * dir.y - (q.y - vMain.w) * dir.x;
          for (int i = 0; i < ${SEGS}; i++) {
            vec4 s = texelFetch(tSeg, ivec2(i, vRow), 0); vec2 r = GIRTH[i];
            vec2 ba = s.zw - s.xy, pa = q - s.xy;
            float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
            vec2 v = pa - ba * h;
            float rad = mix(r.x, r.y, h);
            body = min(body, length(v) - rad);
            float along = dot(v, dir);
            v += dir * along * ((along > 0.0 ? mix(0.42 - 0.14 * runs, 0.42 / (1.0 + 1.1 * power), low) : 1.4) - 1.0);
            d = min(d, length(v) - rad * 0.8 + (i < 2 ? 0.0 : i < ${LEGS} ? 0.12 * low : 0.16 + 0.3 * low));
          }
          vec2 trunk = texelFetch(tSeg, ivec2(0, vRow), 0).zw;
          float big = (1.0 - low) * smoothstep(${BLAZE[0].toFixed(2)}, ${BLAZE[1].toFixed(2)}, power);
          float strays = abs(side - (trunk.x * dir.y - (trunk.y - vMain.w) * dir.x));
          vec3 deep = vDeep.rgb, mainc = vMain.rgb;
          float st = texture2D(tNoise, vec2(side * mix(1.9, 1.05, low) + seed * 3.0 + n1 * 0.25, p.y * 0.26 - now * 1.35)).r;
          float st2 = texture2D(tNoise, vec2(side * mix(3.6, 1.9, low) - seed + n1 * 0.3, p.y * 0.50 - now * 2.3)).r;
          float full = smoothstep(0.9, 1.25, power), tongue = smoothstep(0.22 - 0.16 * full, 0.80 - 0.2 * full, st * 0.62 + st2 * 0.38), roots = (1.0 - low) * smoothstep(0.22, 0.04, body) * smoothstep(1.62, 1.2, rise) * (0.35 + 0.65 * smoothstep(0.35, 0.6, texture2D(tNoise, vec2(side * 0.9 + seed * 2.0, now * 0.4)).g));
          float held = mix(tongue, 0.4 + 0.6 * tongue, roots);
          float high = texture2D(tNoise, vec2(q.x * 0.22 + seed * 5.0, now * 0.3)).g;
          float lit = smoothstep(0.0, 0.5, power), w = 0.05 + 0.33 * lit * mix(held, 0.4 + 0.6 * tongue, low) * (0.5 + 0.5 * power) * mix(1.0, 0.45 + 0.65 * smoothstep(0.25, 0.75, high), low);
          float spire = 0.3 * full + texture2D(tNoise, vec2(q.x * mix(0.62, 0.95, low) + seed * 7.0, now * 0.22)).r * 0.7 + texture2D(tNoise, vec2(q.x * mix(1.7, 2.3, low) - seed, now * 0.5)).g * 0.3;
          float reach = (mix(0.3, 0.28, low) + mix(1.6, mix(0.95, 1.75, smoothstep(0.8, 1.25, power)), low) * smoothstep(mix(0.34, 0.24, low), mix(0.66, 0.82, low), spire)) * (0.85 + 0.25 * power) * (1.0 + ${TOWERS[2].toFixed(2)} * (1.0 - 0.4 * low) * smoothstep(${TOWERS[0].toFixed(2)}, ${TOWERS[1].toFixed(2)}, power)) * lit * (1.0 - pow(min(1.0, abs(vEdge.x) / mix(0.56, 0.86, low)), 2.0)) * (1.0 - ${STRAYS[2].toFixed(2)} * low * smoothstep(${STRAYS[0].toFixed(2)}, ${(STRAYS[0] * 2).toFixed(2)}, strays));
          w *= 1.0 + mix(0.8, 0.5, 1.0 - low) * smoothstep(${TOWERS[0].toFixed(2)}, ${TOWERS[1].toFixed(2)}, power);
          float wide = abs(q.x - trunk.x) * low * full;
          reach *= 1.0 - ${PEAKS[0].toFixed(2)} * smoothstep(${PEAKS[1].toFixed(2)}, ${PEAKS[2].toFixed(2)}, wide);
          float across = (side + 0.18 * d) * mix(5.2, ${BLAZE[2].toFixed(2)}, big) + seed * 9.0 + 0.5 * (n1 - 0.5), col = floor(across), off = abs(fract(across) - 0.5) * 2.0;
          float tall = 0.55 + 0.45 * sin(col * 2.4 + now * (5.0 + mod(col, 3.0)) + seed * 11.0);
          w *= mix(0.3 + 0.35 * runs + 1.75 * mix(0.45, 1.0, tall) * mix(pow(1.0 - off, 1.25), 0.7, 0.55 * roots), 1.0, 0.55 * low);
          d += (1.0 - low) * smoothstep(0.42, 0.25, power) * 0.14 * mix(off, 1.0, 0.5 - 0.5 * tall) * smoothstep(0.5, 1.4, rise);
          d += (1.0 - low * low) * smoothstep(0.95, 0.4, power) * 1.1 * max(0.0, p.y - texelFetch(tSeg, ivec2(1, vRow), 0).w + 0.12 - 0.7 * tongue * tall);
          d += (1.0 - low) * ${STRAYS[1].toFixed(2)} * max(0.0, strays - ${STRAYS[0].toFixed(2)} - ${BLAZE[3].toFixed(2)} * big * smoothstep(2.3, 1.1, rise)) * smoothstep(0.06, 0.4, body);
          float f = min(mix(1.35, 9.0, low), 1.0 - d / w) - low * smoothstep(0.3, 1.0, rise / max(0.05, reach));
          if (f < 0.0) discard;
          float gap = low * (1.0 - 0.15 * full) * (1.0 - smoothstep(0.34, 0.58, st * 0.4 + st2 * 0.6)) * smoothstep(0.05, 0.5, rise);
          float lick = smoothstep(0.02, 0.10, f - (1.0 - held) * 0.34 - 0.6 * gap * smoothstep(0.3, 0.9, rise));
          float body2 = min(f, 1.0 - 0.45 * roots * (1.0 - tongue)) * (0.45 + 0.85 * tongue) - 0.4 * gap, cel = smoothstep(0.34, 0.40, body2 - low * (0.08 + 0.22 * smoothstep(0.3, 1.4, rise))), heat = f * (0.42 + 0.90 * tongue) * mix(1.0, 0.86 - 0.6 * min(1.0, rise) + 0.34 * full * smoothstep(0.5, 0.1, wide) * smoothstep(1.5, 0.4, rise), low) - 0.3 * gap, core = smoothstep(0.70, 0.76, heat);
          float inked = lick * (1.0 - smoothstep(0.10, 0.16, body2 + 0.4 * f));
          vec3 c = mix(deep * mix(1.1, 0.42, low) * lick, mix(deep, mainc, 0.72) * 0.9, cel * lick);
          c = mix(c, mix(mainc, vec3(1.0, 0.95, 0.8), 0.18), core * lick);
          float st3 = texture2D(tNoise, vec2(side * 2.6 + seed * 5.0 + n1 * 0.45, p.y * 0.42 - now * 1.8)).r;
          float seam = smoothstep(0.50, 0.45, st3) * smoothstep(0.30, 0.55, f) * smoothstep(0.45, 0.8, power) * lick;
          c = mix(c, mix(deep, mainc, 0.25), 0.85 * seam);
          float hollow = max(low * (1.0 - 0.85 * full) * smoothstep(0.9, 1.7, f), smoothstep(mix(0.92, 0.78, low), mix(1.12, 0.92, low), heat));
          c = mix(c, deep * 0.5, 0.8 * hollow);
          float r1 = texture2D(tNoise, p * vec2(0.42, 0.30) + vec2(seed + floor(now * 14.0) * 0.37, now * 0.2)).b;
          float arc = smoothstep(0.955, 0.985, r1) * smoothstep(1.9, 0.0, body / 0.24) * step(0.0, body);
          c += (mainc * 1.2 + 0.9) * arc * bolt * 1.8;
          float ground = smoothstep(1.0, 0.8, abs(vEdge.x)) * smoothstep(vMain.w - 0.02, vMain.w + mix(0.8, 0.34, low), p.y + 0.34 * (n1 - 0.35) - 0.12 * tongue) * smoothstep(vMain.w + 0.02, vMain.w + 0.16, p.y - 0.1 * n1);
          c *= clamp(0.55 + power * 1.1, 0.0, 1.15) * smoothstep(0.0, 0.06, power) * ground;
          c *= 0.25 + 0.75 * smoothstep(-0.06, 0.07, body);
          c *= (1.35 + 0.45 * step(mainc.b, mainc.r)) * mix(1.0, 0.92, low);
          c = mix(c, deep * 0.05, inked);
          gl_FragColor = vec4(c, clamp(lick * smoothstep(0.0, 0.06, power), 0.0, 0.94) * (1.0 - 0.35 * hollow) * ground);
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
      s.was.x = NaN; s.owner = owner; s.power = s.surge = s.out = 0; s.back = BEHIND; s.ramp = s.next = null; s.seed = owner * 0.31 + 0.13;
    }
    s.life = 1; s.want = want; s.bolt = bolt;
    if (!s.ramp) s.ramp = ramp; else if (want > 0.01 && !s.next && ramp !== s.ramp) { s.next = ramp; s.out = 0; }
    s.world.set(world);
  }

  /** The fire on this man leaps up. */
  leap(owner: number, by: number): void {
    for (const s of this.pool) if (s.owner === owner && s.life > 0) s.surge = Math.max(s.surge, by);
  }

  /** The fire of one man goes on burning as that of another. */
  handOver(from: number, to: number): void {
    const s = this.pool.find((q) => q.owner === from && q.life > 0);
    if (s && !this.pool.some((q) => q.owner === to && q.life > 0)) s.owner = to;
  }

  private free(): Shade {
    let best = this.pool[0]!;
    for (const s of this.pool) {
      if (s.life <= 0) return s;
      if (s.power < best.power) best = s;
    }
    return best;
  }

  /** `hides` tells whether a man is out of the picture, and his fire with him; `holds` whether he has hold of the raider, who stands at `raider`. */
  update(camera: THREE.PerspectiveCamera, dt: number, hides: (owner: number) => boolean, holds: (owner: number) => boolean, raider: Float32Array | undefined, piles: readonly Float32Array[] = []): void {
    const e = camera.matrixWorld.elements;
    this.right.set(e[0]!, e[1]!, e[2]!);
    this.up.set(e[4]!, e[5]!, e[6]!);
    this.fwd.set(-e[8]!, -e[9]!, -e[10]!);
    const cx = e[12]!, cy = e[13]!, cz = e[14]!;
    let n = 0;
    for (const s of this.pool) {
      if (s.life <= 0 || !s.ramp) continue;
      if (s.next && s.power < 0.05 && (s.out += dt) > BARE) { s.ramp = s.next; s.next = null; s.surge = LEAPS_UP; }
      const goal = s.next ? 0 : s.want + s.surge;
      s.power += (goal - s.power) * Math.min(1, dt * (s.next ? 30 : s.surge > 0.1 ? 24 : s.want <= 0.01 ? DIES : 7));
      s.surge *= Math.exp(-dt * 5);
      if (s.want <= 0.01 && s.power < 0.03) { s.life = 0; s.owner = -1; continue; }
      s.want = 0;
      const w = s.world;
      if (dt > 1e-4) {
        TO.set(w[0]!, w[1]!, w[2]!);
        const fast = s.was.x === s.was.x ? s.was.distanceTo(TO) / dt : 99;
        if (fast < 12) s.runs.lerp(s.was.subVectors(TO, s.was).divideScalar(dt), Math.min(1, dt * 9)); else s.runs.setScalar(0);
        s.was.copy(TO);
      }
      const px = w[0]!, py = w[1]! + 0.12, pz = w[2]!;
      const depth = (px - cx) * this.fwd.x + (py - cy) * this.fwd.y + (pz - cz) * this.fwd.z;
      if (depth < 0.4 || hides(s.owner)) continue;
      const gripping = raider && holds(s.owner), deeper = (v: Float32Array) => (v[0]! - px) * this.fwd.x + (v[1]! - py) * this.fwd.y + (v[2]! - pz) * this.fwd.z;
      const beyond = gripping ? piles.reduce((far, v) => Math.max(far, deeper(v) - BEHIND + FARTHEST[0]), deeper(raider) + PILE_DEEP) : 0;
      const low = Math.min(1, Math.max(0, (0.62 - w[1]!) / 0.3)) * Math.min(1, Math.max(0, (0.75 - w[JOINT.chest + 1]!) / 0.2));
      const hugs = raider && holds(s.owner) ? low * Math.min(1, Math.max(0, (raider[JOINT.chest + 1]! - 0.6) / 0.2)) : 0;
      const behind = this.won && gripping ? ROOTED : BEHIND + Math.min(FARTHEST[1], Math.max(0, beyond));
      s.back += (THREE.MathUtils.lerp(behind, HUGS, hugs) - s.back) * Math.min(1, dt * 14);
      const power = s.power * (holds(s.owner) ? Math.min(1, Math.max(NEARBY[1], depth / NEARBY[0])) : 1);
      const o = n * STRIDE, d = this.inst, row = n * SEGS * 4;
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
      d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = far + 0.62 + 0.5 * Math.min(1.4, power) * low + TOWERS[2] * Math.min(1, Math.max(0, (power - TOWERS[0]) / (TOWERS[1] - TOWERS[0])));
      d[o + 4] = power; d[o + 5] = s.seed;
      d[o + 8] = s.ramp.deep.r; d[o + 9] = s.ramp.deep.g; d[o + 10] = s.ramp.deep.b; d[o + 11] = s.bolt;
      d[o + 12] = s.ramp.main.r; d[o + 13] = s.ramp.main.g; d[o + 14] = s.ramp.main.b; d[o + 15] = (cy * (1 - 1 / (1 + s.back / Math.max(0.5, depth))) - py) / Math.max(0.3, this.up.y);
      d[o + 6] = low; d[o + 7] = n; d[o + 16] = s.runs.dot(this.right); d[o + 17] = s.runs.dot(this.up); d[o + 18] = s.back;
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
