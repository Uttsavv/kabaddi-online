import type { Side } from '../contract.ts';
import type { Difficulty, RaidOptions, SimView, Style } from '../sim/index.ts';
import { manOf } from './cast.ts';
import type { RaidEnd } from './session.ts';

export const HALVES = [2, 3, 5] as const;
export const LEVELS = ['easy', 'normal', 'hard'] as const satisfies readonly Difficulty[];
/** Slots a person may raid with. */
export const RAIDERS = [3, 1, 5] as const;

export const STYLES: Record<Style, string> = {
  any: 'All-round raider', reach: 'Long arms, reaches from far out', sprinter: 'Fast feet, one touch and gone', dubki: 'Goes deep and ducks under chains', patient: 'Fakes and waits for a mistake',
};

/** What a match is played under. */
export interface MatchPlan {
  /** How well the robots of both sides defend. */
  readonly level: Difficulty;
  /** Seconds in each half. */
  readonly half: number;
  /** Slot he sends in, and the slot they send in, or null when their best men take turns. */
  readonly raider: number;
  readonly star: number | null;
  readonly start: readonly [mine: number, theirs: number];
  /** Picked up late in the second half, so the first whistle is the last. */
  readonly last: boolean;
  readonly sim: Partial<RaidOptions>;
}

export const quick = (level: Difficulty, minutes: number, raider: number): MatchPlan => ({ level, half: minutes * 60, raider, star: null, start: [0, 0], last: false, sim: {} });

export interface Tale { readonly raidPoints: number; readonly tacklePoints: number; readonly stops: number; readonly allOuts: number }
type Sums = { -readonly [K in keyof Tale]: Tale[K] };
const none = (): Sums => ({ raidPoints: 0, tacklePoints: 0, stops: 0, allOuts: 0 });

/** The clock in minutes and seconds, or what is being played once it has run out. */
export function clockText(v: Pick<SimView, 'clock' | 'half' | 'extra'>, last = false): string {
  if (v.extra) return 'Extra raids';
  const left = Math.ceil(v.clock), half = v.half === 1 && !last ? '1st half' : '2nd half';
  return left ? `${half} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${half}, last raid`;
}

/** Whether this raid put the last man of a side out. */
export function sweeps(end: Pick<RaidEnd, 'result'>, v: Pick<SimView, 'players' | 'raidingSide'>): boolean {
  if (end.result === 'empty') return false;
  if (end.result === 'escape') return v.players.every((p) => !p.onMat || p.side === v.raidingSide || p.touched);
  return v.players.filter((p) => p.onMat && p.side === v.raidingSide).length === 1;
}

/** Everything a match remembers for the breaks: a few sums for each side and its biggest moment. */
export class Match {
  readonly tale: readonly [Sums, Sums] = [none(), none()];
  best: { readonly text: string; readonly worth: number } | null = null;
  private readonly was: [number, number] = [0, 0];

  constructor(readonly plan: MatchPlan) {}

  options(seed: number): Omit<RaidOptions, 'humanSide'> {
    const { level, half, raider, star, sim } = this.plan;
    return { seed, difficulty: level, humanSlot: raider, mode: 'match', half, captains: [raider, star], raidingSide: 0, ...sim };
  }

  /** The sim counts from nothing; the score everybody sees starts where the match was picked up. */
  score(v: Pick<SimView, 'score'>): readonly [number, number] {
    return [v.score[0] + this.plan.start[0], v.score[1] + this.plan.start[1]];
  }

  /** The raid that has just ended was the last one. */
  over(v: Pick<SimView, 'score' | 'phase' | 'clock' | 'half' | 'extra'>): boolean {
    if (v.phase === 'over') return true;
    const [mine, theirs] = this.score(v);
    return v.phase === 'result' && v.clock <= 0 && v.extra === 0 && (this.plan.last || (v.half === 2 && mine !== theirs));
  }

  /** Counts one finished raid and returns what each side got from it. */
  finish(end: RaidEnd, v: Pick<SimView, 'score' | 'raidingSide' | 'raider' | 'clock' | 'half' | 'extra'>, swept: boolean): readonly [number, number] {
    const got: [number, number] = [v.score[0] - this.was[0], v.score[1] - this.was[1]], raid = v.raidingSide, other = (1 - raid) as Side;
    this.was[0] = v.score[0];
    this.was[1] = v.score[1];
    this.tale[raid].raidPoints += got[raid];
    this.tale[other].tacklePoints += got[other];
    if (end.result !== 'escape' && end.result !== 'empty') this.tale[other].stops++;
    if (swept) this.tale[got[raid] > got[other] ? raid : other].allOuts++;
    const mine = got[0] >= got[1], worth = Math.max(got[0], got[1]) + (mine ? 0.5 : 0) + (end.superRaid || end.superTackle ? 1 : 0) + (v.half === 2 ? 0.1 : 0);
    if (Math.max(...got) > 1 && worth > (this.best?.worth ?? 0)) {
      const man = manOf(v.raider), what = end.superRaid ? `${man.full}\u2019s super raid` : end.superTackle ? `the super tackle on ${man.full}` : swept ? 'the all out' : `${man.full}\u2019s raid`;
      this.best = { worth, text: `Best moment: ${what}, ${Math.max(...got)} points to ${mine ? 'you' : 'them'}.` };
    }
    return got;
  }
}
