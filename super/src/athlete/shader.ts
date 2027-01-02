import * as THREE from 'three';
import { DRAPES, FACES, MORPH_RANGE, MORPH_WIDTH, POSITION_RANGE, SURFACE } from './kit.ts';
import type { AthleteMaps, BuildInfo } from './kit.ts';
import { PALETTE } from './palette.ts';

const u = <T>(value: T): THREE.IUniform<T> => ({ value });

/** Shared by every athlete. The stage may write these at any time. */
export const athleteGlobals = {
  /** Colour and strength of a full-body flash. */
  uFlashAll: u(new THREE.Vector4(1, 1, 1, 0)),
  /** 1 turns athletes into flat ink with paper-coloured edges. */
  uInk: u(0),
  uInkColor: u(new THREE.Color(0.004, 0.004, 0.008)),
  uPaperColor: u(new THREE.Color(1.6, 1.5, 1.35)),
  /** View-space directions the two rim lights come from. */
  uRimDirA: u(new THREE.Vector3(-0.8, 0.42, -0.42).normalize()),
  uRimDirB: u(new THREE.Vector3(0.82, 0.3, -0.48).normalize()),
  uRimA: u(new THREE.Color(0.5, 0.78, 1.15)),
  uRimB: u(new THREE.Color(1.2, 0.72, 0.36)),
  uRimStrength: u(1),
  /** Light the mat throws up at a man, and light from behind the camera. */
  uBounce: u(new THREE.Color(0.80, 0.56, 0.94)),
  uFill: u(new THREE.Color(0.30, 0.29, 0.30)),
};

const TEAM = [
  { accent: [0.95, 0.17, 0.012], energy: [1.0, 0.24, 0.02], core: [1.0, 0.56, 0.1], print: [0.93, 0.9, 0.84], edge: [0.008, 0.006, 0.006], chest: [0.93, 0.9, 0.84], shorts: [0.93, 0.9, 0.84] },
  { accent: [0.0, 0.42, 0.78], energy: [0.02, 0.46, 1.0], core: [0.2, 0.86, 1.0], print: [0.92, 0.95, 1.0], edge: [0.004, 0.012, 0.05], chest: [0.92, 0.95, 1.0], shorts: [0.92, 0.95, 1.0] },
] as const;

export interface AthleteUniforms {
  uBones: THREE.IUniform<THREE.DataTexture>;
  uMorphs: THREE.IUniform<THREE.DataTexture | null>;
  uMorphCount: THREE.IUniform<number>;
  uMorphDrape: THREE.IUniform<THREE.Vector3>;
  uFace: THREE.IUniform<Float32Array>;
  uHairSway: THREE.IUniform<THREE.Vector3>;
  uHemSway: THREE.IUniform<THREE.Vector3>;
  /** Speed, private clock, sweat, seed. */
  uLife: THREE.IUniform<THREE.Vector4>;
  uGaze: THREE.IUniform<THREE.Vector2>;
  /** Edges of the lower and the upper lid, eyeball radii above the middle of the eye. */
  uSlit: THREE.IUniform<THREE.Vector2>;
  /** Height and depth of the eyes at rest, and his size. */
  uSocket: THREE.IUniform<THREE.Vector3>;
  /** Aura, awakened, charge, glow pulse. */
  uEnergy: THREE.IUniform<THREE.Vector4>;
  uEnergyColor: THREE.IUniform<THREE.Color>;
  /** The hottest part of the energy, still a saturated colour. */
  uEnergyCore: THREE.IUniform<THREE.Color>;
  /** Forward crunch, arms raised, twist to the left, twist to the right. */
  uFolds: THREE.IUniform<THREE.Vector4>;
  /** Where the left upper arm starts and ends at rest, and how far each elbow is bent, 0 to 1. */
  uArms: THREE.IUniform<THREE.Vector4>;
  uFlash: THREE.IUniform<THREE.Vector4>;
  /** How far he is lit out from the others. */
  uLead: THREE.IUniform<number>;
  uHeadMap: THREE.IUniform<THREE.DataArrayTexture>;
  uHeadSurfaceMap: THREE.IUniform<THREE.DataArrayTexture>;
  uColorMap: THREE.IUniform<THREE.DataArrayTexture>;
  uSmallMap: THREE.IUniform<THREE.DataArrayTexture>;
  uHairMap: THREE.IUniform<THREE.DataTexture>;
  uEyeMap: THREE.IUniform<THREE.Texture>;
  uSurfaceMap: THREE.IUniform<THREE.DataArrayTexture>;
  uLabelMap: THREE.IUniform<THREE.Texture>;
  uLabel: THREE.IUniform<THREE.Vector4>;
  uShorts: THREE.IUniform<THREE.Vector3>;
  uBuild: THREE.IUniform<number>;
  uCurl: THREE.IUniform<number>;
  uNape: THREE.IUniform<number>;
  uChestPrint: THREE.IUniform<THREE.Color>;
  uShortsPrint: THREE.IUniform<THREE.Color>;
  uShoe: THREE.IUniform<THREE.Color>;
  uBand: THREE.IUniform<THREE.Color>;
  /** Out of breath, 0 to 1. */
  uFlush: THREE.IUniform<number>;
  uTeam: THREE.IUniform<number>;
  uSkinTint: THREE.IUniform<THREE.Color>;
  uHairColor: THREE.IUniform<THREE.Color>;
  uIris: THREE.IUniform<THREE.Color>;
  uAccent: THREE.IUniform<THREE.Color>;
  uPrint: THREE.IUniform<THREE.Color>;
  uPrintEdge: THREE.IUniform<THREE.Color>;
}

/** The palette as a picture, three texels across and a bone a row: it is longer than the uniforms every phone has. */
export function boneTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Float32Array(PALETTE * 12), 3, PALETTE, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

