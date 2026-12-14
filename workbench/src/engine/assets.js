// Content Browser: every asset in the game data in one place, with what uses
// what, version history and lazy thumbnails rendered with the editor's own renderer.
import { buildItem } from '../items.js';
import { TYPES, TYPE_LABEL, TYPE_TAB, buildAssetIndex, byId, isUnused, search, fmtBytes } from './assets_model.js';

const TAB_NAME = { animations: 'Animations', players: 'Players', models: 'Models', items: 'Items', arenas: 'Arenas', sounds: 'Sounds', materials: 'Materials', sequencer: 'Sequencer', animgraph: 'Anim graph', lighting: 'Lighting', post: 'Post', versions: 'Versions', data: 'Save & export' };
const COLOR = { clip: '#38C8F5', action: '#FFC53D', body: '#B99AF0', item: '#3CCF7A', arena: '#E8673A', sound: '#F07AB0', music: '#E05AD0', material: '#9AA3B2', sequence: '#5AD3F7', animGraph: '#7AD7B0', look: '#F2D27A', snapshot: '#6B7382' };
const GLYPH = { clip: '▶', action: 'A', body: 'B', item: 'I', arena: '▦', sound: '♪', music: '♫', material: 'M', sequence: 'S', animGraph: 'G', look: 'L', snapshot: '◷' };
const TS = 128;

