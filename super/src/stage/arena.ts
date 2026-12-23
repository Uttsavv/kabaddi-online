import * as THREE from 'three';
import { COURT } from '../contract';
import { ALPHA, OVERLAY, type Shared, type StageTextures, damp, smooth, uniform } from './shared';

const HALL_X = 15.6;
const HALL_Z = 13.6;
const BOARD_X = 13.2;
const BOARD_Z = 10.9;
const BOARD_H = 0.86;
const RIBBON_OFFSET = 14 * 0.84 + 0.05;
const RIBBON_Y = 1.05 + 14 * 0.43 + 2.24;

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
uniform float uTime, uExcite;
vec3 boardAd(float s, float h, float side, float lod) {
  float slot = floor(uTime / 14.0 + side * 1.7);
  float wipe = smoothstep(0.0, 0.09, fract(uTime / 14.0 + side * 1.7) - fract(s * 0.03) * 0.05);
  float now = mod(slot * 5.0 + side * 2.0, 6.0), was = mod((slot - 1.0) * 5.0 + side * 2.0, 6.0);
  float row = mix(was, now, step(0.5, wipe));
  vec2 uv = vec2(fract((s + uTime * 0.35) / 13.6), 1.0 - (row + clamp(1.0 - h, 0.03, 0.97)) / 16.0);
  vec2 g = vec2(1.0 / 13.6, 1.0 / 16.0);
  vec3 c = textureGrad(tSigns, uv, vec2(dFdx(s), dFdx(h)) * g * lod, vec2(dFdy(s), dFdy(h)) * g * lod).rgb;
  return c * c * 1.1 + c * 0.25;
}`;

export class Arena {
  readonly group = new THREE.Group();
  readonly mat: THREE.Mesh;
  private readonly wash = uniform(new THREE.Color(0.4, 0.5, 1));
  private readonly house = uniform(1);
  readonly mirror = uniform<THREE.Texture | null>(null);
  readonly mirrorSize = uniform(new THREE.Vector2(1, 1));
  readonly mirrorOn = uniform(0);
  /** 1 while the lobbies are open, how near he is to stepping out, and how brightly the line shows. */
  private readonly edge = uniform(new THREE.Vector4());
  private readonly edgeAt = uniform(new THREE.Vector3());

  constructor(data: ArenaData, tex: StageTextures, private readonly shared: Shared, anisotropy: number) {
    for (const t of [tex.mat, tex.noise, tex.signs]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    tex.signs.colorSpace = THREE.SRGBColorSpace;
    tex.mat.anisotropy = tex.signs.anisotropy = anisotropy;
    this.mat = this.buildMat(tex);
    this.group.add(this.buildShell(data), this.buildSigns(tex), this.mat, this.buildBeams(data, tex), this.buildFlares(data));
    this.mat.renderOrder = -3;
  }

  private base() {
    return { uTime: this.shared.time, uExcite: this.shared.excitement, uWash: this.wash, uHouse: this.house };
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
        uniform vec3 uWash; uniform float uTime, uExcite, uHouse;
        varying vec3 vC;
        void main() {
          vec3 p = position / 500.0;
          float a = atan(p.z, p.x);
          float sweep = pow(0.5 + 0.5 * sin(a * 3.0 + p.y * 0.3 - uTime * 0.7), 3.0);
          vec3 led = mix(vec3(0.75, 0.85, 1.0), uWash, 0.35 + 0.65 * sweep);
          vC = aBaked.rgb * aBaked.rgb * 0.25 * uHouse * 2.6 + aBaked.a * aBaked.a * 0.35 * led * (1.1 + uExcite * 1.4);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float haze = 1.0 - exp(-max(0.0, -mv.z - 8.0) * 0.022);
          vC = mix(vC, mix(vec3(0.010, 0.014, 0.034), uWash * 0.05, 0.35 + 0.3 * sweep) * (0.7 + 0.6 * uExcite), haze);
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
          if (vKind.x < 0.5) {
            c = boardAd(vUv.x, vUv.y, vKind.y, 1.0);
            dots = vec2(vUv.x * 80.0, vUv.y * 66.0);
          } else {
            float beat = floor(uTime / 2.6);
            float pick = mod(beat + (vKind.y > 0.0 ? 0.0 : 1.0), 4.0);
            float punch = exp(-fract(uTime / 2.6) * 9.0);
            vec2 q = (vUv - 0.5) * (1.0 - 0.14 * punch) + 0.5;
            vec2 base = vec2(mod(pick, 2.0), 1.0 - floor(pick / 2.0));
            vec2 g = vec2(0.5, 0.25);
            c = textureGrad(tSigns, (base + clamp(q, 0.005, 0.995)) * g, dFdx(vUv) * g, dFdy(vUv) * g).rgb;
            c = c * c * 1.5 + c * 0.2 + c * punch * 0.7;
            dots = vUv * vec2(520.0, 196.0);
          }
          float fw = max(fwidth(dots.x), fwidth(dots.y));
          vec2 f = abs(fract(dots) - 0.5);
          float led = mix(smoothstep(0.5, 0.22, max(f.x, f.y)) * 1.7, 1.0, smoothstep(0.25, 0.7, fw));
          gl_FragColor = vec4(c * led * exp(-max(0.0, vDist - 10.0) * 0.012), mix(${ALPHA.boards.toFixed(2)}, ${ALPHA.stands.toFixed(2)}, vKind.x));
        }`,
      side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private buildMat(tex: StageTextures): THREE.Mesh {
    const g = new THREE.PlaneGeometry(2 * BOARD_X, 2 * BOARD_Z).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 });
    m.envMapIntensity = 0.7;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.base(), {
        tSigns: uniform(tex.signs), tMat: uniform(tex.mat), tWear: uniform(tex.wear), tNoise: uniform(tex.noise),
        uEnergy: this.shared.energy, uEnergyColor: this.shared.energyColor, uEnergyPoint: this.shared.energyPoint,
        uEdge: this.edge, uEdgeAt: this.edgeAt,
        tMirror: this.mirror, uMirrorSize: this.mirrorSize, uMirrorOn: this.mirrorOn,
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vMat;
          uniform sampler2D tMat, tWear, tNoise;
          uniform sampler2D tMirror; uniform vec2 uMirrorSize; uniform float uMirrorOn;
          uniform float uEnergy, uHouse; uniform vec3 uEnergyColor, uEnergyPoint;
          ${SIGNS}
          float band(float d, float half_) { float w = fwidth(d) * 0.75 + 0.002; return smoothstep(half_ + w, half_ - w, abs(d)); }
          float label(vec2 at, vec4 cell) {
            return texture2D(tSigns, cell.xy + clamp(at + 0.5, 0.0, 1.0) * cell.zw).g * step(abs(at.x), 0.5) * step(abs(at.y), 0.5) * step(0.0, (vMat.x - cameraPosition.x) * vMat.x);
          }
          uniform vec4 uEdge; uniform vec3 uEdgeAt;
          vec3 gWear; vec3 gTile; float gPaint, inside; vec3 gEdge;`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 mp = vMat.xz;
          gTile = texture2D(tMat, mp * 0.5).rgb;
          gWear = texture2D(tWear, mp / vec2(24.0, 19.0) + 0.5).rgb;
          vec2 am = abs(mp);
          float L = ${COURT.halfLength.toFixed(2)}, W = ${COURT.halfWidth.toFixed(2)}, I = ${(COURT.halfWidth - COURT.lobby).toFixed(2)};
          float inPlay = step(am.x, L) * step(am.y, W);
          inside = inPlay; float lobby = inPlay * step(I, am.y);
          vec2 tileId = floor(mp + 0.0);
          float tint = fract(sin(dot(tileId, vec2(12.99, 78.23))) * 43758.5);
          vec3 field = mix(vec3(0.044, 0.026, 0.150), vec3(0.050, 0.030, 0.166), tint) * mix(1.0, 0.78, step(${COURT.baulk.toFixed(2)}, am.x));
          vec3 lane = mix(vec3(0.360, 0.080, 0.016), vec3(0.400, 0.090, 0.019), tint);
          vec3 outer = mix(vec3(0.006, 0.007, 0.012), vec3(0.008, 0.009, 0.015), tint);
          vec3 c = mix(outer, mix(field, lane, lobby), inPlay);
          c *= 0.80 + 0.45 * gWear.r;
          c += (gWear.g * 0.030 + gWear.b * 0.022) * vec3(1.0, 0.97, 0.9);
          float l = 0.0;
          float inX = smoothstep(L + 0.03, L + 0.02, am.x), inZ = smoothstep(W + 0.03, W + 0.02, am.y);
          l = max(l, band(mp.x, 0.055) * inZ);
          l = max(l, band(am.x - ${COURT.baulk.toFixed(2)}, 0.025) * inZ * step(am.y, I));
          l = max(l, band(am.x - ${COURT.bonus.toFixed(2)}, 0.025) * inZ * step(am.y, I));
          l = max(l, band(am.x - L, 0.03) * inZ);
          l = max(l, band(am.y - W, 0.03) * inX);
          l = max(l, band(am.y - I, 0.025) * inX);
          float chip = smoothstep(0.10, 0.34, texture2D(tNoise, mp * 0.9).r * 0.7 + texture2D(tNoise, mp * 0.21).r * 0.5 - gWear.g * 0.5 - gWear.b * 0.35);
          l *= mix(0.75, 1.0, chip);
          gPaint = l;
          c = mix(c, vec3(0.90, 0.89, 0.86), l * 0.96);
          // The line that puts a man out now burns, wherever it is. The strip beyond a shut one is striped and dark; an open one is lit.
          float open = uEdge.x, side = mix(I, W, open), ez = am.y - side, ex = am.x - L;
          float inX2 = smoothstep(L + 0.06, L + 0.04, am.x), inZ2 = smoothstep(side + 0.06, side + 0.04, am.y);
          float edge = max(band(ez, 0.055) * inX2, band(ex, 0.055) * inZ2);
          float halo = max(exp(-abs(ez) * 7.0) * inX2, exp(-abs(ex) * 7.0) * inZ2);
          float stripe = smoothstep(0.42, 0.5, abs(fract((mp.x + mp.y * sign(mp.y)) * 1.15) - 0.5) * 2.0);
          c = mix(c, c * mix(mix(0.22, 0.60, stripe), 1.35, open), lobby * (1.0 - l));
          float close = uEdge.y * exp(-pow(length(mp - uEdgeAt.xy) * 0.62, 2.0));
          vec3 glow = mix(mix(vec3(1.0, 0.62, 0.10), vec3(0.25, 1.0, 0.42), open), vec3(1.0, 0.05, 0.03), clamp(close * 1.3, 0.0, 1.0));
          gEdge = glow * uEdge.z * (edge * (0.85 + 1.6 * close) + halo * (0.10 + 0.55 * close));
          c = mix(c, glow * 0.8, edge * uEdge.z * 0.85);
          vec2 hp = vec2(mp.y * sign(mp.x), am.x);
          c = mix(c, vec3(0.30, 0.34, 0.44), 0.30 * chip * label((hp - vec2(0.0, 2.25)) / vec2(8.6, 0.54), vec4(0.0, 0.5, 1.0, 0.0625)));
          c = mix(c, vec3(0.55, 0.56, 0.58), 0.6 * (label((hp - vec2(-3.75, ${(COURT.baulk - 0.24).toFixed(2)})) / vec2(3.0, 0.375), vec4(0.0, 0.5625, 0.5, 0.0625)) + label((hp - vec2(-3.75, ${(COURT.bonus - 0.24).toFixed(2)})) / vec2(3.0, 0.375), vec4(0.5, 0.5625, 0.5, 0.0625))));
          c *= mix(0.35, 1.0, gTile.b);
          float pool = smoothstep(1.7, 0.0, max(am.x - L, am.y - W));
          diffuseColor.rgb = c * mix(0.35, 1.0, pool);`)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          float roughnessFactor = mix(0.56, 0.36, gWear.r) + gWear.g * 0.16 + gWear.b * 0.12 - gPaint * 0.08;`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec2 nt = (gTile.rg - 0.5) * 0.9;
          float nf = 1.0 / (1.0 + dot(vViewPosition, vViewPosition) * 0.012);
          normal = normalize((viewMatrix * vec4(-nt.x * nf, 1.0, nt.y * nf, 0.0)).xyz);`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nvec3 irr = reflectedLight.directDiffuse / max(diffuseColor.rgb, 1e-3); reflectedLight.directDiffuse = diffuseColor.rgb * mix(vec3(dot(irr, vec3(0.45, 0.45, 0.1))), irr, 0.3); reflectedLight.directSpecular *= 0.12; reflectedLight.indirectSpecular *= 0.75;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          vec3 I0 = normalize(vMat - cameraPosition);
          vec3 R = reflect(I0, normalize(vec3(-nt.x * 0.22, 1.0, nt.y * 0.22)));
          float fres = 0.035 + 0.5 * pow(1.0 - max(0.0, -I0.y), 4.0);
          vec3 refl = vec3(0.0);
          float tx = (sign(R.x) * ${BOARD_X.toFixed(2)} - vMat.x) / R.x, tz = (sign(R.z) * ${BOARD_Z.toFixed(2)} - vMat.z) / R.z;
          float t = min(tx, tz);
          float hh = R.y * t / ${BOARD_H.toFixed(2)};
          float blurH = 0.10 + 0.10 * t;
          float along = tx < tz ? (vMat.z + R.z * t) * sign(R.x) : -(vMat.x + R.x * t) * sign(R.z);
          float sideId = tx < tz ? (R.x > 0.0 ? 0.0 : 1.0) : (R.z > 0.0 ? 2.0 : 3.0);
          float vis = smoothstep(-blurH, blurH, hh) * (1.0 - smoothstep(1.0 - blurH, 1.0 + blurH * 1.6, hh));
          refl += boardAd(along, clamp(hh, 0.0, 1.0), sideId, 5.0) * vis;
          refl *= 1.5;
          float polish = mix(0.55, 1.0, gWear.r) * gTile.b;
          if (uMirrorOn > 0.5) {
            vec2 muv0 = gl_FragCoord.xy / uMirrorSize; muv0.x = 1.0 - muv0.x;
            muv0 += vec2(-nt.x, nt.y) * 0.012;
            vec4 body = vec4(0.0);
            for (int i = 0; i < 3; i++) {
              vec4 b = texture2D(tMirror, muv0 + vec2(mod(float(i), 2.0) * 0.004 - 0.002, float(i - 1) * 0.0105));
              float on = smoothstep(0.1, 0.5, b.a);
              body += vec4(b.rgb * on, on);
            }
            body *= 0.3333;
            refl = refl * (1.0 - body.a);
            totalEmissiveRadiance += body.rgb * (0.34 + fres) * 0.9 * polish;
          }
          totalEmissiveRadiance += refl * fres * polish + gEdge;
          float ed = length(vMat - vec3(uEnergyPoint.x, 0.0, uEnergyPoint.z));
          totalEmissiveRadiance += uEnergyColor * uEnergy * (0.55 * exp(-ed * ed * 0.9) + 0.10 * exp(-ed * 0.8)) * (0.35 + 0.65 * gTile.b);`)
        .replace('#include <opaque_fragment>', /* glsl */ `outgoingLight *= mix(uHouse, 1.0, inside); gl_FragColor = vec4(outgoingLight, 0.0);`);
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  private buildBeams(data: ArenaData, tex: StageTextures): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    const cone = new THREE.CylinderGeometry(0.05, 1, 1, 14, 1, true).translate(0, -0.5, 0);
    g.setAttribute('position', cone.getAttribute('position'));
    g.setAttribute('normal', cone.getAttribute('normal'));
    g.setAttribute('uv', cone.getAttribute('uv'));
    g.setIndex(cone.getIndex());
    const heads: number[] = [];
    for (let i = 0; i < data.heads.length / 3; i++) heads.push(data.heads[i * 3]!, data.heads[i * 3 + 1]! - 0.2, data.heads[i * 3 + 2]!, i);
    g.setAttribute('aHead', new THREE.InstancedBufferAttribute(new Float32Array(heads), 4));
    g.instanceCount = heads.length / 4;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { ...this.base(), tNoise: uniform(tex.noise), uWorld: this.shared.worldTime },
      vertexShader: /* glsl */ `
        attribute vec4 aHead; uniform float uTime, uExcite, uWorld; uniform vec3 uWash;
        varying vec3 vC; varying float vA; varying vec3 vP;
        void main() {
          float i = aHead.w, t = uWorld * (0.35 + 0.5 * uExcite);
          vec3 outw = normalize(vec3(aHead.x, 0.0, aHead.z));
          vec3 dir = normalize(vec3(0.0, -1.0, 0.0) + outw * (0.55 + 0.5 * sin(t + i * 0.8)) + cross(outw, vec3(0.0, 1.0, 0.0)) * 0.8 * sin(t * 0.8 + i * 1.7));
          vec3 u = normalize(cross(dir, vec3(0.0, 0.0, 1.0))), v = cross(dir, u);
          float len = 17.0;
          vec3 p = aHead.xyz + dir * (-position.y) * len + (u * position.x + v * position.z) * 1.5;
          vec3 n = normalize(u * normal.x + v * normal.z);
          float facing = abs(dot(n, normalize(cameraPosition - p)));
          vA = pow(facing, 2.2) * pow(1.0 + position.y, 1.6) * smoothstep(0.0, 0.05, -position.y);
          vC = mix(vec3(0.75, 0.86, 1.0), uWash, step(0.5, fract(i * 0.5)) * 0.85);
          vP = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC; varying float vA; varying vec3 vP; uniform sampler2D tNoise; uniform float uWorld, uExcite;
        void main() {
          float n = texture2D(tNoise, vec2(vP.x + vP.z * 0.7, vP.y * 1.3) * 0.055 + vec2(uWorld * 0.012, -uWorld * 0.006)).r;
          gl_FragColor = vec4(vC * vA * (0.25 + 1.2 * n * n) * (0.34 + 0.34 * uExcite), 0.0);
        }`,
      side: THREE.BackSide,
    }));
    m.frustumCulled = false;
    m.renderOrder = 2;
    return m;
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
      at.push(32 * Math.cos(a), 20.6, 29 * Math.sin(a), 2.6);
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
          mv.xy += position.xy * aAt.w * vec2(1.7, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          float r = length(vUv * vec2(1.7, 1.0));
          float core = smoothstep(0.16, 0.06, r), glow = pow(max(0.0, 1.0 - r), 4.0), streak = pow(max(0.0, 1.0 - abs(vUv.x)), 3.0) * exp(-abs(vUv.y) * 38.0);
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.88) * (core * 7.0 + glow * 0.5) + vec3(0.45, 0.65, 1.0) * streak * 0.8, 0.0);
        }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 3;
    return m;
  }

  /** Shows which line puts the man at (x, z) out now. `live` is 0 for shots that are not play. */
  bound(open: boolean, x: number, z: number, live: number, dt: number): void {
    const e = this.edge.value, side = open ? COURT.halfWidth : COURT.halfWidth - COURT.lobby;
    const away = Math.max(0, Math.min(side - Math.abs(z), COURT.halfLength - Math.abs(x)));
    e.x = damp(e.x, open ? 1 : 0, 7, dt);
    e.y = damp(e.y, live * smooth(1.3, 0.25, away), 10, dt);
    e.z = damp(e.z, 0.35 + 0.65 * live, 4, dt);
    this.edgeAt.value.set(x, z, 0);
  }

  update(wash: THREE.Color, house: number): void {
    this.wash.value.lerp(wash, 0.06);
    this.house.value = house;
  }
}
