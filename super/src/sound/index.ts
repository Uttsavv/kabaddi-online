import { headingOf } from '../contract.ts';
import type { GameEvent, RaidView } from '../contract.ts';
import { FILES } from './bank.ts';
import type { Shot } from './bank.ts';
import { Mixer } from './mixer.ts';
import type { Buffers } from './mixer.ts';
import { Score } from './score.ts';

declare global { interface Navigator { audioSession?: { type: string } } }

/** 0.1 s of silence. Older iPhones only let Web Audio past the ring switch while a media element plays. */
const HUSH = `data:audio/wav;base64,${btoa(`RIFF${String.fromCharCode(68, 3, 0, 0)}WAVEfmt ${String.fromCharCode(16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 64, 31, 0, 0, 1, 0, 8, 0)}data${String.fromCharCode(32, 3, 0, 0)}${'\x80'.repeat(800)}`)}`;

const PRAISE = ['praise0', 'praise1', 'praise2', 'praise3', 'praise4'] as const satisfies readonly Shot[];

export async function decodeAll(baseUrl: string): Promise<Buffers> {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`, bench = new OfflineAudioContext(1, 1, 48000);
  const loaded = await Promise.all(FILES.map(async (f) => {
    const r = await fetch(`${base}${f}.mp3`);
    if (!r.ok) throw new Error(`${f}.mp3: ${r.status}`);
    return [f, await bench.decodeAudioData(await r.arrayBuffer())] as const;
  }));
  return Object.fromEntries(loaded) as Buffers;
}

export class Sound {
  /** 0 to 1, as the player set them. */
  volume = 1;
  music = 1;
  private buffers: Buffers | null = null;
  private ctx: AudioContext | null = null;
  private element: HTMLAudioElement | null = null;
  mixer: Mixer | null = null;
  score: Score | null = null;

  async load(baseUrl: string): Promise<void> {
    try {
      this.buffers = await decodeAll(baseUrl);
    } catch (error) {
      console.error('Playing without sound:', error);
    }
  }

  /** Browsers only allow sound after a touch, so call this from one. */
  wake(): void {
    if (!this.buffers) return;
    if (!this.ctx) {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      else {
        this.element = new Audio(HUSH);
        this.element.loop = true;
      }
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.attach(this.ctx);
      const again = (): void => { if (!document.hidden && this.ctx?.state !== 'running') this.resume(); };
      for (const type of ['pointerdown', 'touchend', 'keydown']) addEventListener(type, again, { capture: true, passive: true });
      document.addEventListener('visibilitychange', again);
    }
    this.resume();
  }

  /** The offline renders in tools and tests bring their own context. */
  attach(ctx: BaseAudioContext, buffers = this.buffers!): void {
    this.mixer = new Mixer(ctx, buffers);
    this.score = new Score(this.mixer);
  }

  private resume(): void {
    void this.ctx?.resume().catch(() => {});
    void this.element?.play().catch(() => {});
  }

  sleep(): void {
    void this.ctx?.suspend().catch(() => {});
    this.element?.pause();
  }

  /** `yaw` is where the camera looks, so a threat on the left is heard on the left. */
  update(raid: RaidView, events: readonly GameEvent[], realDt: number, yaw = headingOf(raid) < 0 ? Math.PI : 0): void {
    if (!this.mixer || !this.score || (this.ctx && this.ctx.state !== 'running')) return;
    const now = this.mixer.ctx.currentTime;
    this.mixer.out.to(this.volume ** 1.6, now, 0.03);
    this.mixer.music.to(this.music ** 1.6, now, 0.03);
    this.score.update(raid, events, realDt, yaw);
  }

  /** `tier` counts from 0, the most common kind of move. */
  praise(tier: number): void {
    this.mixer?.play(PRAISE[tier]!, 'desk', 0.5 + 0.12 * tier);
  }

  tap(): void {
    this.mixer?.play('tick', 'desk', 0.6);
  }
}
