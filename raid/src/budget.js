// Phone render budget and quality tiers. Pure data and functions: tools/perf.mjs and
// test/render-budget.test.mjs check the builds against these numbers.

// Worst active-play frame on an iPhone 14-class phone in landscape (844x390 CSS px).
export const PHONE_BUDGET = { drawCalls: 120, triangles: 300_000, megapixels: 0.8 };

// shadowMap: 0 means no real shadows (blob shadows only). casters: how many athletes, nearest
// the camera first, draw into the shadow map (each one is a second skinning pass).
// crowd: share of stand seats that get a spectator.
export const TIERS = {
  low: { maxDpr: 1, minDpr: 0.6, shadowMap: 0, casters: 0, antialias: false, crowd: 0.6 },
  mid: { maxDpr: 1.5, minDpr: 0.75, shadowMap: 1024, casters: 6, antialias: false, crowd: 0.6 },
  high: { maxDpr: 2, minDpr: 1, shadowMap: 2048, casters: 16, antialias: true, crowd: 1 },
};
export const TIER_ORDER = ['low', 'mid', 'high'];

export function pickTier({ override, touch, cores = 4, memoryGB = 4 }) {
  if (override && TIERS[override]) return override;
  if (touch) return cores >= 6 && memoryGB >= 4 ? 'mid' : 'low';
  return 'high';
}

// Frame-time governor. Feed it the real interval between frames; it returns what to change.
// It learns the display's refresh interval (60, 90, 120 Hz) from the fastest frames it sees,
// lowers resolution quickly when frames run long and raises it slowly when there is headroom.
export function makeGovernor(tierName, devicePixelRatio) {
  const tier = TIERS[tierName];
  const ceil = Math.min(devicePixelRatio, tier.maxDpr);
  return { tier: tierName, dpr: ceil, ceil, refreshMs: 1000 / 60, ema: 1000 / 60, slowT: 0, fastT: 0, effects: { shadows: tier.shadowMap > 0 } };
}

export function stepGovernor(g, frameMs) {
  if (!(frameMs > 0) || frameMs > 250) return null; // tab switch or stall: ignore
  g.refreshMs = Math.max(1000 / 144, Math.min(1000 / 30, frameMs < g.refreshMs ? g.refreshMs * 0.9 + frameMs * 0.1 : g.refreshMs + 0.0005));
  g.ema += (frameMs - g.ema) * 0.1;
  const slow = g.ema > g.refreshMs * 1.25, fast = g.ema < g.refreshMs * 1.08;
  g.slowT = slow ? g.slowT + frameMs : 0;
  g.fastT = fast ? g.fastT + frameMs : 0;
  const min = TIERS[g.tier].minDpr;
  if (g.slowT > 750) {
    g.slowT = 0; g.ema = g.refreshMs;
    if (g.dpr > min + 1e-3) { g.dpr = Math.max(min, +(g.dpr - 0.15).toFixed(2)); return { dpr: g.dpr }; }
    if (g.effects.shadows) { g.effects.shadows = false; return { shadows: false }; }
    return null;
  }
  if (g.fastT > 3000 && g.dpr < g.ceil - 1e-3) {
    g.fastT = 0; g.dpr = Math.min(g.ceil, +(g.dpr + 0.1).toFixed(2)); return { dpr: g.dpr };
  }
  return null;
}
