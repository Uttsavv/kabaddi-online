import { COURT, TICK } from '../contract.ts';
import type { GameEvent } from '../contract.ts';
import { BREATH, READS } from '../sim/abi.ts';
import type { SimPlayer, SimView } from '../sim/index.ts';

const el = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found;
};

type Role = 'raid' | 'defend' | 'held' | 'hold';
type Button = 'attack' | 'evade' | 'power';
const BUTTONS: readonly Button[] = ['attack', 'evade', 'power'];
/** What the big button does in each role. Dodge and power are the same all match. */
const MOVES = { raid: 'touch', defend: 'grab', held: 'twist', hold: 'squeeze' } as const satisfies Record<Role, string>;
type Move = (typeof MOVES)[Role] | 'dodge' | 'power';
const NAMES: Record<Move, string> = { touch: 'Touch', grab: 'Grab', twist: 'Break free', squeeze: 'Squeeze', dodge: 'Dodge', power: 'Power' };
/** A button carries its name until its move has worked this often. */
const PRACTICE = 3;
const SKILLS = ['touch', 'home', 'fake', 'dodge', 'grab', 'power', 'move'] as const;
type Skill = (typeof SKILLS)[number];
const KNOWN = 'super.learned', PRACTISED = 'super.practised', TURNS = 'super.turns';
/** What each kind of raid is called, until it has come round this often. */
const TURN = { raid: 'Raid', defend: 'Defend' } as const;
const FAMILIAR = 4;

type End = Extract<GameEvent, { kind: 'raidEnd' }>;
/** What a new player is shown: a button to press, whether to hold it, and where to steer. */
interface Lesson { ask?: Button; hold?: boolean; toward?: readonly [x: number, z: number] }

/** What the floor should show: the player a touch or grab would land on, or -1, and a heading to go along. */
interface Cue { target: number; way: number | null }

/** Where the +1 may start, as a share of the height: clear of the score and the points under it. */
const SCORE_ROW = 0.35;
const GRAB = 1.75, SQUAD = 7;
/** Seconds of warning the dodge button shows, and the share of his wind a safe dodge takes. */
const SOON = 0.55, SPENT = 0.28;
/** Seconds of moving after which the keys for it go away. */
const STROLL = 6;
/** How close to the end of a pull a twist still works, as a share of it. */
const BEAT = 0.8;
/** A raider this near the middle line can step home before anyone gets a grip. */
const SHALLOW = 1.4;

const toggle = (node: Element, name: string, on: boolean): void => { node.classList.toggle(name, on); };
const replay = (node: HTMLElement, name: string): void => {
  node.classList.remove(name);
  void node.offsetWidth;
  node.classList.add(name);
};

/** Icons, numbers, colour and motion. No words from the first raid to the last. */
export class Hud {
  private readonly root = el('hud');
  private readonly alarm = el('alarm');
  private readonly breath = el('breath-fill');
  private readonly breathBox = el('breath');
  private readonly breathCount = el('breath-count');
  private readonly teams = [...document.querySelectorAll<HTMLElement>('.team')].map((team) => ({
    points: team.querySelector('b')!,
    men: Array.from({ length: SQUAD }, () => team.querySelector('.men')!.appendChild(document.createElement('i'))),
  }));
  /** Points that count only if you get home. */
  private readonly promised = el('promised');
  private readonly raids = el('raids');
  private readonly points = el('points');
  private readonly pads: Record<Button, HTMLElement> = { attack: el('attack'), evade: el('evade'), power: el('power') };
  private readonly reads = [...document.querySelectorAll('.read')];
  private readonly wasd = el('wasd');
  /** Seconds he has been on the move. */
  private moved = 0;
  private readonly beat = el('beat');
  private readonly closing = el('closing');
  private readonly pull = el('pull');
  private readonly pullFill = el('pull-fill');
  private readonly nudge = el('nudge');
  private readonly way = el('way');
  private readonly foe = el('foe');
  private readonly popped = el('pop');
  private readonly turn = el('turn');
  private raidNumber = 0;
  private turns = Number(localStorage.getItem(TURNS)) || 0;
  private seconds = -1;
  private pending = -1;
  private shown = '';
  private role: Role | null = null;
  private result: End['result'] = 'empty';
  private readonly practised: Record<Move, number> = { touch: 0, grab: 0, twist: 0, squeeze: 0, dodge: 0, power: 0, ...JSON.parse(localStorage.getItem(PRACTISED) ?? '{}') as Partial<Record<Move, number>> };
  /** What the player has already done, so each lesson shows until it is learnt and never again. */
  private readonly learned = new Set<Skill>(SKILLS.filter((s) => (localStorage.getItem(KNOWN) ?? '').split(' ').includes(s)));

