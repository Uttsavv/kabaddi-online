import * as THREE from 'three';
import { BONE_COUNT } from '../contract.ts';
import type { Girth, Quality } from '../contract.ts';
import { J } from '../motion/db.ts';
import { measured } from '../motion/girth.ts';
import { FEATURES, PALETTE } from './palette.ts';
import type { Muscles } from './palette.ts';
import { ROSTER } from './roster.ts';

/** Byte offsets of one level of detail that every player shares: layout, skinning, faces and expressions. */
export interface SharedLod {
  vertices: number;
  triangles: number;
  /** The first vertices are the ones expressions move. */
  morphVertices: number;
  /** Runs of triangles; `wear` lists the builds that have the piece, everybody when absent. */
  parts: { name: string; first: number; count: number; wear?: number[] }[];
  uv: number;
  joint: number;
  weight: number;
  kind: number;
  sign: number;
  index: number;
  morph: number;
  /** The shirt and shorts crunched, reaching up and turned to either side, against how they hang. */
  drape: { first: number; count: number; offset: number };
}
/** What belongs to one player: where the shared vertices sit on him, and his own hair. */
export interface OwnLod {
  position: number;
  /** Octahedral normal and tangent. */
  frame: number;
  hair: { vertices: number; triangles: number; position: number; frame: number; uv: number; source: number; flex: number; cut: number; index: number };
}
export interface BuildInfo {
  name: string;
  height: number;
  /** Size of the shared expressions on this head, and how far the lids travel to close. */
  scale: number;
  blink: number;
  rest: number[];
  /** Back centre and size, then chest centre and size, metres in rest space. */
  label: [number, number, number, number];
  /** Centre and size of the number on the right leg of the shorts. */
  shorts: [number, number, number];
  eyes: [number[], number[]];
  tint: [number, number, number];
  hair: [number, number, number];
  iris: [number, number, number];
  shoe: [number, number, number];
  /** Colour of the band or tape on his wrists. */
  band: [number, number, number];
  /** 1 for curls and waves, 0 for straight hair. */
  curl: number;
  /** Height of the hairline on the back of the neck, 0 for a shaved head. */
  nape: number;
  /** Resting eyelids, negative is wider open. */
  lids: number;
  lods: [OwnLod, OwnLod];
}
export interface Manifest {
  version: number;
  bones: string[];
  /** `size` is the height of the man they were fitted on. */
  muscles: { size: number; wiring: [number, number, number, number, number][]; coefficients: number };
  expressions: string[];
  glyphs: { chars: string; advance: number[]; columns: number; cell: [number, number] };
  lods: [SharedLod, SharedLod];
  builds: BuildInfo[];
}

export interface Lod {
  geometry: THREE.BufferGeometry;
  morphs: THREE.DataTexture;
  morphCount: number;
  /** First and last cloth vertex, and where their shapes start among the morphs. */
  drape: THREE.Vector3;
  triangles: number;
}
export interface Build {
  info: BuildInfo;
  rest: Float32Array;
  lods: readonly [Lod, Lod];
  girth: Girth;
}
export interface AthleteMaps {
  head: THREE.DataArrayTexture;
  headSurface: THREE.DataArrayTexture;
  /** The two kits. */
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
  readonly muscles: Muscles;
  dispose(): void;
}

export const POSITION_RANGE = 2.2;
export const MORPH_RANGE = 0.12;
export const MORPH_WIDTH = 256;
export const DRAPES = 4;
/** Blink, focus, strain, roar, shock, smirk and grin. */
export const FACES = 7;
export const SURFACE = { body: 0, kit: 1, gear: 2, detail: 3, folds: 4 } as const;

