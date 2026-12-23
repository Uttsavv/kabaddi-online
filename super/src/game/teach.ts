import { COURT } from '../contract.ts';
import type { GameEvent, PlayerView } from '../contract.ts';
import type { LessonStep, SimView } from '../sim/index.ts';
import { wobbly } from './hud.ts';
import { save, settings } from './settings.ts';

type Part = 'walk' | 'cross' | 'baulk' | 'feint' | 'touch' | 'out' | 'dodge' | 'home' | 'done';
const STEP: Record<Exclude<Part, 'done'>, LessonStep> = { walk: 'wait', cross: 'wait', baulk: 'wait', feint: 'wait', touch: 'offer', out: 'wait', dodge: 'tackle', home: 'home' };

const SAY: Record<Exclude<Part, 'done'>, string> = {
  walk: 'Number 7 in orange is you. Move with {move}',
  cross: 'Go up the mat and over the middle line.',
  baulk: 'Now the next line, the baulk line. A raid only counts past it.',
  feint: 'Fake him first. From out here, press {touch}',
  touch: 'He bit! Get close to one. When his feet are marked, press {touch}',
  out: 'Touched! His hand is up: he is out.',
  dodge: 'Now the others try to hold you here. Wait for it...',
  home: 'He missed! Run home, back over the middle line!',
};
const NOW = 'Here he comes. Press {dodge} now!', FAR = 'Too far away. Step closer, then press {touch}';
const SAVOUR = 2;

/** The guided first raid: one thing at a time, and nothing moves on until the player has done it. */
export class Lesson {
  part: Part = 'walk';
  say: string = SAY.walk;
  /** He is about to dive, and the sim holds him there until the player dodges. */
  now = false;
  private moved = 0;
  private pause = 0;

  /** Returns the sim's part of the lesson when it changes. */
  update(v: SimView, events: readonly GameEvent[], me: PlayerView, dt: number): LessonStep | null {
    const was = this.part;
    if (Math.hypot(me.vx, me.vz) > 0.8) this.moved += dt;
    this.pause = Math.max(0, this.pause - dt);
    for (const e of events) {
      if (e.kind === 'tag') { this.part = 'out'; this.pause = SAVOUR; }
      else if (e.kind === 'feint' && this.part === 'feint') this.part = 'touch';
      else if (e.kind === 'feint' && this.part === 'touch') this.pause = 2.5;
      else if (e.kind === 'perfect' && this.part === 'dodge') this.part = 'home';
      else if (e.kind === 'raidEnd') this.part = 'done';
    }
    if (this.part === 'out' && !this.pause) this.part = 'dodge';
    if (this.part === 'walk' && this.moved > 0.4) this.part = 'cross';
    if (this.part === 'cross' && me.x > 0.3) this.part = 'baulk';
    if (this.part === 'baulk' && v.crossedBaulk) this.part = 'feint';
    this.now = this.part === 'dodge' && v.tackler >= 0 && v.players[v.tackler].actTime > 0.5;
    this.say = this.part === 'done' ? '' : this.now ? NOW : this.part === 'touch' && this.pause && v.mark < 0 ? FAR : SAY[this.part];
    return this.part === was || this.part === 'done' ? null : STEP[this.part];
  }
}

const HINTS = {
  first: 'Past the baulk line, one touch, and home. One is a good raid.',
  bonus: 'Six or more men on the mat: a foot over the bonus line is worth 1.',
  bait: 'That corner\u2019s foot is bait. Feint first: {touch} from a step away.',
  squeeze: 'The chain is closing in. Cut inside, or duck under: {dodge}',
  dash: 'He wants to push you over the side line. Come inside.',
  gate: 'They are shutting the way home. Go now, round the end.',
  box: 'Three or fewer left: if they catch you, it is worth 2.',
  awaken: 'You are on fire. {awaken} for five seconds of speed, but you are worn out after.',
  burst: 'He is off balance! {burst} in and touch him.',
  slip: 'A set man meets a dash. {burst} at him, then {dodge} as he comes.',
  doOrDie: 'Do-or-die: two empty raids, so this one must score.',
} as const;
type Hint = keyof typeof HINTS;
const TWICE = 2, SHOWN = 4.5, GAP = 3;

/** One line, only when something is new, and no more than twice each. */
export class Coach {
  say = '';
  private clock = -GAP - 1;
  private readonly now = new Set<Hint>();

  update(v: SimView, me: PlayerView, dt: number): void {
    this.clock -= dt;
    if (this.clock < 0) this.say = '';
    if (v.phase !== 'raid' || me.act === 'struggle' || this.clock > -GAP) return;
    const deep = me.x * (v.raidingSide ? -1 : 1);
    if (v.doOrDie) this.show('doOrDie');
    if (v.time < 3) this.show('first');
    if (v.fire >= 1) this.show('awaken');
    if (v.players.some((p) => wobbly(p) && Math.hypot(p.x - me.x, p.z - me.z) < 4)) this.show('burst');
    if (settings.hints.burst && v.crossedBaulk && !v.tags && v.time > 5) this.show('slip');
    if (v.play !== 'shape' && deep > 0) this.show(v.play);
    if (v.bonusOn && !v.bonusTaken && !v.tags && deep > COURT.baulk - 1) this.show('bonus');
  }

  private show(hint: Hint): void {
    const seen = settings.hints[hint] ?? 0;
    if (this.clock > -GAP || this.now.has(hint) || seen >= TWICE) return;
    this.now.add(hint);
    save({ hints: { ...settings.hints, [hint]: seen + 1 } });
    this.say = HINTS[hint];
    this.clock = SHOWN;
  }
}