  constructor() {
    this.name('evade', 'dodge');
    this.name('power', 'power');
  }

  private name(b: Button, move: Move): void {
    const label = this.pads[b].querySelector('.name')!;
    label.textContent = NAMES[move];
    toggle(this.pads[b], 'named', this.practised[move] < PRACTICE);
  }

  private practise(move: Move): void {
    this.practised[move]++;
    localStorage.setItem(PRACTISED, JSON.stringify(this.practised));
    if (move === 'dodge' || move === 'power') this.name(move === 'dodge' ? 'evade' : 'power', move);
    else if (this.role && MOVES[this.role] === move) this.name('attack', move);
  }

  show(on: boolean): void {
    toggle(this.root, 'on', on);
    this.alarm.className = '';
    this.points.classList.remove('on');
    this.shown = '';
    this.pending = this.seconds = -1;
    this.raidNumber = 0;
    this.turn.classList.remove('on');
  }

  private learn(s: Skill): void {
    if (this.learned.has(s)) return;
    this.learned.add(s);
    localStorage.setItem(KNOWN, [...this.learned].join(' '));
  }

  /** Throws up a point for a touch, which `popAt` keeps over the man it was. */
  pop(): void {
    replay(this.popped, 'on');
  }

  /** Never higher than the score row, so the two are not read as one number, and off to the `side` away from the hand, so the touch itself is seen. */
  popAt(at: { x: number; y: number } | null, side: number, width: number, height: number): void {
    const seen = at !== null && at.x > 0 && at.x < 1 && at.y > 0 && at.y < 1;
    this.popped.style.visibility = seen ? 'visible' : 'hidden';
    if (seen) this.popped.style.translate = `${at.x * width + side * height * 0.05}px ${Math.max(SCORE_ROW, 1 - at.y) * height}px`;
  }

  /** Marks the rival raider over everyone's heads. */
  follow(at: { x: number; y: number } | null, width: number, height: number): void {
    toggle(this.foe, 'on', at !== null);
    if (at) this.foe.style.translate = `${at.x * width}px ${(1 - at.y) * height}px`;
  }

  /** Says over his own head, as each raid opens, whether he raids or defends. */
  private announce(role: keyof typeof TURN): void {
    this.turn.querySelector('use')!.setAttribute('href', `#icon-${MOVES[role]}`);
    this.turn.querySelector('b')!.textContent = this.turns < FAMILIAR ? TURN[role] : '';
    localStorage.setItem(TURNS, String(++this.turns));
    replay(this.turn, 'on');
  }

  /** Keeps that sign over the player. */
  hail(at: { x: number; y: number } | null, width: number, height: number): void {
    this.turn.style.visibility = at ? 'visible' : 'hidden';
    if (at) this.turn.style.translate = `${at.x * width}px ${(1 - at.y) * height}px`;
  }

  /** An arrow at a place on the screen, turned by `angle` from pointing right. */
  lead(angle: number | null, x: number, y: number): void {
    toggle(this.way, 'on', angle !== null);
    if (angle === null) return;
    this.way.style.translate = `${x}px ${y}px`;
    this.way.style.rotate = `${angle}rad`;
  }

