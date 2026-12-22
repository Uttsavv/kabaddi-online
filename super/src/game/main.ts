import { Vector3 } from 'three';
import type { GameEvent, Input, Quality } from '../contract.ts';
import { Athlete, loadAthletes } from '../athlete/index.ts';
import { Choreographer, loadMotion } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import { loadSim, Raid } from '../sim/index.ts';
import type { Difficulty, SimModule } from '../sim/index.ts';
import { Sound } from '../sound/index.ts';
import { Stage } from '../stage/index.ts';
import { Controls } from './input.ts';
import { Hud } from './hud.ts';
import { openPack } from './pack.ts';
import { Report } from './report.ts';

declare const PACK_SIZE: number;

const TICK = 1 / 60;
const REST: Input = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
const LADDER: readonly Difficulty[] = ['easy', 'easy', 'normal', 'normal', 'normal', 'hard'];
const ROSTER = [
  [[0, 7, 'VEER'], [1, 11, 'ARJUN'], [2, 45, 'BHEEMA'], [3, 3, 'JAGGA'], [4, 88, 'DEVRAJ'], [1, 21, 'KARNA'], [3, 10, 'SAMAR']],
  [[2, 4, 'RUDRA'], [1, 9, 'KABIR'], [3, 14, 'BALLU'], [4, 77, 'NEEL'], [3, 6, 'TEJA'], [1, 19, 'IMRAN'], [2, 50, 'BHAIRAV']],
] as const;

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
  private troupe!: Choreographer;
  private athletes: Athlete[] = [];
  private flash = new Float32Array(14);
  private width = 844;
  private height = 390;
  private owed = 0;
  private last = 0;
  private mode: Mode = 'demo';
  private streak = 0;
  private best = Number(localStorage.getItem('super.best') ?? 0);
  private over = 0;
  private seed = Number(query.get('seed')) || (Date.now() & 0xffffff);
  private readonly happened: GameEvent[] = [];
  private readonly gaze = new Vector3();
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
    this.athletes = ROSTER.flatMap((team, side) => team.map(([build, number, name]) => new Athlete(kit, { build, number, name, team: side as 0 | 1 })));
    this.athletes.forEach((a, i) => this.stage.addAthlete(a.object, i < 7 ? 0 : 1));
    await this.stage.warm();
    this.stage.onRestore = async () => {
      const fresh = await loadAthletes('assets/athletes', q);
      for (const a of this.athletes) a.restore(fresh);
    };
    this.start('demo');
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
    this.start('play');
  }

  start(mode: 'demo' | 'play'): void {
    this.mode = mode;
    this.over = 0;
    const human = mode === 'play' && !query.has('auto');
    this.raid?.dispose();
    this.raid = new Raid(this.sim, {
      seed: this.seed++, difficulty: mode === 'demo' ? 'hard' : LADDER[Math.min(this.streak, LADDER.length - 1)],
      humanSide: human ? 0 : -1, humanSlot: 0, mode: 'raid', defenders: 7,
    });
    this.troupe = new Choreographer(this.motion, this.athletes.map((a) => a.skeleton), this.seed);
    this.flash.fill(0);
    this.report.begin();
    this.controls.clear();
    this.hud.teach = this.best < 3;
    this.hud.show(mode === 'play');
    document.body.dataset.mode = mode;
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
      raid.step(this.mode === 'demo' ? REST : this.controls.read(stage.cameraYaw));
      for (const e of raid.events) this.happened.push(ticks > 1 ? { ...e } : e);
      dilated += v.flow * TICK;
    }
    const real = ticks * TICK, poses = this.troupe.update(v, dilated);
    stage.update(v, this.happened, poses, real);
    for (const e of this.happened) if (e.kind === 'tag') this.flash[e.target] = 1;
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
    if (this.mode !== 'demo') this.hud.update(v, this.happened, raid.controlled, stage.camera, this.width, this.height, real);
    this.finish(real);
    if (draw) stage.render();
  }

  private finish(real: number): void {
    for (const e of this.happened) if (e.kind === 'raidEnd' && this.mode === 'play') {
      void this.report.send(quality(), this.stage.stats.scale, e.result, this.raid.view.tags);
      const won = e.result === 'escape';
      this.streak = won ? this.streak + 1 : 0;
      if (this.streak > this.best) localStorage.setItem('super.best', String((this.best = this.streak)));
      el('streak').textContent = won ? `${this.streak} in a row` : this.best ? `Best run: ${this.best} in a row` : 'Go again';
      el('again-label').textContent = won ? 'Next raid' : 'Raid again';
    }
    if (this.raid.view.phase !== 'result' && this.raid.view.phase !== 'over') return;
    this.over += real;
    if (this.mode === 'demo' && this.over > 3.5) this.start('demo');
    else if (this.mode === 'play' && this.over > 1.6) {
      this.mode = 'after';
      document.body.dataset.mode = 'after';
    }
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
