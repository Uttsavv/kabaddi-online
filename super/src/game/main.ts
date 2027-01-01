import { Vector2, Vector3 } from 'three';
import type { GameEvent, PlayerView, Quality } from '../contract.ts';
import { Athlete, loadAthletes } from '../athlete/index.ts';
import { HERO, ROSTER } from '../athlete/roster.ts';
import { Choreographer, loadMotion } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import { loadSim, Raid } from '../sim/index.ts';
import type { Difficulty, RaidOptions, SimModule } from '../sim/index.ts';
import { Sound } from '../sound/index.ts';
import { Stage } from '../stage/index.ts';
import { JOINT } from '../stage/shades.ts';
import { aside } from './aside.ts';
import type { Figure } from './aside.ts';
import { Controls } from './input.ts';
import { Hud } from './hud.ts';
import { openPack } from './pack.ts';
import { Reel } from './reel.ts';
import type { Clip } from './reel.ts';
import { Report } from './report.ts';

declare const PACK_SIZE: number;

const TICK = 1 / 60;
/** Everyone starts at the bottom. A won match goes up a step and a lost one comes down, but never back to the first. */
const LADDER: readonly (readonly [Difficulty, Required<RaidOptions>['raiderSkill']])[] = [['first', 'basher'], ['easy', 'basher'], ['easy', 'competent'], ['normal', 'basher'], ['normal', 'competent'], ['hard', 'expert']];
const RAIDS = 6;
/** The highest a +1 may start, in screen heights: clear of the score and the points under it. */
const SCORE_ROW = 0.65;
/** Ticks of unseen play searched for highlights at a time while loading. */
const SCOUT = 2000;
const RANK = 'super.rank';

const query = new URLSearchParams(location.search);
const el = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found;
};
const bytes = async (url: string): Promise<ArrayBuffer> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
};
const quality = (): Quality => {
  const asked = query.get('quality');
  if (asked === 'low' || asked === 'medium' || asked === 'high') return asked;
  return matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
};

type Mode = 'demo' | 'play' | 'after';

class Game {
  private readonly app = el('app');
  readonly stage: Stage;
  readonly controls: Controls;
  readonly hud = new Hud();
  readonly sound = new Sound();
  private readonly report = new Report();
  raid!: Raid;
  private sim!: SimModule;
  private motion!: MotionDb;
  private reel!: Reel;
  private clip: Clip | null = null;
  private clipTick = 0;
  private troupe!: Choreographer;
  private athletes: Athlete[] = [];
  private flash = new Float32Array(14);
  private width = 844;
  private height = 390;
  private owed = 0;
  private last = 0;
  private mode: Mode = 'demo';
  private seed = Number(query.get('seed')) || (Date.now() & 0xffffff);
  private readonly happened: GameEvent[] = [];
  private readonly gaze = new Vector3();
  private touched = -1;
  /** The side of him the +1 stands on, or 0 until it is chosen. */
  private beside: -1 | 0 | 1 = 0;
  private readonly spot = new Vector2();
  private readonly ahead = new Vector2();
  paused = false;

