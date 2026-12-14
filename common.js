// Shared tiny engine for the kabaddi prototypes: low-res pixel canvas, input
// (keyboard + touch stick/buttons), chiptune sfx, particles, court + sprites.
// Everything renders to a 480x270 buffer scaled up with nearest-neighbour,
// so fill-rate stays tiny and phones hold 60-120 fps.
(() => {
const K = (window.K = {});
const W = (K.W = 480), H = (K.H = 270);
K.FONT = '"Press Start 2P", monospace';

// ---------- canvas ----------
const cv = document.createElement('canvas');
cv.width = W; cv.height = H; cv.id = 'game';
const ctx = (K.ctx = cv.getContext('2d', { alpha: false }));
K.canvas = cv;
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  cv.style.width = Math.floor(W * s) + 'px';
  cv.style.height = Math.floor(H * s) + 'px';
}
addEventListener('resize', fit);

// ---------- input ----------
const keys = (K.keys = {}), hit = {};
const BLOCK = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);
addEventListener('keydown', e => {
  if (BLOCK.has(e.code)) e.preventDefault();
  if (!keys[e.code]) hit[e.code] = true;
  keys[e.code] = true; K.audioUnlock();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
K.down = (...c) => c.some(k => keys[k]);
K.hit = (...c) => c.some(k => hit[k]);
K.anyHit = () => Object.keys(hit).length > 0;

// keyboard axis from a map {l,r,u,d}; touch stick is merged when useTouch
K.axis = (m, useTouch = true) => {
  let x = 0, y = 0;
  if (m.l && K.down(...m.l)) x -= 1;
  if (m.r && K.down(...m.r)) x += 1;
  if (m.u && K.down(...m.u)) y -= 1;
  if (m.d && K.down(...m.d)) y += 1;
  if (useTouch && stick.active) { x += stick.x; y += stick.y; }
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  return { x, y };
};

// ---------- touch: floating stick (left half) + buttons (right) ----------
K.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const stick = (K.stick = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0 });
let stickEl, knobEl, btnWrap;
K.touchButtons = list => {
  // list: [{code:'KeyJ', label:'TAG'}...] — buttons press virtual key codes
  btnWrap.innerHTML = '';
  list.forEach((b, i) => {
    const el = document.createElement('div');
    el.className = 'tbtn' + (b.big ? ' big' : '');
    el.innerHTML = b.label;
    const on = e => { e.preventDefault(); if (!keys[b.code]) hit[b.code] = true; keys[b.code] = true; el.classList.add('on'); K.audioUnlock(); };
    const off = e => { e.preventDefault(); keys[b.code] = false; el.classList.remove('on'); };
    el.addEventListener('touchstart', on, { passive: false });
    el.addEventListener('touchend', off, { passive: false });
    el.addEventListener('touchcancel', off, { passive: false });
    btnWrap.appendChild(el);
  });
};
K.setStickVisible = v => { K.stickEnabled = v; };
K.stickEnabled = true;
function initTouch() {
  stickEl = document.createElement('div'); stickEl.id = 'stick';
  knobEl = document.createElement('div'); knobEl.id = 'knob';
  stickEl.appendChild(knobEl);
  btnWrap = document.createElement('div'); btnWrap.id = 'tbtns';
  document.body.append(stickEl, btnWrap);
  const R = 46;
  addEventListener('touchstart', e => {
    K.audioUnlock();
    for (const t of e.changedTouches) {
      if (t.target.classList && t.target.classList.contains('tbtn')) continue;
      if (t.target.closest && t.target.closest('a,button')) continue;
      hit.Tap = true; K.tap = toGame(t.clientX, t.clientY);
      if (K.stickEnabled && t.clientX < innerWidth * 0.55 && !stick.active) {
        stick.active = true; stick.id = t.identifier; stick.ox = t.clientX; stick.oy = t.clientY;
        stick.x = stick.y = 0;
        stickEl.style.display = 'block';
        stickEl.style.left = t.clientX - 60 + 'px'; stickEl.style.top = t.clientY - 60 + 'px';
        knobEl.style.transform = 'translate(0px,0px)';
      }
    }
    if (e.target === cv) e.preventDefault();
  }, { passive: false });
  addEventListener('touchmove', e => {
    for (const t of e.changedTouches) if (stick.active && t.identifier === stick.id) {
      let dx = t.clientX - stick.ox, dy = t.clientY - stick.oy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      stick.x = dx / R; stick.y = dy / R;
      if (Math.hypot(stick.x, stick.y) < 0.15) stick.x = stick.y = 0;
      knobEl.style.transform = `translate(${dx}px,${dy}px)`;
    }
    e.preventDefault();
  }, { passive: false });
  const end = e => {
    for (const t of e.changedTouches) if (t.identifier === stick.id) {
      stick.active = false; stick.id = -1; stick.x = stick.y = 0; stickEl.style.display = 'none';
    }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
}
// mouse position in game coords (for the chain prototype)
K.mouse = { x: W / 2, y: H / 2, down: false, moved: false };
function toGame(cx, cy) {
  const r = cv.getBoundingClientRect();
  return { x: (cx - r.left) / r.width * W, y: (cy - r.top) / r.height * H };
}
K.toGame = toGame;
addEventListener('mousemove', e => { const p = toGame(e.clientX, e.clientY); K.mouse.x = p.x; K.mouse.y = p.y; K.mouse.moved = true; });
addEventListener('mousedown', e => { K.mouse.down = true; hit.Mouse = true; hit.Tap = true; K.tap = toGame(e.clientX, e.clientY); K.audioUnlock(); });
addEventListener('mouseup', () => { K.mouse.down = false; });

// ---------- audio: tiny square/noise chirps ----------
let ac = null;
K.audioUnlock = () => {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
};
K.muted = false;
function tone(f0, f1, dur, type = 'square', vol = 0.08, delay = 0) {
  if (!ac || K.muted) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noise(dur, vol = 0.1, delay = 0) {
  if (!ac || K.muted) return;
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + delay, s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = noiseBuf; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(g).connect(ac.destination); s.start(t); s.stop(t + dur);
}
K.sfx = n => {
  switch (n) {
    case 'tag': tone(880, 1760, 0.08); tone(1320, 1980, 0.08, 'square', 0.05, 0.06); break;
    case 'dash': noise(0.12, 0.06); tone(300, 600, 0.08, 'triangle', 0.05); break;
    case 'lunge': tone(500, 200, 0.12, 'sawtooth', 0.05); break;
    case 'grab': noise(0.25, 0.18); tone(160, 60, 0.3, 'square', 0.1); break;
    case 'mash': tone(200 + Math.random() * 80, 120, 0.04, 'square', 0.04); break;
    case 'point': [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.09, 'square', 0.06, i * 0.07)); break;
    case 'out': [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.12, 'square', 0.06, i * 0.09)); break;
    case 'whistle': tone(2600, 2400, 0.35, 'sine', 0.06); tone(2700, 2500, 0.35, 'sine', 0.03); break;
    case 'bonus': [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.07, 'triangle', 0.08, i * 0.05)); break;
    case 'blip': tone(660, 660, 0.04, 'square', 0.04); break;
    case 'chant': tone(330, 300, 0.07, 'triangle', 0.035); break;
    case 'crowd': noise(0.8, 0.05); break;
    case 'jump': tone(300, 900, 0.12, 'square', 0.05); break;
  }
};

