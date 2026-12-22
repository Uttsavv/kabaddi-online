import { Vector3 } from 'three';
import { TICK } from '../contract.ts';
import type { GameEvent, Input, Quality } from '../contract.ts';
import { Athlete, loadAthletes } from '../athlete/index.ts';
import { HERO, ROSTER } from '../athlete/roster.ts';
import { Choreographer, loadMotion } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import { loadSim, Raid } from '../sim/index.ts';
import type { RaidOptions, SimModule, SimPlayer, SimView } from '../sim/index.ts';
import { Sound } from '../sound/index.ts';
import { Stage } from '../stage/index.ts';
import { WAYS, Writer } from './caps.ts';
import type { Action } from './caps.ts';
import { el } from './dom.ts';
import { Hud } from './hud.ts';
import type { Line } from './hud.ts';
import { Caller, Drill, Watch, nameOf } from './guard.ts';
import { Controls } from './input.ts';
import { HALVES, LEVELS, Match, RAIDERS, STYLES } from './match.ts';
import { ALL, MOVES, Run, tierOf } from './moves.ts';
import type { Move } from './moves.ts';
import { openPack } from './pack.ts';
import { Report } from './report.ts';
import { Session } from './session.ts';
import type { RaidEnd, Tally } from './session.ts';
import { save, settings } from './settings.ts';
import { Story, WORDS, explain } from './story.ts';
import type { Account } from './story.ts';
import { Coach, Lesson } from './teach.ts';

declare const PACK_SIZE: number;

const REST: Input = { moveX: 0, moveZ: 0, touch: false, dodge: false }, PRESS: Input = { ...REST, touch: true };
/** Seconds the line that says whose raid it is stays up once play has begun. */
const CALL = 0.9;
/** Seconds the end of a raid is left alone before the card comes up. */
const BOW = 1.5;
/** Seconds he watches his man lie there after a missed dive, before he is given one who is up. */
const ON_THE_MAT = 0.6;
/** The first few times he is held, the world waits this long at this pace, so there is time to read what to do. */
const HELP = { times: 3, seconds: 2.4, pace: 0.4 } as const;

