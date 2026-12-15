// Sequencer tab: camera cuts, actor clips, slow motion and events for replays,
// edited on a timeline strip docked above the transport bar.
import ROOTMO from '../../../studio/clips/kabaddi_moves_rootmotion.json';
import {
  sampleShot, sampleCamera, activeCut, warpTime, unwarpTime, rateAt, sampleActor, sortSequence,
  normalizeSequence, validate, exportSequence, defaultSequences, camIndex,
} from './sequencer.js';
import { drawTimeline, hitTest, layoutRows, xToTime } from './sequencer_timeline.js';

function rootMotion(clip, t) {
  const M = ROOTMO[clip]?.motion; if (!M || !M.length) return null;
  if (t <= M[0][0]) return [M[0][1], M[0][2], M[0][3]];
  let i = 0; while (i < M.length - 2 && M[i + 1][0] <= t) i++;
  const a = M[i], b = M[i + 1] || a, u = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0;
  return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
}

const CSS = `
#sqtl{position:absolute;left:0;right:0;bottom:var(--trh,44px);background:var(--surface-1);display:flex;flex-direction:column;z-index:2;user-select:none;-webkit-user-select:none}
#sqtl .sqgrip{position:absolute;left:0;right:0;top:-5px;height:9px;cursor:row-resize;z-index:3;touch-action:none}
#sqtl .sqgrip::after{content:'';position:absolute;left:50%;top:3px;width:36px;height:3px;margin-left:-18px;border-radius:2px;background:var(--line-strong)}
#sqtl .sqgrip:hover::after,#sqtl .sqgrip.drag::after{background:var(--ink-muted);width:56px;margin-left:-28px}
#sqtl canvas{display:block;width:100%;touch-action:none}
#sqtl .sqrows{flex:1;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}
#view.sqon #ehud{bottom:calc(var(--trh,44px) + var(--sqh,0px) + 6px)}
#view.sqon #tr{background:var(--surface-1)}
#side .sqiss{font-size:11px;color:var(--haldi);margin:4px 0 0;padding-left:16px}
#side .sqok{font-size:11px;color:var(--jeet)}
#side .sqv3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
#side .sqv3 input{min-width:0}
#side .sqacts{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
`;

