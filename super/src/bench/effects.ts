import { COURT } from '../contract.ts';
import type { GameEvent, RaidView } from '../contract.ts';
import { SCENES } from '../../tools/motion/view/scenes.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';
import { Stage as Stand } from '../../tools/motion/view/stage.ts';
import type { Man } from '../../tools/motion/view/stage.ts';

export type Kind = GameEvent['kind'];
/** Raises a game event the stand-in cannot see for itself. Actors are numbered as the scene added them. */
export type Say = (e: GameEvent) => void;
export interface Effect {
  id: string;
  name: string;
  group: 'Touch' | 'Feint' | 'Evade' | 'Awaken' | 'Tackle' | 'Raid';
  note: string;
  /** Metres from the midline to where the scene starts. */
  at?: number;
  script: (say: Say) => Scene;
}

const make = (fill: (s: Stand, say: Say) => { focus: number; length: number }) => (say: Say): Scene => {
  const stage = new Stand();
  return { stage, ...fill(stage, say) };
};

const watch = (o: Man) => (m: Man): void => { if (m.act === 'move') m.face = Math.atan2(o.z - m.z, o.x - m.x); };
const view = (s: Stand): { -readonly [K in keyof RaidView]: RaidView[K] } => s.view;
const finish = (over: Partial<Extract<GameEvent, { kind: 'raidEnd' }>>, won: boolean, tags: number): Effect['script'] => make((s, say) => {
  const r = s.add(1.4, 0, Math.PI, true);
  for (const [x, z] of [[3.2, -1.4], [3.6, 0.9], [2.8, 2.4]] as const) s.add(x, z, Math.PI, false, watch(r));
  const v = view(s);
  v.tags = tags;
  s.at(0.05, () => { r.stickX = -1; }).at(0.55, () => {
    say({ kind: 'raidEnd', result: 'escape', points: tags, side: 0, superRaid: false, superTackle: false, ...over });
    v.phase = 'result';
    r.stickX = 0;
  }).at(0.95, () => { for (const m of s.men) { s.begin(m, m.raider === won ? 'celebrate' : 'dejected'); m.mind = (q) => { q.stickX = q.stickZ = 0; }; } });
  return { focus: 0, length: 5 };
});