const query = new URLSearchParams(location.search);
const bytes = async (url: string): Promise<ArrayBuffer> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
};
const quality = (): Quality => {
  const asked = query.get('quality');
  if (asked === 'low' || asked === 'medium' || asked === 'high') return asked;
  return settings.quality ?? (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high');
};

type Screen = 'title' | 'book' | 'brief' | 'setup' | 'play' | 'after' | 'end';
const MAIN: Record<Exclude<Screen, 'play'>, string> = { title: 'play', book: 'book-shut', brief: 'guide', setup: 'start', after: 'next', end: 'again' };

class Game {
  private readonly app = el('app');
  private readonly writer = new Writer();
  readonly stage: Stage;
  readonly controls: Controls;
  readonly hud = new Hud(this.writer);
  readonly sound = new Sound();
  private readonly report = new Report();
  raid!: Raid;
  private sim!: SimModule;
  private motion!: MotionDb;
  private troupe!: Choreographer;
  private athletes: Athlete[] = [];
  private width = 844;
  private height = 390;
  private owed = 0;
  private last = 0;
  screen: Screen = 'title';
  /** Whether the raid on the mat belongs to the player; behind the menus the robots play. */
  private playing = false;
  private session: Session | null = null;
  lesson: Lesson | null = null;
  drill: Drill | null = null;
  match: Match | null = null;
  /** What the player asked for before the guided raids came in between. */
  private goal: 'match' | 'five' = 'match';
  private raidNo = 0;
  private watch = new Watch();
  private caller = new Caller();
  private verdict: { title: string; why: string; tone: 'good' | 'bad' | 'plain' } | null = null;
  /** Leaving half time: the button is pressed for him until the sim has moved on. */
  private pressing = false;
  private coach = new Coach();
  private run = new Run();
  /** Seconds of slow time left for a player who has just been caught. */
  private help = 0;
  /** Seconds until he takes over from a man whose dive missed. */
  private sprawled = 0;
  private story = new Story(false);
  private ended: RaidEnd | null = null;
  private over = 0;
  private confirmed = true;
  private seed = Number(query.get('seed')) || (Date.now() & 0xffffff);
  private readonly happened: GameEvent[] = [];
  private readonly gaze = new Vector3();
  private readonly line: Line = { text: '', now: false, want: null };
  halted = false;

  constructor() {
    this.stage = new Stage(el('view') as HTMLCanvasElement, quality());
    this.controls = new Controls(el('field'), (caps) => {
      this.writer.use(caps);
      for (const dd of document.querySelectorAll<HTMLElement>('[data-way]')) this.writer.say(dd, WAYS[caps.device][dd.dataset.way as 'move' | Action]);
      this.writer.say(document.querySelector<HTMLElement>('.keyed')!, caps.device === 'keys' ? '[Esc]' : 'Button, top right');
    });
  }

  async load(progress: (share: number) => void): Promise<void> {
    const q = quality();
    let done = 0;
    await openPack('assets.bin', PACK_SIZE, (share) => progress(share * 0.8));
    const count = <T>(p: Promise<T>): Promise<T> => p.then((v) => { progress(0.8 + (++done / 5) * 0.2); return v; });
    const [kit, motion, wasm] = await Promise.all([
      count(loadAthletes('assets/athletes', q)), count(bytes('assets/motion.bin')), count(bytes('assets/sim.wasm')),
      count(this.stage.load('assets/stage/')), count(this.sound.load('assets/sound/')),
    ]);
    this.motion = loadMotion(motion);
    this.sim = await loadSim(new Uint8Array(wasm));
    this.athletes = ROSTER.map((spec) => new Athlete(kit, spec));
    this.athletes.forEach((a, i) => this.stage.addAthlete(a.object, i < 7 ? 0 : 1));
    await this.stage.warm();
    this.stage.onRestore = async () => {
      const fresh = await loadAthletes('assets/athletes', q);
      for (const a of this.athletes) a.restore(fresh);
    };
    this.demo();
    this.resize();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.last = 0;
      if (!document.hidden) return;
      this.sound.sleep();
      if (this.screen === 'play') this.halt(true);
    });
    this.wire();
    this.show('title');
  }

  private wire(): void {
    const press: Record<string, () => void> = {
      play: () => this.choose('match'), five: () => this.choose('five'),
      learn: () => this.show('brief'), settings: () => this.halt(true), 'book-open': () => this.open(), 'book-shut': () => this.show('title'), guide: () => this.teach(), drill: () => this.practise(),
      skip: () => { save({ taught: true, guarded: true }); this.choose(this.goal); }, start: () => this.kickOff(), back: () => this.show('title'),
      next: () => this.onward(), again: () => { if (!this.match) this.five(); else if (this.raid.view.phase === 'over') this.setup(); else this.onward(); }, leave: () => this.menu(), halt: () => this.halt(true),
      resume: () => this.halt(false), quit: () => { this.halt(false); this.menu(); },
    };
    for (const [id, run] of Object.entries(press)) el(id).addEventListener('click', () => { this.sound.wake(); this.sound.tap(); run(); });
    el('after').addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button')) el('next').click(); });
    this.controls.onFree = () => { if (this.screen === 'play' && !this.halted) this.halt(true); };
    const sense = el<HTMLInputElement>('sense');
    sense.value = String(settings.sense * 100);
    this.controls.sense = settings.sense;
    sense.addEventListener('input', () => { this.controls.sense = Number(sense.value) / 100; save({ sense: this.controls.sense }); });
    for (const id of ['volume', 'music'] as const) {
      const slide = el<HTMLInputElement>(id);
      slide.value = String(settings[id] * 100);
      this.sound[id] = settings[id];
      slide.addEventListener('input', () => { this.sound[id] = Number(slide.value) / 100; save({ [id]: this.sound[id] }); });
    }
    el('set-raider').append(...RAIDERS.map((slot) => { const b = document.createElement('button'); b.value = String(slot); b.textContent = nameOf(slot); return b; }));
    const pick = (id: string, now: () => string, set: (value: string) => void): void => {
      const all = [...el(id).querySelectorAll('button')], mark = (): void => all.forEach((b) => { b.classList.toggle('on', b.value === now()); b.setAttribute('aria-pressed', String(b.value === now())); });
      for (const b of all) b.addEventListener('click', () => { this.sound.wake(); this.sound.tap(); set(b.value); mark(); b.blur(); });
      mark();
    };
    const choice = (): (typeof settings)['match'] => settings.match;
    pick('set-level', () => choice().level, (v) => save({ match: { ...choice(), level: LEVELS.find((l) => l === v) ?? 'easy' } }));
    pick('set-minutes', () => String(choice().minutes), (v) => save({ match: { ...choice(), minutes: HALVES.find((m) => String(m) === v) ?? 3 } }));
    pick('set-raider', () => String(choice().raider), (v) => save({ match: { ...choice(), raider: Number(v) } }));
    for (const b of el('quality').querySelectorAll('button')) {
      b.classList.toggle('on', b.value === quality());
      b.addEventListener('click', () => { if (b.value !== quality()) { save({ quality: b.value as Quality }); location.reload(); } });
    }
    for (const [id, name] of [['play', 'Quick match{enter}'], ['guide', 'Guided raid{enter}'], ['start', 'Start{enter}']] as const) this.writer.say(id, name);
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (this.halted) this.halt(false); else if (this.screen === 'play') this.halt(true); }
      else if (e.code === 'Enter' && (document.activeElement as HTMLElement | null)?.tagName !== 'BUTTON') {
        e.preventDefault();
        this.confirm();
      }
    });
  }

  private confirm(): void {
    if (this.halted) el('resume').click();
    else if (this.screen !== 'play') el(MAIN[this.screen]).click();
  }

  private show(screen: Screen): void {
    this.screen = screen;
    this.controls.play(screen === 'play');
    document.body.dataset.screen = screen;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Every move by name, the ones he has done in colour. */
  private open(): void {
    const had = ALL.filter((m) => settings.moves[m]);
    el('book-count').textContent = `${had.length} of ${ALL.length}`;
    el('book-list').replaceChildren(...[...ALL].sort((a, b) => tierOf(a) - tierOf(b)).map((m) => {
      const li = document.createElement('li'), times = settings.moves[m] ?? 0;
      li.dataset.tier = MOVES[m].tier;
      li.classList.toggle('shut', !times);
      const name = document.createElement('b'), how = document.createElement('span');
      name.textContent = times > 1 ? `${MOVES[m].name} \u00d7${times}` : MOVES[m].name;
      how.textContent = MOVES[m].how;
      li.append(name, how);
      return li;
    }));
    this.show('book');
  }

  halt(on: boolean): void {
    this.halted = on;
    this.last = 0;
    document.body.toggleAttribute('data-halted', on);
    const playing = this.screen === 'play';
    this.controls.play(playing && !on);
    el('pause-title').textContent = playing ? 'Paused' : 'Settings';
    this.writer.say('resume', playing ? 'Resume{enter}' : 'Done{enter}');
    el('quit').hidden = !playing;
    this.controls.clear();
    if (on) this.sound.sleep(); else if (playing) this.sound.wake();
  }

  menu(): void {
    this.leave();
    this.sound.sleep();
    this.demo();
    this.show('title');
  }

  private leave(): void {
    this.session = this.lesson = this.drill = this.match = null;
  }

  /** The guided raids come first, once, each before the kind of play it is for. */
  private choose(goal: 'match' | 'five'): void {
    this.goal = goal;
    if (!settings.taught) this.show('brief');
    else if (goal === 'five') this.five();
    else this.show('setup');
  }

  five(): void {
    this.leave();
    this.session = new Session(settings.level);
    this.begin();
  }

  private setup(): void {
    this.leave();
    this.sound.sleep();
    this.demo();
    this.goal = 'match';
    this.show('setup');
    for (const b of el('set-level').querySelectorAll('button')) b.classList.toggle('on', b.value === settings.match.level);
  }

  private kickOff(): void {
    if (settings.guarded) this.play();
    else this.practise();
  }

  /** A whole match, on the clock. */
  play(minutes = settings.match.minutes): void {
    this.leave();
    const { level, raider } = settings.match;
    this.match = new Match(level, minutes, raider);
    this.playing = true;
    this.stand({ ...this.match.options(this.seed++), humanSide: query.has('auto') ? -1 : 0 });
    this.stage.director.portraits = false;
    this.hud.begin(null, true);
    this.show('play');
  }

  practise(): void {
    this.leave();
    this.drill = new Drill();
    this.playing = true;
    this.stand({ seed: this.seed++, difficulty: 'easy', humanSide: 0, humanSlot: HERO, mode: 'lesson', raidingSide: 1, raiderSlot: HERO });
    this.hud.begin(null, false);
    this.show('play');
    this.raid.teach('watch');
  }

  teach(): void {
    this.leave();
    this.lesson = new Lesson();
    this.begin();
  }

  private demo(): void {
    this.playing = false;
    this.stand({ seed: this.seed++, difficulty: 'normal', humanSide: -1, humanSlot: HERO, raiderSlot: HERO, mode: 'raid' });
  }

  private begin(): void {
    const s = this.session;
    this.playing = true;
    this.coach = new Coach();
    this.story = new Story(s?.doOrDie ?? false);
    this.stand({
      seed: this.seed++, difficulty: s?.difficulty ?? 'easy', humanSide: query.has('auto') ? -1 : 0, humanSlot: HERO, raiderSlot: HERO, mode: s ? 'raid' : 'lesson',
      ...s?.carry,
    });
    this.hud.begin(s, false);
    this.show('play');
  }

  private stand(options: RaidOptions): void {
    this.raid?.dispose();
    this.raid = new Raid(this.sim, options);
    this.stage.director.portraits = true;
    this.fresh();
    this.controls.clear();
  }

  /** Everything that starts over with each raid, whether it follows a card or the raid before it. */
  private fresh(): void {
    this.over = 0;
    this.ended = this.verdict = null;
    this.pressing = false;
    this.raidNo = this.raid.view.raidNumber;
    this.run = new Run();
    this.help = this.sprawled = 0;
    this.watch = new Watch();
    this.caller = new Caller();
    this.troupe = new Choreographer(this.motion, this.athletes.map((a) => a.skeleton), this.seed + this.raidNo);
    this.report.begin();
  }

  private onward(): void {
    const { goal } = this;
    if (this.match) { this.pressing = true; this.show('play'); }
    else if (this.drill) { if (this.ended?.result === 'caught') { if (goal === 'match' && settings.taught) this.play(); else this.choose(goal); } else this.practise(); }
    else if (this.lesson) { if (this.ended?.result !== 'escape') this.teach(); else if (goal === 'five') this.five(); else if (settings.guarded) this.show('setup'); else this.practise(); }
    else if (this.session?.over) this.close(this.session);
    else this.begin();
  }

  /** On a phone held upright the whole layout is turned, so the player turns the phone and nothing has to be unlocked. */
  resize(): void {
    const turned = innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches;
    this.controls.turned = turned;
    this.app.classList.toggle('turned', turned);
    this.width = turned ? innerHeight : innerWidth;
    this.height = turned ? innerWidth : innerHeight;
    this.app.style.width = `${this.width}px`;
    this.app.style.height = `${this.height}px`;
    this.app.style.setProperty('--h', `${this.height / 100}px`);
    this.stage.resize(this.width, this.height, devicePixelRatio);
  }

  /** Advances whole ticks, then poses and draws once. */
  advance(ticks: number, draw = true): void {
    const { raid, stage } = this, v = raid.view, side = raid.options.humanSide;
    this.controls.guard(this.playing && side >= 0 && v.raidingSide !== side);
    this.happened.length = 0;
    if (this.playing) stage.director.turn(...this.controls.look(ticks * TICK));
    let dilated = 0;
    for (let i = 0; i < ticks; i++) {
      const own = this.controls.read(stage.cameraYaw, stage.director.swinging);
      if (this.sprawled > 0 && (this.sprawled -= TICK) <= 0) own.swap = true;
      raid.step(!this.playing ? REST : this.pressing && v.tick % 2 ? PRESS : own);
      for (const e of raid.events) this.happened.push(ticks > 1 ? { ...e } : e);
      dilated += v.flow * stage.pace * TICK;
    }
    if (v.raidNumber !== this.raidNo) this.follow(v);
    const real = ticks * TICK, poses = this.troupe.update(v, dilated);
    if (this.playing) this.praise(v, real);
    stage.heat = this.run.heat;
    stage.update(v, this.happened, poses, real);
    this.athletes.forEach((a, i) => {
      const p = v.players[i];
      const { gaze, gazing } = this.troupe.actors[i];
      a.heat = p.raider ? this.run.heat : 0;
      a.lookAt(gazing ? this.gaze.fromArray(gaze) : null);
      a.apply(poses[i], p, dilated, stage.camera);
    });
    if (this.playing) {
      this.sound.update(v, this.happened, real, stage.cameraYaw);
      this.guide(v, real);
      this.hud.update(v, this.happened, this.line, stage.camera, this.width, this.height, real);
      this.story.update(v, this.happened, ticks);
    }
    this.finish(real);
    if (draw) stage.render();
  }

  /** Finds the named moves in what just happened, lights the men up and remembers them. */
  private praise(v: SimView, dt: number): void {
    const found = this.run.update(v, this.happened, dt), guided = this.lesson ?? this.drill;
    for (const e of this.happened) {
      if (e.kind === 'tag') this.athletes[e.target].flash = 1;
      else if (e.kind === 'grab' && e.target === v.me && e.holders === 1 && (settings.hints.held ?? 0) < HELP.times && !guided) {
        save({ hints: { ...settings.hints, held: (settings.hints.held ?? 0) + 1 } });
        this.help = HELP.seconds;
      } else if (e.kind === 'breakFree') this.help = 0;
      else if (e.kind === 'tackleMiss' && e.actor === v.me && !this.drill) this.sprawled = ON_THE_MAT;
    }
    if (!found.length || guided) return;
    this.hud.praise(found);
    this.sound.praise(Math.max(...found.map((f) => tierOf(f.move))));
  }

  /** The next raid of a match has begun by itself. */
  private follow(v: SimView): void {
    this.fresh();
    this.happened.length = 0;
    this.coach = new Coach();
    this.story = new Story(v.doOrDie);
    this.hud.clear();
    if (this.screen === 'end') this.show('play');
  }

  /** Whose raid it is as it begins, and what came of it as it ends. */
  private announce(v: SimView): void {
    const { hud, verdict } = this;
    if (!this.match) { hud.announce('', '', 'plain'); return; }
    if (v.phase === 'intro' || (v.phase === 'raid' && v.time < CALL)) {
      const guards = v.players[v.me >= 0 ? v.me : v.raider].side !== v.raidingSide, man = nameOf(v.raider);
      const must = v.doOrDie ? ' Do-or-die: he must score.' : '';
      hud.announce(guards ? 'You defend' : 'You raid', guards ? `${man}: ${STYLES[v.style].toLowerCase()}.${must}` : v.doOrDie ? `${man}. Do-or-die: you must score.` : `${man} goes in.`, 'plain', guards);
    } else if (verdict && this.screen === 'play') hud.announce(verdict.title, verdict.why, verdict.tone);
    else hud.announce('', '', 'plain');
  }

  /** What the one line on the screen says now. */
  private guide(v: SimView, dt: number): void {
    const { lesson, drill, line, coach } = this, me = v.players[v.raider], own: SimPlayer | undefined = v.players[v.me];
    line.now = false;
    line.want = null;
    if (drill && own) {
      const step = drill.update(v, this.happened, own, dt);
      if (step) this.raid.teach(step);
      line.text = drill.say;
      line.now = drill.now;
      line.want = drill.want;
      return;
    }
    if (own && own.side !== v.raidingSide) {
      this.watch.update(v, this.happened, own, dt);
      this.caller.update(v, this.happened, own, dt);
      line.text = this.caller.say;
      return;
    }
    if (lesson) {
      const step = lesson.update(v, this.happened, me, dt);
      if (step) this.raid.teach(step);
      line.text = lesson.say;
      line.now = lesson.now;
      line.want = lesson.now ? 'dodge' : lesson.part === 'feint' ? 'touch' : lesson.part === 'touch' ? (v.mark >= 0 ? 'touch' : null) : lesson.part === 'done' || lesson.part === 'dodge' ? null : 'moves';
      return;
    }
    coach.update(v, me, dt);
    line.text = v.phase !== 'raid' ? '' : me.act === 'struggle' ? '' : coach.say;
  }

  private finish(real: number): void {
    const v = this.raid.view, { phase } = v;
    for (const e of this.happened) if (e.kind === 'raidEnd') { this.ended = { ...e }; if (this.playing && this.match) this.settle(this.match, this.ended, v); }
    if (this.playing) this.announce(v);
    if (phase !== 'result' && phase !== 'over') return;
    this.over += real;
    if (!this.playing) { if (this.over > 3.5) this.demo(); }
    else if (this.match) { if (this.screen === 'play' && !this.pressing && this.over > BOW && (v.interval || phase === 'over')) this.pause(this.match, v); }
    else if (this.screen === 'play' && this.over > BOW && this.ended) this.tell(this.ended);
  }

  /** Counts a raid of a match and finds the words for it. */
  private settle(match: Match, end: RaidEnd, v: SimView): void {
    const down = v.players.filter((p) => p.onMat && p.side !== v.raidingSide), lost = end.result !== 'escape' && end.result !== 'empty';
    const swept = lost ? v.players.filter((p) => p.onMat && p.side === v.raidingSide).length === 1 : end.result === 'escape' && down.every((p) => p.touched);
    const got = match.finish(end, v, swept), guards = v.raidingSide !== 0, mine = got[0], theirs = got[1];
    const said = guards ? this.watch.explain(end, v) : explain(this.story, end, { result: end.result, mine, theirs, allOut: swept && mine > theirs, back: 0 });
    const title = swept && !said.title.startsWith('All out') ? `All out! ${Math.max(mine, theirs)} to ${mine > theirs ? 'you' : 'them'}` : said.title;
    const why = !guards && end.result === 'empty' ? `No touch, and nobody is out.${this.raid.aftermath.empties === 2 ? ' Your next raid must score.' : ''}` : said.why;
    const { run } = this;
    if (run.found.length) { this.keep(); this.hud.rank(run.rank); }
    this.verdict = { title, why, tone: mine > theirs || (guards && end.result === 'empty') ? 'good' : theirs > mine ? 'bad' : 'plain' };
    void this.report.send(quality(), this.stage.stats.scale, end.result, this.story, { ...said, title, tip: '', word: null }, v.raidNumber);
  }

  /** Half time and full time. */
  private pause(match: Match, v: SimView): void {
    const [mine, theirs] = v.score, full = v.phase === 'over', gap = Math.abs(mine - theirs), { level } = match;
    el('end-match').textContent = full ? 'Full time' : 'Half time';
    el('end-title').textContent = full ? (mine > theirs ? 'You win!' : mine < theirs ? 'They win' : 'A draw') : mine > theirs ? `You lead by ${gap}` : mine < theirs ? `${gap} behind` : 'All level';
    this.scores(mine, theirs);
    el('end-raids').replaceChildren();
    const [a, b] = match.tale;
    el('end-tale').querySelector('tbody')!.replaceChildren(...([['Raid points', 'raidPoints'], ['Tackle points', 'tacklePoints'], ['Raiders stopped', 'stops'], ['All outs', 'allOuts']] as const).map(([name, key]) => {
      const row = document.createElement('tr');
      for (const text of [a[key], name, b[key]]) row.insertCell().textContent = String(text);
      return row;
    }));
    const up = LEVELS[LEVELS.indexOf(level) + 1], won = full && mine > theirs;
    if (won && up) save({ match: { ...settings.match, level: up } });
    el('end-note').textContent = [match.best?.text ?? (full ? '' : 'Nothing big yet.'), full ? (won && up ? `Next match: ${up}.` : mine === theirs ? 'Three extra raids each could not split you.' : '') : 'You change ends now. Your half is still the near one.'].filter(Boolean).join(' ');
    this.writer.say('again', full ? 'Play again{enter}' : 'Second half{enter}');
    this.show('end');
  }

  private scores(mine: number, theirs: number): void {
    const [a, b] = el('end-score').querySelectorAll('b');
    a.textContent = String(mine);
    b.textContent = String(theirs);
  }

  private tell(end: RaidEnd): void {
    const { session, story, lesson } = this;
    const tally: Tally = session?.finish(end.result, this.raid.view.score, this.raid.aftermath) ?? { result: end.result, mine: end.points, theirs: 0, allOut: false, back: 0 };
    const account = explain(story, end, tally);
    void this.report.send(quality(), this.stage.stats.scale, end.result, story, account, session ? session.raids.length : 0);
    if (this.drill) {
      const got = end.result === 'caught';
      if (got) save({ guarded: true });
      this.write(got ? { title: 'That is a tackle', why: 'You stayed out of his reach, waited until he turned his back, and went when the ring was full.', tip: 'He will not turn his back for you in a match. Wait for a miss, a deep step or a short breath, and get round to the side he is not watching.', word: null } : { title: 'He got away', why: 'He was over the line before you had him.', tip: 'One more time.', word: null });
      el('now').textContent = '';
      this.writer.say('next-name', got ? (this.goal === 'match' && settings.taught ? 'Start the match{enter}' : 'Go on{enter}') : 'Try again{enter}');
    } else if (lesson) {
      const home = end.result === 'escape';
      if (home) save({ taught: true });
      this.write(!home ? { title: 'Out of breath', why: 'You had your touch, but the breath ended before you were back over the middle line.', tip: 'One more time: after the dodge, run straight back with {move}', word: null } : { title: 'That is a raid', why: 'Cross, touch, get home on one breath. A point only counts once you are back.', tip: 'Now they play for real: they set bait, close in and shut the way home. Watch them before you go.', word: null });
      el('now').textContent = home ? (this.goal === 'five' ? `Next: five raids to win a match you are losing 0\u2013${Session.deficit(settings.level)}.` : settings.guarded ? '' : 'Next: how to stop one.') : '';
      this.writer.say('next-name', home ? (this.goal === 'five' ? 'Start the match{enter}' : 'Go on{enter}') : 'Try again{enter}');
    } else if (session) {
      this.write(account);
      el('now').textContent = this.standing(session, tally);
      this.writer.say('next-name', session.over ? 'Full time{enter}' : 'Next raid{enter}');
    }
    this.show('after');
  }

  private write(a: Account): void {
    el('what').textContent = a.title;
    el('why').textContent = a.why;
    this.writer.say('tip', a.tip);
    const { run } = this, scored = this.session && run.found.length;
    el('rank').textContent = scored ? run.rank : '';
    const done = new Map<Move, number>();
    if (scored) for (const f of run.found) done.set(f.move, (done.get(f.move) ?? 0) + 1);
    el('found').replaceChildren(...[...done].sort(([x], [y]) => tierOf(y) - tierOf(x)).map(([m, times]) => {
      const li = document.createElement('li');
      li.dataset.tier = MOVES[m].tier;
      li.classList.toggle('new', !settings.moves[m]);
      li.textContent = times > 1 ? `${MOVES[m].name} \u00d7${times}` : MOVES[m].name;
      return li;
    }));
    this.keep();
    const fresh = a.word && !settings.words.includes(a.word) ? a.word : null;
    if (fresh) save({ words: [...settings.words, fresh] });
    el('word').textContent = fresh ? WORDS[fresh] : '';
  }

  /** Adds this raid's moves to the ones he has done before. */
  private keep(): void {
    const moves = { ...settings.moves };
    for (const { move } of this.run.found) moves[move] = (moves[move] ?? 0) + 1;
    save({ moves });
  }

  private standing(s: Session, t: Tally): string {
    const [mine, theirs] = s.score, gap = theirs - mine, raids = s.left === 1 ? 'one raid' : `${s.left} raids`;
    const back = t.back ? ' One of their men comes back.' : '';
    if (s.over) return `${mine}\u2013${theirs}.${back}`;
    const need = gap < 0 ? `You lead ${mine}\u2013${theirs}` : gap === 0 ? `Level at ${mine}\u2013${theirs}` : `${gap} behind`;
    return `${need}, ${raids} left.${s.doOrDie ? ' The next one is do-or-die.' : back}`;
  }

  private close(s: Session): void {
    const best = Math.max(...s.raids.map((r) => r.mine)), level = s.won ? s.level + 1 : s.level, down = Session.deficit(level);
    save({ level });
    el('end-match').textContent = `Match ${s.level + 1}`;
    el('end-title').textContent = s.won ? 'You turned it round' : s.score[0] === s.score[1] ? 'Level at the whistle' : 'They held on';
    this.scores(s.score[0], s.score[1]);
    el('end-tale').querySelector('tbody')!.replaceChildren();
    el('end-raids').replaceChildren(...s.raids.map((r) => {
      const li = document.createElement('li'), b = document.createElement('b');
      li.className = r.mine ? 'good' : r.theirs ? 'bad' : '';
      b.textContent = r.mine ? `+${r.mine}` : r.theirs ? `\u2212${r.theirs}` : '0';
      li.append(b, r.allOut ? 'All out' : r.mine ? 'Home' : { escape: 'Home', caught: 'Caught', breathless: 'No breath', out: 'Out', empty: 'Empty' }[r.result]);
      return li;
    }));
    const short = s.score[1] - s.score[0] + 1;
    el('end-note').textContent = s.won ? `Best raid ${best}. Next they start ${down} ahead, and read you faster.` : `${short} more point${short === 1 ? '' : 's'} would have won it. ${best > 0 ? `Your best raid was worth ${best}.` : 'One touch and straight home is worth a point every time.'}`;
    this.writer.say('again', s.won ? `Match ${level + 1}{enter}` : 'Play it again{enter}');
    this.show('end');
  }

  readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const yes = this.controls.confirm;
    if (yes && !this.confirmed && (this.halted || this.screen !== 'play')) this.confirm();
    this.confirmed = yes;
    if (this.halted) return;
    const passed = this.last ? Math.min(0.1, (now - this.last) / 1000) : TICK, dt = this.help > 0 ? passed * HELP.pace : passed;
    this.help = Math.max(0, this.help - passed);
    if (this.last) this.report.frame(now - this.last);
    this.last = now;
    this.owed += Math.abs(dt - TICK) < 0.003 ? TICK : dt;
    const ticks = Math.min(4, Math.floor(this.owed / TICK + 0.01));
    if (!ticks) return;
    this.owed = Math.max(0, Math.min(this.owed - ticks * TICK, TICK));
    this.advance(ticks);
  };
}

const game = new Game();
declare global { interface Window { game: Game } }
window.game = game;
try {
  await game.load((share) => { el('load-fill').style.scale = `${share} 1`; });
  document.body.dataset.ready = '';
  if (!query.has('step')) requestAnimationFrame(game.frame);
} catch (error) {
  el('load-note').textContent = `Could not start: ${error instanceof Error ? error.message : String(error)}`;
}
