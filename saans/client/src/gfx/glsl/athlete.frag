#version 300 es
precision highp float;
precision highp int;
in vec3 v_rest;
in vec3 v_normal;
in vec3 v_rest_normal;
in vec3 v_world;
flat in int v_cloth;
uniform vec3 u_eye;
uniform vec3 u_light;
uniform vec3 u_skin;
uniform vec3 u_kit;
uniform vec3 u_trim;
uniform vec3 u_shorts;
uniform vec3 u_hair;
uniform vec3 u_shoe;
uniform vec4 u_aura;
uniform float u_ink;
uniform float u_zone;
uniform int u_pass;
uniform int u_face;
uniform sampler2D u_atlas;
out vec4 frag;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

vec4 tile(vec2 uv, vec2 cell) {
  vec2 inside = clamp(uv, 0.004, 0.996);
  return texture(u_atlas, (cell + inside) / vec2(3.0, 2.0));
}

// Cloth meshes run past their hems; the exact edge is cut here so it stays sharp at any distance.
bool trimmed(vec3 r) {
  if (v_cloth == 1) {
    float cuff = dot(vec3(abs(r.x), r.y, r.z) - vec3(0.186, 1.452, -0.018), vec3(0.8, -0.6, 0.0));
    float neck = length(vec3(r.x, (r.y - 1.545) * 0.85, r.z + 0.004));
    return (cuff > 0.142 && abs(r.x) > 0.22) || neck < 0.080 || r.y < 0.892;
  }
  return v_cloth == 2 && r.y - abs(r.x) * 0.12 < 0.645;
}

void main() {
  if (trimmed(v_rest)) discard;
  if (u_pass == 2) { frag = vec4(mix(vec3(0.16, 0.05, 0.12), vec3(0.05), u_ink), mix(0.42, 0.85, u_ink)); return; }
  vec3 ink = vec3(0.045, 0.035, 0.06);
  if (u_pass == 1) {
    vec3 line = mix(ink, u_aura.rgb, u_aura.a * u_zone);
    frag = vec4(line, 1.0);
    return;
  }
  vec3 n = normalize(v_normal);
  if (!gl_FrontFacing && (v_cloth == 1 || v_cloth == 2)) { frag = vec4(mix((v_cloth == 1 ? u_kit : u_shorts) * vec3(0.30, 0.26, 0.38), ink, u_ink), 1.0); return; }
  vec3 view = normalize(u_eye - v_world);
  vec3 r = v_rest;
  float side = sign(r.x);
  vec3 base = u_skin;
  float gloss = 0.0;
  float bias = 0.0;
  if (v_cloth == 1) {
    base = u_kit;
    float flank = step(abs(r.z + 0.006), 0.030 + max(1.12 - r.y, 0.0) * 0.12) * step(0.45, abs(v_rest_normal.x)) * step(r.y, 1.31) * step(abs(r.x), 0.2);
    float along = dot(vec3(abs(r.x), r.y, r.z) - vec3(0.186, 1.452, -0.018), vec3(0.8, -0.6, 0.0));
    float cuff = step(0.122, along) * step(0.22, abs(r.x));
    float collar = 1.0 - smoothstep(0.093, 0.0945, length(vec3(r.x, (r.y - 1.545) * 0.85, r.z + 0.004)));
    float hem = step(r.y, 0.910);
    base = mix(base, u_trim, max(max(flank, cuff), max(collar, hem)));
    if (v_rest_normal.z > 0.1) {
      vec4 d = tile(vec2(r.x / 0.24 + 0.5, (1.46 - r.y) / 0.24), vec2(1.0, 1.0));
      base = mix(base, d.rgb / max(d.a, 0.01), d.a);
    } else if (v_rest_normal.z < -0.1) {
      vec4 d = tile(vec2(0.5 - r.x / 0.30, (1.47 - r.y) / 0.30), vec2(2.0, 1.0));
      base = mix(base, d.rgb / max(d.a, 0.01), d.a);
    }
  } else if (v_cloth == 2) {
    base = mix(u_shorts, u_trim, step(abs(r.z + 0.004), 0.026) * step(0.4, v_rest_normal.x * side) * step(0.12, abs(r.x)));
  } else if (v_cloth == 3) {
    float top = r.y - 0.11 + max(r.z, 0.0) * 0.42;
    base = mix(u_shoe, u_kit, step(0.0, r.y - 0.122));
    base = mix(base, u_shorts, step(r.y, 0.052) * step(0.10, r.z) + step(r.z, -0.045) * step(r.y, 0.10));
    base = mix(base, u_shorts, step(0.0, top) * step(0.025, r.z) * step(0.42, fract(r.z * 42.0)) * step(abs(r.x) - 0.11, 0.022) * step(-0.022, abs(r.x) - 0.115));
    base = r.y < 0.024 ? vec3(0.95, 0.90, 0.80) : r.y < 0.029 ? vec3(0.1, 0.07, 0.1) : base;
  } else if (v_cloth == 4) {
    base = u_hair;
    float band = smoothstep(0.04, 0.0, abs(n.y * 0.6 + view.y * 0.4 - 0.52 - 0.05 * sin(r.x * 160.0 + r.z * 130.0)));
    gloss = band * 0.12;
  } else if (v_cloth == 5) {
    bias = 0.16;
    vec2 uv = vec2(0.5 - r.x / 0.17, (1.80 - r.y) / 0.20);
    if (v_rest_normal.z > 0.05 && uv.y > 0.0 && uv.y < 1.0 && uv.x > 0.0 && uv.x < 1.0) {
      vec4 d = tile(uv, vec2(float(u_face % 3), float(u_face / 3)));
      base = mix(base, d.rgb / max(d.a, 0.01), d.a);
    }
  } else if (v_cloth == 6) {
    base = vec3(0.09, 0.09, 0.13);
  }

  float light = dot(n, u_light) * 0.5 + 0.5 + bias;
  float grain = noise(vec2(r.x * 34.0 + r.y * 21.0 + r.z * 27.0, r.y * 150.0 - r.x * 90.0));
  float lit = smoothstep(0.475, 0.525, light);
  vec3 shade = base * mix(vec3(0.56, 0.46, 0.66), vec3(0.38, 0.42, 0.75), u_zone);
  vec3 color = mix(shade, base * vec3(1.06, 1.02, 0.95), lit);
  color += gloss * lit;
  float edge = 1.0 - max(dot(n, view), 0.0);
  float back = smoothstep(0.62, 0.70, edge) * smoothstep(-0.1, 0.5, dot(n, normalize(vec3(-u_light.x, 0.35, -u_light.z))));
  if (v_cloth == 4) back *= 0.35;
  color += back * mix(vec3(0.42, 0.34, 0.20), vec3(0.2, 0.35, 0.8), u_zone);
  color = mix(color, u_aura.rgb * 1.2, smoothstep(0.45, 0.95, edge) * u_aura.a * 0.8);

  float brush = light + (grain - 0.5) * 0.42;
  float dark = 1.0 - smoothstep(0.36, 0.39, brush);
  float half_tone = (1.0 - smoothstep(0.50, 0.52, light)) * step(0.62, grain);
  vec3 inked = mix(base * 1.04, ink, max(dark, half_tone));
  color = mix(color, inked, u_ink);
  frag = vec4(color, 1.0);
}
