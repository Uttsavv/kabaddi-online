import { Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { COURT } from '../contract.ts';
import type { GameEvent } from '../contract.ts';
import type { SimPlayer, SimView } from '../sim/index.ts';

const el = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found;
};

type Role = 'raid' | 'fake' | 'defend' | 'held';
type Button = 'attack' | 'evade';
type Icon = 'touch' | 'grab' | 'dodge' | 'block' | 'twist';
const LABELS: Record<Role, Record<Button, readonly [icon: Icon, name: string, held: string]>> = {
  raid: { attack: ['touch', 'Touch', 'hold to fake'], evade: ['dodge', 'Dodge', ''] },
  fake: { attack: ['touch', 'Let go', 'to touch'], evade: ['dodge', 'Dodge', ''] },
  defend: { attack: ['grab', 'Grab', 'hold to dive'], evade: ['block', 'Block', ''] },
  held: { attack: ['twist', 'Twist', ''], evade: ['twist', 'Twist', ''] },
};
const SKILLS = ['touch', 'home', 'fake', 'dodge', 'close', 'grab', 'block'] as const;
type Skill = (typeof SKILLS)[number];
const KNOWN = 'super.learned';

type End = Extract<GameEvent, { kind: 'raidEnd' }>;
type Words = readonly [title: string, sub: string];

const TOUCH = 2.2, GRAB = 1.75, BREATH = 12, SQUAD = 7;
/** How close to the end of a pull a twist still works, as a share of it. */
const BEAT = 0.8;
/** A raider this near the middle line can step home before anyone gets a grip. */
const SHALLOW = 1.4;
/** A grab this near the middle line leaves them one pull from home. */
const RUSHED = 1.8;
const V = new Vector3();

const outAt = (r: SimPlayer): 'side' | 'end' | 'short' => (Math.abs(r.x) >= COURT.halfLength - 0.1 ? 'end' : Math.abs(r.x) > 0.3 ? 'side' : 'short');

/** How to beat each way the defence sets itself up. */
const READ: Readonly<Record<SimView['guard'], string>> = {
  even: 'Touch someone and get back home',
  high: 'They are coming at you. Dodge, then touch',
  deep: 'They are sitting back. Lure one out with a fake',
  loaded: 'One side is thin. Go for the player on their own',
};
/** What is different about this raid, or the plain job when nothing is. */
function opening(v: SimView, us: number, raiding: boolean): Words {
  const lead = v.score[us]! - v.score[1 - us]!, left = v.players.filter((p) => p.onMat && p.side !== v.raidingSide).length;
  if (v.doOrDie) return ['DO OR DIE', raiding ? 'Two empty raids. Touch someone or you are out' : 'Two empty raids. They must touch someone or they are out'];
  if (v.raidNumber === v.raids) {
    if (raiding) return ['LAST RAID', lead > 0 ? 'Get home and you win' : lead === 0 ? 'One point wins it' : `You need ${1 - lead} to win`];
    return ['LAST RAID', lead > 0 ? 'Stop them and you win' : lead === 0 ? 'One stop wins it' : lead === -1 ? 'One stop makes it level' : 'Stop the raider getting back home'];
  }
  if (v.lastStand) return raiding ? ['YOU RAID', `Only ${left} left. If they catch you, they get 2`] : ['YOU DEFEND', `Only ${left} of you left. A catch is worth 2`];
  return raiding ? ['YOU RAID', READ[v.guard]] : ['YOU DEFEND', 'Stop the raider getting back home'];
}

function ending(e: End, r: SimPlayer, tags: number, mine: boolean, rushed: boolean): Words {
  const points = `${e.points} point${e.points === 1 ? '' : 's'}`;
  switch (e.result) {
    case 'escape': return mine ? ['HOME', `${tags ? `${tags} out. ` : ''}+${points}`] : ['THEY GOT HOME', rushed ? 'You grabbed too near their side. Let them come in first' : `${tags ? `You lose ${tags} player${tags === 1 ? '' : 's'}. ` : ''}${points} to them`];
    case 'caught': return mine ? ['CAUGHT', tags ? 'Not home, so nobody you touched is out' : 'They held you before you got home'] : ['STOPPED', `${tags ? 'Everyone they touched stays in. ' : ''}+${points}`];
    case 'breathless': return mine ? ['OUT OF BREATH', 'Get home before your breath runs out'] : ['OUT OF BREATH', `You kept them out. +${points}`];
    case 'empty': return mine ? ['EMPTY RAID', 'Home safe, but nobody was touched'] : ['EMPTY RAID', 'No touch, no points'];
    case 'out': {
      const where = { side: 'over the side line', end: 'over the end line', short: '' }[outAt(r)];
      if (!where) return mine ? ['OUT', 'Do or die, and nobody was touched'] : ['RAIDER OUT', `Do or die, and they touched nobody. +${points}`];
      return mine ? ['OUT', `You went ${where}`] : ['RAIDER OUT', `They went ${where}. +${points}`];
    }
  }
}

