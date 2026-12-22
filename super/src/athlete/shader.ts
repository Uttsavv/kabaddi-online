import * as THREE from 'three';
import { COLOR, MORPH_RANGE, MORPH_WIDTH, POSITION_RANGE, SURFACE } from './kit.ts';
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
};

const TEAM = [
  { accent: [0.95, 0.17, 0.012], energy: [1.0, 0.27, 0.025], print: [0.93, 0.9, 0.84], edge: [0.008, 0.006, 0.006] },
  { accent: [0.0, 0.42, 0.78], energy: [0.05, 0.6, 1.0], print: [0.92, 0.95, 1.0], edge: [0.004, 0.012, 0.05] },
] as const;

export interface AthleteUniforms {
  uBones: THREE.IUniform<Float32Array>;
  uMorphs: THREE.IUniform<THREE.DataTexture | null>;
  uMorphCount: THREE.IUniform<number>;
  uFace: THREE.IUniform<Float32Array>;
  uHairSway: THREE.IUniform<THREE.Vector3>;
  uHemSway: THREE.IUniform<THREE.Vector3>;
  uTailSway: THREE.IUniform<THREE.Vector3>;
  /** Speed, private clock, sweat, seed. */
  uLife: THREE.IUniform<THREE.Vector4>;
  uGaze: THREE.IUniform<THREE.Vector2>;
  /** Aura, awakened, charge, glow pulse. */
  uEnergy: THREE.IUniform<THREE.Vector4>;
  uEnergyColor: THREE.IUniform<THREE.Color>;
  uFlash: THREE.IUniform<THREE.Vector4>;
  uColorMap: THREE.IUniform<THREE.DataArrayTexture>;
  uSurfaceMap: THREE.IUniform<THREE.DataArrayTexture>;
  uLabelMap: THREE.IUniform<THREE.Texture>;
  uLabel: THREE.IUniform<THREE.Vector4>;
  uBuild: THREE.IUniform<number>;
  uTeam: THREE.IUniform<number>;
  uSkinTint: THREE.IUniform<THREE.Color>;
  uHairColor: THREE.IUniform<THREE.Color>;
  uAccent: THREE.IUniform<THREE.Color>;
  uPrint: THREE.IUniform<THREE.Color>;
  uPrintEdge: THREE.IUniform<THREE.Color>;
}

export function athleteUniforms(color: THREE.DataArrayTexture, surface: THREE.DataArrayTexture, label: THREE.Texture, build: number, team: 0 | 1, tint: readonly number[], hair: readonly number[], frame: readonly number[]): AthleteUniforms {
  const rgb = (c: readonly number[]): THREE.Color => new THREE.Color(c[0], c[1], c[2]);
  const t = TEAM[team];
  return {
    uBones: u(new Float32Array(PALETTE * 12)), uMorphs: u(null), uMorphCount: u(0), uFace: u(new Float32Array(5)),
    uHairSway: u(new THREE.Vector3()), uHemSway: u(new THREE.Vector3()), uTailSway: u(new THREE.Vector3()),
    uLife: u(new THREE.Vector4()), uGaze: u(new THREE.Vector2()), uEnergy: u(new THREE.Vector4()), uEnergyColor: u(rgb(t.energy)), uFlash: u(new THREE.Vector4(1, 1, 1, 0)),
    uColorMap: u(color), uSurfaceMap: u(surface), uLabelMap: u(label), uLabel: u(new THREE.Vector4().fromArray(frame)),
    uBuild: u(build), uTeam: u(team), uSkinTint: u(rgb(tint)), uHairColor: u(rgb(hair)), uAccent: u(rgb(t.accent)), uPrint: u(rgb(t.print)), uPrintEdge: u(rgb(t.edge)),
  };
}

