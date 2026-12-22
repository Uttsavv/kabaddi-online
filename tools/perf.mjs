#!/usr/bin/env node
// Measures a build on an emulated phone: WebGL draw calls and triangles per frame
// (counted at the GL API, so it works on any build), canvas pixels, and frame times.
// Usage: node tools/perf.mjs [raid|raidlab|game ...] [--tiers low,mid] [--committed] [--shots DIR] [--budget] [--json]
// --budget fails the run when a build exceeds PHONE_BUDGET from raid/src/render.js.
// Frame times come from software GL (SwiftShader) in CI: compare them between runs, not with a real phone.
import { launch, fileUrl } from './browser.mjs';
import { mkdirSync } from 'node:fs';

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const builds = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && ['--shots', '--tiers'].includes(argv[i - 1])));
const file = flag('--committed') ? 'index.html' : 'dist/index.html';
const shots = opt('--shots');
const tiers = (opt('--tiers') || 'low,mid').split(',');
if (shots) mkdirSync(shots, { recursive: true });

// iPhone 14-class landscape viewport.
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const SAMPLE_MS = 5000;

function probe() {
  const S = { frames: [], cur: null };
  window.__probe = S;
  const start = () => { S.cur = { t0: performance.now(), calls: 0, tris: 0 }; };
  const end = () => { if (S.cur) { S.cur.ms = performance.now() - S.cur.t0; S.frames.push(S.cur); } };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { start(); cb(t); end(); });
  const tri = (mode, n, inst = 1) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0) * inst;
  for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!C) continue;
    const P = C.prototype;
    const wrap = (name, f) => { const o = P[name]; if (o) P[name] = function (...a) { if (S.cur) { S.cur.calls++; S.cur.tris += f(...a); } return o.apply(this, a); }; };
    wrap('drawArrays', (m, f, n) => tri(m, n));
    wrap('drawElements', (m, n) => tri(m, n));
    wrap('drawArraysInstanced', (m, f, n, i) => tri(m, n, i));
    wrap('drawElementsInstanced', (m, n, t, o, i) => tri(m, n, i));
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0; };

async function measure(page, build, tier) {
  // gov=0 pins the tier's top resolution, so the numbers are the worst case, not what the governor settled on.
  await page.goto(fileUrl(import.meta.url, `../${build}/${file}`) + `?gov=0&q=${tier}`);
  if (build === 'raidlab') {
    await page.waitForFunction(() => !document.getElementById('goBtn').classList.contains('hide'), null, { timeout: 60000 });
    await page.tap('#goBtn');
  } else if (build === 'game') {
    await page.waitForFunction(() => window.GAME, null, { timeout: 60000 });
    await page.evaluate(() => window.GAME.act.start());
    await page.waitForFunction(() => window.GAME.game.session.match.h.phase === 'raid', null, { timeout: 60000 });
  } else {
    await page.waitForFunction(() => document.getElementById('play'), null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => document.getElementById('play').click());
  }
  await page.waitForTimeout(2500);
  await page.evaluate(() => { window.__probe.frames.length = 0; });
  await page.waitForTimeout(SAMPLE_MS);
  const r = await page.evaluate(() => {
    const f = window.__probe.frames.filter((x) => x.calls > 0);
    const c = document.querySelector('canvas');
    const perf = window.__render ? window.__render.stats() : null;
    return { f: f.map((x) => [x.calls, x.tris, x.ms]), w: c.width, h: c.height, perf };
  });
  if (shots) await page.screenshot({ path: `${shots}/${build}_${tier}.png` });
  const calls = r.f.map((x) => x[0]), tris = r.f.map((x) => x[1]), ms = r.f.map((x) => x[2]);
  return {
    build, tier, frames: r.f.length, fps: +(r.f.length / (SAMPLE_MS / 1000)).toFixed(1),
    calls: median(calls), callsMax: Math.max(0, ...calls), tris: Math.round(median(tris)), trisMax: Math.round(Math.max(0, ...tris)),
    frameMs: +median(ms).toFixed(1), frameMsP95: +pct(ms, 0.95).toFixed(1),
    canvas: `${r.w}x${r.h}`, megapixels: +((r.w * r.h) / 1e6).toFixed(2), render: r.perf,
  };
}

const browser = await launch();
const out = [];
for (const b of builds.length ? builds : ['raidlab', 'raid', 'game']) for (const tier of tiers) {
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript(probe);
  const res = await measure(page, b, tier);
  res.errors = errors;
  out.push(res);
  await ctx.close();
}
await browser.close();

let failed = 0;
if (flag('--budget')) {
  const { PHONE_BUDGET } = await import('../raid/src/budget.js');
  for (const r of out) {
    const over = [];
    if (r.callsMax > PHONE_BUDGET.drawCalls) over.push(`draw calls ${r.callsMax} > ${PHONE_BUDGET.drawCalls}`);
    if (r.trisMax > PHONE_BUDGET.triangles) over.push(`triangles ${r.trisMax} > ${PHONE_BUDGET.triangles}`);
    if (r.megapixels > PHONE_BUDGET.megapixels) over.push(`canvas ${r.megapixels} MP > ${PHONE_BUDGET.megapixels} MP`);
    if (r.errors.length) over.push(`page errors: ${r.errors.slice(0, 3).join(' | ')}`);
    r.over = over; if (over.length) failed++;
  }
}
if (flag('--json')) console.log(JSON.stringify(out, null, 2));
else for (const r of out) {
  console.log(`${r.over && r.over.length ? 'OVER' : 'ok  '} ${r.build} [${r.tier}]: ${r.calls} calls (max ${r.callsMax}), ${r.tris} tris (max ${r.trisMax}), canvas ${r.canvas} = ${r.megapixels} MP, frame ${r.frameMs} ms (p95 ${r.frameMsP95}), ${r.fps} fps${r.render ? `, shadows ${r.render.shadows ? 'on' : 'off'}` : ''}`);
  for (const o of r.over || []) console.log(`  ${o}`);
}
process.exitCode = failed ? 1 : 0;