// ---------- particles / juice ----------
const parts = [];
K.burst = (x, y, col, n = 10, spd = 80) => {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = spd * (0.3 + Math.random());
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0.35 + Math.random() * 0.3, c: col });
  }
};
K.dust = (x, y) => parts.push({ x, y, vx: (Math.random() - 0.5) * 20, vy: -10, t: 0.25, c: '#b98c58' });
K.updParts = dt => {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
    if (p.t <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); }
  }
};
K.drawParts = c => { for (const p of parts) { c.fillStyle = p.c; c.fillRect(p.x | 0, p.y | 0, 2, 2); } };
K.clearParts = () => { parts.length = 0; };
K.shakeT = 0; K.shakeAmt = 0;
K.shake = (a = 3, t = 0.2) => { K.shakeAmt = a; K.shakeT = t; };
K.hitstop = 0; // seconds of frozen sim for impact
K.flashes = []; // floating text
K.float = (txt, x, y, col = '#fff', size = 8) => K.flashes.push({ txt, x, y, col, size, t: 1 });
K.updFloats = dt => { for (let i = K.flashes.length - 1; i >= 0; i--) { const f = K.flashes[i]; f.t -= dt; f.y -= 18 * dt; if (f.t <= 0) K.flashes.splice(i, 1); } };
K.drawFloats = c => { for (const f of K.flashes) K.text(f.txt, f.x, f.y, f.size, f.col, 'center', true); };

