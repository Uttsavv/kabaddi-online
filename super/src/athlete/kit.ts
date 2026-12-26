import * as THREE from 'three';
import type { Girth, Quality } from '../contract.ts';
import { BONES } from '../contract.ts';
import { J } from '../motion/db.ts';
import { measured } from '../motion/girth.ts';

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
  iris: [number, number, number];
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
  girth: Girth;
  lods: readonly [Lod, Lod];
}
export interface AthleteMaps {
  /** Heads and kits. */
  color: THREE.DataArrayTexture;
  /** Body skin and gear. */
  small: THREE.DataArrayTexture;
  surface: THREE.DataArrayTexture;
  hair: THREE.DataTexture;
  eye: THREE.Texture;
}
export interface AthleteKit {
  readonly quality: Quality;
  readonly builds: readonly Build[];
  readonly maps: AthleteMaps;
  readonly glyphs: ImageBitmap;
  readonly manifest: Manifest;
  dispose(): void;
}

export const POSITION_RANGE = 2.2;
export const MORPH_RANGE = 0.12;
export const MORPH_WIDTH = 256;
export const SURFACE = { head: 0, body: 5, kit: 10, gear: 11, detail: 12, folds: 13 } as const;
export const COLOR = { head: 0, kit: 5 } as const;

const HEADS = ['raider', 'raider2', 'corner', 'cover', 'tall'];
const COLOR_LAYERS = [...HEADS.map((b) => [`head_${b}_c`, `head_${b}_m`]), ['kit_ember_c', 'kit_m'], ['kit_volt_c', 'kit_m']];
const SMALL_LAYERS = [['body_c', 'body_raider_m'], ['gear_c', 'gear_m']];
const SURFACE_LAYERS = [
  ...HEADS.map((b) => [`head_${b}_n`, `head_${b}_m`]), ...HEADS.map((b) => [`body_${b}_n`, `body_${b}_m`]), ['kit_n', 'kit_m'], ['gear_n', 'gear_m'], ['detail_n', 'detail_m'],
  ['folds_a', 'folds_am'], ['folds_b', 'folds_bm'],
];
/** Edge length of each stack. Phones run the middle tier, where these come to about 47 MB with mipmaps. */
export const SIZES: Record<Quality, { color: number; small: number; surface: number; hair: number }> = {
  low: { color: 512, small: 256, surface: 256, hair: 512 }, medium: { color: 768, small: 512, surface: 448, hair: 1024 }, high: { color: 1024, small: 1024, surface: 1024, hair: 1024 },
};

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

