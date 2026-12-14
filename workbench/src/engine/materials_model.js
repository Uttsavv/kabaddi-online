// Material model: schema, presets, shader-variant keys and cost. Pure: no DOM, no three.js.
// A material def is parameters only; the factory (materials_factory.js) turns it into a three material.

export const MODELS = { pbr: 'PBR (lit)', toon: 'Toon (cel)', unlit: 'Unlit', matcap: 'Matcap' };
export const TIER_NAMES = ['low', 'mid', 'high'];

export const DEFAULTS = {
  name: 'New material', model: 'pbr', color: '#c8693a', roughness: 0.7, metalness: 0, emissive: '#000000', emissiveIntensity: 0,
  toon: { steps: 3, softness: 0.1 },
  rim: { on: false, color: '#ffffff', power: 3, intensity: 0.5 },
  specular: { on: false, size: 0.3, intensity: 0.6 },
  sheen: { amount: 0, color: '#ffffff' },
  outline: 0, opacity: 1,
};

// Ranges the editor sliders use; sanitize clamps to them so a hand-edited data file can't break a shader.
export const RANGES = {
  roughness: [0, 1], metalness: [0, 1], emissiveIntensity: [0, 5], opacity: [0.05, 1], outline: [0, 0.04],
  'toon.steps': [2, 5], 'toon.softness': [0, 1],
  'rim.power': [0.5, 8], 'rim.intensity': [0, 3],
  'specular.size': [0, 1], 'specular.intensity': [0, 2],
  'sheen.amount': [0, 1],
};

