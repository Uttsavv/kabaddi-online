#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_normal;
layout(location=2) in float a_cloth;
layout(location=3) in uvec4 a_bones;
layout(location=4) in vec4 a_weights;
uniform mat4 u_vp;
uniform vec4 u_bones[75];
uniform vec3 u_eye;
uniform vec3 u_light;
uniform vec2 u_resolution;
uniform float u_line;
uniform int u_pass;
out vec3 v_rest;
out vec3 v_normal;
out vec3 v_rest_normal;
out vec3 v_world;
flat out int v_cloth;

void main() {
  vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    int b = int(a_bones[i]) * 3;
    r0 += u_bones[b] * a_weights[i];
    r1 += u_bones[b + 1] * a_weights[i];
    r2 += u_bones[b + 2] * a_weights[i];
  }
  vec4 p = vec4(a_pos, 1.0);
  vec3 world = vec3(dot(r0, p), dot(r1, p), dot(r2, p));
  vec3 n = normalize(vec3(dot(r0.xyz, a_normal), dot(r1.xyz, a_normal), dot(r2.xyz, a_normal)));
  v_rest = a_pos;
  v_rest_normal = a_normal;
  v_normal = n;
  v_cloth = int(a_cloth + 0.5);
  if (u_pass == 2) {
    float h = max(world.y, 0.0);
    world = vec3(world.x - u_light.x / u_light.y * h, 0.012, world.z - u_light.z / u_light.y * h);
  }
  v_world = world;
  gl_Position = u_vp * vec4(world, 1.0);
  if (u_pass == 1) {
    vec4 q = u_vp * vec4(world + n * 0.01, 1.0);
    vec2 dir = (q.xy / q.w - gl_Position.xy / gl_Position.w) * u_resolution;
    dir /= max(length(dir), 1e-4);
    float rough = 0.75 + 0.5 * fract(sin(dot(floor(a_pos * 55.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
    float px = u_line * clamp(5.0 / gl_Position.w, 0.35, 2.4) * rough;
    if (v_cloth == 5) px *= 0.75;
    gl_Position.xy += dir * px * 2.0 / u_resolution * gl_Position.w;
    gl_Position.z += 0.0006 * gl_Position.w;
  }
}