const HEADS = ROSTER.map((r) => r.id);
const HEAD_LAYERS = HEADS.map((b) => [`head_${b}_c`, 'head_m']), HEAD_SURFACE_LAYERS = HEADS.map((b) => [`head_${b}_n`, 'head_m']);
const COLOR_LAYERS = [['kit_ember_c', 'kit_m'], ['kit_volt_c', 'kit_m']];
const SMALL_LAYERS = [['body_c', 'body_m'], ['gear_c', 'gear_m']];
const SURFACE_LAYERS = [['body_n', 'body_m'], ['kit_n', 'kit_m'], ['gear_n', 'gear_m'], ['detail_n', 'detail_m'], ['folds_a', 'folds_am'], ['folds_b', 'folds_bm']];
/** Edge length of each stack. Phones run the middle tier, where these and the name labels come to about 67 MB with mipmaps. */
export const SIZES: Record<Quality, { head: number; headSurface: number; color: number; small: number; surface: number; hair: number }> = {
  low: { head: 384, headSurface: 192, color: 512, small: 256, surface: 256, hair: 256 },
  medium: { head: 640, headSurface: 320, color: 1024, small: 512, surface: 512, hair: 512 },
  high: { head: 1024, headSurface: 512, color: 1024, small: 1024, surface: 1024, hair: 512 },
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

/** Four grey quarters into the channels: shade and height of straight hair, then of curls. */
function strands(size: number, image: ImageBitmap): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * 2;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(1, 0, 0, -1, 0, size * 2);
  g.drawImage(image, 0, 0, size * 2, size * 2);
  const px = g.getImageData(0, 0, size * 2, size * 2).data, data = new Uint8Array(size * size * 4), corner = [size, size + 1, 0, 1].map((c) => (c >= size ? size * size * 2 + (c - size) * size : c * size));
  for (let y = 0, o = 0; y < size; y++) for (let x = 0; x < size; x++) for (const c of corner) data[o++] = px[(y * size * 2 + x + c) * 4];
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Lays one player out in full: the shared body in his shape, then only the pieces he wears, with his hair between the parts that expressions move and the rest. */
export function readLod(bin: ArrayBuffer, manifest: Manifest, build: number, level: 0 | 1): Lod {
  const l = manifest.lods[level], info = manifest.builds[build], own = info.lods[level], { hair } = own;
  const n = l.vertices, split = l.morphVertices, nh = hair.vertices, total = n + nh, g = new THREE.BufferGeometry();
  const spot = (i: number): number => (i < split ? i : i + nh);
  const add = <T extends THREE.TypedArray>(name: string, a: T, size: number, normalized: boolean): T => {
    g.setAttribute(name, new THREE.BufferAttribute(a, size, normalized));
    return a;
  };
  const position = add('position', new Int16Array(total * 4), 4, true), normal = add('normal', new Int8Array(total * 4), 4, true), tangent = add('aTangent', new Int8Array(total * 4), 4, true);
  const uv = add('uv', new Uint16Array(total * 2), 2, true), joint = add('aJoint', new Uint8Array(total * 4), 4, false), weight = add('aWeight', new Uint8Array(total * 4), 4, true), kind = add('aKind', new Uint8Array(total * 4), 4, false);
  const weave = (to: THREE.TypedArray, from: THREE.TypedArray, size: number): void => {
    to.set(from.subarray(0, split * size), 0);
    to.set(from.subarray(split * size), (split + nh) * size);
  };
  weave(uv, new Uint16Array(bin, l.uv, n * 2), 2);
  weave(joint, new Uint8Array(bin, l.joint, n * 4), 4);
  weave(weight, new Uint8Array(bin, l.weight, n * 4), 4);
  weave(kind, new Uint8Array(bin, l.kind, n * 4), 4);
  uv.set(new Uint16Array(bin, hair.uv, nh * 2), split * 2);
  const place = (at: Int16Array, frame: Int8Array, count: number, to: (i: number) => number): void => {
    for (let i = 0; i < count; i++) {
      const o = to(i) * 4;
      for (let k = 0; k < 3; k++) position[o + k] = at[i * 3 + k];
      for (let k = 0; k < 2; k++) {
        let x = frame[i * 4 + k * 2] / 127, y = frame[i * 4 + k * 2 + 1] / 127;
        const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
        x += x >= 0 ? -t : t;
        y += y >= 0 ? -t : t;
        const s = 127 / Math.hypot(x, y, z), out = k ? tangent : normal;
        out[o] = Math.round(x * s);
        out[o + 1] = Math.round(y * s);
        out[o + 2] = Math.round(z * s);
      }
    }
  };
  place(new Int16Array(bin, own.position, n * 3), new Int8Array(bin, own.frame, n * 4), n, spot);
  place(new Int16Array(bin, hair.position, nh * 3), new Int8Array(bin, hair.frame, nh * 4), nh, (i) => split + i);
  const sign = new Int8Array(bin, l.sign, n);
  for (let i = 0; i < n; i++) tangent[spot(i) * 4 + 3] = sign[i] * 127;
  const root = new Uint16Array(bin, hair.source, nh), flex = new Uint8Array(bin, hair.flex, nh), cut = new Uint8Array(bin, hair.cut, nh);
  for (let i = 0; i < nh; i++) {
    const o = (split + i) * 4;
    joint.copyWithin(o, root[i] * 4, root[i] * 4 + 4);
    weight.copyWithin(o, root[i] * 4, root[i] * 4 + 4);
    tangent[o + 3] = 127;
    kind.set([4, 4, flex[i], cut[i]], o);
  }
  const worn = l.parts.filter((p) => !p.wear || p.wear.includes(build)), triangles = worn.reduce((s, p) => s + p.count, hair.triangles);
  const faces = new Uint16Array(bin, l.index, l.triangles * 3), index = new Uint16Array(triangles * 3);
  let at = 0;
  for (const p of worn) for (let i = p.first * 3; i < (p.first + p.count) * 3; i++) index[at++] = spot(faces[i]);
  for (const i of new Uint16Array(bin, hair.index, hair.triangles * 3)) index[at++] = split + i;
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
  const moving = split + nh, count = manifest.expressions.length, from = new Int16Array(bin, l.morph, count * split * 3), { drape } = l, base = moving * count, to = new Int16Array(MORPH_WIDTH * Math.ceil((base + drape.count * DRAPES) / MORPH_WIDTH) * 4), hung = new Int16Array(bin, drape.offset, drape.count * DRAPES * 3);
  for (let i = 0; i < drape.count * DRAPES; i++) for (let k = 0; k < 3; k++) to[(base + i) * 4 + k] = Math.round(hung[i * 3 + k] * info.scale);
  for (let e = 0; e < count; e++) {
    const gain = info.scale * (manifest.expressions[e] === 'blink' ? info.blink : 1);
    for (let i = 0; i < moving; i++) for (let k = 0; k < 3; k++) to[(e * moving + i) * 4 + k] = Math.round(from[(e * split + (i < split ? i : root[i - split])) * 3 + k] * gain);
  }
  const morphs = new THREE.DataTexture(to, MORPH_WIDTH, to.length / 4 / MORPH_WIDTH, THREE.RGBAIntegerFormat, THREE.ShortType);
  morphs.internalFormat = 'RGBA16I';
  morphs.needsUpdate = true;
  return { geometry: g, morphs, morphCount: moving, drape: new THREE.Vector3(spot(drape.first), spot(drape.first) + drape.count, base), triangles };
}

/** The captured joint each bone of the palette goes with. */
export function carriers({ bones, muscles }: Manifest): number[] {
  const joints: Readonly<Record<string, number>> = J, own = (n: string): number => joints[n.replace(/^(upper|fore)Twist/, '$1Arm').replace(/^(thumb|index|fingers|ring|little)\d/, 'hand').replace('Twist', '').replace('jaw', 'head')];
  return bones.map((n, i) => own(i < BONE_COUNT ? n : bones[muscles.wiring[i - BONE_COUNT][0]]));
}

/** How thick this man is in his kit, from the lighter of his two meshes. */
export function girthOf(manifest: Manifest, build: number, { geometry: g }: Lod): Girth {
  const { bones } = manifest, { rest } = manifest.builds[build], position = g.getAttribute('position').array, joint = g.getAttribute('aJoint').array, weight = g.getAttribute('aWeight').array, kind = g.getAttribute('aKind').array;
  const by = carriers(manifest);
  return measured({
    corners: Array.from(g.index!.array).filter((_, i, all) => kind[all[i - (i % 3)] * 4] <= 2), at: (i, k) => (position[i * 4 + k] / 32767) * POSITION_RANGE,
    rest: (name) => { const o = bones.indexOf(name) * 3; return [rest[o], rest[o + 1], rest[o + 2]]; },
    joint(i) { let most = 0; for (let k = 1; k < 4; k++) if (weight[i * 4 + k] > weight[i * 4 + most]) most = k; return by[joint[i * 4 + most]]; },
  });
}

export function readMuscles(bin: ArrayBuffer, { muscles, bones }: Manifest): Muscles {
  if (bones.length !== PALETTE) throw new Error(`${bones.length} bones`);
  return { wiring: muscles.wiring, coefficients: new Float32Array(bin, muscles.coefficients, muscles.wiring.length * FEATURES * 12) };
}

export async function loadAthletes(baseUrl: string, quality: Quality): Promise<AthleteKit> {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const get = async (name: string): Promise<Response> => {
    const r = await fetch(base + name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };
  const names = [...new Set([...HEAD_LAYERS, ...HEAD_SURFACE_LAYERS, ...COLOR_LAYERS, ...SMALL_LAYERS, ...SURFACE_LAYERS].flat()), 'hair', 'eye', 'glyphs'];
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
    head: stack(size.head, HEAD_LAYERS, images, ao, true), headSurface: stack(size.headSurface, HEAD_SURFACE_LAYERS, images, () => 1, false),
    color: stack(size.color, COLOR_LAYERS, images, ao, true), small: stack(size.small, SMALL_LAYERS, images, ao, true),
    surface: stack(size.surface, SURFACE_LAYERS, images, (i) => (i >= SURFACE.detail ? 0 : 1), false), hair: strands(size.hair, images.get('hair')!), eye,
  };
  const glyphs = images.get('glyphs')!;
  for (const [n, i] of images) if (n !== 'glyphs' && n !== 'eye') i.close();
  const builds = manifest.builds.map((info, i): Build => {
    const lods = [readLod(bin, manifest, i, 0), readLod(bin, manifest, i, 1)] as const;
    return { info, rest: new Float32Array(info.rest), lods, girth: girthOf(manifest, i, lods[1]) };
  });
  return {
    quality, manifest, muscles: readMuscles(bin, manifest), builds, maps, glyphs,
    dispose() {
      for (const t of Object.values(maps) as THREE.Texture[]) t.dispose();
      glyphs.close();
      for (const b of builds) for (const l of b.lods) { l.geometry.dispose(); l.morphs.dispose(); }
    },
  };
}
