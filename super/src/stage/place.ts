import * as THREE from 'three';
import { Crowd, type Fan, type Manner } from './crowd';
import { COURT_LINES } from './lines';
import { ALPHA, type Shared, uniform } from './shared';

/** Units to a metre in the files of `tools/stage/place.py`. */
export const SCALE = 400;
/** Pictures each place brings. The people are its own, or the ones who also fill the arena. */
export const PLACE_FILES = ['atlas', 'floor', 'ground'] as const;
export type PlaceTextures = Record<(typeof PLACE_FILES)[number] | 'people', THREE.Texture>;

/** Everything of one ground that is drawn, and nothing that outlives it. */
export interface Scenery {
  readonly group: THREE.Group;
  dispose(): void;
}

export interface PlaceData {
  position: Int16Array;
  uv: Uint16Array;
  light: Uint8Array;
  index: Uint16Array;
  /** Where people are, four numbers each: a point in units of `SCALE` and what they do there. */
  seats: Int16Array;
}

export function parsePlace(buffer: ArrayBuffer): PlaceData {
  const [verts, indices, seats] = new Uint32Array(buffer, 0, 4) as unknown as [number, number, number];
  let at = 16;
  const take = (bytes: number): number => { const from = at; at += Math.ceil(bytes / 4) * 4; return from; };
  return {
    position: new Int16Array(buffer, take(verts * 6), verts * 3), uv: new Uint16Array(buffer, take(verts * 4), verts * 2), light: new Uint8Array(buffer, take(verts * 4), verts * 4),
    index: new Uint16Array(buffer, take(indices * 2), indices), seats: new Int16Array(buffer, take(seats * 8), seats * 4),
  };
}

/** What makes one place look like itself, as pieces of shader. */
export interface Character {
  readonly people: 'own' | 'shared';
  /** The brightest light a corner of the walls can hold. */
  readonly gain: number;
  /** `vec3 air(vec3 dir)`, the colour of far things and of the sky, and `float thick(float metres)`, how much of it stands in front of something. */
  readonly air: string;
  /** Colour times this where the walls themselves shine. */
  readonly glow: number;
  /** Half the size of the ground, and of the part of it that `ground.webp` covers. */
  readonly reach: number;
  readonly lit: readonly [number, number];
  readonly roughness: number;
  readonly shine: number;
  readonly round: number;
  /** `vec3 paint(vec2 p, vec3 ground, out vec3 tilt)`, the colour of the floor and its bumps. */
  readonly floor: string;
  /** How the baked light in `ground` falls on the floor: a factor for lamps and sun, and one for the rest. */
  readonly shade: string;
  readonly fans: (seats: Int16Array, density: number) => Fan[];
  readonly manner: Manner;
}

const NOISE = /* glsl */ `uniform sampler2D tNoise; uniform float uTime;`;

export class Place implements Scenery {
  readonly group = new THREE.Group();

  constructor(data: PlaceData, private readonly tex: PlaceTextures, noise: THREE.Texture, private readonly shared: Shared, private readonly is: Character, anisotropy: number, density: number) {
    tex.floor.wrapS = tex.floor.wrapT = THREE.RepeatWrapping;
    tex.floor.anisotropy = tex.atlas.anisotropy = anisotropy;
    const crowd = new Crowd(is.fans(data.seats, density), tex.people, shared, is.manner);
    crowd.mesh.renderOrder = -2;
    this.group.add(this.walls(data, noise), this.floor(noise), crowd.mesh);
  }

