import type { GameEvent, Input } from '../contract.ts';
import { HERO } from '../athlete/roster.ts';
import { READS } from '../sim/abi.ts';
import { Raid } from '../sim/index.ts';
import type { RaidOptions, SimModule, SimView } from '../sim/index.ts';
import { Broadcast, Film, Track } from '../stage/film.ts';
import type { Framing } from '../stage/film.ts';

const REST: Input = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };

interface Cut {
  readonly event: GameEvent['kind'];
  /** Ticks shown before and after the moment itself. */
  readonly before: number;
  readonly after: number;
  readonly framing: Framing;
  /** Two robot teams play, and only a blue raid counts: the orange team makes the catch. */
  readonly robots?: true;
  readonly superRaid?: true;
  /** Shown first as it went out live, from the main camera, and then again close up. */
  readonly live?: true;
}

const CUTS = {
  leap: { event: 'leapOver', before: 26, after: 48, framing: { round: [0.4, 1.4], distance: [5.6, 5.4], height: [1.7, 1.7], look: [0.9, 1.1], lens: 24, orbit: 0.15, roll: 0, share: 0.15 } },
  touch: { event: 'tag', before: 36, after: 40, framing: { round: [0.7, 1.5], distance: [5.4, 4.8], height: [1.8, 1.7], look: [0.8, 0.85], lens: 18, orbit: 0.12, roll: 0, share: 0.45 }, live: true },
  catch: { event: 'grab', before: 34, after: 112, framing: { round: [0.6, 1.8], distance: [5.8, 5.0], height: [1.8, 1.6], look: [0.75, 0.5], lens: 17, orbit: 0.15, roll: 0, share: 0.35 }, robots: true, live: true },
  dodge: { event: 'tackleMiss', before: 36, after: 40, framing: { round: [0.3, 1.4], distance: [5.6, 5.4], height: [1.8, 1.7], look: [0.75, 0.85], lens: 18, orbit: 0.12, roll: 0, share: 0.3 }, live: true },
  zone: { event: 'zone', before: 26, after: 44, framing: { round: [0, 0.45], distance: [2.7, 2.1], height: [1.3, 1.5], look: [1.45, 1.6], lens: 38, orbit: 0.15, roll: 0, share: 0 } },
  power: { event: 'zone', before: -44, after: 200, framing: { round: [0.3, 1.2], distance: [5.2, 5.4], height: [1.0, 1.0], look: [1.05, 1.05], lens: 26, orbit: 0.2, roll: 0, share: 0 } },
  home: { event: 'raidEnd', before: 56, after: 12, framing: { round: [0.15, 0.7], distance: [6.0, 5.0], height: [1.7, 1.6], look: [0.8, 0.85], lens: 18, orbit: 0.1, roll: 0, share: 0 }, superRaid: true },
  cheer: { event: 'raidEnd', before: -46, after: 150, framing: { round: [0.1, 0.6], distance: [4.6, 4.0], height: [1.3, 1.4], look: [1.35, 1.45], lens: 24, orbit: 0.1, roll: 0, share: 0 }, superRaid: true },
} as const satisfies Record<string, Cut>;
export type CutName = keyof typeof CUTS;

/** The running order. */
export const REEL = Object.keys(CUTS) as readonly CutName[];

/** Ticks played unseen before a cut, so every body is already in full motion when it shows. */
const LEAD = 30;
/** Ticks of the raid the main camera shows before a close shot of the same moment starts. */
const BUILD_UP = 100;
const LONGEST = 1100;
/** A view this clear is taken at once; otherwise the best of a few. */
const CLEAR = 0.12, TRIES = 14;
const LEVELS = ['easy', 'first', 'normal'] as const;

export interface Clip {
  readonly name: CutName;
  readonly options: RaidOptions;
  readonly snapshot: Uint8Array;
  readonly inputs: readonly Input[];
  /** Ticks from the snapshot to the first one shown, and to the last. */
  readonly from: number;
  readonly to: number;
  readonly film: Film;
  readonly live: Broadcast | null;
}

interface Seen { name: CutName; tick: number; star: number; foe: number }

/** Plays to the gallery: he dodges late, fakes a balanced man, takes a set number of touches and runs. */
class Showman {
  private hold = 0;
  private rest = 0;

  constructor(private readonly greed: number) {}

