import { Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { RAID_SECONDS } from '../contract.ts';
import type { GameEvent, PlayerView } from '../contract.ts';
import type { SimPlayer, SimView } from '../sim/index.ts';
import type { Writer } from './caps.ts';
import { el } from './dom.ts';
import { chance } from '../stage/floor.ts';
import { MOVES, tierOf } from './moves.ts';
import type { Found } from './moves.ts';
import { nameOf } from './guard.ts';
import { clockText } from './match.ts';
import { RAIDS } from './session.ts';
import type { Session } from './session.ts';

/** A line of text for the player, and which control it is about. */
export interface Line { text: string; now: boolean; want: 'moves' | 'touch' | 'dodge' | 'swap' | null }

const V = new Vector3();
/** The tackle odds in a word, shown under the name of the man he steers. */
const ODDS = { no: '', risky: 'Risky', open: 'Open!' } as const;

/** Stamina a dash takes, and metres from which one still reaches a man. */
const DASH = { legs: 0.21, far: 4.4 } as const;
/** Off balance, so a dash at him pays. */
export const wobbly = (p: SimPlayer): boolean => p.onMat && (p.act === 'stagger' || p.act === 'whiff') && p.open === 1;

/** Seconds each move is left alone before the next one takes its place. */
const POP = 0.8;

function replay(at: HTMLElement): void {
  at.classList.remove('on');
  void at.offsetWidth;
  at.classList.add('on');
}

class Flag {
  private was = false;
  constructor(private readonly at: HTMLElement, private readonly name = 'on') {}
  set(on: boolean): void {
    if (on === this.was) return;
    this.was = on;
    this.at.classList.toggle(this.name, on);
  }
}

class Words {
  private was = '';
  constructor(private readonly at: HTMLElement) {}
  set(text: string): void { if (text !== this.was) this.at.textContent = this.was = text; }
}

export class Hud {
  private readonly root = el('hud');
  private readonly fill = el('breath-fill');
  private readonly breath = el('breath');
  private readonly seconds = new Words(el('seconds'));
  private readonly low = new Flag(this.breath, 'low');
  private readonly last = new Flag(this.breath, 'last');
  private readonly stake = new Words(el('stake'));
  private readonly staked = new Flag(el('stake'));
  private readonly must = new Flag(el('must'));
  private readonly bonus = new Flag(el('bonus'));
  private readonly double = new Flag(el('double'));
  private readonly line = el('line');
  private readonly lined = new Flag(this.line);
  private readonly urgent = new Flag(this.line, 'now');
  private readonly plus = el('plus');
  private readonly missed = el('missed');
  private readonly behind = [...el('behind').querySelectorAll('i')].map((at) => ({ at, on: new Flag(at) }));
  private readonly pull = new Flag(el('free'));
  private readonly steps = [...el('steps').querySelectorAll('li')].map((li) => ({ on: new Flag(li), done: new Flag(li, 'done') }));
  private readonly homeStep = new Words(el('step-home'));
  private readonly legs = [...el('legs').querySelectorAll('b')].map((b) => new Flag(b));
  private readonly popped = el('pop');
  private readonly waiting: Found[] = [];
  private popFor = 0;
  private readonly pullFill = el('pull-fill');
  private readonly touchName = new Words(el('touch-name'));
  private readonly dodgeName = new Words(el('dodge-name'));
  private readonly air = new Words(el('air-name'));
  private readonly count = new Words(el('count'));
  private readonly mine = new Words(el('mine'));
  private readonly theirs = new Words(el('theirs'));
  private readonly guards = new Flag(this.root, 'guards');
  private readonly you = el('you');
  private readonly yours = new Flag(this.you);
  private readonly who = new Words(el('you-name'));
  private readonly call = el('call');
  private readonly called = new Flag(this.call);
  private readonly odds = new Words(el('odds'));
  private onto = -1;
  private since = 0;
  private readonly ready = { touch: new Flag(el('touch'), 'ready'), dodge: new Flag(el('dodge'), 'ready'), burst: new Flag(el('burst'), 'ready'), awaken: new Flag(el('awaken'), 'ready'), swap: new Flag(el('swap'), 'ready') };
  private readonly spent = new Flag(el('burst'), 'spent');
  private readonly lit = new Flag(el('awaken'), 'lit');
  private readonly want = { moves: new Flag(el('moves'), 'want'), touch: new Flag(el('touch'), 'want'), dodge: new Flag(el('dodge'), 'want'), swap: new Flag(el('swap'), 'want') };
  private readonly men: readonly [HTMLElement[], HTMLElement[]];

  constructor(private readonly writer: Writer) {
    const row = (id: string): HTMLElement[] => Array.from({ length: 7 }, () => el(id).appendChild(document.createElement('i')));
    this.men = [row('men-0'), row('men-1')];
    writer.say('touch-cap', '{touch}');
    writer.say('dodge-cap', '{dodge}');
    writer.say('swap-cap', '{swap}');
    writer.say('burst-cap', '{burst}');
    writer.say('awaken-cap', '{awaken}');
    writer.say('free-how', 'Hold {back} and tap {touch}');
  }

  /** `match` is a whole match, `session` the last five raids, neither a lesson. */
  begin(session: Session | null, match: boolean): void {
    this.root.classList.toggle('lesson', !session && !match);
    this.root.classList.toggle('match', match);
    this.clear();
    this.root.classList.remove('quiet');
    this.plus.classList.remove('on');
    if (match) return;
    this.count.set(session ? `Raid ${session.number} of ${RAIDS}` : 'Guided');
    this.mine.set(String(session?.score[0] ?? 0));
    this.theirs.set(String(session?.score[1] ?? 0));
  }

  /** The next raid of a match starts on a clean screen. */
  clear(): void {
    this.root.classList.remove('quiet');
    this.plus.classList.remove('on');
    this.rank('');
    this.popped.classList.remove('on');
    this.waiting.length = this.popFor = 0;
    this.onto = -1;
    this.since = 0;
  }

  /** Shows moves one after another. One that waits is dropped for a rarer one. */
  praise(found: readonly Found[]): void {
    for (const f of found) {
      const last = this.waiting.at(-1);
      if (last && tierOf(last.move) <= tierOf(f.move)) this.waiting.pop();
      this.waiting.push(f);
    }
  }

  private pops(dt: number): void {
    this.popFor -= dt;
    if (this.popFor > 0) return;
    const f = this.waiting.shift();
    if (!f) return;
    const { name, tier } = MOVES[f.move];
    this.popFor = POP;
    this.popped.dataset.tier = el('pop-tier').textContent = tier;
    el('pop-name').textContent = name;
    el('pop-chain').textContent = f.chain > 1 ? `${f.chain} in a row` : '';
    replay(this.popped);
  }

  rank(letter: string): void {
    el('call-rank').textContent = letter;
  }

  /** The one big line between raids, and the small one under it. */
  announce(title: string, why: string, tone: 'plain' | 'good' | 'bad', low = false): void {
    this.called.set(title !== '');
    if (!title) return;
    this.call.dataset.tone = tone;
    this.call.toggleAttribute('data-low', low);
    this.writer.say('call-title', title);
    this.writer.say('call-why', why);
  }

  update(v: SimView, events: readonly GameEvent[], line: Line, camera: PerspectiveCamera, width: number, height: number, dt: number): void {
    const live = v.phase === 'raid', me = v.players[v.me >= 0 ? v.me : v.raider], guards = me.side !== v.raidingSide, held = v.players[v.raider].act === 'struggle' && live, match = this.root.classList.contains('match');
    this.guards.set(guards);
    this.air.set(guards ? 'His breath' : 'Breath');
    if (match) {
      this.count.set(clockText(v));
      this.mine.set(String(v.score[0]));
      this.theirs.set(String(v.score[1]));
    }
    this.fill.style.scale = `${v.breath.toFixed(3)} 1`;
    this.seconds.set(String(Math.ceil(v.breath * RAID_SECONDS)));
    this.low.set(v.breath < 0.34);
    this.last.set(v.breath < 0.17);
    const worth = v.stake;
    this.stake.set(`${worth} to them if he gets home`);
    this.staked.set(guards && worth > 0);
    const at = worth > 0 ? 2 : v.crossedBaulk ? 1 : 0;
    this.steps.forEach((s, i) => { s.on.set(live && i === at); s.done.set(i < at); });
    this.homeStep.set(worth > 0 ? `Get home +${worth}` : 'Get home');
    this.legs.forEach((l, i) => l.set(me.stamina > (i + 0.8) * 0.3));
    this.pops(dt);
    this.must.set(v.doOrDie && !worth);
    this.bonus.set(v.bonusOn && !v.bonusTaken);
    this.double.set(v.superTackleOn);
    for (const p of v.players) this.men[p.side][p.side ? 6 - p.slot : p.slot].className = this.standing(p) ? '' : 'out';
    for (const e of events) if (!guards && (e.kind === 'tag' || e.kind === 'bonus' || e.kind === 'stray')) this.pop(e.x, e.kind === 'tag' ? e.y + 0.5 : 1.8, e.z, camera, width, height);
      else if (e.kind === 'tackleMiss' && guards && e.actor === v.me) replay(this.missed);
      else if (e.kind === 'raidEnd' && !match) this.root.classList.add('quiet');
    const odds = chance(me.hold), has = me.act === 'hold';
    this.touchName.set(guards ? (has ? 'Pull' : 'Tackle') : held ? 'Lunge' : 'Touch');
    this.dodgeName.set(guards ? 'Hop back' : 'Dodge');
    this.ready.touch.set(live && line.want !== 'dodge' && (guards ? has || odds === 'open' : held || v.mark >= 0));
    this.ready.dodge.set(live && (guards ? v.mark === me.id : v.tackler >= 0));
    const able = !me.weary && !me.winded && (me.awake || me.stamina >= DASH.legs);
    this.spent.set(live && !able);
    this.ready.burst.set(live && able && !guards && !held && v.players.some((p) => p.side !== me.side && wobbly(p) && Math.hypot(p.x - me.x, p.z - me.z) < DASH.far));
    this.ready.awaken.set(live && v.fire >= 1);
    this.lit.set(me.awake);
    el('awaken').style.setProperty('--fire', v.fire.toFixed(2));
    this.ready.swap.set(live && line.want === 'swap');
    this.warn(v, me, live && !guards && !held, camera);
    this.name(v, me, guards, camera, width, height, dt);
    this.pull.set(held && !guards);
    if (held) this.pullFill.style.scale = `${v.struggle.toFixed(3)} 1`;
    if (line.text) this.writer.say(this.line, line.text);
    this.lined.set(line.text !== '');
    this.urgent.set(line.now);
    for (const k of ['moves', 'touch', 'dodge', 'swap'] as const) this.want[k].set(line.want === k);
  }

  /** His name over the man he steers: for the whole of a defence, and for a moment when a raid begins. */
  private name(v: SimView, me: SimPlayer, guards: boolean, camera: PerspectiveCamera, width: number, height: number, dt: number): void {
    const changed = me.id !== this.onto;
    this.onto = me.id;
    this.since = changed ? 0 : this.since + dt;
    const show = v.me >= 0 && (v.phase === 'raid' || v.phase === 'intro') && me.onMat && me.act !== 'touched' && me.act !== 'hold' && (guards || this.since < 2.8 && this.root.classList.contains('match'));
    this.yours.set(show);
    this.odds.set(guards && show && v.phase === 'raid' ? ODDS[chance(me.hold)] : '');
    if (!show) return;
    this.who.set(nameOf(me.id));
    V.set(me.x, (me.act === 'down' || me.act === 'whiff' ? 0.8 : 2.25) + me.y, me.z).project(camera);
    this.you.style.translate = `${((V.x * 0.5 + 0.5) * width).toFixed(1)}px ${((0.5 - V.y * 0.5) * height).toFixed(1)}px`;
  }

  /** An arrow round the middle of the screen for every man who comes at him from where he cannot see. */
  private warn(v: SimView, me: SimPlayer, on: boolean, camera: PerspectiveCamera): void {
    let n = 0;
    if (on) for (const p of v.players) {
      if (n >= this.behind.length || p.side === me.side || (p.act !== 'windup' && p.act !== 'tackle')) continue;
      V.set(p.x, 1, p.z).project(camera);
      if (V.z < 1 && Math.abs(V.x) < 0.92) continue;
      const e = camera.matrixWorld.elements, dx = p.x - me.x, dz = p.z - me.z, { at, on: flag } = this.behind[n++];
      at.style.rotate = `${Math.atan2(dx * e[0] + dz * e[2], -(dx * e[8] + dz * e[10])).toFixed(2)}rad`;
      flag.set(true);
    }
    for (; n < this.behind.length; n++) this.behind[n].on.set(false);
  }

  private standing(p: PlayerView): boolean {
    return p.onMat && p.act !== 'touched' && p.act !== 'bench';
  }

  private pop(x: number, y: number, z: number, camera: PerspectiveCamera, width: number, height: number): void {
    V.set(x, y, z).project(camera);
    this.plus.style.translate = `${(V.x * 0.5 + 0.5) * width}px ${(0.5 - V.y * 0.5) * height}px`;
    replay(this.plus);
  }
}
