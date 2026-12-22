import { SUPPORTER_ROW, SUPPORTER_SHADE, supporter } from './crowd';
import { SCALE, type Character } from './place';
import { hash } from './shared';

export const HALL: Character = {
  people: 'shared', gain: 2.9, glow: 2.6, reach: 21, lit: [21, 18], roughness: 0.52, shine: 0.55, round: 1,
  air: /* glsl */ `
    vec3 air(vec3 d) { return vec3(0.42, 0.45, 0.42); }
    float thick(float m) { return 0.22 * (1.0 - exp(-max(0.0, m - 16.0) * 0.020)); }`,
  floor: /* glsl */ `
    vec3 paint(vec2 p, vec3 g, out vec3 tilt) {
      vec2 am = abs(p);
      vec3 a = texture2D(tFloor, p * 0.5).rgb;
      vec4 big = texture2D(tNoise, p * 0.045), mid = texture2D(tNoise, p * vec2(0.17, 0.19) + 0.4);
      float fade = 1.0 / (1.0 + dot(p - cameraPosition.xz, p - cameraPosition.xz) * 0.005), mats = step(am.x, 10.0) * step(am.y, 8.0);
      float id = fract(sin(dot(floor(p), vec2(12.99, 78.23))) * 43758.5);
      // Green to play on and yellow in the lobbies, no two mats faded alike, a few of them replaced.
      vec3 field = mix(vec3(0.021, 0.072, 0.042), vec3(0.014, 0.050, 0.032), step(BAULK, am.x));
      vec3 c = mix(field, vec3(0.130, 0.074, 0.018), step(I, am.y) * step(am.y, W) * step(am.x, L));
      c = mix(c, vec3(0.018, 0.034, 0.062), 1.0 - step(am.y, W) * step(am.x, L));
      c *= 0.66 + 0.40 * id;
      c = mix(c, vec3(0.050, 0.105, 0.040), step(0.955, id) * 0.6 * step(am.y, I) * step(am.x, L));
      c = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))) * 1.5 + 0.012, 0.26 * smoothstep(0.35, 0.8, mid.r) + 0.24 * g.b);
      c *= mix(0.30, 1.0, a.b) * (0.82 + 0.36 * big.r);
      // Dirt trodden in along the joins, and cloth tape over some of them.
      vec2 join = abs(fract(p + 0.5) - 0.5);
      c = mix(c, vec3(0.060, 0.052, 0.040), 0.42 * smoothstep(0.16, 0.0, min(join.x, join.y)) * smoothstep(0.35, 0.75, mid.g));
      vec2 seam = vec2(floor(p.x + 0.5), floor(p.y)); float taped = step(0.90, fract(sin(dot(seam, vec2(27.1, 61.7))) * 7919.3));
      c = mix(c, vec3(0.075, 0.066, 0.044) * (0.8 + 0.4 * mid.r), taped * 0.7 * smoothstep(0.036, 0.030, abs(p.x - seam.x)) * smoothstep(0.49, 0.46, abs(fract(p.y) - 0.5)));
      // Boards under the mats, still marked for badminton.
      float run = p.x / 0.15, board = floor(run), along = p.y / 2.6 + fract(sin(board * 91.7) * 437.5), wide = fwidth(run);
      vec2 w = vec2(board, floor(along)); float each = fract(sin(dot(w, vec2(41.3, 17.9))) * 9437.5), grain = texture2D(tNoise, vec2(p.x * 1.7 + each, p.y * 0.09)).r;
      vec3 wood = mix(vec3(0.155, 0.082, 0.038), vec3(0.250, 0.146, 0.070), 0.55 * grain + 0.45 * each * (1.0 - smoothstep(0.12, 0.45, wide)) + 0.1) * (0.82 + 0.36 * big.g);
      wood *= 1.0 - 0.45 * (1.0 - smoothstep(0.02, 0.05 + wide, min(fract(run), 1.0 - fract(run)))) * (1.0 - smoothstep(0.10, 0.40, wide));
      float old = max(band(am.x - 11.6, 0.022) * step(am.y, 10.4), band(am.y - 9.4, 0.022) * step(am.x, 13.6));
      wood = mix(wood, vec3(0.42, 0.40, 0.34), old * 0.55 * smoothstep(0.3, 0.6, mid.g));
      wood *= 1.0 - 0.55 * exp(-max(0.0, max(am.x - 10.0, am.y - 8.0)) * 14.0) * (1.0 - mats);
      c = mix(wood, c, mats);
      tilt = vec3((a.rg - 0.5) * 0.9 * fade * mats, (1.0 - mats) * -0.20 + 0.10 * g.b * mats);
      float l = courtLines(p, 1.0), keep = 0.97 - 0.22 * g.b - 0.16 * smoothstep(0.62, 0.85, mid.b);
      c = mix(c, vec3(0.90, 0.90, 0.85) * mix(0.55, 1.0, a.b), max(l * keep, 0.50 * names(p, vec4(0.5, 0.1875, 0.25, 0.0625), vec4(0.75, 0.1875, 0.25, 0.0625))));
      return c;
    }`,
  shade: 'vec2(gGround.r * 2.0)',
  fans: (seats, density) => Array.from({ length: seats.length / 4 }, (_, i) => i).filter((i) => seats[i * 4 + 3]! > 0 || hash(i, 8) < density).map((i) => supporter([seats[i * 4]! / SCALE, seats[i * 4 + 1]! / SCALE, seats[i * 4 + 2]! / SCALE], seats[i * 4 + 3]!, i, -1, 0.18, 0.9)),
  manner: {
    row: `${SUPPORTER_ROW} vSun = vec3(0.92, 1.0, 0.98) * 0.72; vSky = vec3(0.16, 0.18, 0.19);`,
    shade: SUPPORTER_SHADE,
    haze: 'c = mix(c, vec3(0.42, 0.45, 0.42), 0.22 * (1.0 - exp(-max(0.0, vFar - 16.0) * 0.020)));',
  },
};
