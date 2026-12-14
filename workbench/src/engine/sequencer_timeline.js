// Canvas timeline for the Sequencer: layout, drawing and hit testing.
// Actor clips and placement keys live in scene time; they are drawn where they
// land in sequence time (o.unwarp) so they line up with cuts during slow motion.
import { activeCut, camIndex, clipLen, rateAt } from './sequencer.js';

let COL = null;
function colors() {
  if (COL) return COL;
  const cs = getComputedStyle(document.documentElement), v = (n, d) => cs.getPropertyValue(n).trim() || d;
  COL = { s1: v('--surface-1', '#16191F'), s2: v('--surface-2', '#1F232B'), s3: v('--surface-3', '#2A2F38'), ink: v('--ink', '#F2F0EC'), mute: v('--ink-muted', '#9AA3B2'),
    faint: v('--ink-faint', '#6B7382'), sky: v('--aasmani', '#38C8F5'), haldi: v('--haldi', '#FFC53D'), font: v('--font-ui', 'Archivo, sans-serif'), mono: v('--font-mono', 'monospace') };
  return COL;
}

export function layoutRows(seq, width, phone) {
  const RH = phone ? 17 : 18, labelW = phone ? 74 : 112, padR = 10;
  const rows = [];
  seq.cameras.forEach((c, i) => rows.push({ kind: 'cam', c, i, label: c.name || 'Camera ' + (i + 1) }));
  rows.push({ kind: 'cuts', label: 'Cuts' });
  seq.actors.forEach((a, i) => rows.push({ kind: 'actor', a, i, label: a.name || 'Actor ' + (i + 1) }));
  rows.push({ kind: 'warp', label: 'Time warp' });
  rows.push({ kind: 'events', label: 'Events' });
  rows.forEach((r, i) => { r.y = i * RH; r.h = RH; });
  const pps = Math.max(1, (width - labelW - padR)) / Math.max(0.1, seq.duration);
  return { RH, labelW, padR, width, pps, rows, ruler: phone ? 15 : 16, height: rows.length * RH };
}
export const timeToX = (L, t) => L.labelW + t * L.pps;
export const xToTime = (L, x) => (x - L.labelW) / L.pps;

function fit(g, s, w) {
  if (g.measureText(s).width <= w) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (g.measureText(s.slice(0, m) + '…').width <= w) lo = m; else hi = m - 1; }
  return lo ? s.slice(0, lo) + '…' : '';
}
function diamond(g, x, y, r, fill, stroke) {
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
  g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); }
}
function size(cv, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.style.height = h + 'px';
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); return g;
}
const isSel = (o, obj) => o.sel && o.sel.obj === obj;
function cutSpans(seq) {
  return (seq.cuts || []).map((c, i, C) => ({ t0: i ? c.t : 0, t1: C[i + 1] ? C[i + 1].t : seq.duration, cam: camIndex(seq, c.cam) }));
}

