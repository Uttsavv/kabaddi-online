import { ROSTER } from '../athlete/roster.ts';
import type { Difficulty, RaidOptions, Skill, Style } from '../sim/index.ts';
import type { Ground } from '../stage/ground.ts';
import type { Man } from './cast.ts';
import { LEVELS } from './match.ts';
import type { MatchPlan } from './match.ts';
import type { RaidEnd } from './session.ts';

const SKILLS = ['rookie', 'competent', 'expert'] as const satisfies readonly Skill[];
export type Level = (typeof LEVELS)[number];
type Grade = 0 | 1 | 2;

/** The village side everybody plays for. */
export const HOME = 'Amrai';
const TEAM = 7;
/** Slot of the raider who is there from the first day. */
export const FIRST = 3;

export type GoalKind = 'bonus' | 'pair' | 'beat' | 'stop' | 'nothing' | 'superTackle' | 'doOrDie' | 'allOut' | 'behind';
export interface Goal { readonly kind: GoalKind; readonly n: number }

/** Where a match is picked up when it does not start from nothing. It is then played to one whistle. */
export interface Situation {
  readonly score: readonly [mine: number, theirs: number];
  readonly seconds: number;
  /** Slots on the mat. Everyone when left out. */
  readonly mine?: readonly number[];
  readonly theirs?: readonly number[];
  /** Empty raids in a row his side has behind it. */
  readonly empties?: number;
}

export interface Fixture {
  readonly id: string;
  readonly round: string;
  readonly team: string;
  readonly men: readonly Man[];
  /** Slot of the man who raids whenever he is on the mat. */
  readonly star: number;
  readonly style: Style;
  /** How well they raid and how well they defend, on normal. */
  readonly raids: Grade;
  readonly guards: Grade;
  /** Seconds in each half, or the moment it is picked up at. */
  readonly play: number | Situation;
  /** Points he has to be ahead by at the whistle. */
  readonly by: number;
  readonly goals: readonly [Goal, Goal];
  readonly before: string;
  readonly after: string;
  /** Slot of the man who will raid for him from now on. */
  readonly joins?: number;
}

export interface Chapter {
  readonly name: string;
  readonly ground: Ground;
  readonly fixtures: readonly Fixture[];
}

/** Seven men in the order of their places, each with his number. */
const seven = (list: string): readonly Man[] => list.split(', ').map((m) => {
  const cut = m.lastIndexOf(' ');
  return { full: m.slice(0, cut), number: Number(m.slice(cut + 1)) };
});

