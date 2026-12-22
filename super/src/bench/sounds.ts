import type { GameEvent, RaidView } from '../contract.ts';
import { ROSTER } from '../athlete/roster.ts';
import type { Loop } from '../sound/bank.ts';
import { SHOTS } from '../sound/bank.ts';
import type { Sound } from '../sound/index.ts';
import type { Bus, Mixer } from '../sound/mixer.ts';
import type { Bench, Tab } from './tab.ts';
import { sideOf, TEAM, TICK } from './take.ts';
import { EVENT_NAMES } from './theatre.ts';
import { button, h, icon, slider, toggle } from './ui.ts';
import type { Control } from './ui.ts';
import { crowdRoar, LAYER_NAMES, LOOP_NAMES, takesOf, VOICES } from './voices.ts';
import type { Voice } from './voices.ts';

type Kind = GameEvent['kind'];
const LETTERS = 'abcdefghijkl';
const HOME = 5.2;
export const MIX = [['depth', 'Depth in their half', 0.4], ['danger', 'Danger', 0.1], ['breath', 'Breath left', 0.8], ['charge', 'Charge', 0]] as const;
type Fader = (typeof MIX)[number][0];

const block = (title: string, note: string, ...rest: (Node | null)[]): HTMLElement => h('section', { class: 'block' }, h('h2', {}, title), note ? h('p', { class: 'note' }, note) : null, ...rest);

/** Every sound of the game on its own, each layer of the music, and the real mix driven by hand. */
export class Sounds implements Tab {
  readonly page: HTMLElement;
  private readonly next = new Map<Voice, number>();
  private readonly levels = new Map<Loop, Control<number>>();
  private readonly heard = new Map<Loop, number>(LOOP_NAMES.map((n) => [n, 0]));
  private solo: Loop | null = null;
  private readonly solos = new Map<Loop, HTMLElement>();
  private readonly mix: Record<Fader, number> = { depth: 0.4, danger: 0.1, breath: 0.8, charge: 0 };
  private touched = false;
  private awake = false;
  private running = false;
  private beating = 0;
  private beat = 0;
  private phase = 0;
  private tickNo = 0;
  private timer = 0;
  private last = 0;
  private sound: Sound | null = null;
  private readonly said: GameEvent[] = [];
  private readonly go: HTMLButtonElement;
  private readonly pump = button('Start the heart', () => void this.pulse(), {});

  constructor(private readonly bench: Bench) {
    this.go = button('Play the mix', () => void this.run(!this.running), { kind: 'strong', glyph: 'play' });
    const groups = new Map<string, HTMLElement[]>();
    for (const [v, [name, bus, group, note]] of Object.entries(VOICES) as [Voice, (typeof VOICES)[Voice]][]) groups.set(group, [...(groups.get(group) ?? []), this.row(name, note, takesOf(v), bus, v)]);
    groups.get('Crowd')!.unshift(this.row('Roar', 'Touches, bursts, awakenings', crowdRoar, 'crowd', 'roar'));
    const faders = MIX.map(([id, name, at]) => slider(name, { min: 0, max: 1, step: 0.01 }, at, (v) => { this.mix[id] = v; }).el);
    this.page = h('div', { class: 'page' }, h('div', { class: 'sheet' },
      block('The mix in a raid', 'The game\'s own sound director, with these numbers in place of a raid. Turn up danger to hear the heart take over.', h('div', { class: 'cols' }, h('div', {}, this.go, ...faders, toggle('Has touched somebody', false, (v) => { this.touched = v; }).el, toggle('Awakened', false, (v) => { this.awake = v; }).el),
        h('div', { class: 'chips' }, ...(Object.keys(EVENT_NAMES) as Kind[]).map((k) => button(EVENT_NAMES[k], () => void this.fire(k)))))),
      block('Music and crowd layers', 'Each layer loops in step with the others.', h('div', { class: 'layers' }, ...LOOP_NAMES.map((n) => this.layer(n))), h('div', { class: 'pair' }, button('All music', () => void this.all()), button('Silence', () => this.quiet()))),
      ...[...groups].map(([name, rows]) => block(name, '', name === 'Heartbeat' ? h('div', { class: 'heart' }, this.pump, slider('Rate', { min: 40, max: 180, step: 1, unit: ' bpm' }, 80, (v) => { this.rate = v; }).el) : null, h('div', { class: 'shots' }, ...rows)))));
  }
  private rate = 80;

