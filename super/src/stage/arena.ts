import * as THREE from 'three';
import { COURT } from '../contract';
import { ALPHA, OVERLAY, type Shared, type StageTextures, uniform } from './shared';

const BOARD_X = 10.8;
const BOARD_Z = 9.4;
const BOARD_H = 1;
const MAT_X = 22, MAT_Z = 19;
/** The padded navy wall in front of the first row. */
const WALL = { x: 12.45, z: 11.25, h: 2.05 } as const;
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
/** The three slashes off a sign, with no words: hot off the first, cold off the last. */
vec2 slashes(float x, float y, float cold) {
  return vec2(mix(0.012, 0.176, cold) + fract(x) * 0.054, 1.0 - (cold * 7.0 + clamp(1.0 - y, 0.03, 0.97)) / 16.0);
}
vec3 boardAd(float s, float h, float side) {
  float row = mod(floor(uTime / 7.0 + side * 1.7) * 5.0 + side * 2.0, 6.0);
  row = mix(row, 6.0 + mod(side, 2.0), step(0.72, uExcite));
  float speed = mix(0.35, 3.5, step(0.72, uExcite));
  vec2 uv = vec2(fract((s + uTime * speed) / 13.6), 1.0 - (row + clamp(1.0 - h, 0.03, 0.97)) / 16.0);
  if (row > 5.5) uv = slashes((s + uTime * speed) / 0.734, h, row - 6.0);
  vec2 g = vec2(1.0 / 13.6, 1.0 / 16.0);
  vec3 c = textureGrad(tSigns, uv, vec2(dFdx(s), dFdx(h)) * g, vec2(dFdy(s), dFdy(h)) * g).rgb;
  return c * c * 1.1 + c * 0.25;
}`;

/** Sponsor panels on the run-off: along the sides they read towards the TV camera, behind the end lines towards the court. */
const FLOOR_ADS = /* glsl */ `
vec3 floorAd(vec2 p, vec2 am, float L, float W) {
  bool side = am.y > W && (am.x < L || am.y > 7.5);
  float s = side ? sign(p.y) : sign(p.x), gap = side ? 5.6 : 5.2, run = side ? p.x : p.y, cell = floor(run / gap + 0.5);
  vec2 q = side ? vec2(run - cell * gap, s * ${((COURT.halfWidth + BOARD_Z) / 2).toFixed(2)} - p.y) : vec2(s * (run - cell * gap), s * p.x - ${((COURT.halfLength + BOARD_X) / 2).toFixed(2)});
  float w = fwidth(p.x) + fwidth(p.y) + 0.01;
  const vec2 HALF = vec2(2.15, 0.92);
  float odd = fract(sin(cell * 7.3 + s * 3.1 + float(side) * 5.7) * 91.7);
  q.x += (odd - 0.5) * 1.1;
  q *= 1.0 + 0.22 * fract(odd * 7.0);
  vec2 lean = vec2(q.x - q.y * 0.12, q.y), drop = lean - vec2(0.14, -0.12);
  vec2 inside = smoothstep(HALF + w, HALF, abs(lean)), shade = smoothstep(HALF + w, HALF, abs(drop));
  float row = mod(cell * 2.0 + (side ? s + 5.0 : s * 2.0 + 7.0), 6.0), on = step(abs(cell), 1.0);
  vec2 k = vec2(0.325 / 4.3, 0.98 / 16.0);
  vec2 uv = vec2(lean.x * k.x + 0.17, 1.0 - (row + clamp(0.5 - lean.y * k.y * 16.0, 0.04, 0.96)) / 16.0);
  vec3 ad = textureGrad(tSigns, uv, (side ? dFdx(p) : dFdx(p.yx)) * k, (side ? dFdy(p) : dFdy(p.yx)) * k).rgb;
  vec3 c = mix(vec3(0.105, 0.290, 0.640), vec3(0.035, 0.045, 0.075), shade.x * shade.y * on);
  return mix(c, ad * 0.8, inside.x * inside.y * on);
}`;

export class Arena {
  readonly group = new THREE.Group();
  readonly mat: THREE.Mesh;
  private readonly wash = uniform(new THREE.Color(0.4, 0.5, 1));
  private readonly house = uniform(1);

  constructor(data: ArenaData, tex: StageTextures, private readonly shared: Shared, anisotropy: number) {
    for (const t of [tex.mat, tex.noise, tex.signs]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    tex.signs.colorSpace = THREE.SRGBColorSpace;
    tex.mat.anisotropy = tex.signs.anisotropy = anisotropy;
    this.mat = this.buildMat(tex);
    this.group.add(this.buildShell(data), this.buildSigns(tex), this.mat, this.buildBeams(data, tex), this.buildFlares(data));
    this.mat.renderOrder = -3;
  }

  private base() {
    return { uTime: this.shared.time, uExcite: this.shared.excitement, uWash: this.wash, uHouse: this.house, uShow: this.shared.show };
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
          vC = aBaked.rgb * aBaked.rgb * 0.25 * uHouse * 0.9 + aBaked.a * aBaked.a * 0.35 * led * (1.1 + uExcite * 1.4);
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
    for (const d of [1, -1]) {
      quad([d * WALL.x, 0, -WALL.z * d], [d * WALL.x, 0, WALL.z * d], [d * WALL.x, WALL.h, WALL.z * d], [d * WALL.x, WALL.h, -WALL.z * d], -WALL.z, WALL.z, 2, d);
      quad([WALL.x * d, 0, WALL.z * d], [-WALL.x * d, 0, WALL.z * d], [-WALL.x * d, WALL.h, WALL.z * d], [WALL.x * d, WALL.h, WALL.z * d], -WALL.x, WALL.x, 2, d);
    }
    const hx = 12.6 + RIBBON_OFFSET, hz = 11.4 + RIBBON_OFFSET, r = 5 + RIBBON_OFFSET * 0.8;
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
      const x = d * (12.6 + 14 * 0.84 - 0.06);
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
        uniform float uShow;
        varying vec2 vUv, vKind; varying float vDist;
        ${SIGNS}
        void main() {
          vec3 c;
          vec2 dots;
          if (vKind.x > 1.5) {
            vec2 q = vec2((fract(vUv.x / 2.4) - 0.5) * 2.4, vUv.y * ${WALL.h.toFixed(2)} - 1.5);
            float w = fwidth(q.x) + fwidth(q.y), crest = max(abs(q.x) * 0.866 + abs(q.y) * 0.5, abs(q.y));
            float seam = smoothstep(1.17, 1.19, abs(q.x)), edge = smoothstep(0.96, 0.98, vUv.y);
            c = vec3(0.016, 0.017, 0.050) * (0.7 + 0.5 * vUv.y) * (1.0 - 0.5 * seam);
            c = mix(c, vec3(0.085, 0.085, 0.125), smoothstep(0.26 + w, 0.26 - w, crest) * smoothstep(0.17 - w, 0.17 + w, crest));
            gl_FragColor = vec4(mix(c, vec3(0.05, 0.06, 0.13), edge), ${ALPHA.stands.toFixed(2)});
            return;
          }
          if (vKind.x < 0.5) {
            c = boardAd(vUv.x, vUv.y, floor(vKind.y + 0.5));
            dots = vec2(vUv.x * 80.0, vUv.y * 80.0);
          } else {
            float beat = floor(uTime / 2.6), cold = mod(beat + step(0.0, vKind.y), 2.0);
            float punch = exp(-fract(uTime / 2.6) * 9.0);
            vec2 q = (vUv - 0.5) * (1.0 - 0.14 * punch) + 0.5;
            c = textureGrad(tSigns, slashes(q.x * 3.0 - uTime * 0.4, q.y, cold), dFdx(vUv) * vec2(0.16, 0.0625), dFdy(vUv) * vec2(0.16, 0.0625)).rgb;
            c = c * c * 1.5 + c * 0.2 + c * punch * 0.7;
            dots = vUv * vec2(520.0, 196.0);
          }
          float fw = max(fwidth(dots.x), fwidth(dots.y));
          vec2 f = abs(fract(dots) - 0.5);
          float led = mix(smoothstep(0.5, 0.2, max(f.x, f.y)) * 0.45 + 0.76, 1.0, smoothstep(0.35, 1.0, fw));
          if (vKind.x < 0.5) {
            float cabinet = abs(fract(vUv.x / 0.96) - 0.5), rail = smoothstep(0.93, 0.945, vUv.y);
            c = (c * vec3(0.90, 0.84, 0.94) + 0.012) * (1.0 - 0.45 * smoothstep(0.494, 0.498, cabinet));
            c = mix(c, vec3(0.012, 0.022, 0.075), rail);
            led = mix(led, 1.0, rail);
          }
          gl_FragColor = vec4(c * led * mix(0.80, 0.95, uShow) * exp(-max(0.0, vDist - 10.0) * 0.012), mix(${ALPHA.boards.toFixed(2)}, ${ALPHA.stands.toFixed(2)}, vKind.x));
        }`,
      side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private buildMat(tex: StageTextures): THREE.Mesh {
    const g = new THREE.PlaneGeometry(MAT_X, MAT_Z, MAT_X, MAT_Z).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 });
    m.envMapIntensity = 0.7;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.base(), {
        tSigns: uniform(tex.signs), tMat: uniform(tex.mat), tWear: uniform(tex.wear), tNoise: uniform(tex.noise),
        uEnergy: this.shared.energy, uEnergyColor: this.shared.energyColor, uEnergyPoint: this.shared.energyPoint,
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vMat;
          uniform sampler2D tMat, tWear, tNoise;
          uniform float uEnergy, uHouse; uniform vec3 uEnergyColor, uEnergyPoint;
          uniform sampler2D tSigns;
          ${FLOOR_ADS}
          float band(float d, float half_) { float w = fwidth(d) * 0.75 + 0.002; return smoothstep(half_ + w + 0.004, half_ - w - 0.004, abs(d)); }
          vec3 gWear; vec3 gTile; float gPaint;`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 mp = vMat.xz;
          gTile = texture2D(tMat, mp * 0.5).rgb;
          gWear = texture2D(tWear, mp / vec2(${(MAT_X + 1).toFixed(1)}, ${(MAT_Z + 1).toFixed(1)}) + 0.5).rgb;
          vec2 am = abs(mp);
          float L = ${COURT.halfLength.toFixed(2)}, W = ${COURT.halfWidth.toFixed(2)}, I = ${(COURT.halfWidth - COURT.lobby).toFixed(2)};
          float inPlay = step(am.x, L) * step(am.y, W);
          float lobby = inPlay * step(I, am.y);
          vec2 tileId = floor(mp + 0.0);
          float tint = fract(sin(dot(tileId, vec2(12.99, 78.23))) * 43758.5);
          vec3 field = mix(vec3(0.340, 0.122, 0.425), vec3(0.360, 0.130, 0.450), tint);
          vec3 lane = mix(vec3(0.830, 0.205, 0.030), vec3(0.870, 0.220, 0.034), tint);
          vec3 outer = mix(vec3(0.080, 0.225, 0.600), vec3(0.086, 0.238, 0.630), tint);
          vec3 c = mix(outer, mix(field, lane, lobby), inPlay);
          float broad = texture2D(tNoise, mp * 0.031 + 0.3).r, patch_ = smoothstep(0.35, 0.65, texture2D(tNoise, mp * 0.083).r);
          float ribs = mix(0.35, 1.5, patch_);
          float drift = texture2D(tNoise, mp * 0.019 + 0.71).g;
          c *= mix(vec3(0.92, 0.99, 1.03), vec3(1.08, 1.01, 0.97), smoothstep(0.3, 0.7, drift));
          c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))), 0.06 + 0.10 * (1.0 - broad));
          c *= (0.78 + 0.44 * broad) * (1.06 - 0.20 * gWear.r);
          c += patch_ * gWear.g * vec3(0.035, 0.032, 0.038) - c * (1.0 - patch_) * gWear.b * 0.15;
          float lit = min(${BOARD_X.toFixed(2)} - am.x, ${BOARD_Z.toFixed(2)} - am.y);
          c = mix(c, floorAd(mp, am, L, W) * (0.92 + 0.45 * exp(-lit * 1.6)), 1.0 - inPlay);
          float l = 0.0;
          float inX = smoothstep(L + 0.03, L + 0.02, am.x), inZ = smoothstep(W + 0.03, W + 0.02, am.y);
          l = max(l, band(mp.x, 0.055) * inZ);
          l = max(l, band(am.x - ${COURT.baulk.toFixed(2)}, 0.025) * inZ * step(am.y, I));
          l = max(l, band(am.x - L, 0.045) * inZ);
          l = max(l, band(am.y - W, 0.045) * inX);
          l = max(l, band(am.y - I, 0.04) * inX);
          float bonus = band(am.x - ${COURT.bonus.toFixed(2)}, 0.03) * inZ * step(am.y, I);
          l *= 1.0 - 0.12 * gWear.b;
          gPaint = l;
          c = mix(c, vec3(0.085, 0.080, 0.095), bonus * 0.94);
          c = mix(c, vec3(0.66, 0.64, 0.68), l * 0.95);
          diffuseColor.rgb = c * mix(1.0, gTile.b, ribs * (1.0 - 0.6 * l));`)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          float roughnessFactor = 0.72 - 0.10 * gWear.r - gPaint * 0.06;`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec2 nt = (gTile.rg - 0.5) * 1.5;
          float nf = 1.0 / (1.0 + dot(vViewPosition, vViewPosition) * 0.012);
          normal = normalize((viewMatrix * vec4(-nt.x * nf, 1.0, nt.y * nf, 0.0)).xyz);`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nvec3 irr = reflectedLight.directDiffuse / max(diffuseColor.rgb, 1e-3); reflectedLight.directDiffuse = diffuseColor.rgb * mix(vec3(dot(irr, vec3(0.45, 0.45, 0.1))), irr, 0.3); reflectedLight.directSpecular *= 0.12; reflectedLight.indirectSpecular *= 0.75;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          float ed = length(vMat - vec3(uEnergyPoint.x, 0.0, uEnergyPoint.z));
          totalEmissiveRadiance += uEnergyColor * uEnergy * (0.55 * exp(-ed * ed * 0.9) + 0.10 * exp(-ed * 0.8)) * (0.35 + 0.65 * gTile.b);`)
        .replace('#include <opaque_fragment>', /* glsl */ `outgoingLight *= uHouse; gl_FragColor = vec4(outgoingLight, 0.0);`);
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
      at.push(29 * Math.cos(a), 20.6, 27 * Math.sin(a), 2.6);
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

  update(wash: THREE.Color, house: number): void {
    this.wash.value.lerp(wash, 0.06);
    this.house.value = house;
  }
}
