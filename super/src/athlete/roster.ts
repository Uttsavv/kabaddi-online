import type { Temper } from '../contract.ts';
import type { AthleteSpec } from './index.ts';
import type { Look } from './looks.ts';

export interface Player extends AthleteSpec {
  id: string;
  full: string;
  role: 'Raider' | 'Corner' | 'Cover' | 'All-rounder';
  /** Metres. */
  height: number;
  temper: Temper;
}

/** Metres, by build: raider, light raider, corner, cover, tall. */
const HEIGHTS = [1.79, 1.79, 1.92, 1.72, 1.94] as const;

const team = (side: 0 | 1, men: readonly (readonly [full: string, number: number, role: Player['role'], build: number, temper: Temper, look: Look])[]): Player[] =>
  men.map(([full, number, role, build, temper, look]) => {
    const [first, last] = full.split(' ');
    return { id: first.toLowerCase(), full, number, build, role, temper, look, height: HEIGHTS[build], team: side, name: last.toUpperCase() };
  });

const look = (sides: number, face: number, share: number, hair: number | null, beard: number | null, tone = 1, band: number | null = null): Look => ({ face, share, hair, beard, band, sides, tone });

/** Both sides in the order of `raid.players`. */
export const ROSTER: readonly Player[] = [
  ...team(0, [
    ['Arjun Rao', 7, 'Raider', 0, 'locked', look(0.35, 0, 0, 0, null, 1, 0)],
    ['Kiran Bhat', 10, 'Raider', 1, 'joker', look(0, 1, 0, 1, 1, 0.75)],
    ['Dev Malik', 3, 'Corner', 2, 'serious', look(0.45, 2, 0, null, 2)],
    ['Manoj Iyer', 11, 'Cover', 3, 'loose', look(1, 3, 0, 3, 3)],
    ['Rohit Negi', 4, 'Cover', 4, 'loose', look(0.9, 4, 0, 4, 4)],
    ['Vivek Saini', 9, 'All-rounder', 1, 'locked', look(0.6, 4, 0.55, 0, 4, 0.72)],
    ['Sanjay Kale', 5, 'Corner', 3, 'serious', look(0.8, 2, 0.5, null, 3, 1.25)],
  ]),
  ...team(1, [
    ['Imran Qadri', 2, 'Corner', 2, 'serious', look(1, 0, 0.5, null, 3, 1.5)],
    ['Yash Gill', 8, 'Raider', 1, 'joker', look(0.3, 3, 0.5, null, null, 0.85)],
    ['Omkar Shinde', 12, 'Cover', 3, 'locked', look(0.6, 4, 0.5, null, 1, 0.8)],
    ['Lakshay Bedi', 15, 'Cover', 4, 'loose', look(1, 2, 0.45, 0, 2, 0.75)],
    ['Tej Rathore', 6, 'Corner', 3, 'serious', look(0.85, 0, 0.55, 4, null, 1.35)],
    ['Harsh Tomar', 1, 'All-rounder', 1, 'joker', look(0.7, 2, 0.5, 3, 4, 0.62)],
    ['Aman Sodhi', 22, 'Raider', 0, 'locked', look(0, 4, 0.55, 1, 2, 0.8)],
  ]),
];

/** Arjun Rao, the raider the owner steers. */
export const HERO = 0;
