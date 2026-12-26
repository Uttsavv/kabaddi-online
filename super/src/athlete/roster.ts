import type { Temper } from '../contract.ts';
import type { AthleteSpec } from './index.ts';

export interface Player extends AthleteSpec {
  id: string;
  full: string;
  role: 'Raider' | 'Corner' | 'Cover' | 'All-rounder';
  /** Metres. */
  height: number;
}

const team = (side: 0 | 1, men: readonly (readonly [full: string, number: number, role: Player['role'], height: number, temper: Temper])[]): Player[] =>
  men.map(([full, number, role, height, temper], i) => {
    const [first, last] = full.split(' ');
    return { id: first.toLowerCase(), full, number, man: side * 7 + i, role, temper, height, team: side, name: last.toUpperCase() };
  });

/** Both sides in the order of `raid.players`. */
export const ROSTER: readonly Player[] = [
  ...team(0, [
    ['Arjun Rao', 7, 'Raider', 1.83, 'locked'], ['Kiran Bhat', 10, 'Raider', 1.69, 'joker'], ['Dev Malik', 3, 'Corner', 1.86, 'serious'], ['Manoj Iyer', 11, 'Cover', 1.78, 'loose'],
    ['Rohit Negi', 4, 'Cover', 1.87, 'loose'], ['Vivek Saini', 9, 'All-rounder', 1.79, 'locked'], ['Sanjay Kale', 5, 'Corner', 1.73, 'serious'],
  ]),
  ...team(1, [
    ['Imran Qadri', 2, 'Corner', 1.91, 'serious'], ['Yash Gill', 8, 'Raider', 1.68, 'joker'], ['Omkar Shinde', 12, 'Cover', 1.74, 'locked'], ['Lakshay Bedi', 15, 'Cover', 1.92, 'loose'],
    ['Tej Rathore', 6, 'Corner', 1.84, 'serious'], ['Harsh Tomar', 1, 'All-rounder', 1.76, 'joker'], ['Aman Sodhi', 22, 'Raider', 1.89, 'locked'],
  ]),
];

/** Arjun Rao, the raider the owner steers. */
export const HERO = 0;
