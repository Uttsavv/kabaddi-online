import { COURT, headingOf } from '../contract.ts';
import type { GameEvent } from '../contract.ts';
import { ROSTER } from '../athlete/roster.ts';
import type { LessonStep, SimPlayer, SimView } from '../sim/index.ts';
import { chance } from '../stage/floor.ts';
import type { RaidEnd } from './session.ts';
import { save, settings } from './settings.ts';

/** Metres in from the midline, and whether he can see a man. */
const depth = (v: SimView, p: SimPlayer): number => p.x * headingOf(v);
const sees = (a: SimPlayer, b: SimPlayer): boolean => {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
  return (Math.cos(a.yaw) * dx + Math.sin(a.yaw) * dz) / d > 0.3;
};
export const nameOf = (id: number): string => ROSTER[id].full.split(' ')[0];

interface Try { readonly odds: number; readonly why: string; readonly at: number }

/** What the raider was giving away, or keeping, when a tackle was started, in words. */
function reading(v: SimView, me: SimPlayer, r: SimPlayer): string {
  const good = me.hold >= 0.6, far = Math.hypot(me.x - r.x, me.z - r.z) > 2.5;
  if (good) {
    if (r.act === 'strike') return 'he had reached and missed';
    if (!sees(r, me)) return 'he was not looking at you';
    if (depth(v, r) > COURT.baulk + 0.7) return 'he had gone too deep';
    if (v.breath < 0.27) return 'he was out of breath';
    if (Math.abs(r.z) > COURT.halfWidth - COURT.lobby - 1.4) return 'he was pinned to the side line';
    return 'he had stopped moving';
  }
  if (far) return 'he was too far away';
  if (r.act === 'feint') return 'his reach was a fake';
  if (depth(v, r) < 2.4) return 'he was one step from his line';
  if (v.time < 5) return 'he had only just come in and was watching for it';
  return sees(r, me) ? 'he was looking straight at you' : 'he still had room to get away';
}

/** What happened while a side with a person in it defended, so that the end can be explained. */
export class Watch {
  private tries: Try[] = [];
  private first = -1;
  private touched = -1;
  private open = 0;
  private struck = false;
  private was = false;
  private helped = false;

  update(v: SimView, events: readonly GameEvent[], me: SimPlayer, dt: number): void {
    const r = v.players[v.raider];
    if (v.phase === 'raid' && r.act !== 'struggle' && me.hold >= 0.6) this.open += dt;
    // The press shows a tick before the body answers, so the reading is taken as the wind-up begins.
    const going = me.act === 'windup';
    if (going && !this.was && r.act !== 'struggle') this.tries.push({ odds: me.hold, why: reading(v, me, r), at: v.time });
    this.was = going;
    for (const e of events) {
      if (e.kind === 'grab') { if (this.first < 0) this.first = e.actor; if (e.actor === me.id) this.helped = true; }
      else if (e.kind === 'breakFree') this.first = -1;
      else if (e.kind === 'tag') { this.touched = e.target; this.struck ||= e.target === me.id || v.players[e.target].human; }
    }
  }

  explain(end: RaidEnd, v: SimView): { title: string; why: string } {
    const last = this.tries.at(-1), raider = nameOf(v.raider), points = end.points > 1 ? ` +${end.points}` : ' +1';
    switch (end.result) {
      case 'caught': {
        const title = (end.superTackle ? 'Super tackle!' : 'Tackled!') + points;
        if (this.first >= 0 && v.players[this.first].human && last) return { title, why: last.odds >= 0.6 ? `You went when ${last.why}.` : 'A risky one, and you held him.' };
        return { title, why: this.helped ? `${this.first >= 0 ? nameOf(this.first) : 'A team mate'} got hold of him and you closed in.` : `${this.first >= 0 ? nameOf(this.first) : 'A team mate'} caught him.` };
      }
      case 'breathless': return { title: `Out of breath!${points}`, why: `You kept ${raider} in until his chant broke.` };
      case 'out': return { title: `${raider} is out!${points}`, why: v.doOrDie ? 'Do-or-die, and he got nothing.' : v.crossedBaulk ? 'He went over the side line.' : 'He never crossed the baulk line.' };
      case 'empty': return { title: 'Nothing for him', why: `You kept your shape and ${raider} went home empty.${v.doOrDie ? '' : ' Two in a row make the next do-or-die.'}` };
      case 'escape': {
        const title = end.superRaid ? `Super raid: ${end.points} to them` : end.points > 1 ? `${end.points} to them` : '1 to them';
        if (this.struck && last && last.odds < 0.6) return { title, why: `You went when ${last.why}, and he touched you.` };
        if (this.struck) return { title, why: 'You stood within his reach. Hop back when your ring turns red.' };
        if (last && last.odds < 0.6) return { title, why: `You went when ${last.why}. Wait for the ring at his feet to fill.` };
        if (last) return { title, why: `Good moment, but ${raider} slipped out of it.` };
        if (this.touched >= 0) return { title, why: this.open > 0.7 ? `The ring was open and nobody went. Then he touched ${nameOf(this.touched)}.` : `He touched ${nameOf(this.touched)} and got home before you were across.` };
        return { title, why: v.bonusTaken ? 'He stood past the bonus line. Go at him when he is that deep.' : 'He got home.' };
      }
    }
  }
}

