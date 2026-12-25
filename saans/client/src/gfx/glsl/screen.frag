#version 300 es
precision highp float;
precision highp int;
in vec2 v_uv;
uniform int u_mode;
uniform vec4 u_color;
uniform vec4 u_color2;
uniform vec2 u_centre;
uniform float u_amount;
uniform float u_time;
uniform float u_aspect;
out vec4 frag;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 q = (v_uv - u_centre) * vec2(u_aspect, 1.0);
  float r = length(q);
  float tick = floor(u_time * 14.0);
  if (u_mode == 0) {
    float ang = atan(q.y, q.x) / 6.28318 + 0.5;
    float n = noise(vec2(ang * 130.0, tick * 7.3)) * 0.65 + noise(vec2(ang * 47.0, tick * 3.1)) * 0.35;
    float reach = mix(0.95, 0.42, u_amount) + 0.25 * noise(vec2(ang * 90.0, tick));
    float a = smoothstep(0.60, 0.68, n) * smoothstep(reach, reach + 0.22, r);
    a *= u_color.a * u_amount;
    frag = vec4(u_color.rgb * a, a);
  } else if (u_mode == 1) {
    float a = u_color.a;
    frag = vec4(u_color.rgb * a, a);
  } else if (u_mode == 2) {
    vec2 w = v_uv * 2.0 - 1.0;
    float a = smoothstep(0.65, 1.75, length(w * vec2(0.95, 1.05))) * u_color.a;
    frag = vec4(u_color.rgb * a, a);
  } else {
    float y = v_uv.y + (noise(vec2(v_uv.x * 3.0, tick)) - 0.5) * 0.02;
    float streak = noise(vec2(v_uv.x * 2.2 - u_time * 9.0, floor(y * 46.0) * 3.7));
    vec3 c = mix(u_color.rgb, u_color2.rgb, smoothstep(0.55, 0.62, streak));
    frag = vec4(c, 1.0);
  }
}
