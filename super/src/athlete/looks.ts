import * as THREE from 'three';
import { MORPH_WIDTH, POSITION_RANGE, readLod } from './kit.ts';
import type { AthleteKit, Lod, Manifest } from './kit.ts';

/** One man's own head, put together from the sculpted ones: `face`, `hair`, `beard` and `band` name the build they come from. */
export interface Look {
  /** Whose features are mixed into his, and how much of them. */
  face: number;
  share: number;
  hair: number | null;
  beard: number | null;
  band: number | null;
  /** Hair at the sides, from shaved at 0 to full at 1. */
  sides: number;
  /** How light his skin is beside the one he was sculpted with. */
  tone: number;
}

export type Eyes = [number[], number[]];

type Part = 'skin' | 'rest' | 'eye' | 'lash' | 'hair' | 'beard' | 'band';
type Vec = [number, number, number];
const STREAMS = ['position', 'normal', 'aTangent', 'uv', 'aJoint', 'aWeight', 'aKind'] as const;
const KIND = { gear: 2, eye: 3, hair: 4 } as const;
const NEAR = 6;

/** A sculpted mesh taken apart, with the skin points each point of his hair rides on. */
class Source {
  readonly lod: Lod;
  readonly streams: Record<(typeof STREAMS)[number], THREE.TypedArray>;
  readonly parts: Part[];
  /** Skin of the head and neck by its place on the picture, which all the heads share. */
  readonly skin = new Map<number, number>();
  readonly head: Vec;
  readonly eyes: Eyes;
  readonly height: number;
  private readonly anchors = new Map<number, (readonly [key: number, weight: number])[]>();

  constructor(bin: ArrayBuffer, manifest: Manifest, build: number, level: 0 | 1) {
    const { eyes, rest, height } = manifest.builds[build], bone = manifest.bones.indexOf('head') * 3;
    this.lod = readLod(bin, manifest, build, level);
    this.streams = Object.fromEntries(STREAMS.map((n) => [n, this.lod.geometry.getAttribute(n).array])) as Source['streams'];
    this.eyes = eyes;
    this.height = height;
    this.head = [rest[bone], rest[bone + 1], rest[bone + 2]];
    const { aKind, uv } = this.streams;
    this.parts = Array.from({ length: aKind.length / 4 }, (_, v): Part => {
      const kind = aKind[v * 4], page = aKind[v * 4 + 1];
      if (kind === 0 && page === 0) this.skin.set(uv[v * 2] * 65536 + uv[v * 2 + 1], v);
      return kind === 0 && page === 0 ? 'skin' : kind === KIND.eye ? 'eye' : kind === KIND.hair ? 'hair' : kind === KIND.gear && v < this.lod.morphCount ? 'band' : 'rest';
    });
    this.sortStrands();
  }

  at(v: number): Vec {
    const { position: p } = this.streams, k = POSITION_RANGE / 32767;
    return [p[v * 4] * k, p[v * 4 + 1] * k, p[v * 4 + 2] * k];
  }

  /** Lashes, beard and hair are one material, told apart by where each strip sits from the eyes. */
  private sortStrands(): void {
    const root = this.parts.map((_, v) => v), index = this.lod.geometry.index!.array;
    const find = (v: number): number => { while (root[v] !== v) v = root[v] = root[root[v]]; return v; };
    for (let t = 0; t < index.length; t += 3) if (this.parts[index[t]] === 'hair') for (const k of [1, 2]) root[find(index[t])] = find(index[t + k]);
    const strips = new Map<number, number[]>();
    this.parts.forEach((p, v) => { if (p === 'hair') { const r = find(v), s = strips.get(r); if (s) s.push(v); else strips.set(r, [v]); } });
    for (const strip of strips.values()) {
      const mean = (k: number): number => strip.reduce((s, v) => s + this.at(v)[k], 0) / strip.length - this.eyes[0][k], up = mean(1), on = mean(2);
      const part = Math.abs(up) < 0.03 && on > -0.02 ? 'lash' : up < -0.03 && on > -0.13 ? 'beard' : 'hair';
      for (const v of strip) this.parts[v] = part;
    }
  }

  anchor(v: number): readonly (readonly [key: number, weight: number])[] {
    const known = this.anchors.get(v);
    if (known) return known;
    const [x, y, z] = this.at(v), near: [number, number][] = [];
    for (const [key, s] of this.skin) {
      const [a, b, c] = this.at(s), d = (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2;
      if (near.length === NEAR && d >= near[NEAR - 1][1]) continue;
      near.push([key, d]);
      near.sort((p, q) => p[1] - q[1]);
      near.length = Math.min(near.length, NEAR);
    }
    const found = near.map(([key, d]) => [key, 1 / (d + 1e-6)] as const);
    this.anchors.set(v, found);
    return found;
  }
}

/** Builds heads out of the five sculpted ones for one level of detail. */
export class Barber {
  private readonly sources: readonly Source[];
  private readonly manifest: Manifest;

  constructor(bin: ArrayBuffer, manifest: Manifest, level: 0 | 1) {
    this.manifest = manifest;
    this.sources = manifest.builds.map((_, i) => new Source(bin, manifest, i, level));
  }

