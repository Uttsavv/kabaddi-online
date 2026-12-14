// Post-process volume: pure data and maths (no DOM, no three), so node tests can cover it.
// D.looks[backdropKey].post holds one PostSettings object; absent means "today's rendering".

export const TONES = [['none', 'None'], ['aces', 'ACES Filmic'], ['agx', 'AgX'], ['neutral', 'Neutral'], ['reinhard', 'Reinhard'], ['cineon', 'Cineon']];
export const AA = [['none', 'Off'], ['fxaa', 'FXAA'], ['smaa', 'SMAA']];

export const DEFAULT_POST = Object.freeze({
  tone: 'aces', exposure: 1,
  grade: { temperature: 0, tint: 0, contrast: 1, saturation: 1, vibrance: 0, lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1] },
  vignette: 0, grain: 0,
  bloom: { on: false, threshold: 0.85, strength: 0.6, radius: 0.4 },
  ao: { on: false, intensity: 1, radius: 0.25 },
  aa: 'none',
  ssr: { on: false, maxDistance: 4, thickness: 0.02, opacity: 0.5 },
});

const clone = (o) => JSON.parse(JSON.stringify(o));
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function fill(def, v) {
  if (Array.isArray(def)) return def.map((d, i) => (Array.isArray(v) && typeof v[i] === 'number' && isFinite(v[i]) ? v[i] : d));
  if (isObj(def)) { const o = {}; for (const k of Object.keys(def)) o[k] = fill(def[k], isObj(v) ? v[k] : undefined); return o; }
  return typeof v === typeof def && (typeof v !== 'number' || isFinite(v)) ? v : def;
}
// Older or partial saves: every missing or malformed field falls back to the default.
export function normalizePost(p) {
  const o = fill(DEFAULT_POST, p);
  if (!TONES.some(([k]) => k === o.tone)) o.tone = DEFAULT_POST.tone;
  if (!AA.some(([k]) => k === o.aa)) o.aa = DEFAULT_POST.aa;
  return o;
}
// The starting point of "Customise": identical to what the backdrop renders today.
export function basePost(tone) { const o = clone(DEFAULT_POST); o.tone = tone; return o; }

const P = (o) => normalizePost(o);
export const PRESETS = {
  broadcast: { name: 'Broadcast', note: 'Clean TV look, a touch of contrast', post: P({ tone: 'aces', exposure: 1.05, grade: { contrast: 1.08, saturation: 1.05, vibrance: 0.1 }, vignette: 0.12, bloom: { on: true, threshold: 0.9, strength: 0.35, radius: 0.3 }, aa: 'smaa' }) },
  anime: { name: 'Anime', note: 'Punchy colour, flat toon friendly', post: P({ tone: 'neutral', exposure: 1.1, grade: { contrast: 1.12, saturation: 1.2, vibrance: 0.35, lift: [0.02, 0.02, 0.04] }, bloom: { on: true, threshold: 0.75, strength: 0.8, radius: 0.5 }, aa: 'smaa' }) },
  cinematic: { name: 'Cinematic', note: 'Teal shadows, warm skin, vignette', post: P({ tone: 'agx', exposure: 1.15, grade: { temperature: 0.1, contrast: 1.2, saturation: 1.08, lift: [-0.03, 0, 0.03], gamma: [1, 1, 1.02], gain: [1.08, 1, 0.9] }, vignette: 0.4, grain: 0.15, bloom: { on: true, threshold: 0.8, strength: 0.5, radius: 0.6 }, ao: { on: true }, aa: 'smaa' }) },
  neutral: { name: 'Neutral', note: 'Khronos neutral tone map, no grade', post: P({ tone: 'neutral', aa: 'fxaa' }) },
};

// ------------------------------------------------------------ tier policy
// low: no composer (tone map + exposure on the renderer, vignette as a CSS layer).
// mid: one full-screen pass (the combined grade) plus optional FXAA.
// high: everything.
export const TIER_POLICY = {
  low: { composer: false, grade: false, vignette: 'css', grain: false, aa: ['none'], bloom: false, ao: false, ssr: false },
  mid: { composer: true, grade: true, vignette: 'shader', grain: true, aa: ['none', 'fxaa'], bloom: false, ao: false, ssr: false },
  high: { composer: true, grade: true, vignette: 'shader', grain: true, aa: ['none', 'fxaa', 'smaa'], bloom: true, ao: true, ssr: true },
};
export const policyOf = (tier) => TIER_POLICY[tier] || TIER_POLICY.high;

export function gradeIsIdentity(g) {
  return g.temperature === 0 && g.tint === 0 && g.contrast === 1 && g.saturation === 1 && g.vibrance === 0 &&
    g.lift.every((v) => v === 0) && g.gamma.every((v) => v === 1) && g.gain.every((v) => v === 1);
}

