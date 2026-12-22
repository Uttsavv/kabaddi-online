import { TACKLES } from '../contract.ts';
import type { Act, Tackle } from '../contract.ts';
import { SCENES } from '../../tools/motion/view/scenes.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';
import { Stage as Stand } from '../../tools/motion/view/stage.ts';
import type { Man } from '../../tools/motion/view/stage.ts';

export const TACKLE_NAMES: Record<Tackle, string> = { ankle: 'Ankle hold', thigh: 'Thigh hold', waist: 'Waist hold', block: 'Block', dash: 'Dash' };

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

const scene = (name: string, focus?: number): (() => Scene) => {
  const make = SCENES[name];
  if (!make) throw new Error(`No scene called ${name}`);
  return focus === undefined ? make : () => ({ ...make(), focus });
};
const still = (m: Man): void => { m.stickX = m.stickZ = 0; m.vx = m.vz = 0; };
const face = (o: Man) => (m: Man): void => { if (m.act === 'move') m.face = Math.atan2(o.z - m.z, o.x - m.x); };
/** One man alone in one act. A walker goes along the mat. */
const solo = (act: Act, length: number, walks = false) => (): Scene => {
  const s = new Stand(), m = s.add(3, 0, Math.PI, false, walks ? (o) => { o.stickX = -0.3; o.stickZ = 0.1; o.face = null; } : still);
  m.act = act;
  return { stage: s, focus: 0, length };
};
const mates = (length: number) => (): Scene => {
  const s = new Stand();
  for (const [z, yaw] of [[-0.55, Math.PI / 2], [0.55, -Math.PI / 2]] as const) s.add(3, z, yaw, false, still).act = 'celebrate';
  return { stage: s, focus: 0, length };
};
const evade = (x: number, z: number) => (): Scene => {
  const s = new Stand(), r = s.add(3.4, 0, 0, true), f = s.add(5.4, 0.2, Math.PI, false, face(r));
  s.at(0.1, () => s.windup(f, 'waist', r)).at(0.62, () => s.evade(r, 'dodge', x, z));
  return { stage: s, focus: 0, length: 1.6 };
};
const aim = (tackle: Tackle, span: number) => (): Scene => {
  const s = new Stand(), r = s.add(3, 0, 0, true), f = s.add(5.4, 0.3, Math.PI, false, face(r));
  s.at(0.3, () => s.windup(f, tackle, r, span));
  return { stage: s, focus: 1, length: 0.3 + span };
};
/** He falls for a feint: a step too far, off balance, and easy to touch. */
const lured = (): Scene => {
  const s = new Stand(), r = s.add(3.6, 0, 0, true), f = s.add(6, 0.2, Math.PI, false, face(r));
  s.at(0.3, () => s.feint(r, 1, 0.1)).at(0.6, () => {
    const d = Math.hypot(r.x - f.x, r.z - f.z);
    f.dirX = (r.x - f.x) / d; f.dirZ = (r.z - f.z) / d;
    f.vx = f.dirX * 3.4; f.vz = f.dirZ * 3.4;
    s.begin(f, 'stagger', 1);
  });
  return { stage: s, focus: 1, length: 2.2 };
};
const gripped = (tackle: Tackle, angle: number) => (): Scene => {
  const s = new Stand(), r = s.add(4, 0, Math.PI, true), f = s.add(5.3, 0.3, Math.PI, false, face(r));
  s.at(0.05, () => s.pounce(f, tackle, r, angle)).at(0.3, () => { r.stickX = -1; r.face = null; });
  return { stage: s, focus: 1, length: 3 };
};
const holds = (tackle: Tackle, note: string): Move => ({ id: `hold-${tackle}`, name: `Holds on: ${TACKLE_NAMES[tackle].toLowerCase()}`, note, scene: gripped(tackle, { ankle: 2.6, thigh: 1, waist: 0.2, block: 3.1, dash: 0.6 }[tackle]), from: 0.2 });

