// Plays the game's sounds from their recipes (layers of tones and noise), or
// from an audio file loaded into a sound. Same code the game can use.
let ctx, master;
const fileBufs = new Map();
export function audio() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination); } catch (e) { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function setVolume(v) { if (master) master.gain.value = v; }

export function renderLayers(c, dest, layers, t0) {
  for (const L of layers) {
    const at = t0 + (L.delay || 0), d = Math.max(0.01, L.d);
    if (L.k === 'tone') {
      const o = c.createOscillator(), g = c.createGain(); o.type = L.w || 'sine'; o.frequency.setValueAtTime(L.f, at);
      if (L.slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, L.f * L.slide), at + d);
      if (L.vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = L.vib; lg.gain.value = L.vibDepth || 0; l.connect(lg); lg.connect(o.frequency); l.start(at); l.stop(at + d + 0.05); }
      if (L.atk || L.hold) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(L.v, at + (L.atk || 0.005)); g.gain.setValueAtTime(L.v, at + Math.max(L.atk || 0.005, L.hold || 0)); g.gain.linearRampToValueAtTime(0, at + d); }
      else { g.gain.setValueAtTime(L.v, at); g.gain.exponentialRampToValueAtTime(0.001, at + d); }
      o.connect(g); g.connect(dest); o.start(at); o.stop(at + d + 0.05);
    } else {
      const n = c.createBufferSource(), b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), x = b.getChannelData(0);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length);
      n.buffer = b; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = L.f || 2000; const g = c.createGain(); g.gain.value = L.v;
      n.connect(f); f.connect(g); g.connect(dest); n.start(at);
    }
  }
}
export function soundLength(s) { return Math.max(0.05, ...(s.layers || []).map((L) => (L.delay || 0) + L.d)); }

async function fileBuffer(c, s) {
  if (fileBufs.has(s.file)) return fileBufs.get(s.file);
  const bin = Uint8Array.from(atob(s.file.split(',')[1]), (ch) => ch.charCodeAt(0)).buffer;
  const buf = await c.decodeAudioData(bin); fileBufs.set(s.file, buf); return buf;
}
export async function play(s, vol = 1) {
  const c = audio(); if (!c || !s) return;
  const g = c.createGain(); g.gain.value = vol * (s.gain ?? 1); g.connect(master);
  if (s.file) { try { const src = c.createBufferSource(); src.buffer = await fileBuffer(c, s); src.connect(g); src.start(); } catch (e) { console.warn(e); } return; }
  renderLayers(c, g, s.layers || [], c.currentTime + 0.01);
}
// Offline render for the waveform picture.
export async function renderWave(s, rate = 22050) {
  if (s.file) { const c = audio(); if (!c) return null; try { const b = await fileBuffer(c, s); return b.getChannelData(0); } catch (e) { return null; } }
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OC) return null;
  const len = soundLength(s) + 0.05; const c = new OC(1, Math.ceil(len * rate), rate);
  renderLayers(c, c.destination, s.layers || [], 0);
  const b = await c.startRendering(); return b.getChannelData(0);
}

// Crowd bed: looping filtered noise whose level and brightness follow tension.
let crowd = null;
export function crowdBed(on, cfg, tension = 0.3) {
  const c = audio(); if (!c) return;
  if (!on) { if (crowd) { crowd.g.gain.setTargetAtTime(0, c.currentTime, 0.1); } return; }
  if (!crowd) {
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99 * b0 + w * 0.06; b1 = 0.6 * b1 + w * 0.3; d[i] = b0 + b1 * 0.3; }
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; const g = c.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(master); src.start(); crowd = { f, g };
  }
  crowd.f.Q.value = cfg.q; crowd.f.frequency.setTargetAtTime(cfg.lowHz + (cfg.highHz - cfg.lowHz) * tension, c.currentTime, 0.1);
  crowd.g.gain.setTargetAtTime((0.12 + 0.5 * tension) * cfg.level, c.currentTime, 0.15);
}