const TWIST = 'Tap Twist when the ring closes', DODGE = 'They are coming. Dodge!', EDGE = 'Careful, over the red line is out';
const URGENT: ReadonlySet<string> = new Set([TWIST, DODGE, EDGE]);
/** Ticks a line stays up before one that can wait takes its place. */
const READING = 90;

/** Only transforms, opacity, class names and short words change during play. */
export class Hud {
  private readonly root = el('hud');
  private readonly breath = el('breath-fill');
  private readonly breathBox = el('breath');
  private readonly breathCount = el('breath-count');
  private seconds = -1;
  private readonly score = el('score');
  private readonly tags = el('tags');
  private readonly lights = [0, 1].map((team) => {
    const row = Array.from({ length: SQUAD }, () => document.createElement('i'));
    this.score.children[team]!.lastElementChild!.append(...row);
    return row;
  });
  private readonly call = el('call');
  private rushed = false;
  private readonly hint = el('hint');
  private readonly mark = el('mark');
  private readonly pads: Record<Button, HTMLElement> = { attack: el('attack'), evade: el('evade') };
  private readonly beat = el('beat');
  private readonly pull = el('pull');
  private readonly pullFill = el('pull-fill');
  private callUntil = 0;
  private callRank = 0;
  private clock = 0;
  private shownPoints = -1;
  private shownScore = '';
  private hinted = '';
  private hintedAt = 0;
  private role: Role | null = null;
  private phase: SimView['phase'] = 'over';
  /** What the player has already done, so each lesson shows until it is learnt and never again. */
  private result: End['result'] = 'empty';
  private readonly learned = new Set<Skill>(SKILLS.filter((s) => (localStorage.getItem(KNOWN) ?? '').split(' ').includes(s)));

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
    if (!on) return;
    this.shownPoints = -1;
    this.shownScore = '';
    this.callUntil = 0;
    this.phase = 'over';
    this.call.classList.remove('on');
  }

  private learn(s: Skill): void {
    if (this.learned.has(s)) return;
    this.learned.add(s);
    localStorage.setItem(KNOWN, [...this.learned].join(' '));
  }

  private shout(text: string, sub: string, tone: 'hit' | 'read' | 'good' | 'lost' | 'turn', rank: number, span: number): void {
    if (this.clock < this.callUntil && rank < this.callRank) return;
    this.call.dataset.tone = tone;
    this.call.children[0]!.textContent = text;
    this.call.children[1]!.textContent = sub;
    this.call.classList.remove('on');
    void this.call.offsetWidth;
    this.call.classList.add('on');
    this.callUntil = this.clock + span;
    this.callRank = rank;
  }

  update(v: SimView, events: readonly GameEvent[], me: number, camera: PerspectiveCamera, width: number, height: number, dt: number): void {
    this.clock += dt;
    if (this.callUntil && this.clock > this.callUntil) { this.callUntil = 0; this.call.classList.remove('on'); }
    const r = v.players[v.raider]!, self = v.players[me] ?? r, raiding = self.side === v.raidingSide, held = raiding && r.act === 'struggle';
    if (v.phase === 'intro' && this.phase !== 'intro') { const [title, sub] = opening(v, self.side, raiding); this.shout(title, sub, 'turn', 2, 1.5); }
    this.phase = v.phase;
    for (const e of events) this.react(e, v, self, raiding);
    this.air(v.breath);
    this.root.classList.toggle('still', v.phase !== 'raid' && v.phase !== 'intro');
    this.root.classList.toggle('held', held);
    this.board(v, self.side, raiding);
    this.relabel(held ? 'held' : !raiding ? 'defend' : self.act === 'feint' ? 'fake' : 'raid');
    this.pads.attack.style.setProperty('--charge', String(self.act === 'feint' || self.act === 'windup' ? self.charge : 0));
    const now = held && v.heave > BEAT;
    if (held) this.beat.style.scale = String(1 + 0.4 * (1 - v.heave));
    this.beat.classList.toggle('now', now);
    this.pull.classList.toggle('on', r.act === 'struggle');
    if (r.act === 'struggle') this.pullFill.style.scale = `${raiding ? v.struggle : 1 - v.struggle} 1`;
    const live = v.phase === 'raid';
    const prey = !live || held ? null : raiding ? this.reachable(v, r) : this.grabbable(r, self);
    const caught = !raiding && live && v.open > 0.3 && prey !== null;
    this.pads.attack.classList.toggle('hot', prey !== null);
    this.pads.attack.classList.toggle('now', now || caught || (raiding && prey?.bit === true));
    const threat = live && raiding && !held && v.players.some((p) => p.side !== r.side && (p.act === 'windup' || p.act === 'tackle') && Math.hypot(p.x - r.x, p.z - r.z) < 2.8);
    this.pads.evade.classList.toggle('hot', threat);
    this.point(prey, prey?.bit ? 'Off balance' : caught ? 'Now' : '', camera, width, height);
    this.lesson(v, r, self, raiding, prey !== null, threat);
  }

  private air(left: number): void {
    this.breath.style.scale = `1 ${left.toFixed(3)}`;
    const seconds = Math.ceil(left * BREATH);
    if (seconds === this.seconds) return;
    this.seconds = seconds;
    this.breathCount.textContent = String(seconds);
    this.breathBox.setAttribute('aria-valuenow', String(seconds));
    this.breathBox.classList.toggle('half', seconds <= BREATH / 2 && seconds > BREATH / 4);
    this.breathBox.classList.toggle('low', seconds <= BREATH / 4);
    this.breathCount.classList.remove('beat');
    void this.breathCount.offsetWidth;
    this.breathCount.classList.add('beat');
  }

  private board(v: SimView, side: 0 | 1, raiding: boolean): void {
    const points = v.phase === 'raid' ? v.tags + (v.bonusTaken ? 1 : 0) : 0;
    if (points !== this.shownPoints) {
      this.shownPoints = points;
      if (points) {
        this.tags.children[0]!.textContent = `+${points}`;
        this.tags.children[1]!.textContent = raiding ? 'if you get home' : 'if they get home';
      }
      this.tags.classList.toggle('on', points > 0);
    }
    this.men(v, side);
    const score = `${v.score[side]} ${v.score[side ? 0 : 1]} ${v.raidNumber}`;
    if (score === this.shownScore) return;
    this.shownScore = score;
    const [us, them, note] = this.score.children;
    us!.firstElementChild!.textContent = String(v.score[side]);
    them!.firstElementChild!.textContent = String(v.score[side ? 0 : 1]);
    note!.textContent = `Raid ${v.raidNumber}/${v.raids}`;
  }

  /** A light for every player: lit on the mat, ringed while a touch hangs over him, dark when out. */
  private men(v: SimView, side: 0 | 1): void {
    for (const p of v.players) {
      const light = this.lights[p.side === side ? 0 : 1]![p.slot]!, state = !p.onMat || (v.phase === 'result' && this.falls(p)) ? 'out' : p.touched && v.phase === 'raid' ? 'risk' : 'in';
      if (light.className !== state) light.className = state;
    }
  }

  private falls(p: SimPlayer): boolean {
    return this.result === 'escape' ? p.touched : p.raider && this.result !== 'empty';
  }

  private relabel(role: Role): void {
    if (role === this.role) return;
    this.role = role;
    for (const b of ['attack', 'evade'] as const) {
      const [icon, name, held] = LABELS[role][b], [glyph, title, note] = this.pads[b].children;
      glyph!.firstElementChild!.setAttribute('href', `#icon-${icon}`);
      title!.textContent = name;
      note!.textContent = held;
    }
  }

  private react(e: GameEvent, v: SimView, self: SimPlayer, raiding: boolean): void {
    switch (e.kind) {
      case 'tag':
        if (raiding) { this.shout(v.tags > 1 ? `${v.tags} TOUCHES` : 'TOUCH', '', 'hit', 3, 0.8); this.learn('touch'); }
        else this.shout(e.target === self.id ? 'TOUCHED' : 'TOUCHED', e.target === self.id ? 'You are out if they get home. Stop them!' : 'Stop them getting home', 'lost', 3, 1);
        break;
      case 'bite': if (raiding) { this.shout('FELL FOR IT', '', 'read', 2, 0.8); this.learn('fake'); } break;
      case 'zone': if (raiding) this.shout('THE ZONE', 'They move slowly. You do not.', 'read', 4, 1.4); break;
      case 'phantom': if (raiding) { this.shout('CLEAN DODGE', '', 'read', 2, 0.8); this.learn('dodge'); } break;
      case 'tackleMiss':
        if (e.actor !== self.id) break;
        this.shout('MISSED', Math.hypot(v.players[v.raider]!.x - self.x, v.players[v.raider]!.z - self.z) > 2 ? 'Too far away' : 'Wait for them to reach or turn', 'lost', 2, 1.1);
        break;
      case 'grab':
        if (raiding) this.shout('HELD', '', 'lost', 3, 0.6);
        else if (e.actor === self.id) { this.shout('GOT THEM', '', 'good', 3, 0.9); this.learn('grab'); this.rushed = Math.abs(v.players[v.raider]!.x) < RUSHED; }
        break;
      case 'bonus': this.shout('BONUS LINE', raiding ? '+1 if you get home' : '+1 if they get home', 'hit', 1, 0.8); break;
      case 'breakFree': this.shout('BROKE FREE', '', raiding ? 'good' : 'lost', 4, 0.8); break;
      case 'dodge': if (e.actor === self.id && !raiding) this.learn('block'); break;
      case 'raidEnd': {
        const [title, sub] = ending(e, v.players[v.raider]!, v.tags, raiding, this.rushed), won = (e.result === 'escape' || e.result === 'empty') === raiding;
        this.shout(e.superRaid ? 'SUPER RAID' : e.superTackle ? 'SUPER TACKLE' : title, sub, won ? 'good' : 'lost', 9, 2.5);
        this.result = e.result;
        this.rushed = false;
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

  private point(at: SimPlayer | null, say: string, camera: PerspectiveCamera, width: number, height: number): void {
    if (at) V.set(at.x, 1.15 + at.y, at.z).project(camera);
    const seen = at !== null && V.z < 1 && Math.abs(V.x) < 1.05 && Math.abs(V.y) < 1.05;
    this.mark.classList.toggle('on', seen);
    if (!seen) return;
    this.mark.style.translate = `${(V.x * 0.5 + 0.5) * width}px ${(0.5 - V.y * 0.5) * height}px`;
    if (this.mark.children[0]!.textContent !== say) this.mark.children[0]!.textContent = say;
  }

  /** One thing to do at a time, and the button that does it. */
  private lesson(v: SimView, r: SimPlayer, self: SimPlayer, raiding: boolean, near: boolean, threat: boolean): void {
    let say = '', ask: Button | null = null;
    const knows = (s: Skill): boolean => this.learned.has(s), home = r.x * (v.raidingSide ? -1 : 1) < 0.3;
    if (v.phase !== 'raid') say = '';
    else if (raiding) {
      if (r.act === 'struggle') { say = TWIST; if (v.heave > BEAT) ask = 'attack'; }
      else if (threat && !knows('dodge')) { say = DODGE; ask = 'evade'; }
      else if (Math.abs(r.z) > COURT.halfWidth - (v.lobbiesOpen ? 0 : COURT.lobby) - 0.5) say = EDGE;
      else if (v.tags && !knows('home')) say = 'Get home! Then they are out';
      else if (v.tags) say = '';
      else if (home && !knows('home')) say = 'Go over the middle line';
      else if (r.act === 'strike' || r.act === 'dodge' || r.act === 'feint') say = '';
      else if (!knows('touch')) { say = near ? 'Tap Touch' : 'Get close to a defender'; if (near) ask = 'attack'; }
      else if (knows('home') && !knows('fake')) { say = 'Hold Touch near a defender to fake it'; if (near) ask = 'attack'; }
    } else if (r.act === 'struggle') {
      if (self.act !== 'hold') { say = 'Grab on and help'; if (near) ask = 'attack'; }
    } else if (!knows('grab')) {
      say = near ? 'Tap Grab when they reach or turn' : !v.tags && Math.abs(r.x) < SHALLOW ? 'Hold back. Let them come in' : 'Move close to the raider';
      if (near && v.open > 0.3) ask = 'attack';
    } else if (v.tags && !knows('block')) { say = 'Tap Block to cut off their way home'; ask = 'evade'; }
    if (!say && raiding && v.phase === 'raid' && v.doOrDie && !v.tags && !v.bonusTaken) say = 'Touch someone or you are out';
    for (const b of ['attack', 'evade'] as const) this.pads[b].classList.toggle('ask', ask === b);
    if (this.callUntil) say = '';
    const read = v.tick - this.hintedAt;
    if (say === this.hinted || (say && this.hinted && !URGENT.has(say) && read >= 0 && read < READING)) return;
    this.hinted = say;
    this.hintedAt = v.tick;
    if (say) this.hint.textContent = say;
    this.hint.classList.toggle('on', say !== '');
  }
}