/** What the workbench shows for every act in the contract. A new act does not compile until it has an entry. */
export const MOVES: Record<Act, readonly [Move, ...Move[]]> = {
  move: [
    { id: 'prowl', name: 'Prowls', note: 'Side-steps in front of the seven, chest to the defence.', scene: scene('prowl') },
    { id: 'home', name: 'Runs home', note: 'Turns his back, sprints for the midline and stops.', scene: scene('home') },
    { id: 'chain', name: 'Holds hands', note: 'Three men joined, moving as one, until one lets go.', scene: scene('chain') },
    { id: 'chain-pair', name: 'Corner and in', note: 'The pair on one side keep hold of each other while he walks across.', scene: scene('prowl', 1) },
    { id: 'bait', name: 'The corner dares him', note: 'Three claps, arms wide, a foot left out.', scene: scene('bait') },
    { id: 'crash', name: 'Squeezes through', note: 'Shoulders turn when bodies meet.', scene: scene('crash') },
    { id: 'raid', name: 'A whole raid', note: 'In, a feint, a touch, a cut and home.', scene: scene('raid') },
  ],
  strike: [
    { id: 'hand', name: 'Hand touch, front', note: 'Leans, dabs and is back in his stance.', scene: scene('hand') },
    { id: 'hand-side', name: 'Hand touch, side', note: 'At a man beside him.', scene: scene('handSide') },
    { id: 'toe-front', name: 'Toe touch, front', note: 'A foot at the edge of reach.', scene: scene('foot') },
    { id: 'toe-side', name: 'Toe touch, side', note: 'A foot at a man beside him.', scene: scene('footSide') },
    { id: 'touch-run', name: 'Touch and run', note: 'One hand on the cover, then straight home.', scene: scene('touch'), from: 0.5 },
    { id: 'toe', name: 'Toe on the chain', note: 'Deep on one side, a toe on the in, then home.', scene: scene('toe'), from: 0.3 },
  ],
  feint: [{ id: 'feints', name: 'Feints', note: 'Left hand, right hand, then a step across and one more.', scene: scene('feints') }],
  dodge: [
    { id: 'cut', name: 'Cuts both ways', note: 'Out of a waist tackle, then back across.', scene: scene('cut') },
    { id: 'cut-side', name: 'Cuts to the side', note: 'The plain answer to a tackle.', scene: evade(0, 1) },
    { id: 'cut-back', name: 'Hops back', note: 'Straight back out of reach.', scene: evade(-1, 0) },
  ],
  leap: [{ id: 'hop', name: 'Hops the dive', note: 'Over a man who goes for his ankle.', scene: scene('hop') }],
  slide: [{ id: 'dubki', name: 'Dubki', note: 'Under joined hands and up again, still running.', scene: scene('dubki') }],
  struggle: [
    { id: 'lunge', name: 'Lunges for the line', note: 'Two men on him, the line two steps away.', scene: scene('lunge') },
    { id: 'pile', name: 'Held by four', note: 'Waist, thigh, ankle and a block, one after another.', scene: scene('pile') },
    { id: 'shake', name: 'Breaks free', note: 'Two men lose their hold.', scene: scene('shake') },
  ],
  windup: TACKLES.map((t): Move => ({ id: `windup-${t}`, name: `About to: ${TACKLE_NAMES[t].toLowerCase()}`, note: 'What the raider can read before it comes.', scene: aim(t, 0.6) })) as [Move, ...Move[]],
  tackle: [
    ...TACKLES.map((t): Move => ({ id: `tackle-${t}`, name: TACKLE_NAMES[t], note: 'Sets himself, goes and gets his man.', scene: scene(`grab_${t}`), from: 0.2 })),
    { id: 'dash', name: 'Dash from the side', note: 'The cover comes at him from an angle.', scene: scene('dash') },
  ] as unknown as [Move, ...Move[]],
  whiff: TACKLES.map((t): Move => ({ id: `miss-${t}`, name: `${TACKLE_NAMES[t]}, missed`, note: 'The raider is gone and he is on the floor or off balance.', scene: scene(`miss_${t}`), from: 0.1 })) as [Move, ...Move[]],
  hold: [
    holds('ankle', 'Both arms round one ankle, dragged along the mat.'), holds('thigh', 'Head to the hip, arms round the thigh.'), holds('waist', 'Behind him, hands locked.'), holds('block', 'Chest to chest, in his way.'), holds('dash', 'Shoulder into the ribs, still driving.'),
  ],
  blown: [{ id: 'blown', name: 'Thrown off', note: 'Loses his hold and goes down.', scene: scene('shake', 1), from: 1.4 }],
  stagger: [{ id: 'lured', name: 'Falls for a feint', note: 'Steps out for a hand that is not there. For a moment he is easy to touch.', scene: lured, from: 0.3 }],
  down: [{ id: 'down', name: 'On the mat', note: 'Lies where he landed.', scene: scene('shake', 2), from: 2 }],
  rise: [{ id: 'rise', name: 'Gets up', note: 'From his back or his front, as he fell.', scene: scene('shake', 1), from: 2.9 }],
  pinned: [{ id: 'pinned', name: 'Pinned', note: 'Four men take him to the mat.', scene: scene('pile'), from: 3.2 }],
  touched: [{ id: 'out', name: 'Touched and out', note: 'Hand up for the referee, chin down, jogs off.', scene: scene('out') }],
  celebrate: [
    { id: 'thigh-slap', name: 'Thigh slap', note: 'The kabaddi challenge: slaps the thigh, then arm up.', scene: solo('celebrate', 5), clip: 'slap' },
    { id: 'roar', name: 'Beats his chest', note: 'Fists on the chest, then a roar.', scene: solo('celebrate', 5), clip: 'roar' },
    { id: 'twirl', name: 'Moustache twirl', note: 'Twirls the moustache at the other side.', scene: solo('celebrate', 4.4), clip: 'twirl' },
    { id: 'five', name: 'High five', note: 'Two team mates meet hands.', scene: mates(4), clip: 'five' },
  ],
  dejected: [
    { id: 'head', name: 'Hands on head', note: 'Cannot believe it.', scene: solo('dejected', 4), clip: 'head' },
    { id: 'knees', name: 'Hands on knees', note: 'Bent over, out of breath.', scene: solo('dejected', 5), clip: 'knees' },
    { id: 'squat', name: 'Squats down', note: 'Drops to his heels.', scene: solo('dejected', 1.7), clip: 'squat' },
    { id: 'slumped', name: 'Slumped', note: 'Shoulders down.', scene: solo('dejected', 5), clip: 'Depressed_ID' },
    { id: 'trudge', name: 'Walks off', note: 'Away with his head down.', scene: solo('dejected', 5, true) },
  ],
  ready: [{ id: 'ready', name: 'Ready', note: 'On his toes before the whistle.', scene: solo('ready', 6) }],
  bench: [
    { id: 'arms-folded', name: 'Arms folded', note: 'Waits off the mat.', scene: solo('bench', 5), clip: 'ArmsFolded_ID' },
    { id: 'hands-on-hips', name: 'Hands on hips', note: 'Waits off the mat.', scene: solo('bench', 5), clip: 'Akimbo_ID' },
    { id: 'hands-behind', name: 'Hands behind back', note: 'Waits off the mat.', scene: solo('bench', 5), clip: 'ArmsBehindBack_ID' },
  ],
};

export const ACT_NAMES: Record<Act, string> = {
  move: 'Moving', strike: 'Touch', feint: 'Feint', dodge: 'Dodge', leap: 'Hop', slide: 'Dubki', struggle: 'Caught', windup: 'About to tackle', tackle: 'Tackle', whiff: 'Missed tackle', hold: 'Holding on',
  blown: 'Thrown off', stagger: 'Off balance', down: 'On the mat', rise: 'Getting up', pinned: 'Pinned', touched: 'Out', celebrate: 'Celebrations', dejected: 'Defeat', ready: 'Ready', bench: 'Bench',
};
