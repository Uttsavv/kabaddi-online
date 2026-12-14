// Pure lighting model for the Lighting tab: colour temperature, sun direction,
// per-backdrop defaults, range clamps and presets. No DOM, no three.js.

const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
const D2R = Math.PI / 180;
const wrap = (a) => (a >= 0 && a < 360 ? a : ((a % 360) + 360) % 360);

// Tanner Helland's black-body fit, sRGB 0..1. Good to a few percent between 1000 K and 40000 K.
export function kelvinToRgb(k) {
  const t = clamp(k, 1000, 40000, 6500) / 100;
  let r, g, b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return [r, g, b].map((c) => Math.min(255, Math.max(0, c)) / 255);
}

// Unit vector from the court centre towards the sun. Azimuth 0 points at +Z
// (towards the camera's usual side), 90 at +X; elevation 90 is straight up.
export function sunDirection(azimuthDeg, elevationDeg) {
  const a = azimuthDeg * D2R, e = elevationDeg * D2R;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
}

export function azElFromVector(x, y, z) {
  const az = Math.atan2(x, z) / D2R, el = Math.atan2(y, Math.hypot(x, z)) / D2R;
  return { az: +wrap(az).toFixed(1), el: +el.toFixed(1) };
}

export const IBL_MODES = { none: 'None', studio: 'Studio room', sky: 'Procedural sky' };
export const SHADOW_SIZES = [512, 1024, 2048, 4096];

// What the backdrop already does, as a lighting look, so pressing "Customise" starts
// from the arena's own light instead of a jump. arena null = the workbench's studio void.
export function lightingDefaults(arena) {
  const studio = !arena;
  const sunPos = studio ? [-4, 9, 6] : [-4, 12, 6];
  const { az, el } = azElFromVector(...sunPos);
  const rimV = studio ? [5, 5, -7] : [6, 8, -8];
  const rim = { intensity: studio ? 0.9 : arena.venue === 'tv' ? 0.8 : 0, color: '#9fb8ff', ...azElFromVector(...rimV) };
  return {
    sun: { az, el, intensity: studio ? 2.2 : +arena.sun || 0, kelvin: 6500, tint: '#ffffff' },
    sky: { sky: studio ? '#dfe8ff' : hex(arena.sky, '#ffffff'), ground: studio ? '#3a2a20' : hex(arena.ground, '#444444'), intensity: studio ? 1.1 : +arena.hemi || 0 },
    rim,
    ibl: { mode: 'none', intensity: 1, background: false, turbidity: 4, rayleigh: 1.5 },
    shadows: { on: false, size: 2048, radius: 3, bias: -0.0005, normalBias: 0.02, darkness: 0.45 },
    probe: { sh: null, intensity: 1, replacesSky: true },
  };
}

const num = (o, k, lo, hi, d) => clamp(o?.[k], lo, hi, d[k]);

// Fills missing fields from base and clamps every range. Never throws on junk.
export function sanitize(look, base = lightingDefaults(null)) {
  const L = look && typeof look === 'object' ? look : {};
  const s = L.sun || {}, k = L.sky || {}, r = L.rim || {}, i = L.ibl || {}, h = L.shadows || {}, p = L.probe || {};
  const B = base;
  const sh = Array.isArray(p.sh) && p.sh.length === 27 && p.sh.every((v) => Number.isFinite(+v)) ? p.sh.map((v) => clamp(v, -50, 50, 0)) : null;
  return {
    sun: { az: wrap(num(s, 'az', -720, 720, B.sun)), el: num(s, 'el', 1, 89, B.sun), intensity: num(s, 'intensity', 0, 10, B.sun), kelvin: num(s, 'kelvin', 1000, 15000, B.sun), tint: hex(s.tint, B.sun.tint) },
    sky: { sky: hex(k.sky, B.sky.sky), ground: hex(k.ground, B.sky.ground), intensity: num(k, 'intensity', 0, 5, B.sky) },
    rim: { intensity: num(r, 'intensity', 0, 5, B.rim), color: hex(r.color, B.rim.color), az: wrap(num(r, 'az', -720, 720, B.rim)), el: num(r, 'el', 1, 89, B.rim) },
    ibl: { mode: IBL_MODES[i.mode] ? i.mode : B.ibl.mode, intensity: num(i, 'intensity', 0, 3, B.ibl), background: i.background == null ? B.ibl.background : !!i.background, turbidity: num(i, 'turbidity', 0.5, 20, B.ibl), rayleigh: num(i, 'rayleigh', 0, 4, B.ibl) },
    shadows: { on: h.on == null ? B.shadows.on : !!h.on, size: SHADOW_SIZES.includes(+h.size) ? +h.size : B.shadows.size, radius: num(h, 'radius', 0, 10, B.shadows), bias: num(h, 'bias', -0.01, 0.01, B.shadows), normalBias: num(h, 'normalBias', 0, 0.2, B.shadows), darkness: num(h, 'darkness', 0, 1, B.shadows) },
    probe: { sh, intensity: num(p, 'intensity', 0, 3, B.probe), replacesSky: p.replacesSky == null ? B.probe.replacesSky : !!p.replacesSky },
  };
}

