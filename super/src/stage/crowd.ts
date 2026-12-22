import * as THREE from 'three';
import { ALPHA, TEAM, hash, type Shared, uniform } from './shared';

type Triple = readonly [number, number, number];
export interface Fan {
  readonly at: Triple;
  readonly kind: number;
  readonly dice: readonly [number, number, number, number];
  readonly shirt: Triple;
  /** Colour of the second cloth, where the pictures have one. */
  readonly cloth?: Triple;
}

/** How the people of a place move and are lit, as pieces of shader. */
export interface Manner {
  /** Sets `row`, the pose, `hop`, `flip`, `vSun` and `vSky` from `kind`, the excitement `e` and the beat `alt`. */
  readonly row: string;
  /** Sets the colour `c` from the picture `t` and its light `lum`. */
  readonly shade: string;
  readonly haze: string;
}

const MUTED = [[0.5, 0.48, 0.44], [0.09, 0.1, 0.14], [0.35, 0.05, 0.05], [0.08, 0.16, 0.3], [0.36, 0.26, 0.10], [0.1, 0.24, 0.14], [0.2, 0.09, 0.2], [0.6, 0.58, 0.55]] as const;

/** A paying crowd, `loyal` of whom wear the colours of a side. `team` is -1 for anybody. */
export function supporter(at: Triple, kind: number, i: number, team = -1, loyal = 0.36, bright = 1): Fan {
  const own = team >= 0 ? team : hash(i, 9) < 0.5 + 0.02 * at[0] ? 1 : 0, c = team >= 0 || hash(i, 5) < loyal ? TEAM[own as 0 | 1].main : null, m = MUTED[Math.floor(hash(i, 6) * MUTED.length)]!, v = 0.45 + 0.55 * hash(i, 7);
  const k = c ? 0.34 * v : v * 0.8 * bright, lift = c ? 0.05 : 0;
  return { at, kind, dice: [hash(i, 1), hash(i, 2), hash(i, 3), hash(i, 4)], shirt: c ? [c.r * k + lift, c.g * k + lift, c.b * k + lift] : [m[0] * k, m[1] * k, m[2] * k] };
}

/** Everybody round the court of the arena: both benches, the table, photographers and the stands. */
export function arenaFans(seats: Int16Array, density: number): Fan[] {
  const out: Fan[] = [];
  for (let i = 0; i < 10; i++) out.push(supporter([i < 5 ? -6.6 + i * 0.85 : 3.2 + (i - 5) * 0.85, 0, -9.74], 2, i + 9000, i < 5 ? 0 : 1));
  for (let i = 0; i < 4; i++) out.push(supporter([-1.2 + i * 0.8, 0, 10.2], 2, i + 9100));
  for (let i = 0; i < 46; i++) {
    const a = hash(i, 20), side = i % 4;
    out.push(supporter(side < 2 ? [(side ? -1 : 1) * 14.3, 0, (a - 0.5) * 22] : [(a - 0.5) * 25, 0, (side === 2 ? 1 : -1) * 12.1], 3, i + 9200));
  }
  for (let i = 0; i < seats.length / 4; i++) if (hash(i, 8) < density) out.push(supporter([seats[i * 4]! / 500, seats[i * 4 + 1]! / 500, seats[i * 4 + 2]! / 500], seats[i * 4 + 3]!, i));
  return out;
}

/** Poses of the pictures in crowd.webp: seated until they are moved, then on their feet with arms, phones and banners. */
export const SUPPORTER_ROW = /* glsl */ `
  bool staff = kind > 1.5, up = !staff && e > 0.22 + aRnd.x * 0.72;
  if (up) row = aRnd.y < 0.50 ? 4.0 + alt : aRnd.y < 0.66 ? 6.0 : aRnd.y < 0.78 ? 7.0 : aRnd.y < 0.87 ? 8.0 : 9.0;
  else row = (!staff && e > 0.16 + aRnd.x * 0.5) ? 2.0 + alt : step(0.5, aRnd.y);
  hop = up ? abs(sin(t * (5.0 + 2.0 * aRnd.z))) * 0.16 * e : 0.012 * sin(t * 1.7);
  if (row > 7.5 && row < 8.5) flip = 1.0;
  vPhone = (row > 7.5 && row < 8.5) ? (0.7 + 2.0 * step(0.985, fract(sin(floor(uTime * 9.0) * 3.7 + aRnd.x * 91.0) * 437.5))) : 0.0;`;
