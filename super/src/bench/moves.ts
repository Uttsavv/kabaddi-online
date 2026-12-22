import { TACKLES } from '../contract.ts';
import type { Act, Tackle } from '../contract.ts';
import { SCENES } from '../../tools/motion/view/scenes.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';
import { Stage as Stand } from '../../tools/motion/view/stage.ts';
import type { Man } from '../../tools/motion/view/stage.ts';

export interface Move {
  id: string;
  name: string;
  note: string;
  scene: () => Scene;
  /** Which of the captured clips to insist on, by its style or take. */
  clip?: string;
  /** Where the part to look at starts, in seconds. */
  from?: number;
}

const scene = (name: string): (() => Scene) => {
  const make = SCENES[name];
  if (!make) throw new Error(`No scene called ${name}`);
  return make;
};
const still = (m: Man): void => { m.stickX = m.stickZ = 0; m.vx = m.vz = 0; };
const face = (o: Man) => (m: Man): void => { if (m.act === 'move') m.face = Math.atan2(o.z - m.z, o.x - m.x); };
/** One man alone in one act. */
const solo = (act: Act, length: number, walks = false) => (): Scene => {
  const s = new Stand(), m = s.add(0, 0, 0, true, walks ? () => {} : still), step = s.step.bind(s);
  m.act = act;
  if (!walks) s.step = (dt) => { step(dt); m.vx = m.vz = m.x = m.z = 0; };
  return { stage: s, focus: 0, length };
};
const evade = (act: 'dodge' | 'leap' | 'slide', x: number, z: number, spin = false, length = 1.3) => (): Scene => {
  const s = new Stand(), r = s.add(0, 0, 0, true);
  s.at(0.05, () => { r.stickX = 0.8; }).at(0.4, () => { r.stickX = 0; s.evade(r, act, x, z, spin); });
  return { stage: s, focus: 0, length };
};
const aim = (tackle: Tackle, span: number) => (): Scene => {
  const s = new Stand(), r = s.add(0, 0, 0, true), f = s.add(2.6, 0.3, Math.PI, false, face(r));
  s.at(0.3, () => s.windup(f, tackle, r, span));
  return { stage: s, focus: 1, length: 0.3 + span };
};
const TACKLE_NAMES: Record<Tackle, string> = { ankle: 'Ankle hold', thigh: 'Thigh hold', waist: 'Waist hold', block: 'Block', dash: 'Dash tackle' };

