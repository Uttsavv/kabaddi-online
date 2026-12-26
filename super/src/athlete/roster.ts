import type { Temper } from '../contract.ts';
import type { AthleteSpec } from './index.ts';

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

const team = (side: 0 | 1, men: readonly (readonly [full: string, number: number, role: Player['role'], build: number, temper: Temper])[]): Player[] =>
  men.map(([full, number, role, build, temper]) => {
    const [first, last] = full.split(' ');
    return { id: first.toLowerCase(), full, number, build, role, temper, height: HEIGHTS[build], team: side, name: last.toUpperCase() };
  });

/** Both sides in the order of `raid.players`. */
export const ROSTER: readonly Player[] = [
  ...team(0, [
    ['Arjun Rao', 7, 'Raider', 0, 'locked'], ['Kiran Bhat', 10, 'Raider', 1, 'joker'], ['Dev Malik', 3, 'Corner', 2, 'serious'], ['Manoj Iyer', 11, 'Cover', 3, 'loose'],
    ['Rohit Negi', 4, 'Cover', 4, 'loose'], ['Vivek Saini', 9, 'All-rounder', 1, 'locked'], ['Sanjay Kale', 5, 'Corner', 3, 'serious'],
  ]),
  ...team(1, [
    ['Imran Qadri', 2, 'Corner', 2, 'serious'], ['Yash Gill', 8, 'Raider', 1, 'joker'], ['Omkar Shinde', 12, 'Cover', 3, 'locked'], ['Lakshay Bedi', 15, 'Cover', 4, 'loose'],
    ['Tej Rathore', 6, 'Corner', 3, 'serious'], ['Harsh Tomar', 1, 'All-rounder', 1, 'joker'], ['Aman Sodhi', 22, 'Raider', 2, 'locked'],
  ]),
];

/** Arjun Rao, the raider the owner steers. */
export const HERO = 0;
