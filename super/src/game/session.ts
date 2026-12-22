import type { GameEvent } from '../contract.ts';
import type { Aftermath, Difficulty, RaidOptions } from '../sim/index.ts';

export type RaidEnd = Extract<GameEvent, { kind: 'raidEnd' }>;

export const RAIDS = 5;
const TEAM = 7;

export interface Tally {
  readonly result: RaidEnd['result'];
  readonly mine: number;
  readonly theirs: number;
  /** All seven were out, so two more points and all of them come back. */
  readonly allOut: boolean;
  /** How many of their men came back in. */
  readonly back: number;
}

/** The last five raids of a match that is being lost. Who is out and how many raids came home empty carry from one to the next. */
export class Session {
  readonly score: [mine: number, theirs: number];
  readonly raids: Tally[] = [];
  private mat: readonly number[] | null = null;
  private empties = 0;
  private form = 0;

  constructor(readonly level: number) {
    this.score = [0, Session.deficit(level)];
  }

  static deficit(level: number): number {
    return Math.min(5, 1 + level);
  }

  get number(): number { return this.raids.length + 1; }
  get left(): number { return RAIDS - this.raids.length; }
  get over(): boolean { return this.left === 0; }
  get won(): boolean { return this.score[0] > this.score[1]; }
  get doOrDie(): boolean { return this.empties >= 2; }
  get carry(): Pick<RaidOptions, 'onMat' | 'empties'> { return { onMat: [null, this.mat], empties: this.empties }; }

  /** Follows how the player is doing: up after points, down after being caught. */
  get difficulty(): Difficulty {
    const hard = this.level * 0.5 + this.form;
    return hard < 0.5 ? 'easy' : hard < 2 ? 'normal' : 'hard';
  }

  finish(result: RaidEnd['result'], [mine, theirs]: readonly [number, number], after: Aftermath): Tally {
    const before = this.mat?.length ?? TEAM, now = after.onMat[1].length, home = result === 'escape';
    this.mat = after.onMat[1];
    this.empties = after.empties;
    this.form = Math.max(-1, Math.min(1.5, this.form + (home ? 0.5 : result === 'empty' ? 0 : -0.5)));
    this.score[0] += mine;
    this.score[1] += theirs;
    const tally: Tally = { result, mine, theirs, allOut: home && mine > 2 && now === TEAM, back: Math.max(0, home ? 0 : now - before) };
    this.raids.push(tally);
    return tally;
  }
}