export const CHAPTERS: readonly Chapter[] = [
  {
    name: 'The village', ground: 'mud', fixtures: [
      {
        id: 'river', round: 'Sunday game', team: 'Nadi Paar', star: 4, style: 'reach', raids: 0, guards: 0, play: 90, by: 1,
        men: seven('Golu Pasi 2, Bhola Majhi 14, Lallan Sahu 5, Chotu Kevat 9, Banke Nishad 7, Pappu Bind 11, Ramu Mallah 4'),
        goals: [{ kind: 'bonus', n: 1 }, { kind: 'beat', n: 1 }],
        before: 'The boys from over the river have come to play, as they do every Sunday. Today the whole village is watching.',
        after: 'Masterji shuts his umbrella. \u201cThere is a cup at the sugar mill,\u201d he says. \u201cI have put your names down.\u201d',
      },
      {
        id: 'mill', round: 'Mill cup', team: 'Kolhu Mill', star: 5, style: 'sprinter', raids: 0, guards: 0, play: 120, by: 1, joins: 1,
        men: seven('Hariya Koli 3, Munna Teli 8, Jhabbu Lodhi 21, Kallu Gond 6, Bacchu Yadu 10, Teju Dhobi 99, Raghu Ahir 5'),
        goals: [{ kind: 'stop', n: 1 }, { kind: 'pair', n: 1 }],
        before: 'They play in the yard after the last cane cart has gone. Teju carries the wages in, and nobody has ever robbed him.',
        after: 'Kiran has watched every raid from the wall. \u201cSend me in next time,\u201d he says. Nobody argues.',
      },
      {
        id: 'akhada', round: 'Village final', team: 'Chowk Akhada', star: 2, style: 'patient', raids: 0, guards: 1, by: 1,
        play: { score: [6, 8], seconds: 180, mine: [0, 3, 6] },
        men: seven('Dangal Rai 1, Balli Tyagi 12, Rustam Mor 77, Nahar Dagar 18, Bhima Lathar 9, Gajju Punia 4, Shera Jakhar 13'),
        goals: [{ kind: 'superTackle', n: 1 }, { kind: 'nothing', n: 2 }],
        before: 'Three minutes left, two behind, and only three of you on the mat. The wrestlers are already laughing.',
        after: 'They carry you home past the temple tank. The bus to the district leaves on Friday.',
      },
    ],
  },
  {
    name: 'District and state', ground: 'hall', fixtures: [
      {
        id: 'railway', round: 'District, round one', team: 'Loco Colony', star: 1, style: 'dubki', raids: 1, guards: 0, play: { score: [9, 9], seconds: 180, empties: 2 }, by: 1, joins: 5,
        men: seven('Joseph Minj 5, Ravi Lakra 23, Peter Tirkey 8, Suresh Oraon 10, Anil Kujur 3, Mangal Ekka 17, Birsa Toppo 2'),
        goals: [{ kind: 'doOrDie', n: 1 }, { kind: 'stop', n: 1 }],
        before: 'A real mat, and shoes that squeak on it. It is level, and two empty raids mean the next one has to score.',
        after: 'Vivek phones his mother. \u201cYes, inside a building,\u201d he tells her. From now on he raids too.',
      },
      {
        id: 'canal', round: 'District semi-final', team: 'Canal Works', star: 6, style: 'reach', raids: 0, guards: 1, play: 120, by: 1,
        men: seven('Iqbal Khokhar 4, Nasir Bhatti 16, Karim Lone 7, Yusuf Wani 20, Salim Mir 11, Farid Dar 9, Hamid Rather 32'),
        goals: [{ kind: 'bonus', n: 2 }, { kind: 'beat', n: 2 }],
        before: 'They build walls all week and stand like one on Saturday. Nobody has scored twenty against them this year.',
        after: '\u201cWater finds the way round,\u201d Masterji says, and sleeps the whole bus ride home.',
      },
      {
        id: 'fort', round: 'District final', team: 'Fort School', star: 0, style: 'sprinter', raids: 0, guards: 1, play: { score: [12, 15], seconds: 240, theirs: [3, 6] }, by: 1,
        men: seven('Kabir Solanki 11, Madhav Jadeja 6, Pratap Vaghela 3, Ranveer Zala 15, Uday Gohil 8, Jaidev Barot 2, Bharat Parmar 19'),
        goals: [{ kind: 'allOut', n: 1 }, { kind: 'stop', n: 1 }],
        before: 'Twelve\u2013fifteen down with four minutes left. But five of theirs are sitting out, and the other two look tired.',
        after: 'The school band plays for you instead. The cup is dented, and it is the best thing any of you has ever held.',
      },
      {
        id: 'harbour', round: 'State final', team: 'Harbour Dock', star: 3, style: 'patient', raids: 2, guards: 1, play: { score: [21, 18], seconds: 180, mine: [0, 2, 3, 6] }, by: 1, joins: 4,
        men: seven('Dinesh Tandel 7, Ganpat Koyande 13, Vasant Mhatre 5, Eknath Bhoir 88, Prakash Vaity 10, Nandu Patil 4, Tukaram Naik 1'),
        goals: [{ kind: 'superTackle', n: 1 }, { kind: 'nothing', n: 2 }],
        before: 'Three ahead with three minutes to go, and four men left to hold it. Now they come for you.',
        after: 'State champions. Rohit, who never asks for anything, asks if he might raid in the big hall.',
      },
    ],
  },
  {
    name: 'The nationals', ground: 'arena', fixtures: [
      {
        id: 'hills', round: 'National group', team: 'Hill Guards', star: 1, style: 'dubki', raids: 1, guards: 1, play: 120, by: 1,
        men: seven('Tashi Bhutia 9, Pemba Lepcha 27, Karma Subba 4, Norbu Rai 12, Sonam Limbu 6, Deepen Thapa 3, Mingma Tamang 18'),
        goals: [{ kind: 'beat', n: 2 }, { kind: 'bonus', n: 2 }],
        before: 'Lights, cameras, a roof you cannot see. Dev finds his village on the big screen and forgets to breathe.',
        after: 'A phone comes down the bench. All of Amrai is on it, shouting at once.',
      },
      {
        id: 'steel', round: 'National semi-final', team: 'Steel Town', star: 5, style: 'reach', raids: 1, guards: 1, play: { score: [11, 12], seconds: 240 }, by: 1,
        men: seven('Biren Mahato 5, Subal Hembrom 8, Kanai Murmu 14, Sudhir Pradhan 2, Dulal Mondal 16, Rakhal Sardar 45, Nikhil Bauri 3'),
        goals: [{ kind: 'allOut', n: 1 }, { kind: 'stop', n: 2 }],
        before: 'One behind at the break. \u201cYou have been further behind than this,\u201d says Masterji. \u201cYou were born there.\u201d',
        after: 'The final. That night nobody sleeps, and nobody says so.',
      },
      {
        id: 'capital', round: 'National final', team: 'Capital City', star: 3, style: 'any', raids: 2, guards: 2, play: 150, by: 1,
        men: seven('Vikrant Arora 1, Zubin Daver 21, Rudra Sisodia 6, Aryan Suri 10, Kunal Bakshi 4, Ishaan Khurana 7, Samar Luthra 5'),
        goals: [{ kind: 'superTackle', n: 1 }, { kind: 'behind', n: 1 }],
        before: 'Seven names everybody knows, against seven nobody did. Masterji only says: \u201cPlay as if it were Sunday.\u201d',
        after: 'National champions. On Sunday the boys from over the river come, as they always do, and you play on the mud until dark.',
      },
    ],
  },
];

