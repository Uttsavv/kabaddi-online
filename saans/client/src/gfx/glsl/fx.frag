#version 300 es
precision highp float;
precision highp int;
in vec4 v_color;
in vec2 v_uv;
flat in int v_kind;
out vec4 frag;
void main() {
  vec2 q = v_uv * 2.0 - 1.0;
  float a = 1.0;
  float add = 0.0;
  if (v_kind == 1) {
    float d = length(q);
    a = pow(max(1.0 - d, 0.0), 2.2) + 0.5 * smoothstep(0.24, 0.16, d);
    add = 1.0;
  } else if (v_kind == 2) {
    float w = sin(v_uv.x * 3.14159);
    a = smoothstep(w, w * 0.72, abs(q.y)) * w;
  } else if (v_kind == 3) {
    float d = length(q + 0.12 * vec2(sin(q.y * 7.0), cos(q.x * 6.0)));
    a = smoothstep(0.95, 0.80, d);
  } else if (v_kind == 4) {
    float d = length(q);
    a = smoothstep(0.98, 0.90, d) * (0.25 + 0.75 * smoothstep(0.62, 0.80, d)) + smoothstep(0.24, 0.16, length(q - vec2(-0.35, 0.35)));
  } else if (v_kind == 5) {
    float d = length(q);
    a = smoothstep(1.0, 0.96, d) * smoothstep(v_uv.y * 0.0 + 0.80, 0.84, d);
  }
  a = clamp(a, 0.0, 1.0) * v_color.a;
  frag = vec4(v_color.rgb * a, a * (1.0 - add));
}