/** Brightness on the left of the picture, coverage on the right. Coverage is topped up down the mip chain so far hair stays as full as near hair. */
function strands(size: number, image: ImageBitmap): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(1, 0, 0, -1, 0, size);
  g.drawImage(image, 0, 0, size * 2, size);
  const px = g.getImageData(0, 0, size * 2, size).data;
  let level = new Uint8Array(size * size * 2);
  for (let y = 0, o = 0; y < size; y++) for (let x = 0; x < size; x++, o += 2) {
    level[o] = px[(y * size * 2 + x) * 4];
    level[o + 1] = px[(y * size * 2 + x + size) * 4];
  }
  const mipmaps = [{ data: level, width: size, height: size }];
  for (let n = size >> 1; n >= 1; n >>= 1) {
    const next = new Uint8Array(n * n * 2), m = n * 2;
    for (let y = 0, o = 0; y < n; y++) for (let x = 0; x < n; x++, o += 2) {
      const i = (y * 2 * m + x * 2) * 2, j = i + m * 2;
      const a = level[i + 1], b = level[i + 3], c = level[j + 1], d = level[j + 3], w = a + b + c + d;
      next[o] = w ? (level[i] * a + level[i + 2] * b + level[j] * c + level[j + 2] * d) / w : (level[i] + level[i + 2] + level[j] + level[j + 2]) / 4;
      next[o + 1] = Math.min(255, w * 0.25 * (n > 32 ? 1.16 : 1));
    }
    mipmaps.push({ data: next, width: n, height: n });
    level = next;
  }
  const t = new THREE.DataTexture(mipmaps[0].data, size, size, THREE.RGFormat, THREE.UnsignedByteType);
  t.mipmaps = mipmaps;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function readLod(bin: ArrayBuffer, manifest: Manifest, build: number, level: 0 | 1): Lod {
  const l = manifest.builds[build].lods[level], expressions = manifest.expressions.length, n = l.vertices, g = new THREE.BufferGeometry();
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

/** The captured joint each bone of the skin goes with. */
export function carriers({ bones }: Manifest): number[] {
  const joints: Readonly<Record<string, number>> = J, helpers: Readonly<Record<string, string>> = { shoulderH: 'upperArm', elbowH: 'foreArm', hipH: 'thigh', kneeH: 'calf' };
  return bones.map((n) => joints[n.replace(/^(shoulder|elbow|hip|knee)H/, (h) => helpers[h]).replace(/^(upper|fore)Twist/, '$1Arm').replace(/^(thumb|index|fingers)\d/, 'hand').replace('Twist', '').replace('jaw', 'head')]);
}

/** How thick this man is in his kit, from the lighter of his two meshes. */
export function girthOf(manifest: Manifest, build: number, { geometry: g }: Lod): Girth {
  const { rest } = manifest.builds[build], position = g.getAttribute('position').array, joint = g.getAttribute('aJoint').array, weight = g.getAttribute('aWeight').array, kind = g.getAttribute('aKind').array;
  const by = carriers(manifest);
  return measured({
    corners: Array.from(g.index!.array).filter((_, i, all) => kind[all[i - (i % 3)] * 4] <= 2), at: (i, k) => (position[i * 4 + k] / 32767) * POSITION_RANGE,
    rest: (name) => { const o = BONES.findIndex(([n]) => n === name) * 3; return [rest[o], rest[o + 1], rest[o + 2]]; },
    joint(i) { let most = 0; for (let k = 1; k < 4; k++) if (weight[i * 4 + k] > weight[i * 4 + most]) most = k; return by[joint[i * 4 + most]]; },
  });
}

export async function loadAthletes(baseUrl: string, quality: Quality): Promise<AthleteKit> {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const get = async (name: string): Promise<Response> => {
    const r = await fetch(base + name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };
  const names = [...new Set([...COLOR_LAYERS, ...SMALL_LAYERS, ...SURFACE_LAYERS].flat()), 'hair', 'eye', 'glyphs'];
  const images = new Map<string, ImageBitmap>();
  const picture = async (n: string): Promise<void> => {
    images.set(n, await createImageBitmap(await (await get(`${n}.webp`)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  };
  const [manifest, bin] = await Promise.all([
    get('athletes.json').then((r) => r.json() as Promise<Manifest>), get('athletes.bin').then((r) => r.arrayBuffer()), ...names.map(picture),
  ]);
  const size = SIZES[quality], ao = (): number => 0;
  const eye = new THREE.Texture(images.get('eye')!);
  eye.colorSpace = THREE.SRGBColorSpace;
  eye.flipY = false;
  eye.anisotropy = 4;
  eye.needsUpdate = true;
  const maps: AthleteMaps = {
    color: stack(size.color, COLOR_LAYERS, images, ao, true), small: stack(size.small, SMALL_LAYERS, images, ao, true),
    surface: stack(size.surface, SURFACE_LAYERS, images, (i) => (i >= SURFACE.detail ? 0 : 1), false), hair: strands(size.hair, images.get('hair')!), eye,
  };
  const glyphs = images.get('glyphs')!;
  for (const [n, i] of images) if (n !== 'glyphs' && n !== 'eye') i.close();
  const builds = manifest.builds.map((info, i): Build => {
    const far = readLod(bin, manifest, i, 1);
    return { info, rest: new Float32Array(info.rest), girth: girthOf(manifest, i, far), lods: [readLod(bin, manifest, i, 0), far] };
  });
  return {
    quality, manifest, builds, maps, glyphs,
    dispose() {
      for (const t of Object.values(maps) as THREE.Texture[]) t.dispose();
      glyphs.close();
      for (const b of builds) for (const l of b.lods) { l.geometry.dispose(); l.morphs.dispose(); }
    },
  };
}
