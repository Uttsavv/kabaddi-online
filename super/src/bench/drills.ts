import { PLAYS, TICK } from '../contract.ts';
import type { GameEvent, Input, Play } from '../contract.ts';
import { HERO } from '../athlete/roster.ts';
import { Raid } from '../sim/index.ts';
import type { Difficulty, RaidOptions, SimModule, SimPlayer, SimView } from '../sim/index.ts';

export interface Drill {
  play: Play;
  name: string;
  /** What the raider does that brings it on. */
  when: string;
  tell: string;
  answer: string;
  /** Slots on the mat, everyone when left out. */
  men?: readonly number[];
  /** Steers the raider into the situation. The robot does it when left out. */
  lead?: (v: SimView, me: SimPlayer, t: number, seed: number) => Input;
  /** Whether this tick is the moment the play is on. `sinceMiss` is seconds since he last reached for somebody. */
  called: (v: SimView, me: SimPlayer, events: readonly GameEvent[], sinceMiss: number) => boolean;
  /** Whether what came after shows the answer. */
  answered: (after: readonly GameEvent[], at: SimView) => boolean;
}

const input = (moveX: number, moveZ: number, touch = false): Input => { const l = Math.max(1, Math.hypot(moveX, moveZ)); return { moveX: moveX / l, moveZ: moveZ / l, touch, dodge: false }; };
const go = (me: SimPlayer, x: number, z: number): Input => input((x - me.x) * 2, (z - me.z) * 2);
const has = (es: readonly GameEvent[], ...kinds: GameEvent['kind'][]): boolean => es.some((e) => kinds.includes(e.kind));
const calls = (play: Play) => (_: SimView, __: SimPlayer, es: readonly GameEvent[]): boolean => es.some((e) => e.kind === 'play' && e.play === play);
const escapes = (es: readonly GameEvent[]): boolean => es.some((e) => e.kind === 'raidEnd' && (e.result === 'escape' || e.result === 'empty'));
const scores = (es: readonly GameEvent[]): boolean => es.some((e) => e.kind === 'raidEnd' && e.result === 'escape');
/** Side to side in front of them, so that nobody thinks he is standing still. */
const sway = (t: number): number => Math.sin(t * 2.6) * 0.9;

/** The six plays: what brings each one on, what it looks like, and what to do about it. */
export const DRILLS: Record<Play, Drill> = {
  shape: {
    play: 'shape', name: 'Shape', when: 'He walks in and has given them nothing yet.', tell: 'Two pairs hold hands, the covers stand a step up, and all seven slide with him.',
    answer: 'Be patient. Feint until one man steps out, touch him while he is off balance, and go.',
    lead: (_, me, t) => go(me, 3.7, sway(t)), called: (v, me) => v.play === 'shape' && me.x > 3.4,
    answered: (es) => es.findIndex((e) => e.kind === 'feint') >= 0 && es.findIndex((e) => e.kind === 'feint') < es.findIndex((e) => e.kind === 'tag') && !es.slice(0, es.findIndex((e) => e.kind === 'tag')).some((e) => e.kind === 'play') && scores(es),
  },
  bait: {
    play: 'bait', name: 'Bait', when: 'He keeps facing one corner.', tell: 'The corner lets go of his in, steps wide with a foot out, and claps at him. The cover behind him creeps up.',
    answer: 'Do not reach for the foot. Feint at it, and touch the cover when he jumps out.',
    lead: (_, me, t) => go(me, 3.8, 2.1 + sway(t) * 0.4), called: calls('bait'),
    answered: (es) => { const f = es.findIndex((e) => e.kind === 'feint'), t = es.findIndex((e) => e.kind === 'tag'); return f >= 0 && f < t && !es.slice(0, t).some((e) => e.kind === 'play' || e.kind === 'grab') && scores(es); },
  },
  squeeze: {
    play: 'squeeze', name: 'Squeeze', when: 'He stays close to a side line while the chain there is whole.', tell: 'Corner and in come at him together, hands joined, the corner on the line and the in cutting off the middle.',
    answer: 'Cut inside before they arrive, or go under their hands.',
    lead: (_, me, t) => go(me, 2.8 + Math.sin(t * 2.2) * 0.2, 3.5 + sway(t) * 0.35), called: calls('squeeze'),
    answered: (es) => !has(es.slice(0, 40), 'grab') && escapes(es),
  },
  dash: {
    play: 'dash', name: 'Dash', when: 'He reaches from too far and misses.', tell: 'The nearest free man drops his shoulder and runs at him while his arm is still out.',
    answer: 'Do not reach near the edge unless you will get there. If he is already coming, dodge late and leave.',
    lead: (v, me, t, seed) => {
      if (t < 2.4 + (seed % 13) * 0.12) return go(me, 4.4, 0.5 + sway(t) * 0.8);
      const far = (p: SimPlayer): number => Math.hypot(p.x - me.x, p.z - me.z), men = v.players.filter((p) => p.side !== me.side && p.onMat && !p.spent), near = men.reduce((a, p) => (far(p) < far(a) ? p : a));
      return input(near.x - me.x, near.z - me.z, v.mark >= 0 && Math.floor(t * 30) % 2 === 0);
    },
    called: (v, me, es, missed) => calls('dash')(v, me, es) && missed < 0.9,
    answered: (es) => has(es, 'perfect', 'tackleMiss') && !has(es, 'grab') && escapes(es),
  },
  gate: {
    play: 'gate', name: 'Gate', when: 'He has touched somebody, or stepped too deep.', tell: 'The far corner and in turn and sprint across behind him, between him and the midline.',
    answer: 'Turn at once. If they are across already, change direction and go round the end of them.',
    called: (v, me, es) => calls('gate')(v, me, es) && v.stake > 0,
    answered: (es) => !has(es, 'grab') && scores(es),
  },
  box: {
    play: 'box', name: 'Box', when: 'Three or fewer are left.', tell: 'No hands joined. They hardly move and let him come, and when one goes, all go.', men: [0, 3, 6],
    answer: 'One touch at the edge of them and straight out. If they hold you it is worth two.',
    lead: (_, me, t) => go(me, 3.7, sway(t)), called: (v, me) => v.play === 'box' && me.x > 3.3,
    answered: (es) => has(es, 'tag') && scores(es),
  },
};
export const ORDER = PLAYS;

