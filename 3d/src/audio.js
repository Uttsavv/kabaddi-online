// Synthesised arena sound: crowd bed that swells with the action, whistle,
// slaps for touches and thuds for tackles. No audio files to download.
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.musicVol = 0.55; this.crowdMul = 1; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(c.destination);
    // noise buffer
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { // pinkish noise
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    this.noise = buf;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    this.crowdGain = c.createGain(); this.crowdGain.gain.value = 0.12;
    src.connect(bp); bp.connect(this.crowdGain); this.crowdGain.connect(this.master); src.start();
    this.crowdFilter = bp;
    // music bus with a low-pass that closes during slow motion
    this.musicLP = c.createBiquadFilter(); this.musicLP.type = 'lowpass'; this.musicLP.frequency.value = 18000;
    this.musicGain = c.createGain(); this.musicGain.gain.value = this.musicVol;
    this.musicLP.connect(this.musicGain); this.musicGain.connect(this.master);
    this.intensity = 0.2; this.beat = 0; this.nextT = c.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }
  setMusic(v) { this.musicVol = v; if (this.musicGain) this.musicGain.gain.value = v; }
  setCrowdVol(v) { this.crowdMul = v; }
  setIntensity(v) { this.intensity = v; }
  setSlow(on) {
    if (!this.ctx) return;
    this.musicLP.frequency.setTargetAtTime(on ? 500 : 18000, this.ctx.currentTime, on ? 0.04 : 0.2);
  }
  // 16th-note sequencer: dhol-style toms, kick, claps, hats and a bass line;
  // tempo and density climb with the intensity of the raid.
  schedule() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const I = this.intensity;
    const bpm = 96 + I * 50, sixteenth = 60 / bpm / 4;
    while (this.nextT < c.currentTime + 0.12) {
      const b = this.beat % 16, t = this.nextT;
      const kickPat = I > 0.7 ? [0, 3, 6, 8, 10, 14] : [0, 6, 8, 14];
      if (kickPat.includes(b)) this.drum(t, 110, 42, 0.32, 0.9);
      if (I > 0.15 && (b === 4 || b === 12)) this.clap(t, 0.35 + I * 0.2);
      if (I > 0.35 && b % 2 === 0) this.hat(t, 0.07 + I * 0.05);
      if (I > 0.6 && b % 2 === 1) this.hat(t, 0.05);
      // dhol: syncopated tom figure
      const dhol = [0, 3, 7, 10, 11, 13];
      if (I > 0.25 && dhol.includes(b)) this.drum(t, b % 2 ? 210 : 150, b % 2 ? 160 : 100, 0.14, 0.35 + I * 0.25);
      if (I > 0.8 && b % 4 === 2) this.drum(t, 300, 220, 0.08, 0.3);
      const bass = [0, 0, 7, 0, 5, 0, 3, 0];
      if (b % 2 === 0 && I > 0.1) this.bass(t, 55 * Math.pow(2, bass[(this.beat >> 1) % 8] / 12), sixteenth * 1.8, 0.16 + I * 0.08);
      this.nextT += sixteenth; this.beat++;
    }
  }
  drum(t, f0, f1, dur, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.musicLP); o.start(t); o.stop(t + dur + 0.02);
  }
  noiseHit(t, type, freq, dur, vol) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.musicLP); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  clap(t, v) { this.noiseHit(t, 'bandpass', 1400, 0.12, v); }
  hat(t, v) { this.noiseHit(t, 'highpass', 7000, 0.04, v); }
  bass(t, f, dur, v) {
    const c = this.ctx, o = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 220 + this.intensity * 400;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(this.musicLP); o.start(t); o.stop(t + dur + 0.02);
  }
  stinger() { // big hit for impact frames
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.drum(t, 90, 30, 0.6, 1.0); this.noiseHit(t, 'lowpass', 2500, 0.5, 0.5);
    this.tone(880, 220, 0.5, 0.12, 'sawtooth');
  }
  whoosh() { this.burst(1800, 0.7, 0.35, 0.35); }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.8; }
  crowd(level) { // 0..1
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.crowdGain.gain.setTargetAtTime((0.08 + level * 0.32) * this.crowdMul, t, 0.25);
    this.crowdFilter.frequency.setTargetAtTime(700 + level * 900, t, 0.3);
  }
  burst(freq, q, dur, vol, type = 'bandpass') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  tone(f0, f1, dur, vol, type = 'sine') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  whistle(long = false) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, d = long ? 0.9 : 0.35;
    const o = c.createOscillator(); o.frequency.value = 2900;
    const lfo = c.createOscillator(); lfo.frequency.value = 38; const lg = c.createGain(); lg.gain.value = 120;
    lfo.connect(lg); lg.connect(o.frequency);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.setValueAtTime(0.12, t + d - 0.05); g.gain.linearRampToValueAtTime(0, t + d);
    o.connect(g); g.connect(this.master); o.start(t); lfo.start(t); o.stop(t + d); lfo.stop(t + d);
  }
  slap() { this.burst(2400, 1.2, 0.09, 0.5, 'highpass'); }
  thud() { this.burst(160, 0.8, 0.28, 0.9, 'lowpass'); this.tone(110, 50, 0.22, 0.35); }
  roar() { this.burst(1100, 0.4, 1.6, 0.35); }
  buzz() { this.tone(220, 200, 0.5, 0.18, 'square'); }
  tick() { this.tone(1500, 1500, 0.04, 0.06, 'square'); }
}
