// Render pipeline controls and the perf HUD (think `stat fps` + `stat unit` + `stat rhi`).
// Owns the quality tier (E.quality), the renderer's pixel ratio and shadow switch, and the
// phone preview, which letterboxes the viewport to a landscape phone and runs the game's
// frame-time governor (raid/src/render.js does the same in the game).
import { TIERS, TIER_ORDER, makeGovernor, stepGovernor } from '../../../raid/src/budget.js';
import { PHONE_VIEW, ema, fmtCount, initialTier, tierPlan, letterbox, budgetRows } from './perf_budget.js';

// iPhone 14-class: the governor's resolution ceiling in the preview is min(3, tier.maxDpr).
const PHONE_DPR = 3;
const DOM_MS = 250;

const CSS = `
.eperf-tool{display:flex;gap:4px;align-items:center}
.eperf-tool select{width:auto;min-height:24px;font-size:12px;padding:0 6px;background:var(--surface-2)}
.eperf-tool button{min-height:24px;padding:0 9px;font-size:12px}
.eperf-tool button:not(.on){background:var(--surface-2);color:var(--ink-muted)}
@media (max-width:860px){.eperf-tool select,.eperf-tool button{min-height:30px;font-size:13px}}
.eperf{display:none;width:212px;background:rgba(15,17,21,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-radius:var(--radius-sm,6px);padding:6px 8px 7px;font:500 11px/1.25 var(--font-mono);color:var(--ink-muted)}
.eperf.on{display:block}
.eperf .eph{display:flex;align-items:baseline;gap:6px;margin-bottom:4px}
.eperf .eph b{font:600 15px/1 var(--font-mono);color:var(--ink)}
.eperf .eph .sp{flex:1}
.eperf .eph button{min-height:20px;padding:0 7px;font:500 11px var(--font-ui);align-self:center}
.eperf .eph button:not(.on){background:var(--surface-3);color:var(--ink-muted)}
.eperf .epg{display:grid;grid-template-columns:auto 1fr auto 1fr;gap:2px 6px;align-items:center}
.eperf .epg span{color:var(--ink-faint)}
.eperf .epg em{font-style:normal;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eperf .epg em.warn{color:var(--haldi)}.eperf .epg em.bad{color:var(--out)}
.eperf .bar{grid-column:3/5;height:4px;border-radius:2px;background:var(--surface-3);overflow:hidden}
.eperf .bar u{display:block;height:100%;width:0;background:var(--jeet)}
.eperf .bar u.warn{background:var(--haldi)}.eperf .bar u.bad{background:var(--out)}
.eperf .epn{margin-top:4px;color:var(--ink-faint);font:400 10px/1.3 var(--font-ui)}
@media (max-width:860px){.eperf{width:184px;padding:4px 6px 5px;font-size:10px}.eperf .eph b{font-size:13px}.eperf .epn,.eperf .x{display:none}}
#view canvas.gl.ephone{position:absolute;box-shadow:0 0 0 1px var(--line-strong)}
`;