/** What the workbench shows for every act in the contract. A new act does not compile until it has an entry. */
export const MOVES: Record<Act, readonly [Move, ...Move[]]> = {
  move: [
    { id: 'sprint', name: 'Sprint and cut', note: 'Explosive start, a right-angle cut, a turn for home and a full stop.', scene: scene('sprint') },
    { id: 'prowl', name: 'Prowl', note: 'Slow steps in front of three defenders, eyes on them.', scene: scene('prowl') },
    { id: 'guard', name: 'Circle the raider', note: 'Five defenders shuffle round the raider and keep facing him.', scene: scene('guard') },
  ],
  charge: [{ id: 'charge', name: 'Charge', note: 'Coils while moving, then while standing still.', scene: scene('coil') }],
  strike: [
    { id: 'hand', name: 'Hand touch, front', note: 'A tap at a man in front.', scene: scene('hand') },
    { id: 'hand-side', name: 'Hand touch, side', note: 'A tap at a man beside him.', scene: scene('handSide') },
    { id: 'foot', name: 'Kick, front', note: 'A toe touch at the edge of reach.', scene: scene('foot') },
    { id: 'foot-back', name: 'Kick, behind', note: 'A back kick at a man behind him.', scene: scene('footBack') },
    { id: 'dash', name: 'Dash strike', note: 'A full charge released through two men.', scene: scene('dash') },
    { id: 'combo', name: 'Four in a row', note: 'Hand, hand, kick, kick around the circle.', scene: scene('strikes') },
  ],
  dodge: [
    { id: 'sidestep', name: 'Sidestep', note: 'Short hop to the side.', scene: evade('dodge', 0.1, 1) },
    { id: 'spin', name: 'Spin', note: 'Full turn past a tackle.', scene: evade('dodge', 0.5, -1, true) },
    { id: 'hop-back', name: 'Hop back', note: 'Straight back out of reach.', scene: evade('dodge', -1, 0) },
  ],
  leap: [{ id: 'leap', name: 'Leap', note: 'Over a low hold.', scene: evade('leap', 1, 0.2, false, 1.5) }],
  slide: [{ id: 'slide', name: 'Slide', note: 'Under a high tackle.', scene: evade('slide', 1, 0.1, false, 1.5) }],
  struggle: [
    { id: 'struggle', name: 'Held by one', note: 'Caught round the waist and pulling for the line.', scene: scene('hold'), from: 0.6 },
    { id: 'pile', name: 'Held by three', note: 'Three men join one after another, then he blows them off.', scene: scene('pile'), from: 0.5 },
  ],
  burst: [{ id: 'burst', name: 'Burst', note: 'Throws off whoever has hold of him. Four takes in a row.', scene: scene('bursts') }],
  windup: TACKLES.map((t): Move => ({ id: `windup-${t}`, name: `Winds up: ${TACKLE_NAMES[t].toLowerCase()}`, note: 'What the raider can read before the tackle comes.', scene: aim(t, 0.6) })) as [Move, ...Move[]],
  tackle: TACKLES.map((t): Move => ({ id: `tackle-${t}`, name: TACKLE_NAMES[t], note: 'Winds up, commits and gets his man.', scene: scene(`grab_${t}`), from: 0.2 })) as [Move, ...Move[]],
  whiff: TACKLES.map((t): Move => ({ id: `miss-${t}`, name: `${TACKLE_NAMES[t]}, missed`, note: 'The raider is gone and he is off balance.', scene: scene(`miss_${t}`), from: 0.1 })) as [Move, ...Move[]],
  hold: [{ id: 'hold', name: 'Hangs on', note: 'Grip round the raider while he drags.', scene: () => ({ ...scene('hold')(), focus: 1 }), from: 0.6 }],
  blown: [
    { id: 'blown', name: 'Blown away', note: 'A fully charged hit.', scene: scene('blown') },
    { id: 'knock', name: 'Knocked over', note: 'A plain touch.', scene: scene('knock') },
  ],
  stagger: [{ id: 'stagger', name: 'Stagger', note: 'Shoved back, sideways and forward.', scene: scene('reel') }],
  down: [{ id: 'down', name: 'Down', note: 'Lies where he landed.', scene: scene('blown'), from: 1.25 }],
  rise: [{ id: 'rise', name: 'Gets up', note: 'From his back or his front, as he fell.', scene: scene('blown'), from: 2.1 }],
  pinned: [{ id: 'pinned', name: 'Pinned', note: 'Four holders take him to the mat.', scene: scene('pinned'), from: 0.9 }],
  awaken: [{ id: 'awaken', name: 'Awaken', note: 'Folds up, then opens out.', scene: scene('awaken') }],
  celebrate: [
    { id: 'thigh-slap', name: 'Thigh slap', note: 'The kabaddi challenge: slaps the thigh, then arm up.', scene: solo('celebrate', 5), clip: 'slap' },
    { id: 'chest', name: 'Chest beat', note: 'Beats his chest and roars.', scene: solo('celebrate', 5), clip: 'chest' },
    { id: 'sky', name: 'Points to the sky', note: 'One finger up, hand on heart.', scene: solo('celebrate', 4), clip: 'sky' },
    { id: 'point', name: 'Points at the rival', note: 'Jabs a finger at the man he beat.', scene: () => {
      const s = new Stand(), a = s.add(0, 0, 0.4, true, still), b = s.add(3.4, 0.8, Math.PI, false, still);
      a.act = 'celebrate'; b.act = 'dejected';
      return { stage: s, focus: 0, length: 4 };
    }, clip: 'point' },
    { id: 'cheer', name: 'Cheers', note: 'Captured victory cheer.', scene: solo('celebrate', 5), clip: '56_03' },
    { id: 'jump', name: 'Jumps for joy', note: 'Captured victory jump.', scene: solo('celebrate', 3.2), clip: '22_16' },
  ],
  dejected: [
    { id: 'head', name: 'Hands on head', note: 'Cannot believe it.', scene: solo('dejected', 4), clip: 'head' },
    { id: 'knees', name: 'Hands on knees', note: 'Bent over, out of breath.', scene: solo('dejected', 5), clip: 'knees' },
    { id: 'squat', name: 'Squats down', note: 'Drops to his heels.', scene: solo('dejected', 1.7), clip: 'squat' },
    { id: 'slumped', name: 'Slumped', note: 'Shoulders down, captured.', scene: solo('dejected', 5), clip: 'Depressed_ID' },
    { id: 'trudge', name: 'Trudges off', note: 'Walks away with his head down.', scene: solo('dejected', 5, true) },
  ],
  ready: [{ id: 'ready', name: 'Ready', note: 'On his toes before the whistle.', scene: solo('ready', 6) }],
  bench: [
    { id: 'arms-folded', name: 'Arms folded', note: 'Waits off the mat.', scene: solo('bench', 5), clip: 'ArmsFolded_ID' },
    { id: 'hands-on-hips', name: 'Hands on hips', note: 'Waits off the mat.', scene: solo('bench', 5), clip: 'Akimbo_ID' },
    { id: 'hands-behind', name: 'Hands behind back', note: 'Waits off the mat.', scene: solo('bench', 5), clip: 'ArmsBehindBack_ID' },
  ],
};

export const ACT_NAMES: Record<Act, string> = {
  move: 'Running', charge: 'Charge', strike: 'Touch and strike', dodge: 'Dodge', leap: 'Leap', slide: 'Slide', struggle: 'Struggle', burst: 'Burst', windup: 'Tackle wind-up',
  tackle: 'Tackle', whiff: 'Missed tackle', hold: 'Hold', blown: 'Knocked off his feet', stagger: 'Stagger', down: 'On the mat', rise: 'Getting up', pinned: 'Pinned', awaken: 'Awaken',
  celebrate: 'Celebrations', dejected: 'Defeat', ready: 'Ready', bench: 'Bench',
};
