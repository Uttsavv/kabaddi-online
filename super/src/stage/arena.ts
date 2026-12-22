import * as THREE from 'three';
import { COURT } from '../contract';
import { ALPHA, OVERLAY, type Shared, type StageTextures, uniform } from './shared';

const HALL_X = 15.6;
const HALL_Z = 13.6;
const BOARD_X = 13.2;
const BOARD_Z = 10.9;
const BOARD_H = 0.86;
const RIBBON_OFFSET = 14 * 0.84 + 0.05;
const RIBBON_Y = 1.05 + 14 * 0.43 + 2.24;

/** Green under both kits keeps orange, blue and skin apart from the ground at a glance. */
const MAT = {
  near: 'vec3(0.018, 0.088, 0.070)', deep: 'vec3(0.010, 0.054, 0.046)', lobby: 'vec3(0.170, 0.040, 0.026)', outside: 'vec3(0.017, 0.018, 0.022)',
} as const;

export interface ArenaData {
  position: Int16Array;
  light: Uint8Array;
  index: Uint32Array;
  seats: Int16Array;
  heads: Float32Array;
}

export function parseArena(buffer: ArrayBuffer): ArenaData {
  const head = new Uint32Array(buffer, 0, 4);
  const verts = head[0]!, indices = head[1]!, seats = head[2]!, heads = head[3]!;
  let at = 16;
  const position = new Int16Array(buffer, at, verts * 3);
  at += verts * 6 + ((4 - ((verts * 6) % 4)) % 4);
  const light = new Uint8Array(buffer, at, verts * 4);
  at += verts * 4;
  const index = new Uint32Array(buffer, at, indices);
  at += indices * 4;
  const seatData = new Int16Array(buffer, at, seats * 4);
  at += seats * 8;
  return { position, light, index, seats: seatData, heads: new Float32Array(buffer, at, heads * 3) };
}

const SIGNS = /* glsl */ `
uniform sampler2D tSigns;
uniform float uTime;
vec3 boardAd(float s, float h, float side) {
  float turn = uTime / 14.0 + side * 0.37, slot = floor(turn);
  float wipe = smoothstep(0.0, 0.05, fract(turn) - fract(s * 0.03) * 0.03);
  float row = mix(mod((slot - 1.0) * 5.0 + side * 2.0, 6.0), mod(slot * 5.0 + side * 2.0, 6.0), step(0.5, wipe));
  vec2 uv = vec2(fract(s / 13.6), 1.0 - (row + clamp(1.0 - h, 0.03, 0.97)) / 16.0);
  vec2 g = vec2(1.0 / 13.6, 1.0 / 16.0);
  return textureGrad(tSigns, uv, vec2(dFdx(s), dFdx(h)) * g, vec2(dFdy(s), dFdy(h)) * g).rgb;
}`;

export class Arena {
  readonly group = new THREE.Group();
  readonly mat: THREE.Mesh;