export function install(E) {
  const { THREE, renderer, store, view, scene } = E.ctx;
  const gl = renderer.getContext();
  const devDpr = () => window.devicePixelRatio || 1;
  const listeners = new Set();
  const S = {
    tier: initialTier({ url: new URLSearchParams(location.search).get('q'), saved: store.get('perf.tier', null), touch: matchMedia('(pointer:coarse)').matches, cores: navigator.hardwareConcurrency, memoryGB: navigator.deviceMemory }),
    stats: !!store.get('perf.stats', false),
    phone: null, // { prevTier, gov, scale } while the phone preview is on
  };

  function applyRenderer() {
    const ph = S.phone;
    const plan = tierPlan(S.tier, devDpr(), ph ? { govDpr: ph.gov.dpr, phoneScale: ph.scale } : {});
    if (Math.abs(renderer.getPixelRatio() - plan.pixelRatio) > 1e-3) {
      renderer.setPixelRatio(plan.pixelRatio);
      // Post-process targets size themselves from window resize; main.js only watches CSS size.
      window.dispatchEvent(new Event('resize'));
    }
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const shadows = plan.shadows && (!ph || ph.gov.effects.shadows);
    if (renderer.shadowMap.enabled !== shadows) {
      renderer.shadowMap.enabled = shadows;
      scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    }
  }

  function setTier(name) {
    if (!TIERS[name] || name === S.tier) return;
    S.tier = name;
    if (S.phone) S.phone.gov = makeGovernor(name, PHONE_DPR); else store.set('perf.tier', name);
    applyRenderer();
    sel.value = name;
    for (const f of listeners) f(name, TIERS[name]);
  }

  E.quality = {
    get tier() { return S.tier; },
    spec: () => TIERS[S.tier],
    set: setTier,
    onChange: (f) => (listeners.add(f), () => listeners.delete(f)),
    get dpr() { return S.phone ? S.phone.gov.dpr : tierPlan(S.tier, devDpr()).dpr; },
    get shadows() { return renderer.shadowMap.enabled; },
    get phonePreview() { return !!S.phone; },
  };
  applyRenderer();

  E.css(CSS);

  // Top bar: tier select and the Stats toggle.
  const tool = document.createElement('div');
  tool.className = 'eperf-tool';
  tool.innerHTML = `<select aria-label="Quality tier" title="Quality tier (raid/src/budget.js TIERS)">${TIER_ORDER.map((t) => `<option value="${t}">${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select><button type="button" title="Perf stats: fps, frame time, draw calls vs the phone budget">Stats</button>`;
  const sel = tool.querySelector('select'), statsBtn = tool.querySelector('button');
  sel.value = S.tier;
  sel.onchange = () => setTier(sel.value);
  statsBtn.onclick = () => setStats(!S.stats);
  E.topTool(tool);

  // HUD overlay.
  const hud = document.createElement('div');
  hud.className = 'eperf';
  const pair = (a, b, c = '') => `<span class="${c}">${a}</span><em class="${c}" data-k="${a}"></em><span class="${c}">${b}</span><em class="${c}" data-k="${b}"></em>`;
  const barRow = (k) => `<span>${k}</span><em data-k="${k}"></em><i class="bar"><u data-b="${k}"></u></i>`;
  hud.innerHTML = `<div class="eph"><b data-k="fps">--</b><span>fps</span><em data-k="ms" style="font-style:normal;color:var(--ink)">--</em><span>ms</span><span class="sp"></span><button type="button" title="Letterbox to a ${PHONE_VIEW.w}×${PHONE_VIEW.h} landscape phone, mid tier, frame-time governor on">Phone</button></div>` +
    `<div class="epg">${pair('CPU', 'GPU')}${barRow('Calls')}${barRow('Tris')}${barRow('MPix')}${pair('Geo', 'Tex', 'x')}${pair('Prog', 'DPR')}${pair('Tier', 'AA')}</div>` +
    '<div class="epn">Bars: share of the phone budget</div>';
  const K = {}, B = {};
  hud.querySelectorAll('[data-k]').forEach((el) => { K[el.dataset.k] = el; });
  hud.querySelectorAll('[data-b]').forEach((el) => { B[el.dataset.b] = el; });
  const phoneBtn = hud.querySelector('.eph button');
  phoneBtn.onclick = () => setPhone(!S.phone);
  E.overlay(hud);

  function setStats(on) {
    S.stats = on; store.set('perf.stats', on);
    statsBtn.classList.toggle('on', on); statsBtn.setAttribute('aria-pressed', on);
    hud.classList.toggle('on', on);
  }
  setStats(S.stats);

  // Phone preview: letterbox the canvas; main.js's ResizeObserver on the canvas then resizes
  // the drawing buffer and the camera aspect. The pixel ratio is scaled so the buffer matches
  // the phone's pixel count however big the letterbox is on this screen.
  const canvas = renderer.domElement;
  function layoutPhone() {
    if (!S.phone) return;
    const tr = document.getElementById('tr');
    const trH = tr && tr.offsetParent ? tr.offsetHeight : 0;
    const box = letterbox(view.clientWidth, Math.max(1, view.clientHeight - trH));
    Object.assign(canvas.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
    S.phone.scale = PHONE_VIEW.w / box.width;
    applyRenderer();
  }
  function setPhone(on) {
    if (on === !!S.phone) return;
    if (on) {
      const prevTier = S.tier;
      S.phone = { prevTier, gov: makeGovernor('mid', PHONE_DPR), scale: 1 };
      canvas.classList.add('ephone');
      if (prevTier !== 'mid') { S.tier = 'mid'; sel.value = 'mid'; for (const f of listeners) f('mid', TIERS.mid); }
      layoutPhone();
    } else {
      const { prevTier } = S.phone;
      S.phone = null;
      canvas.classList.remove('ephone');
      for (const k of ['left', 'top', 'width', 'height']) canvas.style[k] = '';
      const changed = prevTier !== S.tier;
      S.tier = prevTier; sel.value = prevTier;
      applyRenderer();
      if (changed) for (const f of listeners) f(prevTier, TIERS[prevTier]);
    }
    phoneBtn.classList.toggle('on', on); phoneBtn.setAttribute('aria-pressed', on);
  }
  new ResizeObserver(layoutPhone).observe(view);
  E.onTab(() => requestAnimationFrame(layoutPhone));

  // GPU time: a small ring of TIME_ELAPSED queries, read back a few frames later.
  const tq = renderer.capabilities.isWebGL2 ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  const freeQ = [], pendingQ = [];
  let activeQ = null;
  function gpuPoll() {
    if (!tq || !pendingQ.length) return;
    const disjoint = gl.getParameter(tq.GPU_DISJOINT_EXT);
    while (pendingQ.length && gl.getQueryParameter(pendingQ[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pendingQ.shift();
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      freeQ.push(q);
      if (!disjoint) M.gpu = ema(M.gpu, ns / 1e6, 0.1);
    }
  }

  // Counts accumulate over every pass of a frame (post-process, shadow maps) until the next frame.
  renderer.info.autoReset = false;
  const M = { frame: null, cpu: null, gpu: null, last: 0, t0: 0, dom: 0 };
  E.onBeforeRender(() => {
    renderer.info.reset();
    const now = performance.now();
    const frameMs = M.last ? now - M.last : 0;
    M.last = now;
    if (frameMs > 0 && frameMs < 250) M.frame = ema(M.frame, frameMs, 0.1);
    if (S.phone && stepGovernor(S.phone.gov, frameMs)) applyRenderer();
    if (!S.stats) return;
    gpuPoll();
    if (tq && !activeQ && pendingQ.length < 6) {
      activeQ = freeQ.pop() || gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, activeQ);
    }
    M.t0 = performance.now();
  });
  E.onAfterRender(() => {
    if (!S.stats) return;
    const now = performance.now();
    M.cpu = ema(M.cpu, now - M.t0, 0.1);
    if (activeQ) { gl.endQuery(tq.TIME_ELAPSED_EXT); pendingQ.push(activeQ); activeQ = null; }
    if (now - M.dom >= DOM_MS) { M.dom = now; draw(); }
  });

  const aa = !!gl.getContextAttributes()?.antialias;
  function draw() {
    const i = renderer.info;
    const mp = (canvas.width * canvas.height) / 1e6;
    K.fps.textContent = M.frame ? (1000 / M.frame).toFixed(M.frame > 20 ? 1 : 0) : '--';
    K.ms.textContent = M.frame ? M.frame.toFixed(1) : '--';
    K.CPU.textContent = M.cpu != null ? M.cpu.toFixed(2) + ' ms' : '--';
    K.GPU.textContent = !tq ? 'n/a' : M.gpu != null ? M.gpu.toFixed(2) + ' ms' : '…';
    K.GPU.title = tq ? 'EXT_disjoint_timer_query_webgl2' : 'This browser does not expose GPU timer queries';
    for (const r of budgetRows({ calls: i.render.calls, triangles: i.render.triangles, mp })) {
      const k = r.label;
      K[k].textContent = r.text; K[k].className = r.level; K[k].title = `${r.text} of ${fmtCount(r.budget)} phone budget`;
      B[k].className = r.level; B[k].style.width = (r.fill * 100).toFixed(1) + '%';
    }
    K.Geo.textContent = i.memory.geometries;
    K.Tex.textContent = i.memory.textures;
    K.Prog.textContent = i.programs ? i.programs.length : 'n/a';
    K.DPR.textContent = (S.phone ? S.phone.gov.dpr : renderer.getPixelRatio()).toFixed(2);
    K.DPR.title = S.phone ? `Phone DPR from the governor; the canvas renders at ${renderer.getPixelRatio().toFixed(2)}× its letterboxed CSS size` : `Device ${devDpr()}, tier cap ${TIERS[S.tier].maxDpr}`;
    K.Tier.textContent = S.phone ? S.tier + ' ph' : S.tier;
    K.Tier.title = S.phone ? `Phone preview ${PHONE_VIEW.w}×${PHONE_VIEW.h}, governor at ${Math.round(1000 / S.phone.gov.refreshMs)} Hz, shadows ${renderer.shadowMap.enabled ? 'on' : 'off'}` : `Shadows ${renderer.shadowMap.enabled ? 'on' : 'off'}`;
    const aaWanted = TIERS[S.tier].antialias;
    K.AA.textContent = aa ? 'MSAA' : 'off';
    K.AA.className = aa !== aaWanted ? 'warn' : '';
    K.AA.title = aa !== aaWanted ? `The workbench canvas is created with antialias:${aa}; the game's ${S.tier} tier uses ${aaWanted}. It can only change at context creation.` : 'Matches the tier';
  }
}
