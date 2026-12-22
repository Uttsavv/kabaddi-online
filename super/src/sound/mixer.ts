import { FILES, LOOPS, MARK, SHOTS } from './bank.ts';
import type { Loop, Shot } from './bank.ts';

export type Buffers = Record<(typeof FILES)[number], AudioBuffer>;
export const BUSES = { hits: 8, body: 8, voice: 3, others: 4, crowd: 4, desk: 2, music: 1 } as const;
export type Bus = keyof typeof BUSES;
const LOOP_BUS = { raid: 'music', bed: 'crowd', heat: 'crowd' } as const satisfies Record<Loop, Bus>;
const LOOP_NAMES = Object.keys(LOOPS) as Loop[];
const STEAL = 0.005;
const CLOSED = 1400, OPEN = 19000;
/** Where each bus sits: blows on top, then the raider's voice and shoes, then the music, then the stands. */
const TRIM = { hits: 0.62, body: 0.52, voice: 0.62, others: 0.4, crowd: 0.33, music: 0.62, desk: 0.3 } as const;

/** An audio parameter that is only touched when its target really moves. */
class Dial {
  private readonly param: AudioParam;
  private readonly slack: number;
  private readonly trim: number;
  private target: number;
  constructor(param: AudioParam, value: number, slack = 0.004, trim = 1) {
    this.param = param;
    this.slack = slack;
    this.trim = trim;
    this.target = value;
    param.value = value * trim;
  }
  to(value: number, at: number, ease: number): void {
    if (Math.abs(value - this.target) <= this.slack * Math.max(1, Math.abs(value)) && (value !== 0 || this.target === 0)) return;
    this.target = value;
    this.param.setTargetAtTime(value * this.trim, at, ease);
  }
}

interface Slot {
  gain: GainNode;
  pan: StereoPannerNode;
  source: AudioBufferSourceNode | null;
  until: number;
}

/** How far this browser's decoder shifted a file, read from the click at its head. */
export function shiftOf(buffer: AudioBuffer): number {
  const x = buffer.getChannelData(0), end = Math.min(x.length, Math.round(0.14 * buffer.sampleRate));
  let top = 0;
  for (let i = 0; i < end; i++) top = Math.max(top, Math.abs(x[i]));
  if (top < 0.05) return 0;
  let first = 0;
  while (Math.abs(x[first]) < top * 0.4) first++;
  return first / buffer.sampleRate - MARK;
}

export class Mixer {
  readonly ctx: BaseAudioContext;
  private readonly buffers: Buffers;
  private readonly shift: Record<string, number> = {};
  private readonly slots: Record<Bus, Slot[]>;
  private readonly loops = new Map<Loop, { gain: GainNode; level: Dial; source: AudioBufferSourceNode }>();
  private readonly tone: Dial;
  readonly crowd: Dial;
  readonly music: Dial;
  readonly out: Dial;
  plays = 0;

