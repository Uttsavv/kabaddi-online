// Turns a material def into a three.js material for a quality tier. THREE is passed in so this file
// can be used by the game and by node tests alike. Colours and amounts are uniforms; only the
// features in programKey() change the shader, so equal features share one compiled program.
import { sanitize, resolve, programKey, defHash, gradientSteps, matcapPixels, GRADIENT_WIDTH } from './materials_model.js';

const CACHE_MAX = 64;
const mats = new Map(), texs = new Map();

const RIM_PARS = 'uniform vec3 kbRimColor;\nuniform float kbRimPower;\nuniform float kbRimIntensity;\n';
const RIM_FRAG = `
  { float kbRim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), kbRimPower);
    outgoingLight += kbRimColor * kbRim * kbRimIntensity; }
  #include <opaque_fragment>`;
const SPEC_PARS = 'uniform float kbSpecEdge;\nuniform float kbSpecIntensity;\n';
// A hard-edged highlight band on top of the stock toon light; added to diffuse since the toon shader drops directSpecular.
const SPEC_FN = `#include <lights_toon_pars_fragment>
void RE_Direct_ToonSpec( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Toon( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float kbS = dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) );
  reflectedLight.directDiffuse += directLight.color * smoothstep( kbSpecEdge - 0.012, kbSpecEdge + 0.012, kbS ) * kbSpecIntensity;
}
#undef RE_Direct
#define RE_Direct RE_Direct_ToonSpec`;

function texture(key, make) { let t = texs.get(key); if (!t) { t = make(); texs.set(key, t); } return t; }

export function gradientTexture(THREE, steps, softness) {
  const s = Math.round(softness * 20) / 20;
  return texture(`g${steps}:${s}`, () => {
    const t = new THREE.DataTexture(gradientSteps(steps, s), GRADIENT_WIDTH, 1, THREE.RedFormat);
    t.minFilter = t.magFilter = s > 0 ? THREE.LinearFilter : THREE.NearestFilter;
    t.generateMipmaps = false; t.needsUpdate = true; return t;
  });
}

export function matcapTexture(THREE, roughness) {
  const r = Math.round(roughness * 10) / 10;
  return texture(`m${r}`, () => {
    const t = new THREE.DataTexture(matcapPixels(128, r), 128, 128, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
  });
}

function build(d, tier, THREE) {
  const r = resolve(d, tier);
  const color = new THREE.Color(d.color), base = { color, transparent: r.transparent, opacity: d.opacity };
  let m;
  if (d.model === 'toon') m = new THREE.MeshToonMaterial({ ...base, gradientMap: gradientTexture(THREE, d.toon.steps, d.toon.softness), emissive: d.emissive, emissiveIntensity: d.emissiveIntensity });
  else if (d.model === 'unlit') m = new THREE.MeshBasicMaterial({ ...base, color: color.clone().add(new THREE.Color(d.emissive).multiplyScalar(d.emissiveIntensity)) });
  else if (d.model === 'matcap') m = new THREE.MeshMatcapMaterial({ ...base, matcap: matcapTexture(THREE, d.roughness) });
  else {
    const o = { ...base, roughness: d.roughness, metalness: d.metalness, emissive: d.emissive, emissiveIntensity: d.emissiveIntensity };
    m = r.sheen ? new THREE.MeshPhysicalMaterial({ ...o, sheen: d.sheen.amount, sheenColor: d.sheen.color, sheenRoughness: 0.4 + d.roughness * 0.5 }) : new THREE.MeshStandardMaterial(o);
  }
  if (r.rim || r.spec) {
    const u = {
      kbRimColor: { value: new THREE.Color(d.rim.color) }, kbRimPower: { value: d.rim.power }, kbRimIntensity: { value: d.rim.intensity },
      kbSpecEdge: { value: 0.995 - d.specular.size * 0.12 }, kbSpecIntensity: { value: d.specular.intensity },
    };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      if (r.rim) sh.fragmentShader = RIM_PARS + sh.fragmentShader.replace('#include <opaque_fragment>', RIM_FRAG);
      if (r.spec) sh.fragmentShader = SPEC_PARS + sh.fragmentShader.replace('#include <lights_toon_pars_fragment>', SPEC_FN);
    };
    m.userData.kbUniforms = u;
  }
  const key = programKey(d, tier);
  m.customProgramCacheKey = () => key;
  m.name = d.name; m.userData.kbProgram = key;
  return m;
}

function remember(key, m) {
  mats.set(key, m);
  if (mats.size > CACHE_MAX) { const [k, old] = mats.entries().next().value; mats.delete(k); old.dispose(); }
  return m;
}

// Cached by def + tier: asking twice for the same settings returns the same material.
export function makeMaterial(def, tier, THREE) {
  const d = sanitize(def), key = defHash(d, tier);
  const hit = mats.get(key);
  if (hit) { mats.delete(key); mats.set(key, hit); return hit; }
  return remember(key, build(d, tier, THREE));
}

// Inverted-hull ink outline for toon materials; null when the def has none.
export function makeOutline(def, tier, THREE) {
  const d = sanitize(def);
  if (!resolve(d, tier).outline) return null;
  const key = 'outline:' + d.outline + ':' + d.color;
  const hit = mats.get(key); if (hit) return hit;
  const ink = new THREE.Color(d.color).multiplyScalar(0.18);
  const m = new THREE.MeshBasicMaterial({ color: ink, side: THREE.BackSide });
  const u = { kbOutline: { value: d.outline } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'uniform float kbOutline;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize( normal ) * kbOutline;');
  };
  m.customProgramCacheKey = () => 'kbm:outline';
  return remember(key, m);
}

export function clearMaterialCache() {
  for (const m of mats.values()) m.dispose();
  mats.clear();
}
