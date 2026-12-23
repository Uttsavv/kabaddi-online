import { COURT } from '../contract.ts';
import type { GameEvent } from '../contract.ts';
import type { SimPlayer, SimView } from '../sim/index.ts';
import type { Banner } from '../stage/banner.ts';

const el = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found;
};

type Role = 'raid' | 'defend' | 'held';
type Button = 'attack' | 'evade';
const BUTTONS: readonly Button[] = ['attack', 'evade'];
const ICONS: Record<Role, Record<Button, 'touch' | 'grab' | 'dodge' | 'block' | 'twist'>> = {
  raid: { attack: 'touch', evade: 'dodge' },
  defend: { attack: 'grab', evade: 'block' },
  held: { attack: 'twist', evade: 'twist' },
};
const SKILLS = ['touch', 'home', 'fake', 'dodge', 'grab', 'block'] as const;
type Skill = (typeof SKILLS)[number];
const KNOWN = 'super.learned';

type End = Extract<GameEvent, { kind: 'raidEnd' }>;
/** What a new player is shown: a button to press, whether to hold it, and where to steer. */
interface Lesson { ask?: Button; hold?: boolean; toward?: readonly [x: number, z: number] }

/** What the floor should show: the player a touch or grab would land on, or -1, and a heading to go along. */
interface Cue { target: number; way: number | null }

/** Where the +1 may start, as a share of the height: clear of the score and the points under it. */
const SCORE_ROW = 0.44;
const TOUCH = 2.2, GRAB = 1.75, BREATH = 12, SQUAD = 7;
/** How close to the end of a pull a twist still works, as a share of it. */
const BEAT = 0.8;
/** A raider this near the middle line can step home before anyone gets a grip. */
const SHALLOW = 1.4;
const ICE = '#dffaff', ZONE_WORD = 0.32, RIVAL = '#4fd8ea';

const toggle = (node: Element, name: string, on: boolean): void => { node.classList.toggle(name, on); };
const replay = (node: HTMLElement, name: string): void => {
  node.classList.remove(name);
  void node.offsetWidth;
  node.classList.add(name);
};

function opening(v: SimView, raiding: boolean): string {
  if (v.doOrDie) return 'DO OR DIE';
  if (v.raidNumber === v.raids) return 'LAST RAID';
  return raiding ? 'RAID' : 'DEFEND';
}

function ending(e: End, mine: boolean): string {
  if (e.superRaid) return 'SUPER RAID';
  if (e.superTackle) return 'SUPER TACKLE';
  switch (e.result) {
    case 'escape': return mine ? 'HOME' : 'THEY SCORE';
    case 'caught': return mine ? 'CAUGHT' : 'STOPPED';
    case 'breathless': return 'NO BREATH';
    case 'empty': return 'EMPTY RAID';
    case 'out': return 'OUT';
  }
}

