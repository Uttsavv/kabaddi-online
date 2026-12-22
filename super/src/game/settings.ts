import type { Quality } from '../contract.ts';

interface Saved {
  volume: number;
  music: number;
  quality: Quality | null;
  /** The guided raid has been finished or skipped. */
  taught: boolean;
  /** Which match of the ladder comes next, counted from 0. */
  level: number;
  /** How often each one-line hint has been shown. */
  hints: Record<string, number>;
  /** Kabaddi words already explained. */
  words: string[];
}

const KEY = 'super.settings';
const FRESH: Saved = { volume: 0.8, music: 0.8, quality: null, taught: false, level: 0, hints: {}, words: [] };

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
