import type { GameEvent } from '../contract.ts';
import type { Bus } from '../sound/mixer.ts';
import type { Loop, Shot } from '../sound/bank.ts';
import { SHOTS } from '../sound/bank.ts';

type Stem<S> = S extends `${infer B}${'0' | '1' | '2' | '3' | '4' | '5'}` ? B : S;
/** The crowd's roar is not a voice of its own: it is the end of a great raid. */
export type Voice = Exclude<Stem<Shot>, 'roar'>;
export const SHELVES = ['Hits', 'Shoes and cloth', 'Shouts', 'Crowd', 'Calls', 'Music'] as const;
type Row = readonly [name: string, bus: Bus, group: (typeof SHELVES)[number], note: string];

/** One line per sound. A sound with several takes plays a different one each time in the game. */
export const VOICES: Record<Voice, Row> = {
  slap: ['Touch', 'hits', 'Hits', 'Palm on skin'],
  grab: ['Grab', 'hits', 'Hits', 'Hands close on the raider'],
  land: ['Body on the mat', 'hits', 'Hits', 'Louder with force'],
  step: ['Footstep', 'body', 'Shoes and cloth', 'Every man on the mat, softer with distance'],
  squeak: ['Shoe squeak', 'body', 'Shoes and cloth', 'Hard turns, feints, dodges'],
  reach: ['Reach', 'body', 'Shoes and cloth', 'A touch or a feint leaves'],
  cloth: ['Cloth', 'body', 'Shoes and cloth', 'Dodge, dubki, a tackle that misses'],
  effort: ['Raider effort', 'voice', 'Shouts', 'A reach, a hop, breaking free'],
  strain: ['Raider strains', 'voice', 'Shouts', 'Held'],
  grunt: ['Defender grunt', 'others', 'Shouts', 'A tackle is coming, from where he stands'],
  ouch: ['Touched defender', 'others', 'Shouts', 'He is out'],
  praise: ['Named move', 'desk', 'Calls', 'Longer and higher the rarer the move'],
  pack: ['The pack shouts', 'others', 'Shouts', 'A second man joins the hold, or your own side calls a play'],
  relief: ['Breath of relief', 'voice', 'Shouts', 'Home'],
  gasp: ['Gasp', 'crowd', 'Crowd', 'He is grabbed'],
  ohh: ['Ohh', 'crowd', 'Crowd', 'A clean beat, a hop, a dubki, a miss'],
  triumph: ['Triumph', 'crowd', 'Crowd', 'Home with two or more'],
  aww: ['Aww', 'crowd', 'Crowd', 'Raid lost'],
  whistle: ['Whistle', 'desk', 'Calls', 'The raid is over'],
  tick: ['Button', 'desk', 'Calls', 'Menus'],
  win: ['Match won', 'music', 'Music', 'Your side wins'],
  sting: ['Super raid', 'music', 'Music', 'Your super raid or super tackle'],
};
const CROWD_ROAR = ['roar1', 'roar2'] as const satisfies readonly Shot[];
const names = Object.keys(SHOTS) as Shot[];
const stem = (s: Shot): Voice => s.replace(/\d$/, '') as Voice;
export const takesOf = (v: Voice): Shot[] => names.filter((n) => stem(n) === v && !(CROWD_ROAR as readonly Shot[]).includes(n));
export const crowdRoar = CROWD_ROAR;

export const LAYER_NAMES: Record<Loop, readonly [name: string, group: 'Breath' | 'Stands', note: string]> = {
  raid: ['Raid music', 'Breath', 'Starts with the raid. Louder, brighter and faster as the breath runs out'],
  bed: ['Murmur', 'Stands', 'Always there'],
  heat: ['Excitement', 'Stands', 'After touches and escapes, and when he is in danger'],
};
export const LOOP_NAMES = Object.keys(LAYER_NAMES) as Loop[];

/** Events that make no sound of their own. */
export const SILENT: ReadonlySet<GameEvent['kind']> = new Set(['crossedMidline', 'baulk']);