/** Icons, colour and motion while a raid is live. Words only between raids and as the Zone opens, and those are painted behind the players. */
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
  private readonly said = el('said');
  private readonly pads: Record<Button, HTMLElement> = { attack: el('attack'), evade: el('evade') };
  private readonly reads = [...document.querySelectorAll('.read')];
  private readonly beat = el('beat');
  private readonly pull = el('pull');
  private readonly pullFill = el('pull-fill');
  private readonly nudge = el('nudge');
  private readonly way = el('way');
  private readonly foe = el('foe');
  private readonly popped = el('pop');
  private seconds = -1;
  private wordUntil = 0;
  private pending = -1;
  private shown = '';
  private role: Role | null = null;
  private phase: SimView['phase'] = 'over';
  private result: End['result'] = 'empty';
  /** What the player has already done, so each lesson shows until it is learnt and never again. */
  private readonly learned = new Set<Skill>(SKILLS.filter((s) => (localStorage.getItem(KNOWN) ?? '').split(' ').includes(s)));

  constructor(private readonly banner: Banner) {}

  show(on: boolean): void {
    toggle(this.root, 'on', on);
    this.alarm.className = '';
    this.points.classList.remove('on');
    this.shown = '';
    this.wordUntil = 0;
    this.pending = this.seconds = -1;
    this.phase = 'over';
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

  /** Never higher than the score row, so the two are not read as one number. */
  popAt(at: { x: number; y: number } | null, width: number, height: number): void {
    const seen = at !== null && at.x > 0 && at.x < 1 && at.y > 0 && at.y < 1;
    this.popped.style.visibility = seen ? 'visible' : 'hidden';
    if (seen) this.popped.style.translate = `${at.x * width}px ${Math.max(SCORE_ROW, 1 - at.y) * height}px`;
  }

  /** Marks the rival raider over everyone's heads. */
  follow(at: { x: number; y: number } | null, width: number, height: number): void {
    toggle(this.foe, 'on', at !== null);
    if (at) this.foe.style.translate = `${at.x * width}px ${(1 - at.y) * height}px`;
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
    const r = v.players[v.raider]!, self = v.players[me] ?? r, raiding = self.side === v.raidingSide, held = raiding && r.act === 'struggle', live = v.phase === 'raid';
    if (v.phase === 'intro' && this.phase !== 'intro') {
      const text = opening(v, raiding);
      this.banner.show({ text, span: 0.8 });
      this.said.textContent = raiding ? `${text}. You raid` : `${text}. You defend`;
      this.points.classList.remove('on');
    }
    this.phase = v.phase;
    for (const e of events) this.react(e, v, self, raiding);
    this.air(v.breath, live, raiding);
    toggle(this.root, 'idle', !live);
    toggle(this.root, 'hush', live && v.still);
    toggle(this.root, 'word', v.tick < this.wordUntil);
    toggle(this.root, 'held', held);
    toggle(this.root, 'guard', !raiding);
    toggle(this.root, 'zone', live && raiding && v.zone > 0);
    this.board(v, self.side);
    this.wear(held ? 'held' : raiding ? 'raid' : 'defend');

    const { attack, evade } = this.pads;
    attack.style.setProperty('--charge', String(self.act === 'feint' || self.act === 'windup' ? self.charge : 0));
    evade.style.setProperty('--zone', v.zone.toFixed(3));
    this.reads.forEach((n, i) => toggle(n, 'lit', v.reads > i));
    const now = held && v.heave > BEAT;
    if (held) this.beat.style.scale = String(1 + 0.4 * (1 - v.heave));
    toggle(this.beat, 'now', now);
    toggle(this.pull, 'on', live && r.act === 'struggle');
    if (r.act === 'struggle') this.pullFill.style.scale = `${raiding ? v.struggle : 1 - v.struggle} 1`;
    const prey = !live || held ? null : raiding ? this.reachable(v, r) : this.grabbable(r, self);
    const threat = live && raiding && !held && v.players.some((p) => p.side !== r.side && (p.act === 'windup' || p.act === 'tackle') && Math.hypot(p.x - r.x, p.z - r.z) < 2.8);
    const lesson: Lesson = live ? this.lesson(v, r, self, raiding, prey !== null, threat) : {};
    toggle(attack, 'hot', prey !== null && !threat && lesson.toward === undefined);
    toggle(attack, 'dim', threat);
    toggle(attack, 'now', !threat && (now || prey?.bit === true || (!raiding && prey !== null && v.open > 0.3)));
    toggle(evade, 'hot', threat);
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
    const score = `${v.score[side]} ${v.score[side ? 0 : 1]} ${v.raidNumber}`;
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
      dot.className = at < 0 ? 'done' : at > 0 ? '' : v.raidingSide === side ? 'live' : 'live them';
      return dot;
    }));
  }

  private falls(p: SimPlayer): boolean {
    return this.result === 'escape' ? p.touched : p.raider && this.result !== 'empty';
  }

  private wear(role: Role): void {
    if (role === this.role) return;
    this.role = role;
    for (const b of BUTTONS) this.pads[b].querySelector('use')!.setAttribute('href', `#icon-${ICONS[role][b]}`);
  }

  private react(e: GameEvent, v: SimView, self: SimPlayer, raiding: boolean): void {
    switch (e.kind) {
      case 'tag': if (raiding) this.learn('touch'); break;
      case 'bite': if (raiding) this.learn('fake'); break;
      case 'phantom': if (raiding) this.learn('dodge'); break;
      case 'grab': if (e.actor === self.id) this.learn('grab'); break;
      case 'dodge': if (e.actor === self.id && !raiding) this.learn('block'); break;
      case 'zone': 
        if (!raiding) break;
        this.banner.show({ text: 'ZONE', span: ZONE_WORD, at: 0.2, tall: 0.3, color: ICE });
        this.wordUntil = v.tick + ZONE_WORD * 60;
        break;
      case 'raidEnd': {
        const text = ending(e, raiding), scorer = e.result === 'escape' ? v.raidingSide : v.raidingSide ? 0 : 1;
        this.banner.show({ text, span: 2.4, color: e.points && scorer !== self.side ? RIVAL : '#ffffff', ...(e.superRaid || e.superTackle ? { at: 0.46, gap: 0.05, tall: 0.58 } : { at: 0.46, tall: 0.52 }) });
        this.said.textContent = `${text}, ${e.points}`;
        this.result = e.result;
        if (e.points) {
          this.points.textContent = `+${e.points}`;
          toggle(this.points, 'them', scorer !== self.side);
          replay(this.points, 'on');
        }
        if (raiding && e.result === 'escape') this.learn('home');
        break;
      }
      default:
    }
  }

  /** Whoever a touch would reach right now. */
  private reachable(v: SimView, r: SimPlayer): SimPlayer | null {
    let best: SimPlayer | null = null, score = Infinity;
    for (const p of v.players) {
      if (p.side === r.side || !p.onMat || p.touched) continue;
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz);
      if (d > TOUCH) continue;
      const s = d - 0.6 * ((dx * Math.cos(r.yaw) + dz * Math.sin(r.yaw)) / (d || 1)) - (p.bit ? 1 : 0);
      if (s < score) { score = s; best = p; }
    }
    return best;
  }

  private grabbable(r: SimPlayer, self: SimPlayer): SimPlayer | null {
    return self.act === 'move' && Math.hypot(r.x - self.x, r.z - self.z) < GRAB ? r : null;
  }

  private lesson(v: SimView, r: SimPlayer, self: SimPlayer, raiding: boolean, near: boolean, threat: boolean): Lesson {
    const knows = (s: Skill): boolean => this.learned.has(s);
    if (raiding) {
      if (r.act === 'struggle') return v.heave > BEAT ? { ask: 'attack' } : {};
      const home: Lesson = v.tags && (!knows('home') || v.breath < 0.4) ? { toward: [0, r.z] } : {};
      if (threat) return knows('dodge') ? home : { ...home, ask: 'evade' };
      if (v.tags) return home;
      if (r.act === 'strike' || r.act === 'dodge' || r.act === 'feint') return {};
      if (!knows('touch')) return near ? { ask: 'attack' } : { toward: this.closest(v, r) };
      return near && knows('home') && !knows('fake') ? { ask: 'attack', hold: true } : {};
    }
    if (r.act === 'struggle') return self.act === 'hold' ? {} : near ? { ask: 'attack' } : { toward: [r.x, r.z] };
    if (!knows('grab')) {
      if (near) return v.open > 0.3 ? { ask: 'attack' } : {};
      return v.tags || Math.abs(r.x) > SHALLOW ? { toward: [r.x, r.z] } : {};
    }
    return v.tags && !knows('block') ? { ask: 'evade' } : {};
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
