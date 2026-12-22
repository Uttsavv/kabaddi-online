import { ROSTER } from '../athlete/roster.ts';

export interface Man { readonly full: string; readonly number: number }

const TEAM = 7, US: readonly Man[] = ROSTER.slice(0, TEAM), THEM: readonly Man[] = ROSTER.slice(TEAM);
let visitors = THEM;

/** Who the other side is until somebody else comes to play. */
export function visit(men: readonly Man[] = THEM): readonly Man[] {
  visitors = men;
  return men;
}

export const manOf = (id: number): Man => (id < TEAM ? US[id] : visitors[id - TEAM]);
export const nameOf = (id: number): string => manOf(id).full.split(' ')[0];
