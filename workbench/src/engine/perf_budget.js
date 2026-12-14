// Pure helpers for the perf HUD and quality tiers: no DOM, tested in test/engine-perf.test.mjs.
import { TIERS, PHONE_BUDGET, pickTier } from '../../../raid/src/budget.js';

// The phone the game is budgeted for, in landscape CSS px (see PHONE_BUDGET).
export const PHONE_VIEW = { w: 844, h: 390 };

// Under 75% of budget is comfortable; up to 100% is a warning; over is a miss.
export function level(value, budget) {
  if (!(budget > 0) || !Number.isFinite(value)) return 'ok';
  const r = value / budget;
  return r <= 0.75 ? 'ok' : r <= 1 ? 'warn' : 'bad';
}

export function ema(prev, x, k = 0.1) {
  if (!Number.isFinite(x)) return prev;
  return prev == null || !Number.isFinite(prev) ? x : prev + (x - prev) * k;
}

export const megapixels = (cssW, cssH, dpr = 1) => (cssW * dpr * cssH * dpr) / 1e6;

export function fmtCount(n) {
  if (!Number.isFinite(n)) return 'n/a';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return Math.round(n / 1e3) + 'k';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(Math.round(n));
}

// Initial tier: URL ?q= wins, then the user's saved choice, then the device guess.
export function initialTier({ url, saved, touch, cores, memoryGB }) {
  if (TIERS[url]) return url;
  if (TIERS[saved]) return saved;
  return pickTier({ touch, cores, memoryGB });
}

// What the renderer should look like for a tier. phoneScale maps the viewport's CSS width
// to the phone's, so the preview draws the phone's pixel count whatever the window size.
export function tierPlan(tierName, devicePixelRatio = 1, { govDpr, phoneScale = 1 } = {}) {
  const t = TIERS[tierName] || TIERS.high;
  const dpr = govDpr ?? Math.min(devicePixelRatio || 1, t.maxDpr);
  return { tier: TIERS[tierName] ? tierName : 'high', dpr, pixelRatio: dpr * phoneScale, shadows: t.shadowMap > 0, shadowMapSize: t.shadowMap, wantsAntialias: t.antialias };
}

// Largest box of the phone's aspect that fits the viewport, centred.
export function letterbox(viewW, viewH, aspect = PHONE_VIEW.w / PHONE_VIEW.h) {
  let width = viewW, height = viewW / aspect;
  if (height > viewH) { height = viewH; width = viewH * aspect; }
  width = Math.max(1, Math.floor(width)); height = Math.max(1, Math.floor(height));
  return { left: Math.floor((viewW - width) / 2), top: Math.floor((viewH - height) / 2), width, height };
}

// Budgeted rows of the HUD, in display order.
export function budgetRows({ calls, triangles, mp }) {
  return [
    { key: 'calls', label: 'Calls', value: calls, budget: PHONE_BUDGET.drawCalls, text: fmtCount(calls) },
    { key: 'tris', label: 'Tris', value: triangles, budget: PHONE_BUDGET.triangles, text: fmtCount(triangles) },
    { key: 'mp', label: 'MPix', value: mp, budget: PHONE_BUDGET.megapixels, text: mp.toFixed(2) },
  ].map((r) => ({ ...r, level: level(r.value, r.budget), fill: Math.min(1, r.value / r.budget) }));
}