  constructor(ctx: BaseAudioContext, buffers: Buffers) {
    this.ctx = ctx;
    this.buffers = buffers;
    for (const f of FILES) this.shift[f] = shiftOf(buffers[f]);

    const out = ctx.createGain(), clip = ctx.createWaveShaper(), limiter = ctx.createDynamicsCompressor(), master = ctx.createGain(), low = ctx.createBiquadFilter(), shelf = ctx.createBiquadFilter();
    limiter.threshold.value = -7;
    limiter.ratio.value = 20;
    limiter.knee.value = 3;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.09;
    low.type = 'highpass';
    low.frequency.value = 36;
    shelf.type = 'lowshelf';
    shelf.frequency.value = 130;
    shelf.gain.value = -5;
    clip.curve = softClip();
    master.connect(low).connect(shelf).connect(limiter).connect(clip).connect(out).connect(ctx.destination);
    this.out = new Dial(out.gain, 1);

    const bus = (name: keyof typeof TRIM): GainNode => { const g = ctx.createGain(); g.gain.value = TRIM[name]; g.connect(master); return g; };
    const into = Object.fromEntries((Object.keys(TRIM) as (keyof typeof TRIM)[]).map((n) => [n, bus(n)])) as Record<keyof typeof TRIM, GainNode>;
    this.crowd = new Dial(into.crowd.gain, 1, 0.004, TRIM.crowd);
    this.music = new Dial(into.music.gain, 1, 0.004, TRIM.music);
    this.slots = Object.fromEntries(Object.entries(BUSES).map(([name, count]) => [name, Array.from({ length: count }, (): Slot => {
      const gain = ctx.createGain(), pan = ctx.createStereoPanner();
      gain.gain.value = 0;
      gain.connect(pan).connect(into[name as Bus]);
      return { gain, pan, source: null, until: 0 };
    })])) as Record<Bus, Slot[]>;

    const veil = ctx.createBiquadFilter();
    veil.type = 'lowpass';
    veil.Q.value = 0.5;
    veil.connect(into.music);
    this.tone = new Dial(veil.frequency, OPEN, 0.02);
    for (const name of LOOP_NAMES) {
      const gain = ctx.createGain();
      gain.connect(name === 'raid' ? veil : into[LOOP_BUS[name]]);
      this.loops.set(name, { gain, level: new Dial(gain.gain, 0), source: this.spin(name, gain) });
    }
  }

  private spin(name: Loop, into: GainNode): AudioBufferSourceNode {
    const [file, from, length] = LOOPS[name], source = this.ctx.createBufferSource(), at = from + this.shift[file];
    source.buffer = this.buffers[file];
    source.loop = true;
    source.loopStart = at;
    source.loopEnd = at + length;
    source.connect(into);
    source.start(this.ctx.currentTime + 0.02, at);
    return source;
  }

  /** Starts the raid's music from its first bar. */
  rewind(): void {
    const raid = this.loops.get('raid')!;
    raid.source.stop(this.ctx.currentTime + 0.02);
    raid.source = this.spin('raid', raid.gain);
  }

  /** How fast the raid's music runs, and how much of its top end is let through, 0 to 1. */
  press(rate: number, open: number): void {
    const now = this.ctx.currentTime;
    this.loops.get('raid')!.source.playbackRate.setTargetAtTime(rate, now, 0.4);
    this.tone.to(CLOSED * (OPEN / CLOSED) ** open, now, 0.2);
  }

  loop(name: Loop, level: number, ease = 0.15): void {
    this.loops.get(name)!.level.to(level, this.ctx.currentTime, ease);
  }

  /** Returns how long the sound will last. */
  play(name: Shot, bus: Bus, gain: number, rate = 1, pan = 0, delay = 0): number {
    const [file, from, length] = SHOTS[name], now = this.ctx.currentTime, pool = this.slots[bus];
    let slot = pool[0];
    for (const s of pool) if (s.until < slot.until) slot = s;
    let at = now + delay;
    if (slot.source && slot.until > at) {
      slot.gain.gain.cancelScheduledValues(now);
      slot.gain.gain.setTargetAtTime(0, now, STEAL / 4);
      slot.source.stop(at + STEAL);
      at += STEAL;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffers[file];
    source.playbackRate.value = rate;
    source.connect(slot.gain);
    slot.gain.gain.setValueAtTime(gain, at);
    slot.pan.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), at);
    source.start(at, from + this.shift[file], length);
    slot.source = source;
    slot.until = at + length / rate;
    this.plays++;
    return length / rate;
  }

  hush(bus: Bus, ease = 0.02): void {
    const now = this.ctx.currentTime;
    for (const s of this.slots[bus]) if (s.source && s.until > now) {
      s.gain.gain.cancelScheduledValues(now);
      s.gain.gain.setTargetAtTime(0, now, ease);
      s.source.stop(now + ease * 6);
      s.until = now + ease * 6;
    }
  }
}

/** Straight up to 0.7, then bends so nothing can pass 0.98. */
function softClip(): Float32Array<ArrayBuffer> {
  const n = 2049, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    c[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
  }
  return c;
}
