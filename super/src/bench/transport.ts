import type { Reel } from './reel.ts';
import { TICK } from './take.ts';
import { button, choice, h, icon } from './ui.ts';

export const SPEEDS = [[0.25, '\u00bc\u00d7'], [0.5, '\u00bd\u00d7'], [1, '1\u00d7'], [2, '2\u00d7']] as const;
export interface Mark { at: number; name: string; tone?: string }

/** Play, step, scrub, speed and loop for a reel. */
export class Transport {
  readonly el: HTMLElement;
  private readonly main = button('', () => this.toggle(), { kind: 'main', title: 'Play or pause' });
  private readonly range = h('input', { type: 'range', min: '0', step: '1', 'aria-label': 'Time', id: 'scrub', oninput: () => { this.reel.playing = false; this.reel.seek(Number(this.range.value)); } });
  private readonly clock = h('output', { class: 'clock' });
  private readonly ticks = h('div', { class: 'ticks' });
  /** A phone has no room for all four speeds, so there one button walks through them. */
  private readonly cycle = button('1\u00d7', () => this.speed(SPEEDS[(SPEEDS.findIndex(([v]) => v === this.reel.speed) + 1) % SPEEDS.length][0]), { kind: 'cycle', title: 'Speed' });
  private readonly speeds = choice('', SPEEDS, 1, (v) => this.speed(v));
  private playing: boolean | null = null;
  private last = -1;
  private at = -1;

  constructor(private readonly reel: Reel, loops = true) {
    const loop = button('', () => { reel.loop = !reel.loop; loop.setAttribute('aria-pressed', String(reel.loop)); }, { glyph: 'loop', title: 'Loop' });
    loop.setAttribute('aria-pressed', String(reel.loop));
    this.el = h('div', { class: 'transport' },
      h('div', { class: 'scrub' }, this.ticks, this.range),
      h('div', { class: 'keys' },
        button('', () => { reel.seek(0); }, { glyph: 'first', title: 'To the start' }), button('', () => reel.step(-1), { glyph: 'back', title: 'One frame back (,)' }), this.main,
        button('', () => reel.step(1), { glyph: 'next', title: 'One frame on (.)' }), loops && loop, this.clock, this.speeds.el, this.cycle));
  }

  private speed(v: (typeof SPEEDS)[number][0]): void {
    this.reel.speed = v;
    this.speeds.set(v);
    this.cycle.textContent = SPEEDS.find(([o]) => o === v)![1];
  }

  toggle(): void {
    const { reel } = this;
    if (!reel.playing && reel.at >= reel.last && !reel.grow) reel.seek(0);
    reel.playing = !reel.playing;
  }

  mark(marks: readonly Mark[]): void {
    const { last } = this.reel;
    this.ticks.replaceChildren(...marks.map((m) => h('i', { style: `left:${(m.at / Math.max(1, last)) * 100}%`, title: m.name, 'data-tone': m.tone ?? '' })));
  }

  update(): void {
    const { reel } = this;
    if (reel.playing !== this.playing) {
      this.playing = reel.playing;
      this.main.innerHTML = icon(reel.playing ? 'pause' : 'play');
    }
    if (reel.last === this.last && reel.index === this.at) return;
    if (reel.last !== this.last) { this.last = reel.last; this.range.max = String(reel.last); }
    this.at = reel.index;
    this.range.value = String(reel.index);
    this.range.style.setProperty('--at', `${(reel.index / Math.max(1, reel.last)) * 100}%`);
    this.clock.textContent = `${(reel.index * TICK).toFixed(2)} s`;
    this.clock.title = `Frame ${reel.index} of ${reel.last}`;
  }

  key(code: string): boolean {
    if (code === 'Space') this.toggle();
    else if (code === 'Comma') this.reel.step(-1);
    else if (code === 'Period') this.reel.step(1);
    else return false;
    return true;
  }
}