// What the frame needs on this tier. passes is the composer chain in order; 'grade' also does
// the output transform (tone map + sRGB), so it is present whenever a composer runs.
export function planPasses(post, tier, { compare = false } = {}) {
  const pol = policyOf(tier);
  const out = { tier, composer: false, passes: [], cssVignette: 0, lut: false };
  if (!post) return out;
  const p = normalizePost(post);
  if (!pol.composer) { out.cssVignette = p.vignette; return out; }
  const lut = !gradeIsIdentity(p.grade);
  const fx = [];
  if (pol.ssr && p.ssr.on) fx.push('ssr');
  if (pol.ao && p.ao.on) fx.push('ao');
  if (pol.bloom && p.bloom.on) fx.push('bloom');
  let aa = p.aa;
  if (!pol.aa.includes(aa)) aa = aa !== 'none' && pol.aa.includes('fxaa') ? 'fxaa' : 'none';
  const need = lut || p.vignette > 0 || (pol.grain && p.grain > 0) || fx.length || aa !== 'none' || compare;
  if (!need) return out;
  out.composer = true; out.lut = lut;
  out.passes = [fx.includes('ssr') ? 'ssr' : 'render', ...fx.filter((f) => f !== 'ssr'), 'grade', ...(aa !== 'none' ? [aa] : [])];
  return out;
}
// Full-screen passes beyond drawing the scene and anti-aliasing: the mid-tier budget is 1.
export const fullscreenCount = (plan) => plan.passes.filter((p) => !['render', 'fxaa', 'smaa'].includes(p)).length;

// ------------------------------------------------------------ colour grade
const LUMA = [0.2126, 0.7152, 0.0722];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// Display-referred grade (after tone mapping, sRGB-encoded), the space a .cube LUT works in.
export function gradeColor(rgb, g) {
  let [r, gr, b] = rgb;
  // White balance: warm/cool on the red-blue axis, tint on green-magenta.
  r *= 1 + 0.2 * g.temperature; b *= 1 - 0.2 * g.temperature; gr *= 1 - 0.2 * g.tint;
  let c = [r, gr, b].map((v, i) => {
    v = g.gain[i] * (v + g.lift[i] * (1 - v));
    v = Math.pow(Math.max(0, v), 1 / Math.max(0.01, g.gamma[i]));
    return (v - 0.5) * g.contrast + 0.5;
  });
  let y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
  c = c.map((v) => y + (v - y) * g.saturation);
  if (g.vibrance) {
    const s = Math.max(...c) - Math.min(...c);
    const k = 1 + g.vibrance * (1 - clamp01(s));
    y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
    c = c.map((v) => y + (v - y) * k);
  }
  return c.map(clamp01);
}

// N^3 RGB triples, red fastest then green then blue (the .cube order).
export function bakeLut(grade, size = 32) {
  const g = normalizePost({ grade }).grade, n = size, out = new Float32Array(n * n * n * 3);
  let i = 0;
  for (let bi = 0; bi < n; bi++) for (let gi = 0; gi < n; gi++) for (let ri = 0; ri < n; ri++) {
    const c = gradeColor([ri / (n - 1), gi / (n - 1), bi / (n - 1)], g);
    out[i++] = c[0]; out[i++] = c[1]; out[i++] = c[2];
  }
  return out;
}

// A 2D strip (N*N wide, N tall; blue picks the tile) so it samples in GLSL 1 without sampler3D.
export function lutToStrip(lut, size) {
  const n = size, w = n * n, px = new Uint8Array(w * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const s = ((b * n + g) * n + r) * 3, d = (g * w + b * n + r) * 4;
    px[d] = Math.round(lut[s] * 255); px[d + 1] = Math.round(lut[s + 1] * 255); px[d + 2] = Math.round(lut[s + 2] * 255); px[d + 3] = 255;
  }
  return px;
}

export function toCube(lut, size, title = 'Kabaddi look') {
  const lines = [`TITLE "${String(title).replace(/"/g, "'")}"`, `LUT_3D_SIZE ${size}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(6)} ${lut[i + 1].toFixed(6)} ${lut[i + 2].toFixed(6)}`);
  return lines.join('\n') + '\n';
}

export function parseCube(text) {
  let size = 0; const v = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === '#') continue;
    const m = l.match(/^LUT_3D_SIZE\s+(\d+)/); if (m) { size = +m[1]; continue; }
    if (/^[-\d.]/.test(l)) v.push(...l.split(/\s+/).map(Number));
  }
  return { size, data: Float32Array.from(v) };
}