  constructor(data: ArenaData, tex: StageTextures, private readonly shared: Shared, anisotropy: number) {
    for (const t of [tex.mat, tex.noise, tex.signs]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    tex.signs.colorSpace = THREE.SRGBColorSpace;
    tex.mat.anisotropy = tex.signs.anisotropy = anisotropy;
    this.mat = this.buildMat(tex);
    this.group.add(this.buildShell(data), this.buildSigns(tex), this.mat, this.buildFlares(data));
    this.mat.renderOrder = -3;
  }

  private base() {
    return { uTime: this.shared.time, uExcite: this.shared.excitement };
  }

  private buildShell(data: ArenaData): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    g.setAttribute('aBaked', new THREE.BufferAttribute(data.light, 4, true));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.base(),
      vertexShader: /* glsl */ `
        attribute vec4 aBaked;
        varying vec3 vC;
        void main() {
          vec3 p = position / 500.0;
          vC = aBaked.rgb * aBaked.rgb * 0.25 * vec3(4.6, 4.7, 5.0) + aBaked.a * aBaked.a * 0.35 * vec3(0.22, 0.24, 0.28);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vC = mix(vC, vec3(0.030, 0.033, 0.042), 1.0 - exp(-max(0.0, -mv.z - 18.0) * 0.012));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, ${ALPHA.stands.toFixed(2)}); }`,
      side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private buildSigns(tex: StageTextures): THREE.Mesh {
    const pos: number[] = [], uv: number[] = [], kind: number[] = [], idx: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], s0: number, s1: number, k: number, side: number) => {
      const o = pos.length / 3;
      pos.push(...a, ...b, ...c, ...d);
      uv.push(s0, 0, s1, 0, s1, 1, s0, 1);
      for (let i = 0; i < 4; i++) kind.push(k, side);
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    };
    const X = BOARD_X, Z = BOARD_Z, H = BOARD_H;
    quad([X, 0.03, -Z], [X, 0.03, Z], [X, H, Z], [X, H, -Z], -Z, Z, 0, 0);
    quad([-X, 0.03, Z], [-X, 0.03, -Z], [-X, H, -Z], [-X, H, Z], -Z, Z, 0, 1);
    quad([X, 0.03, Z], [-X, 0.03, Z], [-X, H, Z], [X, H, Z], -X, X, 0, 2);
    quad([-X, 0.03, -Z], [X, 0.03, -Z], [X, H, -Z], [-X, H, -Z], -X, X, 0, 3);
    const hx = HALL_X + RIBBON_OFFSET, hz = HALL_Z + RIBBON_OFFSET, r = 5 + RIBBON_OFFSET * 0.8;
    const ring: [number, number][] = [];
    for (const [cx, cz, q] of [[hx - r, hz - r, 0], [r - hx, hz - r, 1], [r - hx, r - hz, 2], [hx - r, r - hz, 3]] as const)
      for (let i = 0; i <= 10; i++) {
        const a = ((q + i / 10) * Math.PI) / 2;
        ring.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]);
      }
    let s = 0;
    ring.forEach((p, i) => {
      const n = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(n[0] - p[0], n[1] - p[1]);
      quad([p[0], RIBBON_Y, p[1]], [n[0], RIBBON_Y, n[1]], [n[0], RIBBON_Y + 0.85, n[1]], [p[0], RIBBON_Y + 0.85, p[1]], s, s + l, 0, 1);
      s += l;
    });
    const sy = 1.05 + 14 * 0.43 + 2.35;
    for (const d of [1, -1]) {
      const x = d * (HALL_X + 14 * 0.84 - 0.06);
      quad([x, sy, -6.5 * d], [x, sy, 6.5 * d], [x, sy + 4.9, 6.5 * d], [x, sy + 4.9, -6.5 * d], 0, 1, 1, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...this.base(), tSigns: uniform(tex.signs) },
      vertexShader: /* glsl */ `
        attribute vec2 kind; varying vec2 vUv, vKind; varying float vDist;
        void main() { vUv = uv; vKind = kind; vec4 mv = viewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv, vKind; varying float vDist;
        ${SIGNS}
        void main() {
          vec3 c;
          vec2 dots;
          float still = step(0.5, vKind.x);
          if (vKind.x < 0.5) {
            c = boardAd(vUv.x, vUv.y, vKind.y);
            c = c * c * 0.17 + c * 0.025;
            dots = vec2(vUv.x * 80.0, vUv.y * 66.0);
          } else {
            float pick = mod(floor(uTime / 8.0) + (vKind.y > 0.0 ? 0.0 : 1.0), 4.0);
            vec2 g = vec2(0.5, 0.25);
            c = textureGrad(tSigns, (vec2(mod(pick, 2.0), 1.0 - floor(pick / 2.0)) + clamp(vUv, 0.005, 0.995)) * g, dFdx(vUv) * g, dFdy(vUv) * g).rgb;
            c = c * c * 0.75 + c * 0.05;
            dots = vUv * vec2(520.0, 196.0);
          }
          float fw = max(fwidth(dots.x), fwidth(dots.y));
          vec2 f = abs(fract(dots) - 0.5);
          float led = mix(smoothstep(0.5, 0.22, max(f.x, f.y)) * 1.7, 1.0, smoothstep(0.25, 0.7, fw));
          gl_FragColor = vec4(c * led, mix(${ALPHA.boards.toFixed(2)}, ${ALPHA.stands.toFixed(2)}, still));
        }`,
      side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private buildMat(tex: StageTextures): THREE.Mesh {
    const g = new THREE.PlaneGeometry(2 * BOARD_X, 2 * BOARD_Z).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 });
    m.envMapIntensity = 0.9;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { tSigns: uniform(tex.signs), tMat: uniform(tex.mat), tWear: uniform(tex.wear) });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vMat;
          uniform sampler2D tMat, tWear, tSigns;
          float band(float d, float half_) { float w = fwidth(d) * 0.75 + 0.001; return smoothstep(half_ + w, half_ - w, abs(d)); }
          float label(vec2 at, vec4 cell) {
            vec2 u = at + 0.5;
            float t = texture2D(tSigns, cell.xy + clamp(u, 0.0, 1.0) * cell.zw).g;
            return t * step(abs(at.x), 0.5) * step(abs(at.y), 0.5) * step(0.0, (vMat.x - cameraPosition.x) * vMat.x);
          }
          vec3 gWear, gTile; float gPaint, gFade;`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 mp = vMat.xz, am = abs(mp);
          gTile = texture2D(tMat, mp * 0.5).rgb;
          gWear = texture2D(tWear, mp / vec2(24.0, 19.0) + 0.5).rgb;
          gFade = 1.0 / (1.0 + dot(vViewPosition, vViewPosition) * 0.006);
          const float L = ${COURT.halfLength.toFixed(2)}, W = ${COURT.halfWidth.toFixed(2)}, I = ${(COURT.halfWidth - COURT.lobby).toFixed(2)}, BAULK = ${COURT.baulk.toFixed(2)}, BONUS = ${COURT.bonus.toFixed(2)};
          float inPlay = step(am.x, L) * step(am.y, W), lobby = inPlay * step(I, am.y);
          float tint = fract(sin(dot(floor(mp), vec2(12.99, 78.23))) * 43758.5) - 0.5;
          vec3 field = mix(${MAT.near}, ${MAT.deep}, step(BAULK, am.x));
          vec3 c = mix(${MAT.outside}, mix(field, ${MAT.lobby}, lobby), inPlay);
          c *= (1.0 + 0.07 * tint) * (0.93 + 0.16 * gWear.r) * mix(0.62, 1.0, gTile.b);
          c = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))) * 1.25, (gWear.g * 0.22 + gWear.b * 0.16) * inPlay);
          vec2 hp = vec2(mp.y * sign(mp.x), am.x);
          c *= 1.0 + 0.30 * label((hp - vec2(0.0, 2.25)) / vec2(8.6, 0.54), vec4(0.0, 0.5, 1.0, 0.0625)) * inPlay;
          float inX = step(am.x, L + 0.03), inZ = step(am.y, W + 0.03), field_ = step(am.y, I);
          float l = band(mp.x, 0.045) * inZ;
          l = max(l, band(am.x - BAULK, 0.03) * field_);
          l = max(l, band(am.x - BONUS, 0.03) * field_);
          l = max(l, band(am.x - L, 0.035) * inZ);
          l = max(l, band(am.y - W, 0.035) * inX);
          l = max(l, band(am.y - I, 0.03) * inX);
          float names = label((hp - vec2(-3.75, BAULK - 0.24)) / vec2(3.0, 0.375), vec4(0.0, 0.5625, 0.5, 0.0625)) + label((hp - vec2(-3.75, BONUS - 0.24)) / vec2(3.0, 0.375), vec4(0.5, 0.5625, 0.5, 0.0625));
          gPaint = l;
          c = mix(c, vec3(0.80, 0.80, 0.76), max(l * (0.96 - 0.25 * gWear.g), 0.42 * names));
          // The big lights hang over the court, so the hall falls away from it.
          vec2 off = max(am - vec2(L, W), 0.0);
          diffuseColor.rgb = c * mix(0.90 + 0.22 * exp(-dot(mp, mp) * 0.018), 0.45, smoothstep(0.0, 5.0, length(off)));`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 0.60 - 0.14 * gWear.r + gWear.g * 0.12 - gPaint * 0.06;')
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec2 nt = (gTile.rg - 0.5) * 0.8 * gFade;
          normal = normalize((viewMatrix * vec4(-nt.x, 1.0, nt.y, 0.0)).xyz);`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.18; reflectedLight.indirectSpecular *= 0.85;')
        .replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight, 0.0);');
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  private buildFlares(data: ArenaData): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('position', q.getAttribute('position'));
    g.setIndex(q.getIndex());
    const at: number[] = [];
    for (let i = 0; i < data.heads.length / 3; i++) at.push(data.heads[i * 3]!, data.heads[i * 3 + 1]! - 0.2, data.heads[i * 3 + 2]!, 1.1);
    for (let i = 0; i < 26; i++) {
      const a = ((i + 0.5) / 26) * Math.PI * 2;
      at.push(32 * Math.cos(a), 20.6, 29 * Math.sin(a), 2.2);
    }
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    g.instanceCount = at.length / 4;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: this.base(),
      vertexShader: /* glsl */ `
        attribute vec4 aAt; varying vec2 vUv;
        void main() {
          vUv = position.xy * 2.0;
          vec4 mv = viewMatrix * vec4(aAt.xyz, 1.0);
          mv.xy += position.xy * aAt.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          float core = smoothstep(0.16, 0.06, r), glow = pow(max(0.0, 1.0 - r), 4.0);
          gl_FragColor = vec4(vec3(1.0, 0.96, 0.9) * (core * 3.5 + glow * 0.22), 0.0);
        }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 3;
    return m;
  }
}
