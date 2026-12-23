import { FILES, LOOPS, MARK, SHOTS } from './bank.ts';
import type { Loop, Shot } from './bank.ts';

export type Buffers = Record<(typeof FILES)[number], AudioBuffer>;
export const BUSES = { hits: 10, body: 8, voice: 3, others: 4, crowd: 4, heart: 3, desk: 4 } as const;
export type Bus = keyof typeof BUSES;
const LOOP_BUS = { pulse: 'music', drums: 'music', bass: 'music', lead: 'music', bed: 'stands', heat: 'stands', aura: 'power' } as const satisfies Record<Loop, string>;
const LOOP_NAMES = Object.keys(LOOPS) as Loop[];
const STEAL = 0.005;
/** Where each bus sits: blows on top, then the raider's voice and heart, then the stands, then the music. */
const TRIM = { hits: 0.8, body: 0.42, voice: 0.48, others: 0.5, crowd: 0.27, music: 0.46, heart: 0.52, desk: 0.42, power: 0.42 } as const;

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
  rate: number;
  dilated: boolean;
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
  private readonly loops = new Map<Loop, { source: AudioBufferSourceNode; level: Dial; rate: Dial }>();
  private readonly speed: Dial[] = [];
  private readonly stems: Dial[] = [];
  private pace = 1;
  readonly hits: Dial;
  readonly body: Dial;
  readonly voice: Dial;
  readonly others: Dial;
  readonly crowd: Dial;
  readonly music: Dial;
  readonly heart: Dial;
  readonly veil: Dial;
  readonly out: Dial;
  private flow = 1;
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

    const veil = ctx.createBiquadFilter();
    veil.type = 'lowpass';
    veil.Q.value = 0.4;
    veil.connect(master);
    this.veil = new Dial(veil.frequency, 18000, 0.02);

    const bus = (to: AudioNode): GainNode => { const g = ctx.createGain(); g.connect(to); return g; };
    const hits = bus(master), body = bus(master), voice = bus(master), others = bus(master), crowd = bus(veil), music = bus(veil), heart = bus(master), desk = bus(master), power = bus(master);
    this.hits = new Dial(hits.gain, 1, 0.004, TRIM.hits);
    this.body = new Dial(body.gain, 1, 0.004, TRIM.body);
    this.voice = new Dial(voice.gain, 1, 0.004, TRIM.voice);
    this.others = new Dial(others.gain, 1, 0.004, TRIM.others);
    this.crowd = new Dial(crowd.gain, 1, 0.004, TRIM.crowd);
    this.music = new Dial(music.gain, 1, 0.004, TRIM.music);
    this.heart = new Dial(heart.gain, 0, 0.004, TRIM.heart);
    desk.gain.value = TRIM.desk;
    power.gain.value = TRIM.power;
    const into: Record<Bus, AudioNode> = { hits, body, voice, others, crowd, heart, desk };
    this.slots = Object.fromEntries(Object.entries(BUSES).map(([name, count]) => [name, Array.from({ length: count }, (): Slot => {
      const gain = ctx.createGain(), pan = ctx.createStereoPanner();
      gain.gain.value = 0;
      gain.connect(pan).connect(into[name as Bus]);
      return { gain, pan, source: null, until: 0, rate: 1, dilated: false };
    })])) as Record<Bus, Slot[]>;

    const start = ctx.currentTime + 0.05, home = { music, stands: crowd, power };
    for (const name of LOOP_NAMES) {
      const [file, from, length] = LOOPS[name], source = ctx.createBufferSource(), gain = ctx.createGain(), at = from + this.shift[file];
      source.buffer = buffers[file];
      source.loop = true;
      source.loopStart = at;
      source.loopEnd = at + length;
      source.connect(gain).connect(home[LOOP_BUS[name]]);
      source.start(start, at);
      const loop = { source, level: new Dial(gain.gain, 0), rate: new Dial(source.playbackRate, 1) };
      this.loops.set(name, loop);
      if (name !== 'aura') (LOOP_BUS[name] === 'music' ? this.stems : this.speed).push(loop.rate);
    }
  }

  loop(name: Loop, level: number, ease = 0.15, at = this.ctx.currentTime): void {
    this.loops.get(name)!.level.to(level, at, ease);
  }

  /** Speeds the music up on top of the tape speed, every stem together so they stay in step. */
  tempo(rate: number): void {
    if (Math.abs(rate - this.pace) < 0.004) return;
    this.pace = rate;
    for (const d of this.stems) d.to(rate * this.flow, this.ctx.currentTime, 0.2);
  }

  loopRate(name: Loop, rate: number): void {
    this.loops.get(name)!.rate.to(rate, this.ctx.currentTime, 0.03);
  }

  /** Tape speed of everything that belongs to the world: half speed is also an octave down. */
  tape(speed: number, ease: number): void {
    if (Math.abs(speed - this.flow) < 0.004) return;
    this.flow = speed;
    const now = this.ctx.currentTime;
    for (const d of this.speed) d.to(speed, now, ease);
    for (const d of this.stems) d.to(speed * this.pace, now, ease);
    for (const bus in this.slots) for (const s of this.slots[bus as Bus]) if (s.source && s.dilated && s.until > now) {
      s.source.playbackRate.setTargetAtTime(s.rate * speed, now, ease);
      s.until = now + (s.until - now) * 2;
    }
  }

  /** Returns how long the sound will last. */
  play(name: Shot, bus: Bus, gain: number, rate = 1, pan = 0, delay = 0, dilated = false): number {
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
    const source = this.ctx.createBufferSource(), speed = dilated ? rate * this.flow : rate;
    source.buffer = this.buffers[file];
    source.playbackRate.value = speed;
    source.connect(slot.gain);
    slot.gain.gain.setValueAtTime(gain, at);
    slot.pan.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), at);
    source.start(at, from + this.shift[file], length);
    slot.source = source;
    slot.rate = rate;
    slot.dilated = dilated;
    slot.until = at + length / speed;
    this.plays++;
    return length / speed;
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
