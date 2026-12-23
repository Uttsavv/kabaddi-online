import type { GameEvent, Input } from '../contract.ts';
import { ROSTER } from '../athlete/roster.ts';
import { Controls } from '../game/input.ts';
import { Choreographer } from '../motion/index.ts';
import { loadSim, Raid } from '../sim/index.ts';
import type { Difficulty, SimModule, SimPlayer, SimView, Skill } from '../sim/index.ts';
import { KNOBS, Tuning } from './knobs.ts';
import { TINT } from './marks.ts';
import { Reel } from './reel.ts';
import type { Bench, Tab } from './tab.ts';
import { readActors, TEAM, TICK } from './take.ts';
import type { Frame } from './take.ts';
import { Lensman, EVENT_NAMES, eventTone } from './theatre.ts';
import { Transport } from './transport.ts';
import type { Mark } from './transport.ts';
import { button, choice, closed, copy, h, section, select, slider, store, toast, toggle } from './ui.ts';
import type { Control } from './ui.ts';
import type { World } from './world.ts';

const REST: Input = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
/** 45 seconds. Longer than a breath, and about 60 MB of poses. */
const MOST = 2700;
/** Ticks of the past the choreographer is walked through before a recording is taken over. */
const WARM = 90;
export const DRIVERS = [['expert', 'Expert'], ['competent', 'Average'], ['basher', 'Reckless'], ['idle', 'Stands still'], ['me', 'You']] as const;
type Driver = Skill | 'me';
export const LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']] as const;
export const LAYERS = [['reach', 'Reach of the raider'], ['threat', 'Threat from behind'], ['danger', 'Tackles on their way'], ['targets', 'Who aims at whom'], ['names', 'What everyone does'], ['bones', 'Skeletons']] as const;
type Layer = (typeof LAYERS)[number][0];

const copyView = (v: SimView): SimView => ({ ...v, score: [...v.score], meters: [...v.meters], players: v.players.map((p) => ({ ...p })) });

/** A real raid that can be stopped, stepped, wound back and taken over at any tick. */
export class RaidLab implements Tab {
  readonly side: HTMLElement;
  readonly foot: HTMLElement;
  readonly over: HTMLElement;
  private readonly reel = new Reel();
  private readonly transport = new Transport(this.reel, false);
  private readonly lens = new Lensman('game');
  private readonly read = h('div', { class: 'plate gauges' });
  private readonly pace = h('div', { class: 'pace' });
  private readonly tags = Array.from({ length: TEAM * 2 }, () => h('b', { class: 'pin small' }));
  private readonly log = h('div', { class: 'log' });
  private readonly field = h('div', { id: 'field', hidden: true });
  private readonly pads = h('div', { class: 'pads', hidden: true },
    h('div', { id: 'stick' }, h('i', { id: 'knob' })), h('div', { id: 'awaken', class: 'pad' }, h('span', {}, 'Awaken')), h('div', { id: 'evade', class: 'pad' }, h('span', {}, 'Evade')), h('div', { id: 'attack', class: 'pad' }, h('span', {}, 'Attack')));
  private readonly quit = button('Stop', () => this.release(), { kind: 'strong', glyph: 'pause' });
  private readonly seedBox = h('input', { type: 'number', min: '1', max: '999999', step: '1', id: 'seed', 'aria-label': 'Seed', onchange: () => { this.seed = Math.max(1, Math.min(999999, Math.round(Number(this.seedBox.value)) || 1)); this.start(); } });
  private readonly drivers: Control<Driver>;
  private readonly knobBox = h('div', {});
  private readonly changed = h('pre', { class: 'changes', tabindex: '0' });
  private readonly layers = new Map<Layer, boolean>(LAYERS.map(([id]) => [id, id === 'reach' || id === 'danger']));
  private world: World | null = null;
  private sim: SimModule | null = null;
  private tuning: Tuning | null = null;
  private raid: Raid | null = null;
  private troupe: Choreographer | null = null;
  private controls: Controls | null = null;
  private saves: Uint8Array[] = [];
  private marks: (Mark & { event: GameEvent })[] = [];
  private seed = store.get('seed', 7);
  private level: Difficulty = store.get<Difficulty>('level', 'normal');
  private driver: Driver = 'expert';
  private defenders = 7;
  private live = false;
  private ended = 0;
  private cost = { sim: 0, pose: 0, draw: 0, frame: 16.7 };
  private last = 0;
  private told = -1;

