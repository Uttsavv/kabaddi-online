import { RAID_SECONDS } from '../contract.ts';
import type { GameEvent, RaidView } from '../contract.ts';
import { ROSTER } from '../athlete/roster.ts';
import type { Loop } from '../sound/bank.ts';
import { SHOTS } from '../sound/bank.ts';
import type { Sound } from '../sound/index.ts';
import type { Bus, Mixer } from '../sound/mixer.ts';
import { layer, LAYERS } from '../sound/score.ts';
import { blankMan, blankRaid } from './blank.ts';
import type { Bench, Tab } from './tab.ts';
import { TEAM, TICK } from './take.ts';
import { EVENT_NAMES } from './theatre.ts';
import { button, h, icon, slider, toggle } from './ui.ts';
import type { Control } from './ui.ts';
import { crowdRoar, LAYER_NAMES, LOOP_NAMES, SHELVES, SILENT, takesOf, VOICES } from './voices.ts';
import type { Voice } from './voices.ts';

type Kind = GameEvent['kind'];
export const FADERS = [['breath', 'Breath left', 0.9], ['pace', 'Running', 0.4], ['danger', 'Danger', 0.1]] as const;
type Fader = (typeof FADERS)[number][0];
const BREATH = Object.keys(LAYERS) as (keyof typeof LAYERS)[];
const MOST = Math.max(...BREATH.map((n) => LAYERS[n][2]));

const block = (title: string, note: string, ...rest: (Node | null)[]): HTMLElement => h('section', { class: 'block' }, h('h2', {}, title), note ? h('p', { class: 'note' }, note) : null, ...rest);

/** Every sound of the game on its own, each layer, and the real mix driven by hand. */
export class Sounds implements Tab {
  readonly page: HTMLElement;
  private readonly next = new Map<Voice, number>();
  private readonly levels = new Map<Loop, Control<number>>();
  private readonly heard = new Map<Loop, number>(LOOP_NAMES.map((n) => [n, 0]));
  private solo: Loop | null = null;
  private readonly solos = new Map<Loop, HTMLElement>();
  private readonly mix: Record<Fader, number> = { breath: 0.9, pace: 0.4, danger: 0.1 };
  private readonly dials = new Map<Fader, Control<number>>();
  private readonly meters = new Map<keyof typeof LAYERS, HTMLElement>();
  private readonly clock = h('output', { class: 'clock' });
  private held = false;
  private draining = false;
  private running = false;
  private tickNo = 0;
  private timer = 0;
  private last = 0;
  private sound: Sound | null = null;
  private readonly said: GameEvent[] = [];
  private readonly go: HTMLButtonElement;
  private readonly drain: HTMLButtonElement;

  constructor(private readonly bench: Bench) {
    this.go = button('Play the raid', () => void this.run(!this.running), { kind: 'strong', glyph: 'play' });
    this.drain = button('Let the breath run out', () => void this.exhale(), {});
    const groups = new Map<string, HTMLElement[]>(SHELVES.map((s) => [s, []]));
    for (const [v, [name, bus, group, note]] of Object.entries(VOICES) as [Voice, (typeof VOICES)[Voice]][]) groups.get(group)!.push(this.row(name, note, takesOf(v), bus, v));
    groups.get('Crowd')!.unshift(this.row('Roar', 'A touch, a bonus, breaking free, home', crowdRoar, 'crowd', 'roar'));
    for (const [id, name, at] of FADERS) this.dials.set(id, slider(name, { min: 0, max: 1, step: 0.01 }, at, (v) => { this.mix[id] = v; if (id === 'breath') { this.stopDrain(); this.meter(); } }));
    const bars = BREATH.map((n) => { const i = h('i', {}); this.meters.set(n, i); return h('div', { class: 'gauge' }, h('span', {}, LAYER_NAMES[n][0]), i); });
    this.page = h('div', { class: 'page' }, h('div', { class: 'sheet' },
      block('A raid by ear', 'The game\'s own sound, with these numbers in place of a raid. It starts with no music. Move the breath down and the four layers come in one by one, and the chant changes with it.',
        h('div', { class: 'cols' }, h('div', {}, h('div', { class: 'pair' }, this.go, this.drain), ...[...this.dials.values()].map((d) => d.el), toggle('Held', false, (v) => { this.held = v; }).el, h('div', { class: 'meters' }, h('div', { class: 'facts' }, 'Breath left ', this.clock), ...bars)),
          h('div', { class: 'chips' }, ...(Object.keys(EVENT_NAMES) as Kind[]).filter((k) => !SILENT.has(k)).map((k) => button(EVENT_NAMES[k], () => void this.fire(k)))))),
      block('Layers', 'The four breath layers share one tempo and one key, so any of them can play together. The other two are the stands.', h('div', { class: 'layers' }, ...LOOP_NAMES.map((n) => this.layer(n))), h('div', { class: 'pair' }, button('All four breath layers', () => void this.all()), button('Silence', () => this.quiet()))),
      ...[...groups].map(([name, rows]) => block(name, name === 'Chant' ? 'One word after another on one breath, twelve takes at each of four levels.' : '', h('div', { class: 'shots' }, ...rows)))));
    this.meter();
  }