export function drawTimeline(ruler, tracks, seq, t, o) {
  const C = colors(), W = tracks.parentElement.clientWidth || ruler.clientWidth;
  const L = layoutRows(seq, W, o.phone), X = (s) => timeToX(L, s), D = seq.duration;
  // ruler
  let g = size(ruler, W, L.ruler);
  g.fillStyle = C.s1; g.fillRect(0, 0, W, L.ruler);
  // slow motion shows as a haldi band on the ruler
  g.fillStyle = C.haldi; g.globalAlpha = 0.28;
  for (let x = L.labelW; x < W - L.padR; x += 2) { if (rateAt(seq, xToTime(L, x)) < 0.999) g.fillRect(x, L.ruler - 4, 2, 4); }
  g.globalAlpha = 1;
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30], step = steps.find((s) => s * L.pps >= (o.phone ? 34 : 44)) || 60;
  g.font = `500 10px ${C.mono}`; g.textBaseline = 'middle';
  for (let s = 0; s <= D + 1e-6; s += step / 2) {
    const x = Math.round(X(s)) + 0.5, major = Math.abs(s / step - Math.round(s / step)) < 1e-6;
    g.strokeStyle = major ? C.faint : C.s3; g.beginPath(); g.moveTo(x, major ? 4 : 9); g.lineTo(x, L.ruler); g.stroke();
    if (major) { g.fillStyle = C.mute; g.fillText((Number.isInteger(+s.toFixed(3)) ? s.toFixed(0) : s.toFixed(step < 0.25 ? 1 : 2).replace(/0$/, '')) + 's', x + 3, 7); }
  }
  g.fillStyle = C.mute; g.font = `600 10px ${C.font}`;
  g.fillText(fit(g, seq.name, L.labelW - 10), 6, L.ruler / 2);
  const px = X(t);
  g.fillStyle = C.ink; g.beginPath(); g.moveTo(px - 5, 0); g.lineTo(px + 5, 0); g.lineTo(px, 7); g.closePath(); g.fill(); g.fillRect(px - 0.5, 0, 1, L.ruler);

  // tracks
  g = size(tracks, W, L.height);
  const spans = cutSpans(seq), live = o.liveCam;
  g.font = `500 11px ${C.font}`; g.textBaseline = 'middle';
  for (const r of L.rows) {
    const y = r.y, h = r.h, cy = y + h / 2;
    g.fillStyle = r.y / L.RH % 2 ? C.s2 : '#1b1f26'; g.fillRect(L.labelW, y, W - L.labelW, h);
    const trackSel = o.sel && ((o.sel.kind === 'camera' && r.kind === 'cam' && o.sel.c === r.i) || (o.sel.kind === 'actor' && r.kind === 'actor' && o.sel.a === r.i));
    g.fillStyle = trackSel ? C.s3 : C.s1; g.fillRect(0, y, L.labelW, h);
    if (r.kind === 'cam') {
      g.fillStyle = C.sky; g.globalAlpha = 0.12;
      for (const sp of spans) if (sp.cam === r.i) g.fillRect(X(sp.t0), y + 1, (sp.t1 - sp.t0) * L.pps, h - 2);
      g.globalAlpha = 1;
      const K = r.c.keys;
      if (K.length > 1) { g.strokeStyle = C.faint; g.beginPath(); g.moveTo(X(K[0].t), cy + 0.5); g.lineTo(X(K[K.length - 1].t), cy + 0.5); g.stroke(); }
      for (const k of K) diamond(g, X(k.t), cy, 4.5, isSel(o, k) ? C.ink : r.i === o.keyCam ? C.sky : C.mute, isSel(o, k) ? C.sky : null);
    } else if (r.kind === 'cuts') {
      spans.forEach((sp, i) => {
        const x0 = X(sp.t0), w = (sp.t1 - sp.t0) * L.pps;
        g.fillStyle = sp.cam === live ? C.s3 : i % 2 ? '#252a33' : '#20242c'; g.fillRect(x0 + 1, y + 2, Math.max(0, w - 2), h - 4);
        g.fillStyle = sp.cam === live ? C.ink : C.mute; g.font = `500 10px ${C.font}`;
        g.fillText(fit(g, seq.cameras[sp.cam]?.name || '?', w - 10), x0 + 6, cy);
        const cut = seq.cuts[i];
        g.fillStyle = isSel(o, cut) ? C.ink : C.sky; g.fillRect(X(cut.t) - 1, y + 1, 2, h - 2);
        if (isSel(o, cut)) { g.strokeStyle = C.ink; g.lineWidth = 1.5; g.strokeRect(x0 + 1, y + 2, Math.max(0, w - 2), h - 4); }
      });
    } else if (r.kind === 'actor') {
      const team = o.squads?.[r.a.kit?.team ?? 0];
      r.a.clips.forEach((c) => {
        const s0 = o.unwarp(c.start), s1 = o.unwarp(c.start + clipLen(c, o.dur)), x0 = X(s0), w = Math.max(3, X(Math.min(s1, D)) - x0);
        g.fillStyle = team?.color || C.faint; g.globalAlpha = 0.5; g.fillRect(x0, y + 2, w, h - 5); g.globalAlpha = 1;
        const bw = (o.unwarp(c.start + (c.blend ?? 0.2)) - s0) * L.pps;
        g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.moveTo(x0, y + 2); g.lineTo(x0 + bw, y + 2); g.lineTo(x0, y + h - 3); g.closePath(); g.fill();
        g.fillStyle = C.ink; g.font = `500 10px ${C.font}`; g.fillText(fit(g, (o.label ? o.label(c.clip) : c.clip) + (c.loop ? ' ↻' : ''), w - 8), x0 + 4, cy - 1);
        if (isSel(o, c)) { g.strokeStyle = C.ink; g.lineWidth = 1.5; g.strokeRect(x0 + 0.75, y + 2.75, w - 1.5, h - 6.5); }
      });
      for (const k of r.a.path || []) { g.fillStyle = isSel(o, k) ? C.ink : C.mute; g.beginPath(); g.arc(X(o.unwarp(k.t)), y + h - 2.5, isSel(o, k) ? 3 : 2, 0, Math.PI * 2); g.fill(); }
    } else if (r.kind === 'warp') {
      const yr = (rate) => y + h - 2 - Math.min(1.2, rate) / 1.2 * (h - 4);
      g.beginPath(); g.moveTo(L.labelW, y + h);
      for (let x = L.labelW; x <= W - L.padR; x += 2) g.lineTo(x, yr(rateAt(seq, xToTime(L, x))));
      g.lineTo(W - L.padR, y + h); g.closePath(); g.fillStyle = C.haldi; g.globalAlpha = 0.18; g.fill(); g.globalAlpha = 1;
      g.strokeStyle = C.haldi; g.beginPath(); for (let x = L.labelW; x <= W - L.padR; x += 2) { const yy = yr(rateAt(seq, xToTime(L, x))); x === L.labelW ? g.moveTo(x, yy) : g.lineTo(x, yy); } g.stroke();
      g.font = `500 9px ${C.mono}`;
      for (const k of seq.timeWarp || []) { const kx = X(k.t), ky = yr(k.rate); diamond(g, kx, ky, 4, isSel(o, k) ? C.ink : C.haldi, isSel(o, k) ? C.haldi : null); if (k.rate < 0.999) { g.fillStyle = C.haldi; g.fillText(k.rate.toFixed(2) + '×', kx + 6, cy); } }
    } else if (r.kind === 'events') {
      g.font = `500 10px ${C.font}`;
      for (const e of seq.events || []) {
        const ex = X(e.t), sel = isSel(o, e);
        g.fillStyle = sel ? C.ink : C.mute; g.fillRect(ex - 0.5, y + 2, 1.5, h - 4);
        g.beginPath(); g.moveTo(ex + 1, y + 3); g.lineTo(ex + 7, y + 6); g.lineTo(ex + 1, y + 9); g.fill();
        g.fillStyle = sel ? C.ink : C.mute; g.fillText(fit(g, e.name, 90), ex + 9, cy);
      }
    }
    // track label
    g.fillStyle = trackSel ? C.ink : C.mute; g.font = `${trackSel ? 600 : 500} 11px ${C.font}`;
    let lx = 8;
    if (r.kind === 'actor') { const tc = o.squads?.[r.a.kit?.team ?? 0]?.color; if (tc) { g.fillStyle = tc; g.fillRect(6, cy - 3.5, 7, 7); lx = 17; g.fillStyle = trackSel ? C.ink : C.mute; } }
    if (r.kind === 'cam' && r.i === live) { g.fillStyle = C.sky; g.fillRect(0, y + 3, 2, h - 6); g.fillStyle = trackSel ? C.ink : C.mute; }
    g.fillText(fit(g, r.label, L.labelW - lx - 4), lx, cy);
  }
  g.fillStyle = C.ink; g.fillRect(px - 0.5, 0, 1, L.height);
  return L;
}