  /** `yaw` is the heading the stick is read against. */
  update(v: SimView, events: readonly GameEvent[], me: number, yaw: number): Cue {
    const r = v.players[v.raider]!, self = v.players[me] ?? r, raiding = self.side === v.raidingSide, held = r.act === 'struggle' && (raiding || self.act === 'hold'), live = v.phase === 'raid';
    if (v.phase === 'intro') this.points.classList.remove('on');
    if (v.raidNumber !== this.raidNumber) { this.raidNumber = v.raidNumber; this.announce(raiding ? 'raid' : 'defend'); }
    for (const e of events) this.react(e, self, raiding);
    this.air(v.breath, live, raiding);
    toggle(this.root, 'idle', !live);
    toggle(this.root, 'hush', live && v.still);
    toggle(this.root, 'dark', v.opening > 0);
    toggle(this.root, 'held', held);
    toggle(this.root, 'guard', !raiding);
    toggle(this.root, 'zone', live && raiding && v.zone > 0);
    if (live && self.act === 'move' && Math.hypot(self.vx, self.vz) > 1 && (this.moved += TICK) > STROLL) this.learn('move');
    toggle(this.wasd, 'on', !this.learned.has('move'));
    this.board(v, self.side);
    this.wear(held ? raiding ? 'held' : 'hold' : raiding ? 'raid' : 'defend');

    const { attack, evade, power } = this.pads;
    attack.style.setProperty('--charge', String(self.act === 'feint' || self.act === 'windup' ? self.charge : 0));
    power.style.setProperty('--zone', Math.max(v.zone, raiding ? 0 : v.rally).toFixed(3));
    toggle(power, 'ready', live && v.reads >= READS);
    this.reads.forEach((n, i) => toggle(n, 'lit', v.reads > i));
    const now = held && v.heave > BEAT;
    if (held) this.beat.style.scale = String(1 + 0.4 * (1 - v.heave));
    toggle(this.beat, 'now', now);
    toggle(this.pull, 'on', live && r.act === 'struggle');
    if (r.act === 'struggle') this.pullFill.style.scale = `${raiding ? v.struggle : 1 - v.struggle} 1`;
    const prey = !live || held ? null : raiding ? v.players[v.mark] ?? null : this.grabbable(r, self);
    const warning = live ? v.warning ?? null : null, threat = warning !== null && warning.eta < SOON, clean = threat && warning.clean, beat = threat && warning.beat;
    if (threat) this.closing.style.scale = String(1 + warning.eta / SOON);
    const lesson: Lesson = live ? this.lesson(v, r, self, raiding, prey, clean) : {};
    const shut = prey?.set === true;
    toggle(attack, 'hot', prey !== null && !shut && !threat && lesson.toward === undefined);
    toggle(attack, 'dim', threat && !beat || shut);
    toggle(attack, 'now', beat || !threat && (now || prey?.bit === true || (!raiding && prey !== null && v.open > 0.3)));
    toggle(evade, 'hot', threat && !beat);
    toggle(evade, 'clean', clean);
    toggle(evade, 'closing', threat && !beat);
    toggle(evade, 'spent', self.stamina < SPENT);
    this.teach(lesson, self, yaw);
    return { target: prey?.id ?? -1, way: lesson.toward ? Math.atan2(lesson.toward[1] - self.z, lesson.toward[0] - self.x) : null };
  }

  private air(left: number, live: boolean, raiding: boolean): void {
    this.breath.style.scale = `1 ${left.toFixed(3)}`;
    const seconds = live ? Math.ceil(left * BREATH) : BREATH;
    if (seconds === this.seconds) return;
    this.seconds = seconds;
    this.breathCount.textContent = String(seconds);
    this.breathBox.setAttribute('aria-valuenow', String(seconds));
    const mood = seconds <= BREATH / 4 ? 'low' : seconds <= BREATH / 2 ? 'half' : '';
    this.breathBox.className = mood;
    this.alarm.className = raiding ? mood : '';
    replay(this.breathCount, 'beat');
  }

  private board(v: SimView, side: 0 | 1): void {
    for (const p of v.players) {
      const man = this.teams[p.side === side ? 0 : 1]!.men[p.slot]!;
      const state = !p.onMat || (v.phase === 'result' && this.falls(p)) ? 'out' : p.touched && v.phase === 'raid' ? 'risk' : 'in';
      if (man.className !== state) man.className = state;
    }
    const pending = v.phase === 'raid' && v.raidingSide === side ? v.tags + (v.bonusTaken ? 1 : 0) : 0;
    if (pending !== this.pending) {
      this.pending = pending;
      const node = this.promised;
      toggle(node, 'lost', !pending && v.phase === 'result' && this.result !== 'escape' && node.classList.contains('on'));
      node.classList.remove('on');
      if (pending) { node.textContent = `+${pending}`; replay(node, 'on'); }
    }
    const score = `${v.score[side]} ${v.score[side ? 0 : 1]} ${v.raidNumber} ${v.doOrDie}`;
    if (score === this.shown) return;
    const fresh = this.shown === '';
    this.shown = score;
    this.teams.forEach(({ points }, i) => {
      const n = String(v.score[i ? (side ? 0 : 1) : side]);
      if (points.textContent === n) return;
      points.textContent = n;
      if (!fresh) replay(points, 'up');
    });
    this.raids.replaceChildren(...Array.from({ length: v.raids }, (_, i) => {
      const dot = document.createElement('i'), at = i + 1 - v.raidNumber;
      dot.className = at < 0 ? 'done' : at > 0 ? '' : `live${v.raidingSide === side ? '' : ' them'}${v.doOrDie ? ' dire' : ''}`;
      return dot;
    }));
  }