export const SUPPORTER_SHADE = /* glsl */ `
  float prop = min(t.g, t.b);
  vec3 alb = vShirt * t.g * (1.0 - prop) + vSkin * t.b * (1.0 - prop) + vec3(0.018, 0.016, 0.02) * (1.0 - max(t.g, t.b));
  c = alb * (lum * vSun * 1.7 + vSky) + vSun * pow(lum, 5.0) * 0.05 + vec3(0.85, 0.93, 1.0) * step(0.5, prop) * vPhone;`;

export const ARENA_MANNER: Manner = {
  row: `${SUPPORTER_ROW}
    float depth = max(abs(aAt.x) - 15.6, abs(aAt.z) - 13.6);
    vSun = vec3(1.0, 0.97, 0.93) * (kind > 0.5 && kind < 1.5 ? 0.20 : mix(0.62, 0.30, smoothstep(-1.0, 12.0, depth)));`,
  shade: SUPPORTER_SHADE,
  haze: 'c = mix(c, vec3(0.030, 0.033, 0.042), 1.0 - exp(-max(0.0, vFar - 18.0) * 0.012));',
};

export class Crowd {
  readonly mesh: THREE.Mesh;
  readonly count: number;

  constructor(fans: readonly Fan[], picture: THREE.Texture, shared: Shared, manner: Manner) {
    this.count = fans.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(fans.flatMap((f) => [...f.at, f.kind])), 4));
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(new Float32Array(fans.flatMap((f) => [...f.dice])), 4));
    g.setAttribute('aShirt', new THREE.InstancedBufferAttribute(new Float32Array(fans.flatMap((f) => [...f.shirt])), 3));
    g.setAttribute('aCloth', new THREE.InstancedBufferAttribute(new Float32Array(fans.flatMap((f) => [...(f.cloth ?? f.shirt)])), 3));
    g.instanceCount = this.count;
    picture.anisotropy = 2;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tCrowd: uniform(picture), uTime: shared.time, uWorld: shared.worldTime, uExcite: shared.excitement },
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aRnd; attribute vec3 aShirt, aCloth;
        uniform float uTime, uWorld, uExcite;
        varying vec2 vUv; varying vec3 vShirt, vCloth, vSkin, vSun, vSky; varying float vPhone, vFar;
        void main() {
          float ang = atan(aAt.z, aAt.x), kind = aAt.w, t = uWorld + aRnd.w * 5.0;
          float wave = pow(0.5 + 0.5 * sin(ang * 2.0 - uTime * 1.9 + aAt.y * 0.12), 6.0);
          float e = clamp(uExcite + wave * 0.45 * smoothstep(0.3, 0.7, uExcite) + 0.10 * sin(uTime * 0.6 + ang * 5.0), 0.0, 1.3);
          float alt = mod(floor(t * (2.6 + 1.6 * aRnd.y + 1.6 * e)), 2.0), row = 0.0, hop = 0.0, flip = aRnd.w < 0.5 ? -1.0 : 1.0;
          vec3 toCam = cameraPosition - aAt.xyz; toCam.y = 0.0; toCam = normalize(toCam);
          vec3 side = vec3(toCam.z, 0.0, -toCam.x);
          vPhone = 0.0; vSky = vec3(0.0);
          ${manner.row}
          vec3 p = aAt.xyz; p.y += hop;
          float lean = (hop > 0.02 ? 0.10 : 0.03) * sin(t * 2.3 + aRnd.z * 6.0);
          float s = 0.99 + 0.13 * aRnd.z;
          p += side * (position.x * 1.4545 + lean * position.y) * s + vec3(0.0, position.y * 2.318 * s, 0.0);
          float col = floor(aRnd.z * 15.99);
          vUv = vec2((col + 0.5 + position.x * flip * 0.985) / 16.0, 1.0 - (row + 1.0 - position.y * 0.985 - 0.0075) / 10.0);
          vShirt = aShirt; vCloth = aCloth;
          vSkin = mix(vec3(0.42, 0.20, 0.11), vec3(0.13, 0.055, 0.03), aRnd.w);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vFar = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tCrowd;
        varying vec2 vUv; varying vec3 vShirt, vCloth, vSkin, vSun, vSky; varying float vPhone, vFar;
        void main() {
          vec4 t = texture2D(tCrowd, vUv, -0.7);
          if (t.a < 0.42) discard;
          float lum = t.r * t.r;
          vec3 c;
          ${manner.shade}
          ${manner.haze}
          gl_FragColor = vec4(c, ${ALPHA.stands.toFixed(2)});
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }
}