const SKIN_DECL = /* glsl */`
attribute vec4 aTangent, aJoint, aWeight, aKind;
uniform highp vec4 uBones[${PALETTE * 3}];
uniform highp isampler2D uMorphs;
uniform int uMorphCount;
uniform float uFace[5];
uniform vec3 uHairSway, uHemSway, uTailSway;
uniform vec4 uLife;
vec4 boneX, boneY, boneZ;
vec3 turn(vec3 v) { return vec3(dot(boneX.xyz, v), dot(boneY.xyz, v), dot(boneZ.xyz, v)); }
vec3 athleteRest() {
  vec3 p = position * ${POSITION_RANGE.toFixed(4)};
  if (gl_VertexID < uMorphCount) {
    for (int i = 0; i < 5; i++) {
      if (abs(uFace[i]) < 0.004) continue;
      int k = i * uMorphCount + gl_VertexID;
      p += vec3(texelFetch(uMorphs, ivec2(k % ${MORPH_WIDTH}, k / ${MORPH_WIDTH}), 0).xyz) * (uFace[i] * ${(MORPH_RANGE / 32767).toExponential(8)});
    }
  }
  return p;
}
vec3 athletePosition(vec3 rest) {
  ivec4 j = ivec4(aJoint + 0.5) * 3;
  boneX = uBones[j.x] * aWeight.x + uBones[j.y] * aWeight.y + uBones[j.z] * aWeight.z + uBones[j.w] * aWeight.w;
  boneY = uBones[j.x + 1] * aWeight.x + uBones[j.y + 1] * aWeight.y + uBones[j.z + 1] * aWeight.z + uBones[j.w + 1] * aWeight.w;
  boneZ = uBones[j.x + 2] * aWeight.x + uBones[j.y + 2] * aWeight.y + uBones[j.z + 2] * aWeight.z + uBones[j.w + 2] * aWeight.w;
  vec4 r = vec4(rest, 1.0);
  vec3 p = vec3(dot(boneX, r), dot(boneY, r), dot(boneZ, r));
  float flex = aKind.z * 0.01;
  if (flex > 0.0) {
    if (aKind.x > 3.5) p += uHairSway * flex;
    else if (aKind.x > 1.5) {
      float t = max(flex - 0.35, 0.0) / 1.9;
      p += uTailSway * (0.3 * t) + turn(vec3(1.0, 0.0, 0.0)) * (sin(uLife.y * 11.0 - t * 6.5 + sign(rest.x) * 1.3) * 0.045 * t * min(1.0, 0.25 + uLife.x * 0.3));
    } else {
      float a = atan(rest.x, rest.z);
      p += uHemSway * flex + turn(normal) * (flex * min(uLife.x, 6.0) * 0.0032 * (sin(uLife.y * 17.0 + a * 3.0 + rest.y * 24.0) + 0.6));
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
vec3 objectNormal = normalize(turn(normal));
vKind = aKind;
vInner = aKind.w / 255.0;
vSt = uv;
vRest = athleteR;
vWorld = athleteP;
vTan = vec4(normalize((viewMatrix * vec4(turn(aTangent.xyz), 0.0)).xyz), aTangent.w);
`;

const FRAGMENT_DECL = /* glsl */`
uniform highp sampler2DArray uColorMap, uSurfaceMap;
uniform sampler2D uLabelMap;
uniform vec4 uLabel, uLife, uEnergy, uFlash, uFlashAll;
uniform vec2 uGaze;
uniform float uBuild, uTeam, uInk, uRimStrength;
uniform vec3 uSkinTint, uHairColor, uAccent, uPrint, uPrintEdge, uEnergyColor, uInkColor, uPaperColor, uRimDirA, uRimDirB, uRimA, uRimB;
flat varying vec4 vKind;
varying float vInner;
varying vec2 vSt;
varying vec3 vRest;
varying vec3 vWorld;
varying vec4 vTan;
float furry;
bool isSkin, isCloth, isHair, isEye;
float athleteAo, athleteMask, athleteRough, lobe2, lobeMix, wrapAmount;
vec3 softNormal, strand, scatter;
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
vec2 st = vSt;
vec2 eyeAt = vec2(0.0);
if (isEye) {
  eyeAt = (vSt - vec2(0.1, 0.9)) / 0.092;
  vec2 e = eyeAt - sin(uGaze);
  st = vec2(0.1, 0.9) + e * min(1.0, 1.05 / max(length(e), 1e-3)) * 0.092;
}
float colorLayer = page == 0 ? uBuild : page == 1 ? ${COLOR.body}.0 : page == 2 ? ${COLOR.kit}.0 + uTeam : page == 3 ? ${COLOR.gear}.0 : ${COLOR.hair}.0;
float surfaceLayer = page == 0 ? uBuild : page == 1 ? ${SURFACE.body}.0 + uBuild : page == 2 ? ${SURFACE.kit}.0 : ${SURFACE.gear}.0;
vec4 tex = texture(uColorMap, vec3(st, colorLayer));
vec4 surf = texture(uSurfaceMap, vec3(st, surfaceLayer));
athleteAo = tex.a * (1.0 - 0.75 * vInner); athleteMask = surf.a; athleteRough = surf.b;
if (isHair) {
  float lod = textureQueryLodless(vSt);
  if (tex.a * (1.0 + 0.3 * lod) < 0.42) discard;
  diffuseColor.rgb = tex.rgb * uHairColor * 2.6;
  athleteAo = 0.35 + 0.65 * smoothstep(0.0, 0.55, vSt.y); athleteMask = 0.0; athleteRough = 0.45;
  surf = vec4(0.5, 0.5, 0.45, 0.0);
} else diffuseColor.rgb = tex.rgb;
furry = isSkin && page == 0 ? smoothstep(0.075, 0.03, dot(tex.rgb, vec3(0.4, 0.4, 0.2))) : 0.0;
if (isSkin) diffuseColor.rgb *= mix(uSkinTint, vec3(1.0), furry);
if (page == 3 && !isEye) diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * (0.35 + 0.9 * dot(diffuseColor.rgb, vec3(0.333))), athleteMask);
if (page == 2) {
  bool back = vRest.z < -0.015;
  vec2 at = back ? vec2(0.5 - vRest.x / uLabel.y, 0.5 + (vRest.y - uLabel.x) / uLabel.y) : vec2(0.5 + vRest.x / uLabel.w, 0.5 + (vRest.y - uLabel.z) / uLabel.w);
  vec2 ink = vec2(0.0);
  vec2 lt = clamp(at, 0.0, 1.0) * vec2(back ? 0.6667 : 0.3333, 1.0) + vec2(back ? 0.0 : 0.6667, 0.0);
  ink = texture2D(uLabelMap, lt).rg * step(abs(at.x - 0.5), 0.499) * step(abs(at.y - 0.5), 0.499) * step(abs(vRest.x), 0.2);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPrintEdge, ink.g);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPrint * (0.55 + 0.45 * athleteAo), ink.r);
  athleteRough = mix(athleteRough, 0.48, max(ink.r, ink.g));
}
`;

