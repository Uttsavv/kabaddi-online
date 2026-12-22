import type { Quality } from '../contract.ts';
import { NEW, readProgress } from './campaign.ts';
import type { Progress } from './campaign.ts';
import { HALVES, LEVELS, RAIDERS } from './match.ts';

export interface Saved {
  volume: number;
  music: number;
  quality: Quality | null;
  /** The guided raid has been finished or skipped. */
  taught: boolean;
  /** Which match of the ladder comes next, counted from 0. */
  level: number;
  /** The guided defence has been finished or skipped. */
  guarded: boolean;
  /** How the player last set up a quick match. */
  match: { level: (typeof LEVELS)[number]; minutes: number; raider: number };
  campaign: Progress;
  /** How often each one-line hint has been shown. */
  hints: Record<string, number>;
  /** Kabaddi words already explained. */
  words: string[];
}

const KEY = 'super.settings';
const FRESH: Saved = { volume: 0.8, music: 0.8, quality: null, taught: false, guarded: false, match: { level: 'easy', minutes: 3, raider: 3 }, campaign: NEW, level: 0, hints: {}, words: [] };

const table = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const share = (v: unknown, or: number): number => (typeof v === 'number' && v >= 0 && v <= 1 ? v : or);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Takes whatever a browser kept, from any version or half written, and leaves out what does not fit. */
export function readSaved(text: string | null): Saved {
  let s: Record<string, unknown> = {};
  try { s = table(JSON.parse(text ?? '{}')); } catch { s = {}; }
  const m = table(s.match);
  return {
    volume: share(s.volume, FRESH.volume), music: share(s.music, FRESH.music),
    quality: (['low', 'medium', 'high'] as const).find((q) => q === s.quality) ?? null,
    taught: s.taught === true, guarded: s.guarded === true, level: count(s.level) ? s.level : 0,
    match: { level: LEVELS.find((l) => l === m.level) ?? FRESH.match.level, minutes: HALVES.find((h) => h === m.minutes) ?? FRESH.match.minutes, raider: RAIDERS.find((r) => r === m.raider) ?? FRESH.match.raider },
    campaign: readProgress(s.campaign),
    hints: Object.fromEntries(Object.entries(table(s.hints)).filter((h): h is [string, number] => count(h[1]))),
    words: Array.isArray(s.words) ? s.words.filter((w): w is string => typeof w === 'string') : [],
  };
}

function kept(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export const settings: Readonly<Saved> = readSaved(kept());

export function save(change: Partial<Saved>): void {
  Object.assign(settings, change);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { return; }
}
