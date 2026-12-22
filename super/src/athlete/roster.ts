import type { AthleteSpec } from './index.ts';

export interface Player extends AthleteSpec {
  /** Names the player's own face files and mesh. */
  id: string;
  full: string;
  role: 'Raider' | 'Corner' | 'Cover' | 'All-rounder';
  /** Metres. */
  height: number;
}

const team = (side: 0 | 1, men: readonly (readonly [full: string, number: number, role: Player['role'], height: number])[]): Player[] =>
  men.map(([full, number, role, height], i) => {
    const [first, last] = full.split(' ');
    return { id: first.toLowerCase(), full, number, build: side * 7 + i, role, height, team: side, name: last.toUpperCase() };
  });

/** Both sides in the order of `raid.players`. The first man is the one the owner steers. */
export const ROSTER: readonly Player[] = [
  ...team(0, [
    ['Arjun Rao', 7, 'Raider', 1.83], ['Kiran Bhat', 10, 'Raider', 1.69], ['Dev Malik', 3, 'Corner', 1.81], ['Sanjay Kale', 5, 'Corner', 1.75],
    ['Manoj Iyer', 11, 'Cover', 1.77], ['Rohit Negi', 4, 'Cover', 1.79], ['Vivek Saini', 9, 'All-rounder', 1.78],
  ]),
  ...team(1, [
    ['Aman Sodhi', 22, 'Raider', 1.85], ['Yash Gill', 8, 'Raider', 1.68], ['Imran Qadri', 2, 'Corner', 1.80], ['Tej Rathore', 6, 'Corner', 1.83],
    ['Omkar Shinde', 12, 'Cover', 1.74], ['Lakshay Bedi', 15, 'Cover', 1.82], ['Harsh Tomar', 1, 'All-rounder', 1.76],
  ]),
];