  constructor(private readonly bench: Bench) {
    this.foot = this.transport.el;
    this.drivers = select<Driver>('Raider', DRIVERS, this.driver, (v) => { this.driver = v; this.start(); });
    this.side = h('div', {},
      section('Raid', h('div', { class: 'row' }, h('span', { class: 'label' }, 'Seed'), this.seedBox, button('', () => this.reseed(this.seed + 1), { glyph: 'next', title: 'Next seed' }), button('', () => this.reseed(1 + Math.floor(Math.random() * 999999)), { glyph: 'dice', title: 'Random seed' })),
        this.drivers.el, choice('Difficulty', LEVELS, this.level, (v) => { this.level = v; store.set('level', v); this.start(); }).el,
        slider('Defenders', { min: 1, max: 7, step: 1 }, 7, (v) => { this.defenders = v; this.start(); }).el,
        button('Start again', () => this.start(), { kind: 'strong' }),
        h('div', { class: 'pair' }, button('Play on from here', () => this.takeOver('me')), button('Robot plays on', () => this.takeOver(this.driver === 'me' ? 'expert' : this.driver))),
        h('p', { class: 'note' }, 'Stop anywhere and wind back, then play on from that tick. WASD moves, J attacks, K evades, E awakens.')),
      section('Camera and overlays', this.lens.control.el, ...LAYERS.map(([id, name]) => toggle(name, this.layers.get(id)!, (v) => { this.layers.set(id, v); if (this.world) this.world.camera.moved = true; }).el), this.pace),
      section('Tuning', h('p', { class: 'note' }, 'Changes count from the next tick. They live only in this workbench until they are copied into tune.rs.'), this.changed,
        h('div', { class: 'pair' }, button('Copy changes', () => { const t = this.tuning?.text(); if (t) void copy(t, 'Copied. Paste it into tune.rs.'); else toast('Nothing is changed yet'); }), button('Reset all', () => this.resetAll())), this.knobBox),
      closed(section('What happened', this.log)));
    this.over = h('div', { class: 'over' }, this.read, ...this.tags, this.field, this.pads, h('div', { class: 'quit', hidden: true }, this.quit));
    this.seedBox.value = String(this.seed);
    this.reel.loop = false;
    this.reel.onEnd = () => { if (this.live) this.release(); };
  }

  about(): string {
    const t = this.tuning?.text();
    return `Seed ${this.seed}, ${this.level}, ${this.driver === 'me' ? 'played by hand' : this.driver}, ${this.defenders} defenders, ${(this.reel.index * TICK).toFixed(2)} s${t ? `, tuned: ${t.replaceAll('\n', ' ')}` : ''}`;
  }

  async enter(world: World): Promise<void> {
    this.world = world;
    this.lens.enter(world);
    if (!this.sim) {
      const r = await fetch('lab.wasm');
      if (!r.ok) throw new Error(`lab.wasm: ${r.status}`);
      this.sim = await loadSim(await r.arrayBuffer());
      this.tuning = new Tuning(this.sim.raw as unknown as ConstructorParameters<typeof Tuning>[0]);
      for (const [name, v] of store.get<[string, number, number][]>('tuned', [])) if (this.tuning.base.has(name)) this.tuning.set(name, v);
      this.panel();
    }
    if (this.world !== world) return;
    if (this.raid && this.reel.frames.length) this.reel.load(this.reel.frames, this.reel.index);
    else this.start();
  }

