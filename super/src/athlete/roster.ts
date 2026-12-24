import type { AthleteSpec, Mood } from './index.ts';

export interface Player extends AthleteSpec {
  id: string;
  full: string;
  role: 'Raider' | 'Corner' | 'Cover' | 'All-rounder';
  /** Metres. */
  height: number;
}

const team = (side: 0 | 1, men: readonly (readonly [full: string, number: number, role: Player['role'], height: number, mood?: Mood])[]): Player[] =>
  men.map(([full, number, role, height, mood = [0, 0, 0, 0]], i) => {
    const [first, last] = full.split(' ');
    return { id: first.toLowerCase(), full, number, man: side * 7 + i, role, mood, height, team: side, name: last.toUpperCase() };
  });

/** Both sides in the order of `raid.players`. */
export const ROSTER: readonly Player[] = [
  ...team(0, [
    ['Arjun Rao', 7, 'Raider', 1.83, [0.3, 0, 0, 0]], ['Kiran Bhat', 10, 'Raider', 1.69, [-0.35, 0, 0, 0.22]], ['Dev Malik', 3, 'Corner', 1.86, [0.1, 0.12, 0, 0]], ['Manoj Iyer', 11, 'Cover', 1.78],
    ['Rohit Negi', 4, 'Cover', 1.87, [-0.25, 0, 0.1, 0]], ['Vivek Saini', 9, 'All-rounder', 1.79], ['Sanjay Kale', 5, 'Corner', 1.73, [-0.2, 0.15, 0, 0]],
  ]),
  ...team(1, [
    ['Imran Qadri', 2, 'Corner', 1.91, [0.55, 0.1, 0, 0]], ['Yash Gill', 8, 'Raider', 1.68, [-0.3, 0, 0, 0.12]], ['Omkar Shinde', 12, 'Cover', 1.74, [-0.2, 0.2, 0, 0]], ['Lakshay Bedi', 15, 'Cover', 1.92],
    ['Tej Rathore', 6, 'Corner', 1.84, [0.5, 0, 0, 0]], ['Harsh Tomar', 1, 'All-rounder', 1.76], ['Aman Sodhi', 22, 'Raider', 1.89, [-0.15, 0, 0.08, 0]],
  ]),
];

/** Arjun Rao, the raider the owner steers. */
export const HERO = 0;
