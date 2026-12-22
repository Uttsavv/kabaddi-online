import type { Fan } from './crowd';
import { SCALE, type Character } from './place';
import { hash } from './shared';

const SHIRTS = [[0.56, 0.52, 0.45], [0.42, 0.33, 0.22], [0.12, 0.18, 0.28], [0.26, 0.08, 0.06], [0.16, 0.22, 0.16], [0.36, 0.37, 0.38], [0.20, 0.15, 0.12], [0.40, 0.25, 0.11], [0.30, 0.38, 0.44]] as const;
const SAREES = [[0.44, 0.06, 0.08], [0.46, 0.22, 0.05], [0.08, 0.22, 0.18], [0.32, 0.06, 0.20], [0.09, 0.14, 0.33], [0.46, 0.33, 0.09]] as const;
const CLOTHS = [[0.60, 0.56, 0.48], [0.52, 0.47, 0.39], [0.54, 0.50, 0.45], [0.36, 0.19, 0.09], [0.17, 0.21, 0.27], [0.42, 0.10, 0.07], [0.46, 0.31, 0.09]] as const;
const pick = <T>(from: readonly T[], k: number): T => from[Math.floor(k * from.length)]!;

export const MUD: Character = {
  people: 'own',
  gain: 1.8, glow: 1, reach: 78, lit: [30, 26], roughness: 0.94, shine: 0.25, round: 0.9,
  air: /* glsl */ `
    vec3 air(vec3 d) {
      const vec3 sun = vec3(-0.2198, 0.5595, 0.7993);
      float toward = 0.5 + 0.5 * dot(normalize(d.xz + 1e-4), normalize(sun.xz)), up = clamp(d.y, 0.0, 1.0), near = max(0.0, dot(d, sun));
      vec3 low = mix(vec3(0.70, 0.50, 0.38), vec3(1.15, 0.72, 0.38), toward), high = vec3(0.10, 0.23, 0.50);
      vec3 c = mix(low, mix(vec3(0.26, 0.39, 0.62), high, smoothstep(0.15, 0.8, up)), smoothstep(0.02, 0.24, up));
      if (d.y > 0.03) {
        vec2 q = d.xz / (d.y + 0.12);
        float n = texture2D(tNoise, q * 0.045 + uTime * 0.0004).r * 0.62 + texture2D(tNoise, q * vec2(0.13, 0.17)).r * 0.38;
        c = mix(c, mix(vec3(0.60, 0.46, 0.46), vec3(1.20, 0.86, 0.58), n * 0.6 + 0.4 * toward), smoothstep(0.44, 0.66, n) * smoothstep(0.04, 0.14, d.y) * 0.8);
      }
      return c + vec3(1.0, 0.66, 0.32) * (pow(near, 6.0) * 0.20 + pow(near, 90.0) * 1.6 + smoothstep(0.9990, 0.9995, near) * 14.0);
    }
    float thick(float m) { return 0.62 * (1.0 - exp(-max(0.0, m - 21.0) * 0.010)); }`,
  floor: /* glsl */ `
    vec3 paint(vec2 p, vec3 g, out vec3 tilt) {
      vec2 q = vec2(p.x * 0.83 - p.y * 0.56, p.x * 0.56 + p.y * 0.83);
      vec3 a = texture2D(tFloor, p / 3.7).rgb, b = texture2D(tFloor, q / 9.1).rgb;
      vec4 big = texture2D(tNoise, p * 0.021 + 0.3), mid = texture2D(tNoise, q * 0.092);
      float trod = clamp(g.b * 2.0 - 1.0, 0.0, 1.0), wild = clamp(1.0 - g.b * 2.0, 0.0, 1.0), fade = 1.0 / (1.0 + dot(p - cameraPosition.xz, p - cameraPosition.xz) * 0.004);
      tilt = vec3(((a.rg - 0.5) * 1.15 + (b.rg - 0.5) * 0.8) * fade, 0.0);
      float inside = smoothstep(0.35, -0.25, max(abs(p.x) - L, abs(p.y) - W) + (mid.r - 0.5) * 0.9), high = a.b * 0.6 + b.b * 0.4;
      // The court is watered and rolled, so it is darker and redder than the loose dust round it.
      vec3 c = mix(vec3(0.270, 0.150, 0.086), vec3(0.136, 0.060, 0.034), inside);
      c = mix(c, vec3(0.300, 0.182, 0.112), clamp(smoothstep(0.42, 0.80, mid.r * 0.6 + big.r * 0.5) * (0.62 - 0.36 * inside), 0.0, 1.0));
      c *= 0.60 + 0.80 * high;
      vec3 dry = mix(vec3(0.225, 0.175, 0.075), vec3(0.130, 0.150, 0.042), smoothstep(0.35, 0.65, big.g + 0.4 * (mid.b - 0.5)));
      c = mix(c, dry * (0.6 + 0.8 * high), smoothstep(0.30, 0.75, wild + 0.55 * (mid.r - 0.5)));
      // Lime from a hand that shook a little, thinned by feet.
      vec2 off = vec2(texture2D(tNoise, p.yx * vec2(0.31, 0.05)).r, texture2D(tNoise, p * vec2(0.29, 0.05) + 0.37).r) - 0.5;
      float grain = texture2D(tNoise, p * 1.9).a, worn = texture2D(tNoise, p * 0.55 + 0.11).r, width = 1.32 + 0.75 * (texture2D(tNoise, p * 0.8).r - 0.5);
      float lime = courtLines(p + off * 0.045, width), spill = courtLines(p + off * 0.09 + (vec2(grain, fract(grain * 7.7)) - 0.5) * 0.10 * fade, width * 1.9);
      float keep = 1.0 - 0.50 * smoothstep(0.52, 0.80, worn + 0.10 * (grain - 0.5) * fade) - 0.16 * smoothstep(0.55, 0.30, high);
      c = mix(c, vec3(0.98, 0.94, 0.85), max(max(lime * keep, spill * 0.20), 0.62 * names(p, vec4(0.5, 0.0, 0.25, 0.0625), vec4(0.75, 0.0, 0.25, 0.0625))));
      return c;
    }`,
  shade: 'vec2(gGround.r, 0.25 + 0.75 * gGround.g)',
  fans: (seats) => Array.from({ length: seats.length / 4 }, (_, i): Fan => {
    const kind = seats[i * 4 + 3]!, who = hash(i, 3), col = Math.floor(who * 15.99), v = 0.7 + 0.5 * hash(i, 7), shirt = col > 10 && col < 14 ? pick(SAREES, hash(i, 6)) : pick(SHIRTS, hash(i, 6)), cloth = col > 10 && col < 14 ? pick(SAREES, hash(i, 8)) : pick(CLOTHS, hash(i, 8) ** 1.6), worn = kind ? 1 : 0.62;
    return { at: [seats[i * 4]! / SCALE, seats[i * 4 + 1]! / SCALE, seats[i * 4 + 2]! / SCALE], kind, dice: [hash(i, 1), hash(i, 2), who, hash(i, 4)], shirt: [shirt[0] * v, shirt[1] * v, shirt[2] * v], cloth: [cloth[0] * worn, cloth[1] * worn, cloth[2] * worn] };
  }),
  manner: {
    row: /* glsl */ `
      bool up = e > 0.20 + aRnd.x * 0.75;
      if (kind < 0.5) row = up && alt > 0.5 ? 1.0 : 0.0;
      else if (kind < 1.5) row = up && alt > 0.5 ? 3.0 : 2.0;
      else row = !up ? 4.0 + step(0.62, aRnd.y) : (aRnd.y < 0.55 ? 6.0 : 8.0) + alt;
      hop = up && kind > 1.5 ? abs(sin(t * (5.0 + 2.0 * aRnd.z))) * 0.10 * e : 0.0;
      const vec3 sun = vec3(-0.2198, 0.5595, 0.7993);
      flip = dot(sun, side) < 0.0 ? -1.0 : 1.0;
      vSun = vec3(1.0, 0.71, 0.43) * (1.12 + 0.30 * dot(sun, toCam)); vSky = vec3(0.20, 0.235, 0.33) + vec3(0.09, 0.05, 0.03);`,
    shade: /* glsl */ `
      vec3 cloth = min(t.g, t.b) > 0.5 ? vCloth : vShirt * t.g + vSkin * t.b;
      vec3 alb = cloth + vec3(0.022, 0.018, 0.018) * (1.0 - max(t.g, t.b));
      c = alb * (vSun * smoothstep(0.20, 0.95, lum) + vSky * (0.35 + 0.9 * lum));`,
    haze: 'c = mix(c, vec3(0.70, 0.52, 0.38), 0.55 * (1.0 - exp(-max(0.0, vFar - 21.0) * 0.010)));',
  },
};
