// Crowd, dhol, whistle and hits, made on the spot. Only the music is recorded.
import { files } from './pack.js';
import { save } from './save.js';

let ctx, out, music, crowd, roar, tone, duck = 1, song = null, noiseBuf;
const songs = {};
const rnd = Math.random;

export function wake() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext ?? window.webkitAudioContext)(); } catch { return; }
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -14; squash.ratio.value = 5;
  squash.connect(ctx.destination);
  out = ctx.createGain(); out.connect(squash);
  music = ctx.createGain(); music.connect(squash);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let a = 0, b = 0;
  for (let i = 0; i < d.length; i++) { const w = rnd() * 2 - 1; a = 0.985 * a + w * 0.09; b = 0.7 * b + w * 0.3; d[i] = a + b * 0.45; }
  // Two layers: a low murmur that never stops and a bright roar that swells.
  const layer = (freq, q, rate) => {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = rate;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f).connect(g).connect(out); s.start();
    return { f: f.frequency, g: g.gain };
  };
  crowd = layer(480, 0.6, 0.8); roar = layer(1150, 0.8, 1.15);
  tone = ctx.createWaveShaper();
  tone.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.4)); tone.connect(out);
  levels();
  if (song) { const s = song; song = null; play(s); }
}
export function levels() { if (ctx) { out.gain.value = save.sound; music.gain.value = save.music * 0.55 * duck; } }

export async function play(name) {
  if (song === name) return;
  song = name;
  if (!ctx) return;
  songs.now?.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
  songs.src?.stop(ctx.currentTime + 0.7);
  songs.now = songs.src = null;
  if (!name) return;
  songs[name] ??= await ctx.decodeAudioData(files[name].slice(0));
  if (song !== name) return;
  const s = songs.src = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = songs[name]; s.loop = name !== 'win';
  g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.5);
  songs.now = g.gain;
  s.connect(g).connect(music); s.start();
}
async function sting() {
  songs.sting ??= await ctx.decodeAudioData(files.sting.slice(0));
  const s = ctx.createBufferSource(), g = ctx.createGain();
  g.gain.value = 0.7; s.buffer = songs.sting; s.connect(g).connect(music); s.start();
}

function beep(freq, len, type, vol, slide = 1, at = 0, to = out) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(to); o.start(t); o.stop(t + len + 0.02);
}
function hiss(len, vol, freq, at = 0, type = 'lowpass', q = 0.7) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(out); s.start(t, rnd() * 2); s.stop(t + len);
}
const SFX = {
  swing: () => hiss(0.13, 0.3, 1500, 0, 'bandpass', 1.4),
  slap: () => { hiss(0.07, 1.5, 3800, 0, 'bandpass', 0.8); beep(210, 0.14, 'triangle', 0.6, 0.45); },
  thud: () => { beep(105, 0.3, 'sine', 1, 0.35); hiss(0.18, 1.2, 420); hiss(0.05, 0.6, 2600, 0.01); },
  slide: () => hiss(0.4, 0.55, 900, 0, 'bandpass', 0.5),
  step: () => { hiss(0.05, 0.14, 700); },
  whoosh: () => { hiss(0.32, 0.5, 700, 0, 'bandpass', 0.9); beep(240, 0.25, 'sine', 0.14, 2.4); },
  whistle: () => {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
    o.frequency.value = 2750; l.frequency.value = 38; lg.gain.value = 170; l.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02); g.gain.setValueAtTime(0.16, t + 0.3); g.gain.linearRampToValueAtTime(0, t + 0.4);
    o.connect(g).connect(out); o.start(t); l.start(t); o.stop(t + 0.42); l.stop(t + 0.42);
  },
  drum: () => { beep(86, 0.6, 'sine', 1.2, 0.4, 0, tone); beep(172, 0.12, 'triangle', 0.5, 0.5); hiss(0.2, 0.7, 600); },
  tick: () => beep(1350, 0.05, 'square', 0.07),
  tap: () => { hiss(0.03, 0.4, 3000); beep(330, 0.05, 'triangle', 0.2); },
  point: () => { beep(660, 0.12, 'triangle', 0.3); beep(990, 0.24, 'triangle', 0.3, 1, 0.09); },
  bad: () => { beep(220, 0.3, 'sawtooth', 0.12, 0.6); },
};
export function sfx(name) { if (ctx && save.sound > 0) SFX[name](); }

// ---- the crowd and the drummers
const mood = { heat: 0.2, burst: 0, hush: 0 };
export function cheer(power = 1) { mood.burst = Math.max(mood.burst, power); if (ctx) for (let i = 0; i < 14 * power; i++) hiss(0.035, 0.1 + rnd() * 0.14, 1800 + rnd() * 1400, 0.1 + rnd() * 1.3, 'bandpass', 2); }
export const hush = (t = 0.4) => { mood.hush = t; };
export const bigMoment = () => { if (ctx) { SFX.drum(); sting(); } };
//               dha . ge na  dha . ka na   low hits D, high hits t
const BEAT = ['D', '', 't', 't', 'D', 't', '', 't', 'D', '', 't', 't', 'D', 't', 'D', 't'];
let next = 0, step = 0;
/** `heat` 0 to 1 is how close the raid is. The dhol speeds up with it. */
export function atmosphere(heat, live, dt) {
  mood.heat += (heat - mood.heat) * Math.min(1, dt * 3);
  mood.burst = Math.max(0, mood.burst - dt * 0.55); mood.hush = Math.max(0, mood.hush - dt);
  if (!ctx) return mood.heat;
  const q = mood.hush > 0 ? 0.12 : 1, now = ctx.currentTime;
  crowd.g.setTargetAtTime((0.2 + 0.3 * mood.heat) * q, now, 0.12);
  roar.g.setTargetAtTime((0.03 + 0.2 * mood.heat ** 2 + 0.75 * mood.burst) * q, now, 0.09);
  roar.f.setTargetAtTime(950 + 500 * mood.heat + 350 * mood.burst, now, 0.2);
  const want = mood.hush > 0 ? 0.3 : live ? 0.8 : 1;
  if (Math.abs(want - duck) > 0.02) { duck += (want - duck) * Math.min(1, dt * 5); levels(); }
  if (!live) { next = 0; return mood.heat + mood.burst; }
  if (next < now) next = now + 0.05;
  while (next < now + 0.12) {
    const b = BEAT[step++ % 16], at = next - now, v = 0.1 + 0.34 * mood.heat;
    if (b === 'D') { beep(78, 0.26, 'sine', v * 1.5, 0.55, at); hiss(0.03, v * 0.6, 900, at); } else if (b === 't' && mood.heat > 0.3) { beep(390, 0.06, 'triangle', v * 0.45, 0.8, at); hiss(0.025, v * 0.7, 4200, at, 'highpass'); }
    next += 60 / (92 + 62 * mood.heat) / 4;
  }
  return mood.heat + mood.burst;
}
export const playing = () => song;
