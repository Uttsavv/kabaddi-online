import { COURT } from '../contract';

const at = (v: number): string => v.toFixed(3);

/** Every painted line of the court, for the fragment shader of any floor. `courtLines(p, wide)` is 1 on the paint. */
export const COURT_LINES = /* glsl */ `
const float L = ${at(COURT.halfLength)}, W = ${at(COURT.halfWidth)}, I = ${at(COURT.halfWidth - COURT.lobby)}, BAULK = ${at(COURT.baulk)}, BONUS = ${at(COURT.bonus)};
float band(float d, float half_) { float w = fwidth(d) * 0.75 + 0.001; return smoothstep(half_ + w, half_ - w, abs(d)); }
float courtLines(vec2 p, float wide) {
  vec2 am = abs(p);
  float inX = step(am.x, L + 0.03), inZ = step(am.y, W + 0.03), field_ = step(am.y, I);
  float l = band(p.x, 0.045 * wide) * inZ;
  l = max(l, band(am.x - BAULK, 0.03 * wide) * field_);
  l = max(l, band(am.x - BONUS, 0.03 * wide) * field_);
  l = max(l, band(am.x - L, 0.035 * wide) * inZ);
  l = max(l, band(am.y - W, 0.035 * wide) * inX);
  return max(l, band(am.y - I, 0.03 * wide) * inX);
}`;
