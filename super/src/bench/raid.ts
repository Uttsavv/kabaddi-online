import { BONES, RAID_SECONDS, ROLES } from '../contract.ts';
import type { GameEvent, Role } from '../contract.ts';
import { HERO, ROSTER } from '../athlete/roster.ts';
import { Writer } from '../game/caps.ts';
import { Controls } from '../game/input.ts';
import { Choreographer } from '../motion/index.ts';
import { loadSim, Raid } from '../sim/index.ts';
import type { Difficulty, SimModule, SimPlayer, SimView, Skill } from '../sim/index.ts';
import { DRILLS, drillRaid, forget, Lead, ORDER, rehearse } from './drills.ts';
import type { Drill } from './drills.ts';
import { KNOBS, Tuning } from './knobs.ts';
import { TINT } from './marks.ts';
import { GIFT_NAMES, GIFTS, Reader, why } from './mind.ts';
import type { Mind } from './mind.ts';
import { ACT_NAMES, TACKLE_NAMES } from './moves.ts';
import { Reel } from './reel.ts';
import type { Bench, Tab } from './tab.ts';
import { readActors, TEAM, TICK } from './take.ts';
import type { Frame } from './take.ts';
import { EVENT_NAMES, eventTone, Lensman, RAID_LENSES } from './theatre.ts';
import { Transport } from './transport.ts';
import type { Mark } from './transport.ts';
import { button, choice, closed, copy, h, Library, section, select, slider, store, toast, toggle } from './ui.ts';
import type { Control } from './ui.ts';
import type { World } from './world.ts';

/** 45 seconds. Longer than a breath, and about 60 MB of poses. */
const MOST = 2700;
/** Ticks of the past the choreographer is walked through before a recording is taken over. */
const WARM = 90;
/** Ticks shown before a play is called, and after it before the picture stops on the tell. */
const BEFORE = 75, AFTER = 40;
/** Seconds recorded after the raid is decided. */
const BOW = 4;
export const DRIVERS = [['expert', 'Expert'], ['competent', 'Average'], ['rookie', 'Rookie'], ['idle', 'Stands still'], ['me', 'You']] as const satisfies readonly (readonly [Skill | 'me', string])[];
type Driver = (typeof DRIVERS)[number][0];
export const LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']] as const satisfies readonly (readonly [Difficulty, string])[];
export const LAYERS = [
  ['roles', 'Roles', true], ['chains', 'Joined hands', true], ['play', 'The play, and why', true], ['posts', 'Where each man is heading', true], ['marked', 'Who he would touch', true], ['tackler', 'Who tackles next', true],
  ['gifts', 'What he is giving them', false], ['threat', 'Threat he cannot see', false], ['acts', 'What everyone does', false], ['bones', 'Skeletons', false],
] as const;
type Layer = (typeof LAYERS)[number][0];
export const ROLE_NAMES: Record<Role, string> = { cornerL: 'Corner', inL: 'In', coverL: 'Cover', centre: 'Centre', coverR: 'Cover', inR: 'In', cornerR: 'Corner' };
const FREE = 'free', HEAD = BONES.findIndex(([n]) => n === 'head') * 3 + 1;
export const playGroups = [{ name: 'Raid', items: [{ id: FREE, name: 'Free raid', hint: 'any seed' }] }, { name: 'Plays', items: ORDER.map((p) => ({ id: p, name: DRILLS[p].name, hint: { shape: 'patience', bait: 'feint first', squeeze: 'cut inside', dash: 'dodge late', gate: 'go at once', box: 'one and out' }[p] })) }];