  about(): string { return this.running ? `Mix at depth ${this.mix.depth}, danger ${this.mix.danger}, breath ${this.mix.breath}` : 'Single sounds'; }

  private async mixer(): Promise<Mixer | null> {
    this.sound = await this.bench.audio();
    return this.sound?.mixer ?? null;
  }

  private row(name: string, note: string, takes: readonly (keyof typeof SHOTS)[], bus: Bus, voice: Voice): HTMLElement {
    const chips = takes.length > 1 ? takes.map((t, i) => h('button', { type: 'button', 'aria-label': `${name}, take ${i + 1}`, onclick: () => void this.shot(t, bus, chips[i]) }, String(i + 1))) : [];
    const main = button('', () => {
      const i = (this.next.get(voice) ?? -1) + 1;
      this.next.set(voice, i);
      void this.shot(takes[i % takes.length], bus, chips[i % takes.length] ?? main);
    }, { glyph: 'play', title: `Play ${name}`, kind: 'round' });
    return h('div', { class: 'shot', 'data-voice': voice }, main, h('div', {}, h('b', {}, name), h('small', {}, [note, `${SHOTS[takes[0]][2].toFixed(2)} s`].filter(Boolean).join('. '))), chips.length ? h('div', { class: `takes${takes.length > LETTERS.length / 2 ? ' many' : ''}` }, ...chips) : null);
  }

  private async shot(name: keyof typeof SHOTS, bus: Bus, el: HTMLElement): Promise<void> {
    const m = await this.mixer();
    if (!m) return;
    if (!this.running) { this.flat(m); if (bus === 'heart') m.heart.to(1.15, m.ctx.currentTime, 0.001); }
    const long = m.play(name, bus, 1);
    el.classList.add('sounding');
    setTimeout(() => el.classList.remove('sounding'), Math.max(180, long * 1000));
  }

  /** All faders where they stand when nothing is going on. */
  private flat(m: Mixer): void {
    const now = m.ctx.currentTime;
    for (const d of [m.hits, m.body, m.voice, m.others, m.crowd, m.music, m.out]) d.to(1, now, 0.02);
    m.veil.to(18000, now, 0.02);
    m.tape(1, 0.02);
  }