  private walls(data: PlaceData, noise: THREE.Texture): THREE.Mesh {
    const g = new THREE.BufferGeometry(), { is } = this;
    g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(data.uv, 2, true));
    g.setAttribute('aBaked', new THREE.BufferAttribute(data.light, 4, true));
    g.setIndex(new THREE.BufferAttribute(data.index, 1));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { tAtlas: uniform(this.tex.atlas), tNoise: uniform(noise), uTime: this.shared.time },
      vertexShader: /* glsl */ `
        attribute vec4 aBaked;
        uniform float uTime;
        varying vec2 vUv; varying vec3 vC, vWay; varying float vKind;
        void main() {
          vec3 p = position / ${SCALE.toFixed(1)};
          vUv = uv; vKind = aBaked.a;
          float loose = step(0.7, aBaked.a) * step(aBaked.a, 0.9);
          p += loose * vec3(sin(uTime * 1.7 + p.x * 1.3 + p.y), 0.5 * sin(uTime * 2.3 + p.z * 1.7), sin(uTime * 1.4 + p.z * 1.1)) * 0.035;
          vC = aBaked.rgb * aBaked.rgb * ${is.gain.toFixed(3)};
          vec4 w = modelMatrix * vec4(p, 1.0);
          vWay = w.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tAtlas; ${NOISE}
        varying vec2 vUv; varying vec3 vC, vWay; varying float vKind;
        ${is.air}
        void main() {
          float far = length(vWay);
          vec3 dir = vWay / far, c;
          if (vKind < 0.25) c = air(dir);
          else {
            vec4 t = texture2D(tAtlas, vUv, -0.5);
            if (t.a < 0.42) discard;
            c = t.rgb * t.rgb * vC;
            if (vKind < 0.6) c *= ${is.glow.toFixed(2)};
            else c = mix(c, air(vec3(dir.x, max(dir.y, 0.02), dir.z)), thick(far));
          }
          gl_FragColor = vec4(c, ${ALPHA.stands.toFixed(2)});
        }`,
      side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private floor(noise: THREE.Texture): THREE.Mesh {
    const { is, tex } = this, g = new THREE.PlaneGeometry(2 * is.reach, 2 * is.reach).rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: is.roughness, metalness: 0 });
    m.envMapIntensity = is.round;
    // Two places differ only in the text put into the shader, which three does not look at when it shares programs.
    m.customProgramCacheKey = () => is.floor;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { tAtlas: uniform(tex.atlas), tFloor: uniform(tex.floor), tGround: uniform(tex.ground), tNoise: uniform(noise), uTime: this.shared.time });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vMat;
          uniform sampler2D tAtlas, tFloor, tGround; ${NOISE}
          ${COURT_LINES}
          ${is.air}
          float label(vec2 at, vec4 cell) {
            float t = texture2D(tAtlas, cell.xy + clamp(at + 0.5, 0.0, 1.0) * cell.zw).g;
            return t * t * step(abs(at.x), 0.5) * step(abs(at.y), 0.5) * step(0.0, (vMat.x - cameraPosition.x) * vMat.x);
          }
          /** The names of the two lines, set outside them where the men in the middle do not stand. */
          float names(vec2 p, vec4 baulk, vec4 bonus) {
            vec2 hp = vec2(p.y * sign(p.x), abs(p.x));
            return label((hp - vec2(-3.75, BAULK - 0.26)) / vec2(3.0, 0.40), baulk) + label((hp - vec2(-3.75, BONUS - 0.26)) / vec2(3.0, 0.40), bonus);
          }
          ${is.floor}
          vec3 gGround, gTilt;`)
        .replace('#include <map_fragment>', /* glsl */ `
          gGround = texture2D(tGround, vMat.xz / vec2(${(2 * is.lit[0]).toFixed(1)}, ${(-2 * is.lit[1]).toFixed(1)}) + 0.5).rgb;
          diffuseColor.rgb = paint(vMat.xz, gGround, gTilt);`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(-gTilt.x, 1.0, -gTilt.y, 0.0)).xyz);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness + gTilt.z;')
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
          vec2 shade = ${is.shade};
          reflectedLight.directDiffuse *= shade.x; reflectedLight.indirectDiffuse *= shade.y;
          reflectedLight.directSpecular *= 0.18 * shade.x; reflectedLight.indirectSpecular *= ${is.shine.toFixed(2)} * shade.y;`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          vec3 way = vMat - cameraPosition; float far = length(way);
          outgoingLight = mix(outgoingLight, air(vec3(way.x / far, 0.02, way.z / far)), thick(far));
          gl_FragColor = vec4(outgoingLight, ${ALPHA.boards.toFixed(2)} * smoothstep(9.0, 13.0, max(abs(vMat.x), abs(vMat.z))));`);
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = -3;
    return mesh;
  }

  dispose(): void {
    scrap(this.group, Object.values(this.tex));
  }
}

/** Gives back what a group holds on the graphics card. */
export function scrap(group: THREE.Group, textures: readonly THREE.Texture[]): void {
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    (o.material as THREE.Material).dispose();
  });
  for (const t of textures) t.dispose();
  group.clear();
}
