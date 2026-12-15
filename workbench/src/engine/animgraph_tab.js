// Anim graph tab: edit D.animGraphs (state machine + blend spaces) and preview it live on one athlete.
// Defaults are shown until the first edit; only then is D.animGraphs written.
import { createRuntime, step, fire, validate, defaultGraphs } from './animgraph.js';

const NW = 128, NH = 34;
const OPS = ['>', '<', '>=', '<=', '=='];
const clone = (o) => JSON.parse(JSON.stringify(o));
const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; };
const slug = (s) => (String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'state');
const uniq = (base, taken) => { let id = base, i = 2; while (id in taken) id = base + '_' + i++; return id; };

export function condText(tr) {
  if (tr.when === 'end') return 'end';
  if (!Array.isArray(tr.when) || !tr.when.length) return '—';
  return tr.when.map((c) => (c.op === 'trigger' ? c.param : `${c.param} ${c.op} ${c.value}`)).join(' & ');
}

export function install(E) {
  const C = E.ctx;
  const { $, esc } = C;
  const AG = { sel: C.store.get('ag.sel', 'raider'), node: null, rt: null, live: {}, panel: null, svg: null, split: C.store.get('ag.split', 0.55), actor: null, vb: null, drag: null, def: null, lastKey: '', geom: {}, dbgT: 0, phone: false, rate: 1 };

  E.css(`
#agPanel{position:absolute;left:0;right:0;top:0;height:calc(var(--agh,.55) * 100%);z-index:3;background:var(--surface-1);display:flex;flex-direction:column;border-bottom:1px solid var(--line)}
#agPanel .aghead{display:flex;align-items:center;gap:8px;padding:5px 10px;font-size:12px;color:var(--ink-muted);background:var(--surface-2);flex:none}
#agPanel .aghead b{color:var(--ink);font-weight:600}
#agPanel .aghead .sp{margin-left:auto}
#agPanel .aggrip{position:absolute;left:0;right:0;bottom:-5px;height:9px;cursor:row-resize;z-index:2;touch-action:none}
#agPanel .aggrip::after{content:'';position:absolute;left:50%;top:3px;width:36px;height:3px;margin-left:-18px;border-radius:2px;background:var(--line-strong)}
#agPanel .aggrip:hover::after,#agPanel .aggrip.drag::after{background:var(--ink-muted);width:56px;margin-left:-28px}
#agPanel svg{flex:1;min-height:0;width:100%;display:block;touch-action:none;user-select:none;cursor:default}
#agPanel .agn{cursor:grab}
#agPanel .agn rect{fill:var(--surface-2);stroke:transparent;stroke-width:2}
#agPanel .agn.sel rect{fill:var(--surface-3)}
#agPanel .agn.on rect{stroke:var(--jeet)}
#agPanel .agn.any rect{fill:var(--surface-1);stroke:var(--line);stroke-dasharray:3 3}
#agPanel .agn text{fill:var(--ink);font:600 12px var(--font-ui);pointer-events:none}
#agPanel .agn text.k{fill:var(--ink-faint);font:500 9.5px var(--font-mono)}
#agPanel .agn .miss{fill:var(--haldi)}
#agPanel .age{stroke:var(--ink-faint);stroke-width:1.5;fill:none}
#agPanel .age.on{stroke:var(--jeet);stroke-width:2.2}
#agPanel .agl{fill:var(--ink-muted);font:500 9.5px var(--font-mono);paint-order:stroke;stroke:var(--surface-1);stroke-width:3px;pointer-events:none}
#agPanel .agdot{fill:var(--jeet)}
#agPanel .agentry{fill:var(--ink-faint);font:500 10px var(--font-ui)}
.agdbg{font:500 11px/1.45 var(--font-mono);color:var(--ink-muted);margin:6px 0;white-space:pre-wrap}
.agdbg b{color:var(--ink);font-weight:600}
.agdbg .bar{display:inline-block;height:6px;background:var(--jeet);vertical-align:middle;margin-right:6px;border-radius:1px}
.agprob{font-size:12px;margin:3px 0}.agprob.error{color:var(--haldi)}.agprob.warn{color:var(--ink-muted)}
.agtr{display:flex;gap:6px;align-items:center;font-size:12px;margin:3px 0}
.agtr span{flex:1;min-width:0}.agtr code{font:500 11px var(--font-mono);color:var(--ink-muted)}
.agst .dot.on{background:var(--jeet)}
.agsamp{display:grid;grid-template-columns:minmax(0,1fr) 54px 54px 26px;gap:4px;align-items:center;margin:3px 0}
.agsamp.one{grid-template-columns:minmax(0,1fr) 60px 26px}
.agsamp input{min-height:24px;font-size:11px;padding:0 4px}
`);

  // ----------------------------------------------------------------- data --
  const defaults = () => (AG.def ||= defaultGraphs(C.D.slots || {}));
  const owned = () => C.D.animGraphs && Object.keys(C.D.animGraphs).length > 0;
  const graphs = () => (owned() ? C.D.animGraphs : defaults());
  const G = () => graphs()[AG.sel] || Object.values(graphs())[0];
  const gid = () => (graphs()[AG.sel] ? AG.sel : Object.keys(graphs())[0]);
  function own() { if (!owned()) { C.D.animGraphs = clone(defaults()); AG.def = null; } return G(); }
  function edit(fn, { side = true } = {}) { own(); fn(G()); C.changed(); if (side) C.renderSide(); draw(); }
  const clipNames = () => Object.keys(C.CLIPS);
  const problems = () => validate(G(), C.CLIPS);
  const missing = (c) => !!c && !C.CLIPS[c];

  function reset() {
    const g = G(); AG.rt = createRuntime(g); AG.live = {};
    for (const [k, p] of Object.entries(g.params || {})) if (k !== 'triggers' && p && typeof p === 'object') AG.live[k] = +p.value || 0;
    AG.lastKey = '';
  }

  // ---------------------------------------------------------------- graph --
  function layout() {
    AG.phone = C.isPhone();
    if (AG.phone) { AG.panel?.remove(); AG.panel = AG.svg = null; C.camera.clearViewOffset(); C.frame([0, 0.95, 0], [2.0, 1.45, 4.2], true); return; }
    if (!AG.panel) {
      const p = document.createElement('div'); p.id = 'agPanel';
      p.innerHTML = '<div class="aghead"></div><svg xmlns="http://www.w3.org/2000/svg"></svg><div class="aggrip" role="separator" aria-orientation="horizontal" title="Drag to resize the graph"></div>';
      C.view.appendChild(p); AG.panel = p; AG.svg = p.querySelector('svg'); bindSvg(AG.svg);
      const grip = p.querySelector('.aggrip');
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag');
        const top = C.view.getBoundingClientRect().top, h = C.view.clientHeight;
        grip.onpointermove = (m) => { AG.split = Math.max(0.2, Math.min(0.8, (m.clientY - top) / h)); splitView(); };
        grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; grip.classList.remove('drag'); C.store.set('ag.split', AG.split); draw(); };
      });
      grip.addEventListener('dblclick', () => { AG.split = 0.55; C.store.set('ag.split', AG.split); splitView(); draw(); });
    }
    splitView();
    C.frame([0, 0.95, 0], [3.4, 1.6, 6.6], true);
    draw();
  }

  // The graph takes the top AG.split of the view; the athlete is pushed into the rest.
  function splitView() { C.view.style.setProperty('--agh', AG.split); C.camera.setViewOffset(1, 1, 0, -AG.split / 2, 1, 1); }

  function fitBox(g) {
    const ps = Object.values(g.states).map((s) => s.pos || [0, 0]);
    if (usesAny(g)) ps.push(anyPos(g));
    if (!ps.length) return [0, 0, 400, 200];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of ps) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pad = 70, w = Math.max(360, x1 - x0 + NW + pad * 2), h = Math.max(200, y1 - y0 + NH + pad * 2);
    return [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h];
  }
  const usesAny = (g) => (g.transitions || []).some((t) => t.from === '*');
  const anyPos = (g) => g.anyPos || [Math.min(...Object.values(g.states).map((s) => s.pos?.[0] ?? 0)) - 40, Math.max(...Object.values(g.states).map((s) => s.pos?.[1] ?? 0)) + 90];

  function edgeEnds(a, b, off) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const nx = -uy * off, ny = ux * off;
    const cut = (sx, sy) => Math.min((NW / 2 + 5) / Math.max(1e-6, Math.abs(sx)), (NH / 2 + 5) / Math.max(1e-6, Math.abs(sy)));
    const t = cut(ux, uy);
    return [a[0] + ux * t + nx, a[1] + uy * t + ny, b[0] - ux * t + nx, b[1] - uy * t + ny];
  }

  function draw() {
    if (!AG.svg) return;
    const g = G(); if (!g) { AG.svg.innerHTML = ''; return; }
    if (!AG.drag) AG.vb = fitBox(g);
    AG.svg.setAttribute('viewBox', AG.vb.join(' '));
    const pos = (id) => (id === '*' ? anyPos(g) : g.states[id]?.pos || [0, 0]);
    const pairs = new Set((g.transitions || []).map((t) => t.from + '>' + t.to));
    AG.geom = {};
    let edges = '';
    (g.transitions || []).forEach((t, i) => {
      if (!(t.from === '*' || g.states[t.from]) || !g.states[t.to] || t.from === t.to) return;
      const off = pairs.has(t.to + '>' + t.from) ? 7 : 0;
      const [x1, y1, x2, y2] = edgeEnds(pos(t.from), pos(t.to), off);
      AG.geom[t.from + '>' + t.to] ??= [x1, y1, x2, y2];
      // Labels sit on the edge's own side, so a two-way pair reads as two labels instead of one smudge.
      const L = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / L, ny = (x2 - x1) / L, k = off ? 9 : 0;
      const mx = (x1 + x2) / 2 + nx * k, my = (y1 + y2) / 2 + ny * k + (off && Math.abs(ny) > 0.5 ? Math.sign(ny) * 4 : -3);
      edges += `<line class="age" data-e="${esc(t.from + '>' + t.to)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#agArr)"/>` +
        `<text class="agl" x="${mx}" y="${my}" text-anchor="middle" dominant-baseline="middle"><title>${esc(condText(t))} · blend ${(+t.blend || 0).toFixed(2)} s</title>${esc(condText(t))}</text>`;
    });
    let nodes = '';
    const node = (id, st, cls) => {
      const [x, y] = pos(id);
      const miss = st && (st.kind === 'blend' ? !g.blendSpaces?.[st.space] || (g.blendSpaces[st.space].samples || []).some((s) => missing(s.clip)) : missing(st.clip));
      const kind = !st ? 'any state' : st.kind === 'blend' ? 'blend · ' + (g.blendSpaces?.[st.space]?.axes || []).join(' × ') : (st.loop === false ? 'once' : 'loop');
      return `<g class="agn ${cls}" data-n="${esc(id)}" transform="translate(${x - NW / 2},${y - NH / 2})"><rect width="${NW}" height="${NH}" rx="5"/>` +
        `<text x="10" y="15">${esc(st ? st.name || id : 'Any state')}</text><text class="k" x="10" y="27">${esc(kind)}</text>${miss ? `<circle class="miss" cx="${NW - 9}" cy="9" r="3.5"><title>Missing clip</title></circle>` : ''}</g>`;
    };
    for (const [id, st] of Object.entries(g.states)) nodes += node(id, st, id === AG.node ? 'sel' : '');
    if (usesAny(g)) nodes += node('*', null, 'any');
    let entry = '';
    if (g.states[g.entry]) { const [x, y] = pos(g.entry); entry = `<text class="agentry" x="${x - NW / 2}" y="${y - NH / 2 - 6}">▸ entry</text>`; }
    AG.svg.innerHTML = `<defs><marker id="agArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--ink-faint)"/></marker>` +
      `<pattern id="agGrid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.8" fill="var(--surface-3)"/></pattern></defs>` +
      `<rect x="${AG.vb[0] - 2000}" y="${AG.vb[1] - 2000}" width="${AG.vb[2] + 4000}" height="${AG.vb[3] + 4000}" fill="url(#agGrid)"/>` +
      edges + nodes + entry + '<circle class="agdot" r="4" style="display:none"/>';
    AG.lastKey = '';
    head();
  }

  function head() {
    if (!AG.panel) return;
    const g = G(), pr = problems(), err = pr.filter((p) => p.level === 'error').length;
    AG.panel.querySelector('.aghead').innerHTML = `<b>${esc(g?.name || '')}</b><span>state machine · drag nodes, click to edit · drag the bar below to resize</span><span class="sp pill" style="${err ? 'color:var(--haldi)' : ''}">${pr.length ? `${pr.length} problem${pr.length === 1 ? '' : 's'}` : 'valid'}</span>`;
  }

  function svgPoint(svg, e) { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const m = svg.getScreenCTM(); return m ? p.matrixTransform(m.inverse()) : { x: 0, y: 0 }; }
  function bindSvg(svg) {
    svg.addEventListener('pointerdown', (e) => {
      const n = e.target.closest('.agn');
      if (!n) { if (AG.node) { AG.node = null; C.renderSide(); draw(); } return; }
      const id = n.dataset.n, g = G(), p0 = svgPoint(svg, e);
      const start = id === '*' ? anyPos(g) : g.states[id].pos || [0, 0];
      AG.drag = { id, p0, start: [...start], moved: false };
      try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic events have no live pointer */ }
      e.preventDefault();
    });
    svg.addEventListener('pointermove', (e) => {
      const d = AG.drag; if (!d) return;
      const p = svgPoint(svg, e), dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      const np = [Math.round((d.start[0] + dx) / 5) * 5, Math.round((d.start[1] + dy) / 5) * 5];
      const g = G(); if (d.id === '*') g.anyPos = np; else if (g.states[d.id]) g.states[d.id].pos = np;
      draw();
    });
    const up = () => {
      const d = AG.drag; if (!d) return; AG.drag = null;
      if (d.moved) {
        const g = G(); const np = d.id === '*' ? g.anyPos : g.states[d.id]?.pos;
        if (!owned()) { // the drag moved a default node: keep it by making the graphs the user's own
          if (d.id === '*') delete g.anyPos; else g.states[d.id].pos = d.start;
          own(); const og = G(); if (d.id === '*') og.anyPos = np; else og.states[d.id].pos = np;
        }
        C.changed(); draw();
      } else { AG.node = d.id === '*' ? null : d.id; C.renderSide(); draw(); }
    };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------- per frame --
  function liveUpdate() {
    const rt = AG.rt; if (!rt?.debug) return;
    const dbg = rt.debug, key = dbg.state + '|' + (dbg.transition ? dbg.transition.from + '>' + dbg.transition.to : '');
    if (key !== AG.lastKey) {
      AG.lastKey = key;
      if (AG.svg) {
        AG.svg.querySelectorAll('.agn').forEach((n) => n.classList.toggle('on', n.dataset.n === dbg.state));
        const ek = dbg.transition ? dbg.transition.from + '>' + dbg.transition.to : '';
        AG.svg.querySelectorAll('.age').forEach((l) => l.classList.toggle('on', l.dataset.e === ek));
      }
      $('side').querySelectorAll('.agst').forEach((b) => b.querySelector('.dot').classList.toggle('on', b.dataset.agn === dbg.state));
      if (AG.phone) C.hud(G().name, 'state: ' + (G().states[dbg.state]?.name || dbg.state));
    }
    if (AG.svg) {
      const dot = AG.svg.querySelector('.agdot'), gm = dbg.transition && AG.geom[dbg.transition.from + '>' + dbg.transition.to];
      if (dot) { if (gm) { const t = dbg.progress; dot.style.display = ''; dot.setAttribute('cx', gm[0] + (gm[2] - gm[0]) * t); dot.setAttribute('cy', gm[1] + (gm[3] - gm[1]) * t); } else dot.style.display = 'none'; }
    }
    if ((AG.dbgT += 1) % 6) return;
    const el = $('side').querySelector('#agDbg'); if (!el) return;
    const g = G(), nm = (id) => esc(g.states[id]?.name || id);
    el.innerHTML = `state  <b>${nm(dbg.state)}</b>\n` +
      (dbg.transition ? `blend  ${nm(dbg.transition.from === '*' ? rt.from[0]?.state : dbg.transition.from)} → ${nm(dbg.transition.to)}  <b>${Math.round(dbg.progress * 100)}%</b>\n` : 'blend  —\n') +
      dbg.entries.slice().sort((a, b) => b.w - a.w).map((e) => `<span class="bar" style="width:${Math.max(1, e.w * 60).toFixed(0)}px"></span>${(e.w * 100).toFixed(0).padStart(3)}%  ${esc(C.clipLabel(e.clip))}${missing(e.clip) ? ' <span style="color:var(--haldi)">missing</span>' : ''}`).join('\n');
  }

  // ------------------------------------------------------------------- tab --
  const t = E.tab({
    id: 'animgraph', name: 'Anim graph', transport: false,
    enter() {
      AG.def = null; if (!graphs()[AG.sel]) AG.sel = gid();
      C.setBackdrop('studio'); reset(); this.rebuild(); layout();
    },
    rebuild() {
      if (AG.actor) { C.dropActor(AG.actor); AG.actor = null; }
      const def = /def/i.test(AG.sel) || /defend/i.test(G()?.name || '');
      const sq = C.D.squads?.[def ? 1 : 0] || {};
      AG.actor = C.addActor({ jersey: sq.color, shorts: sq.alt, skin: 0.5 }, C.DATA.BUILDS[def ? 'cover' : 'tall'].s);
      AG.actor.place(0, 0, 25);
    },
    update(dt) {
      const g = G(); if (!g || !AG.rt) return;
      const out = step(AG.rt, g, AG.live, dt * AG.rate, C.DUR);
      AG.actor?.pose(out.filter((e) => C.CLIPS[e.clip]));
      liveUpdate();
    },
    exit() { C.view.style.removeProperty('--agh'); AG.panel?.remove(); AG.panel = AG.svg = null; AG.actor = null; AG.drag = null; C.camera.clearViewOffset(); },
    list() {
      const gs = graphs();
      return '<div class="grp">Anim graphs</div>' + Object.entries(gs).map(([k, g]) => {
        const n = Object.keys(g.states || {}).length, pr = validate(g, C.CLIPS).filter((p) => p.level === 'error').length;
        return `<button class="it ${k === gid() ? 'on' : ''}" data-agg="${esc(k)}"><span class="dot" style="${pr ? 'background:var(--haldi)' : ''}"></span><span>${esc(g.name || k)}<small>${n} states · ${(g.transitions || []).length} transitions${pr ? ` · ${pr} missing` : ''}${owned() ? '' : ' · default'}</small></span></button>`;
      }).join('') + '<div class="row" style="padding:8px"><button class="sm" id="agNew">+ New graph</button></div>';
    },
    side() { return sideHTML(); },
    afterSide() { const st = AG.rt?.debug?.state; $('side').querySelectorAll('.agst').forEach((b) => b.querySelector('.dot').classList.toggle('on', b.dataset.agn === st)); },
  });

  // --------------------------------------------------------------- inspector --
  const fld = (label, inner) => `<label class="fld"><span>${esc(label)}</span>${inner}</label>`;
  const inTxt = (p, v) => `<input type="text" data-ag="${esc(p)}" value="${esc(v ?? '')}">`;
  const inNum = (p, v, step = 0.05) => `<input type="number" data-ag="${esc(p)}" data-t="n" step="${step}" value="${esc(v ?? 0)}">`;
  const selHTML = (attr, opts, cur) => `<select ${attr}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  function clipOpts(cur) {
    const names = clipNames().sort((a, b) => C.clipLabel(a).localeCompare(C.clipLabel(b)));
    const o = names.map((n) => [n, C.clipLabel(n)]);
    if (cur && !C.CLIPS[cur]) o.unshift([cur, '⚠ missing: ' + cur]);
    return o;
  }

  function sideHTML() {
    const g = G(); if (!g) return '';
    const P = g.params || {}, num = Object.entries(P).filter(([k, p]) => k !== 'triggers' && p && typeof p === 'object');
    const trig = P.triggers || [];
    const live = `<div class="sec" data-k="live"><h3>Preview <button class="sm ghost" id="agReset">Restart</button></h3>` +
      fld('Time', selHTML('id="agRate"', [[1, '1×'], [0.5, '0.5×'], [0.25, '0.25×'], [0.1, '0.1× (study blends)']], AG.rate)) +
      num.map(([k, p]) => `<label class="fld"><span>${esc(k)}</span><span class="rng"><input type="range" data-live="${esc(k)}" min="${p.min}" max="${p.max}" step="${((p.max - p.min) / 100) || 0.01}" value="${AG.live[k] ?? p.value}"><input type="number" data-live="${esc(k)}" step="0.1" value="${(+(AG.live[k] ?? p.value)).toFixed(2)}"></span></label>`).join('') +
      (trig.length ? `<div class="row">${trig.map((n) => `<button class="pri sm" data-fire="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '') +
      `<div class="agdbg" id="agDbg"></div></div>`;
    const states = AG.phone ? `<div class="sec" data-k="states"><h3>States <span class="small mute">${Object.keys(g.states).length}</span></h3>` +
      Object.entries(g.states).map(([id, s]) => `<button class="it agst ${id === AG.node ? 'on' : ''}" data-agn="${esc(id)}"><span class="dot"></span><span>${esc(s.name || id)}${id === g.entry ? ' <span class="small mute">· entry</span>' : ''}<small>${esc((g.transitions || []).filter((t) => t.from === id).map((t) => '→ ' + (g.states[t.to]?.name || t.to) + ' (' + condText(t) + ')').join(', ') || 'no transitions out')}</small></span></button>`).join('') + '</div>' : '';
    return live + states + nodeHTML(g) + graphHTML(g) + probHTML();
  }

  function nodeHTML(g) {
    const id = AG.node, s = g.states[id]; if (!s) return '';
    const b = `states.${id}`;
    const sp = s.kind === 'blend' ? g.blendSpaces?.[s.space] : null;
    const spaces = Object.keys(g.blendSpaces || {});
    const outs = (g.transitions || []).map((t, i) => [t, i]).filter(([t]) => t.from === id);
    const ins = (g.transitions || []).filter((t) => t.to === id).length;
    const condOpts = [['end', 'clip ends'], ...(g.params?.triggers || []).map((n) => ['trigger:' + n, 'trigger ' + n]),
      ...Object.keys(g.params || {}).filter((k) => k !== 'triggers').flatMap((k) => OPS.map((o) => [`${k}:${o}`, `${k} ${o}`]))];
    let h = `<div class="sec" data-k="node"><h3>${esc(s.name || id)} <button class="sm ghost" id="agDelState">Delete</button></h3>` +
      fld('Name', inTxt(b + '.name', s.name)) +
      fld('Kind', selHTML(`data-ag="${b}.kind" data-r="1"`, [['clip', 'Clip'], ['blend', 'Blend space']], s.kind || 'clip'));
    if (s.kind === 'blend') h += fld('Blend space', selHTML(`data-ag="${b}.space" data-r="1"`, [['', '—'], ...spaces.map((k) => [k, k])], s.space || ''));
    else h += fld('Clip', selHTML(`data-ag="${b}.clip" data-r="1"`, clipOpts(s.clip), s.clip || ''));
    h += `<label class="row" style="justify-content:space-between"><span>Loop</span><input type="checkbox" data-ag="${b}.loop" data-t="b" ${s.loop !== false ? 'checked' : ''}></label>` +
      fld('Play rate', inNum(b + '.speed', s.speed ?? 1)) +
      `<div class="row">${id === g.entry ? '<span class="pill">entry state</span>' : '<button class="sm" id="agEntry">Make entry</button>'}<span class="small mute">${ins} in · ${outs.length} out</span></div>`;
    if (sp) {
      const two = (sp.axes || []).length > 1;
      h += `<p class="small mute">Blend space <b>${esc(s.space)}</b> · axes ${esc((sp.axes || []).join(' × '))}</p>` +
        (sp.samples || []).map((smp, i) => `<div class="agsamp ${two ? '' : 'one'}">${selHTML(`data-ag="blendSpaces.${s.space}.samples.${i}.clip" data-r="1"`, clipOpts(smp.clip), smp.clip)}` +
          (sp.axes || []).map((_, k) => inNum(`blendSpaces.${s.space}.samples.${i}.at.${k}`, smp.at?.[k] ?? 0, 0.1)).join('') + `<button class="sm ghost" data-delsamp="${i}">✕</button></div>`).join('') +
        `<div class="row"><button class="sm" id="agAddSamp">Add sample</button></div>`;
    }
    h += `</div><div class="sec" data-k="trans"><h3>Transitions out</h3>` +
      (outs.map(([t, i]) => `<div class="agtr"><span>→ ${esc(g.states[t.to]?.name || t.to)} <code>${esc(condText(t))}</code></span>${inNum(`transitions.${i}.blend`, t.blend ?? 0.2, 0.05).replace('<input', '<input style="width:56px" title="Blend seconds"')}<button class="sm ghost" data-deltr="${i}">✕</button></div>`).join('') || '<p class="small mute">None yet.</p>') +
      fld('To', selHTML('id="agTrTo"', Object.entries(g.states).filter(([k]) => k !== id).map(([k, v]) => [k, v.name || k]), '')) +
      fld('When', selHTML('id="agTrWhen"', condOpts, '')) +
      fld('Value', '<input type="number" id="agTrVal" step="0.1" value="0">') +
      fld('Blend (s)', '<input type="number" id="agTrBlend" step="0.05" value="0.25">') +
      `<div class="row"><button class="sm" id="agAddTr">Add transition</button></div></div>`;
    return h;
  }

  function graphHTML(g) {
    const P = g.params || {};
    const num = Object.entries(P).filter(([k, p]) => k !== 'triggers' && p && typeof p === 'object');
    return `<div class="sec" data-k="graph"><h3>Graph ${Object.keys(graphs()).length > 1 ? '<button class="sm ghost" id="agDelGraph">Delete graph</button>' : ''}</h3>` +
      fld('Name', inTxt('name', g.name)) +
      fld('Entry', selHTML('data-ag="entry" data-r="1"', Object.entries(g.states).map(([k, v]) => [k, v.name || k]), g.entry)) +
      `<div class="row"><input type="text" id="agNewName" placeholder="New state name" style="flex:1"><select id="agNewKind" style="width:auto"><option value="clip">Clip</option><option value="blend">Blend</option></select><button class="sm" id="agAddState">Add state</button></div>` +
      `<p class="small mute">Parameters (min · max · start)</p>` +
      num.map(([k, p]) => `<div class="agsamp"><span class="small">${esc(k)}</span>${inNum(`params.${k}.min`, p.min, 0.1)}${inNum(`params.${k}.max`, p.max, 0.1)}<button class="sm ghost" data-delparam="${esc(k)}">✕</button></div>`).join('') +
      `<p class="small mute">Triggers</p><div class="chips">${(P.triggers || []).map((n) => `<button data-deltrig="${esc(n)}" title="Remove">${esc(n)} ✕</button>`).join('')}</div>` +
      `<div class="row"><input type="text" id="agNewParam" placeholder="name" style="flex:1"><select id="agNewParamK" style="width:auto"><option value="num">Number</option><option value="trigger">Trigger</option></select><button class="sm" id="agAddParam">Add</button></div>` +
      `<p class="small mute">Blend spaces: ${Object.entries(g.blendSpaces || {}).map(([k, s]) => `${esc(k)} (${esc((s.axes || []).join(' × '))}, ${(s.samples || []).length})`).join(', ') || 'none'}</p>` +
      `<div class="row"><select id="agSpAxes" style="flex:1">${num.map(([k]) => `<option value="${esc(k)}">${esc(k)}</option>`).join('')}${num.length > 1 ? num.flatMap(([a]) => num.filter(([b]) => b !== a).map(([b]) => `<option value="${esc(a + ',' + b)}">${esc(a + ' × ' + b)}</option>`)).join('') : ''}</select><button class="sm" id="agAddSpace">New blend space</button></div></div>`;
  }

  function probHTML() {
    const pr = problems();
    return `<div class="sec" data-k="problems"><h3>Problems <span class="small mute">${pr.length}</span></h3>` +
      (pr.length ? pr.map((p) => `<div class="agprob ${p.level}">${p.level === 'error' ? '⚠ ' : ''}${esc(p.msg)}</div>`).join('') : '<p class="small mute">None. Every clip exists and every state can be reached.</p>') + '</div>';
  }

  // ---------------------------------------------------------------- events --
  const active = () => C.TAB === t;
  $('list').addEventListener('click', (e) => {
    if (!active()) return;
    if (e.target.id === 'agNew') {
      own(); const id = uniq('graph', C.D.animGraphs), idle = C.D.slots?.raider_idle?.clip || 'KB_idle_raider_prowl';
      C.D.animGraphs[id] = { name: 'New graph', params: { speed: { min: 0, max: 6, value: 0 }, triggers: [] }, blendSpaces: {}, states: { idle: { name: 'Idle', kind: 'clip', clip: idle, loop: true, speed: 1, pos: [120, 80] } }, transitions: [], entry: 'idle' };
      AG.sel = id; C.store.set('ag.sel', id); C.changed(); select(); return;
    }
    const b = e.target.closest('[data-agg]'); if (!b) return;
    AG.sel = b.dataset.agg; C.store.set('ag.sel', AG.sel); select();
  });
  function select() { AG.node = null; reset(); t.rebuild(); C.renderLib(); C.renderSide(); draw(); }

  const S = $('side');
  S.addEventListener('input', (e) => {
    if (!active()) return;
    const L = e.target.dataset?.live;
    if (L != null) { const v = +e.target.value; if (!isFinite(v)) return; AG.live[L] = v; S.querySelectorAll(`[data-live="${CSS.escape(L)}"]`).forEach((o) => { if (o !== e.target) o.value = o.type === 'number' ? v.toFixed(2) : v; }); return; }
    const el = e.target.closest('[data-ag]'); if (!el || el.tagName === 'SELECT' || el.type === 'checkbox') return;
    let v = el.value; if (el.dataset.t === 'n') { v = +v; if (!isFinite(v)) return; }
    edit((g) => setPath(g, el.dataset.ag, v), { side: false });
    if (el.dataset.ag === 'name' || el.dataset.ag.endsWith('.name')) C.renderLib();
  });
  S.addEventListener('change', (e) => {
    if (!active()) return;
    if (e.target.id === 'agRate') { AG.rate = +e.target.value || 1; return; }
    const el = e.target.closest('[data-ag]'); if (!el || (el.tagName !== 'SELECT' && el.type !== 'checkbox')) return;
    const p = el.dataset.ag, v = el.type === 'checkbox' ? el.checked : el.value;
    edit((g) => {
      setPath(g, p, v);
      const m = /^states\.([^.]+)\.kind$/.exec(p);
      if (m) { const s = g.states[m[1]]; if (v === 'blend' && !s.space) s.space = Object.keys(g.blendSpaces || {})[0] || ''; if (v === 'clip' && !s.clip) s.clip = C.D.slots?.raider_idle?.clip; }
    });
    C.renderLib();
  });
  S.addEventListener('click', (e) => {
    if (!active()) return;
    const tg = e.target.closest('button,[data-agn]'); if (!tg) return;
    const d = tg.dataset, id = tg.id;
    if (d.fire) { if (AG.rt) fire(AG.rt, d.fire); return; }
    if (d.agn) { AG.node = d.agn; C.renderSide(); return; }
    if (id === 'agReset') { reset(); C.renderSide(); return; }
    if (id === 'agEntry') return edit((g) => { g.entry = AG.node; });
    if (id === 'agDelState') {
      const n = AG.node; AG.node = null;
      return edit((g) => { delete g.states[n]; g.transitions = (g.transitions || []).filter((x) => x.from !== n && x.to !== n); if (g.entry === n) g.entry = Object.keys(g.states)[0]; });
    }
    if (d.deltr != null) return edit((g) => { g.transitions.splice(+d.deltr, 1); });
    if (d.delsamp != null) return edit((g) => { g.blendSpaces[g.states[AG.node].space].samples.splice(+d.delsamp, 1); });
    if (id === 'agAddSamp') return edit((g) => { const sp = g.blendSpaces[g.states[AG.node].space]; const last = sp.samples[sp.samples.length - 1]; sp.samples.push({ clip: last?.clip || C.D.slots?.raider_walk?.clip, at: (sp.axes || []).map((_, k) => (last?.at?.[k] ?? 0) + 1) }); });
    if (id === 'agAddTr') {
      const to = S.querySelector('#agTrTo')?.value, w = S.querySelector('#agTrWhen')?.value, val = +S.querySelector('#agTrVal').value || 0, bl = Math.max(0, +S.querySelector('#agTrBlend').value || 0);
      if (!to || !w) return;
      let when = 'end';
      if (w.startsWith('trigger:')) when = [{ param: w.slice(8), op: 'trigger' }];
      else if (w !== 'end') { const [param, op] = w.split(':'); when = [{ param, op, value: val }]; }
      return edit((g) => { (g.transitions ||= []).push({ from: AG.node, to, when, blend: bl }); });
    }
    if (id === 'agAddState') {
      const name = S.querySelector('#agNewName').value.trim() || 'New state', kind = S.querySelector('#agNewKind').value;
      return edit((g) => {
        const nid = uniq(slug(name), g.states); const ps = Object.values(g.states).map((s) => s.pos || [0, 0]);
        const y = ps.length ? Math.max(...ps.map((p) => p[1])) + 110 : 80;
        g.states[nid] = kind === 'blend' ? { name, kind, space: Object.keys(g.blendSpaces || {})[0] || '', loop: true, speed: 1, pos: [120, y] } : { name, kind: 'clip', clip: C.D.slots?.raider_idle?.clip, loop: true, speed: 1, pos: [120, y] };
        if (!g.states[g.entry]) g.entry = nid;
        AG.node = nid;
      });
    }
    if (d.delparam) return edit((g) => { delete g.params[d.delparam]; delete AG.live[d.delparam]; });
    if (d.deltrig) return edit((g) => { g.params.triggers = g.params.triggers.filter((n) => n !== d.deltrig); });
    if (id === 'agAddParam') {
      const name = slug(S.querySelector('#agNewParam').value.trim()).replace(/_(\w)/g, (_, c) => c.toUpperCase()); if (!name || name === 'triggers') return;
      const k = S.querySelector('#agNewParamK').value;
      return edit((g) => {
        g.params ||= {};
        if (k === 'trigger') { g.params.triggers ||= []; if (!g.params.triggers.includes(name)) g.params.triggers.push(name); }
        else if (!g.params[name]) { g.params[name] = { min: 0, max: 1, value: 0 }; AG.live[name] = 0; }
      });
    }
    if (id === 'agAddSpace') {
      const axes = (S.querySelector('#agSpAxes')?.value || '').split(',').filter(Boolean); if (!axes.length) return;
      return edit((g) => {
        g.blendSpaces ||= {}; const sid = uniq(slug(axes.join('_')), g.blendSpaces);
        const c0 = C.D.slots?.raider_idle?.clip, c1 = C.D.slots?.raider_walk?.clip;
        g.blendSpaces[sid] = { axes, samples: [{ clip: c0, at: axes.map(() => 0) }, { clip: c1, at: axes.map((a) => +g.params[a]?.max || 1) }] };
        const s = g.states[AG.node]; if (s && s.kind === 'blend' && !g.blendSpaces[s.space]) s.space = sid;
        C.toast('Added blend space ' + sid);
      });
    }
    if (id === 'agDelGraph') {
      own(); delete C.D.animGraphs[AG.sel]; AG.sel = Object.keys(C.D.animGraphs)[0]; C.changed(); select();
    }
  });

  matchMedia('(max-width:860px)').addEventListener('change', () => { if (active()) { layout(); C.renderSide(); } });
}