  think(v: SimView): Input {
    const r = v.players[v.raider]!, deep = v.raidingSide === 0 ? 1 : -1;
    if (v.phase !== 'raid') return REST;
    if (r.act === 'struggle') return { ...REST, moveX: -deep, attack: v.tick % 20 < 3 };
    if (v.reads >= READS) return { ...REST, awaken: v.tick % 20 < 3 };
    if (v.warning?.clean) return { ...REST, moveX: -deep, moveZ: v.players[v.warning.by]!.z > r.z ? -1 : 1, evade: v.tick % 2 === 0 };
    this.rest = Math.max(0, this.rest - 1);
    this.hold = Math.max(0, this.hold - 1);
    if (this.hold > 0) return { ...REST, attack: true };
    let near = null, close = Infinity;
    for (const p of v.players) {
      if (p.side === r.side || !p.onMat || p.touched) continue;
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (d < close) { close = d; near = p; }
    }
    if (!near || v.tags >= this.greed) return { ...REST, moveX: -deep };
    if (near.set && close < 2.3 && this.rest === 0) {
      this.hold = 22;
      this.rest = 70;
    }
    return { ...REST, moveX: (near.x - r.x) / close, moveZ: (near.z - r.z) / close, attack: close < 1.7 && !near.set && v.tick % 24 < 3 };
  }
}

/** Plays raids out of sight, keeps the best moments and plans a lens for each. The same moments are found every time. */
export class Reel {
  private readonly found = new Map<CutName, { clip: Clip; tries: number }>();
  private readonly track = new Track(LONGEST);
  private readonly shots: { tick: number; bytes: Uint8Array }[] = [];
  private inputs: Input[] = [];
  private seen: Seen[] = [];
  private raid: Raid | null = null;
  private showman = new Showman(1);
  private seed = 0;
  private at = -1;

  constructor(private readonly sim: SimModule) {}

  get done(): boolean {
    return REEL.every((n) => this.settled(n));
  }

  private settled(name: CutName): boolean {
    const f = this.found.get(name);
    return !!f && (f.clip.film.cost < CLEAR || f.tries >= TRIES);
  }

  /** The next cut in the running order, once `done`. */
  next(): Clip {
    this.at = (this.at + 1) % REEL.length;
    return this.found.get(REEL[this.at]!)!.clip;
  }

  scout(ticks: number): void {
    for (; ticks > 0 && !this.done; ticks--) {
      const raid = (this.raid ??= this.open()), v = raid.view;
      if (this.track.length % LEAD === 0) this.shots.push({ tick: this.track.length, bytes: raid.snapshot() });
      const input = raid.options.humanSide === 0 ? this.showman.think(v) : REST;
      this.inputs.push(input);
      raid.step(input);
      const room = this.track.add(v);
      for (const e of raid.events) this.note(e, v, !!raid.options.raids);
      if (!room || v.phase === 'over') this.close(raid);
    }
    if (this.done && this.raid) { this.raid.dispose(); this.raid = null; }
  }

  private open(): Raid {
    const seed = ++this.seed, robots = !this.settled('catch') && seed % 3 === 0;
    this.track.length = this.shots.length = 0;
    this.inputs = [];
    this.seen = [];
    this.showman = new Showman(1 + (seed % 3));
    return new Raid(this.sim, {
      seed, difficulty: robots ? 'hard' : LEVELS[seed % LEVELS.length]!, humanSide: robots ? -1 : 0, humanSlot: HERO, defenders: 7,
      ...(robots ? { mode: 'match', raids: 2, raiderSkill: 'competent' } : { mode: 'raid' }),
    });
  }

  private note(e: GameEvent, v: SimView, robots: boolean): void {
    for (const name of REEL) {
      const cut: Cut = CUTS[name];
      if (cut.event !== e.kind || !!cut.robots !== robots || this.settled(name) || (robots && v.raidingSide !== 1)) continue;
      if (e.kind === 'raidEnd' && !(e.superRaid && e.result === 'escape')) continue;
      if (this.seen.some((s) => s.name === name)) continue;
      const r = v.players[v.raider]!;
      let foe = -1, close = Infinity;
      for (const p of v.players) if (p.side !== r.side && p.onMat) {
        const d = Math.hypot(p.x - r.x, p.z - r.z);
        if (d < close) { close = d; foe = p.id; }
      }
      if (e.kind === 'tag') foe = e.target;
      if (e.kind === 'grab' || e.kind === 'tackleMiss') foe = e.actor;
      this.seen.push({ name, tick: this.track.length - 1, star: v.raider, foe });
    }
  }

  private close(raid: Raid): void {
    for (const { name, tick, star, foe } of this.seen) {
      const cut: Cut = CUTS[name], from = Math.max(LEAD, tick - cut.before), to = tick + cut.after;
      if (to >= this.track.length) continue;
      const opens = cut.live ? Math.max(LEAD, from - BUILD_UP) : from, shot = this.shots.findLast((s) => s.tick <= opens - LEAD)!;
      const film = new Film(this.track, { from, to, star, foe }, cut.framing, cut.live), had = this.found.get(name), tries = (had?.tries ?? 0) + 1;
      const clip = had && had.clip.film.cost <= film.cost ? had.clip : { name, options: raid.options, snapshot: shot.bytes, inputs: this.inputs.slice(shot.tick, to + 1), from: from - shot.tick, to: to - shot.tick, film, live: cut.live ? new Broadcast(this.track, { from: opens, to, star, foe }) : null };
      this.found.set(name, { clip, tries });
    }
    raid.dispose();
    this.raid = null;
  }
}