const NORMAL_CODE = /* glsl */`
vec3 normal = normalize(vNormal);
float facing = isCloth ? (gl_FrontFacing ? 1.0 : -1.0) : page == 3 && dot(normal, vViewPosition) < 0.0 ? -1.0 : 1.0;
normal *= facing;
softNormal = normal;
vec3 T = normalize(vTan.xyz - softNormal * dot(softNormal, vTan.xyz));
vec3 Bt = cross(softNormal, T) * vTan.w * facing;
strand = normalize(vTan.xyz);
float distanceFade = 1.0 - smoothstep(1.6, 5.0, vViewPosition.z);
float wet = 0.0;
if (!isHair && !isEye) {
  vec2 n = (surf.rg * 2.0 - 1.0) * (isSkin ? (page == 0 ? 1.15 : 1.35) : 1.1);
  #ifdef FINE
  if (isSkin) {
    vec4 pore = texture(uSurfaceMap, vec3(st * (page == 0 ? 7.0 : 16.0), ${SURFACE.detail}.0));
    n += (pore.rg * 2.0 - 1.0) * 0.55 * distanceFade;
  } else if (isCloth) {
    vec4 weave = texture(uSurfaceMap, vec3(st * 34.0, ${SURFACE.detail}.0));
    n += (vec2(weave.b, weave.a) * 2.0 - 1.0) * 0.5 * distanceFade;
  }
  #endif
  if (isSkin) {
    float patchy = noise31(vRest * 13.0 + uLife.w) * 0.6 + noise31(vRest * 41.0) * 0.4;
    wet = smoothstep(0.75 - uLife.z * 0.72, 1.0 - uLife.z * 0.42, patchy) * uLife.z;
    #ifdef FINE
    if (distanceFade > 0.0) {
      vec2 cell = st * (page == 0 ? 95.0 : 150.0), id = floor(cell);
      vec2 h = vec2(hash31(vec3(id, 3.0)), hash31(vec3(id, 9.0)));
      vec2 d = fract(cell) - 0.3 - 0.4 * h;
      float r = 0.06 + 0.2 * hash31(vec3(id, 5.0));
      float bead = smoothstep(r, r * 0.35, length(d)) * step(0.72 - 0.35 * wet, h.x) * wet * distanceFade;
      n += d / r * bead * 1.1;
      wet = max(wet, bead);
    }
    #endif
  }
  normal = normalize(T * n.x + Bt * n.y + softNormal * sqrt(max(0.05, 1.0 - dot(n, n))));
}
vec3 nonPerturbedNormal = softNormal;
float roughnessFactor = athleteRough;
wrapAmount = 0.0; scatter = vec3(0.0); lobe2 = 1.0; lobeMix = 0.0;
if (isSkin) {
  roughnessFactor = mix(athleteRough, 0.3, wet * 0.75);
  diffuseColor.rgb *= 1.0 - 0.12 * wet;
  roughnessFactor = mix(roughnessFactor, 0.5, furry);
  scatter = vec3(0.34, 0.14, 0.08) * (1.0 - 0.6 * furry);
  lobe2 = 0.3; lobeMix = (0.18 + 0.35 * wet) * (1.0 - furry);
} else if (isCloth) scatter = vec3(0.12);
else if (isEye) {
  scatter = vec3(0.3, 0.2, 0.17);
  float lidShade = smoothstep(0.62, 0.05, eyeAt.y) * smoothstep(1.15, 0.55, length(eyeAt * vec2(0.85, 1.0)));
  athleteAo = 0.28 + 0.72 * lidShade;
  diffuseColor.rgb *= 0.3 + 0.5 * lidShade;
} else if (kind == 5) {
  roughnessFactor = max(roughnessFactor, 0.4);
  athleteAo *= 0.45;
}
float metalnessFactor = 0.0;
`;