const copyView = (v: SimView): SimView => ({ ...v, score: [...v.score], players: v.players.map((p) => ({ ...p })) });
/** On a small screen this is under the picture instead of over it. */
const advice = (d: Drill): HTMLElement => h('dl', { class: 'advice' }, h('dt', {}, 'Tell'), h('dd', {}, d.tell), h('dt', {}, 'Answer'), h('dd', {}, d.answer));
const title = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** A real raid that can be stopped, stepped, wound back and taken over at any tick, and that says what the defence is thinking. */
export class RaidLab implements Tab {
  readonly library = new Library('plays', playGroups, (id) => { this.drill = id === FREE ? null : DRILLS[id as keyof typeof DRILLS]; this.start(); });
  readonly side: HTMLElement;
  readonly foot: HTMLElement;
  readonly over: HTMLElement;
  private readonly reel = new Reel();
  private readonly transport = new Transport(this.reel, false);
  private readonly lens = new Lensman('game', RAID_LENSES);
  private readonly read = h('div', { class: 'gauges' });
  private readonly call = h('div', { class: 'call' });
  private readonly next = h('div', { class: 'pair', hidden: true }, button('Show the answer', () => { this.reel.playing = true; }, { kind: 'strong' }), button('You answer', () => { this.reel.seek(this.called); this.takeOver('me'); }));
  private readonly lesson = h('div', { class: 'lesson' });
  private readonly pace = h('div', { class: 'pace' });
  private readonly tags = Array.from({ length: TEAM * 2 }, () => h('b', { class: 'pin small' }));
  private readonly log = h('div', { class: 'log' });
  private readonly field = h('div', { id: 'field', hidden: true });
  private readonly touch = h('div', { id: 'touch', class: 'act' }, h('span', { id: 'touch-name' }, 'Touch'), h('i', { id: 'touch-cap' }));
  private readonly dodge = h('div', { id: 'dodge', class: 'act' }, h('span', {}, 'Dodge'), h('i', { id: 'dodge-cap' }));
  private readonly pads = h('div', { class: 'pads', hidden: true }, h('div', { id: 'moves' }, ...Array.from({ length: 4 }, () => h('kbd', {})), h('span', {}, 'Move')), h('div', { id: 'stick' }, h('i', { id: 'knob' })), this.dodge, h('div', { id: 'swap', class: 'act', hidden: true }), this.touch);
  private readonly ways = h('p', { class: 'note keys-note' });
  private readonly quit = button('Stop', () => this.release(), { kind: 'strong', glyph: 'pause' });
  private readonly seedBox = h('input', { type: 'number', min: '1', max: '999999', step: '1', id: 'seed', 'aria-label': 'Seed', onchange: () => this.reseed(Math.max(1, Math.min(999999, Math.round(Number(this.seedBox.value)) || 1))) });
  private readonly drivers: Control<Driver>;
  private readonly men = ROLES.map((r, slot) => h('button', { type: 'button', 'aria-pressed': 'true', title: `${ROSTER[TEAM + slot].full}, ${ROLE_NAMES[r].toLowerCase()}`, onclick: () => this.send(slot) }, `${ROSTER[TEAM + slot].number}`));
  private readonly knobBox = h('div', {});
  private readonly changed = h('pre', { class: 'changes', tabindex: '0' });
  private readonly layers = new Map<Layer, boolean>(LAYERS.map(([id, , on]) => [id, on]));
  private readonly writer = new Writer();
  private world: World | null = null;
  private sim: SimModule | null = null;
  private reader: Reader | null = null;
  private tuning: Tuning | null = null;
  private raid: Raid | null = null;
  private troupe: Choreographer | null = null;
  private controls: Controls | null = null;
  private saves: Uint8Array[] = [];
  private minds: Mind[] = [];
  private whys: { text: string; since: number }[] = [];
  private marks: (Mark & { event: GameEvent })[] = [];
  private seed = store.get('seed', 7);
  private level: Difficulty = store.get<Difficulty>('level', 'normal');
  private driver: Driver = 'expert';
  private readonly mat = new Set(ROLES.keys());
  private must = false;
  private drill: Drill | null = null;
  private lead: Lead | null = null;
  /** Tick the play of a drill was called at, and the tick to stop at, or -1. */
  private called = -1;
  private stop = -1;
  private live = false;
  private ended = 0;
  private cost = { sim: 0, pose: 0, draw: 0, frame: 16.7 };
  private last = 0;
  private told = -1;
  private faders: [string, Control<number>][] = [];