export function athleteUniforms(maps: AthleteMaps, label: THREE.Texture, build: number, team: 0 | 1, { eyes, scale, tint, hair, iris, shoe, band, shorts, curl, nape, label: frame }: BuildInfo): AthleteUniforms {
  const rgb = (c: readonly number[]): THREE.Color => new THREE.Color(c[0], c[1], c[2]);
  const t = TEAM[team];
  return {
    uBones: u(boneTexture()), uMorphs: u(null), uMorphCount: u(0), uMorphDrape: u(new THREE.Vector3()), uFace: u(new Float32Array(FACES)),
    uHairSway: u(new THREE.Vector3()), uHemSway: u(new THREE.Vector3()),
    uLife: u(new THREE.Vector4()), uGaze: u(new THREE.Vector2()), uSlit: u(new THREE.Vector2(-0.33, 0.25)), uSocket: u(new THREE.Vector3(eyes[0][1], eyes[0][2], scale / 1.0436)), uEnergy: u(new THREE.Vector4()), uEnergyColor: u(rgb(t.energy)), uEnergyCore: u(rgb(t.core)), uFolds: u(new THREE.Vector4()), uArms: u(new THREE.Vector4()), uFlash: u(new THREE.Vector4(1, 1, 1, 0)), uLead: u(0),
    uHeadMap: u(maps.head), uHeadSurfaceMap: u(maps.headSurface), uColorMap: u(maps.color), uSmallMap: u(maps.small), uSurfaceMap: u(maps.surface), uHairMap: u(maps.hair), uEyeMap: u(maps.eye), uLabelMap: u(label), uLabel: u(new THREE.Vector4().fromArray(frame)),
    uShorts: u(new THREE.Vector3().fromArray(shorts)), uBuild: u(build), uCurl: u(curl), uNape: u(nape), uFlush: u(0), uChestPrint: u(rgb(t.chest)), uShortsPrint: u(rgb(t.shorts)), uShoe: u(rgb(shoe)), uBand: u(rgb(band)), uTeam: u(team), uSkinTint: u(rgb(tint)), uHairColor: u(rgb(hair)), uIris: u(rgb(iris)), uAccent: u(rgb(t.accent)), uPrint: u(rgb(t.print)), uPrintEdge: u(rgb(t.edge)),
  };
}

const SKIN_DECL = /* glsl */`
attribute vec4 aTangent, aJoint, aWeight, aKind;
uniform highp sampler2D uBones;
uniform highp isampler2D uMorphs;
uniform int uMorphCount;
uniform vec3 uMorphDrape;
uniform float uFace[${FACES}];
uniform vec3 uHairSway, uHemSway;
uniform vec4 uLife, uEnergy, uFolds, uArms;
vec4 boneX, boneY, boneZ;
vec4 boneRow(int r, ivec4 j) { return texelFetch(uBones, ivec2(r, j.x), 0) * aWeight.x + texelFetch(uBones, ivec2(r, j.y), 0) * aWeight.y + texelFetch(uBones, ivec2(r, j.z), 0) * aWeight.z + texelFetch(uBones, ivec2(r, j.w), 0) * aWeight.w; }
vec3 turn(vec3 v) { return vec3(dot(boneX.xyz, v), dot(boneY.xyz, v), dot(boneZ.xyz, v)); }
vec3 morphed(int k) { return vec3(texelFetch(uMorphs, ivec2(k % ${MORPH_WIDTH}, k / ${MORPH_WIDTH}), 0).xyz) * ${(MORPH_RANGE / 32767).toExponential(8)}; }
vec3 athleteRest() {
  vec3 p = position * ${POSITION_RANGE.toFixed(4)};
  ivec3 drape = ivec3(uMorphDrape + 0.5);
  if (gl_VertexID < uMorphCount) {
    for (int i = 0; i < ${FACES}; i++) {
      if (abs(uFace[i]) < 0.004) continue;
      p += morphed(i * uMorphCount + gl_VertexID) * uFace[i];
    }
  } else if (gl_VertexID >= drape.x && gl_VertexID < drape.y) {
    for (int i = 0; i < ${DRAPES}; i++) {
      if (uFolds[i] < 0.004) continue;
      p += morphed(drape.z + i * (drape.y - drape.x) + gl_VertexID - drape.x) * uFolds[i];
    }
  }
  return p;
}
/** Metres the flesh of the upper arm stands out, and its slope along the arm: the biceps gathers toward the shoulder as the elbow bends, the triceps as it straightens. */
vec2 belly(vec3 rest, vec3 n) {
  float along = (abs(rest.x) - uArms.x) / (uArms.y - uArms.x);
  if (along < 0.0 || along > 1.05) return vec2(0.0);
  float flex = rest.x > 0.0 ? uArms.z : uArms.w, front = smoothstep(-0.1, 0.9, n.z), rear = smoothstep(-0.1, 0.9, -n.z);
  float a = (along - 0.60 + 0.07 * flex) / 0.20, c = (along - 0.42) / 0.24;
  float fore = front * (0.0025 + 0.0125 * flex) * exp(-a * a), back = rear * (0.0060 - 0.0030 * flex) * exp(-c * c);
  return vec2(fore + back, -2.0 * (fore * a / 0.20 + back * c / 0.24) / (uArms.y - uArms.x));
}
vec3 athletePosition(vec3 rest) {
  ivec4 j = ivec4(aJoint + 0.5);
  boneX = boneRow(0, j); boneY = boneRow(1, j); boneZ = boneRow(2, j);
  if (aKind.x < 1.5) rest += normal * belly(rest, normal).x;
  vec4 r = vec4(rest, 1.0);
  vec3 p = vec3(dot(boneX, r), dot(boneY, r), dot(boneZ, r));
  if (aKind.x > 0.5 && aKind.x < 1.5) p -= turn(normal) * 0.014 * smoothstep(0.1, 0.6, aKind.w / 255.0);
  float flex = aKind.z * 0.01;
  if (flex > 0.0) {
    float lift = max(uEnergy.y, uEnergy.z * uEnergy.z * 0.9);
    if (aKind.x > 3.5) {
      p += uHairSway * flex;
      if (lift > 0.01) {
        float whip = sin(uLife.y * 15.0 + dot(rest, vec3(71.0, 40.0, 57.0))) * 0.5 + sin(uLife.y * 27.0 + dot(rest, vec3(-43.0, 90.0, 121.0))) * 0.3;
        p += (vec3(0.0, 0.052 + 0.016 * whip, 0.0) + turn(normal) * (0.012 + 0.012 * whip)) * flex * lift;
      }
    }
    else {
      float a = atan(rest.x, rest.z);
      p += uHemSway * flex + turn(normal) * (flex * min(uLife.x, 6.0) * 0.0032 * (sin(uLife.y * 17.0 + a * 3.0 + rest.y * 24.0) + 0.6));
      if (lift > 0.01) p += (vec3(0.0, 0.034, 0.0) + turn(normal) * 0.03) * flex * lift * (0.75 + 0.55 * sin(uLife.y * 19.0 + a * 4.0 + rest.y * 31.0));
    }
  }
  return p;
}
`;