const LIGHT_FUNCTION = /* glsl */`
void RE_Direct_Athlete(const in IncidentLight light, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 Nc, const in PhysicalMaterial material, inout ReflectedLight o) {
  vec3 L = light.direction, H = normalize(L + V);
  if (isHair) {
    float wrap = saturate((dot(N, L) + 0.35) / 1.35);
    float th = dot(normalize(strand + N * 0.12), H), th2 = dot(normalize(strand - N * 0.16), H);
    float s1 = pow(max(0.0, 1.0 - th * th), 90.0), s2 = pow(max(0.0, 1.0 - th2 * th2), 22.0);
    float back = pow(saturate(dot(-V, L)), 3.0);
    o.directDiffuse += light.color * wrap * BRDF_Lambert(material.diffuseContribution);
    o.directSpecular += light.color * wrap * athleteAo * (vec3(0.055) * s1 + material.diffuseContribution * (1.1 * s2 + 0.9 * back));
    return;
  }
  float nl = dot(N, L);
  vec3 bent = vec3(nl);
  if (isSkin) bent = mix(bent, vec3(dot(softNormal, L)), vec3(0.62, 0.3, 0.16));
  vec3 lit = saturate((bent + scatter) / (1.0 + scatter));
  if (isSkin) lit *= lit * 0.25 + 0.75;
  o.directDiffuse += light.color * lit * BRDF_Lambert(material.diffuseContribution);
  float ns = saturate(nl), nv = saturate(dot(N, V)) + 1e-4, nh = saturate(dot(N, H)), vh = saturate(dot(V, H));
  float a = pow2(material.roughness);
  float spec = D_GGX(a, nh) * V_GGX_SmithCorrelated(a, ns, nv);
  if (lobeMix > 0.0) {
    float b = pow2(lobe2);
    spec = mix(spec, D_GGX(b, nh) * V_GGX_SmithCorrelated(b, ns, nv), lobeMix);
  }
  float occ = isSkin ? mix(1.0, athleteAo, 0.7) * (1.0 - 0.45 * furry) : 1.0;
  o.directSpecular += light.color * (ns * spec * occ) * F_Schlick(isSkin ? vec3(0.034) : material.specularColorBlended, 1.0, vh);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Athlete
`;

const AO_CODE = /* glsl */`
{
  float dotNV = saturate(dot(geometryNormal, geometryViewDir));
  reflectedLight.indirectDiffuse *= isSkin ? pow(vec3(athleteAo), vec3(0.85, 1.05, 1.12)) : vec3(athleteAo);
  reflectedLight.indirectSpecular *= computeSpecularOcclusion(dotNV, athleteAo, material.roughness) * (isHair ? 0.35 : isCloth ? 0.55 : 1.0 - 0.65 * furry);
  reflectedLight.directDiffuse *= mix(1.0, athleteAo, 0.45);
}
`;