export const drillRaid = (drill: Drill, seed: number, difficulty: Difficulty): RaidOptions => ({
  seed, difficulty, humanSide: 0, humanSlot: HERO, raiderSlot: HERO, mode: 'raid', raiderSkill: 'expert', ...(drill.men ? { onMat: [null, drill.men] } : {}),
});

/** One tick of a drill: led by the script until the play is called, then left to the robot. */
export class Lead {
  private missed = Infinity;
  constructor(private readonly drill: Drill) {}

  step(raid: Raid): boolean {
    const { lead } = this.drill, { view } = raid, me = view.players[view.raider];
    if (lead && view.phase === 'raid') raid.step(lead(view, me, view.time, raid.options.seed)); else raid.stepAll([]);
    this.missed += TICK;
    if (raid.events.some((e) => e.kind === 'strike')) this.missed = 0;
    if (raid.events.some((e) => e.kind === 'tag')) this.missed = Infinity;
    return view.phase === 'raid' && this.drill.called(view, view.players[view.raider], raid.events, this.missed);
  }
}

const TRIES = 400, LONGEST = 60 * 40;
export interface Found { seed: number; called: number; ends: number }
const known = new Map<string, Found | null>();

/** Looks for a raid in which the situation brings the play on and the robot then shows the answer. It is played without pictures, so it takes a moment at most. Forget what was found when the numbers are tuned. */
export function rehearse(sim: SimModule, drill: Drill, difficulty: Difficulty): Found | null {
  const key = `${drill.play} ${difficulty}`, had = known.get(key);
  if (had !== undefined) return had;
  let second: Found | null = null;
  for (let seed = 1; seed <= TRIES; seed++) {
    const raid = new Raid(sim, drillRaid(drill, seed, difficulty)), lead = new Lead(drill), after: GameEvent[] = [];
    let called = -1, at: SimView | null = null, tick = 1;
    for (; tick < LONGEST && raid.view.phase !== 'result' && raid.view.phase !== 'over'; tick++) {
      if (called < 0) { if (lead.step(raid)) { called = tick; at = raid.view; } } else { raid.stepAll([]); after.push(...raid.events.map((e) => ({ ...e }))); }
      if (called < 0 && raid.view.time > 14) break;
    }
    raid.dispose();
    if (!at) continue;
    const found = { seed, called, ends: tick };
    second ??= found;
    if (drill.answered(after, at)) { known.set(key, found); return found; }
  }
  known.set(key, second);
  return second;
}
export const forget = (): void => known.clear();
