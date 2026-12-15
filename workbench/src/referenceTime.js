// All times are seconds. Preserve hundredths when a reviewed range is edited.
export function fmtT(seconds = 0) {
  const n = Math.round(Math.max(0, seconds) * 100);
  const ss = ((n % 6000) / 100).toFixed(2).padStart(5, '0').replace(/\.00$/, '');
  return Math.floor(n / 6000) + ':' + ss;
}

export function parseT(value) {
  const m = String(value).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m || (m[1] && +m[2] >= 60)) return NaN;
  return +(m[1] || 0) * 60 + +m[2];
}

// Use the cue only with its own clip. Changing a slot to mocap must not
// transfer a hand-authored contact time onto a different animation.
export function referenceTime(v, slot, duration) {
  const start = v.start || 0;
  const end = v.end > start ? v.end : start + duration;
  const pin = v.clipTime / (slot?.speed || 1);
  const anchored = v.check === 'eye' && v.clip && slot?.clip === v.clip &&
    v.cue > start && v.cue < end && pin > 0 && pin < duration;
  function map(t, a, b, c, x, y, z) {
    if (t <= a) return x;
    if (t >= c) return z;
    if (!anchored) return x + (t-a)/(c-a)*(z-x);
    return t <= b ? x + (t-a)/(b-a)*(y-x) : y + (t-b)/(c-b)*(z-y);
  }
  return {
    anchored: !!anchored, start, end,
    animation: t => map(t, start, v.cue, end, 0, pin, duration),
    video: t => map(t, 0, pin, duration, start, v.cue, end)
  };
}
