#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_color;
layout(location=2) in vec2 a_uv;
layout(location=3) in float a_kind;
uniform mat4 u_vp;
uniform float u_time;
uniform float u_hype;
out vec3 v_color;
out vec2 v_uv;
out vec3 v_world;
flat out float v_kind;
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  vec3 p = a_pos;
  if (a_kind > 1.5) {
    float seed = floor(a_kind) - 2.0;
    float beat = sin(u_time * (5.0 + 3.0 * hash(seed)) + seed);
    p.y += abs(beat) * u_hype * (0.05 + 0.20 * hash(seed + 7.0));
  }
  v_color = a_color;
  v_uv = a_uv;
  v_world = p;
  v_kind = a_kind;
  gl_Position = u_vp * vec4(p, 1.0);
}