const P = (name, o) => ({ ...o, name, preset: true });
export const PRESETS = {
  '@court_pbr': P('Court mat (PBR)', { model: 'pbr', color: '#d4612a', roughness: 0.82 }),
  '@court_toon': P('Court mat (toon)', { model: 'toon', color: '#d4612a', toon: { steps: 3, softness: 0.08 }, rim: { on: true, color: '#ffd9b0', power: 4, intensity: 0.25 } }),
  '@skin_pbr': P('Skin (PBR)', { model: 'pbr', color: '#a8714c', roughness: 0.55, rim: { on: true, color: '#ffc59a', power: 3.5, intensity: 0.35 } }),
  '@skin_toon': P('Skin (toon)', { model: 'toon', color: '#a8714c', toon: { steps: 2, softness: 0.25 }, rim: { on: true, color: '#ffd2a8', power: 3, intensity: 0.45 }, specular: { on: true, size: 0.15, intensity: 0.35 }, outline: 0.012 }),
  '@jersey': P('Jersey fabric', { model: 'pbr', color: '#1f5fc4', roughness: 0.9, sheen: { amount: 0.7, color: '#b9d0ff' } }),
  '@neon': P('Neon line (emissive)', { model: 'unlit', color: '#3a2a10', emissive: '#ffd23f', emissiveIntensity: 2.2 }),
  '@trophy': P('Trophy metal', { model: 'pbr', color: '#e0b04a', roughness: 0.25, metalness: 1, rim: { on: true, color: '#fff1c4', power: 2.5, intensity: 0.3 } }),
  '@mitti': P('Mitti (clay ground)', { model: 'pbr', color: '#8f5636', roughness: 0.97 }),
};

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const num = (v, [lo, hi], d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

// Full, clamped copy of any (possibly partial or old) def. Never mutates its input.
export function sanitize(def) {
  const s = def && typeof def === 'object' ? def : {};
  const sub = (k) => (s[k] && typeof s[k] === 'object' ? s[k] : {});
  const col = (v, d) => (isHex(v) ? v.toLowerCase() : d);
  const D = DEFAULTS, R = RANGES;
  const out = {
    name: typeof s.name === 'string' && s.name.trim() ? s.name.slice(0, 60) : D.name,
    model: MODELS[s.model] ? s.model : D.model,
    color: col(s.color, D.color),
    roughness: num(s.roughness, R.roughness, D.roughness),
    metalness: num(s.metalness, R.metalness, D.metalness),
    emissive: col(s.emissive, D.emissive),
    emissiveIntensity: num(s.emissiveIntensity, R.emissiveIntensity, D.emissiveIntensity),
    toon: { steps: Math.round(num(sub('toon').steps, R['toon.steps'], D.toon.steps)), softness: num(sub('toon').softness, R['toon.softness'], D.toon.softness) },
    rim: { on: !!sub('rim').on, color: col(sub('rim').color, D.rim.color), power: num(sub('rim').power, R['rim.power'], D.rim.power), intensity: num(sub('rim').intensity, R['rim.intensity'], D.rim.intensity) },
    specular: { on: !!sub('specular').on, size: num(sub('specular').size, R['specular.size'], D.specular.size), intensity: num(sub('specular').intensity, R['specular.intensity'], D.specular.intensity) },
    sheen: { amount: num(sub('sheen').amount, R['sheen.amount'], D.sheen.amount), color: col(sub('sheen').color, D.sheen.color) },
    outline: num(s.outline, R.outline, D.outline),
    opacity: num(s.opacity, R.opacity, D.opacity),
  };
  return out;
}

// What actually gets built on a tier. Phones never get the physical (sheen) path.
export function resolve(def, tier) {
  const d = sanitize(def), t = TIER_NAMES.includes(tier) ? tier : 'high';
  const lit = d.model !== 'unlit';
  return {
    model: d.model,
    cls: d.model === 'toon' ? 'MeshToonMaterial' : d.model === 'unlit' ? 'MeshBasicMaterial' : d.model === 'matcap' ? 'MeshMatcapMaterial'
      : (d.sheen.amount > 0 && t === 'high' ? 'MeshPhysicalMaterial' : 'MeshStandardMaterial'),
    rim: lit && d.rim.on && d.rim.intensity > 0,
    spec: d.model === 'toon' && d.specular.on && d.specular.intensity > 0,
    sheen: d.model === 'pbr' && d.sheen.amount > 0 && t === 'high',
    outline: d.model === 'toon' && d.outline > 0,
    transparent: d.opacity < 1,
    gradient: d.model === 'toon',
    matcap: d.model === 'matcap',
  };
}

// Identifies the shader program variant: only structure, never colours or amounts (those are uniforms),
// so two materials with the same features share one compiled program.
export function programKey(def, tier) {
  const r = resolve(def, tier);
  return ['kbm', r.cls, r.rim ? 'rim' : '', r.spec ? 'spec' : '', r.transparent ? 'blend' : ''].filter(Boolean).join(':');
}

export function costEstimate(def, tier) {
  const d = sanitize(def), r = resolve(d, tier);
  const warnings = [], notes = [];
  if (d.model === 'pbr' && d.sheen.amount > 0) (r.sheen ? warnings : notes).push(r.sheen ? 'Sheen uses the physical shader: desktop (high) only, phones fall back to standard PBR' : 'Sheen is off on this tier (high only)');
  if (r.transparent) warnings.push('Transparent: sorted every frame and adds overdraw on phones');
  if (r.outline) notes.push('Outline draws each mesh twice (inverted hull)');
  if (d.model === 'pbr' && d.metalness > 0.5) notes.push('Metal reflects the environment: arenas without one look darker');
  if (d.model === 'unlit' && d.rim.on) notes.push('Rim needs lighting: ignored on unlit');
  return {
    model: d.model, cls: r.cls,
    programs: 1 + (r.outline ? 1 : 0),
    textures: (r.gradient ? 1 : 0) + (r.matcap ? 1 : 0),
    drawsPerMesh: r.outline ? 2 : 1,
    transparent: r.transparent,
    // Rough relative fragment cost, unlit = 1.
    alu: { MeshBasicMaterial: 1, MeshMatcapMaterial: 1.3, MeshToonMaterial: 2, MeshStandardMaterial: 4, MeshPhysicalMaterial: 6 }[r.cls] + (r.rim ? 0.2 : 0) + (r.spec ? 0.3 : 0),
    warnings, notes,
    phoneSafe: warnings.length === 0,
  };
}

// Distinct shader programs a set of defs needs on a tier (outline pass counted once per library).
export function libraryPrograms(defs, tier) {
  const keys = new Set();
  for (const d of defs) { keys.add(programKey(d, tier)); if (resolve(d, tier).outline) keys.add('outline'); }
  return keys.size;
}

// Toon ramp: N flat bands from shadow to lit; softness blends each band edge. One byte per texel.
export const GRADIENT_WIDTH = 64;
export function gradientSteps(n, softness = 0) {
  const steps = Math.round(num(n, RANGES['toon.steps'], 3)), soft = num(softness, RANGES['toon.softness'], 0);
  const lo = 0.28, out = new Uint8Array(GRADIENT_WIDTH);
  const level = (k) => lo + (1 - lo) * (k / (steps - 1));
  const half = (soft * 0.5) / steps;
  for (let i = 0; i < GRADIENT_WIDTH; i++) {
    const x = (i + 0.5) / GRADIENT_WIDTH;
    let v = level(Math.min(steps - 1, Math.floor(x * steps)));
    if (half > 0) {
      for (let k = 1; k < steps; k++) {
        const e = k / steps, t = (x - (e - half)) / (2 * half);
        if (t > 0 && t < 1) { const s = t * t * (3 - 2 * t); v = level(k - 1) + (level(k) - level(k - 1)) * s; }
      }
    }
    out[i] = Math.round(v * 255);
  }
  return out;
}

// Neutral lit-sphere matcap (RGBA). Tinted by the material colour on the GPU so one texture serves every colour.
export function matcapPixels(size, roughness = 0.5) {
  const out = new Uint8Array(size * size * 4), r = num(roughness, [0, 1], 0.5);
  const L = norm([-0.45, 0.6, 0.66]), shin = 8 + (1 - r) * 120, specK = 0.15 + (1 - r) * 0.85;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = ((x + 0.5) / size) * 2 - 1, ny = 1 - ((y + 0.5) / size) * 2, rr = nx * nx + ny * ny;
    const i = ((size - 1 - y) * size + x) * 4;
    if (rr > 1) { out.set([40, 40, 44, 255], i); continue; }
    const nz = Math.sqrt(1 - rr), ndl = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const h = norm([L[0], L[1], L[2] + 1]), spec = Math.pow(Math.max(0, nx * h[0] + ny * h[1] + nz * h[2]), shin) * specK;
    const fres = Math.pow(1 - nz, 3) * 0.25, base = 0.18 + 0.72 * ndl + fres;
    const c = (k) => Math.round(Math.min(1, base * k + spec) * 255);
    out.set([c(1), c(0.98), c(0.95), 255], i);
  }
  return out;
}
function norm(v) { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }

// Stable short hash of a def + tier, used as the material cache key.
export function defHash(def, tier) {
  const s = JSON.stringify(sanitize(def)) + '|' + tier;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

// A free id for a new material, derived from a name.
export function freeId(name, taken) {
  const base = String(name || 'material').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'material';
  let id = base, i = 2;
  while (taken[id] || PRESETS[id]) id = base + '_' + i++;
  return id;
}

// Built-ins first, then the user's, grouped by model for the library list.
export function libraryGroups(userMats) {
  const all = [...Object.entries(PRESETS), ...Object.entries(userMats || {})];
  return Object.keys(MODELS).map((m) => [m, all.filter(([, d]) => sanitize(d).model === m)]).filter(([, l]) => l.length);
}
