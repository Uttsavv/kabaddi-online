import * as THREE from 'three';
import { uniform } from './shared';

/** Rows of surface.webp. */
export const LAYER = { concrete: 0, plastic: 1, metal: 2, rubber: 3 } as const;
const LAYERS = Object.keys(LAYER).length;

/** One layer a material: normal x and y, roughness, and colour against its own mean (.5 is no change). */
export function layered(tex: THREE.Texture, size: number): THREE.DataArrayTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size * LAYERS;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(tex.image as HTMLImageElement, 0, 0, canvas.width, canvas.height);
  const from = g.getImageData(0, 0, canvas.width, canvas.height).data, to = new Uint8Array(size * size * LAYERS * 4);
  for (let y = 0, o = 0; y < canvas.height; y++)
    for (let x = 0; x < size; x++, o += 4) {
      const i = (y * canvas.width + x) * 4;
      to[o] = from[i]!; to[o + 1] = from[i + 1]!; to[o + 2] = from[i + 2]!; to[o + 3] = from[i + size * 4]!;
    }
  tex.dispose();
  const out = new THREE.DataArrayTexture(to, size, size, LAYERS);
  out.wrapS = out.wrapT = THREE.RepeatWrapping;
  out.magFilter = THREE.LinearFilter;
  out.minFilter = THREE.LinearMipmapLinearFilter;
  out.generateMipmaps = true;
  out.needsUpdate = true;
  return out;
}

export const SURFACE = /* glsl */ `
uniform highp sampler2DArray tSurface;
/** Leans a world normal by a scanned one and returns the scan, laid on whichever axis plane the face is closest to. */
vec4 scan(vec3 p, inout vec3 n, float layer, float metres, float depth) {
  vec3 a = abs(n);
  bool flat_ = a.y > max(a.x, a.z), side = a.x > a.z;
  vec4 s = texture(tSurface, vec3((flat_ ? p.xz : side ? p.zy : p.xy) / metres, layer));
  vec2 t = (s.rg * 2.0 - 1.0) * depth;
  n = normalize(n + (flat_ ? vec3(t.x, 0.0, t.y) : side ? vec3(0.0, t.y, t.x) : vec3(t, 0.0)));
  return s;
}`;

/** A physically based surface lit by the hall: light from the room map and the rigs, and nothing from the lights that follow the players. */
export function hallMaterial(tex: THREE.Texture, uniforms: Record<string, THREE.IUniform>, ends: string, parts: { vertexHead: string; vertex: string; head: string; surface: string; finish: string }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { tSurface: uniform(tex) });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${parts.vertexHead}`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;\n${parts.vertex}\nvAt = transformed;`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\nuniform float uTime, uExcite, uShow, uWordless;\n${ends}\n${SURFACE}\n${parts.head}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 1.0;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0, open = 1.0; vec3 bounce = vec3(0.0);')
      .replace('#include <normal_fragment_maps>', `vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);\n${parts.surface}\nnormal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`)
      .replace('#include <lights_fragment_begin>', /* glsl */ `
        vec3 geometryPosition = -vViewPosition, geometryNormal = normal, geometryViewDir = normalize(vViewPosition), geometryClearcoatNormal = vec3(0.0);
        material.dfg = texture2D(dfgLUT, vec2(material.roughness, saturate(dot(geometryNormal, geometryViewDir)))).rg;
        vec3 iblIrradiance = vec3(0.0), irradiance = vec3(0.0), radiance = bounce, clearcoatRadiance = vec3(0.0);
        #ifdef USE_ENVMAP
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * open;
        #endif
        for (int i = 0; i < 3; i++) {
          vec3 to = (i == 0 ? vec3(0.0, 11.0, 0.0) : vec3(i == 1 ? -12.0 : 12.0, 9.0, 0.0)) - vAt;
          vec3 l = (viewMatrix * vec4(normalize(to), 0.0)).xyz;
          vec3 c = i == 0 ? vec3(1.0, 0.94, 0.86) * 130.0 : (i == 1 ? WARM : COOL) * 200.0 * (0.55 + 0.9 * uExcite);
          reflectedLight.directSpecular += c / (40.0 + dot(to, to)) * open * saturate(dot(normal, l)) * BRDF_GGX(l, geometryViewDir, normal, material);
        }`)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <opaque_fragment>', parts.finish);
  };
  // three.js tells programs apart by the text of onBeforeCompile, which is the same for every surface made here.
  m.customProgramCacheKey = () => parts.surface;
  return m;
}