// What sits under (x, y) on the tracks canvas. drag(t) receives sequence time, or
// scene time when scene is true.
export function hitTest(L, seq, x, y, o) {
  const r = L.rows.find((row) => y >= row.y && y < row.y + row.h); if (!r) return null;
  const X = (s) => timeToX(L, s), R = 6;
  if (x < L.labelW) {
    if (r.kind === 'cam') return { item: { kind: 'camera', c: r.i, obj: r.c } };
    if (r.kind === 'actor') return { item: { kind: 'actor', a: r.i, obj: r.a } };
    return null;
  }
  const near = (arr, tOf) => { let best = null, bd = R; for (const k of arr) { const d = Math.abs(X(tOf(k)) - x); if (d <= bd) { bd = d; best = k; } } return best; };
  const keyHit = (kind, k, extra = {}) => k && { item: { kind, obj: k, ...extra }, seqT: k.t, drag: (t) => { k.t = t; } };
  if (r.kind === 'cam') return keyHit('camkey', near(r.c.keys, (k) => k.t), { c: r.i });
  if (r.kind === 'cuts') return keyHit('cut', near(seq.cuts, (k) => k.t));
  if (r.kind === 'warp') return keyHit('warp', near(seq.timeWarp || [], (k) => k.t));
  if (r.kind === 'events') return keyHit('event', near(seq.events || [], (k) => k.t));
  if (r.kind === 'actor') {
    if (y > r.y + r.h - 6) {
      const k = near(r.a.path || [], (k) => o.unwarp(k.t));
      if (k) return { item: { kind: 'path', a: r.i, obj: k }, seqT: o.unwarp(k.t), scene: true, drag: (t) => { k.t = t; } };
    }
    for (let i = r.a.clips.length - 1; i >= 0; i--) {
      const c = r.a.clips[i], x0 = X(o.unwarp(c.start)), x1 = Math.max(x0 + 3, X(o.unwarp(c.start + clipLen(c, o.dur))));
      if (x >= x0 && x <= x1) return { item: { kind: 'clip', a: r.i, obj: c }, seqT: o.unwarp(c.start), scene: true, drag: (t) => { c.start = t; } };
    }
  }
  return null;
}
export { activeCut };