  constructor() {
    const q = quality();
    this.stage = new Stage(el('view') as HTMLCanvasElement, q);
    this.controls = new Controls(el('field'));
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
    this.athletes = ROSTER.map((p) => new Athlete(kit, p));
    this.athletes.forEach((a, i) => this.stage.addAthlete(a.object, i < 7 ? 0 : 1));
    await this.stage.warm();
    this.stage.onRestore = async () => {
      const fresh = await loadAthletes('assets/athletes', q);
      for (const a of this.athletes) a.restore(fresh);
    };
    this.reel = new Reel(this.sim);
    while (!this.reel.done) {
      this.reel.scout(SCOUT);
      await new Promise((next) => { setTimeout(next); });
    }
    this.showreel();
    this.resize();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { this.last = 0; if (document.hidden) this.sound.sleep(); });
    el('play').addEventListener('click', () => this.play());
    el('again').addEventListener('click', () => this.play());
    addEventListener('keydown', (e) => { if (e.code === 'Enter' && this.mode !== 'play') this.play(); });
  }

  private play(): void {
    this.sound.wake();
    this.sound.cue(this.mode === 'after' ? 'again' : 'start');
    this.start();
  }

  private get rank(): number {
    return Math.min(LADDER.length - 1, Math.max(0, Number(localStorage.getItem(RANK)) || 0));
  }

  /** Cuts to the next highlight. */
  private showreel(): void {
    const clip = this.reel.next(), { director } = this.stage;
    this.clip = clip;
    this.open(clip.options);
    this.raid.restore(clip.snapshot);
    for (this.clipTick = 0; this.clipTick < clip.from; this.clipTick++) {
      this.raid.step(clip.inputs[this.clipTick]!);
      this.troupe.update(this.raid.view, this.raid.view.flow * TICK);
    }
    director.film = clip.film;
    this.stage.reset();
    this.hud.show(false);
    document.body.dataset.mode = this.mode = 'demo';
  }

  private open(options: RaidOptions): void {
    this.touched = -1;
    this.raid?.dispose();
    this.raid = new Raid(this.sim, options);
    this.troupe = new Choreographer(this.motion, this.athletes.map((a) => a.skeleton), options.seed);
    this.flash.fill(0);
  }

  start(): void {
    this.clip = this.stage.director.film = null;
    this.stage.reset();
    const [difficulty, raiderSkill] = LADDER[this.rank]!;
    this.open({
      seed: this.seed++, difficulty, raiderSkill,
      humanSide: query.has('auto') ? -1 : 0, humanSlot: HERO, mode: 'match', raids: RAIDS, defenders: 7,
    });
    this.report.begin();
    this.controls.clear();
    this.hud.show(true);
    document.body.dataset.mode = this.mode = 'play';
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
    if (this.clip && this.clipTick + ticks > this.clip.to) this.showreel();
    const { raid, stage, clip } = this, v = raid.view;
    this.happened.length = 0;
    let dilated = 0;
    const before = v.raidNumber;
    for (let i = 0; i < ticks; i++) {
      raid.step(clip ? clip.inputs[this.clipTick++]! : this.controls.read(stage.cameraYaw));
      for (const e of raid.events) this.happened.push(ticks > 1 ? { ...e } : e);
      dilated += v.flow * TICK;
    }
    if (v.raidNumber !== before) this.flash.fill(0);
    stage.follow = clip ? -1 : raid.controlled;
    if (clip) stage.director.filmTick = clip.film.take.from + this.clipTick - clip.from;
    const real = ticks * TICK, poses = this.troupe.update(v, dilated);
    stage.update(v, this.happened, poses, real);
    for (const e of this.happened) if (e.kind === 'tag') this.flash[e.target] = 0.35;
    this.athletes.forEach((a, i) => {
      const p = v.players[i];
      const { gaze, gazing } = this.troupe.actors[i];
      a.lookAt(gazing ? this.gaze.fromArray(gaze) : null);
      this.flash[i] = Math.max(0, this.flash[i] - real * 15);
      a.uniforms.uFlash.value.w = this.flash[i];
      a.apply(poses[i], p, dilated, stage.camera);
    });
    const eye = stage.camera.matrixWorld.elements;
    this.sound.update(v, this.happened, stage.heartbeat, real, Math.atan2(-eye[10], -eye[8]));
    const cue = this.mode === 'play' ? this.hud.update(v, this.happened, raid.controlled, stage.cameraYaw) : null;
    stage.target = cue?.target ?? -1;
    const foe = v.players[v.raider]!, up = (poses[v.raider]?.world[JOINT.head + 1] ?? 1.6) + 0.42;
    this.hud.follow(cue !== null && v.phase === 'raid' && !foe.human && stage.project(foe.x, up, foe.z, this.spot) ? this.spot : null, this.width, this.height);
    const own = v.players[raid.controlled];
    this.hud.hail(cue && own && stage.project(own.x, (poses[own.id]?.world[JOINT.head + 1] ?? 1.6) + 0.3, own.z, this.spot) ? this.spot : null, this.width, this.height);
    for (const e of this.happened) if (e.kind === 'tag' && cue && v.players[e.actor]?.human) { this.touched = e.target; this.beside = 0; this.hud.pop(); }
    const hit = v.players[this.touched], at = hit && v.phase === 'raid' ? this.figure(hit) : null;
    if (at) {
      const rivals = this.beside ? [] : v.players.flatMap((p) => (p.onMat && p !== hit ? this.figure(p) ?? [] : []));
      const place = aside(at, rivals, this.beside || (at.x < (this.figure(foe)?.x ?? 0) ? -1 : 1), SCORE_ROW, this.width / this.height);
      this.beside = place.side;
      this.hud.popAt(place, this.height);
    } else if (hit) this.hud.popAt(null, this.height);
    this.guide(cue?.way ?? null);
    this.finish();
    if (draw) stage.render();
  }

  private figure(p: PlayerView): Figure | null {
    const { stage, spot } = this, tall = (this.troupe.actors[p.id]?.body.pose.world[JOINT.head + 1] ?? 1.6) + 0.15;
    if (!stage.project(p.x, tall, p.z, spot) || spot.x < 0 || spot.x > 1) return null;
    const x = (spot.x * this.width) / this.height, top = spot.y;
    return stage.project(p.x, 0, p.z, spot) ? { x, top, foot: spot.y } : null;
  }

  /** Points the way from the player's feet, kept on the screen when his feet are not. */
  private guide(way: number | null): void {
    const { spot, ahead, stage, width, height } = this, own = this.raid.view.players[this.raid.controlled];
    if (way === null || !own || !stage.project(own.x, 0, own.z, spot) || !stage.project(own.x + Math.cos(way) * 1.2, 0, own.z + Math.sin(way) * 1.2, ahead)) { this.hud.lead(null, 0, 0); return; }
    const x = ahead.x * width, y = (1 - ahead.y) * height, edge = height * 0.1;
    this.hud.lead(Math.atan2(y - (1 - spot.y) * height, x - spot.x * width), Math.min(width - edge, Math.max(edge, x)), Math.min(height - edge, Math.max(edge, y)));
  }

  private finish(): void {
    for (const e of this.happened) if (e.kind === 'raidEnd' && this.mode === 'play') {
      void this.report.send(quality(), this.stage.stats.scale, e.result, this.raid.view.tags);
    }
    const v = this.raid.view;
    if (this.mode === 'play' && v.phase === 'over') this.settle(v.score[0], v.score[1]);
  }

  private settle(us: number, them: number): void {
    const won = us > them;
    localStorage.setItem(RANK, String(won ? Math.min(LADDER.length - 1, this.rank + 1) : Math.max(Math.min(1, this.rank), this.rank - (us < them ? 1 : 0))));
    const verdict = won ? 'You win' : us < them ? 'You lose' : 'Level';
    el('verdict').textContent = verdict;
    el('again').ariaLabel = won ? 'Next match' : 'Play again';
    this.mode = 'after';
    document.body.dataset.mode = 'after';
  }

  readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    if (this.paused) return;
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