  about(): string { return this.running ? `A raid by ear at ${Math.round(this.mix.breath * 100)}% breath, danger ${this.mix.danger}` : 'Single sounds'; }

  private async mixer(): Promise<Mixer | null> {
    this.sound = await this.bench.audio();
    return this.sound?.mixer ?? null;
  }

  private meter(): void {
    const { breath } = this.mix;
    for (const [n, i] of this.meters) i.style.setProperty('--at', `${(layer(n, breath) / MOST) * 100}%`);
    this.clock.textContent = `${Math.ceil(breath * RAID_SECONDS)} s`;
  }

  private row(name: string, note: string, takes: readonly (keyof typeof SHOTS)[], bus: Bus, voice: Voice | 'roar'): HTMLElement {
    const chips = takes.length > 1 ? takes.map((t, i) => h('button', { type: 'button', 'aria-label': `${name}, take ${i + 1}`, onclick: () => void this.shot(t, bus, chips[i]) }, String(i + 1))) : [];
    const main = button('', () => {
      const i = (this.next.get(voice as Voice) ?? -1) + 1;
      this.next.set(voice as Voice, i);
      void this.shot(takes[i % takes.length], bus, chips[i % takes.length] ?? main);
    }, { glyph: 'play', title: `Play ${name}`, kind: 'round' });
    return h('div', { class: 'shot', 'data-voice': voice }, main, h('div', {}, h('b', {}, name), h('small', {}, `${note}. ${SHOTS[takes[0]][2].toFixed(2)} s`)), chips.length ? h('div', { class: `takes${takes.length > 6 ? ' many' : ''}` }, ...chips) : null);
  }

  private async shot(name: keyof typeof SHOTS, bus: Bus, el: HTMLElement): Promise<void> {
    const m = await this.mixer();
    if (!m) return;
    if (!this.running) this.flat(m);
    const long = m.play(name, bus, 1);
    el.classList.add('sounding');
    setTimeout(() => el.classList.remove('sounding'), Math.max(180, long * 1000));
  }

  /** All faders where they stand when nothing is going on. */
  private flat(m: Mixer): void {
    for (const d of [m.crowd, m.music, m.out]) d.to(1, m.ctx.currentTime, 0.02);
  }