export const FIXTURES: readonly Fixture[] = CHAPTERS.flatMap((c) => c.fixtures);
export const chapterOf = (f: Fixture): Chapter => CHAPTERS.find((c) => c.fixtures.includes(f))!;

const TIMES = ['', '', ' twice', ' three times'] as const;
const first = (full: string): string => full.split(' ')[0];

export function goalText({ kind, n }: Goal, f: Fixture): string {
  switch (kind) {
    case 'bonus': return n === 1 ? 'Take a bonus' : `Take ${n} bonuses`;
    case 'pair': return 'Two points in one raid';
    case 'beat': return `Beat a tackle and get home${TIMES[n]}`;
    case 'stop': return `Stop ${first(f.men[f.star].full)}${TIMES[n]}`;
    case 'nothing': return `Send them home empty${TIMES[n]}`;
    case 'superTackle': return 'Make a super tackle';
    case 'doOrDie': return 'Score in a do-or-die raid';
    case 'allOut': return 'Get them all out';
    case 'behind': return 'Be behind, and win';
  }
}

export const HOW: Record<GoalKind, string> = {
  bonus: 'A foot past their far line, with six or more of them on the mat.',
  pair: 'A second touch, or a touch and the bonus.',
  beat: 'Dodge as he dives, then run.',
  stop: 'Tackle him, or keep him in until his breath is gone.',
  nothing: 'Stay out of his reach until he has to turn back.',
  superTackle: 'A catch with three or fewer of you left. Worth 2.',
  doOrDie: 'It comes after two empty raids in a row.',
  allOut: 'All seven out at once. Worth 2 more.',
  behind: 'It is not over until the whistle.',
};

interface Note { readonly expect: string; readonly answer: string }

