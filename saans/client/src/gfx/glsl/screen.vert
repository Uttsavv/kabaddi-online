#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 a_pos;
uniform vec4 u_rect;
uniform float u_slant;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  vec2 p = mix(u_rect.xy, u_rect.zw, v_uv);
  p.y += u_slant * a_pos.x;
  gl_Position = vec4(p, 0.0, 1.0);
}
