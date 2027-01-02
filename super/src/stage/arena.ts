import * as THREE from 'three';
import { COURT } from '../contract';
import { LAYER, SURFACE, hallMaterial } from './surface';
import { ALPHA, WAVES, OVERLAY, type Shared, type StageTextures, uniform } from './shared';

const BOARD_X = 10.8;
const BOARD_Z = 9.4;
const BOARD_H = 0.86;
const MAT_X = 20, MAT_Z = 17;
const RIBBON_OFFSET = 14 * 0.84 + 0.05;
const RIBBON_Y = 1.05 + 14 * 0.43 + 2.24;

/** Where the follow spots hang, 13 m up. */
const FOLLOW = [[-10, -9], [10, 9]] as const;

export interface ArenaData {
  /** x, y and z in 1/500 m, then the row of `SHELL`. */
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
  const position = new Int16Array(buffer, at, verts * 4);
  at += verts * 8;
  const light = new Uint8Array(buffer, at, verts * 4);
  at += verts * 4;
  const index = new Uint32Array(buffer, at, indices);
  at += indices * 4;
  const seatData = new Int16Array(buffer, at, seats * 4);
  at += seats * 8;
  return { position, light, index, seats: seatData, heads: new Float32Array(buffer, at, heads * 3) };
}

/** Each end of the hall is lit in its own team's colour. */
export const ENDS = /* glsl */ `
const vec3 WARM = vec3(1.0, 0.30, 0.05), COOL = vec3(0.04, 0.50, 1.0);
vec3 endLight(float x) { return mix(WARM, COOL, smoothstep(-9.0, 9.0, x)); }`;

/** What the shell is made of, in the order of `KINDS` in arena.py. `baked` is the colour the light was baked with, `metres` the size of one tile of the scan. */
export const SHELL = [
  { layer: LAYER.concrete, rough: 1, metal: 0, baked: 0.113, metres: 2.4, relief: 1.2 },
  { layer: LAYER.plastic, rough: 0.9, metal: 0, baked: 0.045, metres: 1.1, relief: 1 },
  { layer: LAYER.metal, rough: 0.85, metal: 0, baked: 0.022, metres: 0.7, relief: 1 },
  { layer: LAYER.metal, rough: 0.7, metal: 1, baked: 0.337, metres: 0.6, relief: 1 },
  { layer: LAYER.concrete, rough: 0.7, metal: 0, baked: 0.11, metres: 3, relief: 0.8 },
  { layer: LAYER.rubber, rough: 0.9, metal: 0, baked: 0.058, metres: 0.8, relief: 1 },
  { layer: LAYER.plastic, rough: 0.7, metal: 0, baked: 0.21, metres: 1.2, relief: 0.6 },
] as const;
const list = (type: string, rows: readonly (readonly number[])[]) => `${type}[${rows.length}](${rows.map((r) => `${type}(${r.map((n) => n.toFixed(3)).join(', ')})`).join(', ')})`;
const SHELL_GLSL = `const vec4 SHELL[${SHELL.length}] = ${list('vec4', SHELL.map((s) => [s.layer, s.rough, s.metal, s.baked]))};
const vec2 SCAN[${SHELL.length}] = ${list('vec2', SHELL.map((s) => [s.metres, s.relief]))};`;

const SIGNS = /* glsl */ `
uniform sampler2D tSigns;
/** The three slashes off a sign, with no words: hot off the first, cold off the last. */
vec2 slashes(float x, float y, float cold) {
  return vec2(mix(0.012, 0.176, cold) + fract(x) * 0.054, 1.0 - (cold * 7.0 + clamp(1.0 - y, 0.03, 0.97)) / 16.0);
}
vec3 boardAd(float s, float h, float side, float lod) {
  float row = mod(floor(uTime / 7.0 + side * 1.7) * 5.0 + side * 2.0, 6.0);
  row = mix(row, 6.0 + mod(side, 2.0), max(step(0.72, uExcite), uWordless));
  float speed = mix(0.35, 3.5, step(0.72, uExcite));
  vec2 uv = vec2(fract((s + uTime * speed) / 13.6), 1.0 - (row + clamp(1.0 - h, 0.03, 0.97)) / 16.0);
  if (row > 5.5) uv = slashes((s + uTime * speed) / 0.734, h, row - 6.0);
  vec2 g = vec2(1.0 / 13.6, 1.0 / 16.0);
  vec3 c = textureGrad(tSigns, uv, vec2(dFdx(s), dFdx(h)) * g * lod, vec2(dFdy(s), dFdy(h)) * g * lod).rgb;
  return (c * c * 1.1 + c * 0.25) * (row > 5.5 ? 1.0 : mix(0.3, 1.0, uShow));
}`;