// The shadow map a tier can afford: never above the tier's size, none on 'low'.
export function shadowSizeFor(look, tierShadowMap) {
  if (!look.shadows.on || !(tierShadowMap > 0)) return 0;
  return Math.min(look.shadows.size, tierShadowMap);
}

export const PRESETS = {
  noon: { name: 'Noon', look: { sun: { az: 200, el: 72, intensity: 3, kelvin: 5800, tint: '#ffffff' }, sky: { sky: '#cfe3ff', ground: '#6b5a45', intensity: 0.5 }, rim: { intensity: 0 }, ibl: { mode: 'sky', intensity: 0.8, turbidity: 3, rayleigh: 1.2 }, shadows: { on: true, radius: 2, darkness: 0.5 } } },
  golden: { name: 'Golden hour', look: { sun: { az: 250, el: 12, intensity: 2.4, kelvin: 2900, tint: '#ffffff' }, sky: { sky: '#ffc89a', ground: '#4a3020', intensity: 0.6 }, rim: { intensity: 0.5, color: '#7f9cff', az: 70, el: 25 }, ibl: { mode: 'sky', intensity: 0.5, turbidity: 8, rayleigh: 2.5 }, shadows: { on: true, radius: 3, darkness: 0.45 } } },
  floodlit: { name: 'Floodlit night', look: { sun: { az: 20, el: 68, intensity: 3.2, kelvin: 4600, tint: '#ffffff' }, sky: { sky: '#26305a', ground: '#0a0a10', intensity: 0.35 }, rim: { intensity: 1.2, color: '#9fb8ff', az: 160, el: 35 }, ibl: { mode: 'studio', intensity: 0.5, background: false }, shadows: { on: true, radius: 4, darkness: 0.55 } } },
  overcast: { name: 'Overcast', look: { sun: { az: 200, el: 55, intensity: 0.8, kelvin: 7000, tint: '#ffffff' }, sky: { sky: '#dfe6ee', ground: '#5a5a55', intensity: 1.1 }, rim: { intensity: 0 }, ibl: { mode: 'sky', intensity: 1, turbidity: 20, rayleigh: 0.5 }, shadows: { on: true, radius: 8, darkness: 0.25 } } },
};

// Sets several fields at once; anything the preset doesn't name (baked probe, bias) is kept.
export function applyPreset(look, name, base) {
  const P = PRESETS[name]; if (!P) return sanitize(look, base);
  const cur = sanitize(look, base), out = {};
  for (const k of Object.keys(cur)) out[k] = { ...cur[k], ...(P.look[k] || {}) };
  return sanitize(out, base);
}

// Tight orthographic bounds for a directional shadow camera looking at the origin
// from direction dir, covering the box |x|<=hx, |z|<=hz, 0<=y<=h. Mirrors
// Object3D.lookAt for cameras (z axis = towards the light, up = +Y).
export function fitShadowBox(dir, hx, hz, h, dist) {
  let [zx, zy, zz] = dir; const zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
  let xx = zz, xy = 0, xz = -zx; const xl = Math.hypot(xx, xz) || 1; xx /= xl; xz /= xl; // up × z
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx; // z × x
  let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity, n = Infinity, f = -Infinity;
  for (const cx of [-hx, hx]) for (const cy of [0, h]) for (const cz of [-hz, hz]) {
    const px = cx - zx * dist, py = cy - zy * dist, pz = cz - zz * dist; // relative to the light
    const u = px * xx + py * xy + pz * xz, v = px * yx + py * yy + pz * yz, w = -(px * zx + py * zy + pz * zz);
    l = Math.min(l, u); r = Math.max(r, u); b = Math.min(b, v); t = Math.max(t, v); n = Math.min(n, w); f = Math.max(f, w);
  }
  return { left: l, right: r, bottom: b, top: t, near: Math.max(0.1, n - 1), far: f + 1 };
}
