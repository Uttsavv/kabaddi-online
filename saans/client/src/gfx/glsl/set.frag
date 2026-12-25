#version 300 es
precision highp float;
precision highp int;
in vec3 v_color;
in vec2 v_uv;
in vec3 v_world;
flat in float v_kind;
uniform float u_ink;
uniform float u_zone;
uniform float u_time;
uniform float u_hype;
uniform vec3 u_paper;
uniform sampler2D u_boards;
out vec4 frag;
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  vec3 color = v_color;
  float glow = 0.0;
  if (v_kind > 1.5) {
    float seed = floor(v_kind) - 2.0;
    vec2 q = v_uv * 2.0 - 1.0;
    float head = length((q - vec2(0.0, 0.34)) * vec2(1.9, 1.5)) - 0.42;
    float body = max(abs(q.x) - 0.62 + max(q.y + 0.25, 0.0) * 0.9, q.y + 0.02);
    float up = step(0.55, hash(seed + 3.0)) * smoothstep(0.25, 0.7, u_hype);
    float arm = min(abs(q.x - 0.62 - q.y * 0.15), abs(q.x + 0.62 + q.y * 0.15)) - 0.10;
    arm = max(arm, -q.y - 0.3);
    float d = min(head, body);
    if (up > 0.5) d = min(d, arm);
    if (d > 0.0) discard;
    if (head < 0.0) color = mix(vec3(0.42, 0.26, 0.18), vec3(0.20, 0.12, 0.10), hash(seed + 1.0)) * (q.y > 0.48 ? 0.25 : 1.0);
    color *= 0.55 + 0.25 * step(0.0, q.x - 0.1);
  } else if (v_kind > 0.5) {
    vec4 t = texture(u_boards, vec2(v_uv.x + u_time * 0.012, v_uv.y));
    color = mix(v_color, vec3(1.0, 0.93, 0.78), t.a);
    glow = 0.5;
  }
  float far = length(v_world.xz);
  color *= mix(1.0, 0.45, smoothstep(9.0, 22.0, far));
  color = mix(color, color * vec3(0.08, 0.10, 0.26) + vec3(0.004, 0.008, 0.03) + glow * color * 0.15, u_zone);
  frag = vec4(mix(color, u_paper, u_ink), 1.0);
}