// ---------- text ----------
K.text = (s, x, y, size = 8, col = '#fff', align = 'left', shadow = true, c = ctx) => {
  c.font = size + 'px ' + K.FONT; c.textAlign = align; c.textBaseline = 'top';
  if (shadow) { c.fillStyle = '#000'; c.fillText(s, (x | 0) + 1, (y | 0) + 1); }
  c.fillStyle = col; c.fillText(s, x | 0, y | 0);
};
K.bar = (x, y, w, h, v, col, bg = '#222') => {
  ctx.fillStyle = '#000'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = col; ctx.fillRect(x, y, Math.max(0, Math.min(1, v)) * w | 0, h);
};

// ---------- top-down court (pre-rendered once) ----------
// Court occupies x 58..422 (midline 240), y 44..254. Units are pixels.
const C = (K.court = { x0: 58, x1: 422, y0: 44, y1: 254, mid: 240 });
C.half = C.mid - C.x0;               // 182
C.baulk = Math.round(C.half * 3.75 / 6.5); // 105 from midline
C.bonus = Math.round(C.half * 4.75 / 6.5); // 133 from midline
let courtCache = null;
K.drawCourt = (c, opts = {}) => {
  if (!courtCache) {
    courtCache = document.createElement('canvas'); courtCache.width = W; courtCache.height = H;
    const g = courtCache.getContext('2d');
    // arena floor + crowd dots
    g.fillStyle = '#1b1430'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      if (x > C.x0 - 14 && x < C.x1 + 14 && y > C.y0 - 18 && y < C.y1 + 14) continue;
      g.fillStyle = ['#2d2350', '#3b2d63', '#4a3270', '#ff8a3d', '#ffd166', '#55c3ff'][Math.random() * 6 | 0];
      g.fillRect(x | 0, y | 0, 2, 2);
    }
    // mat surround (lobbies)
    g.fillStyle = '#e0702a'; g.fillRect(C.x0 - 10, C.y0 - 14, C.x1 - C.x0 + 20, C.y1 - C.y0 + 28);
    // two halves in team colors
    g.fillStyle = '#2c4f9c'; g.fillRect(C.x0, C.y0, C.half, C.y1 - C.y0);
    g.fillStyle = '#284892'; g.fillRect(C.mid, C.y0, C.half, C.y1 - C.y0);
    // subtle mat texture
    for (let y = C.y0; y < C.y1; y += 4) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(C.x0, y, C.x1 - C.x0, 1); }
    g.fillStyle = '#fff';
    const line = (x, y, w, h) => g.fillRect(x, y, w, h);
    line(C.x0, C.y0, C.x1 - C.x0, 2); line(C.x0, C.y1 - 2, C.x1 - C.x0, 2);
    line(C.x0, C.y0, 2, C.y1 - C.y0); line(C.x1 - 2, C.y0, 2, C.y1 - C.y0);
    g.fillStyle = '#ffe14d'; line(C.mid - 1, C.y0 - 14, 3, C.y1 - C.y0 + 28); // midline
    g.fillStyle = '#fff';
    for (const s of [-1, 1]) {
      line(C.mid + s * C.baulk - (s < 0 ? 0 : 1), C.y0, 2, C.y1 - C.y0); // baulk
      for (let y = C.y0; y < C.y1; y += 6) line(C.mid + s * C.bonus - (s < 0 ? 0 : 1), y, 2, 3); // bonus dashed
    }
    // lobby lines
    g.fillStyle = 'rgba(255,255,255,0.5)';
    line(C.x0 - 10, C.y0 - 14, C.x1 - C.x0 + 20, 1); line(C.x0 - 10, C.y1 + 13, C.x1 - C.x0 + 20, 1);
  }
  c.drawImage(courtCache, 0, 0);
};

