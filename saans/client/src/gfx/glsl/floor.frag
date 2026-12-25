#version 300 es
precision highp float;
precision highp int;
in vec3 v_world;
uniform vec3 u_eye;
uniform vec3 u_half[2];
uniform float u_ink;
uniform float u_zone;
uniform float u_flip;
uniform float u_bonus;
uniform float u_lobby;
uniform float u_time;
uniform vec3 u_paper;
uniform sampler2D u_sign;
out vec4 frag;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float bar(float d, float w) {
  float a = fwidth(d) * 0.8 + 1e-4;
  return 1.0 - smoothstep(w - a, w + a, abs(d));
}

void main() {
  vec2 p = v_world.xz;
  vec2 a = abs(p);
  float rough = (noise(p * 9.0) - 0.5) * 0.05 * u_ink;
  float inside = step(a.x, 5.0) * step(a.y, 6.5);
  vec3 mat = p.y > 0.0 ? u_half[1] : u_half[0];
  float lobby = step(4.0, a.x) * inside;
  mat = mix(mat, mix(vec3(0.62, 0.20, 0.14), vec3(0.92, 0.46, 0.18), u_lobby), lobby * 0.85);
  vec2 seam = abs(fract(p) - 0.5);
  mat *= 1.0 - 0.07 * smoothstep(0.485, 0.497, max(seam.x, seam.y));
  mat *= 0.97 + 0.06 * noise(p * vec2(1.3, 40.0));
  vec3 rim = vec3(0.045, 0.23, 0.25) * (0.92 + 0.1 * step(0.5, fract((p.x + p.y) * 0.25)));
  vec3 color = mix(rim, mat, inside);

  float along_x = step(a.x, 5.025);
  float lines = 0.0;
  lines = max(lines, bar(p.y + rough, 0.035) * along_x);
  lines = max(lines, bar(a.y - 3.75 + rough, 0.025) * along_x);
  lines = max(lines, bar(a.y - 4.75 + rough, 0.025) * along_x * step(a.x, 4.0));
  lines = max(lines, bar(a.x - 4.0 + rough, 0.025) * step(a.y, 6.5));
  lines = max(lines, bar(a.x - 5.0 + rough, 0.035) * step(a.y, 6.535));
  lines = max(lines, bar(a.y - 6.5 + rough, 0.035) * along_x);
  float bonus = bar(p.y - u_bonus, 0.05) * step(a.x, 4.0) * step(0.1, u_bonus);

  vec2 s = vec2(p.x * -u_flip, p.y * u_flip);
  vec2 uv = vec2(s.x / 7.0 + 0.5, (s.y + 8.35) / 2.2 + 0.5);
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    float t = texture(u_sign, uv).a;
    color = mix(color, vec3(0.96, 0.78, 0.36), t * 0.85);
  }

  vec3 view = normalize(v_world - u_eye);
  vec3 bounce = vec3(view.x, abs(view.y), view.z);
  vec2 roof = p + bounce.xz * (8.5 / max(bounce.y, 0.05));
  vec2 lamp = abs(fract(roof / vec2(4.0, 5.0)) - 0.5) * vec2(4.0, 5.0);
  float shine = smoothstep(1.3, 0.1, length(lamp * vec2(1.0, 0.45))) * smoothstep(18.0, 11.0, abs(roof.x)) * smoothstep(30.0, 18.0, abs(roof.y));
  float glance = pow(1.0 - abs(view.y), 2.2);
  color += vec3(1.0, 0.86, 0.6) * shine * (0.10 + 0.34 * glance) * (1.0 - u_ink);
  float far = length(p);
  color *= mix(1.0, 0.30, smoothstep(8.0, 17.0, far));

  color = mix(color, vec3(1.0, 0.97, 0.88), lines * 0.94);
  color = mix(color, vec3(1.0, 0.32, 0.12), bonus * (0.65 + 0.35 * sin(u_time * 5.0)));

  vec3 deep = mix(vec3(0.010, 0.016, 0.055), color * vec3(0.10, 0.14, 0.34), 0.8);
  deep += lines * vec3(0.25, 0.55, 1.0) * 0.9;
  color = mix(color, deep, u_zone * (1.0 - u_ink));

  float fade = smoothstep(4.0, 11.0, distance(p, u_eye.xz * 0.35));
  vec3 page = mix(u_paper, vec3(0.05), lines * (1.0 - fade) * step(0.32, noise(p * vec2(26.0, 7.0))));
  color = mix(color, page, u_ink);
  frag = vec4(color, 1.0);
}