  private layer(n: Loop): HTMLElement {
    const [name, , note] = LAYER_NAMES[n], c = slider(name, { min: 0, max: 1, step: 0.01 }, 0, (v) => { this.heard.set(n, v); void this.level(); });
    const solo = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: () => { this.solo = this.solo === n ? null : n; if (this.solo && !this.heard.get(n)) { this.heard.set(n, 0.6); c.set(0.6); } void this.level(); } }, 'Solo');
    this.levels.set(n, c);
    this.solos.set(n, solo);
    c.el.append(solo);
    return h('div', { class: 'layer' }, c.el, h('small', {}, note));
  }

  private async level(): Promise<void> {
    if (this.running) await this.run(false);
    for (const [n, b] of this.solos) b.setAttribute('aria-pressed', String(n === this.solo));
    const m = await this.mixer();
    if (!m) return;
    this.flat(m);
    this.settle(m);
  }
  private settle(m: Mixer): void { for (const [n, v] of this.heard) m.loop(n, this.solo && this.solo !== n ? 0 : v, 0.06); }

  private async all(): Promise<void> {
    this.solo = null;
    for (const n of LOOP_NAMES) { const v = LAYER_NAMES[n][1] === 'Breath' ? 0.6 : 0; this.heard.set(n, v); this.levels.get(n)!.set(v); }
    await this.level();
  }

  private quiet(): void {
    this.solo = null;
    for (const n of LOOP_NAMES) { this.heard.set(n, 0); this.levels.get(n)!.set(0); }
    void this.run(false);
    for (const b of this.solos.values()) b.setAttribute('aria-pressed', 'false');
    const m = this.sound?.mixer;
    if (!m) return;
    for (const n of LOOP_NAMES) m.loop(n, 0, 0.04);
    for (const b of ['hits', 'body', 'voice', 'others', 'crowd', 'desk'] as const) m.hush(b, 0.02);
  }

  private async exhale(): Promise<void> {
    if (this.draining) { this.stopDrain(); return; }
    await this.run(true);
    if (!this.running) return;
    this.draining = true;
    this.drain.querySelector('span')!.textContent = 'Hold the breath here';
    if (this.mix.breath < 0.02) { this.mix.breath = 1; this.dials.get('breath')!.set(1); }
  }

  private stopDrain(): void {
    this.draining = false;
    this.drain.querySelector('span')!.textContent = 'Let the breath run out';
  }

  private async run(on: boolean): Promise<void> {
    if (on === this.running) return;
    const m = await this.mixer();
    if (!m || on === this.running) return;
    this.running = on;
    this.go.innerHTML = `${icon(on ? 'pause' : 'play')}<span>${on ? 'Stop' : 'Play the raid'}</span>`;
    clearInterval(this.timer);
    if (on) {
      this.last = performance.now();
      this.timer = window.setInterval(() => this.beatOn(), 1000 / 60);
      return;
    }
    this.stopDrain();
    this.sound!.update(this.view('over'), [], TICK);
    this.settle(m);
    if (this.mix.breath) m.hush('voice');
  }

  private beatOn(): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), { mix } = this;
    this.last = now;
    if (this.draining) {
      mix.breath = Math.max(0, mix.breath - dt / RAID_SECONDS);
      this.dials.get('breath')!.set(mix.breath);
      this.meter();
      if (!mix.breath) { this.said.push(this.event('raidEnd', { result: 'breathless', points: 1, side: 1 })); this.sound!.update(this.view('raid'), this.said.splice(0), dt); void this.run(false); return; }
    }
    this.sound!.update(this.view('raid'), this.said.splice(0), dt);
  }

  private event(kind: Kind, over: object = {}): GameEvent {
    const actor = ['telegraph', 'tackleMiss', 'grab', 'land'].includes(kind) ? TEAM + 1 : 0;
    return { kind, actor, target: actor ? 0 : TEAM + 1, x: 4, y: 1, z: 0.6, dirX: 1, dirZ: 0, limb: 'handR', power: 0.5, combo: 1, tackle: 'waist', holders: 2, force: 0.9, play: 'bait', result: 'escape', points: 2, side: 0, superRaid: false, superTackle: false, ...over } as unknown as GameEvent;
  }

  private async fire(kind: Kind): Promise<void> {
    const m = await this.mixer();
    if (!m) return;
    this.said.push(this.event(kind));
    if (this.running) return;
    this.flat(m);
    this.sound!.update(this.view('over'), this.said.splice(0), TICK);
    this.settle(m);
  }

  /** He raids, except that a play is only heard by the side that calls it. */
  private view(phase: RaidView['phase']): RaidView {
    const { pace, danger, breath } = this.mix, live = phase === 'raid';
    return blankRaid(ROSTER.map((_, id) => {
      const me = id === 0, on = me || id >= TEAM;
      return blankMan(id, { raider: me, human: me, onMat: on, x: me ? 3.6 : 5 + (id % 3), z: me ? 0 : (id - 10) * 1.3, vx: live ? pace * (me ? 5 : 2.4) : 0, act: me && this.held ? 'struggle' : 'move', actTime: 1 });
    }), { tick: this.tickNo++, time: this.tickNo * TICK, phase, breath, danger, me: this.said.some((e) => e.kind === 'play') ? TEAM : 0 });
  }

  leave(): void { this.quiet(); }
}
