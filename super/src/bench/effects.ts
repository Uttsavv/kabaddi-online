import type { GameEvent, RaidView } from '../contract.ts';
import { SCENES } from '../../tools/motion/view/scenes.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';
import { Stage as Stand } from '../../tools/motion/view/stage.ts';
import type { Man } from '../../tools/motion/view/stage.ts';

export type Kind = GameEvent['kind'];
/** Raises a game event the stand-in cannot see for itself. Actors are numbered as the scene added them, the raid goes toward +x and side 0 raids. */
export type Say = (e: GameEvent) => void;
export interface Effect {
  id: string;
  name: string;
  group: 'On the mat' | 'Touch' | 'Dodge' | 'Tackle' | 'End of a raid';
  note: string;
  script: (say: Say) => Scene;
}

const make = (fill: (s: Stand, say: Say) => { focus: number; length: number }) => (say: Say): Scene => {
  const stage = new Stand();
  return { stage, ...fill(stage, say) };
};
const watch = (o: Man) => (m: Man): void => { if (m.act === 'move') m.face = Math.atan2(o.z - m.z, o.x - m.x); };
const view = (s: Stand): { -readonly [K in keyof RaidView]: RaidView[K] } => s.view;

interface End { over: Partial<Extract<GameEvent, { kind: 'raidEnd' }>>; won: boolean; tags: number; out?: number }
/** He runs over the line, or is held short of it, and the camera comes down to whoever won. */
const finish = ({ over, won, tags, out = 0 }: End): Effect['script'] => make((s, say) => {
  const r = s.add(won ? 1.3 : 2.2, 0, Math.PI, true), men = ([[3.4, -1.6], [4, 0.9], [3, 2.6]] as const).map(([x, z]) => s.add(x, z, Math.PI, false, watch(r)));
  const v = view(s);
  v.tags = tags;
  v.bonusOn = false;
  for (const m of men.slice(0, out)) s.begin(m, 'touched', 1.4);
  r.stickX = -1;
  r.face = null;
  if (!won) for (const [i, m] of men.entries()) s.at(0.05, () => s.pounce(m, (['ankle', 'waist', 'thigh'] as const)[i], r, 2.6 - i * 1.9));
  s.at(won ? 0.45 : 1.3, () => {
    say({ kind: 'raidEnd', result: won ? 'escape' : 'caught', points: tags, side: won ? 0 : 1, superRaid: false, superTackle: false, ...over });
    v.phase = 'result';
    r.stickX = 0;
  }).at(won ? 0.95 : 1.9, () => {
    for (const m of s.men) { if (m.act === 'touched') continue; s.begin(m, m.raider === won ? 'celebrate' : m.raider ? 'pinned' : 'dejected'); m.mind = (q) => { q.stickX = q.stickZ = 0; }; }
  });
  return { focus: 0, length: 6 };
});