  leave(): void {
    this.release();
    this.lens.leave();
    this.world = null;
  }

  private reseed(seed: number): void {
    this.seed = seed;
    this.seedBox.value = String(seed);
    store.set('seed', seed);
    this.start();
  }

  private panel(): void {
    const t = this.tuning!, groups = new Map<string, HTMLElement[]>(), faders: [string, Control<number>][] = [];
    for (const name of t.names) {
      const k = KNOBS.get(name);
      if (!k) continue;
      const c = slider(k.name, { ...k, base: t.base.get(name)! }, t.get(name), (v) => { t.set(name, v); this.tuned(); });
      c.el.title = name;
      faders.push([name, c]);
      groups.set(k.group, [...(groups.get(k.group) ?? []), c.el]);
    }
    this.knobBox.replaceChildren(...[...groups].map(([g, rows]) => { const d = closed(section(g, ...rows)); d.classList.add('sub'); return d; }));
    this.faders = faders;
    this.tuned();
  }
  private faders: [string, Control<number>][] = [];

  private tuned(): void {
    const t = this.tuning!, changes = t.changes();
    this.changed.textContent = t.text();
    this.changed.hidden = changes.length === 0;
    store.set('tuned', changes);
  }

  private resetAll(): void {
    const t = this.tuning;
    if (!t) return;
    for (const [name, c] of this.faders) { const v = t.base.get(name)!; t.set(name, v); c.set(v); }
    this.tuned();
  }

  private start(): void {
    const w = this.world;
    if (!w || !this.sim) return;
    this.raid?.dispose();
    const human = this.driver === 'me';
    this.raid = new Raid(this.sim, { seed: this.seed, difficulty: this.level, humanSide: human ? 0 : -1, humanSlot: 0, mode: 'raid', defenders: this.defenders, ...(this.driver === 'me' ? {} : { raiderSkill: this.driver }) });
    this.troupe = new Choreographer(w.motion, w.athletes.map((a) => a.skeleton), this.seed + 1);
    this.saves = [];
    this.marks = [];
    this.ended = 0;
    this.told = -1;
    this.reel.load([]);
    this.reel.grow = this.grow;
    this.grow();
    this.reel.playing = true;
    this.lens.again();
    this.relist();
    if (human) this.seize(); else this.release(false);
  }

  /** Cuts the recording here and lets somebody else decide what happens next. */
  private takeOver(driver: Driver): void {
    const { reel, sim, world } = this, at = reel.index;
    if (!sim || !world || !this.raid || !reel.frames.length) return;
    if ((reel.frame!.view.phase === 'over' || reel.frame!.view.phase === 'result')) { toast('This raid is over here. Wind back first.'); return; }
    const save = this.saves[at], human = driver === 'me';
    this.driver = driver;
    this.drivers.set(driver);
    this.raid.dispose();
    this.raid = new Raid(sim, { seed: this.seed, difficulty: this.level, humanSide: human ? 0 : -1, humanSlot: reel.frame!.view.players.find((p) => p.raider)!.slot, mode: 'raid', defenders: this.defenders, ...(driver === 'me' ? {} : { raiderSkill: driver }) });
    this.raid.restore(save);
    reel.cut();
    this.saves.length = at + 1;
    this.marks = this.marks.filter((m) => m.at <= at);
    this.troupe = new Choreographer(world.motion, world.athletes.map((a) => a.skeleton), this.seed + 1);
    for (const f of reel.frames.slice(-WARM)) this.troupe.update(f.view, f.dt);
    this.ended = 0;
    reel.grow = this.grow;
    reel.playing = true;
    this.relist();
    if (human) this.seize(); else this.release(false);
  }

  private seize(): void {
    const w = this.world!;
    this.live = true;
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.classList.add('driving');
    this.field.hidden = this.pads.hidden = this.quit.parentElement!.hidden = false;
    this.controls ??= new Controls(this.field);
    this.controls.clear();
    this.lens.lens = 'game';
    this.lens.control.set('game');
    this.lens.again();
    this.bench.play(true);
    this.controls.turned = document.body.classList.contains('turned');
    w.camera.on = false;
  }

