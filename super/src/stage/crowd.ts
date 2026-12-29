import * as THREE from 'three';
import { ENDS } from './arena';
import { ALPHA, TEAM, hash, type Shared, type StageTextures, uniform } from './shared';

export class Crowd {
  readonly mesh: THREE.Mesh;
  readonly count: number;
  readonly wash = uniform(new THREE.Color(0.4, 0.5, 1));

  constructor(seats: Int16Array, tex: StageTextures, shared: Shared, density: number) {
    const at: number[] = [], rnd: number[] = [], shirt: number[] = [];
    const muted = [[0.5, 0.48, 0.44], [0.09, 0.1, 0.14], [0.35, 0.05, 0.05], [0.08, 0.16, 0.3], [0.36, 0.26, 0.10], [0.1, 0.24, 0.14], [0.2, 0.09, 0.2], [0.6, 0.58, 0.55]];
    const push = (x: number, y: number, z: number, tier: number, i: number, team: number) => {
      const own = team >= 0 ? team : hash(i, 9) < 0.5 + 0.02 * x ? 1 : 0;
      const loyal = team >= 0 || hash(i, 5) < 0.36;
      const c = loyal ? TEAM[own as 0 | 1].main : null;
      const m = muted[Math.floor(hash(i, 6) * muted.length)]!;
      const v = 0.45 + 0.55 * hash(i, 7);
      at.push(x, y, z, tier);
      rnd.push(hash(i, 1), hash(i, 2), hash(i, 3), hash(i, 4));
      shirt.push(...(c ? [c.r * 0.34 * v + 0.05, c.g * 0.34 * v + 0.05, c.b * 0.34 * v + 0.05] : m.map((k) => k * v * 0.8)), own);
    };
    for (let i = 0; i < 10; i++) push((i < 5 ? -6.6 + i * 0.85 : 3.2 + (i - 5) * 0.85), 0.34, -10.14, 2, i + 9000, i < 5 ? 0 : 1);
    for (let i = 0; i < 4; i++) push(-1.2 + i * 0.8, 0.2, 10.4, 2, i + 9100, -1);
    for (let i = 0; i < 46; i++) {
      const a = hash(i, 20), side = i % 4;
      const [x, z] = side < 2 ? [(side ? -1 : 1) * 11.7, (a - 0.5) * 18] : [(a - 0.5) * 20, (side === 2 ? 1 : -1) * 10.35];
      push(x!, 0, z!, 3, i + 9200, -1);
    }
    const n = seats.length / 4;
    for (let i = 0; i < n; i++) if (hash(i, 8) < density) push(seats[i * 4]! / 500, seats[i * 4 + 1]! / 500, seats[i * 4 + 2]! / 500, seats[i * 4 + 3]!, i, -1);
    this.count = at.length / 4;

    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(new Float32Array(rnd), 4));
    g.setAttribute('aShirt', new THREE.InstancedBufferAttribute(new Float32Array(shirt), 4));
    g.instanceCount = this.count;
    tex.crowd.anisotropy = 2;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tCrowd: uniform(tex.crowd), uTime: shared.time, uWorld: shared.worldTime, uExcite: shared.excitement, uShow: shared.show, uWash: this.wash },
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aRnd, aShirt;
        uniform float uTime, uWorld, uExcite; uniform vec3 uWash;
        ${ENDS}
        varying vec2 vUv; varying vec3 vShirt, vSkin, vLight, vHaze; varying float vPhone, vHazeK;
        void main() {
          float ang = atan(aAt.z, aAt.x), tier = aAt.w, t = uWorld + aRnd.w * 5.0;
          float wave = pow(0.5 + 0.5 * sin(ang * 2.0 - uTime * 1.9 + aAt.y * 0.12), 6.0);
          float e = clamp(uExcite + wave * 0.45 * smoothstep(0.3, 0.7, uExcite) + 0.10 * sin(uTime * 0.6 + ang * 5.0), 0.0, 1.3);
          bool staff = tier > 1.5;
          bool up = !staff && e > 0.22 + aRnd.x * 0.72;
          float beat = floor(t * (2.6 + 1.6 * aRnd.y + 1.6 * e));
          float alt = mod(beat, 2.0), row;
          if (up) row = aRnd.y < 0.50 ? 4.0 + alt : aRnd.y < 0.66 ? 6.0 : aRnd.y < 0.78 ? 7.0 : aRnd.y < 0.87 ? 8.0 : 9.0;
          else row = (!staff && e > 0.16 + aRnd.x * 0.5) ? 2.0 + alt : step(0.5, aRnd.y);
          float hop = up ? abs(sin(t * (5.0 + 2.0 * aRnd.z))) * 0.16 * e : 0.012 * sin(t * 1.7);
          vec3 p = aAt.xyz; p.y += hop;
          vec3 toCam = cameraPosition - p; toCam.y = 0.0; toCam = normalize(toCam);
          vec3 side = vec3(toCam.z, 0.0, -toCam.x);
          float lean = (up ? 0.10 : 0.03) * sin(t * 2.3 + aRnd.z * 6.0);
          float s = 0.99 + 0.13 * aRnd.z;
          p += side * (position.x * 1.4545 + lean * position.y) * s + vec3(0.0, position.y * 2.318 * s, 0.0);
          float col = floor(aRnd.z * 15.99), flip = aRnd.w < 0.5 ? -1.0 : 1.0;
          if (row > 7.5 && row < 8.5) flip = 1.0;
          vUv = vec2((col + 0.5 + position.x * flip * 0.985) / 16.0, 1.0 - (row + 1.0 - position.y * 0.985 - 0.0075) / 10.0);
          vShirt = aShirt.rgb;
          vSkin = mix(vec3(0.42, 0.20, 0.11), vec3(0.13, 0.055, 0.03), aRnd.w);
          float depth = max(abs(aAt.x) - 12.6, abs(aAt.z) - 11.4);
          float front = tier > 0.5 && tier < 1.5 ? 0.075 : mix(0.75, 0.12, smoothstep(-1.0, 12.0, depth));
          float sweep = pow(0.5 + 0.5 * sin(ang * 3.0 + aAt.y * 0.3 - uTime * 0.7), 3.0);
          vLight = mix(vec3(0.80, 0.82, 1.0), endLight(aAt.x * 0.7), 0.45) * front + mix(uWash, endLight(aAt.x * 0.7), 0.7) * (0.25 + 1.1 * sweep * (0.5 + uExcite)) * (tier > 0.5 ? 0.45 : 0.8);
          vPhone = (row > 7.5 && row < 8.5) ? (3.0 + 3.0 * step(0.985, fract(sin(floor(uTime * 9.0) * 3.7 + aRnd.x * 91.0) * 437.5))) : 0.0;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vHazeK = 1.0 - exp(-max(0.0, -mv.z - 8.0) * 0.022);
          vHaze = mix(vec3(0.010, 0.014, 0.040), mix(uWash, endLight(aAt.x * 0.7), 0.7) * 0.11, 0.35 + 0.3 * sweep) * (0.7 + 0.6 * uExcite);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tCrowd; uniform float uShow;
        varying vec2 vUv; varying vec3 vShirt, vSkin, vLight, vHaze; varying float vPhone, vHazeK;
        void main() {
          vec4 t = texture2D(tCrowd, vUv, -0.7);
          if (t.a < 0.42) discard;
          float lum = t.r * t.r;
          float prop = min(t.g, t.b);
          vec3 alb = vShirt * t.g * (1.0 - prop) + vSkin * t.b * (1.0 - prop) + vec3(0.018, 0.016, 0.02) * (1.0 - max(t.g, t.b));
          vec3 c = alb * lum * vLight * 1.7 + vLight * pow(lum, 5.0) * 0.05;
          c = mix(c, vHaze, vHazeK) * mix(0.62, 1.0, uShow);
          c += vec3(0.85, 0.93, 1.0) * step(0.5, prop) * vPhone;
          gl_FragColor = vec4(c, ${ALPHA.stands.toFixed(2)});
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }
}