const HINTS = {
  first: 'He has come for a touch. Stay out of his reach, beside your partner.',
  ring: 'The ring at his feet is filling: a tackle there can hold.',
  back: 'He can touch you here. {dodge}',
  fake: 'That reach was a fake. Do not bite.',
  owed: 'He has his touch. Get between him and the middle line.',
  held: 'He is held! Run in and press {touch}',
  few: 'Three or fewer of you left: a tackle now is worth 2.',
  awaken: 'You are on fire. {awaken} and your next tackle is hard to slip.',
  swap: 'He is over there. {swap} takes the nearest man.',
} as const;
type Hint = keyof typeof HINTS;
const TWICE = 2, SHOWN = 3.2, GAP = 1.6;

/** One short line for a new defender, only when something is new, and no more than twice each. */
export class Caller {
  say = '';
  private clock = -GAP - 1;
  private far = 0;
  private man = -1;
  private off = -1;
  private readonly now = new Set<Hint>();

  update(v: SimView, events: readonly GameEvent[], me: SimPlayer, dt: number): void {
    this.clock -= dt;
    if (this.clock < 0) this.say = '';
    if (v.phase !== 'raid') { this.say = ''; return; }
    const r = v.players[v.raider], gap = Math.hypot(me.x - r.x, me.z - r.z);
    if (events.some((e) => e.kind === 'stray' && e.actor === this.man)) this.off = this.man;
    // He has to know at once which man he is, every time it changes.
    if (this.man >= 0 && this.man !== me.id) {
      this.say = this.off === this.man ? `${nameOf(this.man)} stepped off the court and is out. You are ${nameOf(me.id)} now.` : v.players[this.man].touched ? `${nameOf(this.man)} is out. You are ${nameOf(me.id)} now.` : `You are ${nameOf(me.id)}.`;
      this.clock = 1.8;
      this.man = me.id;
      return;
    }
    this.man = me.id;
    this.far = v.relief >= 0 && gap > 4.5 && depth(v, r) > 3 ? this.far + dt : 0;
    if (r.act === 'struggle') { if (me.act !== 'hold') this.show('held', true); return; }
    if (v.mark === me.id) this.show('back', true);
    if (this.say === HINTS.fake && events.some((e) => e.kind === 'tag')) this.say = '';
    if (events.some((e) => e.kind === 'feint' && e.actor === v.raider) && gap < 3.5) this.show('fake', true);
    if (v.tags > 0) this.show('owed', true);
    if (v.fire >= 1) this.show('awaken');
    if (v.superTackleOn) this.show('few');
    if (v.time < 3) this.show('first');
    if (chance(me.hold) === 'open') this.show('ring');
    if (this.far > 1.5) this.show('swap');
  }

  private show(hint: Hint, urgent = false): void {
    const seen = settings.hints[hint] ?? 0;
    if ((this.clock > -GAP && !urgent) || this.now.has(hint) || seen >= TWICE) return;
    this.now.add(hint);
    save({ hints: { ...settings.hints, [hint]: seen + 1 } });
    this.say = HINTS[hint];
    this.clock = SHOWN;
  }
}

type Part = 'move' | 'hop' | 'wait' | 'go' | 'hold' | 'done';
const STEP: Record<Exclude<Part, 'hold' | 'done'>, LessonStep> = { move: 'watch', hop: 'reach', wait: 'guard', go: 'open' };

/** The guided first defence: stand, hop back, wait, tackle. Nothing moves on until the player has done it. */
export class Drill {
  part: Part = 'move';
  say = '';
  now = false;
  want: 'moves' | 'touch' | 'dodge' | null = 'moves';
  private moved = 0;
  private clock = 0;
  private early = 0;

  /** Returns the sim's part of the lesson when it changes. */
  update(v: SimView, events: readonly GameEvent[], me: SimPlayer, dt: number): LessonStep | null {
    const was = this.part, r = v.players[v.raider];
    this.clock += dt;
    this.early = Math.max(0, this.early - dt);
    if (Math.hypot(me.vx, me.vz) > 0.8) this.moved += dt;
    for (const e of events) {
      if (e.kind === 'raidEnd') this.part = 'done';
      else if (e.kind === 'grab') this.part = 'hold';
    }
    if (this.part === 'move' && this.moved > 0.5 && this.clock > 2.5) this.part = 'hop';
    else if (this.part === 'hop' && me.act === 'dodge') { if (r.act === 'strike') this.part = 'wait'; }
    else if (this.part === 'wait') { if (me.act === 'windup') this.early = 2.5; if (this.clock > 5 && !this.early) this.part = 'go'; }
    if (this.part !== was) this.clock = 0;
    const reaching = this.part === 'hop' && r.act === 'strike', near = me.hold >= 0.6;
    this.now = reaching || (this.part === 'go' && near);
    this.want = reaching ? 'dodge' : this.part === 'go' ? (near ? 'touch' : 'moves') : this.part === 'hold' ? 'touch' : this.part === 'move' ? 'moves' : null;
    this.say = this.part === 'move' ? `You are ${nameOf(me.id)}. Hold the line with your team. Move with {move}`
      : this.part === 'hop' ? (reaching ? 'He is reaching for you. Get out: {dodge}' : 'Here he comes. If he touches you, you are out.')
      : this.part === 'wait' ? (this.early ? 'Too soon. He saw you coming and stepped away.' : 'He missed. Now wait: he is facing you, and the ring at his feet is empty.')
      : this.part === 'go' ? (near ? 'The ring is full. {touch} now!' : 'He turned his back. Go close, until the ring at his feet is full.')
      : this.part === 'hold' ? 'You have him! Keep pressing {touch} to hold on.' : '';
    return this.part === was || this.part === 'done' || this.part === 'hold' ? null : STEP[this.part];
  }
}
