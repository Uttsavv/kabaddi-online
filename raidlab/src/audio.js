// Synthesised audio: crowd bed that rises with tension, drum hits, whistle,
// heartbeat for do-or-die, and a short "hush" before a big moment (the anime
// trick of dropping sound right before impact).
import { C } from '../../raid/src/cfg.js';
let ctx, master, crowdGain, crowdFilt, hushT = 0;
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.gain.value = C.volume; master.connect(ctx.destination);
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let b0 = 0, b1 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99 * b0 + w * 0.06; b1 = 0.6 * b1 + w * 0.3; d[i] = b0 + b1 * 0.3; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  crowdFilt = ctx.createBiquadFilter(); crowdFilt.type = 'bandpass'; crowdFilt.frequency.value = 700; crowdFilt.Q.value = 0.6;
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0;
  src.connect(crowdFilt); crowdFilt.connect(crowdGain); crowdGain.connect(master); src.start();
}
export function setTension(t, dt) {
  if (!ctx) return;
  master.gain.value = C.volume;
  hushT = Math.max(0, hushT - dt);
  const target = (0.12 + 0.5 * t) * C.crowd * (hushT > 0 ? 0.15 : 1);
  crowdGain.gain.value += (target - crowdGain.gain.value) * Math.min(1, dt * (hushT > 0 ? 12 : 3));
  crowdFilt.frequency.value = 500 + 900 * t;
}
export function hush(s = 0.35) { hushT = s; }
function tone(freq, dur, type = 'sine', vol = 0.5, slide = 0, delay = 0) {
  if (!ctx) return; const t0 = ctx.currentTime + delay; freq *= 1 + (Math.random() - 0.5) * 0.12; // vary pitch so repeats don't sound canned
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(dur, vol, freq = 2000, delay = 0) {
  if (!ctx) return; const t0 = ctx.currentTime + delay;
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  n.buffer = b; n.playbackRate.value = 1 + (Math.random() - 0.5) * 0.12; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; const g = ctx.createGain(); g.gain.value = vol;
  n.connect(f); f.connect(g); g.connect(master); n.start(t0);
}
export const sfx = {
  touch() { tone(220, 0.18, 'triangle', 0.5, 0.5); noise(0.08, 0.4, 4000); },
  slap() { noise(0.06, 0.6, 6000); tone(900, 0.05, 'square', 0.12); },
  drum() { tone(120, 0.35, 'sine', 0.9, 0.4); noise(0.12, 0.3, 900); },
  bigDrum() { tone(90, 0.6, 'sine', 1, 0.35); tone(60, 0.7, 'sine', 0.6, 0.5, 0.02); noise(0.25, 0.5, 700); },
  whistle() { if (!ctx) return; const t0 = ctx.currentTime; const o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
    o.frequency.value = 2900; l.frequency.value = 32; lg.gain.value = 140; l.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0, t0); g.gain.linearRampToValueAtTime(0.22, t0 + 0.02); g.gain.setValueAtTime(0.22, t0 + 0.35); g.gain.linearRampToValueAtTime(0, t0 + 0.45);
    o.connect(g); g.connect(master); o.start(t0); l.start(t0); o.stop(t0 + 0.5); l.stop(t0 + 0.5); },
  roar() { if (!ctx) return; noise(1.6, 0.55, 1400); },
  beat() { tone(55, 0.18, 'sine', 0.8, 0.7); tone(52, 0.16, 'sine', 0.6, 0.7, 0.2); },
  dubki() { noise(0.25, 0.25, 1200); tone(300, 0.2, 'sine', 0.15, 0.4); },
  close() { tone(160, 0.25, 'sawtooth', 0.12, 1.8); },
  click() { tone(1200, 0.04, 'square', 0.08); },
  buzzer() { tone(180, 0.6, 'square', 0.25, 0.98); tone(184, 0.6, 'square', 0.2, 0.98); },
};