  private layer(n: Loop): HTMLElement {
    const [name, group, note] = LAYER_NAMES[n], c = slider(name, { min: 0, max: 1, step: 0.01 }, 0, (v) => { this.heard.set(n, v); void this.level(); });
    const solo = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: () => { this.solo = this.solo === n ? null : n; if (this.solo && !this.heard.get(n)) { this.heard.set(n, 0.6); c.set(0.6); } void this.level(); } }, 'Solo');
    this.levels.set(n, c);
    this.solos.set(n, solo);
    c.el.append(solo);
    return h('div', { class: 'layer' }, c.el, h('small', {}, `${group}. ${note}`));
  }

  private async level(): Promise<void> {
    if (this.running) await this.run(false);
    for (const [n, b] of this.solos) b.setAttribute('aria-pressed', String(n === this.solo));
    const m = await this.mixer();
    if (!m) return;
    this.flat(m);
    for (const [n, v] of this.heard) m.loop(n, this.solo && this.solo !== n ? 0 : v, 0.06);
  }

  private async all(): Promise<void> {
    this.solo = null;
    for (const n of LOOP_NAMES) { const v = LAYER_NAMES[n][1] === 'Music' ? 0.6 : 0; this.heard.set(n, v); this.levels.get(n)!.set(v); }
    await this.level();
  }

  private quiet(): void {
    this.solo = null;
    for (const n of LOOP_NAMES) { this.heard.set(n, 0); this.levels.get(n)!.set(0); }
    void this.run(false);
    this.stopHeart();
    for (const b of this.solos.values()) b.setAttribute('aria-pressed', 'false');
    const m = this.sound?.mixer;
    if (!m) return;
    for (const n of LOOP_NAMES) m.loop(n, 0, 0.04);
    for (const b of ['hits', 'body', 'voice', 'others', 'crowd', 'heart', 'desk'] as const) m.hush(b, 0.02);
  }

  private stopHeart(): void {
    clearInterval(this.beating);
    this.beating = 0;
    this.pump.querySelector('span')!.textContent = 'Start the heart';
  }

  private async pulse(): Promise<void> {
    if (this.beating) { this.stopHeart(); return; }
    const m = await this.mixer();
    if (!m || this.beating) return;
    this.flat(m);
    m.heart.to(1.15, m.ctx.currentTime, 0.01);
    this.beat = 0.99;
    this.beating = window.setInterval(() => {
      const was = this.beat, now = (was + (0.02 * this.rate) / 60) % 1;
      if (now < was) m.play('lub', 'heart', 1);
      if (now >= 0.24 && (was < 0.24 || was > now)) m.play('dub', 'heart', 0.72);
      this.beat = now;
    }, 20);
    this.pump.querySelector('span')!.textContent = 'Stop the heart';
  }

  private async run(on: boolean): Promise<void> {
    if (on === this.running) return;
    const m = await this.mixer();
    if (!m) return;
    this.running = on;
    this.go.innerHTML = `${icon(on ? 'pause' : 'play')}<span>${on ? 'Stop the mix' : 'Play the mix'}</span>`;
    clearInterval(this.timer);
    if (on) {
      this.last = performance.now();
      this.timer = window.setInterval(() => this.beatOn(), 1000 / 60);
      return;
    }
    this.sound!.update(this.view('over'), [], 0, TICK);
    for (const n of LOOP_NAMES) m.loop(n, this.heard.get(n)!, 0.05);
    m.heart.to(0, m.ctx.currentTime, 0.05);
    m.hush('voice');
  }

  private beatOn(): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.phase = (this.phase + dt * (1.1 + 1.5 * this.mix.danger)) % 1;
    this.sound!.update(this.view('raid'), this.said.splice(0), this.phase, dt);
  }

  private async fire(kind: Kind): Promise<void> {
    const m = await this.mixer();
    if (!m) return;
    const { x, z } = this.view('raid').players[0], actor = ['telegraph', 'tackleMiss', 'grab', 'land'].includes(kind) ? TEAM + 1 : 0;
    const e = { kind, actor, target: actor ? 0 : TEAM + 1, x: x + 0.6, y: 1, z: z + 0.4, dirX: 1, dirZ: 0, limb: 'handR', power: 0.9, combo: this.touched ? 3 : 1, tackle: 'waist', holders: 2, force: 0.9, result: 'escape', points: 2, side: 0, superRaid: false, superTackle: false } as unknown as GameEvent;
    if (this.running) this.said.push(e);
    else { this.flat(m); (this.sound!.score!.on[kind] as (e: GameEvent, v: RaidView) => void)(e, this.view('raid')); }
  }

  private view(phase: RaidView['phase']): RaidView {
    const { depth, danger, breath, charge } = this.mix, x = depth * HOME;
    return {
      tick: this.tickNo++, time: this.tickNo * TICK, flow: 1, phase, raidingSide: 0, breath, meter: 0, danger, threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false, tags: this.touched ? 1 : 0, chain: 0, struggle: 0, score: [0, 0],
      players: ROSTER.map((_, id) => ({
        id, side: sideOf(id), slot: id % TEAM, raider: id === 0, human: false, onMat: id === 0 || id >= TEAM, x: id === 0 ? x : x + 1.5 + (id % 3), y: 0, z: id === 0 ? 0 : (id - 10) * 1.1, vx: id === 0 ? 3 : 1, vz: 0, yaw: 0, act: id === 0 && charge > 0 ? 'charge' : 'move', actTime: 1, actSpan: 0, actHit: 0,
        dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', charge: id === 0 ? charge : 0, aura: 0, awake: id === 0 && this.awake, intent: 0, stamina: 1,
      })),
    };
  }

  leave(): void { this.quiet(); }
}