export const EFFECTS: readonly Effect[] = [
  { id: 'touch', name: 'Hand touch', group: 'Touch', note: 'A tap lands: light ink frame, splash, sweat and a small ring.', script: SCENES.hand },
  { id: 'kick', name: 'Toe touch', group: 'Touch', note: 'The same hit from a kick.', script: SCENES.foot },
  { id: 'impact', name: 'Full impact', group: 'Touch', note: 'The strongest touch on one man: full ink frames, shockwave, flash.', script: make((s) => {
    const r = s.add(0, 0, 0, true), f = s.add(3.2, 0.2, Math.PI, false, watch(r));
    r.charge = 1;
    s.at(0.25, () => s.strike(r, f, 'handR', 1));
    return { focus: 0, length: 2.6 };
  }) },
  { id: 'land', name: 'Body hits the mat', group: 'Touch', note: 'Dust, ring and a scuff where he lands.', script: SCENES.blown },
  { id: 'feint', name: 'Feint', group: 'Feint', note: 'The hand goes out and does not land.', script: SCENES.coil },
  { id: 'bite', name: 'Falls for it', group: 'Feint', note: 'A defender takes the hand for a touch.', script: make((s, say) => {
    const r = s.add(0, 0, 0, true), f = s.add(2.2, 0, Math.PI, false, watch(r));
    s.at(0.2, () => s.begin(r, 'feint')).at(0.5, () => { say({ kind: 'bite', actor: r.id, target: f.id, x: f.x, z: f.z }); s.begin(f, 'whiff', 0.8); });
    return { focus: 0, length: 1.6 };
  }) },
  { id: 'dodge', name: 'Dodge', group: 'Evade', note: 'After-images and dust from a sidestep.', script: make((s) => {
    const r = s.add(0, 0, 0, true);
    s.at(0.25, () => s.evade(r, 'dodge', 0.1, 1));
    return { focus: 0, length: 1.2 };
  }) },
  { id: 'leap', name: 'Leap over a hold', group: 'Evade', note: 'Clears an ankle hold.', script: make((s) => {
    const r = s.add(0, 0, 0, true), f = s.add(2.2, 0.2, Math.PI, false, watch(r));
    s.at(0.1, () => s.windup(f, 'ankle', r, 0.3)).at(0.42, () => s.evade(r, 'leap', 1, 0.5));
    return { focus: 0, length: 1.7 };
  }) },
  { id: 'phantom', name: 'Phantom', group: 'Evade', note: 'A dodge in the last moment: the world drops to a quarter speed.', script: make((s, say) => {
    const r = s.add(0, 0, 0, true), f = s.add(2.1, 0.2, Math.PI, false, watch(r));
    s.at(0.1, () => s.windup(f, 'waist', r, 0.3))
      .at(0.5, () => { s.evade(r, 'dodge', 0.2, 1, true); s.flow = 0.25; say({ kind: 'phantom', actor: 0, target: 1, x: r.x, z: r.z }); })
      .at(0.76, () => { s.flow = 1; });
    return { focus: 0, length: 1.7 };
  }) },
  { id: 'zone', name: 'The Zone', group: 'Evade', note: 'Two clean dodges in a raid: the hall goes black and everyone but him slows down.', at: 0.6, script: make((s, say) => {
    const r = s.add(0, 0, 0, true), f = s.add(2.1, 0.2, Math.PI, false, watch(r));
    s.at(0.1, () => s.windup(f, 'waist', r, 0.3))
      .at(0.5, () => { s.evade(r, 'dodge', 0.2, 1, true); s.zone = 200; say({ kind: 'zone', actor: 0, x: r.x, z: r.z }); s.opening = 1; s.flow = 0.04; r.stickZ = 0.8; })
      .at(3.4, () => { s.zone = 0; s.flow = 1; r.stickZ = 0; });
    const dark = 0.6;
    r.mind = () => { if (s.opening > 0 && (s.opening = Math.max(0, s.opening - 1 / 60 / dark)) === 0) s.flow = 0.6; };
    return { focus: 0, length: 4.4 };
  }) },
  { id: 'broke', name: 'Sent the wrong way', group: 'Feint', note: 'A man dives at a feint and finds nobody: one still of ink, then the view lifts over him.', script: make((s, say) => {
    const r = s.add(0, 0, 0, true), f = s.add(2.1, 0.2, Math.PI, false, watch(r)), still = 14 / 60, span = 45 / 60;
    s.at(0.1, () => s.begin(r, 'feint')).at(0.35, () => { s.windup(f, 'waist', r, 0.3); }).at(0.55, () => s.evade(r, 'dodge', 0.2, 1))
      .at(0.92, () => { say({ kind: 'broke', actor: r.id, target: f.id, x: f.x, z: f.z }); s.broke = 1; s.flow = 0.04; });
    let left = 0;
    r.mind = () => {
      if (s.broke === 0) return;
      left = left || still + span;
      left -= 1 / 60;
      s.flow = left > span ? 0.04 : left > 0 ? 0.35 : 1;
      s.broke = left > span ? 1 : Math.max(0, left / span);
    };
    return { focus: 0, length: 2.4 };
  }) },
  { id: 'awaken', name: 'Awaken', group: 'Awaken', note: 'The burst when he turns it on.', script: make((s) => {
    const r = s.add(0, 0, 0, true);
    s.at(0.25, () => { s.begin(r, 'awaken', 0.55, 0.3); r.awake = true; });
    return { focus: 0, length: 2.4 };
  }) },
  { id: 'awake-run', name: 'Awakened run', group: 'Awaken', note: 'Aura, limb trails and after-images at full speed.', at: 0.5, script: make((s) => {
    const r = s.add(0, -3, 0, true);
    r.awake = true;
    s.at(0.2, () => { r.stickX = 0.8; r.stickZ = 0.6; r.face = null; }).at(1.1, () => { r.stickX = -0.6; r.stickZ = 0.8; }).at(1.9, () => { r.stickX = r.stickZ = 0; });
    return { focus: 0, length: 2.8 };
  }) },
  { id: 'last-stand', name: 'Last stand', group: 'Awaken', note: 'Three men left: they carry the aura now.', script: make((s) => {
    const r = s.add(0, 0, 0, true), men = [[2.4, -1.7], [2.9, 0.1], [2.3, 1.9]].map(([x, z]) => s.add(x, z, Math.PI, false, watch(r)));
    for (const m of men) m.aura = 1;
    view(s).danger = 0.45;
    s.at(0.9, () => s.windup(men[1], 'dash', r, 0.45)).at(1.35, () => s.evade(r, 'dodge', 0, 1));
    return { focus: 0, length: 3 };
  }) },
  { id: 'telegraph', name: 'Tackle warning', group: 'Tackle', note: 'The glint and the streak on the mat before a tackle.', script: SCENES.miss_waist },
  { id: 'grab', name: 'Grab', group: 'Tackle', note: 'Arms close round him.', script: SCENES.grab_waist },
  { id: 'miss', name: 'Tackle misses', group: 'Tackle', note: 'Dust and a swipe of air.', script: SCENES.miss_dash },
  { id: 'burst', name: 'Burst out of a pile', group: 'Tackle', note: 'Three holders thrown off at once.', script: SCENES.pile },
  { id: 'danger', name: 'Danger behind him', group: 'Tackle', note: 'Red edge, heartbeat and the pull toward a man he cannot see.', script: make((s) => {
    const r = s.add(0, 0, 0, true), v = view(s);
    s.add(-2, -2.2, 0.8, false, (m) => { watch(r)(m); const k = Math.min(1, v.time / 1.6); v.danger = 0.95 * k; v.threatX = -0.67 * k; v.threatZ = -0.74 * k; m.intent = k; });
    return { focus: 0, length: 3.4 };
  }) },
  { id: 'lines', name: 'Midline, baulk, bonus', group: 'Raid', note: 'The ripple as each line is crossed.', at: -1.6, script: make((s, say) => {
    const v = view(s), passed = new Set<string>();
    s.add(0, 0, 0, true, (m) => {
      m.face = null;
      m.stickX = m.x < 1.9 + COURT.bonus ? 0.75 : 0;
      for (const [kind, x] of [['crossedMidline', 1.6], ['baulk', 1.6 + COURT.baulk], ['bonus', 1.6 + COURT.bonus]] as const) if (m.x >= x && !passed.has(kind)) {
        passed.add(kind);
        say({ kind, actor: 0, x: m.x, z: m.z });
        if (kind === 'baulk') v.crossedBaulk = true;
        if (kind === 'bonus') v.bonusTaken = true;
      }
    });
    return { focus: 0, length: 2.9 };
  }) },
  { id: 'stray', name: 'Defender steps out', group: 'Raid', note: 'A ripple where he crosses the side line.', at: 1, script: make((s, say) => {
    view(s);
    const side = COURT.halfWidth - COURT.lobby;
    let out = false;
    s.add(-2, side - 1.5, 0, true);
    s.add(0, side - 1.2, Math.PI, false, (m) => {
      m.stickX = 0;
      m.stickZ = out ? 0 : 0.6;
      if (!out && m.z >= side) { out = true; say({ kind: 'stray', actor: 1, x: m.x, z: m.z }); }
    });
    return { focus: 1, length: 2.4 };
  }) },
  { id: 'home', name: 'Gets home', group: 'Raid', note: 'Two points: roar, confetti, close-up.', at: 0, script: finish({}, true, 2) },
  { id: 'super-raid', name: 'Super raid', group: 'Raid', note: 'Home with three or more.', at: 0, script: finish({ superRaid: true }, true, 4) },
  { id: 'super-tackle', name: 'Super tackle', group: 'Raid', note: 'Caught by three men or fewer.', at: 1.2, script: finish({ result: 'caught', points: 2, superTackle: true }, false, 1) },
];

/** Which effect shows each game event. A new event does not compile until it is listed. */
export const SHOWS: Record<Kind, string> = {
  feint: 'feint', bite: 'bite', awaken: 'awaken', dodge: 'dodge', leapOver: 'leap', crossedMidline: 'lines', baulk: 'lines', bonus: 'lines', stray: 'stray', burst: 'burst', strike: 'touch', tag: 'touch',
  phantom: 'phantom',
  zone: 'zone', broke: 'broke', telegraph: 'telegraph', tackleMiss: 'miss', grab: 'grab', breakFree: 'burst', land: 'land', raidEnd: 'home',
};
