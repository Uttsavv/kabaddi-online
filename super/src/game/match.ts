import type { Side } from '../contract.ts';
import { ROSTER } from '../athlete/roster.ts';
import type { Difficulty, RaidOptions, SimView, Style } from '../sim/index.ts';
import type { RaidEnd } from './session.ts';

export const HALVES = [2, 3, 5] as const;
export const LEVELS = ['easy', 'normal', 'hard'] as const satisfies readonly Difficulty[];
/** Slots a person may raid with. */
export const RAIDERS = [3, 1, 5] as const;

export const STYLES: Record<Style, string> = {
  any: 'All-round raider', reach: 'Long arms: reaches from far out', sprinter: 'Fast feet: one touch and gone', dubki: 'Goes deep and ducks under chains', patient: 'Fakes and waits for a mistake',
};

export interface Tale { readonly raidPoints: number; readonly tacklePoints: number; readonly stops: number; readonly allOuts: number }
type Sums = { -readonly [K in keyof Tale]: Tale[K] };
const none = (): Sums => ({ raidPoints: 0, tacklePoints: 0, stops: 0, allOuts: 0 });

/** The clock in minutes and seconds, or what is being played once it has run out. */
export function clockText(v: Pick<SimView, 'clock' | 'half' | 'extra'>): string {
  if (v.extra) return 'Extra raids';
  const left = Math.ceil(v.clock), half = v.half === 1 ? '1st half' : '2nd half';
  return left ? `${half} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${half}, last raid`;
}

/** Everything a match remembers for the breaks: a few sums for each side and its biggest moment. */
export class Match {
  readonly tale: readonly [Sums, Sums] = [none(), none()];
  best: { readonly text: string; readonly worth: number } | null = null;
  private readonly was: [number, number] = [0, 0];

  constructor(readonly level: Difficulty, readonly minutes: number, readonly raider: number) {}

  /** The side that raids first changes from match to match, so nobody always has the last raid. */
  options(seed: number): Omit<RaidOptions, 'humanSide'> {
    return { seed, difficulty: this.level, humanSlot: this.raider, mode: 'match', half: this.minutes * 60, captains: [this.raider, null], raidingSide: 0 };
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
      const man = ROSTER[v.raider], what = end.superRaid ? `${man.full}\u2019s super raid` : end.superTackle ? `the super tackle on ${man.full}` : swept ? 'the all out' : `${man.full}\u2019s raid`;
      this.best = { worth, text: `Best moment: ${what}, ${Math.max(...got)} points to ${mine ? 'you' : 'them'}.` };
    }
    return got;
  }
}