  make(build: number, { face, share, hair, beard, band }: Look): { lod: Lod; eyes: Eyes } {
    const own = this.sources[build], other = this.sources[face], size = own.height / other.height, on = ['head', 'jaw'].map((n) => this.manifest.bones.indexOf(n));
    const { aJoint, aWeight } = own.streams, moved = new Map<number, Vec>();
    for (const [key, v] of own.skin) {
      const p = own.at(v), twin = other.skin.get(key);
      if (twin !== undefined) {
        const q = other.at(twin);
        let hold = 0;
        for (let k = 0; k < 4; k++) if (on.includes(aJoint[v * 4 + k])) hold += aWeight[v * 4 + k] / 255;
        for (let k = 0; k < 3; k++) p[k] += ((q[k] - other.head[k]) * size + own.head[k] - p[k]) * share * hold;
      }
      moved.set(key, p);
    }
    const ride = (from: Source, v: number): Vec => {
      const p = from.at(v), way: Vec = [0, 0, 0];
      let sum = 0;
      for (const [key, w] of from.anchor(v)) {
        const to = moved.get(key), s = from.skin.get(key)!;
        if (!to) continue;
        const q = from.at(s);
        for (let k = 0; k < 3; k++) way[k] += (to[k] - q[k]) * w;
        sum += w;
      }
      return sum ? [p[0] + way[0] / sum, p[1] + way[1] / sum, p[2] + way[2] / sum] : p;
    };
    const shift = own.eyes.map((eye, side) => {
      const lids = own.parts.flatMap((p, v) => (p === 'lash' && Math.sign(own.at(v)[0]) === Math.sign(eye[0]) ? [v] : [])), way: Vec = [0, 0, 0];
      for (const v of lids) { const a = own.at(v), b = ride(own, v); for (let k = 0; k < 3; k++) way[k] += (b[k] - a[k]) / lids.length; }
      return { side, way };
    });
    const eyes = own.eyes.map((eye, i) => eye.map((x, k) => (k < 3 ? x + shift[i].way[k] : x))) as Eyes;

    const donors = [[hair, 'hair'], [beard, 'beard'], [band, 'band']] as const;
    const picks: { from: Source; v: number }[] = [], place = new Map<Source, Map<number, number>>(this.sources.map((s) => [s, new Map()]));
    const take = (from: Source, wanted: (p: Part) => boolean, morphs: boolean): void => from.parts.forEach((p, v) => {
      if (v < from.lod.morphCount !== morphs || !wanted(p) || place.get(from)!.has(v)) return;
      place.get(from)!.set(v, picks.length);
      picks.push({ from, v });
    });
    const mine = (p: Part): boolean => p !== 'hair' && p !== 'beard' && p !== 'band';
    take(own, mine, true);
    for (const [who, part] of donors) if (who !== null) take(this.sources[who], (p) => p === part, true);
    const morphCount = picks.length;
    take(own, mine, false);

    const g = new THREE.BufferGeometry(), index: number[] = [];
    for (const n of STREAMS) {
      const size = n === 'uv' ? 2 : 4, a = own.lod.geometry.getAttribute(n), Kind = a.array.constructor as new (n: number) => THREE.TypedArray, out = new Kind(picks.length * size);
      picks.forEach(({ from, v }, i) => { for (let k = 0; k < size; k++) out[i * size + k] = from.streams[n][v * size + k]; });
      g.setAttribute(n, new THREE.BufferAttribute(out, size, a.normalized));
    }
    const position = g.getAttribute('position').array;
    for (let i = 0; i < morphCount; i++) {
      const { from, v } = picks[i], part = from.parts[v], p = from.at(v);
      if (part === 'rest' && from.streams.aKind[v * 4] === 0) continue;
      const { uv } = from.streams, to = part === 'skin' ? moved.get(uv[v * 2] * 65536 + uv[v * 2 + 1])! : part === 'eye' ? p.map((x, k) => x + shift[p[0] * own.eyes[0][0] > 0 ? 0 : 1].way[k]) : ride(from, v);
      for (let k = 0; k < 3; k++) position[i * 4 + k] = Math.round((to[k] * 32767) / POSITION_RANGE);
    }
    for (const from of this.sources) {
      const map = place.get(from)!, list = from.lod.geometry.index!.array;
      if (map.size) for (let t = 0; t < list.length; t += 3) if (map.has(list[t])) index.push(map.get(list[t])!, map.get(list[t + 1])!, map.get(list[t + 2])!);
    }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(index), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);

    const { length: expressions } = this.manifest.expressions, height = Math.ceil((morphCount * expressions) / MORPH_WIDTH), data = new Int16Array(MORPH_WIDTH * height * 4);
    for (let e = 0; e < expressions; e++) for (let i = 0; i < morphCount; i++) {
      const { from, v } = picks[i], list = from.lod.morphs.image.data as unknown as Int16Array, s = (e * from.lod.morphCount + v) * 4, o = (e * morphCount + i) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = list[s + k];
    }
    const morphs = new THREE.DataTexture(data, MORPH_WIDTH, height, THREE.RGBAIntegerFormat, THREE.ShortType);
    morphs.internalFormat = 'RGBA16I';
    morphs.needsUpdate = true;
    return { lod: { geometry: g, morphs, morphCount, triangles: index.length / 3 }, eyes };
  }
}

const barbers = new WeakMap<AthleteKit, readonly [Barber, Barber]>();

/** Both levels of detail of a man with his own head. */
export function groom(kit: AthleteKit, build: number, look: Look): { lods: readonly [Lod, Lod]; eyes: Eyes } {
  let pair = barbers.get(kit);
  if (!pair) barbers.set(kit, pair = [new Barber(kit.bin, kit.manifest, 0), new Barber(kit.bin, kit.manifest, 1)]);
  const near = pair[0].make(build, look);
  return { lods: [near.lod, pair[1].make(build, look).lod], eyes: near.eyes };
}
