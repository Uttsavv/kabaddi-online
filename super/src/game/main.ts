import { Vector3 } from 'three';
import { TICK } from '../contract.ts';
import type { GameEvent, Input, Quality } from '../contract.ts';
import { Athlete, loadAthletes } from '../athlete/index.ts';
import { HERO, ROSTER } from '../athlete/roster.ts';
import { Choreographer, loadMotion } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import { loadSim, Raid } from '../sim/index.ts';
import type { RaidOptions, SimModule, SimView } from '../sim/index.ts';
import { Sound } from '../sound/index.ts';
import { Stage } from '../stage/index.ts';
import { WAYS, Writer } from './caps.ts';
import type { Action } from './caps.ts';
import { el } from './dom.ts';
import { Hud } from './hud.ts';
import type { Line } from './hud.ts';
import { Controls } from './input.ts';
import { openPack } from './pack.ts';
import { Report } from './report.ts';
import { Session } from './session.ts';
import type { RaidEnd, Tally } from './session.ts';
import { save, settings } from './settings.ts';
import { Story, WORDS, explain } from './story.ts';
import type { Account } from './story.ts';
import { Coach, Lesson } from './teach.ts';

declare const PACK_SIZE: number;

const REST: Input = { moveX: 0, moveZ: 0, touch: false, dodge: false };
/** Seconds the end of a raid is left alone before the card comes up. */
const BOW = 1.5;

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