export const EFFECTS: readonly Effect[] = [
  { id: 'feet', name: 'Marks at the feet', group: 'On the mat', note: 'White under you. Gold under the man you would touch now.', script: make((s) => {
    const r = s.add(3.4, 0, 0, true);
    for (const z of [-1.5, 1.4]) s.add(5.6, z, Math.PI, false, watch(r));
    s.at(0.3, () => { r.stickX = 0.7; r.stickZ = -0.4; }).at(1.2, () => { r.stickX = 0; r.stickZ = 0.9; }).at(2.4, () => { r.stickZ = 0; });
    return { focus: 0, length: 3.4 };
  }) },
  { id: 'lines', name: 'Crossing a line', group: 'On the mat', note: 'The midline and the baulk line ripple as he goes over them.', script: make((s) => {
    const r = s.add(-0.6, 0, 0, true);
    for (const z of [-1.8, 1.8]) s.add(6.8, z, Math.PI, false, watch(r));
    r.stickX = 1;
    s.at(3, () => { r.stickX = 0; });
    return { focus: 0, length: 4 };
  }) },
  { id: 'warning', name: 'Tackle warning', group: 'On the mat', note: 'Red under the man about to go. The ring fills until he does, and points where he will come.', script: SCENES.dash },
  { id: 'stake', name: 'The line lights up', group: 'On the mat', note: 'The midline glows once he has something to carry home.', script: SCENES.touch },
  { id: 'running', name: 'Running dust', group: 'On the mat', note: 'A little dust at each hard step.', script: SCENES.home },
  { id: 'bonus', name: 'Bonus', group: 'On the mat', note: 'The bonus line ripples and the stands lift.', script: SCENES.bonus },
  { id: 'touch', name: 'Hand touch', group: 'Touch', note: 'One small spark where the hand lands, and a breath of dust.', script: SCENES.hand },
  { id: 'toe', name: 'Toe touch', group: 'Touch', note: 'The same from a foot, low down.', script: SCENES.foot },
  { id: 'cut', name: 'Cut', group: 'Dodge', note: 'Dust from the planted foot.', script: SCENES.cut },
  { id: 'hop', name: 'Hop', group: 'Dodge', note: 'Dust as he leaves the mat over a low dive.', script: SCENES.hop },
  { id: 'dubki', name: 'Dubki', group: 'Dodge', note: 'A scuff on the mat as he slides under joined hands.', script: SCENES.dubki },
  { id: 'clean', name: 'Clean beat', group: 'Dodge', note: 'A dodge in the last moment: time slows for under half a second and the hall holds its breath.', script: make((s, say) => {
    const r = s.add(3.2, 0, 0, true), f = s.add(5.4, 0.2, Math.PI, false, watch(r));
    s.at(0.1, () => s.windup(f, 'waist', r))
      .at(0.68, () => { s.evade(r, 'dodge', 0.1, 1); s.flow = 0.38; say({ kind: 'perfect', actor: 0, target: 1, x: r.x, z: r.z }); })
      .at(0.84, () => { s.flow = 1; });
    return { focus: 0, length: 1.9 };
  }) },
  { id: 'burst', name: 'Dash', group: 'Touch', note: 'Streaks on the mat behind him and two short afterimages. He is off balance once it is over.', script: make((s, say) => {
    const r = s.add(2, 0, 0, true);
    s.add(6, 0.2, Math.PI, false, watch(r));
    s.at(0.5, () => { s.evade(r, 'dodge', 0, 1); say({ kind: 'burst', actor: 0, x: r.x, z: r.z }); });
    return { focus: 0, length: 1.6 };
  }) },
  { id: 'awaken', name: 'Awaken', group: 'Touch', note: 'Rings and embers from the mat, then light round him for as long as it lasts.', script: make((s, say) => {
    const r = s.add(2.6, 0, 0, true);
    s.add(5.6, 0.2, Math.PI, false, watch(r));
    s.at(0.5, () => { say({ kind: 'awaken', actor: 0, x: r.x, z: r.z }); });
    return { focus: 0, length: 2 };
  }) },
  { id: 'grab', name: 'Grab', group: 'Tackle', note: 'A dull spark and dust, and the camera closes in.', script: SCENES.grab_waist },
  { id: 'miss', name: 'Dive that misses', group: 'Tackle', note: 'He skids: a dark scuff and dust.', script: SCENES.miss_ankle },
  { id: 'free', name: 'Breaks free', group: 'Tackle', note: 'Dust as they lose him, and a body hits the mat.', script: SCENES.shake },
  { id: 'home', name: 'Gets home', group: 'End of a raid', note: 'The camera cuts to him. No more than that for a plain raid.', script: finish({ over: {}, won: true, tags: 1, out: 1 }) },
  { id: 'caught', name: 'Caught', group: 'End of a raid', note: 'The camera cuts to the man who held him.', script: finish({ over: { points: 1 }, won: false, tags: 0 }) },
  { id: 'super-raid', name: 'Super raid', group: 'End of a raid', note: 'Earned: low camera, slow time, flames, embers, brush strokes and paper from the roof.', script: finish({ over: { superRaid: true }, won: true, tags: 3, out: 2 }) },
  { id: 'all-out', name: 'All out', group: 'End of a raid', note: 'The last men are out. It gets the same as a super raid.', script: finish({ over: {}, won: true, tags: 2, out: 3 }) },
  { id: 'super-tackle', name: 'Super tackle', group: 'End of a raid', note: 'Three or fewer hold him. The same for the defence, in its colour.', script: finish({ over: { points: 2, superTackle: true }, won: false, tags: 0 }) },
];

/** Which effect shows each game event, or null for one that only has a sound. A new event does not compile until it is listed. */
export const SHOWS: Record<Kind, string | null> = {
  feint: null, dodge: 'cut', leapOver: 'hop', dubki: 'dubki', crossedMidline: 'lines', baulk: 'lines', bonus: 'bonus', strike: 'touch', tag: 'touch', perfect: 'clean', telegraph: 'warning', tackleMiss: 'miss',
  grab: 'grab', breakFree: 'free', land: 'free', play: null, raidEnd: 'home', burst: 'burst', awaken: 'awaken', stray: null,
};
