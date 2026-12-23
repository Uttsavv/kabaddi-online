import type { Bus } from '../sound/mixer.ts';
import type { Loop, Shot } from '../sound/bank.ts';
import { SHOTS } from '../sound/bank.ts';

type Stem<S> = S extends `${infer B}${'0' | '1' | '2' | '3' | '4' | '5'}` ? B : S;
export type Voice = Stem<Shot>;
type Row = readonly [name: string, bus: Bus, group: 'Hits' | 'Body' | 'Shouts' | 'Heartbeat' | 'Crowd' | 'Calls', note: string];

/** One line per sound. A sound with several takes plays a different one each time in the game. */
export const VOICES: Record<Voice, Row> = {
  slap: ['Touch', 'hits', 'Hits', 'Palm on skin'],
  drop: ['Low thump', 'hits', 'Hits', 'Knocks and bursts'],
  full: ['Clean touch', 'hits', 'Hits', 'Also rings higher with each touch of a chain'],
  dash: ['Long touch', 'hits', 'Hits', 'A full stretch leaves'],
  suck: ['Air drawn in', 'body', 'Hits', 'Feint starts, slow motion starts'],
  slowed: ['Time slows', 'hits', 'Hits', 'Phantom'],
  snap: ['Time snaps back', 'hits', 'Hits', 'Phantom ends, grip breaks'],
  grab: ['Grab', 'hits', 'Hits', 'Hands close on the raider'],
  burst: ['Burst', 'hits', 'Hits', 'Throws everybody off, or gets home'],
  surge: ['Awakening', 'hits', 'Hits', 'The meter is spent'],
  land: ['Body on the mat', 'hits', 'Hits', 'Louder with force'],
  miss: ['Tackle misses', 'body', 'Hits', 'Air where the raider was'],
  lunge: ['Lunge', 'body', 'Body', 'Tap, dodge, leap'],
  cloth: ['Cloth', 'body', 'Body', 'Feint starts'],
  grunt: ['Defender grunt', 'others', 'Shouts', 'A tackle is coming, louder from behind'],
  effort: ['Raider effort', 'voice', 'Shouts', 'Strikes, leaps, bursts'],
  strain: ['Raider strains', 'voice', 'Shouts', 'Held'],
  pack: ['The pack shouts', 'others', 'Shouts', 'Second man joins the hold'],
  roar: ['Awakening roar', 'voice', 'Shouts', 'The raider awakens'],
  gasp: ['Gasp', 'voice', 'Shouts', 'Caught, or out of breath'],
  relief: ['Breath of relief', 'voice', 'Shouts', 'Home'],
  lub: ['First beat', 'heart', 'Heartbeat', 'Rises with danger and with the last breath'],
  dub: ['Second beat', 'heart', 'Heartbeat', 'A quarter of a beat later'],
  ohh: ['Ohh', 'crowd', 'Crowd', 'Near miss, leap'],
  triumph: ['Triumph', 'crowd', 'Crowd', 'Home with points'],
  aww: ['Aww', 'crowd', 'Crowd', 'Raid lost'],
  whistle: ['Whistle', 'desk', 'Calls', 'Raid starts'],
  whistles: ['Double whistle', 'desk', 'Calls', 'Raid ends'],
  line: ['Midline', 'desk', 'Calls', 'Into their half'],
  baulk: ['Baulk line', 'desk', 'Calls', 'The raid counts'],
  bonus: ['Bonus line', 'desk', 'Calls', 'A point for the line'],
  win: ['Raid won', 'desk', 'Calls', ''],
  lose: ['Raid lost', 'desk', 'Calls', ''],
  tick: ['Tick', 'desk', 'Calls', 'Menus, and the last five seconds of breath'],
  go: ['Start', 'desk', 'Calls', 'Menus'],
};
const CROWD_ROAR = ['roar1', 'roar2'] as const satisfies readonly Shot[];
const names = Object.keys(SHOTS) as Shot[];
const stem = (s: Shot): Voice => s.replace(/\d$/, '') as Voice;
export const takesOf = (v: Voice): Shot[] => names.filter((n) => stem(n) === v && !(CROWD_ROAR as readonly Shot[]).includes(n));
export const crowdRoar = CROWD_ROAR;

export const LAYER_NAMES: Record<Loop, readonly [name: string, group: 'Music' | 'Stands' | 'Power', note: string]> = {
  pulse: ['Pulse', 'Music', 'Always there'],
  drums: ['Drums', 'Music', 'Builds from the midline'],
  bass: ['Bass', 'Music', 'Builds towards the bonus line'],
  lead: ['Lead', 'Music', 'After the first touch'],
  bed: ['Murmur', 'Stands', 'Always there'],
  heat: ['Excitement', 'Stands', 'After touches and escapes'],
  aura: ['Breath hum', 'Power', 'Pitch follows the reach'],
};
export const LOOP_NAMES = Object.keys(LAYER_NAMES) as Loop[];
