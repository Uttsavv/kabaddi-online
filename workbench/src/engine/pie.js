// Play-in-Editor: a Play button that turns the viewport into one live raid on the
// current arena, with the live game data (squads, slots, lab_* tuning), so a tuning
// change can be felt straight away. The rules live in pie_sim.js; this file is input,
// camera, animation and HUD.
import { createRaid, stepRaid, defenderLayout, resultText } from './pie_sim.js';

// The tuning values that change how a raid feels the most, as quick sliders.
const QUICK = ['lab_tagReach', 'lab_gap', 'lab_pounceRange', 'lab_catchR'];
// Ground speed (m/s) of each locomotion clip at normal speed: playback is scaled to
// the athlete's real speed so feet don't skate.
const NATIVE = { walk: 1.45, run: 3.2, sprint: 5.6, shuffle: 1.3 };
const HOLD_SLOT = { ankle: 'def_ankle_hold', thigh: 'def_thigh_hold', waist: 'def_waist_hold' };
const FALLBACK_CLIPS = {
  raider_idle: ['Idle_Loop'], raider_walk: ['Walk_Loop'], raider_run: ['Jog_Fwd_Loop', 'Walk_Loop'], raider_sprint: ['Sprint_Loop', 'Jog_Fwd_Loop'],
  def_ready: ['Idle_Loop'], def_chain_shuffle: ['Walk_Loop'], cel_tackle: ['Idle_Loop'], cel_raid_point: ['Idle_Loop'],
};
const R2D = 180 / Math.PI;
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

const CSS = `
#pieBtn{min-height:26px;padding:0 12px;font:600 12px var(--font-ui);display:inline-flex;align-items:center;gap:6px}
#pieBtn svg{width:10px;height:10px;fill:currentColor}
@media (max-width:860px){#pieBtn{min-height:30px;font-size:13px}}
#pieHud{position:absolute;inset:0;pointer-events:none;z-index:2;font-family:var(--font-ui)}
#pieHud .pbug{position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;align-items:stretch;height:34px;border-radius:var(--radius-sm,6px);overflow:hidden;box-shadow:0 6px 18px rgba(0,0,0,.35)}
#pieHud .pbug>*{display:flex;align-items:center;justify-content:center}
#pieHud .pt{padding:0 10px;font:800 13px/1 var(--font-display);font-stretch:var(--display-width);letter-spacing:.05em}
#pieHud .pt.h{background:var(--kesari);color:var(--kesari-ink)}
#pieHud .pt.a{background:var(--aasmani);color:var(--aasmani-ink)}
#pieHud .pp{min-width:34px;background:var(--hud-plate);color:var(--ink);font:italic 900 22px/1 var(--font-display);font-stretch:var(--display-width);font-variant-numeric:tabular-nums}
#pieHud .pc{flex-direction:column;padding:0 10px;background:var(--surface-2);min-width:52px}
#pieHud .pc b{font:italic 900 17px/1 var(--font-display);font-stretch:var(--display-width);font-variant-numeric:tabular-nums;color:var(--ink)}
#pieHud .pc b.low{color:var(--out)}
#pieHud .pc i{font:700 9px/1 var(--font-ui);font-style:normal;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-muted);margin-top:2px}
#pieHud .pcall{position:absolute;left:50%;top:24%;transform:translate(-50%,-50%) skewX(-8deg);padding:8px 20px;background:var(--haldi);color:var(--haldi-ink);box-shadow:5px 5px 0 var(--hud-plate);opacity:0;transition:opacity .15s;text-align:center;white-space:nowrap}
#pieHud .pcall.on{opacity:1}
#pieHud .pcall.good{background:var(--kesari);color:var(--kesari-ink)}
#pieHud .pcall.bad{background:var(--out);color:#16181D}
#pieHud .pcall.meh{background:var(--surface-3);color:var(--ink)}
#pieHud .pcall b{display:block;font:italic 900 28px/0.95 var(--font-display);font-stretch:var(--display-width);text-transform:uppercase}
#pieHud .pcall span{display:block;font:600 12px/1.2 var(--font-ui);margin-top:3px}
#pieHud .phelp{position:absolute;left:8px;bottom:8px;padding:5px 9px;border-radius:var(--radius-sm,6px);background:rgba(15,17,21,.72);color:var(--ink-muted);font:500 11px/1.4 var(--font-ui)}
#pieHud .phelp kbd{font:600 10px var(--font-mono);color:var(--ink);background:var(--surface-3);border-radius:3px;padding:0 4px}
#pieTouch{position:absolute;inset:0;z-index:3;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none}
#pieTouch .pzone{position:absolute;left:0;top:48px;bottom:0;width:55%;pointer-events:auto;touch-action:none}
#pieTouch .pstick{position:absolute;width:96px;height:96px;margin:-48px 0 0 -48px;border-radius:50%;background:rgba(15,17,21,.35);box-shadow:inset 0 0 0 2px rgba(242,240,236,.35);pointer-events:none}
#pieTouch .pknob{position:absolute;left:50%;top:50%;width:42px;height:42px;margin:-21px 0 0 -21px;border-radius:50%;background:rgba(242,240,236,.85)}
#pieTouch .pbtns{position:absolute;right:10px;bottom:10px;display:grid;grid-template-columns:auto auto;gap:8px;align-items:end;pointer-events:auto}
#pieTouch .pbtns button{width:58px;height:58px;border-radius:50%;padding:0;font:700 12px var(--font-ui);background:rgba(15,17,21,.6);color:var(--ink);box-shadow:inset 0 0 0 2px rgba(242,240,236,.4);touch-action:none}
#pieTouch .pbtns button.big{width:72px;height:72px;font-size:13px;background:var(--kesari);color:var(--kesari-ink);box-shadow:none}
#pieTouch .pbtns button.on{background:var(--surface-3)}
#pieTouch .pbtns button.wide{grid-column:1/3;justify-self:end;width:auto;height:32px;border-radius:16px;padding:0 12px;font-size:11px}
.pie-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:6px 8px}
.pie-stats div{background:var(--surface-2);border-radius:var(--radius-sm,6px);padding:6px 8px}
.pie-stats b{display:block;font:600 17px var(--font-mono);color:var(--ink);font-variant-numeric:tabular-nums}
.pie-stats span{font-size:11px;color:var(--ink-muted)}
.pie-help{margin:6px 8px;display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:12px;color:var(--ink-muted)}
.pie-help kbd{font:600 11px var(--font-mono);color:var(--ink)}
@media (max-width:860px){
  body.pie-on #view{height:calc(100dvh - var(--hh,84px))}
  body.pie-on #tabs{display:none}
  #pieHud .pbug{height:28px}#pieHud .pp{font-size:18px;min-width:28px}#pieHud .pt{font-size:11px;padding:0 7px}#pieHud .pc b{font-size:14px}
  #pieHud .pcall b{font-size:22px}#pieHud .pcall{padding:6px 14px}
}
@media (pointer:coarse){#pieHud .phelp{display:none}#pieTouch .pbtns{right:64px}}
`;