export function install(E) {
  const ctx = E.ctx;
  const { THREE, $, esc, store, toast } = ctx;
  E.css(CSS);
  const SQ = { sel: store.get('sq.sel', 'toe_touch_replay'), pilot: store.get('sq.pilot', true), item: null, cam: 0, addActor: 0, max: store.get('sq.max', 0.34) };
  let DEF = null, strip = null, stripRO = null, actors = [], helpers = null, lastDraw = '', lastHud = '', freeFov = null;

  // D.sequences stays untouched until the user edits; until then the defaults show.
  const shown = () => {
    const S = ctx.D.sequences;
    if (S && Object.keys(S).length) return S;
    if (!DEF) { DEF = defaultSequences(ctx.D.slots); for (const k in DEF) DEF[k] = normalizeSequence(DEF[k]); }
    return DEF;
  };
  const cur = () => { const S = shown(); if (!S[SQ.sel]) SQ.sel = Object.keys(S)[0]; return S[SQ.sel]; };
  const own = () => { if (!ctx.D.sequences || !Object.keys(ctx.D.sequences).length) ctx.D.sequences = shown(); return cur(); };
  const fr = (t) => { const f = cur().fps || 30; return Math.round(t * f) / f; };
  const dur = (n) => (ctx.CLIPS[n] ? ctx.DUR(n) : 1);
  const opts = { dur, rootMotion };
  const isTab = () => ctx.TAB === T;

  function commit(full) {
    const s = own(); sortSequence(s); ctx.changed('sequences');
    lastDraw = '';
    if (full === 'actors') spawnActors();
    buildHelpers(); ctx.P.dur = Math.max(0.1, s.duration); ctx.syncTr();
    ctx.renderSide(); if (full) ctx.renderLib();
  }

  // ---------------------------------------------------------------- viewport
  function spawnActors() {
    for (const a of actors) ctx.dropActor(a);
    actors = [];
    for (const A of cur().actors || []) {
      const team = ctx.D.squads[A.kit?.team ?? 0] || ctx.D.squads[0];
      const p = team.players[A.kit?.player ?? 0] || team.players[0];
      actors.push(ctx.addActor({ jersey: team.color, shorts: team.alt, skin: p?.skin ?? 0.5 }, ctx.DATA.BUILDS[p?.build]?.s || [1, 1]));
    }
  }
  function buildHelpers() {
    if (helpers) { helpers.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); helpers.removeFromParent(); }
    helpers = new THREE.Group(); helpers.visible = !SQ.pilot; ctx.world.add(helpers);
    const s = cur();
    s.cameras.forEach((c, ci) => {
      if (!c.keys.length) return;
      const t0 = c.keys[0].t, t1 = c.keys[c.keys.length - 1].t, N = Math.max(2, Math.ceil((t1 - t0) * 20)), pts = [];
      for (let i = 0; i <= N; i++) { const p = sampleCamera(c, t0 + (t1 - t0) * i / N).pos; pts.push(new THREE.Vector3(...p)); }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x6b7382, transparent: true, depthTest: false }));
      const kp = new THREE.Points(new THREE.BufferGeometry().setFromPoints(c.keys.map((k) => new THREE.Vector3(...k.pos))), new THREE.PointsMaterial({ color: 0x9aa3b2, size: 7, sizeAttenuation: false, depthTest: false }));
      line.renderOrder = kp.renderOrder = 5; line.userData.cam = kp.userData.cam = ci;
      helpers.add(line, kp);
    });
    const fc = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 0.7);
    const ch = new THREE.CameraHelper(fc); ch.material.depthTest = false; ch.renderOrder = 5;
    const sky = new THREE.Color(0x38c8f5), faint = new THREE.Color(0x9aa3b2); ch.setColors(sky, sky, faint, faint, faint);
    helpers.add(fc); helpers.add(ch); helpers.userData = { fc, ch, live: -2 };
  }
  // Free view: up and to the side of the athletes so camera paths and frustums are in view.
  function overview() {
    const P0 = cur().actors.map((a) => a.path?.[0]).filter(Boolean);
    const cx = P0.length ? P0.reduce((s, p) => s + p.x, 0) / P0.length : 0, cz = P0.length ? P0.reduce((s, p) => s + p.z, 0) / P0.length : 0;
    const k = ctx.isPhone() ? 1.3 : 1;
    ctx.frame([cx, 0.6, cz], [cx - 3.2 * k, 5.2 * k, cz + 7.5 * k], true);
  }
  function setPilot(on) {
    SQ.pilot = on; store.set('sq.pilot', on);
    const cam = ctx.camera, ctl = ctx.controls;
    if (on) { freeFov = freeFov ?? cam.fov; ctx.camGoal = null; ctl.enabled = false; }
    else {
      // free view starts from the shot you were looking through, ready to adjust and key
      ctl.enabled = true; if (freeFov != null) { cam.fov = freeFov; cam.updateProjectionMatrix(); }
      overview();
    }
    if (helpers) helpers.visible = !on;
    const b = $('sqPilot'); if (b) b.classList.toggle('on', on);
  }
  E.onBeforeRender(() => {
    if (!isTab()) return;
    const sh = sampleShot(cur(), ctx.P.t);
    if (SQ.pilot && sh) {
      const cam = ctx.camera; cam.position.set(...sh.pos); cam.lookAt(sh.target[0], sh.target[1], sh.target[2]);
      if (Math.abs(cam.fov - sh.fov) > 1e-3) { cam.fov = sh.fov; cam.updateProjectionMatrix(); }
    }
    if (helpers && !SQ.pilot && helpers.userData.fc) {
      const U = helpers.userData, { fc, ch } = U, k = sh;
      // the live camera's path is bright, the others faint
      if (sh && U.live !== sh.cam) { U.live = sh.cam; for (const o of helpers.children) if (o.userData.cam != null) { const on = o.userData.cam === sh.cam; o.material.color.set(on ? 0x38c8f5 : o.isPoints ? 0x9aa3b2 : 0x6b7382); o.material.opacity = on ? 1 : 0.55; } }
      ch.visible = !!k;
      if (k) { fc.position.set(...k.pos); fc.lookAt(k.target[0], k.target[1], k.target[2]); fc.fov = k.fov; fc.aspect = ctx.camera.aspect; fc.updateProjectionMatrix(); fc.updateMatrixWorld(true); ch.update(); }
    }
  });

  // ---------------------------------------------------------------- timeline strip
  function mountStrip() {
    strip = document.createElement('div'); strip.id = 'sqtl';
    strip.innerHTML = '<div class="sqgrip" role="separator" aria-orientation="horizontal" title="Drag to resize the timeline"></div><canvas class="sqruler" aria-label="Sequence ruler: click to scrub"></canvas><div class="sqrows"><canvas class="sqtracks" aria-label="Sequence tracks"></canvas></div>';
    ctx.view.appendChild(strip); ctx.view.classList.add('sqon');
    const ruler = strip.querySelector('.sqruler'), tracks = strip.querySelector('.sqtracks');
    const el = strip, grip = strip.querySelector('.sqgrip');
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag');
      const vr = ctx.view.getBoundingClientRect(), trh = parseFloat(getComputedStyle(ctx.view).getPropertyValue('--trh')) || 44, avail = vr.height - trh;
      grip.onpointermove = (m) => { SQ.max = Math.max(0.1, Math.min(0.75, (vr.bottom - trh - m.clientY) / avail)); lastDraw = ''; draw(); };
      grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; grip.classList.remove('drag'); store.set('sq.max', SQ.max); };
    });
    stripRO = new ResizeObserver(() => { if (el.isConnected) { ctx.view.style.setProperty('--sqh', el.offsetHeight + 'px'); lastDraw = ''; } });
    stripRO.observe(el);
    const scrub = (cv, e) => { const s = cur(), L = layoutRows(s, cv.clientWidth, ctx.isPhone()); const x = e.clientX - cv.getBoundingClientRect().left; ctx.P.t = Math.max(0, Math.min(s.duration, xToTime(L, x))); ctx.P.playing = false; ctx.syncTr(); };
    ruler.addEventListener('pointerdown', (e) => { ruler.setPointerCapture(e.pointerId); scrub(ruler, e); ruler.onpointermove = (m) => scrub(ruler, m); });
    ruler.addEventListener('pointerup', () => { ruler.onpointermove = null; });
    tracks.addEventListener('pointerdown', (e) => {
      const s = cur(), r = tracks.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const L = layoutRows(s, tracks.clientWidth, ctx.isPhone()), hit = hitTest(L, s, x, y, warpOpts);
      tracks.setPointerCapture(e.pointerId);
      if (!hit) { scrub(tracks, e); tracks.onpointermove = (m) => scrub(tracks, m); return; }
      select(hit.item);
      if (!hit.drag) return;
      const x0 = x, seqT0 = hit.seqT; let moved = false;
      tracks.onpointermove = (m) => {
        const dx = m.clientX - r.left - x0; if (!moved && Math.abs(dx) < 3) return;
        if (!moved) { own(); moved = true; }
        const tSeq = Math.max(0, Math.min(cur().duration, seqT0 + dx / L.pps));
        hit.drag(fr(hit.scene ? warpTime(cur(), tSeq) : tSeq));
        lastDraw = '';
      };
      tracks.onpointerup = () => { tracks.onpointermove = tracks.onpointerup = null; if (moved) commit(); };
    });
    tracks.addEventListener('pointerup', () => { tracks.onpointermove = null; });
  }
  const warpOpts = { dur, warp: (t) => warpTime(cur(), t), unwarp: (t) => unwarpTime(cur(), t) };
  function draw() {
    if (!strip) return;
    const s = cur(), key = ctx.P.t.toFixed(4) + (SQ.item ? SQ.item.kind : '') + SQ.cam;
    if (key === lastDraw) return; lastDraw = key;
    const ruler = strip.querySelector('.sqruler'), tracks = strip.querySelector('.sqtracks');
    const L = drawTimeline(ruler, tracks, s, ctx.P.t, { ...warpOpts, phone: ctx.isPhone(), sel: SQ.item, liveCam: activeCut(s, ctx.P.t).cam, keyCam: SQ.cam, squads: ctx.D.squads, label: ctx.clipLabel });
    // the strip hugs its rows, up to a quarter of the viewport above the transport bar
    const avail = ctx.view.clientHeight - (parseFloat(getComputedStyle(ctx.view).getPropertyValue('--trh')) || 44);
    const want = L.ruler + L.height + 2, max = Math.max(50, avail * (ctx.isPhone() ? 0.32 : SQ.max));
    const h = Math.round(Math.min(want, max)) + 'px';
    if (strip.style.height !== h) strip.style.height = h;
  }

  // ---------------------------------------------------------------- selection + side panel
  function select(item) {
    SQ.item = item;
    if (item && item.c != null) { SQ.cam = item.c; buildHelpers(); }
    lastDraw = ''; ctx.renderSide();
  }
  // Selected element as {obj, arr, path}: the path is relative to the sequence.
  function resolve() {
    const s = cur(), it = SQ.item; if (!it) return null;
    const find = (arr, base) => { const i = arr ? arr.indexOf(it.obj) : -1; return i < 0 ? null : { obj: it.obj, arr, path: base + '.' + i }; };
    switch (it.kind) {
      case 'camkey': return find(s.cameras[it.c]?.keys, `cameras.${it.c}.keys`);
      case 'cut': return find(s.cuts, 'cuts');
      case 'clip': return find(s.actors[it.a]?.clips, `actors.${it.a}.clips`);
      case 'path': return find(s.actors[it.a]?.path, `actors.${it.a}.path`);
      case 'warp': return find(s.timeWarp, 'timeWarp');
      case 'event': return find(s.events, 'events');
      case 'camera': return s.cameras[it.c] ? { obj: s.cameras[it.c], arr: s.cameras, path: `cameras.${it.c}` } : null;
      case 'actor': return s.actors[it.a] ? { obj: s.actors[it.a], arr: s.actors, path: `actors.${it.a}` } : null;
    }
    return null;
  }
  const get = (p) => ctx.getP(cur(), p);
  const fNum = (l, p, step = 0.01, min = '', max = '') => `<label class="fld"><span>${esc(l)}</span><input type="number" data-sq="${p}" data-t="n" step="${step}" min="${min}" max="${max}" value="${+(+get(p)).toFixed(3)}"></label>`;
  const fTxt = (l, p) => `<label class="fld"><span>${esc(l)}</span><input type="text" data-sq="${p}" value="${esc(get(p) ?? '')}"></label>`;
  const fSel = (l, p, o, num) => `<label class="fld"><span>${esc(l)}</span><select data-sq="${p}" ${num ? 'data-t="n"' : ''}>${o.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(get(p)) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const fChk = (l, p) => `<label class="row" style="justify-content:space-between;margin-left:0;margin-right:0"><span>${esc(l)}</span><input type="checkbox" data-sq="${p}" data-t="b" ${get(p) ? 'checked' : ''}></label>`;
  const fVec = (l, p) => `<label class="fld"><span>${esc(l)}</span><span class="sqv3">${[0, 1, 2].map((i) => `<input type="number" step="0.05" data-sq="${p}.${i}" data-t="n" value="${+(+get(p + '.' + i)).toFixed(3)}" aria-label="${esc(l)} ${'xyz'[i]}">`).join('')}</span></label>`;
  const clipOpts = () => Object.keys(ctx.CLIPS).sort().map((n) => [n, ctx.clipLabel(n) + ' (' + n + ')']);
  const camOpts = () => cur().cameras.map((c, i) => [i, c.name || 'Camera ' + (i + 1)]);
  const kitOpts = (team) => (ctx.D.squads[team]?.players || []).map((p, i) => [i, `#${p.num} ${p.name || p.n} · ${p.role}`]);

  function selectedHTML() {
    const r = resolve(), it = SQ.item; if (!r) return '<p class="small mute">Click a key, cut or clip on the timeline to edit it. Click a track name to edit the track.</p>';
    const p = r.path, del = `<div class="sqacts"><button class="sm ghost" id="sqDel">Delete</button></div>`;
    switch (it.kind) {
      case 'camkey': return `<p class="small mute">Camera key on ${esc(cur().cameras[it.c].name)}</p>${fNum('Time (s)', p + '.t', 1 / 30, 0)}${fVec('Position', p + '.pos')}${fVec('Looks at', p + '.target')}${fNum('Field of view', p + '.fov', 1, 5, 120)}${del}`;
      case 'cut': return `<p class="small mute">Camera cut</p>${fNum('Time (s)', p + '.t', 1 / 30, 0)}${fSel('Camera', p + '.cam', camOpts(), true)}${del}`;
      case 'clip': return `<p class="small mute">Clip on ${esc(cur().actors[it.a].name)} · times in scene seconds (before slow motion)</p>${fSel('Clip', p + '.clip', clipOpts())}${fNum('Starts at (s)', p + '.start', 1 / 30, 0)}${fNum('Speed', p + '.speed', 0.05, 0.05, 4)}${fNum('Clip in (s)', p + '.in', 0.05, 0)}${fNum('Clip out (s)', p + '.out', 0.05, 0)}${fNum('Blend in (s)', p + '.blend', 0.05, 0, 1)}${fChk('Loops', p + '.loop')}${del}`;
      case 'path': return `<p class="small mute">Placement key on ${esc(cur().actors[it.a].name)} (scene seconds). Root motion from the clips adds on top.</p>${fNum('Time (s)', p + '.t', 1 / 30, 0)}${fNum('X (m)', p + '.x', 0.05)}${fNum('Z (m)', p + '.z', 0.05)}${fNum('Facing (°)', p + '.yaw', 5)}${del}`;
      case 'warp': return `<p class="small mute">Time warp key: 1 is real speed, 0.35 is broadcast slow motion. The rate ramps between keys.</p>${fNum('Time (s)', p + '.t', 1 / 30, 0)}${fNum('Rate', p + '.rate', 0.05, 0.05, 4)}${del}`;
      case 'event': return `<p class="small mute">Event the game can listen for (sting, crowd roar, score pop).</p>${fNum('Time (s)', p + '.t', 1 / 30, 0)}${fTxt('Name', p + '.name')}${del}`;
      case 'camera': return `<p class="small mute">Camera track</p>${fTxt('Name', p + '.name')}${del}`;
      case 'actor': { const A = r.obj; return `<p class="small mute">Actor track</p>${fTxt('Name', p + '.name')}${fSel('Team', p + '.kit.team', ctx.D.squads.map((t, i) => [i, t.name]), true)}${fSel('Player', p + '.kit.player', kitOpts(A.kit.team), true)}${del}`; }
    }
    return '';
  }

  const T = E.tab({
    id: 'sequencer', name: 'Sequencer', transport: true,
    enter() {
      ctx.setBackdrop(store.get('bd.sequencer', ctx.D.arena || 'studio'));
      freeFov = ctx.camera.fov; SQ.item = null; actors = []; helpers = null;
      mountStrip(); this.rebuild();
      ctx.P.t = 0; ctx.P.playing = true; ctx.P.loop = true; ctx.syncTr();
      setPilot(SQ.pilot);
    },
    rebuild() {
      const s = cur();
      $('vtools').innerHTML = ctx.backdropSelect(ctx.backdropKey) + `<button id="sqPilot" class="${SQ.pilot ? 'on' : ''}" title="Look through the sequence camera">Pilot camera</button>`;
      $('sqPilot').onclick = () => setPilot(!SQ.pilot);
      SQ.cam = Math.min(SQ.cam, Math.max(0, s.cameras.length - 1));
      spawnActors(); buildHelpers(); lastDraw = ''; lastHud = '';
      ctx.P.dur = Math.max(0.1, s.duration); if (ctx.P.t > ctx.P.dur) ctx.P.t = 0; ctx.syncTr();
      if (!SQ.pilot) overview();
    },
    update() {
      const s = cur(), st = warpTime(s, ctx.P.t);
      (s.actors || []).forEach((A, i) => {
        const a = actors[i]; if (!a) return;
        const r = sampleActor(A, st, opts);
        a.pose(r.entries.filter((e) => ctx.CLIPS[e.clip])); a.place(r.x, r.z, r.yaw);
      });
      const cut = activeCut(s, ctx.P.t), rate = rateAt(s, ctx.P.t);
      const cam = s.cameras[cut.cam]?.name || 'no camera';
      const sub = `${cam} · ${rate < 0.98 ? rate.toFixed(2) + '× slow motion' : 'real time'}`;
      if (sub !== lastHud) { lastHud = sub; ctx.hud(s.name, sub); }
      draw();
    },
    libHead() { return '<div class="grp">Sequences</div>'; },
    list() {
      const S = shown();
      return Object.entries(S).map(([k, s]) => `<button class="it ${k === SQ.sel ? 'on' : ''}" data-sq-id="${esc(k)}"><span>${esc(s.name)}<small>${(+s.duration).toFixed(1)} s · ${s.cameras.length} cam · ${s.actors.length} actors</small></span></button>`).join('') +
        `<div class="row" style="padding:8px"><button class="sm" id="sqNew">New sequence</button><button class="sm ghost" id="sqDup">Duplicate</button></div>` +
        (ctx.D.sequences && Object.keys(ctx.D.sequences).length ? '' : '<p class="small mute" style="padding:0 10px">Showing the built-in replays. Your first edit saves them into the game data.</p>');
    },
    side() {
      const s = cur(), iss = validate(s, Object.keys(ctx.CLIPS));
      const actorOpts = s.actors.map((a, i) => `<option value="${i}" ${i === SQ.addActor ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
      return `<div class="sec"><h3>Sequence</h3>${fTxt('Name', 'name')}${fNum('Duration (s)', 'duration', 0.1, 0.5, 60)}${fNum('Frame rate', 'fps', 1, 10, 120)}
          <div class="sqacts"><button class="sm" id="sqCopy">Copy JSON</button><button class="sm ghost" id="sqDelSeq">Delete sequence</button></div>
          ${iss.length ? `<ul class="sqiss">${iss.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="sqok">Ready for the game.</p>'}</div>
        <div class="sec"><h3>Selected</h3>${selectedHTML()}</div>
        <div class="sec"><h3>Add</h3>
          <label class="fld"><span>Camera</span><select id="sqCam">${camOpts().map(([v, t]) => `<option value="${v}" ${v === SQ.cam ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <div class="sqacts"><button class="sm pri" id="sqKey" title="Capture the free view (position, look-at, field of view) into this camera at the playhead">Key camera here</button><button class="sm" id="sqCut">Add cut</button><button class="sm ghost" id="sqNewCam">New camera</button></div>
          <label class="fld"><span>Actor</span><select id="sqAct">${actorOpts}</select></label>
          <label class="fld"><span>Clip</span><select id="sqClip">${clipOpts().map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>
          <div class="sqacts"><button class="sm" id="sqAddClip">Add clip</button><button class="sm ghost" id="sqPathKey">Key placement</button><button class="sm ghost" id="sqNewActor">New actor</button></div>
          <div class="sqacts"><button class="sm" id="sqWarp">Add slow-mo key</button><button class="sm" id="sqEvent">Add event</button></div>
          <p class="small mute">Turn off Pilot camera, orbit to frame the shot, then Key camera here. Clips start at the playhead's scene time.</p></div>`;
    },
    afterSide() {
      const S = $('side'), on = (id, f) => { const el = S.querySelector('#' + id); if (el) el.onclick = f; };
      const t = () => fr(ctx.P.t);
      S.querySelector('#sqCam').onchange = (e) => { SQ.cam = +e.target.value; buildHelpers(); lastDraw = ''; };
      S.querySelector('#sqAct').onchange = (e) => { SQ.addActor = +e.target.value; };
      on('sqCopy', async () => {
        const txt = exportSequence(cur());
        try { await navigator.clipboard.writeText(txt); toast('Copied "' + cur().name + '" as JSON for the game'); }
        catch (e) { ctx.modal(`<h3>Sequence JSON</h3><pre style="max-height:50vh">${esc(txt)}</pre><div class="row"><button data-close>Close</button></div>`); }
      });
      on('sqDelSeq', () => { const S2 = own() && ctx.D.sequences; if (Object.keys(S2).length <= 1) { toast('Keep at least one sequence'); return; } delete S2[SQ.sel]; SQ.sel = Object.keys(S2)[0]; ctx.changed('sequences'); this.rebuild(); ctx.renderLib(); ctx.renderSide(); });
      on('sqKey', () => {
        const s = own(); if (!s.cameras.length) s.cameras.push({ name: 'Camera 1', keys: [] });
        const c = s.cameras[Math.min(SQ.cam, s.cameras.length - 1)], cam = ctx.camera;
        const k = { t: t(), pos: cam.position.toArray().map((v) => +v.toFixed(3)), target: ctx.controls.target.toArray().map((v) => +v.toFixed(3)), fov: +cam.fov.toFixed(2) };
        if (SQ.pilot) toast('Pilot camera is on, so this keys the shot you are looking through. Turn it off to frame a new one.');
        const i = c.keys.findIndex((x) => Math.abs(x.t - k.t) < 0.5 / (s.fps || 30));
        if (i >= 0) c.keys[i] = k; else c.keys.push(k);
        SQ.item = { kind: 'camkey', c: s.cameras.indexOf(c), obj: k }; commit();
      });
      on('sqCut', () => { const s = own(); if (!s.cameras.length) return; const k = { t: t(), cam: SQ.cam }; const i = s.cuts.findIndex((x) => Math.abs(x.t - k.t) < 1e-3); if (i >= 0) s.cuts[i] = k; else s.cuts.push(k); SQ.item = { kind: 'cut', obj: k }; commit(); });
      on('sqNewCam', () => { const s = own(); s.cameras.push({ name: 'Camera ' + (s.cameras.length + 1), keys: [] }); SQ.cam = s.cameras.length - 1; SQ.item = { kind: 'camera', c: SQ.cam, obj: s.cameras[SQ.cam] }; commit(); });
      on('sqAddClip', () => {
        const s = own(), A = s.actors[SQ.addActor]; if (!A) { toast('Add an actor first'); return; }
        const name = S.querySelector('#sqClip').value, c = { clip: name, start: +warpTime(s, ctx.P.t).toFixed(3), speed: 1, in: 0 };
        A.clips.push(c); SQ.item = { kind: 'clip', a: SQ.addActor, obj: c }; commit();
      });
      on('sqPathKey', () => {
        const s = own(), A = s.actors[SQ.addActor]; if (!A) return;
        const st = +warpTime(s, ctx.P.t).toFixed(3), p = { ...(A.path.length ? samplePathAt(A, st) : { x: 0, z: 0, yaw: 90 }), t: st };
        A.path.push(p); SQ.item = { kind: 'path', a: SQ.addActor, obj: p }; commit();
      });
      on('sqNewActor', () => {
        const s = own(); const n = s.actors.length;
        s.actors.push({ name: n ? 'Defender ' + n : 'Raider', kit: { team: n ? 1 : 0, player: n ? 2 + ((n - 1) % 5) : 0 }, clips: [{ clip: ctx.D.slots[n ? 'def_ready' : 'raider_idle']?.clip || 'Idle_Loop', start: 0, speed: 1, in: 0, loop: true }], path: [{ t: 0, x: n ? 4 : 2.5, z: (n - 1) * 0.8, yaw: n ? -90 : 90 }] });
        SQ.addActor = n; SQ.item = { kind: 'actor', a: n, obj: s.actors[n] }; commit('actors');
      });
      on('sqWarp', () => { const s = own(); const k = { t: t(), rate: rateAt(s, ctx.P.t) < 0.999 ? 1 : 0.35 }; s.timeWarp.push(k); SQ.item = { kind: 'warp', obj: k }; commit(); });
      on('sqEvent', () => { const s = own(); const k = { t: t(), name: 'Event ' + (s.events.length + 1) }; s.events.push(k); SQ.item = { kind: 'event', obj: k }; commit(); });
      on('sqDel', () => {
        own(); const r = resolve(); if (!r) return;
        const kind = SQ.item.kind, idx = r.arr.indexOf(r.obj), s = cur();
        // cuts point at cameras by index, so they follow the camera list
        const cutCams = kind === 'camera' ? s.cuts.map((c) => camIndex(s, c.cam)) : null;
        r.arr.splice(idx, 1); SQ.item = null;
        if (cutCams) { s.cuts = s.cuts.map((c, i) => ({ ...c, cam: cutCams[i] > idx ? cutCams[i] - 1 : cutCams[i] })).filter((c, i) => cutCams[i] !== idx && cutCams[i] >= 0); SQ.cam = 0; }
        if (kind === 'actor') SQ.addActor = 0;
        commit(kind === 'actor' ? 'actors' : undefined);
      });
    },
  });
  function samplePathAt(A, st) { const r = sampleActor({ ...A, clips: [] }, st, opts); return { x: +r.x.toFixed(3), z: +r.z.toFixed(3), yaw: +r.yaw.toFixed(1) }; }

  // Side panel inputs carry data-sq="path relative to the sequence".
  const onInput = (e) => {
    const el = e.target.closest('[data-sq]'); if (!el || !isTab()) return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.t === 'n') { v = +v; if (!Number.isFinite(v)) return; }
    const s = own(); ctx.setP(s, el.dataset.sq, v); ctx.changed('sequences'); lastDraw = '';
    const p = el.dataset.sq;
    if (p === 'duration') { ctx.P.dur = Math.max(0.1, v); ctx.syncTr(); }
    if (/^(name|duration)$/.test(p) && e.type === 'change') ctx.renderLib();
    if (/kit\.team$/.test(p) && e.type === 'change') { ctx.setP(s, p.replace(/team$/, 'player'), 0); spawnActors(); ctx.renderSide(); }
    else if (/kit\.player$/.test(p) && e.type === 'change') spawnActors();
    else if (/\.(pos|target)\.|\.fov$|^cameras\.\d+\.keys\.\d+\.t$/.test(p)) buildHelpers();
    if (e.type === 'change' && /\.(t|start)$/.test(p)) { sortSequence(s); buildHelpers(); ctx.renderSide(); }
  };
  $('side').addEventListener('input', (e) => { if (e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') onInput(e); });
  $('side').addEventListener('change', onInput);
  $('list').addEventListener('click', (e) => {
    if (!isTab()) return;
    const b = e.target.closest('[data-sq-id]');
    if (b) { SQ.sel = b.dataset.sqId; store.set('sq.sel', SQ.sel); SQ.item = null; ctx.P.t = 0; T.rebuild(); ctx.renderLib(); ctx.renderSide(); return; }
    if (e.target.id === 'sqNew' || e.target.id === 'sqDup') {
      own(); const S = ctx.D.sequences; let id = 'sequence', i = 2; while (S[id]) id = 'sequence_' + i++;
      const cam = ctx.camera, tg = ctx.controls.target;
      S[id] = e.target.id === 'sqDup' ? JSON.parse(JSON.stringify({ ...cur(), name: cur().name + ' copy' }))
        : normalizeSequence({ name: 'New replay', duration: 5, cameras: [{ name: 'Camera 1', keys: [{ t: 0, pos: cam.position.toArray(), target: tg.toArray(), fov: cam.fov }] }], cuts: [{ t: 0, cam: 0 }],
          actors: [{ name: 'Raider', kit: { team: 0, player: 0 }, clips: [{ clip: ctx.D.slots.raider_idle?.clip || 'Idle_Loop', start: 0, speed: 1, in: 0, loop: true }], path: [{ t: 0, x: 0, z: 0, yaw: 90 }] }] });
      SQ.sel = id; store.set('sq.sel', id); SQ.item = null; ctx.changed('sequences'); T.rebuild(); ctx.renderLib(); ctx.renderSide();
    }
  });
  // The tab's own clean-up; main.js calls exit() before switching.
  T.exit = () => {
    stripRO?.disconnect(); stripRO = null;
    if (strip) { strip.remove(); strip = null; }
    ctx.view.classList.remove('sqon'); ctx.view.style.removeProperty('--sqh');
    ctx.controls.enabled = true;
    if (freeFov != null) { ctx.camera.fov = freeFov; ctx.camera.updateProjectionMatrix(); }
    // main.js disposes the actors and the world right after exit()
    actors = []; helpers = null;
  };
}
