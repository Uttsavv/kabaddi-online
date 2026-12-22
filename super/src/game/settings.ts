import type { Quality } from '../contract.ts';

interface Saved {
  volume: number;
  music: number;
  /** Share of the usual speed the view turns at. */
  sense: number;
  quality: Quality | null;
  /** The guided raid has been finished or skipped. */
  taught: boolean;
  /** Which match of the ladder comes next, counted from 0. */
  level: number;
  /** The guided defence has been finished or skipped. */
  guarded: boolean;
  /** How the player last set up a quick match. */
  match: { level: 'easy' | 'normal' | 'hard'; minutes: number; raider: number };
  /** How often each one-line hint has been shown. */
  hints: Record<string, number>;
  /** How often each named move has been pulled off. */
  moves: Record<string, number>;
  /** Kabaddi words already explained. */
  words: string[];
}

const KEY = 'super.settings';
const FRESH: Saved = { volume: 0.8, music: 0.8, sense: 1, quality: null, taught: false, guarded: false, match: { level: 'easy', minutes: 3, raider: 3 }, level: 0, hints: {}, moves: {}, words: [] };

function read(): Saved {
  try {
    return { ...structuredClone(FRESH), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return structuredClone(FRESH);
  }
}

export const settings: Readonly<Saved> = read();

export function save(change: Partial<Saved>): void {
  Object.assign(settings, change);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { return; }
}