const VERTEX_DECL = /* glsl */`
${SKIN_DECL}
flat varying vec4 vKind;
varying float vInner;
varying vec2 vSt;
varying vec3 vRest;
varying vec3 vWorld;
varying vec4 vTan;
`;

const VERTEX_BODY = /* glsl */`
vec3 athleteR = athleteRest();
vec3 athleteP = athletePosition(athleteR);
vec3 objectNormal = normalize(turn(normal - vec3(sign(athleteR.x) * (aKind.x < 1.5 ? belly(athleteR, normal).y : 0.0), 0.0, 0.0)));
vKind = aKind;
vInner = aKind.w / 255.0;
vSt = uv;
vRest = aKind.x > 0.5 && aKind.x < 1.5 ? position * ${POSITION_RANGE.toFixed(4)} : athleteR;
vWorld = athleteP;
vTan = vec4(normalize((viewMatrix * vec4(turn(aTangent.xyz), 0.0)).xyz), aTangent.w);
`;

/** Cloth beneath other cloth is drawn as if a little further off, so no bend brings it through; pads, marked in full, are drawn nearer than the skin they squeeze. */
const TUCKED = /* glsl */`
if (aKind.x < 3.5 && aKind.w > 0.0 && (aKind.x > 0.5 || athleteR.y < 1.2 || abs(athleteR.x) > 0.07)) {
  vec4 behind = projectionMatrix * vec4(mvPosition.xyz * (1.0 + (aKind.x > 1.5 && vInner > 0.75 ? -0.012 : 0.030 * (vInner + (aKind.x < 1.5 ? smoothstep(0.6, 1.0, vInner) : 0.0))) / max(0.1, length(mvPosition.xyz))), 1.0);
  gl_Position.z = behind.z / behind.w * gl_Position.w;
}
`;