export function install(E) {
  const ctx = E.ctx;
  const { THREE, $, esc, clamp } = ctx;
  const touchDevice = () => matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
  E.css(CSS);

  // ---------------------------------------------------------------- state --
  const S = {
    prev: null, sim: null, seed: 1, raidNo: 0, score: { att: 0, def: 0 }, log: [],
    actors: null, anims: null, rings: null, reach: null, keys: new Set(), press: { hand: false, toe: false },
    stick: { id: null, ox: 0, oy: 0, x: 0, y: 0 }, sprintBtn: false, overT: 0, callT: 0, statT: 0,
    cam: { p: new THREE.Vector3(), t: new THREE.Vector3(), init: false }, dispYaw: 0, perfOn: false, hud: null, touch: null,
  };
  const playing = () => ctx.TAB && ctx.TAB.id === 'play';

  // ---------------------------------------------------------- top-bar tool --
  const btn = document.createElement('button');
  btn.id = 'pieBtn'; btn.className = 'pri'; btn.type = 'button';
  const label = () => {
    btn.innerHTML = playing()
      ? '<svg viewBox="0 0 10 10"><rect width="10" height="10" rx="1"/></svg>Stop'
      : '<svg viewBox="0 0 10 10"><path d="M1 0l9 5-9 5z"/></svg>Play';
    btn.title = playing() ? 'Stop playing (Esc)' : 'Play a raid here with the current tuning';
  };
  btn.onclick = () => { if (playing()) stop(); else { S.prev = ctx.TAB.id; ctx.go('play'); } btn.blur(); };
  E.topTool(btn); label();
  E.onTab(() => queueMicrotask(label));
  function stop() { ctx.go(S.prev && S.prev !== 'play' ? S.prev : 'animations'); }

  // ------------------------------------------------------------- helpers --
  const D = () => ctx.D;
  function clipFor(slotId) {
    const s = D().slots?.[slotId];
    if (s && ctx.CLIPS[s.clip]) return { clip: s.clip, speed: s.speed || 1 };
    for (const c of FALLBACK_CLIPS[slotId] || []) if (ctx.CLIPS[c]) return { clip: c, speed: 1 };
    return { clip: ctx.CLIPS.Idle_Loop ? 'Idle_Loop' : Object.keys(ctx.CLIPS)[0], speed: 1 };
  }
  // A tiny two-clip crossfader per athlete. want: {slot, rate, loop, time?, fade}
  function animate(an, want, dt) {
    const { clip, speed } = clipFor(want.slot);
    if (!an.cur || an.cur.clip !== clip) { an.prev = an.cur; an.cur = { clip, t: want.start || 0, rate: 1, loop: true }; an.k = an.prev ? 0 : 1; an.fade = want.fade ?? 0.18; }
    const c = an.cur; c.loop = want.loop !== false; c.rate = (want.rate ?? 1) * speed;
    if (want.time != null) c.t = want.time * ctx.DUR(clip); else c.t += dt * c.rate;
    if (an.prev) an.prev.t += dt * (an.prev.loop ? an.prev.rate : 0);
    an.k = Math.min(1, an.k + dt / Math.max(0.01, an.fade));
    const at = (e) => { const d = ctx.DUR(e.clip); return e.loop ? ((e.t % d) + d) % d : clamp(e.t, 0, d - 1e-4); };
    const out = [{ clip: c.clip, time: at(c), w: an.k }];
    if (an.prev && an.k < 1) out.push({ clip: an.prev.clip, time: at(an.prev), w: 1 - an.k });
    else an.prev = null;
    return out;
  }
  const yawDeg = (a) => 90 - a * R2D;

  function arenaKey() { const k = ctx.backdropKey; return D().arenas[k] ? k : D().arena; }
  function layout() {
    const A = D().arenas[arenaKey()], team = D().squads[1];
    return defenderLayout(ctx.spots(team), A?.court, team.players.map((p) => p.name || p.n));
  }

  function newRaid() {
    const L = layout();
    S.seed = (S.seed * 1103515245 + 12345) >>> 0;
    S.sim = createRaid(D().tuning, L, S.seed);
    S.raidNo++; S.overT = 0; S.press.hand = S.press.toe = false;
    if (S.actors) place(0);
    callout('RAID ' + S.raidNo, 'Kabaddi, kabaddi… cross the baulk line, touch, get home', 'meh', 1.6);
  }

  // ----------------------------------------------------------------- cast --
  function buildCast() {
    const sq = D().squads, att = sq[0], def = sq[1], B = ctx.DATA.BUILDS;
    const rp = att.players.find((p) => p.role === 'Raider') || att.players[0];
    const raider = ctx.addActor({ jersey: att.color, shorts: att.alt, skin: rp?.skin }, B[rp?.build]?.s || [1, 1]);
    const defs = def.players.slice(0, S.sim.defs.length).map((p) => ctx.addActor({ jersey: def.color, shorts: def.alt, skin: p.skin }, B[p.build]?.s || [1, 1]));
    S.actors = { raider, defs };
    S.anims = { raider: {}, defs: defs.map(() => ({})) };
    S.reach = ctx.ring(1, 0xf2f0ec, 0.018, 0.03, 0.4); ctx.extras.add(S.reach);
    S.rings = defs.map(() => { const r = ctx.ring(0.45, 0x3ccf7a, 0.02, 0.07, 0.9); r.visible = false; ctx.extras.add(r); return r; });
  }

  function place(dt) {
    const s = S.sim, R = s.raider, A = S.actors;
    // Show him facing where he runs unless he is backing off or mid-touch; the sim keeps him facing the defence.
    const sp = R.speed, vdir = Math.atan2(R.vz, R.vx);
    const back = sp > 0.6 && Math.abs(angDiff(R.yaw, vdir)) > 1.9;
    const want = R.act || sp < 0.8 || back ? R.yaw : vdir;
    S.dispYaw += angDiff(S.dispYaw, want) * Math.min(1, dt ? dt * 10 : 1);
    A.raider.place(R.x, R.z, yawDeg(S.dispYaw));
    s.defs.forEach((d, i) => A.defs[i].place(d.x, d.z, yawDeg(d.yaw)));
  }

  function poseAll(dt) {
    const s = S.sim, R = s.raider, A = S.actors, res = s.result;
    let w;
    if (res && res.kind === 'caught') w = { slot: 'react_tackled', loop: false, fade: 0.12 };
    else if (res && res.kind === 'returned') w = { slot: 'cel_raid_point', loop: false, fade: 0.25 };
    else if (res && S.overT > 0.4 && R.speed < 0.8) w = { slot: 'react_dejected', loop: false, fade: 0.3 };
    else if (R.act) w = { slot: R.act.type === 'toe' ? 'raider_toe_touch' : 'raider_hand_touch', time: Math.min(0.999, (R.act.t / R.act.dur) * 0.75), fade: 0.08 };
    else {
      const sp = R.speed, back = Math.abs(angDiff(S.dispYaw, Math.atan2(R.vz, R.vx))) > 1.9 ? -1 : 1;
      if (sp < 0.3) w = { slot: 'raider_idle' };
      else if (sp < 2.3) w = { slot: 'raider_walk', rate: back * clamp(sp / NATIVE.walk, 0.4, 1.8) };
      else if (sp < 4.4) w = { slot: 'raider_run', rate: back * clamp(sp / NATIVE.run, 0.6, 1.6), fade: 0.22 };
      else w = { slot: 'raider_sprint', rate: clamp(sp / NATIVE.sprint, 0.7, 1.4), fade: 0.22 };
    }
    A.raider.pose(animate(S.anims.raider, w, dt));
    s.defs.forEach((d, i) => {
      const sp = Math.hypot(d.vx, d.vz), hold = HOLD_SLOT[d.kind];
      let dw;
      if (d.state === 'windup') dw = { slot: hold, time: 0.12 * clamp((d.t + 0.3) / Math.max(0.05, s.T.lab_windup + 0.3), 0, 1), fade: 0.12 };
      else if (d.state === 'lunge') dw = { slot: hold, time: 0.12 + 0.43 * clamp(d.t / s.T.lab_lungeTime, 0, 1), fade: 0.06 };
      else if (d.state === 'down' || d.state === 'holding') dw = { slot: hold, loop: false };
      else if (res && res.kind === 'caught' && S.overT > 0.3) dw = { slot: 'cel_tackle', loop: false, fade: 0.3 };
      else if (res && res.kind === 'returned' && d.tagged && S.overT > 0.3) dw = { slot: 'react_dejected', loop: false, fade: 0.3 };
      else if (sp > 0.35) dw = { slot: 'def_chain_shuffle', rate: clamp(sp / NATIVE.shuffle, 0.5, 1.8), fade: 0.25 };
      else dw = { slot: 'def_ready', fade: 0.3 };
      A.defs[i].pose(animate(S.anims.defs[i], dw, dt));
    });
  }

  function markers() {
    const s = S.sim, R = s.raider, reach = +s.T.lab_tagReach;
    S.reach.position.set(R.x, 0.018, R.z); S.reach.scale.set(reach, 1, reach); S.reach.visible = s.phase === 'live';
    s.defs.forEach((d, i) => {
      const r = S.rings[i], dist = Math.hypot(d.x - R.x, d.z - R.z);
      let c = null;
      if (d.tagged) c = 0xff5a68; else if (d.state === 'windup' || d.state === 'lunge') c = 0xffc53d; else if (s.phase === 'live' && dist <= reach) c = 0x3ccf7a;
      r.visible = c != null; if (c != null) { r.material.color.setHex(c); r.position.set(d.x, 0.02, d.z); }
    });
  }

  // --------------------------------------------------------------- input --
  function readInput() {
    const k = S.keys; let x = 0, y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1; if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1; if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    let stickMag = 0;
    if (S.stick.id !== null) { x = S.stick.x; y = -S.stick.y; stickMag = Math.hypot(x, y); }
    // the camera sits behind the raider's half looking down the court: screen up = +x, screen right = +z
    const inp = { mx: y, mz: x, sprint: k.has('ShiftLeft') || k.has('ShiftRight') || S.sprintBtn || stickMag > 0.92, hand: S.press.hand, toe: S.press.toe };
    S.press.hand = S.press.toe = false;
    return inp;
  }
  const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
  function onKeyDown(e) {
    if (!playing()) return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); return; }
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    const c = e.code; let used = true;
    if (MOVE.has(c)) S.keys.add(c);
    else if (c === 'Space' || c === 'KeyJ') { if (!e.repeat) action('hand'); }
    else if (c === 'KeyK') { if (!e.repeat) action('toe'); }
    else if (c === 'KeyR') { if (!e.repeat) newRaid(); }
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }
  function onKeyUp(e) { S.keys.delete(e.code); }
  function onBlur() { S.keys.clear(); S.sprintBtn = false; }
  function action(type) {
    if (S.sim.phase === 'over') { if (S.overT > 0.8) newRaid(); return; }
    S.press[type] = true;
  }

  function mountTouch() {
    const el = document.createElement('div'); el.id = 'pieTouch';
    el.innerHTML = '<div class="pzone"></div><div class="pstick" style="display:none"><div class="pknob"></div></div>' +
      '<div class="pbtns"><button type="button" class="wide" data-a="stop">Stop</button><button type="button" data-a="sprint">Sprint</button><button type="button" class="big" data-a="hand">Touch</button><button type="button" data-a="toe">Toe</button></div>';
    const zone = el.querySelector('.pzone'), stick = el.querySelector('.pstick'), knob = el.querySelector('.pknob');
    const M = 44;
    zone.addEventListener('pointerdown', (e) => {
      if (S.stick.id !== null) return;
      if (S.sim.phase === 'over' && S.overT > 0.8) { newRaid(); return; }
      const r = el.getBoundingClientRect();
      Object.assign(S.stick, { id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top, x: 0, y: 0 });
      zone.setPointerCapture(e.pointerId);
      stick.style.display = ''; stick.style.left = S.stick.ox + 'px'; stick.style.top = S.stick.oy + 'px'; knob.style.transform = '';
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== S.stick.id) return;
      const r = el.getBoundingClientRect();
      let dx = e.clientX - r.left - S.stick.ox, dy = e.clientY - r.top - S.stick.oy; const l = Math.hypot(dx, dy);
      // past the rim the stick follows the thumb, so a long drag never gets stuck
      if (l > M) { S.stick.ox += dx * (1 - M / l); S.stick.oy += dy * (1 - M / l); dx *= M / l; dy *= M / l; stick.style.left = S.stick.ox + 'px'; stick.style.top = S.stick.oy + 'px'; }
      S.stick.x = dx / M; S.stick.y = dy / M; knob.style.transform = `translate(${dx}px,${dy}px)`;
    });
    const end = (e) => { if (e.pointerId !== S.stick.id) return; S.stick.id = null; S.stick.x = S.stick.y = 0; stick.style.display = 'none'; };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    el.querySelectorAll('.pbtns button').forEach((b) => {
      const a = b.dataset.a;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (a === 'sprint') { S.sprintBtn = true; b.classList.add('on'); b.setPointerCapture(e.pointerId); }
        else if (a === 'stop') stop();
        else action(a);
      });
      if (a === 'sprint') for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => { S.sprintBtn = false; b.classList.remove('on'); });
    });
    ctx.view.appendChild(el);
    return el;
  }

  // ----------------------------------------------------------------- HUD --
  function mountHud() {
    const sq = D().squads, el = document.createElement('div'); el.id = 'pieHud';
    el.innerHTML = `<div class="pbug"><span class="pt h">${esc(sq[0].short || 'ATT')}</span><span class="pp" data-k="att">0</span><span class="pp" data-k="def">0</span><span class="pt a">${esc(sq[1].short || 'DEF')}</span><span class="pc"><b data-k="clk">30</b><i data-k="raid">Raid 1</i></span></div>` +
      '<div class="pcall"><b></b><span></span></div>' +
      '<div class="phelp"><kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> hand touch · <kbd>K</kbd> toe touch · <kbd>R</kbd> new raid · <kbd>Esc</kbd> stop</div>';
    ctx.view.appendChild(el);
    const K = {}; el.querySelectorAll('[data-k]').forEach((n) => { K[n.dataset.k] = n; });
    S.hudK = K; S.callEl = el.querySelector('.pcall');
    return el;
  }
  function callout(title, sub, tone = '', secs = 1.4) {
    if (!S.callEl) return;
    S.callEl.className = 'pcall on ' + tone;
    S.callEl.querySelector('b').textContent = title; S.callEl.querySelector('span').textContent = sub || '';
    S.callT = secs;
  }
  function stateText(s) {
    if (s.result) return resultText(s.result).title.toLowerCase();
    const R = s.raider;
    if (s.defs.some((d) => d.state === 'lunge')) return 'tackle coming';
    if (s.tags) return `${s.tags} touched · go home`;
    if (!s.crossedBaulk) return R.x > 0.6 ? 'cross the baulk line' : 'at the midline';
    return 'hunting';
  }
  function hudTick(dt) {
    const s = S.sim, K = S.hudK; if (!K) return;
    K.att.textContent = S.score.att; K.def.textContent = S.score.def;
    K.clk.textContent = Math.ceil(Math.max(0, s.clock)); K.clk.classList.toggle('low', s.clock < 5 && s.phase === 'live');
    K.raid.textContent = 'Raid ' + S.raidNo;
    if (S.callT > 0) { S.callT -= dt; if (S.callT <= 0) S.callEl.classList.remove('on'); }
    S.statT -= dt;
    if (S.statT <= 0) {
      S.statT = 0.1;
      const side = document.getElementById('side'), q = (k) => side.querySelector(`[data-pie="${k}"]`);
      const set = (k, v) => { const n = q(k); if (n && n.textContent !== String(v)) n.textContent = v; };
      set('score', `${S.score.att}–${S.score.def}`); set('clock', s.clock.toFixed(1)); set('raid', S.raidNo);
      set('state', stateText(s)); set('tags', s.tags); set('speed', s.raider.speed.toFixed(1) + ' m/s');
    }
  }

  function onEvents(evs) {
    const s = S.sim;
    for (const e of evs) {
      if (e.type === 'touch' && e.fresh) callout(e.tags > 1 ? `${e.tags} touched` : 'Touch!', e.kind === 'toe' ? 'Toe touch · get back over the midline' : 'Hand touch · get back over the midline', '', 1.1);
      else if (e.type === 'miss') callout('Missed', '', 'meh', 0.6);
      else if (e.type === 'bonus') callout('Bonus', 'Over the bonus line', '', 0.9);
      else if (['returned', 'caught', 'timeout', 'empty', 'out'].includes(e.type)) {
        const r = s.result, t = resultText(r);
        S.score.att += r.att; S.score.def += r.def;
        S.log.unshift({ n: S.raidNo, ...t, kind: r.kind, att: r.att, def: r.def, tags: s.tags, secs: s.t });
        if (S.log.length > 30) S.log.pop();
        callout(t.title, t.sub, t.good ? 'good' : t.good === false ? 'bad' : 'meh', 2.4);
        ctx.renderLib();
      }
    }
  }

  // -------------------------------------------------------------- camera --
  // Broadcast follow cam from behind the raider's half, framing him and the chain.
  E.onFrame((dt) => {
    if (!playing() || !S.sim) return;
    const R = S.sim.raider, cam = ctx.camera, portrait = cam.aspect < 1;
    const back = portrait ? 8 : 7.2, up = portrait ? 9.5 : 5.8;
    const px = Math.min(R.x, 3.2) - back, pz = R.z * 0.5, tx = Math.max(R.x + 2.4, 2.8), tz = R.z * 0.65;
    S.cam.p.set(px, up, pz); S.cam.t.set(tx, portrait ? -0.6 : 0.1, tz);
    if (!S.cam.init) { cam.position.copy(S.cam.p); ctx.controls.target.copy(S.cam.t); S.cam.init = true; }
    const k = 1 - Math.exp(-dt * 5);
    cam.position.lerp(S.cam.p, k); ctx.controls.target.lerp(S.cam.t, k); cam.lookAt(ctx.controls.target);
  });

  // ----------------------------------------------------------------- tab --
  E.tab({
    id: 'play', name: 'Play', hidden: true, transport: false,
    enter() {
      if (!S.prev) S.prev = 'animations';
      ctx.setBackdrop(arenaKey());
      ctx.camGoal = null; ctx.controls.enabled = false; S.cam.init = false;
      document.body.classList.add('pie-on');
      S.raidNo = 0; S.actors = null;
      S.hud = mountHud(); S.touch = touchDevice() ? mountTouch() : null;
      newRaid(); buildCast(); S.dispYaw = S.sim.raider.yaw; place(0);
      addEventListener('keydown', onKeyDown, true); addEventListener('keyup', onKeyUp, true); addEventListener('blur', onBlur);
      // the perf HUD comes on while playing (desktop: on touch its corner holds the buttons)
      const stats = document.querySelector('#etools .eperf-tool button');
      S.perfOn = !!(E.quality && stats && !stats.classList.contains('on') && !S.touch);
      if (S.perfOn) stats.click();
      document.activeElement?.blur?.();
    },
    exit() {
      removeEventListener('keydown', onKeyDown, true); removeEventListener('keyup', onKeyUp, true); removeEventListener('blur', onBlur);
      S.hud?.remove(); S.touch?.remove(); S.hud = S.touch = S.hudK = S.callEl = null;
      if (S.perfOn) { const stats = document.querySelector('#etools .eperf-tool button'); if (stats?.classList.contains('on')) stats.click(); }
      S.perfOn = false; S.keys.clear(); S.stick.id = null; S.sprintBtn = false;
      document.body.classList.remove('pie-on');
      ctx.controls.enabled = true; S.sim = null; S.actors = null;
    },
    rebuild() {},
    update(dt) {
      const s = S.sim; if (!s || !S.actors) return;
      s.T = D().tuning; // live: slider edits land mid-raid
      const evs = stepRaid(s, readInput(), dt);
      onEvents(evs);
      if (s.phase === 'over') { S.overT += dt; if (S.overT > 3.2) newRaid(); }
      place(dt); poseAll(dt); markers(); hudTick(dt);
    },
    libHead() { return '<div class="grp">Raid log</div>'; },
    list() {
      if (!S.log.length) return '<p class="mute small" style="padding:8px">No raids finished yet.</p>';
      return S.log.map((r) => `<div class="it"><span class="dot" style="background:${r.good ? 'var(--jeet)' : r.good === false ? 'var(--out)' : 'var(--ink-faint)'}"></span><span>Raid ${r.n} · ${esc(r.title)}<small>${r.tags} touched · ${r.secs.toFixed(1)} s</small></span><span class="tag">${r.att}–${r.def}</span></div>`).join('');
    },
    side() {
      const spec = (k) => { for (const g of Object.values(ctx.DATA.TUNING_SPEC)) if (g[k]) return g[k]; return null; };
      const sliders = QUICK.map((k) => { const sp = spec(k); return sp && ctx.D.tuning[k] != null ? ctx.F.num(sp[4], 'tuning.' + k, sp[1], sp[2], sp[3]) : ''; }).join('');
      return `<div class="sec"><h3>Raid <button class="sm" id="pieNew">New raid</button><button class="sm" id="pieStop">Stop</button></h3>
        <div class="pie-stats"><div><b data-pie="score">0–0</b><span>score</span></div><div><b data-pie="clock">--</b><span>raid clock</span></div><div><b data-pie="raid">1</b><span>raid</span></div><div><b data-pie="tags">0</b><span>touched</span></div><div style="grid-column:span 2"><b data-pie="speed">0</b><span>raider speed</span></div></div>
        <p class="small mute" style="margin:4px 8px">State: <b data-pie="state" style="color:var(--ink);font-weight:600"></b></p></div>
        <div class="sec"><h3>Feel it</h3>${sliders}<p class="small mute" style="margin:4px 8px">Saved to the game data and applied mid-raid. Everything else is under Tuning → Raid Lab.</p></div>
        <div class="sec"><h3>Controls</h3><div class="pie-help"><kbd>WASD / arrows</kbd><span>move (up is toward the defence)</span><kbd>Shift</kbd><span>sprint</span><kbd>Space</kbd><span>hand touch</span><kbd>K</kbd><span>toe touch</span><kbd>R</kbd><span>new raid</span><kbd>Esc</kbd><span>stop and go back</span></div>
        <p class="small mute" style="margin:4px 8px">Touch a defender, then get back over the midline: one point per defender touched, plus the bonus. Caught is a tackle point. Rings: green in reach, yellow about to pounce, red touched.</p></div>`;
    },
    afterSide() {
      const side = $('side');
      side.querySelector('#pieNew').onclick = () => newRaid();
      side.querySelector('#pieStop').onclick = () => stop();
    },
    onChange() { /* the sim reads D.tuning every step */ },
  });
}
