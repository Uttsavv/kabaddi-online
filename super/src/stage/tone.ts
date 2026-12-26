/** How bright light turns into colour on the screen, wherever a man is shown. */
export const FILM = /* glsl */`
vec3 film(vec3 x) {
  x *= 0.82;
  float peak = max(max(x.r, x.g), max(x.b, 1e-4));
  vec3 a = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  float m = (peak * (2.51 * peak + 0.03)) / (peak * (2.43 * peak + 0.59) + 0.14);
  vec3 hue = mix(x / peak, vec3(1.0), 0.92 * smoothstep(1.6, 9.0, peak));
  return clamp(mix(a, hue * m, 0.72), 0.0, 1.0);
}
`;