export class Arena {
  readonly group = new THREE.Group();
  readonly mat: THREE.Mesh;
  private readonly wash = uniform(new THREE.Color(0.4, 0.5, 1));
  private readonly house = uniform(1);
  readonly mirror = uniform<THREE.Texture | null>(null);
  readonly mirrorSize = uniform(new THREE.Vector2(1, 1));
  readonly mirrorOn = uniform(0);

  constructor(data: ArenaData, tex: StageTextures, private readonly shared: Shared, anisotropy: number) {
    for (const t of [tex.mat, tex.noise, tex.signs]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    tex.signs.colorSpace = THREE.SRGBColorSpace;
    tex.mat.anisotropy = tex.signs.anisotropy = anisotropy;
    this.mat = this.buildMat(tex);
    this.group.add(this.buildShell(data, tex), this.buildSigns(tex), this.mat, this.buildBeams(data, tex), this.buildFlares(data));
    this.mat.renderOrder = -3;
  }

  private base() {
    return { uTime: this.shared.time, uExcite: this.shared.excitement, uWash: this.wash, uHouse: this.house, uShow: this.shared.show, uWordless: this.shared.wordless, uSpot: this.shared.spot, uSpotColor: this.shared.spotColor };
  }

  private buildShell(data: ArenaData, tex: StageTextures): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    const packed = new THREE.InterleavedBuffer(data.position, 4);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(packed, 3, 0));
    g.setAttribute('aKind', new THREE.InterleavedBufferAttribute(packed, 1, 3));
    g.setAttribute('aBaked', new THREE.BufferAttribute(data.light, 4, true));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    const m = new THREE.Mesh(g, hallMaterial(tex.surface, this.base(), ENDS, {
      vertexHead: /* glsl */ `
        attribute vec4 aBaked; attribute float aKind;
        uniform vec3 uWash; uniform float uTime, uExcite, uHouse;
        ${ENDS}
        varying vec3 vBaked, vHaze; varying float vFar; varying vec4 vSurface; varying vec2 vScan;
        ${SHELL_GLSL}`,
      vertex: /* glsl */ `
        transformed = position / 500.0;
        float sweep = pow(0.5 + 0.5 * sin(atan(transformed.z, transformed.x) * 3.0 + transformed.y * 0.3 - uTime * 0.7), 3.0);
        vec3 lamp = mix(uWash, endLight(transformed.x * 0.7), 0.7);
        vBaked = aBaked.rgb * aBaked.rgb * 0.25 * uHouse * 2.6 + aBaked.a * aBaked.a * 0.35 * mix(vec3(0.75, 0.85, 1.0), lamp, 0.35 + 0.65 * sweep) * (1.1 + uExcite * 1.4);
        vHaze = mix(vec3(0.010, 0.014, 0.040), lamp * 0.11, 0.35 + 0.3 * sweep) * (0.7 + 0.6 * uExcite);
        vFar = 1.0 - exp(-max(0.0, -(viewMatrix * vec4(transformed, 1.0)).z - 8.0) * 0.022);
        int kind = int(aKind + 0.5);
        vSurface = SHELL[kind]; vScan = SCAN[kind];`,
      head: 'varying vec3 vBaked, vHaze; varying float vFar; varying vec4 vSurface; varying vec2 vScan;',
      surface: /* glsl */ `
        vec4 scanned = scan(vAt, wn, floor(vSurface.x + 0.5), vScan.x, vScan.y);
        float grain = scanned.a * 2.0;
        roughnessFactor = min(1.0, scanned.b * vSurface.y + 0.25 * vFar);
        metalnessFactor = vSurface.z;
        vec3 fall = vBaked / vSurface.w;
        open = 0.6 * smoothstep(0.0, 0.9, dot(fall, vec3(0.3333)));
        bounce = fall * 0.5 * metalnessFactor;
        diffuseColor.rgb = vec3(0.56, 0.57, 0.60) * grain * metalnessFactor;`,
      finish: `gl_FragColor = vec4(mix(vBaked * grain * (1.0 - metalnessFactor) + totalSpecular, vHaze, vFar), ${ALPHA.stands.toFixed(2)});`,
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
    const m = new THREE.Mesh(g, hallMaterial(tex.surface, { ...this.base(), tSigns: uniform(tex.signs) }, ENDS, {
      vertexHead: 'attribute vec2 kind; varying vec2 vFace, vKind;',
      vertex: 'vFace = uv; vKind = kind;',
      head: `varying vec2 vFace, vKind;\n${SIGNS}`,
      surface: /* glsl */ `
          roughnessFactor = scan(vAt, wn, ${LAYER.plastic.toFixed(1)}, 1.2, 0.5).b * 0.4;
          diffuseColor.rgb = vec3(0.0);
          vec3 c;
          vec2 dots;
          if (vKind.x < 0.5) {
            c = boardAd(vFace.x, vFace.y, floor(vKind.y + 0.5), 1.0);
            dots = vec2(vFace.x * 80.0, vFace.y * 66.0);
          } else {
            float beat = floor(uTime / 2.6), cold = mod(beat + step(0.0, vKind.y), 2.0);
            float punch = exp(-fract(uTime / 2.6) * 9.0);
            vec2 q = (vFace - 0.5) * (1.0 - 0.14 * punch) + 0.5;
            c = textureGrad(tSigns, slashes(q.x * 3.0 - uTime * 0.4, q.y, cold), dFdx(vFace) * vec2(0.16, 0.0625), dFdy(vFace) * vec2(0.16, 0.0625)).rgb;
            c = c * c * 1.5 + c * 0.2 + c * punch * 0.7;
            dots = vFace * vec2(520.0, 196.0);
          }
          float fw = max(fwidth(dots.x), fwidth(dots.y));
          vec2 f = abs(fract(dots) - 0.5);
          float led = mix(smoothstep(0.5, 0.22, max(f.x, f.y)) * 1.7, 1.0, smoothstep(0.25, 0.7, fw));
          totalEmissiveRadiance = c * led * mix(0.42, 1.0, uShow);`,
      finish: `gl_FragColor = vec4((totalEmissiveRadiance + totalSpecular) * exp(-max(0.0, vViewPosition.z - 10.0) * 0.012), mix(${ALPHA.boards.toFixed(2)}, ${ALPHA.stands.toFixed(2)}, vKind.x));`,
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
        tSigns: uniform(tex.signs), tMat: uniform(tex.mat), tWear: uniform(tex.wear), tNoise: uniform(tex.noise), tSurface: uniform(tex.surface),
        uWaves: this.shared.waves, uWaveColors: this.shared.waveColors,
        uEnergy: this.shared.energy, uEnergyColor: this.shared.energyColor, uEnergyPoint: this.shared.energyPoint,
        tMirror: this.mirror, uMirrorSize: this.mirrorSize, uMirrorOn: this.mirrorOn,
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vMat;
          uniform sampler2D tMat, tWear, tNoise;
          uniform sampler2D tMirror; uniform vec2 uMirrorSize; uniform float uMirrorOn;
          uniform float uEnergy, uHouse; uniform vec3 uEnergyColor, uEnergyPoint, uSpot, uSpotColor, uWaveColors[${WAVES}]; uniform vec4 uWaves[${WAVES}];
          uniform float uTime, uExcite, uShow, uWordless;
          ${ENDS}
          ${SURFACE}
          ${SIGNS}
          float band(float d, float half_) { float w = fwidth(d) * 0.75 + 0.002; return smoothstep(half_ + w, half_ - w, abs(d)); }
          vec3 gWear, gTile, gLean; vec4 gFoam; float gPaint;`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 mp = vMat.xz;
          gTile = texture2D(tMat, mp * 0.5).rgb;
          gWear = texture2D(tWear, mp / vec2(${(MAT_X + 1).toFixed(1)}, ${(MAT_Z + 1).toFixed(1)}) + 0.5).rgb;
          gLean = vec3(0.0, 1.0, 0.0);
          gFoam = scan(vMat, gLean, ${LAYER.rubber.toFixed(1)}, 0.62, 5.0 / (1.0 + 0.06 * dot(vViewPosition, vViewPosition)));
          vec2 am = abs(mp);
          float L = ${COURT.halfLength.toFixed(2)}, W = ${COURT.halfWidth.toFixed(2)}, I = ${(COURT.halfWidth - COURT.lobby).toFixed(2)};
          float inPlay = step(am.x, L) * step(am.y, W);
          float lobby = inPlay * step(I, am.y);
          vec2 tileId = floor(mp + 0.0);
          float tint = fract(sin(dot(tileId, vec2(12.99, 78.23))) * 43758.5);
          vec3 field = mix(vec3(0.012, 0.043, 0.118), vec3(0.015, 0.050, 0.134), tint);
          vec3 lane = mix(vec3(0.270, 0.060, 0.016), vec3(0.310, 0.070, 0.020), tint);
          vec3 outer = mix(vec3(0.012, 0.013, 0.020), vec3(0.016, 0.017, 0.026), tint);
          vec3 c = mix(outer, mix(field, lane, lobby), inPlay);
          c *= (0.80 + 0.45 * gWear.r) * mix(1.0, gFoam.a * 2.0, 1.4);
          c += (gWear.g * 0.030 + gWear.b * 0.022) * vec3(1.0, 0.97, 0.9);
          float l = 0.0;
          float inX = smoothstep(L + 0.03, L + 0.02, am.x), inZ = smoothstep(W + 0.03, W + 0.02, am.y);
          l = max(l, band(mp.x, 0.055) * inZ);
          l = max(l, band(am.x - ${COURT.baulk.toFixed(2)}, 0.025) * inZ * step(am.y, I));
          l = max(l, band(am.x - ${COURT.bonus.toFixed(2)}, 0.025) * inZ * step(am.y, I));
          l = max(l, band(am.x - L, 0.045) * inZ);
          l = max(l, band(am.y - W, 0.045) * inX);
          l = max(l, band(am.y - I, 0.04) * inX);
          float chip = smoothstep(0.10, 0.34, texture2D(tNoise, mp * 0.9).r * 0.7 + texture2D(tNoise, mp * 0.21).r * 0.5 - gWear.g * 0.5 - gWear.b * 0.35);
          l *= mix(0.8, 1.0, chip);
          gPaint = l;
          c = mix(c, vec3(0.86, 0.85, 0.80), l);
          float ahead = viewMatrix[2][0] < 0.0 ? -1.0 : 1.0, run = mp.x * ahead;
          vec2 muv = vec2(mp.y * ahead / 6.6, (run - 2.6 * sign(run)) / 1.24) + 0.5;
          if (muv.x > 0.0 && muv.x < 1.0 && muv.y > 0.0 && muv.y < 1.0) {
            vec3 s = texture2D(tSigns, vec2(muv.x * 0.5, 1.0 - (4.0 + 1.0 - muv.y) / 16.0)).rgb;
            float k = smoothstep(0.12, 0.45, max(s.r, max(s.g, s.b)));
            c = mix(c, vec3(0.24, 0.32, 0.60), k * 0.16 * chip);
          }
          c *= mix(0.35, 1.0, gTile.b);
          float pool = smoothstep(1.7, 0.0, max(am.x - L, am.y - W));
          float lit = smoothstep(2.9, 1.5, length(mp - uSpot.xy)) * uSpot.z;
          diffuseColor.rgb = c * mix(0.35, 1.0, pool) * (1.0 - 0.34 * uSpot.z + 1.15 * lit * (1.0 - 0.8 * l));`)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          float roughnessFactor = clamp(gFoam.b * mix(1.0, 0.62, gWear.r) + gWear.g * 0.16 + gWear.b * 0.12 - gPaint * 0.10, 0.2, 1.0);`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec2 nt = (gTile.rg - 0.5) * 0.9;
          float nf = 1.55 / (1.0 + dot(vViewPosition, vViewPosition) * 0.012);
          normal = normalize((viewMatrix * vec4(-nt.x * nf + gLean.x, 1.0, nt.y * nf + gLean.z, 0.0)).xyz);`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nvec3 irr = reflectedLight.directDiffuse / max(diffuseColor.rgb, 1e-3); reflectedLight.directDiffuse = diffuseColor.rgb * mix(vec3(dot(irr, vec3(0.45, 0.45, 0.1))), irr, 0.3); reflectedLight.directSpecular *= 0.36;')
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          vec3 I0 = normalize(vMat - cameraPosition);
          vec3 R = reflect(I0, normalize(vec3(-nt.x * 0.22, 1.0, nt.y * 0.22)));
          float fres = 0.04 + (1.0 - roughnessFactor) * 0.96 * pow(1.0 - max(0.0, -I0.y), 5.0);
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
          totalEmissiveRadiance += refl * fres * polish;
          float seam = 1.0 - smoothstep(0.55, 0.92, gTile.b), reach = max(abs(vMat.x) - 1.5, 0.0) / 8.0;
          totalEmissiveRadiance += endLight(vMat.x) * (0.13 * reach * reach + 0.12 * reach * seam) * (0.55 + 0.9 * uExcite) * inPlay;
          totalEmissiveRadiance += uSpotColor * lit * 0.022;
          for (int i = 0; i < ${WAVES}; i++) {
            float k = length(vMat.xz - uWaves[i].xy) - uWaves[i].z;
            float front = exp(-k * k * 60.0) + (k < 0.0 ? 0.22 * exp(k * 1.6) : 0.0);
            totalEmissiveRadiance += uWaveColors[i] * uWaves[i].w * front * (0.22 + 0.6 * gPaint);
          }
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
    for (const [x, z] of FOLLOW) heads.push(x, 13, z, -1);
    g.setAttribute('aHead', new THREE.InstancedBufferAttribute(new Float32Array(heads), 4));
    g.instanceCount = heads.length / 4;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { ...this.base(), tNoise: uniform(tex.noise), uWorld: this.shared.worldTime },
      vertexShader: /* glsl */ `
        attribute vec4 aHead; uniform float uTime, uExcite, uWorld; uniform vec3 uWash, uSpot, uSpotColor;
        ${ENDS}
        varying vec3 vC; varying float vA; varying vec3 vP;
        void main() {
          float i = aHead.w, t = uWorld * (0.35 + 0.5 * uExcite);
          vec3 outw = normalize(vec3(aHead.x, 0.0, aHead.z));
          vec3 dir = normalize(vec3(0.0, -1.0, 0.0) + outw * (0.55 + 0.5 * sin(t + i * 0.8)) + cross(outw, vec3(0.0, 1.0, 0.0)) * 0.8 * sin(t * 0.8 + i * 1.7));
          bool follow = i < 0.0;
          float len = 17.0, wide = 1.5;
          if (follow) {
            vec3 to = vec3(uSpot.x, 0.0, uSpot.y) - aHead.xyz;
            len = length(to); dir = to / len; wide = 1.9;
          }
          vec3 u = normalize(cross(dir, vec3(0.0, 0.0, 1.0))), v = cross(dir, u);
          vec3 p = aHead.xyz + dir * (-position.y) * len + (u * position.x + v * position.z) * wide;
          vec3 n = normalize(u * normal.x + v * normal.z);
          float facing = abs(dot(n, normalize(cameraPosition - p)));
          vA = pow(facing, 2.2) * pow(1.0 + position.y, 1.6) * smoothstep(0.0, 0.05, -position.y);
          vC = mix(vec3(0.75, 0.86, 1.0), mix(uWash, endLight(aHead.x), 0.7), step(0.5, fract(i * 0.5)) * 0.85) * 1.5;
          if (follow) {
            vA = pow(facing, 1.6) * mix(1.0, 0.30, -position.y) * smoothstep(0.0, 0.05, -position.y) * smoothstep(1.0, 0.85, -position.y) * uSpot.z;
            vC = uSpotColor * 1.6;
          }
          vA *= smoothstep(1.5, 5.0, length(cameraPosition - p));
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