  constructor(private readonly bench: Bench) {
    this.foot = this.transport.el;
    this.library.show(FREE);
    this.drivers = select<Driver>('Raider', DRIVERS, this.driver, (v) => { this.driver = v; this.free(); });
    this.side = h('div', {}, this.lesson,
      section('Raid', h('div', { class: 'row' }, h('span', { class: 'label' }, 'Seed'), this.seedBox, button('', () => this.reseed(this.seed + 1), { glyph: 'next', title: 'Next seed' }), button('', () => this.reseed(1 + Math.floor(Math.random() * 999999)), { glyph: 'dice', title: 'Random seed' })),
        this.drivers.el, choice('Defence', LEVELS, this.level, (v) => { this.level = v; store.set('level', v); this.start(); }).el,
        h('div', { class: 'row' }, h('span', { class: 'label' }, 'On mat'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Defenders on the mat' }, ...this.men)),
        toggle('Do-or-die', false, (v) => { this.must = v; this.free(); }).el,
        button('Start again', () => this.start(), { kind: 'strong' }),
        h('div', { class: 'pair' }, button('Play on from here', () => this.takeOver('me')), button('Robot plays on', () => this.takeOver(this.driver === 'me' ? 'expert' : this.driver))), this.ways),
      section('Camera and overlays', this.lens.control.el, ...LAYERS.map(([id, name, on]) => toggle(name, on, (v) => { this.layers.set(id, v); this.told = -1; if (this.world) this.world.camera.moved = true; }).el), this.pace),
      section('Tuning', h('p', { class: 'note' }, 'Changes count from the next tick. They live only in this workbench until they are copied into tune.rs.'), this.changed,
        h('div', { class: 'pair' }, button('Copy changes', () => { const t = this.tuning?.text(); if (t) void copy(t, 'Copied. Paste it into tune.rs.'); else toast('Nothing is changed yet'); }), button('Reset all', () => this.resetAll())), this.knobBox),
      closed(section('What happened', this.log)));
    this.over = h('div', { class: 'over' }, ...this.tags, this.read, h('div', { class: 'calls' }, this.call, this.next), this.field, this.pads, h('div', { class: 'quit', hidden: true }, this.quit));
    this.seedBox.value = String(this.seed);
    this.reel.loop = false;
    this.reel.onEnd = () => { if (this.live) this.release(); };
    this.writer.say(this.ways, 'Stop anywhere, wind back and play on from there. Move {move}, touch {touch}, dodge {dodge}. [Esc] hands it back.');
    this.writer.say(this.touch.querySelector('i')!, '{touch}');
    this.writer.say(this.dodge.querySelector('i')!, '{dodge}');
  }

  about(): string {
    const t = this.tuning?.text();
    return `${this.drill ? `The ${this.drill.play} drill` : `Seed ${this.seed}, ${this.driver === 'me' ? 'played by hand' : this.driver}, ${this.mat.size} defenders`}, ${this.level}, ${(this.reel.index * TICK).toFixed(2)} s${t ? `, tuned: ${t.replaceAll('\n', ' ')}` : ''}`;
  }

  async enter(world: World): Promise<void> {
    this.world = world;
    this.lens.enter(world);
    this.controls ??= new Controls(this.field, (caps) => this.writer.use(caps));
    if (!this.sim) {
      const r = await fetch('lab.wasm');
      if (!r.ok) throw new Error(`lab.wasm: ${r.status}`);
      this.sim = await loadSim(await r.arrayBuffer());
      this.reader = new Reader(this.sim);
      this.tuning = new Tuning(this.sim);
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

  /** Starts a raid that is not one of the six drills. */
  private free(): void {
    this.drill = null;
    this.library.show(FREE);
    this.start();
  }

  private reseed(seed: number): void {
    this.seed = seed;
    this.seedBox.value = String(seed);
    store.set('seed', seed);
    this.free();
  }

  private send(slot: number): void {
    if (this.mat.has(slot) && this.mat.size > 1) this.mat.delete(slot); else this.mat.add(slot);
    this.free();
  }

  private panel(): void {
    const t = this.tuning!, groups = new Map<string, HTMLElement[]>(), faders: [string, Control<number>][] = [];
    for (const [name, k] of KNOBS) {
      if (!t.base.has(name)) continue;
      const c = slider(k.name, { ...k, base: t.base.get(name)! }, t.get(name), (v) => { t.set(name, v); this.tuned(); });
      c.el.title = name;
      faders.push([name, c]);
      groups.set(k.group, [...(groups.get(k.group) ?? []), c.el]);
    }
    this.knobBox.replaceChildren(...[...groups].map(([g, rows]) => { const d = closed(section(g, ...rows)); d.classList.add('sub'); return d; }));
    this.faders = faders;
    this.tuned();
  }

  private tuned(): void {
    const t = this.tuning!, changes = t.changes();
    this.changed.textContent = t.text();
    this.changed.hidden = changes.length === 0;
    forget();
    store.set('tuned', changes);
  }

  private resetAll(): void {
    const t = this.tuning;
    if (!t) return;
    for (const [name, c] of this.faders) { const v = t.base.get(name)!; t.set(name, v); c.set(v); }
    this.tuned();
  }

  private start(): void {
    const w = this.world, { sim, drill } = this;
    if (!w || !sim) return;
    this.release(false);
    const found = drill ? rehearse(sim, drill, this.level) : null, human = !drill && this.driver === 'me';
    if (drill && !found) toast(`With these numbers nothing brings on the ${drill.play}`);
    this.raid?.dispose();
    this.raid = new Raid(sim, drill ? drillRaid(drill, found?.seed ?? 1, this.level) : {
      seed: this.seed, difficulty: this.level, humanSide: 0, humanSlot: HERO, raiderSlot: HERO, mode: 'raid', raiderSkill: this.driver === 'me' ? 'expert' : this.driver, onMat: [null, [...this.mat].sort()], empties: this.must ? 2 : 0,
    });
    this.lead = drill && found ? new Lead(drill) : null;
    this.troupe = new Choreographer(w.motion, w.athletes.map((a) => a.skeleton), this.seed + 1);
    this.saves = [];
    this.minds = [];
    this.whys = [];
    this.marks = [];
    this.ended = 0;
    this.told = this.called = this.stop = -1;
    this.reel.load([]);
    this.reel.grow = this.grow;
    this.grow();
    const on = this.raid.view.players;
    this.men.forEach((b, i) => b.setAttribute('aria-pressed', String(on[TEAM + i].onMat)));
    if (this.lead) {
      while (this.called < 0 && this.grow());
      this.reel.load(this.reel.frames, Math.max(0, this.called - BEFORE));
      this.stop = this.called < 0 ? -1 : this.called + AFTER;
    }
    this.reel.playing = true;
    this.lens.again();
    this.relist();
    this.lesson.replaceChildren(...(drill ? [advice(drill)] : []));
    if (human) this.seize();
  }

  /** Cuts the recording here and lets somebody else decide what happens next. */
  private takeOver(driver: Driver): void {
    const { reel, world, raid } = this, at = reel.index;
    if (!world || !raid || !reel.frames.length) return;
    const { phase } = reel.frame!.view;
    if (phase === 'over' || phase === 'result') { toast('This raid is over here. Wind back first.'); return; }
    raid.restore(this.saves[at]);
    this.lead = null;
    this.stop = -1;
    reel.cut();
    this.saves.length = this.minds.length = this.whys.length = at + 1;
    this.marks = this.marks.filter((m) => m.at <= at);
    this.troupe = new Choreographer(world.motion, world.athletes.map((a) => a.skeleton), this.seed + 1);
    for (const f of reel.frames.slice(-WARM)) this.troupe.update(f.view, f.dt);
    this.ended = 0;
    reel.grow = this.grow;
    reel.playing = true;
    this.relist();
    if (driver === 'me') this.seize(); else this.release(false);
  }

  private seize(): void {
    const w = this.world!, { controls } = this;
    if (!controls) return;
    this.live = true;
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.classList.add('driving');
    this.field.hidden = this.pads.hidden = this.quit.parentElement!.hidden = false;
    controls.clear();
    this.lens.lens = 'game';
    this.lens.control.set('game');
    this.lens.again();
    this.bench.play(true);
    controls.turned = document.body.classList.contains('turned');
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
    const { raid, troupe, reel, world, reader } = this, at = reel.frames.length;
    if (!raid || !troupe || !world || !reader || at >= MOST) return false;
    if (raid.view.phase === 'over' || raid.view.phase === 'result') this.ended += TICK;
    if (this.ended > BOW) return false;
    const t0 = performance.now();
    if (at) {
      if (this.live && this.controls) raid.step(this.controls.read(world.stage.cameraYaw));
      else if (!this.lead) raid.stepAll([]);
      else if (this.lead.step(raid)) { this.called = at; this.lead = null; }
    }
    const t1 = performance.now(), view = copyView(raid.view), dt = view.flow * TICK, poses = troupe.update(view, dt), t2 = performance.now();
    this.cost.sim += (t1 - t0 - this.cost.sim) * 0.05;
    this.cost.pose += (t2 - t1 - this.cost.pose) * 0.05;
    const events = raid.events.map((e) => ({ ...e })), mind = reader.read(raid), was = this.minds[at - 1], before = this.whys[at - 1];
    reel.frames.push({ view, events, dt, ...readActors(troupe, poses, (i) => i) });
    this.saves.push(raid.snapshot());
    this.minds.push(mind);
    this.whys.push(before && was && was.play === mind.play ? before : { text: why(mind.play, was ?? mind, mind), since: view.time });
    for (const event of events) this.marks.push({ at, name: this.say(event), tone: eventTone(event.kind), event });
    if (events.length) this.relist();
    return true;
  };

  private say(e: GameEvent): string {
    const who = (i: number): string => ROSTER[i]?.name ?? '';
    if (e.kind === 'raidEnd') return `${{ escape: 'Home', caught: 'Caught', breathless: 'Out of breath', out: 'Out', empty: 'Empty raid' }[e.result]}${e.points ? `, ${e.points} ${e.points === 1 ? 'point' : 'points'}` : ''}`;
    if (e.kind === 'play') return `${title(e.play)}${e.actor >= 0 ? `: ${who(e.actor)}` : ''}`;
    return `${EVENT_NAMES[e.kind]}: ${who(e.actor)}${'target' in e && e.target >= 0 ? `, ${who(e.target)}` : ''}`;
  }

  private relist(): void {
    this.transport.mark(this.marks.filter((m) => m.event.kind !== 'land'));
    this.log.replaceChildren(...this.marks.map((m) => h('button', { type: 'button', 'data-tone': m.tone ?? '', onclick: () => { this.reel.playing = false; this.reel.seek(m.at); } }, h('time', {}, `${(m.at * TICK).toFixed(2)}`), h('span', {}, m.name))));
    if (!this.marks.length) this.log.replaceChildren(h('p', { class: 'note' }, 'Nothing yet.'));
  }

  tick(world: World, dt: number, moved: boolean): boolean {
    const { reel } = this, f = reel.frame;
    if (!f) return false;
    if (this.stop >= 0 && reel.playing && reel.index >= this.stop) { this.stop = -1; reel.playing = false; reel.seek(this.called + AFTER); this.told = -1; this.next.hidden = false; }
    else if (reel.playing) this.next.hidden = true;
    const r = f.view.players.find((p) => p.raider) ?? f.view.players[0], jumped = this.lens.aim(r.x, r.z, r.yaw, 7);
    if (jumped) world.camera.update(0);
    const t0 = performance.now(), changed = reel.tick(world, dt, moved || jumped), now = reel.frame!;
    if (changed && reel.playing) {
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
    const { marks: m } = world, v = f.view as SimView, mind = this.minds[this.reel.index], r = v.players[v.raider], on = (l: Layer): boolean => this.layers.get(l)!, live = v.phase === 'raid' && r.onMat;
    m.begin(world.stage.camera);
    if (on('chains')) for (const p of v.players) if (p.link > p.id) {
      const o = v.players[p.link];
      m.line(p.x, 0.04, p.z, o.x, 0.04, o.z, 0.07, TINT.chain);
    }
    if (live && on('posts')) for (const p of v.players) if (p.side !== r.side && p.onMat && !p.spent) {
      const e = mind.errands[p.id];
      if (e.job === 'go') m.line(p.x, 0.05, p.z, r.x, 0.05, r.z, 0.07, TINT.danger, 0.3);
      else if (Math.hypot(e.x - p.x, e.z - p.z) > 0.18) { m.line(p.x, 0.05, p.z, e.x, 0.05, e.z, 0.05, e.job === 'shape' ? TINT.line : TINT.gate, 0.4); m.ring(e.x, e.z, 0.14, 0.035, e.job === 'shape' ? TINT.line : TINT.gate); }
    }
    if (live && on('marked') && v.mark >= 0) { const o = v.players[v.mark]; m.line(r.x, 0.06, r.z, o.x, 0.06, o.z, 0.05, TINT.target); m.ring(o.x, o.z, 0.5, 0.05, TINT.target); }
    if (live && on('tackler') && v.tackler >= 0) {
      const p = v.players[v.tackler], u = p.act === 'windup' && p.actSpan ? Math.min(1, p.actTime / p.actSpan) : 1;
      m.line(p.x, 0.06, p.z, p.x + (r.x - p.x) * u, 0.06, p.z + (r.z - p.z) * u, 0.12, TINT.danger, 0.4);
      m.ring(p.x, p.z, 0.6, 0.06, TINT.danger);
    }
    if (live && on('threat')) {
      const n = Math.hypot(v.threatX, v.threatZ);
      if (n > 0.01) m.line(r.x, 0.05, r.z, r.x + (v.threatX / n) * 1.8, 0.05, r.z + (v.threatZ / n) * 1.8, 0.16, TINT.threat, 0.05);
    }
    if (on('bones')) for (const p of v.players) { const pose = p.onMat ? world.pose(p.id) : undefined; if (pose) m.skeleton(pose); }
    m.end();
    v.players.forEach((p, i) => this.pin(world, this.tags[i], p, live ? mind : null, r.side));
  }

  private pin(world: World, el: HTMLElement, p: SimPlayer, mind: Mind | null, raiding: number): void {
    const foe = p.side !== raiding, roles = foe && this.layers.get('roles')!, acts = this.layers.get('acts')!, q = p.onMat && (roles || acts) && (foe || p.raider) ? world.project(p.x, (world.pose(p.id)?.world[HEAD] ?? p.y + 1.7) + 0.42, p.z) : null;
    el.hidden = q === null;
    if (!q) return;
    const goes = foe && !!mind && !p.spent && mind.errands[p.id].job === 'go';
    const words = [roles ? ROLE_NAMES[p.role] : String(ROSTER[p.id].number), acts ? ACT_NAMES[p.act].toLowerCase() : goes ? `goes, ${TACKLE_NAMES[p.act === 'move' ? mind.errands[p.id].tackle : p.tackle].toLowerCase()}` : p.baiting ? 'dares him' : p.touched && foe ? 'out' : ''].filter(Boolean).join(': ');
    if (el.textContent !== words) el.textContent = words;
    el.dataset.tone = goes ? 'out' : p.baiting ? 'point' : '';
    el.style.translate = `${q[0]}px ${q[1]}px`;
  }

  private tell(f: Frame): void {
    const at = this.reel.index;
    if (this.told === at) return;
    this.told = at;
    const v = f.view as SimView, mind = this.minds[at], reason = this.whys[at], bar = (name: string, share: number, tone = ''): HTMLElement => h('div', { class: 'gauge', 'data-tone': tone }, h('span', {}, name), h('i', { style: `--at:${Math.round(Math.min(1, share) * 100)}%` }));
    const facts = [v.stake ? `+${v.stake} at stake` : '', v.superTackleOn ? 'Tackle worth 2' : '', v.doOrDie ? 'Do-or-die' : '', v.lobbiesOpen ? 'Lobbies open' : '', v.flow < 0.98 ? `${v.flow.toFixed(2)}\u00d7 time` : ''].filter(Boolean);
    this.read.replaceChildren(bar(`${Math.ceil(v.breath * RAID_SECONDS)} s`, v.breath, v.breath < 0.17 ? 'out' : v.breath < 0.34 ? 'point' : ''), bar('Danger', v.danger, 'out'),
      ...(this.layers.get('gifts') ? [...GIFTS.map((g) => { const [has, most] = mind.gifts[g]; return bar(GIFT_NAMES[g], has / most, has > most * 0.7 ? 'point' : ''); }), bar('Feints spent', mind.feints / 2.4)] : []),
      h('div', { class: 'facts' }, ...facts.map((t) => h('span', {}, t))));
    const live = v.phase === 'raid' || v.phase === 'intro', { drill } = this, waits = drill && at < this.called;
    this.call.hidden = !this.layers.get('play') || !live;
    if (!this.call.hidden) this.call.replaceChildren(h('strong', {}, title(mind.play), h('small', {}, `${Math.max(0, v.time - reason.since).toFixed(1)} s`)), h('span', {}, waits ? drill.when : reason.text),
      ...(drill && !waits && !this.live ? [advice(drill)] : []));
    if (this.live) {
      const held = v.players[v.raider].act === 'struggle', name = held ? 'Lunge' : 'Touch', label = this.touch.firstElementChild!;
      if (label.textContent !== name) label.textContent = name;
      this.touch.classList.toggle('ready', live && (held || v.mark >= 0));
      this.dodge.classList.toggle('ready', live && v.tackler >= 0);
    }
    const s = this.world!.stage.stats, c = this.cost;
    this.pace.textContent = `Frame ${c.frame.toFixed(1)} ms. Simulation ${c.sim.toFixed(2)}, motion ${c.pose.toFixed(2)}, stage ${c.draw.toFixed(1)} ms of script. ${s.calls} draws, ${Math.round(s.triangles / 1000)}k triangles, ${Math.round(s.scale * 100)}% resolution.`;
  }

  key(code: string): boolean {
    if (this.live) { if (code !== 'Escape') return false; this.release(); return true; }
    return this.transport.key(code);
  }
}
