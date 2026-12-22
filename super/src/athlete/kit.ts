import * as THREE from 'three';
import type { Quality } from '../contract.ts';

export interface LodInfo {
  vertices: number;
  triangles: number;
  morphVertices: number;
  vertexOffset: number;
  indexOffset: number;
  morphOffset: number;
}
export interface BuildInfo {
  name: string;
  height: number;
  rest: number[];
  /** Back centre and size, then chest centre and size, metres in rest space. */
  label: [number, number, number, number];
  eyes: [number[], number[]];
  tint: [number, number, number];
  hair: [number, number, number];
  /** Resting eyelids, negative is wider open. */
  lids: number;
  lods: [LodInfo, LodInfo];
}
export interface Manifest {
  version: number;
  bones: string[];
  expressions: string[];
  glyphs: { chars: string; advance: number[]; columns: number; cell: [number, number] };
  builds: BuildInfo[];
}

export interface Lod {
  geometry: THREE.BufferGeometry;
  morphs: THREE.DataTexture;
  morphCount: number;
  triangles: number;
}
export interface Build {
  info: BuildInfo;
  rest: Float32Array;
  lods: readonly [Lod, Lod];
}
export interface AthleteKit {
  readonly quality: Quality;
  readonly builds: readonly Build[];
  readonly color: THREE.DataArrayTexture;
  readonly surface: THREE.DataArrayTexture;
  readonly glyphs: ImageBitmap;
  readonly manifest: Manifest;
  dispose(): void;
}

export const POSITION_RANGE = 2.2;
export const MORPH_RANGE = 0.12;
export const MORPH_WIDTH = 256;
export const SURFACE = { head: 0, body: 5, kit: 10, gear: 11, detail: 12 } as const;
export const COLOR = { head: 0, body: 5, kit: 6, gear: 8, hair: 9 } as const;

const HEADS = ['raider', 'raider2', 'corner', 'cover', 'tall'];
const COLOR_LAYERS = [
  ...HEADS.map((b) => [`head_${b}_c`, `head_${b}_m`]), ['body_c', 'body_raider_m'], ['kit_ember_c', 'kit_m'], ['kit_volt_c', 'kit_m'], ['gear_c', 'gear_m'], ['hair_c', 'hair_m'],
];
const SURFACE_LAYERS = [
  ...HEADS.map((b) => [`head_${b}_n`, `head_${b}_m`]), ...HEADS.map((b) => [`body_${b}_n`, `body_${b}_m`]), ['kit_n', 'kit_m'], ['gear_n', 'gear_m'], ['detail_n', 'detail_m'],
];

/** Stacks pictures into one array texture: rgb from the first of each pair, alpha from one channel of the second. */
function stack(size: number, layers: readonly string[][], images: ReadonlyMap<string, ImageBitmap>, channel: (layer: number) => number, srgb: boolean): THREE.DataArrayTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(1, 0, 0, -1, 0, size);
  const read = (name: string): Uint8ClampedArray => {
    g.drawImage(images.get(name)!, 0, 0, size, size);
    return g.getImageData(0, 0, size, size).data;
  };
  const data = new Uint8Array(size * size * 4 * layers.length);
  layers.forEach(([rgb, extra], i) => {
    const o = i * size * size * 4, c = channel(i);
    data.set(read(rgb), o);
    const mask = read(extra);
    for (let k = 0; k < mask.length; k += 4) data[o + k + 3] = mask[k + c];
  });
  const t = new THREE.DataArrayTexture(data, size, size, layers.length);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  t.onUpdate = () => { (t.image as { data: Uint8Array | null }).data = null; };
  return t;
}

export function readLod(bin: ArrayBuffer, l: LodInfo, expressions: number): Lod {
  const n = l.vertices, g = new THREE.BufferGeometry();
  let at = l.vertexOffset;
  const add = (name: string, a: THREE.TypedArray, size: number, normalized: boolean): void => {
    g.setAttribute(name, new THREE.BufferAttribute(a, size, normalized));
    at += a.byteLength;
  };
  add('position', new Int16Array(bin, at, n * 4), 4, true);
  add('normal', new Int8Array(bin, at, n * 4), 4, true);
  add('aTangent', new Int8Array(bin, at, n * 4), 4, true);
  add('uv', new Uint16Array(bin, at, n * 2), 2, true);
  add('aJoint', new Uint8Array(bin, at, n * 4), 4, false);
  add('aWeight', new Uint8Array(bin, at, n * 4), 4, true);
  add('aKind', new Uint8Array(bin, at, n * 4), 4, false);
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, l.indexOffset, l.triangles * 3), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
  const count = l.morphVertices * expressions, height = Math.ceil(count / MORPH_WIDTH);
  const from = new Int16Array(bin, l.morphOffset, count * 3), to = new Int16Array(MORPH_WIDTH * height * 4);
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) to[i * 4 + k] = from[i * 3 + k];
  const morphs = new THREE.DataTexture(to, MORPH_WIDTH, height, THREE.RGBAIntegerFormat, THREE.ShortType);
  morphs.internalFormat = 'RGBA16I';
  morphs.needsUpdate = true;
  return { geometry: g, morphs, morphCount: l.morphVertices, triangles: l.triangles };
}

export async function loadAthletes(baseUrl: string, quality: Quality): Promise<AthleteKit> {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const get = async (name: string): Promise<Response> => {
    const r = await fetch(base + name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };
  const names = [...new Set([...COLOR_LAYERS, ...SURFACE_LAYERS].flat()), 'glyphs'];
  const images = new Map<string, ImageBitmap>();
  const picture = async (n: string): Promise<void> => {
    images.set(n, await createImageBitmap(await (await get(`${n}.webp`)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  };
  const [manifest, bin] = await Promise.all([
    get('athletes.json').then((r) => r.json() as Promise<Manifest>), get('athletes.bin').then((r) => r.arrayBuffer()), ...names.map(picture),
  ]);
  const color = stack(quality === 'low' ? 512 : 1024, COLOR_LAYERS, images, () => 0, true);
  const surface = stack(quality === 'high' ? 1024 : 512, SURFACE_LAYERS, images, (i) => (i === SURFACE.detail ? 0 : 1), false);
  const glyphs = images.get('glyphs')!;
  for (const [n, i] of images) if (n !== 'glyphs') i.close();
  const builds = manifest.builds.map((info): Build => ({
    info, rest: new Float32Array(info.rest), lods: [readLod(bin, info.lods[0], manifest.expressions.length), readLod(bin, info.lods[1], manifest.expressions.length)],
  }));
  return {
    quality, manifest, builds, color, surface, glyphs,
    dispose() {
      color.dispose();
      surface.dispose();
      glyphs.close();
      for (const b of builds) for (const l of b.lods) { l.geometry.dispose(); l.morphs.dispose(); }
    },
  };
}