  private release(stop = true): void {
    if (stop) this.reel.playing = false;
    this.controls?.clear();
    if (!this.live) return;
    this.live = false;
    document.body.classList.remove('driving');
    this.field.hidden = this.pads.hidden = this.quit.parentElement!.hidden = true;
    this.bench.play(false);
  }

  /** Runs one tick and records it. */
  private readonly grow = (): boolean => {
    const { raid, troupe, reel, world } = this;
    if (!raid || !troupe || !world || reel.frames.length >= MOST) return false;
    if (raid.view.phase === 'over' || raid.view.phase === 'result') this.ended += TICK;
    if (this.ended > 3.2) return false;
    const t0 = performance.now();
    if (reel.frames.length) raid.step(this.live && this.controls ? this.controls.read(world.stage.cameraYaw) : REST);
    const t1 = performance.now(), view = copyView(raid.view), dt = view.flow * TICK, poses = troupe.update(view, dt), t2 = performance.now();
    this.cost.sim += (t1 - t0 - this.cost.sim) * 0.05;
    this.cost.pose += (t2 - t1 - this.cost.pose) * 0.05;
    const events = raid.events.map((e) => ({ ...e })), at = reel.frames.length;
    reel.frames.push({ view, events, dt, ...readActors(troupe, poses, (i) => i) });
    this.saves.push(raid.snapshot());
    for (const event of events) this.marks.push({ at, name: this.say(event), tone: eventTone(event.kind), event });
    if (events.length) this.relist();
    return true;
  };

  private say(e: GameEvent): string {
    const who = (i: number): string => ROSTER[i]?.name ?? '';
    if (e.kind === 'raidEnd') return `${{ escape: 'Home', caught: 'Caught', breathless: 'Out of breath', out: 'Out of bounds', empty: 'Empty raid' }[e.result]}${e.points ? `, ${e.points} points` : ''}`;
    return `${EVENT_NAMES[e.kind]}: ${who(e.actor)}${'target' in e && e.target >= 0 ? `, ${who(e.target)}` : ''}`;
  }

  private relist(): void {
    this.transport.mark(this.marks.filter((m) => m.event.kind !== 'land'));
    this.log.replaceChildren(...this.marks.map((m) => h('button', { type: 'button', 'data-tone': m.tone ?? '', onclick: () => { this.reel.playing = false; this.reel.seek(m.at); } }, h('time', {}, `${(m.at * TICK).toFixed(2)}`), h('span', {}, m.name))));
    if (!this.marks.length) this.log.replaceChildren(h('p', { class: 'note' }, 'Nothing yet.'));
  }

  tick(world: World, dt: number, moved: boolean): boolean {
    const f = this.reel.frame;
    if (!f) return false;
    const r = f.view.players.find((p) => p.raider) ?? f.view.players[0], jumped = this.lens.aim(r.x, r.z, r.yaw, 7);
    if (jumped) world.camera.update(0);
    const t0 = performance.now(), changed = this.reel.tick(world, dt, moved || jumped), now = this.reel.frame!;
    if (changed && this.reel.playing) {
      this.cost.draw += (performance.now() - t0 - this.cost.draw) * 0.05;
      if (this.last) this.cost.frame += (Math.min(250, t0 - this.last) - this.cost.frame) * 0.05;
      this.last = t0;
    } else this.last = 0;
    this.transport.update();
    if (!changed) return false;
    this.draw(world, now);
    this.tell(now);
    return true;
  }