export function install(E) {
  const ctx = E.ctx; const { THREE, $, esc, store } = ctx;
  const S = { type: store.get('as.type', 'all'), q: '', unusedOnly: false, sel: store.get('as.sel', ''), view: 'grid', t: 0 };
  let entries = [], ix = new Map(), grid = null, prev = null;
  const thumbs = new Map(); let queue = [];
  let rt = null, tScene = null, tCam = null, buf = null; const tActors = {};

  E.css(`
#asGrid{position:absolute;inset:0;overflow:auto;background:var(--ground);padding:52px 12px 16px;display:grid;grid-template-columns:repeat(auto-fill,116px);justify-content:center;gap:10px;align-content:start;scrollbar-width:thin}
#asGrid.big{display:flex;align-items:center;justify-content:center}
.asT{display:flex;flex-direction:column;gap:4px;background:var(--surface-1);border:0;border-radius:6px;padding:6px;text-align:left;color:var(--ink);cursor:pointer;transform:none;font-weight:400}
.asT:hover{background:var(--surface-2)}.asT.on{background:var(--surface-3)}
.asT .im{flex:none;width:104px;height:104px;border-radius:4px;background:var(--surface-2);overflow:hidden;position:relative}
.asT .im img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.asT .gl{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:700 30px var(--font-ui);color:var(--ground);opacity:.9}
.asT .ty{position:absolute;left:0;right:0;bottom:0;height:3px}
.asT b{font:500 12px var(--font-ui);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.asT small{font:400 10.5px var(--font-mono);color:var(--ink-faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.asBig{width:min(60%,320px)}.asBig .gl{font-size:72px}.asBig b{font-size:15px}
.asChips button.on{background:var(--surface-3);color:var(--ink)}
.asChips button small{font:400 10px var(--font-mono);color:var(--ink-faint);margin-left:4px}
.take .row button{color:var(--ink-muted);font-weight:500}
.asRow{display:flex;gap:6px;align-items:center}.asRow input{flex:1}
.it .asU{font:500 10px var(--font-mono);color:var(--ink-faint)}
.asKv{display:grid;grid-template-columns:5.5em 1fr;gap:3px 10px;font-size:12px;margin:6px 0}.asKv span{color:var(--ink-muted);text-align:right}.asKv code{font:400 11.5px var(--font-mono);word-break:break-all}
@media (max-width:860px){.asChips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}.asChips button{flex:none}#asGrid{padding:76px 6px 8px;grid-template-columns:repeat(auto-fill,80px);gap:6px}.asT .im{width:72px;height:72px}.asT{padding:4px}.asT b{font-size:10.5px}.asT small{display:none}.asT .gl{font-size:20px}.asBig .gl{font-size:48px}}
`);

  const tier = () => E.quality?.tier ?? 'high';
  const tabExists = (id) => !!document.querySelector(`#tabs [data-tab="${id}"]`) || ctx.TAB.id === id;
  const clipBytes = (n) => { const c = ctx.CLIPS[n]; return c ? c.tracks.reduce((s, t) => s + (t.times.length + t.values.length) * 4, 0) : undefined; };

  function refresh() {
    const D = ctx.D, DATA = ctx.DATA || {};
    entries = buildAssetIndex({ D, VERSIONS: DATA.VERSIONS || {}, clipNames: Object.keys(ctx.CLIPS),
      meta: { slots: DATA.SLOTS, slotGroups: DATA.SLOT_GROUPS, snapshots: store.get('versions', []), clipLabel: ctx.clipLabel, clipBytes, clipDur: (n) => (ctx.CLIPS[n] ? ctx.DUR(n) : undefined) } });
    ix = byId(entries);
  }
  function shown() {
    let l = search(entries, S.q, S.type === 'all' ? null : [S.type]);
    if (S.unusedOnly) l = l.filter(isUnused);
    return l;
  }
  const sub = (e) => e.type === 'clip' ? (e.missing ? 'missing' : `${e.dur?.toFixed(2) ?? '?'} s`) : e.type === 'action' ? (ix.get(e.refs[0])?.name || '') : e.type === 'item' ? (ctx.DATA.ITEM_KINDS?.[e.kind] || e.kind || '') : e.type === 'body' ? (e.id.startsWith('model:') ? 'model' : e.key) : e.type === 'snapshot' ? new Date(e.at || 0).toLocaleDateString() : e.key;

  // ---------------------------------------------------------------- thumbnails
  function thumbKey(e) {
    if (e.type === 'clip' && !e.missing && ctx.CLIPS[e.key]) return 'clip:' + e.key;
    if (e.type === 'action') { const c = ix.get(e.refs[0]); return c ? thumbKey(c) : null; }
    if (e.type === 'item') { const it = ctx.D.items[e.key]; return it ? `item:${e.key}:${it.kind}:${it.color}:${it.accent}:${it.text}:${it.glb ? it.glb.length : 0}` : null; }
    if (e.type === 'body' && !e.id.startsWith('model:')) return 'body:' + e.key;
    if (e.type === 'arena') { const a = ctx.D.arenas[e.key]; return a ? `arena:${e.key}:${a.mat}:${a.mat2}:${a.lobby}:${a.line}:${a.floor}` : null; }
    return null;
  }
  function tileHtml(e, big) {
    const k = thumbKey(e); let img = k && thumbs.get(k);
    if (!img && k?.startsWith('arena:')) { img = arenaTile(ctx.D.arenas[e.key]); thumbs.set(k, img); }
    if (k && !img && !queue.includes(k)) queue.push(k);
    const col = e.color && e.type !== 'arena' ? e.color : COLOR[e.type];
    const inner = img ? `<img alt="" src="${img}">` : `<span class="gl" style="${k ? 'opacity:.35' : ''}">${GLYPH[e.type]}</span>`;
    return `<div role="button" tabindex="0" class="asT ${big ? 'asBig' : ''} ${e.id === S.sel ? 'on' : ''}" data-as="${esc(e.id)}" title="${esc(e.name)}"><div class="im" data-tk="${esc(k || '')}" style="${img ? '' : `background:${esc(col)}`}">${inner}<i class="ty" style="background:${COLOR[e.type]}"></i></div><b>${esc(e.name)}</b><small>${S.type === 'all' ? esc(TYPE_LABEL[e.type]) + ' · ' : ''}${esc(sub(e))}</small></div>`;
  }
  function arenaTile(a) {
    const c = document.createElement('canvas'); c.width = c.height = TS; const g = c.getContext('2d');
    g.fillStyle = a.floor || '#333'; g.fillRect(0, 0, TS, TS);
    const L = a.court?.halfL || 6.5, W = a.court?.halfW || 5, lob = a.court?.lobby || 1, s = (TS - 16) / (2 * L);
    const w = 2 * L * s, h = 2 * (W + lob) * s, x0 = (TS - w) / 2, y0 = (TS - h) / 2;
    g.fillStyle = a.lobby || '#888'; g.fillRect(x0, y0, w, h);
    g.fillStyle = a.mat || '#24f'; g.fillRect(x0, y0 + lob * s, w, 2 * W * s);
    g.strokeStyle = a.line || '#fff'; g.lineWidth = 1.5; g.strokeRect(x0, y0, w, h);
    g.strokeStyle = a.midline || '#fff'; g.beginPath(); g.moveTo(TS / 2, y0); g.lineTo(TS / 2, y0 + h); g.stroke();
    g.strokeStyle = a.line || '#fff'; for (const d of [a.court?.baulk || 3.75]) for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(TS / 2 + sg * d * s, y0 + lob * s); g.lineTo(TS / 2 + sg * d * s, y0 + h - lob * s); g.stroke(); }
    g.strokeStyle = a.bonusLine || '#fff'; for (const sg of [-1, 1]) { const x = TS / 2 + sg * (a.court?.bonus || 4.75) * s; g.beginPath(); g.moveTo(x, y0 + lob * s); g.lineTo(x, y0 + h - lob * s); g.stroke(); }
    return c.toDataURL();
  }
  function setupThumbs() {
    if (rt) return;
    rt = new THREE.WebGLRenderTarget(TS, TS, { samples: 4 }); buf = new Uint8Array(TS * TS * 4);
    tScene = new THREE.Scene(); tScene.background = new THREE.Color(0x1f232b);
    tScene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a2a20, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(-3, 6, 5); tScene.add(sun);
    const rim = new THREE.DirectionalLight(0x9fb8ff, 1.2); rim.position.set(4, 4, -6); tScene.add(rim);
    tCam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  }
  function thumbActor(body) {
    const k = body || 'game';
    if (!tActors[k]) { const a = ctx.addActor({ jersey: ctx.D.squads?.[0]?.color, shorts: ctx.D.squads?.[0]?.alt }, [1, 1], body ? { body } : {}); a.shadow?.removeFromParent(); tScene.add(a.root); a.root.visible = false; tActors[k] = a; }
    return tActors[k];
  }
  const LUT = new Uint8Array(256).map((_, i) => { const v = i / 255; return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); });
  function renderThumb(k) {
    const [type, key] = k.split(':'); let subject = null, a = null;
    if (type === 'clip' || type === 'body') {
      a = thumbActor(type === 'body' ? key : null); const clip = type === 'clip' ? key : 'Idle_Loop';
      a.root.visible = true; a.place(0, 0, 0); a.pose([{ clip, time: ctx.DUR(clip) * 0.5, w: 1 }]); a.root.updateMatrixWorld(true);
      const p = (a.bones.pelvis || a.root).getWorldPosition(new THREE.Vector3());
      tCam.position.set(p.x + 1.5, 1.45, p.z + 3.4); tCam.lookAt(p.x, Math.max(0.55, p.y * 0.95), p.z);
    } else if (type === 'item') {
      const it = ctx.D.items[key]; if (!it) return; subject = buildItem(it, 'standard'); tScene.add(subject);
      const box = new THREE.Box3().setFromObject(subject); const c = box.getCenter(new THREE.Vector3()); const r = Math.max(0.3, box.getSize(new THREE.Vector3()).length() * 0.5);
      tCam.position.set(c.x + r * 1.6, c.y + r * 1.1, c.z + r * 2.8); tCam.lookAt(c);
    } else return;
    const R = ctx.renderer, prevRT = R.getRenderTarget();
    R.setRenderTarget(rt); R.render(tScene, tCam); R.readRenderTargetPixels(rt, 0, 0, TS, TS, buf); R.setRenderTarget(prevRT);
    if (a) a.root.visible = false;
    if (subject) subject.removeFromParent();
    const cv = document.createElement('canvas'); cv.width = cv.height = TS; const g = cv.getContext('2d'); const im = g.createImageData(TS, TS);
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const s = ((TS - 1 - y) * TS + x) * 4, d = (y * TS + x) * 4; im.data[d] = LUT[buf[s]]; im.data[d + 1] = LUT[buf[s + 1]]; im.data[d + 2] = LUT[buf[s + 2]]; im.data[d + 3] = 255; }
    g.putImageData(im, 0, 0); const url = cv.toDataURL('image/png'); thumbs.set(k, url);
    document.querySelectorAll(`#asGrid [data-tk="${CSS.escape(k)}"]`).forEach((el) => { el.style.background = ''; el.innerHTML = `<img alt="" src="${url}"><i class="ty" style="${el.querySelector('.ty')?.getAttribute('style') || ''}"></i>`; });
  }
  E.onAfterRender(() => {
    if (ctx.TAB.id !== 'assets' || !queue.length || !ctx.CLIPS.Idle_Loop) return;
    setupThumbs();
    const n = { low: 1, mid: 2 }[tier()] || 4;
    for (let i = 0; i < n && queue.length; i++) { const k = queue.shift(); if (thumbs.has(k)) { i--; continue; } try { renderThumb(k); } catch (err) { console.warn('thumb', k, err); thumbs.set(k, ''); } }
  });

  // ---------------------------------------------------------------- viewport
  function ensureGrid() { if (!grid) { grid = document.createElement('div'); grid.id = 'asGrid'; ctx.view.prepend(grid); grid.addEventListener('click', onPick); } return grid; }
  function drawGrid() {
    const g = ensureGrid(); queue = [];
    if (S.view === 'grid') {
      g.style.display = ''; g.classList.remove('big');
      const l = shown(); g.innerHTML = l.slice(0, 400).map((e) => tileHtml(e)).join('') || '<p class="mute" style="grid-column:1/-1;padding:20px">Nothing matches.</p>';
      ctx.hud('Content Browser', `${l.length} asset${l.length === 1 ? '' : 's'}${S.type === 'all' ? '' : ' · ' + TYPE_LABEL[S.type]}${S.unusedOnly ? ' · unused only' : ''}`);
    } else if (S.view === 'card') {
      const e = ix.get(S.sel); g.style.display = ''; g.classList.add('big'); g.innerHTML = e ? tileHtml(e, true) : '';
    } else g.style.display = 'none';
  }
  function vtools() {
    const bd = S.view === 'live' && !S.sel.startsWith('arena:') ? ctx.backdropSelect(ctx.backdropKey) : '';
    $('vtools').innerHTML = `<button data-asv="grid" class="${S.view === 'grid' ? 'on' : ''}">Grid</button><button data-asv="preview" class="${S.view !== 'grid' ? 'on' : ''}" ${ix.get(S.sel) ? '' : 'disabled'}>Preview</button>${bd}`;
  }
  function dropPreview() {
    if (prev?.actor) ctx.dropActor(prev.actor);
    if (prev?.obj) prev.obj.removeFromParent();
    prev = null;
  }
  function preview() {
    dropPreview(); const e = ix.get(S.sel);
    if (!e) { S.view = 'grid'; return; }
    let clip = null, body = null;
    if (e.type === 'clip' && !e.missing) clip = e.key;
    else if (e.type === 'action' || e.type === 'sequence' || e.type === 'animGraph') clip = e.refs.map((r) => ix.get(r)).find((c) => c?.type === 'clip' && !c.missing)?.key;
    else if (e.type === 'body') { body = e.id.startsWith('model:') ? ctx.D.models?.[e.key.slice(6)]?.body : e.key; clip = 'Idle_Loop'; }
    const kit = { jersey: ctx.D.squads?.[0]?.color, shorts: ctx.D.squads?.[0]?.alt };
    if (e.type === 'arena' && ctx.D.arenas[e.key]) {
      S.view = 'live'; ctx.setBackdrop(e.key, true);
      const a = ctx.addActor(kit, ctx.DATA.BUILDS?.tall?.s || [1, 1]); a.place(-1, 0, 90); prev = { actor: a, clip: ctx.D.slots?.raider_idle?.clip || 'Idle_Loop' };
      const A = ctx.D.arenas[e.key]; const k = ctx.isPhone() ? 1.6 : 1; ctx.frame([0, 0.4, 0], [0, 9 * k, (A.court.halfW + 13) * k]);
    } else if (e.type === 'item' && ctx.D.items[e.key]) {
      S.view = 'live'; restoreBackdrop();
      const o = buildItem(ctx.D.items[e.key], ctx.D.arenas[ctx.backdropKey]?.surface || 'standard'); ctx.world.add(o);
      const box = new THREE.Box3().setFromObject(o); const w = Math.max(0.5, box.max.x - box.min.x, box.max.z - box.min.z), h = Math.max(0.4, box.max.y - box.min.y);
      const a = ctx.addActor(kit); a.place(-(w / 2 + 0.6), 0.3, 20); prev = { actor: a, obj: o, clip: 'Idle_Loop', spin: true };
      const s = Math.max(w + 1.4, h, 1.9) * (ctx.isPhone() ? 1.3 : 1); const cx = -(w / 2 + 0.6) / 2 + 0.1; ctx.frame([cx, Math.max(h, 1.8) * 0.45, 0], [cx + s * 0.45, s * 0.75, s * 2.1]);
    } else if (clip && ctx.CLIPS[clip]) {
      S.view = 'live'; restoreBackdrop();
      const a = ctx.addActor(kit, [1, 1], body ? { body } : {}); a.place(0, 0, 0); prev = { actor: a, clip };
      const k = ctx.isPhone() ? 1.3 : 1; ctx.frame([0, 0.85, 0], [2.1 * k, 1.6, 5 * k]);
    } else S.view = 'card';
    S.t = 0;
    ctx.hud(e.name, `${TYPE_LABEL[e.type]} · ${e.id}${prev?.clip && e.type !== 'clip' && e.type !== 'item' && e.type !== 'arena' ? ' · plays ' + prev.clip : ''}`);
  }
  function restoreBackdrop() { const k = store.get('bd.assets', 'studio'); if (ctx.backdropKey !== k) ctx.setBackdrop(k); }
  function show() { if (S.view !== 'grid') preview(); else dropPreview(); drawGrid(); vtools(); }

  function select(id, open) {
    if (!ix.has(id)) return;
    S.sel = id; store.set('as.sel', id);
    if (open) S.view = 'preview';
    ctx.renderLib(); ctx.renderSide(); show();
    document.querySelector(`#list [data-as="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function onPick(e) { const b = e.target.closest('[data-as]'); if (b) select(b.dataset.as, true); }

  function openIn(e) {
    const tab = TYPE_TAB[e.type] || 'data';
    const AN = window.WB?.AN;
    if (AN && e.type === 'action') { AN.mode = 'slots'; AN.slot = e.key; store.set('an.mode', 'slots'); store.set('an.slot', e.key); }
    if (AN && e.type === 'clip') { AN.mode = 'clips'; AN.clip = e.key; store.set('an.mode', 'clips'); }
    if (e.type === 'item') store.set('it.sel', e.key);
    if (e.type === 'arena') store.set('ar.sel', e.key);
    if (e.type === 'snapshot') store.set('vs.sel', e.key);
    ctx.go(tab);
  }

  // ---------------------------------------------------------------- tab
  const tab = E.tab({
    id: 'assets', name: 'Assets', transport: false,
    enter() {
      for (const k in tActors) delete tActors[k];
      refresh(); if (!ix.has(S.sel)) S.sel = '';
      if (S.view !== 'grid' && !S.sel) S.view = 'grid';
      restoreBackdrop(); show();
    },
    rebuild() { show(); },
    update(dt) {
      if (!prev?.actor || !prev.clip) return;
      S.t += dt; const d = ctx.DUR(prev.clip);
      prev.actor.pose([{ clip: prev.clip, time: S.t % d, w: 1 }]);
      if (prev.spin && prev.obj) prev.obj.rotation.y += dt * 0.35;
    },
    libHead() {
      refresh();
      const counts = {}; for (const e of entries) counts[e.type] = (counts[e.type] || 0) + 1;
      const chip = (k, l, n) => `<button class="${S.type === k ? 'on' : ''}" data-ast="${k}">${l}${n != null ? `<small>${n}</small>` : ''}</button>`;
      return `<div class="chips asChips">${chip('all', 'All', entries.length)}${TYPES.map(([t, l]) => chip(t, l, counts[t] || 0)).join('')}</div>
        <div class="asRow"><input type="search" id="asQ" placeholder="Search assets" value="${esc(S.q)}" autocomplete="off"><button class="sm ${S.unusedOnly ? 'on' : ''}" id="asUnused" title="Clips, items, bodies, materials and looks nothing in the data uses">Unused only</button></div>`;
    },
    list() {
      const l = shown(); if (!l.length) return '<p class="mute" style="padding:8px">Nothing matches.</p>';
      const groups = new Map();
      for (const e of l) { const g = (S.type === 'all' ? TYPE_LABEL[e.type] + ' · ' : '') + e.group; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(e); }
      let h = '';
      for (const [g, es] of groups) {
        h += `<div class="grp">${esc(g)}<span class="small">${es.length}</span></div>`;
        h += es.slice(0, 300).map((e) => `<button class="it ${e.id === S.sel ? 'on' : ''}" data-as="${esc(e.id)}"><span class="dot" style="background:${COLOR[e.type]}"></span><span>${esc(e.name)}<small>${esc(sub(e))}</small></span><span class="tag">${e.missing ? 'missing' : isUnused(e) ? 'unused' : e.usedBy.length ? '← ' + e.usedBy.length : ''}</span></button>`).join('');
        if (es.length > 300) h += `<p class="small mute" style="padding:4px 8px">${es.length - 300} more: narrow the search.</p>`;
      }
      return h;
    },
    side() {
      const e = ix.get(S.sel);
      if (!e) {
        const un = entries.filter(isUnused).length;
        return `<div class="sec"><h3>Content Browser</h3><p class="small mute">Every clip, game action, body, item, arena, sound, track, material, sequence, anim graph, look and saved snapshot in this game data, and what uses what. Pick one in the list or the grid.</p>
          <div class="asKv"><span>Assets</span><code>${entries.length}</code><span>Unused</span><code>${un}</code></div></div>`;
      }
      const tabId = TYPE_TAB[e.type]; const can = tabExists(tabId);
      const openBtn = (id) => `<button class="sm" data-asopen="${esc(id)}" ${tabExists(TYPE_TAB[ix.get(id)?.type]) ? '' : 'disabled'}>Open in its tab</button>`;
      const row = (id) => { const t = ix.get(id); if (!t) return ''; return `<button class="it" data-as="${esc(id)}"><span class="dot" style="background:${COLOR[t.type]}"></span><span>${esc(t.name)}<small>${esc(TYPE_LABEL[t.type])} · ${esc(t.key)}</small></span></button>`; };
      const kv = [['Type', TYPE_LABEL[e.type]], ['Id', e.id], ['Group', e.group], ['Size', fmtBytes(e.bytes)], ['Length', e.dur != null ? e.dur.toFixed(2) + ' s' : ''], ['Source', e.source || ''], ['File', e.file || ''], ['When', e.when || ''], ['Date', e.date || (e.at ? new Date(e.at).toLocaleString() : '')]].filter(([, v]) => v);
      let h = `<div class="sec" data-k="asinfo"><h3>${esc(e.name)}</h3><div class="asKv">${kv.map(([k, v]) => `<span>${k}</span><code>${esc(v)}</code>`).join('')}</div>
        ${e.missing ? '<p class="small" style="color:var(--out)">This clip is named in the data but not loaded.</p>' : ''}${isUnused(e) ? '<p class="small mute">Nothing in the game data uses this.</p>' : ''}${e.game ? '<p class="small mute">Read by the game directly.</p>' : ''}
        <div class="row"><button class="sm" data-asopen="${esc(e.id)}" ${can ? '' : 'disabled title="That tab is not installed"'}>Open in ${esc(TAB_NAME[tabId] || tabId)}</button>${S.view === 'grid' ? '<button class="sm" data-asv="preview">Preview</button>' : ''}</div></div>`;
      h += `<div class="sec" data-k="asuses"><h3>Uses <span class="mute">${e.refs.length}</span></h3>${e.refs.map(row).join('') || '<p class="small mute">Nothing.</p>'}</div>`;
      h += `<div class="sec" data-k="asusedby"><h3>Used by <span class="mute">${e.usedBy.length}</span></h3>${e.usedBy.map(row).join('') || '<p class="small mute">Nothing in the data.</p>'}</div>`;
      if (e.versionOf.length) h += `<div class="sec" data-k="asvof"><h3>A version of</h3>${e.versionOf.map(row).join('')}</div>`;
      if (e.versions.length) {
        h += `<div class="sec" data-k="asvers"><h3>Versions <span class="mute">${e.versions.length}</span></h3><div class="takes">${e.versions.map((v) => `<div class="take ${v.cur ? 'cur' : ''}"><span>${esc(v.label)}${v.date || v.at ? `<br><small class="mute">${esc(v.date || new Date(v.at).toLocaleString())}</small>` : ''}<span class="row" style="margin:4px 0 0">${v.id !== e.id && ix.has(v.id) ? `<button class="sm ghost" data-as="${esc(v.id)}">Show</button>` : ''}${openBtn(v.id)}</span></span>${v.cur ? '<b>In game</b>' : ''}</div>`).join('')}</div>
          ${e.type === 'snapshot' ? '<p class="small mute">Snapshots of the whole game data. Compare or restore them in Versions.</p>' : ''}</div>`;
      }
      return h;
    },
    afterSide() {},
    exit() { dropPreview(); if (grid) { grid.remove(); grid = null; } queue = []; for (const k in tActors) delete tActors[k]; },
  });

  const mine = () => ctx.TAB === tab;
  $('libhead').addEventListener('click', (ev) => {
    if (!mine()) return;
    const c = ev.target.closest('[data-ast]');
    if (c) { S.type = c.dataset.ast; store.set('as.type', S.type); S.view = 'grid'; ctx.renderLib(); show(); return; }
    if (ev.target.id === 'asUnused') { S.unusedOnly = !S.unusedOnly; S.view = 'grid'; ctx.renderLib(); show(); }
  });
  $('libhead').addEventListener('input', (ev) => {
    if (!mine() || ev.target.id !== 'asQ') return;
    S.q = ev.target.value; clearTimeout(S.qh);
    S.qh = setTimeout(() => { $('list').innerHTML = tab.list(); if (S.view === 'grid') drawGrid(); }, 120);
  });
  $('list').addEventListener('click', (ev) => { if (!mine()) return; const b = ev.target.closest('[data-as]'); if (b) select(b.dataset.as, true); });
  $('side').addEventListener('click', (ev) => {
    if (!mine()) return;
    const o = ev.target.closest('[data-asopen]'); if (o) { const e = ix.get(o.dataset.asopen); if (e) openIn(e); return; }
    const v = ev.target.closest('[data-asv]'); if (v) { S.view = 'preview'; show(); ctx.renderSide(); return; }
    const b = ev.target.closest('[data-as]'); if (b) select(b.dataset.as, S.view !== 'grid');
  });
  $('vtools').addEventListener('click', (ev) => {
    if (!mine()) return; const b = ev.target.closest('[data-asv]'); if (!b || b.disabled) return;
    S.view = b.dataset.asv; show(); ctx.renderSide();
  });
}