const FINISH_CODE = /* glsl */`
float nvSoft = saturate(dot(normalize(mix(softNormal, normal, 0.45)), geometryViewDir));
float edge = 1.0 - nvSoft;
vec3 rimN = normalize(mix(softNormal, normal, 0.6));
float rimShape = (1.0 - vInner) * smoothstep(0.42, 0.95, edge) * mix(0.35, 1.0, athleteAo);
float gloss = isSkin ? 0.62 - 0.54 * furry : isCloth ? 0.2 : isHair ? 0.05 : isEye || kind == 5 ? 0.0 : 0.5;
vec3 rim = rimShape * gloss * uRimStrength * (uRimA * smoothstep(0.05, 0.75, dot(rimN, uRimDirA)) + uRimB * smoothstep(0.05, 0.75, dot(rimN, uRimDirB)));
outgoingLight += rim * (isSkin ? mix(vec3(1.0), vec3(1.15, 0.92, 0.8), 0.6) : vec3(1.0));
if (isEye) {
  vec2 glint = eyeAt - sin(uGaze) * 0.35 - vec2(-0.17, 0.2);
  outgoingLight += vec3(1.5, 1.45, 1.4) * smoothstep(0.13, 0.07, length(glint)) * athleteAo + vec3(0.25) * smoothstep(0.09, 0.03, length(eyeAt - sin(uGaze) * 0.35 - vec2(0.2, -0.2)));
}
float power = max(uEnergy.x * 0.55, max(uEnergy.y, uEnergy.z * 0.85));
if (power > 0.003) {
  vec3 hot = mix(uEnergyColor, vec3(1.0, 0.93, 0.82), 0.45);
  float climb = vWorld.y * 5.0 - uLife.y * 3.4;
  float flame = noise31(vec3(vWorld.x * 9.0, climb, vWorld.z * 9.0)) * 0.62 + noise31(vec3(vWorld.x * 21.0, climb * 2.3, vWorld.z * 21.0)) * 0.38;
  float lick = smoothstep(0.86 - 0.42 * power, 1.12 - 0.28 * power, edge + (flame - 0.5) * 0.75);
  outgoingLight += (uEnergyColor * 2.2 * lick + hot * 2.6 * pow3(lick)) * power;
  outgoingLight += uEnergyColor * (0.10 * power * (0.4 + edge));
  if (isSkin) {
    float flow = 0.55 + 0.45 * sin(vRest.y * 22.0 + abs(vRest.x) * 26.0 - uLife.y * 9.0);
    float vein = smoothstep(0.18, 0.8, athleteMask) * smoothstep(0.15, 0.8, max(uEnergy.y, uEnergy.z));
    outgoingLight += mix(uEnergyColor * 1.6, hot * 3.2, vein * flow) * vein * (0.35 + 0.65 * flow) * 1.3;
  } else if (page == 2) outgoingLight += uEnergyColor * athleteMask * (0.9 + 0.5 * uEnergy.w) * max(uEnergy.y, uEnergy.z);
  if (isEye) {
    float ring = smoothstep(0.5, 0.36, length(eyeAt - sin(uGaze))) * smoothstep(0.12, 0.24, length(eyeAt - sin(uGaze)));
    outgoingLight += mix(uEnergyColor, hot, 0.3) * ring * 5.0 * max(uEnergy.y, uEnergy.z * 0.7) * athleteAo;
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

const LODLESS = /* glsl */`
float textureQueryLodless(vec2 st) {
  vec2 dx = dFdx(st) * 1024.0, dy = dFdy(st) * 1024.0;
  return clamp(0.5 * log2(max(dot(dx, dx), dot(dy, dy))), 0.0, 5.0);
}
`;

function swap(source: string, pairs: readonly (readonly [string, string])[]): string {
  for (const [from, to] of pairs) {
    if (!source.includes(from)) throw new Error(`shader chunk missing: ${from}`);
    source = source.replace(from, () => to);
  }
  return source;
}

export function athleteMaterial(uniforms: AthleteUniforms, fine: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, metalness: 0 });
  if (fine) m.defines = { ...m.defines, FINE: '' };
  m.shadowSide = THREE.FrontSide;
  m.customProgramCacheKey = () => `athlete${fine ? 1 : 0}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, athleteGlobals);
    s.vertexShader = swap(s.vertexShader, [
      ['#include <common>', `#include <common>\n${VERTEX_DECL}`],
      ['#include <beginnormal_vertex>', VERTEX_BODY],
      ['#include <begin_vertex>', 'vec3 transformed = athleteP;'],
    ]);
    s.fragmentShader = swap(s.fragmentShader, [
      ['#include <common>', `#include <common>\n${LODLESS}${FRAGMENT_DECL}`],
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