const FRAGMENT_DECL = /* glsl */`
uniform highp sampler2DArray uHeadMap, uHeadSurfaceMap, uColorMap, uSmallMap, uSurfaceMap;
uniform sampler2D uLabelMap, uHairMap, uEyeMap;
uniform vec4 uLabel, uLife, uEnergy, uFolds, uFlash, uFlashAll;
uniform vec2 uGaze, uSlit;
uniform float uBuild, uCurl, uNape, uFlush, uTeam, uInk, uRimStrength, uLead;
uniform vec3 uSocket, uShorts, uChestPrint, uShortsPrint, uShoe, uBand, uSkinTint, uHairColor, uIris, uAccent, uPrint, uPrintEdge, uEnergyColor, uEnergyCore, uInkColor, uPaperColor, uRimDirA, uRimDirB, uRimA, uRimB, uBounce, uFill;
flat varying vec4 vKind;
varying float vInner;
varying vec2 vSt;
varying vec3 vRest;
varying vec3 vWorld;
varying vec4 vTan;
float furry;
/** How much wider than a pixel the pictures are read, since a match camera never draws them sharp. */
#define SOFT 1.7
bool isSkin, isCloth, isHair, isEye;
float satin, gleam, athleteAo, athleteMask, athleteRough, lobe2, lobeMix, strandShade;
vec2 labelSlope;
vec3 softNormal, strand, scatter, diffuseFuzz;
#define FUZZ_ROUGH 0.45
float hash31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise31(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const SURFACE_CODE = /* glsl */`
int kind = int(vKind.x + 0.5), page = int(vKind.y + 0.5);
isSkin = kind == 0; isCloth = kind == 1; isEye = kind == 3; isHair = kind == 4;
vec2 st = vSt, stx = dFdx(vSt) * SOFT, sty = dFdy(vSt) * SOFT, restX = dFdx(vRest.xy), restY = dFdy(vRest.xy);
vec2 eyeAt = vec2(0.0), irisAt = vec2(0.0);
float eyeSide = 1.0, irisIn = 0.0, lidShade = 1.0;
vec4 tex = vec4(1.0), surf = vec4(0.5, 0.5, 0.5, 0.0);
labelSlope = vec2(0.0);
satin = 0.0;
strandShade = 1.0;
if (isHair) {
  float cut = vInner * 1.02;
  if (vInner > 0.99) {
    float t = (vSt.y - 0.012) / 0.043, at = fract(vSt.x * 150.0 + 0.3 * sin(vSt.x * 91.0)) - 0.5;
    diffuseColor.a = clamp(((vSt.x > 0.5 ? 0.10 : t < 0.2 ? 0.50 : 0.34) * (1.0 - t) - abs(at)) / max(fwidth(vSt.x) * 150.0, 0.1) + 0.5, 0.0, 1.0);
    tex = vec4(vec3(0.008), 1.0);
  } else {
    vec4 h = texture2D(uHairMap, vSt * 16.0);
    if (uCurl > 0.5) h.xy = h.zw;
    strandShade = h.x;
    cut += smoothstep(0.052, 0.034, vRest.z) * smoothstep(uNape + 0.045, uNape, vRest.y + 0.022 * (noise31(vRest * vec3(420.0, 90.0, 420.0)) - 0.5)) * 0.75;
    diffuseColor.a = clamp((h.y - cut) / max(fwidth(h.y), 0.16) + 0.5, 0.0, 1.0);
    tex = vec4(uHairColor * (0.42 + 0.62 * h.x) * (0.55 + 0.65 * cut), 0.45 + 0.55 * cut);
  }
  #ifdef SOLID
  if (diffuseColor.a < 0.5) discard;
  diffuseColor.a = 1.0;
  #else
  if (diffuseColor.a < 0.05) discard;
  #endif
  surf.b = 0.5;
} else if (isEye) {
  eyeSide = vRest.x < 0.0 ? -1.0 : 1.0;
  eyeAt = (vSt - vec2(0.1, 0.9)) / 0.092;
  float corner = (eyeAt.x - 0.15) / 1.08, middle = 0.5 * (uSlit.x + uSlit.y), bow = 1.0 - corner * corner;
  float under = mix(middle, uSlit.y, bow) - eyeAt.y, over = eyeAt.y - mix(middle, uSlit.x, bow);
  lidShade = smoothstep(-0.04, 0.30, under) * (0.55 + 0.45 * smoothstep(-0.04, 0.14, over)) * smoothstep(1.0, 0.42, abs(corner));
  float inner = smoothstep(-0.62, -0.88, eyeAt.x);
  eyeAt.x *= eyeSide;
  vec3 ball = vec3(eyeAt, sqrt(max(0.0, 1.0 - dot(eyeAt, eyeAt))));
  vec2 gs = sin(uGaze), gc = cos(uGaze);
  irisAt = vec2(ball.x * gc.x - ball.z * gs.x, ball.y * gc.y - (ball.x * gs.x + ball.z * gc.x) * gs.y);
  float r = length(irisAt), soft = clamp(length(fwidth(eyeAt)), 0.02, 0.2);
  irisIn = smoothstep(0.445 + soft, 0.445 - soft, r);
  tex = textureGrad(uEyeMap, 0.5 + irisAt * min(1.08, 1.05 / max(r, 1e-3)) / 2.174, stx * 5.0, sty * 5.0);
  vec3 white = tex.rgb * mix(vec3(0.62, 0.56, 0.51), vec3(0.42, 0.20, 0.17), inner);
  vec3 iris = tex.rgb * uIris * 1.9 * mix(1.0, 0.22, smoothstep(0.33, 0.43, r)) * mix(1.0, 0.04, smoothstep(0.19 + soft, 0.19 - soft, r));
  tex.rgb = mix(white, iris, irisIn);
  tex.a = 1.0;
  surf.b = 0.08;
} else {
  tex = page == 0 ? textureGrad(uHeadMap, vec3(st, uBuild), stx, sty) : page == 2 ? textureGrad(uColorMap, vec3(st, uTeam), stx, sty) : textureGrad(uSmallMap, vec3(st, page == 1 ? 0.0 : 1.0), stx, sty);
  surf = page == 0 ? textureGrad(uHeadSurfaceMap, vec3(st, uBuild), stx, sty) : textureGrad(uSurfaceMap, vec3(st, page == 1 ? ${SURFACE.body}.0 : page == 2 ? ${SURFACE.kit}.0 : ${SURFACE.gear}.0), stx, sty);
}
diffuseColor.rgb = tex.rgb;
athleteAo = isHair ? tex.a : tex.a * (1.0 - (isSkin || isEye ? 0.5 : isCloth ? 0.3 : 0.0) * vInner); athleteMask = surf.a; athleteRough = surf.b;
float limb = page == 1 ? 1.0 : smoothstep(0.10, 0.19, abs(vRest.x));
float near = isSkin ? smoothstep(0.0022, 0.0006, length(fwidth(vRest))) : 0.0, whisker = 0.0;
if (page == 0 && near > 0.0) whisker = (noise31(vRest * vec3(1000.0, 330.0, 1000.0) + vRest.yyy * 210.0) * 0.6 + noise31(vRest * vec3(520.0, 170.0, 520.0)) * 0.4 - 0.5) * near;
furry = isSkin && page == 0 ? smoothstep(0.075, 0.03, dot(tex.rgb, vec3(0.4, 0.4, 0.2)) + whisker * 0.075) : 0.0;
if (isSkin) diffuseColor.rgb *= mix(uSkinTint * (1.0 - uFlush * mix(1.0, 0.4, limb) * vec3(-0.10, 0.13, 0.08)), vec3(1.0), furry);
if (isSkin) diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.36, 0.52, 0.12))) * vec3(1.05, 0.98, 1.02), diffuseColor.rgb, mix(0.86, 1.0, furry));
if (isSkin) {
  float blotch = noise31(vRest * 9.0);
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.86, 0.80, 0.82), vec3(1.08, 1.09, 1.08), smoothstep(0.25, 0.75, blotch)), limb);
  float scuff = smoothstep(0.58, 0.88, noise31(vRest * vec3(15.0, 9.0, 15.0) + uLife.w * 5.0) * 0.8 + noise31(vRest * 48.0) * 0.2) * smoothstep(0.14, 0.24, vRest.y) * (vRest.y < 0.8 ? 1.0 : smoothstep(0.34, 0.42, abs(vRest.x)));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.50, 0.45, 0.46), scuff * 0.75 * limb);
}
if (isSkin && page == 0) {
  vec3 hole = (vec3(abs(vRest.x), vRest.y - uSocket.x, vRest.z - uSocket.y) / uSocket.z - vec3(0.0066, -0.0412, 0.0338)) / vec3(0.0054, 0.0056, 0.0062);
  float nostril = smoothstep(1.25, 0.65, length(hole));
  diffuseColor.rgb *= 1.0 - 0.88 * nostril;
  athleteAo *= 1.0 - 0.80 * nostril;
  furry = max(furry, nostril);
  float side = (1.0 - furry) * smoothstep(0.090, 0.060, vRest.z) * (1.0 - limb);
  float mottle = noise31(vRest * 46.0) * 0.25 + noise31(vRest * 190.0) * 0.3 + mix(0.5, noise31(vRest * 620.0), near) * 0.45;
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.86, 0.79, 0.78), vec3(1.10, 1.12, 1.11), smoothstep(0.25, 0.75, mottle)), side);
  diffuseColor.rgb *= 1.0 + furry * whisker * 2.2;
  float jaw = furry * smoothstep(0.040, 0.056, vRest.z) * smoothstep(1.610, 1.590, vRest.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkinTint * vec3(0.26, 0.145, 0.105), jaw * 0.36);
}
if (isSkin && page == 0 && uNape > 0.0) {
  float ear = max(smoothstep(0.076, 0.083, abs(vRest.x)), smoothstep(0.062, 0.069, abs(vRest.x)) * smoothstep(0.004, 0.018, vRest.z)) * smoothstep(uNape + 0.10, uNape + 0.08, vRest.y);
  float fade = (1.0 - ear) * smoothstep(uNape - 0.026, uNape + 0.034, vRest.y + 0.010 * (noise31(vRest * 60.0) - 0.5)) * smoothstep(0.052, 0.034, vRest.z);
  float behind = (1.0 - ear) * max(smoothstep(0.052, 0.034, vRest.z), smoothstep(uNape + 0.080, uNape + 0.100, vRest.y)) * furry, strands = noise31(vRest * vec3(1100.0, 260.0, 1100.0)) * 0.65 + noise31(vRest * vec3(430.0, 90.0, 430.0)) * 0.35;
  diffuseColor.rgb = mix(diffuseColor.rgb, uHairColor * (0.35 + 1.7 * strands), behind * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, uHairColor * (0.8 + 0.8 * strands), behind * smoothstep(uNape + 0.050, uNape, vRest.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, uHairColor * 0.9, pow(fade, mix(1.6, 3.2, smoothstep(0.030, 0.062, abs(vRest.x)))) * (0.74 + 0.26 * strands) * (1.0 - behind));
  diffuseColor.rgb = mix(diffuseColor.rgb, uSkinTint * vec3(0.29, 0.135, 0.085), ear * 0.65);
  athleteAo = mix(athleteAo, 1.0, ear * 0.5);
  furry *= 1.0 - ear;
}
if (page == 3 && !isEye) diffuseColor.rgb = mix(diffuseColor.rgb, (vRest.y < 0.14 ? uShoe : uAccent) * (0.35 + 0.9 * dot(diffuseColor.rgb, vec3(0.333))), athleteMask);
if (page == 3 && kind == 2 && vRest.y > 1.0 && abs(vRest.x) > 0.55) diffuseColor.rgb = mix(diffuseColor.rgb, uBand * (0.55 + 0.6 * dot(tex.rgb, vec3(0.333))), smoothstep(0.1, 0.3, tex.g));
if (page == 3) diffuseColor.rgb *= mix(vec3(1.0), (0.62 + 0.38 * smoothstep(0.22, 0.60, noise31(vRest * 22.0))) * mix(vec3(0.60, 0.50, 0.66), vec3(0.69, 0.66, 0.75), smoothstep(0.005, 0.06, vRest.y)), smoothstep(0.17, 0.11, vRest.y));
if (page == 2) {
  athleteAo = mix(0.55, 1.0, athleteAo);
  diffuseColor.rgb = diffuseColor.rgb * (0.97 + 0.06 * noise31(vRest * 5.0)) + 0.004;
}
if (page == 2) {
  bool back = vRest.z < -0.015, leg = vInner > 0.01;
  float vinyl = 0.0;
  satin = leg ? 1.0 : 0.0;
  float size = leg ? uShorts.z : back ? uLabel.y : uLabel.w, flip = back ? -1.0 : 1.0;
  vec2 at = 0.5 + vec2(flip * (vRest.x - (leg ? uShorts.x : 0.0)), vRest.y - (leg ? uShorts.y : back ? uLabel.x : uLabel.z)) / size * vec2(back ? 1.0 : 2.0, 1.0);
  if (abs(at.x - 0.5) < 0.499 && abs(at.y - 0.5) < 0.499 && !(leg && back)) {
    vec2 grow = vec2(0.6667, 1.0), gx = vec2(flip, 1.0) * restX / size * grow, gy = vec2(flip, 1.0) * restY / size * grow;
    vec2 lt = at * vec2(back ? 0.6667 : 0.3333, 1.0) + vec2(back ? 0.0 : 0.6667, 0.0);
    vec2 ink = textureGrad(uLabelMap, lt, gx, gy).rg;
    #ifdef NEAR
    vec2 texel = vec2(1.0 / 576.0, 1.0 / 384.0);
    float cover = max(ink.r, ink.g);
    vec2 right = textureGrad(uLabelMap, lt + vec2(texel.x, 0.0), gx, gy).rg, above = textureGrad(uLabelMap, lt + vec2(0.0, texel.y), gx, gy).rg;
    labelSlope = vec2(cover - max(right.r, right.g), cover - max(above.r, above.g)) * vec2(flip, 1.0);
    #endif
    if (back) diffuseColor.rgb = mix(diffuseColor.rgb, uPrintEdge, ink.g);
    diffuseColor.rgb = mix(diffuseColor.rgb, (back ? uPrint : leg ? uShortsPrint : uChestPrint) * (0.55 + 0.45 * athleteAo), ink.r);
    vinyl = max(ink.r, ink.g);
  }
  athleteRough = mix(athleteRough * (leg ? 0.74 : 0.86), 0.36, vinyl);
  satin = max(satin, vinyl);
}
`;

/** Span of the slopes in the fold pictures. */
const FOLD_RANGE = 1.0;
const FOLD_DEPTH = 1.4;
const NORMAL_CODE = /* glsl */`
vec3 normal = normalize(vNormal);
float facing = isCloth ? (gl_FrontFacing || dot(normal, vViewPosition) > 0.0 ? 1.0 : -1.0) : (page == 3 || isHair) && dot(normal, vViewPosition) < 0.0 ? -1.0 : 1.0;
normal *= facing;
softNormal = normal;
vec3 T = normalize(vTan.xyz - softNormal * dot(softNormal, vTan.xyz));
vec3 Bt = cross(softNormal, T) * vTan.w * facing;
strand = normalize(vTan.xyz);
float wet = 0.0;
if (!isHair && !isEye) {
  vec2 n = (surf.rg * 2.0 - 1.0) * (isSkin ? mix(1.15, 1.45, limb) : 1.0);
  if (page == 2) {
    vec4 fa = textureGrad(uSurfaceMap, vec3(st, ${SURFACE.folds}.0), stx, sty) * 2.0 - 1.0, fb = textureGrad(uSurfaceMap, vec3(st, ${SURFACE.folds + 1}.0), stx, sty) * 2.0 - 1.0;
    if (vInner > 0.01) n *= smoothstep(0.03, 0.11, abs(vRest.x));
    n += (fa.xy * uFolds.x + fa.zw * uFolds.y + fb.xy * uFolds.z + fb.zw * uFolds.w) * ${(FOLD_RANGE * FOLD_DEPTH).toFixed(2)};
    float seed = uLife.w * 7.0, down = uLabel.z - vRest.y, side = abs(vRest.x), rear = smoothstep(0.02, -0.03, vRest.z);
    float blot = noise31(vRest * vec3(17.0, 11.0, 17.0) + seed) * 0.65 + noise31(vRest * vec3(52.0, 34.0, 52.0) + seed) * 0.35;
    float spine = smoothstep(0.11, 0.0, side) * smoothstep(0.30, -0.02, down), chest = smoothstep(0.15, 0.0, side) * smoothstep(0.16, -0.08, down);
    chest *= 0.7 + 0.5 * hash31(vec3(seed, 1.0, 4.0));
    spine *= 0.75 + 0.45 * hash31(vec3(seed, 2.0, 7.0));
    float pit = smoothstep(0.13, 0.19, side) * smoothstep(0.17, 0.0, down), waist = smoothstep(0.07, 0.0, abs(down - 0.33)) * 0.7;
    float soak = max(max(mix(chest, spine, rear), pit), waist) * (0.62 + 0.45 * uLife.z);
    float damp = smoothstep(0.38, 0.74, soak * 0.75 + (blot - 0.5) * 0.9 + 0.08) * (1.0 - 0.8 * smoothstep(0.25, 0.6, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))));
    float grime = smoothstep(0.52, 0.78, noise31(vRest * vec3(7.0, 9.0, 7.0) - seed) * 0.7 + blot * 0.3) * smoothstep(0.02, 0.4, down);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))) * vec3(0.80, 0.78, 0.76), 0.30 * grime);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.50, 0.44, 0.46), damp);
    athleteRough = mix(athleteRough, 0.42, damp * 0.6);
    n *= 1.0 + 0.35 * damp;
  }
  #ifdef NEAR
  float distanceFade = 1.0 - smoothstep(1.6, 5.0, vViewPosition.z);
  if (distanceFade > 0.0) {
    if (isSkin) {
      float k = page == 0 ? 7.0 : 16.0;
      vec4 pore = textureGrad(uSurfaceMap, vec3(st * k, ${SURFACE.detail}.0), stx * k, sty * k);
      n += (pore.rg * 2.0 - 1.0) * 0.32 * distanceFade * (1.0 - furry);
    } else if (isCloth) {
      vec4 weave = textureGrad(uSurfaceMap, vec3(st * 34.0, ${SURFACE.detail}.0), stx * 34.0, sty * 34.0);
      n += (vec2(weave.b, weave.a) * 2.0 - 1.0) * 0.45 * distanceFade;
    }
  }
  if (isSkin) {
    float patchy = noise31(vRest * 13.0 + uLife.w) * 0.6 + noise31(vRest * 41.0) * 0.4;
    wet = smoothstep(0.80 - uLife.z * 0.62, 1.05 - uLife.z * 0.36, patchy) * uLife.z * mix(0.65, 1.0, limb);
    if (distanceFade > 0.0) {
      vec2 cell = st * (page == 0 ? 95.0 : 150.0), id = floor(cell);
      vec2 h = vec2(hash31(vec3(id, 3.0)), hash31(vec3(id, 9.0)));
      vec2 d = fract(cell) - 0.3 - 0.4 * h;
      float r = 0.06 + 0.2 * hash31(vec3(id, 5.0));
      float bead = smoothstep(r, r * 0.35, length(d)) * step(0.76 - 0.35 * wet, h.x) * wet * distanceFade;
      n += d / r * bead * 1.1;
      wet = max(wet, bead);
    }
  }
  #else
  if (isSkin) wet = 0.42 * uLife.z;
  #endif
  normal = normalize(T * n.x + Bt * n.y + softNormal * sqrt(max(0.05, 1.0 - dot(n, n))));
  #ifdef NEAR
  if (page == 2) {
    vec3 side = normalize(cross(normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), softNormal) + 1e-4);
    normal = normalize(normal + (side * labelSlope.x + cross(softNormal, side) * labelSlope.y) * 0.8);
  }
  #endif
}
vec3 nonPerturbedNormal = softNormal;
float roughnessFactor = athleteRough;
scatter = vec3(0.0); gleam = isSkin ? 1.0 - 0.85 * furry : isEye ? 0.0 : kind == 5 ? 0.25 : 1.0; lobe2 = 1.0; lobeMix = 0.0;
if (isSkin) {
  roughnessFactor = mix(athleteRough * 0.84, 0.28, wet * 0.8);
  diffuseColor.rgb *= (1.0 - 0.10 * wet) * mix(vec3(1.55, 1.42, 1.34), vec3(1.0), max(furry, smoothstep(0.10, 0.42, diffuseColor.g)));
  roughnessFactor = mix(roughnessFactor, 0.55, furry);
  scatter = vec3(0.30, 0.13, 0.08) * (1.0 - 0.6 * furry);
  lobe2 = 0.24; lobeMix = (0.15 + 0.40 * wet) * (1.0 - furry);
} else if (isCloth) { scatter = vec3(0.10); diffuseFuzz = min(diffuseColor.rgb * 1.3 + 0.03, vec3(0.6)); }
else if (isEye) {
  scatter = vec3(0.3, 0.2, 0.17);
  athleteAo = 0.25 + 0.75 * lidShade;
  diffuseColor.rgb *= 0.22 + 0.78 * lidShade;
} else if (kind == 5) {
  roughnessFactor = max(roughnessFactor, 0.4);
  athleteAo *= 0.45;
  if (st.x < 0.4) diffuseColor.rgb *= 0.55;
}
float metalnessFactor = 0.0;
`;

const LIGHT_FUNCTION = /* glsl */`
/** Fuzz on a knit: the light that fibres standing off the surface throw back at a glancing angle. */
vec3 fuzz() { return mix(vec3(0.05), diffuseFuzz, 0.8) * (1.0 - 0.8 * satin); }
float fuzzD(float nh) { float inv = 1.0 / FUZZ_ROUGH; return (2.0 + inv) * pow(max(1.0 - nh * nh, 0.0078), inv * 0.5) / (2.0 * PI); }
float fuzzAll(float nv) { float k = 1.0 - nv; return 0.10 + 0.55 * k * k * k; }
float pow5(float x) { float y = x * x; return y * y * x; }
float ggx(float rough, float nh, float nl, float nv) { float a = pow2(rough); return D_GGX(a, nh) * V_GGX_SmithCorrelated(a, nl, nv); }
void RE_Direct_Athlete(const in IncidentLight light, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 Nc, const in PhysicalMaterial material, inout ReflectedLight o) {
  vec3 L = light.direction, H = normalize(L + V);
  float nl = dot(N, L), ns = saturate(nl), nv = saturate(dot(N, V)) + 1e-4, nh = saturate(dot(N, H)), vh = saturate(dot(V, H));
  if (isHair) {
    float shift = (strandShade - 0.5) * 0.24, sl = dot(strand, L), sv = dot(strand, V);
    float across = saturate((nl + 0.35) / 1.35), cosHalf = sqrt(max(0.0, 0.5 + 0.5 * (dot(L, V) - sl * sv) / max(1e-3, sqrt((1.0 - sl * sl) * (1.0 - sv * sv)))));
    vec3 along = vec3(sl + sv) - vec3(-0.10, 0.05, 0.20) + shift, wide = vec3(0.16, 0.11, 0.30);
    vec3 m = exp(-0.5 * along * along / (wide * wide)) / (wide * 2.5066);
    float f = 0.046 + 0.954 * pow5(1.0 - sqrt(max(0.0, 0.5 + 0.5 * dot(L, V))));
    vec3 tint = sqrt(max(material.diffuseContribution, vec3(1e-4)));
    vec3 once = vec3(m.x * 0.25 * cosHalf * f), through = tint * m.y * exp(-3.65 * (1.0 + dot(L, V)) * 1.4) * 0.5, twice = material.diffuseContribution * m.z * exp(17.0 * (cosHalf - 1.0)) * 0.6;
    o.directDiffuse += light.color * across * BRDF_Lambert(material.diffuseContribution);
    o.directSpecular += light.color * across * athleteAo * (0.3 + 0.7 * strandShade) * (once + through + twice);
    return;
  }
  vec3 f0 = vec3(isSkin ? 0.028 : isCloth ? 0.04 + 0.015 * satin : 0.04), F = F_Schlick(f0, 1.0, vh);
  vec3 bent = isSkin ? mix(vec3(nl), vec3(dot(softNormal, L)), vec3(0.66, 0.32, 0.18)) : vec3(nl);
  vec3 lit = saturate((bent + scatter) / ((1.0 + scatter) * (1.0 + scatter)));
  vec3 under = light.color * lit * (1.0 - F) * BRDF_Lambert(material.diffuseContribution);
  float spec = ggx(material.roughness, nh, ns, nv);
  #ifdef NEAR
  if (lobeMix > 0.0) spec = mix(spec, ggx(lobe2, nh, ns, nv), lobeMix);
  #endif
  vec3 over = light.color * ns * spec * F * mix(1.0, athleteAo, 0.7) * gleam;
  if (isCloth) {
    vec3 sheen = fuzz();
    float taken = 1.0 - max(sheen.r, max(sheen.g, sheen.b)) * max(fuzzAll(nv), fuzzAll(ns));
    under *= taken;
    over = over * taken + light.color * ns * sheen * fuzzD(nh) / (4.0 * (ns + nv - ns * nv) + 1e-4) * athleteAo;
  }
  o.directDiffuse += under;
  o.directSpecular += over;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Athlete
`;

const AO_CODE = /* glsl */`
{
  float dotNV = saturate(dot(geometryNormal, geometryViewDir));
  vec3 around = reflectedLight.indirectDiffuse / max(material.diffuseContribution, vec3(1e-3));
  reflectedLight.indirectDiffuse *= isSkin ? pow(vec3(athleteAo), vec3(0.85, 1.05, 1.12)) : vec3(athleteAo);
  reflectedLight.indirectSpecular *= computeSpecularOcclusion(dotNV, athleteAo, material.roughness) * (isHair ? 0.4 * strandShade : gleam);
  if (isCloth) {
    vec3 sheen = fuzz();
    float all = fuzzAll(dotNV), taken = 1.0 - max(sheen.r, max(sheen.g, sheen.b)) * all;
    reflectedLight.indirectDiffuse *= taken;
    reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * taken + around * sheen * all * athleteAo;
  }
  reflectedLight.directDiffuse *= mix(1.0, athleteAo, isSkin && vKind.y < 0.5 ? 0.9 : 0.45);
  float down = 0.5 - 0.5 * inverseTransformDirection(geometryNormal, viewMatrix).y;
  reflectedLight.indirectDiffuse += material.diffuseContribution * athleteAo * RECIPROCAL_PI * (uBounce * (isSkin && vKind.y < 0.5 ? 0.55 : 1.0) * down * (0.35 + 0.65 * down) * (1.5 - 0.35 * min(vWorld.y, 2.0)) + uFill * dotNV);
}
`;

const FINISH_CODE = /* glsl */`
float nvSoft = saturate(dot(normalize(mix(softNormal, normal, 0.45)), geometryViewDir));
float edge = 1.0 - nvSoft;
vec3 rimN = normalize(mix(softNormal, normal, 0.6));
float rimShape = (1.0 - (isCloth ? 0.0 : vInner)) * smoothstep(isCloth ? 0.62 : 0.42, 0.97, edge) * mix(0.35, 1.0, athleteAo);
if (isSkin && page == 0 && dot(vNormal, vViewPosition) < 0.0 && abs(vRest.x) < 0.018 && abs(vRest.y - uSocket.x + 0.042) < 0.009) { rimShape = 0.0; outgoingLight *= 0.2; }
if (isSkin && page == 0) rimShape *= smoothstep(0.25, 0.70, athleteAo);
if (page == 2) rimShape *= vRest.y < uShorts.y + uShorts.z ? smoothstep(0.03, 0.08, abs(vRest.x)) : 1.0;
if (page == 2 && !gl_FrontFacing && dot(vNormal, vViewPosition) < 0.0) { rimShape = 0.0; outgoingLight *= 0.3; }
float gloss = isSkin ? 0.54 - 0.44 * furry : isCloth ? 0.24 : isHair ? 0.03 * strandShade : isEye || kind == 5 ? 0.0 : 0.24;
outgoingLight *= 1.0 + 0.22 * uLead;
vec3 rim = (isCloth ? mix(vec3(0.35), min(diffuseColor.rgb * 2.2, vec3(1.0)), 0.6) : vec3(1.0)) * rimShape * gloss * uRimStrength * (1.0 + 1.5 * uLead) * (uRimA * smoothstep(0.05, 0.75, dot(rimN, uRimDirA)) + uRimB * smoothstep(0.05, 0.75, dot(rimN, uRimDirB)));
outgoingLight += rim * (isSkin ? mix(vec3(1.0), vec3(1.15, 0.92, 0.8), 0.6) : vec3(1.0));
if (isEye) {
  vec3 half_ = normalize(vec3(-0.34, 0.46, 1.0) + geometryViewDir);
  vec2 lamp = vec2(dot(half_, T) * eyeSide, dot(half_, Bt)) / 1.7;
  lamp *= min(1.0, 0.20 / max(length(lamp), 1e-3));
  lamp.y = min(lamp.y, uSlit.y - sin(uGaze.y) - 0.13);
  vec2 off = irisAt - lamp;
  float lit = min(1.0, 0.15 + 4.0 * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)));
  outgoingLight *= 1.0 + 0.7 * irisIn * smoothstep(0.10, -0.25, dot(irisAt, normalize(lamp + 1e-4)));
  outgoingLight += irisIn * smoothstep(0.0, 0.10, uSlit.y - eyeAt.y) * lit * vec3(1.05, 1.02, 0.98) * exp(-dot(off, off) / 0.0030);
}
float inner = max(uEnergy.y, uEnergy.z), power = max(uEnergy.x * 0.5, max(uEnergy.y, uEnergy.z * 0.85));
if (power > 0.003) {
  float climb = vWorld.y * 5.0 - uLife.y * 3.4;
  float flame = noise31(vec3(vWorld.x * 9.0, climb, vWorld.z * 9.0));
  #ifdef NEAR
  flame = flame * 0.62 + noise31(vec3(vWorld.x * 21.0, climb * 2.3, vWorld.z * 21.0)) * 0.38;
  #endif
  float lick = isEye ? 0.0 : smoothstep(0.92 - 0.40 * power, 1.16 - 0.26 * power, edge + (flame - 0.5) * 0.7);
  outgoingLight *= 1.0 - 0.45 * lick * power;
  outgoingLight += (uEnergyColor * 1.15 * lick + uEnergyCore * 0.85 * pow3(lick)) * power;
  outgoingLight += uEnergyColor * (0.05 * power * (0.3 + edge));
  if (isSkin) {
    float pulse = fract(vRest.y * 1.5 + abs(vRest.x) * 1.7 - uLife.y * 1.35);
    float surge = 0.35 + 0.8 * exp(-7.0 * pulse) + 0.35 * exp(-16.0 * (1.0 - pulse));
    float vein = abs(noise31(vRest * vec3(17.0, 9.0, 17.0) + 3.0) - 0.5) + 0.5 * abs(noise31(vRest * vec3(38.0, 21.0, 38.0)) - 0.5);
    float on = smoothstep(0.12, 0.75, inner) * (1.0 - furry), halo = smoothstep(0.13, 0.0, vein), core = smoothstep(0.040, 0.012, vein);
    outgoingLight *= 1.0 - 0.35 * halo * on;
    outgoingLight += (uEnergyColor * 0.55 * halo * halo + uEnergyCore * 1.5 * core) * surge * on;
  } else if (isHair) {
    float root = 1.0 - smoothstep(0.06, 0.72 + 0.12 * sin(uLife.y * 9.0 + vRest.x * 60.0), vInner), on = smoothstep(0.1, 0.9, inner) * step(vInner, 0.99);
    outgoingLight += (uEnergyColor * (0.10 + 1.5 * root) + uEnergyCore * 0.9 * root * root * root) * (0.25 + 1.3 * strandShade) * on;
  } else if (page == 2) outgoingLight += uEnergyColor * athleteMask * (0.8 + 0.4 * uEnergy.w) * inner;
  if (isEye) {
    float r = length(irisAt), ring = smoothstep(0.45, 0.36, r) * smoothstep(0.10, 0.24, r);
    outgoingLight += (uEnergyColor * 1.1 + uEnergyCore * 1.6) * ring * max(uEnergy.y, uEnergy.z * 0.7) + uEnergyColor * 0.35 * inner;
  }
}
outgoingLight = mix(outgoingLight, uFlash.rgb * (0.35 + 1.1 * edge), uFlash.w);
outgoingLight = mix(outgoingLight, uFlashAll.rgb * (0.35 + 1.1 * edge), uFlashAll.w);
if (uInk > 0.0) {
  float lum = dot(reflectedLight.directDiffuse + reflectedLight.directSpecular, vec3(0.3, 0.55, 0.15));
  float cut = max(step(0.62, edge) * step(0.05, max(dot(rimN, uRimDirA), dot(rimN, uRimDirB))), step(0.55, lum));
  outgoingLight = mix(outgoingLight, mix(uInkColor, uPaperColor, cut), uInk);
}
#include <opaque_fragment>
`;

function swap(source: string, pairs: readonly (readonly [string, string])[]): string {
  for (const [from, to] of pairs) {
    if (!source.includes(from)) throw new Error(`shader chunk missing: ${from}`);
    source = source.replace(from, () => to);
  }
  return source;
}

/** `fine` adds pores, weave, sweat beads and the second highlight for athletes near the camera. `solid` cuts hair out hard, for targets without multisampling. */
export function athleteMaterial(uniforms: AthleteUniforms, fine: boolean, solid = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, metalness: 0, alphaToCoverage: !solid });
  m.defines = { ...m.defines, ...(fine && { NEAR: '' }), ...(solid && { SOLID: '' }) };
  m.shadowSide = THREE.FrontSide;
  m.customProgramCacheKey = () => `athlete-${fine ? 1 : 0}-${solid ? 1 : 0}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, athleteGlobals);
    s.vertexShader = swap(s.vertexShader, [
      ['#include <common>', `#include <common>\n${VERTEX_DECL}`],
      ['#include <beginnormal_vertex>', VERTEX_BODY],
      ['#include <project_vertex>', `#include <project_vertex>
${TUCKED}`],
      ['#include <begin_vertex>', 'vec3 transformed = athleteP;'],
    ]);
    s.fragmentShader = swap(s.fragmentShader, [
      ['#include <common>', `#include <common>\n${FRAGMENT_DECL}`],
      ['#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LIGHT_FUNCTION}`],
      ['#include <map_fragment>', SURFACE_CODE],
      ['#include <roughnessmap_fragment>', ''],
      ['#include <metalnessmap_fragment>', ''],
      ['#include <normal_fragment_begin>', NORMAL_CODE],
      ['#include <normal_fragment_maps>', ''],
      ['#include <aomap_fragment>', AO_CODE],
      ['#include <opaque_fragment>', FINISH_CODE],
    ]);
  };
  return m;
}

export function athleteDepthMaterial(uniforms: AthleteUniforms): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  m.customProgramCacheKey = () => 'athlete-depth';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = swap(s.vertexShader, [
      ['#include <common>', `#include <common>\n${SKIN_DECL}`],
      ['#include <begin_vertex>', 'vec3 transformed = athletePosition(athleteRest());'],
    ]);
  };
  return m;
}