// ---------- top-down player sprite ----------
// p: {x,y,fx,fy (facing), col, trim, anim, lunge(0..1), grabbed, out, ring}
const SKIN = ['#8d5524', '#c68642', '#a0662f', '#6b3e1e'];
K.drawPlayer = (c, p) => {
  const x = p.x | 0, y = p.y | 0;
  c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x - 6, y + 4, 12, 3);
  if (p.ring) { c.strokeStyle = p.ring; c.lineWidth = 1; c.beginPath(); c.arc(x, y + 1, 10, 0, 6.283); c.stroke(); }
  const fx = p.fx || 1, fy = p.fy || 0;
  const px = -fy, py = fx; // perpendicular
  const step = Math.sin(p.anim || 0) * 3;
  // legs
  c.fillStyle = '#1a1a1a';
  c.fillRect((x + px * 3 + fx * step - 1) | 0, (y + py * 3 + fy * step - 1) | 0, 3, 3);
  c.fillRect((x - px * 3 - fx * step - 1) | 0, (y - py * 3 - fy * step - 1) | 0, 3, 3);
  // body (jersey)
  c.fillStyle = p.col; c.beginPath(); c.arc(x, y, 6, 0, 6.283); c.fill();
  c.fillStyle = p.trim; c.fillRect(x - 1, y - 6, 2, 12);
  // arms: extended on lunge/tag
  const reach = 5 + (p.lunge || 0) * 9;
  c.fillStyle = SKIN[(p.skin || 0) % 4];
  c.fillRect((x + px * 5 + fx * reach * 0.6) - 1 | 0, (y + py * 5 + fy * reach * 0.6) - 1 | 0, 3, 3);
  c.fillRect((x - px * 5 + fx * reach * (p.lunge ? 1 : 0.6)) - 1 | 0, (y - py * 5 + fy * reach * (p.lunge ? 1 : 0.6)) - 1 | 0, 3, 3);
  // head
  c.fillStyle = SKIN[(p.skin || 0) % 4]; c.beginPath(); c.arc(x + fx, y + fy, 3.5, 0, 6.283); c.fill();
  c.fillStyle = '#111'; c.beginPath(); c.arc(x - fx * 0.8, y - fy * 0.8, 2.6, 0, 6.283); c.fill();
  if (p.flash > 0) { c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.arc(x, y, 7, 0, 6.283); c.fill(); }
};

// ---------- main loop ----------
K.fps = 0; K.showFps = true;
let last = 0, acc = 0, frames = 0, fpsT = 0;
K.start = (update, draw) => {
  function frame(t) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    frames++; fpsT += dt; if (fpsT >= 0.5) { K.fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
    if (K.hit('KeyF') && !K.noFpsKey) K.showFps = !K.showFps;
    if (K.hit('KeyM')) K.muted = !K.muted;
    let sdt = dt;
    if (K.hitstop > 0) { K.hitstop -= dt; sdt = 0; }
    update(sdt, dt);
    K.updParts(sdt); K.updFloats(dt);
    ctx.save();
    if (K.shakeT > 0) { K.shakeT -= dt; ctx.translate((Math.random() - 0.5) * K.shakeAmt * 2 | 0, (Math.random() - 0.5) * K.shakeAmt * 2 | 0); }
    draw(ctx);
    ctx.restore();
    if (K.showFps) K.text(K.fps + 'FPS', W - 3, H - 10, 8, '#7CFC9A', 'right');
    for (const k in hit) delete hit[k];
  }
  requestAnimationFrame(frame);
};

