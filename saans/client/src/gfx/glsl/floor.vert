#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 a_pos;
uniform mat4 u_vp;
out vec3 v_world;
void main() {
  v_world = vec3(a_pos.x * 26.0, 0.0, a_pos.y * 26.0);
  gl_Position = u_vp * vec4(v_world, 1.0);
}