  private draw(world: World, f: Frame): void {
    const { marks: m } = world, v = f.view as SimView, r = v.players.find((p) => p.raider), on = (l: Layer): boolean => this.layers.get(l)!, t = this.tuning!;
    m.begin(world.stage.camera);
    const live = v.phase === 'raid' && r?.onMat;
    if (r && live && on('reach')) {
      m.ring(r.x, r.z, t.get('tap_range'), 0.03, TINT.reach);
      if (r.charge > 0) {
        const far = t.get('dash_min') + (t.get('dash_max') - t.get('dash_min')) * r.charge, c = Math.cos(r.yaw), s = Math.sin(r.yaw), w = t.get('dash_width') / 2;
        for (const k of [-w, w]) m.line(r.x - s * k, 0.03, r.z + c * k, r.x + c * far - s * k, 0.03, r.z + s * far + c * k, 0.035, TINT.reach);
      }
    }
    if (r && live && on('threat')) {
      const n = Math.hypot(v.threatX, v.threatZ);
      if (n > 0.01) m.line(r.x, 0.05, r.z, r.x + (v.threatX / n) * 1.8, 0.05, r.z + (v.threatZ / n) * 1.8, 0.16, TINT.threat, 0.05);
    }
    if (r && live && on('danger')) for (const p of v.players) if (p.side !== r.side && (p.act === 'windup' || p.act === 'tackle')) {
      const u = p.act === 'tackle' ? 1 : Math.min(1, p.actTime / (p.actSpan || 0.5));
      m.line(p.x, 0.04, p.z, p.x + (r.x - p.x) * u, 0.04, p.z + (r.z - p.z) * u, 0.09, TINT.danger, 0.4);
      m.ring(p.x, p.z, 0.45, 0.05, TINT.danger);
    }
    if (on('targets')) for (const p of v.players) if (p.onMat && p.target >= 0 && p.target !== p.id) {
      const o = v.players[p.target];
      if (o?.onMat) m.line(p.x, 0.9, p.z, o.x, 0.9, o.z, 0.03, p.raider ? TINT.target : TINT.line, 0.2);
    }
    if (on('bones')) for (const p of v.players) { const pose = p.onMat ? world.pose(p.id) : undefined; if (pose) m.skeleton(pose); }
    m.end();
    v.players.forEach((p, i) => this.pin(world, this.tags[i], p as SimPlayer, on('names')));
  }

  private pin(world: World, el: HTMLElement, p: SimPlayer, on: boolean): void {
    const q = on && p.onMat ? world.project(p.x, p.y + 2.05, p.z) : null;
    el.hidden = q === null;
    if (!q) return;
    const text = `${ROSTER[p.id].number} ${p.act}`;
    if (el.textContent !== text) el.textContent = text;
    el.style.translate = `${q[0]}px ${q[1]}px`;
  }

  private tell(f: Frame): void {
    if (this.told === this.reel.index) return;
    this.told = this.reel.index;
    const v = f.view as SimView, bar = (name: string, share: number, tone = ''): HTMLElement => h('div', { class: 'gauge', 'data-tone': tone }, h('span', {}, name), h('i', { style: `--at:${Math.round(share * 100)}%` }));
    this.read.replaceChildren(bar('Breath', v.breath, v.breath < 0.25 ? 'out' : ''), bar('Danger', v.danger, 'out'), bar('Meter', v.meter, 'point'), h('div', { class: 'facts' }, `${v.tags} ${v.tags === 1 ? 'touch' : 'touches'}`, v.flow < 0.98 ? h('b', {}, `${v.flow.toFixed(2)}\u00d7`) : null, v.lastStand ? h('b', {}, 'Last stand') : null));
    const s = this.world!.stage.stats, c = this.cost;
    this.pace.textContent = `Frame ${c.frame.toFixed(1)} ms. Simulation ${c.sim.toFixed(2)}, motion ${c.pose.toFixed(2)}, stage ${c.draw.toFixed(1)} ms of script. ${s.calls} draws, ${Math.round(s.triangles / 1000)}k triangles, ${Math.round(s.scale * 100)}% resolution.`;
  }

  key(code: string): boolean {
    if (this.live) { if (code !== 'Escape') return false; this.release(); return true; }
    return this.transport.key(code);
  }
}