// ---------- page chrome ----------
K.boot = (title, onReady) => {
  const st = document.createElement('style');
  st.textContent = `
  html,body{margin:0;height:100%;background:#0c0818;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
  body{display:grid;place-items:center}
  #game{image-rendering:pixelated;image-rendering:crisp-edges;display:block}
  #back{position:fixed;left:8px;top:8px;z-index:5;font:10px ${K.FONT};color:#ffd166;text-decoration:none;background:#0008;padding:8px 10px;border:2px solid #ffd16655}
  #stick{position:fixed;width:120px;height:120px;border-radius:50%;border:2px solid #fff5;background:#ffffff10;display:none;pointer-events:none;z-index:4}
  #knob{position:absolute;left:38px;top:38px;width:44px;height:44px;border-radius:50%;background:#ffd166aa}
  #tbtns{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(18px,env(safe-area-inset-bottom));display:${K.isTouch ? 'flex' : 'none'};gap:14px;align-items:flex-end;z-index:4}
  .tbtn{width:68px;height:68px;border-radius:50%;background:#ff6b3590;border:3px solid #fff8;color:#fff;font:9px ${K.FONT};display:grid;place-items:center;text-align:center}
  .tbtn.big{width:86px;height:86px;background:#2a6fd390}
  .tbtn.on{background:#ffd166;color:#000}
  #rot{display:none;position:fixed;inset:0;z-index:9;background:#0c0818;color:#ffd166;font:12px/2 ${K.FONT};place-items:center;text-align:center;padding:24px}
  @media (orientation:portrait) and (pointer:coarse){#rot{display:grid}}`;
  document.head.appendChild(st);
  const fl = document.createElement('link');
  fl.rel = 'stylesheet'; fl.href = 'https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap';
  document.head.appendChild(fl);
  document.body.appendChild(cv);
  const a = document.createElement('a'); a.id = 'back'; a.href = 'index.html'; a.textContent = '< ALL'; document.body.appendChild(a);
  const rot = document.createElement('div'); rot.id = 'rot'; rot.innerHTML = 'TURN YOUR PHONE<br>SIDEWAYS TO PLAY'; document.body.appendChild(rot);
  initTouch(); fit();
  const go = () => onReady && onReady();
  if (document.fonts && document.fonts.load) {
    Promise.race([document.fonts.load('8px "Press Start 2P"'), new Promise(r => setTimeout(r, 1500))]).then(go, go);
  } else go();
};

// ---------- simple menu (keyboard + tap/click) ----------
K.tap = { x: -1, y: -1 };
K.menuSel = 0;
K.menuRects = [];
K.menuUpdate = (items, y0 = 130) => {
  const n = items.length;
  if (K.hit('ArrowUp', 'KeyW')) { K.menuSel = (K.menuSel + n - 1) % n; K.sfx('blip'); }
  if (K.hit('ArrowDown', 'KeyS')) { K.menuSel = (K.menuSel + 1) % n; K.sfx('blip'); }
  K.menuRects = items.map((t, i) => ({ x: W / 2 - 110, y: y0 + i * 24, w: 220, h: 19 }));
  if (K.hit('Tap')) {
    const i = K.menuRects.findIndex(r => K.tap.x >= r.x && K.tap.x <= r.x + r.w && K.tap.y >= r.y && K.tap.y <= r.y + r.h);
    if (i >= 0) { K.menuSel = i; K.sfx('whistle'); return i; }
  }
  if (K.hit('Enter', 'Space', 'KeyJ')) { K.sfx('whistle'); return K.menuSel; }
  return -1;
};
K.menuDraw = (items, y0 = 130) => {
  items.forEach((t, i) => {
    const y = y0 + i * 24, on = i === K.menuSel;
    ctx.fillStyle = on ? '#ffd166' : '#000a'; ctx.fillRect(W / 2 - 110, y, 220, 19);
    ctx.fillStyle = on ? '#000' : '#fff8'; ctx.fillRect(W / 2 - 110, y + 18, 220, 1);
    K.text(t, W / 2, y + 6, 8, on ? '#111' : '#fff', 'center', !on);
  });
};
K.panel = (x, y, w, h) => { ctx.fillStyle = '#000c'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#ffd166'; ctx.fillRect(x, y, w, 2); ctx.fillRect(x, y + h - 2, w, 2); };

// ---------- math helpers ----------
K.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
K.dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
K.rnd = (a, b) => a + Math.random() * (b - a);
K.lerp = (a, b, t) => a + (b - a) * t;
K.norm = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
})();