  private falls(p: SimPlayer): boolean {
    return this.result === 'escape' ? p.touched : p.raider && this.result !== 'empty';
  }

  private wear(role: Role): void {
    if (role === this.role) return;
    this.role = role;
    this.pads.attack.querySelector('.icon use')!.setAttribute('href', `#icon-${MOVES[role]}`);
    this.name('attack', MOVES[role]);
  }

  private react(e: GameEvent, self: SimPlayer, raiding: boolean): void {
    switch (e.kind) {
      case 'tag': if (raiding) { this.learn('touch'); this.practise('touch'); } break;
      case 'bite': if (raiding) this.learn('fake'); break;
      case 'phantom': if (e.actor === self.id) { this.learn('dodge'); this.practise('dodge'); } break;
      case 'grab': if (e.actor === self.id) { this.learn('grab'); this.practise('grab'); } break;
      case 'breakFree': if (raiding) this.practise('twist'); break;
      case 'zone': case 'awaken': if (e.actor === self.id) { this.learn('power'); this.practise('power'); } break;
      case 'raidEnd': {
        this.result = e.result;
        if (this.role === 'hold' && e.result === 'caught') this.practise('squeeze');
        if (e.points) {
          const ours = (e.result === 'escape') === raiding;
          this.points.textContent = `+${e.points}`;
          this.teams[ours ? 0 : 1]!.points.after(this.points);
          replay(this.points, 'on');
        }
        if (raiding && e.result === 'escape') this.learn('home');
        break;
      }
      default:
    }
  }

  /** Whoever a touch would reach right now. */
  private grabbable(r: SimPlayer, self: SimPlayer): SimPlayer | null {
    return self.act === 'move' && Math.hypot(r.x - self.x, r.z - self.z) < GRAB ? r : null;
  }

  private lesson(v: SimView, r: SimPlayer, self: SimPlayer, raiding: boolean, prey: SimPlayer | null, clean: boolean): Lesson {
    const near = prey !== null;
    const knows = (s: Skill): boolean => this.learned.has(s);
    if (clean && !knows('dodge')) return { ask: 'evade' };
    if (v.reads >= READS && !knows('power')) return { ask: 'power' };
    if (raiding) {
      if (r.act === 'struggle') return v.heave > BEAT ? { ask: 'attack' } : {};
      const home: Lesson = v.tags && (!knows('home') || v.breath < 0.4) ? { toward: [0, r.z] } : {};
      if (v.tags) return home;
      if (r.act === 'strike' || r.act === 'dodge' || r.act === 'feint') return {};
      if (near && prey.set && !knows('fake')) return { ask: 'attack', hold: true };
      return knows('touch') ? {} : near ? { ask: 'attack' } : { toward: this.closest(v, r) };
    }
    if (r.act === 'struggle') return self.act === 'hold' ? v.heave > BEAT ? { ask: 'attack' } : {} : near ? { ask: 'attack' } : { toward: [r.x, r.z] };
    if (!knows('grab')) {
      if (near) return v.open > 0.3 ? { ask: 'attack' } : {};
      return v.tags || Math.abs(r.x) > SHALLOW ? { toward: [r.x, r.z] } : {};
    }
    return {};
  }

  private closest(v: SimView, r: SimPlayer): readonly [number, number] {
    let best = Infinity, at: readonly [number, number] = [v.raidingSide ? -COURT.halfLength : COURT.halfLength, 0];
    for (const p of v.players) {
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (p.side !== r.side && p.onMat && d < best) { best = d; at = [p.x, p.z]; }
    }
    return at;
  }

  private teach({ ask, hold = false, toward }: Lesson, self: SimPlayer, yaw: number): void {
    for (const b of BUTTONS) {
      toggle(this.pads[b], 'ask', ask === b);
      toggle(this.pads[b], 'hold', ask === b && hold);
    }
    toggle(this.nudge, 'on', toward !== undefined);
    if (!toward) return;
    const dx = toward[0] - self.x, dz = toward[1] - self.z, c = Math.cos(yaw), s = Math.sin(yaw);
    this.nudge.style.rotate = `${Math.atan2(c * dz - s * dx, c * dx + s * dz)}rad`;
  }
}
