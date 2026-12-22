import type { Bus } from '../sound/mixer.ts';
import type { Loop, Shot } from '../sound/bank.ts';
import { SHOTS } from '../sound/bank.ts';

type Stem<S> = S extends `kabaddi${infer L}${'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l'}` ? `kabaddi${L}` : S extends `${infer B}${'0' | '1' | '2' | '3' | '4' | '5'}` ? B : S;
export type Voice = Stem<Shot>;
type Row = readonly [name: string, bus: Bus, group: 'Kabaddi chant' | 'Hits' | 'Feet and body' | 'Shouts' | 'Heartbeat' | 'Crowd' | 'Calls', note: string];

/** One line per sound. A sound with several takes plays a different one each time in the game. */
export const VOICES: Record<Voice, Row> = {
  kabaddi0: ['Calm', 'voice', 'Kabaddi chant', 'Full breath, nobody near'],
  kabaddi1: ['Working', 'voice', 'Kabaddi chant', 'Deeper in, breath going'],
  kabaddi2: ['Pressed', 'voice', 'Kabaddi chant', 'The pack closes'],
  kabaddi3: ['Desperate', 'voice', 'Kabaddi chant', 'Last of the breath'],
  slap: ['Touch', 'hits', 'Hits', 'Palm on skin'],
  drop: ['Low thump', 'hits', 'Hits', 'Under every touch'],
  full: ['Fully charged', 'hits', 'Hits', 'Also rings higher with each touch of a chain'],
  dash: ['Dash strike', 'hits', 'Hits', 'A charged strike leaves'],
  suck: ['Air drawn in', 'body', 'Hits', 'Charge starts, phantom starts'],
  slowed: ['Time slows', 'hits', 'Hits', 'Phantom'],
  snap: ['Time snaps back', 'hits', 'Hits', 'Phantom ends, grip breaks'],
  grab: ['Grab', 'hits', 'Hits', 'Hands close on the raider'],
  burst: ['Burst', 'hits', 'Hits', 'Throws everybody off, or gets home'],
  surge: ['Awakening', 'hits', 'Hits', 'The meter is spent'],
  land: ['Body on the mat', 'hits', 'Hits', 'Louder with force'],
  miss: ['Tackle misses', 'body', 'Hits', 'Air where the raider was'],
  step: ['Footstep', 'body', 'Feet and body', 'Every man on the mat'],
  squeak: ['Shoe squeak', 'body', 'Feet and body', 'Hard turns'],
  lunge: ['Lunge', 'body', 'Feet and body', 'Tap, dodge, leap'],
  cloth: ['Cloth', 'body', 'Feet and body', 'Charge starts'],
  grunt: ['Defender grunt', 'others', 'Shouts', 'A tackle is coming, louder from behind'],
  effort: ['Raider effort', 'voice', 'Shouts', 'Strikes, leaps, bursts'],
  strain: ['Raider strains', 'voice', 'Shouts', 'Held'],
  ouch: ['Touched defender', 'others', 'Shouts', 'Knocked back'],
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
  tick: ['Button', 'desk', 'Calls', 'Menus'],
  go: ['Start', 'desk', 'Calls', 'Menus'],
};
const CROWD_ROAR = ['roar1', 'roar2'] as const satisfies readonly Shot[];
const names = Object.keys(SHOTS) as Shot[];
const stem = (s: Shot): Voice => (/^kabaddi\d/.test(s) ? s.slice(0, 8) : s.replace(/\d$/, '')) as Voice;
export const takesOf = (v: Voice): Shot[] => names.filter((n) => stem(n) === v && !(CROWD_ROAR as readonly Shot[]).includes(n));
export const crowdRoar = CROWD_ROAR;

export const LAYER_NAMES: Record<Loop, readonly [name: string, group: 'Music' | 'Stands' | 'Power', note: string]> = {
  pulse: ['Pulse', 'Music', 'Always there'],
  drums: ['Drums', 'Music', 'Builds from the midline'],
  bass: ['Bass', 'Music', 'Builds towards the bonus line'],
  lead: ['Lead', 'Music', 'After the first touch'],
  bed: ['Murmur', 'Stands', 'Always there'],
  heat: ['Excitement', 'Stands', 'After touches and escapes'],
  chant: ['Clapping chant', 'Stands', 'Deep in their half'],
  aura: ['Charge hum', 'Power', 'Pitch follows the charge'],
};
export const LOOP_NAMES = Object.keys(LAYER_NAMES) as Loop[];
