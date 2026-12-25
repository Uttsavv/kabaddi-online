#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec4 a_color;
layout(location=2) in vec2 a_uv;
layout(location=3) in float a_kind;
uniform mat4 u_vp;
out vec4 v_color;
out vec2 v_uv;
flat out int v_kind;
void main() {
  v_color = a_color;
  v_uv = a_uv;
  v_kind = int(a_kind + 0.5);
  gl_Position = u_vp * vec4(a_pos, 1.0);
}