/** What each way of raiding looks like from the other side, and what beats it. */
export const RAIDING: Record<Style, Note> = {
  reach: { expect: 'long arms, tries from far out.', answer: 'Stand a step further back, and go when he misses.' },
  sprinter: { expect: 'fast feet, one touch and gone.', answer: 'Do not chase. Wait on his way home.' },
  dubki: { expect: 'goes deep and ducks under hands.', answer: 'Let him come deep, then go.' },
  patient: { expect: 'fakes, and waits for you to jump.', answer: 'Do not bite. His breath runs out, not yours.' },
  any: { expect: 'long arms. After him, each man raids his own way.', answer: 'See who comes in before you move.' },
};

/** What each grade of defence does in the sim: how it takes a feint, how many run back, how fast a deep step is punished. */
export const GUARDING: Record<Difficulty, Note> = {
  easy: { expect: 'They jump at fakes, and only two run back.', answer: 'Feint, touch the man who jumps, go home.' },
  normal: { expect: 'After a touch, three run back to shut the way.', answer: 'Turn for home the moment you touch.' },
  hard: { expect: 'Hard to fool, and quick when you step deep.', answer: 'Short steps in and out. One touch is plenty.' },
};

/** What the choice of easy, normal or hard makes of their two grades. Easy sends everybody a side that is still learning to defend. */
const graded = (g: Grade, level: Level): Grade => Math.max(0, Math.min(2, g + LEVELS.indexOf(level) - 1)) as Grade;
export const skillOf = (f: Fixture, level: Level): Skill => SKILLS[graded(f.raids, level)];
export const guardOf = (f: Fixture, level: Level): Level => (level === 'easy' ? 'easy' : LEVELS[graded(f.guards, level)]);

export function winText(f: Fixture): string {
  const must = f.by > 1 ? `Win by ${f.by} or more` : 'Win';
  if (typeof f.play === 'number') return `${must}. Two halves of ${clock(f.play)}.`;
  const [mine, theirs] = f.play.score, gap = mine - theirs;
  return `${must}. ${gap === 0 ? `Level at ${mine}\u2013${theirs}` : gap > 0 ? `${mine}\u2013${theirs} up` : `${mine}\u2013${theirs} down`}, ${clock(f.play.seconds)} left.`;
}
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function planOf(f: Fixture, level: Level, raider: number): MatchPlan {
  const at = typeof f.play === 'number' ? null : f.play;
  const sim: Partial<RaidOptions> = { raiderSkill: skillOf(f, level), style: f.style, onMat: [at?.mine ?? null, at?.theirs ?? null], empties: at?.empties ?? 0 };
  return { level: guardOf(f, level), half: at ? at.seconds : (f.play as number), raider, star: f.star, start: at?.score ?? [0, 0], last: at !== null, sim };
}

/** One finished raid, as the goals look at it. */
export interface Deed {
  readonly end: Pick<RaidEnd, 'result' | 'superTackle'>;
  /** His side raided. */
  readonly ours: boolean;
  readonly raider: number;
  readonly doOrDie: boolean;
  readonly mine: number;
  readonly theirs: number;
  readonly swept: boolean;
  readonly bonus: boolean;
  /** Tackles he got out of. */
  readonly beaten: number;
  /** Points he is ahead by, or behind by when below zero. */
  readonly lead: number;
}

/** Keeps the count of both side goals through a match. */
export class Tracker {
  private readonly counts: [number, number] = [0, 0];
  private trailed: boolean;

  constructor(readonly fixture: Fixture) {
    this.trailed = typeof fixture.play !== 'number' && fixture.play.score[0] < fixture.play.score[1];
  }

  count(i: 0 | 1): number { return Math.min(this.counts[i], this.fixture.goals[i].n); }
  done(i: 0 | 1): boolean { return this.counts[i] >= this.fixture.goals[i].n; }

  /** Returns the goals this raid finished. */
  settle(d: Deed): readonly Goal[] {
    this.trailed ||= d.lead < 0;
    return this.add((g) => this.earned(g, d));
  }

  /** The whistle. `behind` can only be known here. */
  whistle(won: boolean): void {
    this.add((g) => (g.kind === 'behind' && won && this.trailed));
  }

