import type { AthleteSpec } from './index.ts';

export interface Player extends AthleteSpec {
  id: string;
  full: string;
  role: 'Raider' | 'Corner' | 'Cover' | 'All-rounder';
  /** Metres. */
  height: number;
}

/** Metres, by build: raider, light raider, corner, cover, tall. */
const HEIGHTS = [1.79, 1.79, 1.92, 1.72, 1.94] as const;

const team = (side: 0 | 1, men: readonly (readonly [full: string, number: number, role: Player['role'], build: number])[]): Player[] =>
  men.map(([full, number, role, build]) => {
    const [first, last] = full.split(' ');
    return { id: first.toLowerCase(), full, number, build, role, height: HEIGHTS[build], team: side, name: last.toUpperCase() };
  });

/** Both sides in the order of `raid.players`, each man at the index of his place in ROLES. Raiders and all-rounders defend in the middle and beside the corners. */
export const ROSTER: readonly Player[] = [
  ...team(0, [
    ['Dev Malik', 3, 'Corner', 2], ['Kiran Bhat', 10, 'Raider', 1], ['Manoj Iyer', 11, 'Cover', 3], ['Arjun Rao', 7, 'Raider', 0],
    ['Rohit Negi', 4, 'Cover', 4], ['Vivek Saini', 9, 'All-rounder', 1], ['Sanjay Kale', 5, 'Corner', 2],
  ]),
  ...team(1, [
    ['Imran Qadri', 2, 'Corner', 2], ['Yash Gill', 8, 'Raider', 1], ['Omkar Shinde', 12, 'Cover', 3], ['Aman Sodhi', 22, 'Raider', 0],
    ['Lakshay Bedi', 15, 'Cover', 4], ['Harsh Tomar', 1, 'All-rounder', 1], ['Tej Rathore', 6, 'Corner', 2],
  ]),
];

/** Arjun Rao, the raider the owner steers. */
export const HERO = ROSTER.findIndex((p) => p.id === 'arjun');