type Screen = 'title' | 'brief' | 'play' | 'after' | 'end';
const MAIN: Record<Exclude<Screen, 'play'>, string> = { title: 'play', brief: 'guide', after: 'next', end: 'again' };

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
  private coach = new Coach();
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
      play: () => { if (settings.taught) this.match(); else this.show('brief'); },
      learn: () => this.show('brief'), setup: () => this.halt(true), guide: () => this.teach(),
      skip: () => { save({ taught: true }); this.match(); },
      next: () => this.onward(), again: () => this.match(), leave: () => this.menu(), halt: () => this.halt(true),
      resume: () => this.halt(false), quit: () => { this.halt(false); this.menu(); },
    };
    for (const [id, run] of Object.entries(press)) el(id).addEventListener('click', () => { this.sound.wake(); this.sound.tap(); run(); });
    el('after').addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button')) el('next').click(); });
    for (const id of ['volume', 'music'] as const) {
      const slide = el<HTMLInputElement>(id);
      slide.value = String(settings[id] * 100);
      this.sound[id] = settings[id];
      slide.addEventListener('input', () => { this.sound[id] = Number(slide.value) / 100; save({ [id]: this.sound[id] }); });
    }
    for (const b of el('quality').querySelectorAll('button')) {
      b.classList.toggle('on', b.value === quality());
      b.addEventListener('click', () => { if (b.value !== quality()) { save({ quality: b.value as Quality }); location.reload(); } });
    }
    for (const [id, name] of [['play', 'Play{enter}'], ['guide', 'Guided raid{enter}']] as const) this.writer.say(id, name);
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
    document.body.dataset.screen = screen;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  halt(on: boolean): void {
    this.halted = on;
    this.last = 0;
    document.body.toggleAttribute('data-halted', on);
    const playing = this.screen === 'play';
    el('pause-title').textContent = playing ? 'Paused' : 'Settings';
    this.writer.say('resume', playing ? 'Resume{enter}' : 'Done{enter}');
    el('quit').hidden = !playing;
    this.controls.clear();
    if (on) this.sound.sleep(); else if (playing) this.sound.wake();
  }

  menu(): void {
    this.session = this.lesson = null;
    this.sound.sleep();
    this.demo();
    this.show('title');
  }

  match(): void {
    this.lesson = null;
    this.session = new Session(settings.level);
    this.begin();
  }

  teach(): void {
    this.session = null;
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
    this.hud.begin(s);
    this.show('play');
  }

  private stand(options: RaidOptions): void {
    this.over = 0;
    this.ended = null;
    this.raid?.dispose();
    this.raid = new Raid(this.sim, options);
    this.troupe = new Choreographer(this.motion, this.athletes.map((a) => a.skeleton), this.seed);
    this.report.begin();
    this.controls.clear();
  }

  private onward(): void {
    if (this.lesson) { if (this.ended?.result === 'escape') this.match(); else this.teach(); }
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
    const { raid, stage } = this, v = raid.view;
    this.happened.length = 0;
    let dilated = 0;
    for (let i = 0; i < ticks; i++) {
      raid.step(this.playing ? this.controls.read(stage.cameraYaw) : REST);
      for (const e of raid.events) this.happened.push(ticks > 1 ? { ...e } : e);
      dilated += v.flow * stage.pace * TICK;
    }
    const real = ticks * TICK, poses = this.troupe.update(v, dilated);
    stage.update(v, this.happened, poses, real);
    this.athletes.forEach((a, i) => {
      const p = v.players[i];
      const { gaze, gazing } = this.troupe.actors[i];
      a.lookAt(gazing ? this.gaze.fromArray(gaze) : null);
      a.apply(poses[i], p, dilated, stage.camera);
    });
    if (this.playing) {
      this.sound.update(v, this.happened, real, stage.cameraYaw);
      this.guide(v, real);
      this.hud.update(v, this.happened, this.line, stage.camera, this.width, this.height);
      this.story.update(v, this.happened, ticks);
    }
    this.finish(real);
    if (draw) stage.render();
  }

  /** What the one line on the screen says now. */
  private guide(v: SimView, dt: number): void {
    const { lesson, line, coach } = this, me = v.players[v.raider];
    line.now = false;
    line.want = null;
    if (lesson) {
      const step = lesson.update(v, this.happened, me, dt);
      if (step) this.raid.teach(step);
      line.text = lesson.say;
      line.now = lesson.now;
      line.want = lesson.now ? 'dodge' : lesson.part === 'feint' ? 'touch' : lesson.part === 'touch' ? (v.mark >= 0 ? 'touch' : null) : lesson.part === 'done' || lesson.part === 'dodge' ? null : 'moves';
      return;
    }
    coach.update(v, me, dt);
    line.text = v.phase !== 'raid' ? '' : me.act === 'struggle' ? 'Held! Push for home, keep pressing {touch}' : coach.say;
  }

  private finish(real: number): void {
    for (const e of this.happened) if (e.kind === 'raidEnd') this.ended = { ...e };
    const { phase } = this.raid.view;
    if (phase !== 'result' && phase !== 'over') return;
    this.over += real;
    if (!this.playing) { if (this.over > 3.5) this.demo(); }
    else if (this.screen === 'play' && this.over > BOW && this.ended) this.tell(this.ended);
  }

  private tell(end: RaidEnd): void {
    const { session, story, lesson } = this;
    const tally: Tally = session?.finish(end.result, this.raid.view.score, this.raid.aftermath) ?? { result: end.result, mine: end.points, theirs: 0, allOut: false, back: 0 };
    const account = explain(story, end, tally);
    void this.report.send(quality(), this.stage.stats.scale, end.result, story, account, session ? session.raids.length : 0);
    if (lesson) {
      const home = end.result === 'escape';
      if (home) save({ taught: true });
      this.write(!home ? { title: 'Out of breath', why: 'You had your touch, but the breath ended before you were back over the middle line.', tip: 'One more time: after the dodge, run straight back with {move}', word: null } : { title: 'That is a raid', why: 'Cross, touch, get home on one breath. A point only counts once you are back.', tip: 'Now they play for real: they set bait, close in and shut the way home. Watch them before you go.', word: null });
      el('now').textContent = home ? `Next: five raids to win a match you are losing 0\u2013${Session.deficit(settings.level)}.` : '';
      this.writer.say('next-name', home ? 'Start the match{enter}' : 'Try again{enter}');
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
    const fresh = a.word && !settings.words.includes(a.word) ? a.word : null;
    if (fresh) save({ words: [...settings.words, fresh] });
    el('word').textContent = fresh ? WORDS[fresh] : '';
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
    const [mine, theirs] = el('end-score').querySelectorAll('b');
    mine.textContent = String(s.score[0]);
    theirs.textContent = String(s.score[1]);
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
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : TICK;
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
