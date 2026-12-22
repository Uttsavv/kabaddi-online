import * as THREE from 'three';
import type { Bone } from '../contract';
import { JOINT, OVERLAY, damp, type Ramp, type Shared, type StageTextures, uniform } from './shared';

const LIMB: readonly (readonly [Bone, Bone, number, number])[] = [
  ['hips', 'chest', 0.15, 0.17], ['neck', 'head', 0.08, 0.11],
  ['upperArmL', 'foreArmL', 0.07, 0.05], ['upperArmR', 'foreArmR', 0.07, 0.05], ['foreArmL', 'handL', 0.05, 0.035], ['foreArmR', 'handR', 0.05, 0.035],
  ['thighL', 'calfL', 0.1, 0.065], ['thighR', 'calfR', 0.1, 0.065], ['calfL', 'footL', 0.065, 0.045], ['calfR', 'footR', 0.065, 0.045],
];
const SEGS = LIMB.length;

/** Flame around one man. Each pixel measures its distance to his projected limbs, so the shape follows any pose. */
export class Aura {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  power = 0;
  private readonly segs = Array.from({ length: SEGS }, () => new THREE.Vector4());
  private readonly box = new THREE.Vector4();
  private readonly deep = new THREE.Color();
  private readonly main = new THREE.Color();
  private readonly strength = uniform(0);
  private readonly ground = uniform(0);
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  constructor(tex: StageTextures, shared: Shared) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { uSeg: uniform(this.segs), uBox: uniform(this.box), uDeep: uniform(this.deep), uMain: uniform(this.main), uPower: this.strength, uGround: this.ground, tNoise: uniform(tex.noise), uTime: shared.worldTime },
      vertexShader: /* glsl */ `
        uniform vec4 uBox; varying vec2 vP;
        void main() {
          vP = position.xy * uBox.w + vec2(0.0, uBox.w * 0.22);
          vec4 mv = viewMatrix * vec4(uBox.xyz, 1.0);
          mv.xy += vP;
          mv.xyz *= 1.0 + 0.55 / max(0.5, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uSeg[${SEGS}]; uniform sampler2D tNoise; uniform float uTime, uPower, uGround; uniform vec3 uDeep, uMain;
        varying vec2 vP;
        const vec2 GIRTH[${SEGS}] = vec2[${SEGS}](${LIMB.map(([, , a, b]) => `vec2(${a.toFixed(3)}, ${b.toFixed(3)})`).join(', ')});
        void main() {
          vec2 p = vP;
          float n1 = texture2D(tNoise, vec2(p.x * 0.55, p.y * 0.30 - uTime * 0.95)).r;
          float d = 9.0, body = 9.0;
          float rise = max(0.0, p.y - uGround);
          vec2 q = p + vec2((n1 - 0.5) * 0.16 + (0.05 * sin(p.y * 3.1 - uTime * 6.0) + 0.14 * (n1 - 0.5)) * rise * 0.7, 0.0);
          for (int i = 0; i < ${SEGS}; i++) {
            vec4 s = uSeg[i]; vec2 r = GIRTH[i];
            vec2 ba = s.zw - s.xy, pa = q - s.xy;
            float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
            vec2 v = pa - ba * h;
            float rad = mix(r.x, r.y, h);
            body = min(body, length(v) - rad);
            v.y *= v.y > 0.0 ? 0.42 : 1.4;
            d = min(d, length(v) - rad * 0.8);
          }
          float st = texture2D(tNoise, vec2(q.x * 1.9 + n1 * 0.25, p.y * 0.26 - uTime * 1.35)).r;
          float st2 = texture2D(tNoise, vec2(q.x * 3.6 + n1 * 0.3, p.y * 0.50 - uTime * 2.3)).r;
          float tongue = smoothstep(0.22, 0.80, st * 0.62 + st2 * 0.38);
          float f = 1.0 - d / (0.05 + 0.33 * tongue * (0.5 + 0.5 * uPower));
          if (f < 0.0) discard;
          float lick = smoothstep(0.02, 0.26, f - (1.0 - tongue) * 0.30);
          float hot = smoothstep(0.40, 0.95, f * (0.45 + 0.85 * st2));
          float cel = smoothstep(0.46, 0.54, lick) * 0.55 + smoothstep(0.52, 0.62, f * (0.45 + 0.85 * tongue)) * 0.7;
          vec3 c = uDeep * (smoothstep(0.02, 0.09, lick) * 0.35 + lick * 0.45) + uMain * cel * 0.75 + mix(uMain, vec3(1.0, 0.95, 0.85), 0.45) * hot * hot * 0.6;
          float ground = smoothstep(uGround - 0.02, uGround + 0.34, p.y + 0.10 * n1);
          c *= uPower * ground * (0.35 + 0.65 * smoothstep(-0.10, 0.06, body));
          gl_FragColor = vec4(c, clamp(lick * 0.42 * uPower, 0.0, 0.5) * ground);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 8;
  }

  /** `world` is the man's joints, or undefined once nobody has earned it. */
  update(world: Float32Array | undefined, ramp: Ramp, want: number, camera: THREE.PerspectiveCamera, dt: number): void {
    this.power = damp(this.power, world ? want : 0, 7, dt);
    this.mesh.visible = world !== undefined && this.power > 0.02;
    if (!world || !this.mesh.visible) return;
    this.deep.copy(ramp.deep);
    this.main.copy(ramp.main);
    this.strength.value = this.power;
    const e = camera.matrixWorld.elements, { right, up, fwd, box } = this;
    right.set(e[0]!, e[1]!, e[2]!);
    up.set(e[4]!, e[5]!, e[6]!);
    fwd.set(-e[8]!, -e[9]!, -e[10]!);
    const px = world[0]!, py = world[1]! + 0.12, pz = world[2]!;
    const depth = Math.max(0.4, (px - e[12]!) * fwd.x + (py - e[13]!) * fwd.y + (pz - e[14]!) * fwd.z);
    let far = 0.4;
    for (let i = 0; i < SEGS; i++) {
      const s = this.segs[i]!, [a, b] = LIMB[i]!;
      for (let j = 0; j < 2; j++) {
        const q = JOINT[j ? b : a], x = world[q]! - px, y = world[q + 1]! - py, z = world[q + 2]! - pz;
        const zoom = depth / Math.max(0.3, depth + x * fwd.x + y * fwd.y + z * fwd.z);
        const u = (x * right.x + y * right.y + z * right.z) * zoom, v = (x * up.x + y * up.y + z * up.z) * zoom + (i === 1 && j ? 0.07 : 0);
        if (j) { s.z = u; s.w = v; } else { s.x = u; s.y = v; }
        far = Math.max(far, Math.abs(u), Math.abs(v));
      }
    }
    box.set(px, py, pz, far + 0.62);
    this.ground.value = -py * up.y - 0.05;
  }
}