  private add(yes: (g: Goal) => boolean): readonly Goal[] {
    return this.fixture.goals.filter((g, i) => {
      if (!yes(g)) return false;
      const was = this.counts[i as 0 | 1]++;
      return was + 1 === g.n;
    });
  }

  private earned({ kind }: Goal, d: Deed): boolean {
    const home = d.end.result === 'escape', { ours } = d;
    switch (kind) {
      case 'bonus': return ours && home && d.bonus;
      case 'pair': return ours && home && d.mine >= 2;
      case 'beat': return ours && home && d.beaten > 0;
      case 'stop': return !ours && d.raider === TEAM + this.fixture.star && !home && d.end.result !== 'empty';
      case 'nothing': return !ours && d.end.result === 'empty';
      case 'superTackle': return !ours && d.end.superTackle;
      case 'doOrDie': return ours && d.doOrDie && home;
      case 'allOut': return d.swept && d.mine > d.theirs;
      case 'behind': return false;
    }
  }
}

export interface Progress {
  readonly version: 1;
  readonly level: Level;
  /** Slot of the man he sends in. */
  readonly raider: number;
  readonly won: readonly string[];
  /** Side goals reached, as the match and the place in its list. */
  readonly goals: readonly string[];
}

export const NEW: Progress = { version: 1, level: 'easy', raider: FIRST, won: [], goals: [] };
const goalKey = (f: Fixture, i: number): string => `${f.id}.${i}`;
const GOALS: ReadonlySet<string> = new Set(FIXTURES.flatMap((f) => f.goals.map((_, i) => goalKey(f, i))));

/** Matches are won in order, so whatever follows a gap in a save does not count. */
const run = (won: ReadonlySet<unknown>): readonly string[] => {
  const gap = FIXTURES.findIndex((f) => !won.has(f.id));
  return FIXTURES.slice(0, gap < 0 ? FIXTURES.length : gap).map((f) => f.id);
};

export const squad = (p: Pick<Progress, 'won'>): readonly number[] => [FIRST, ...FIXTURES.flatMap((f) => (f.joins !== undefined && p.won.includes(f.id) ? [f.joins] : []))];

export function readProgress(saved: unknown): Progress {
  if (typeof saved !== 'object' || saved === null) return NEW;
  const s = saved as Record<string, unknown>;
  if (s.version !== NEW.version) return NEW;
  const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
  const won = run(new Set(list(s.won))), raider = squad({ won }).find((slot) => slot === s.raider);
  return {
    version: 1, level: LEVELS.find((l) => l === s.level) ?? NEW.level, raider: raider ?? FIRST, won,
    goals: [...new Set(list(s.goals))].filter((g): g is string => typeof g === 'string' && GOALS.has(g) && FIXTURES.some((f, i) => g.startsWith(`${f.id}.`) && i <= won.length)),
  };
}

export const isOpen = (p: Progress, f: Fixture): boolean => FIXTURES.indexOf(f) <= p.won.length;
export const reached = (p: Progress, f: Fixture, i: number): boolean => p.goals.includes(goalKey(f, i));
export const nextUp = (p: Progress): Fixture | null => FIXTURES[p.won.length] ?? null;
export const winsIt = (f: Fixture, [mine, theirs]: readonly [number, number]): boolean => mine - theirs >= f.by;

/** Side goals count even in a match that is lost. */
export function record(p: Progress, t: Tracker, won: boolean): Progress {
  const f = t.fixture;
  return {
    ...p, won: won && !p.won.includes(f.id) ? run(new Set([...p.won, f.id])) : p.won,
    goals: [...new Set([...p.goals, ...([0, 1] as const).filter((i) => t.done(i)).map((i) => goalKey(f, i))])],
  };
}

const PLACE: Record<number, string> = { 1: 'left in', 3: 'centre', 4: 'right cover', 5: 'right in' };
/** Whom he can send in, and where the same man stands when they defend. */
export const raiderText = (slot: number): string => `${first(ROSTER[slot].full)}, ${PLACE[slot]}`;
export const joinText = (slot: number): string => `${first(ROSTER[slot].full)} can raid for you now. He defends at ${PLACE[slot]}.`;
