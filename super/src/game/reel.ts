import type { GameEvent, Input } from '../contract.ts';
import { HERO } from '../athlete/roster.ts';
import { READS } from '../sim/abi.ts';
import { Raid } from '../sim/index.ts';
import type { RaidOptions, SimModule, SimView } from '../sim/index.ts';
import { Film, Track } from '../stage/film.ts';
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
}

export const CUTS = {
  leap: { event: 'leapOver', before: 26, after: 48, framing: { round: [0.4, 1.4], distance: [3.2, 3.1], height: [0.4, 0.5], look: [1.05, 1.4], lens: 46, orbit: 0.45, roll: 0.05, share: 0.15 } },
  touch: { event: 'tag', before: 36, after: 40, framing: { round: [0.7, 1.5], distance: [2.8, 2.3], height: [1.05, 0.95], look: [1.1, 1.2], lens: 42, orbit: 0.4, roll: 0.03, share: 0.45 } },
  catch: { event: 'grab', before: 34, after: 112, framing: { round: [0.6, 1.8], distance: [3.3, 2.7], height: [0.9, 0.5], look: [1.0, 0.7], lens: 44, orbit: 0.5, roll: 0.03, share: 0.35 }, robots: true },
  dodge: { event: 'tackleMiss', before: 36, after: 40, framing: { round: [0.3, 1.4], distance: [3.2, 3.3], height: [0.5, 0.45], look: [1.0, 1.2], lens: 44, orbit: 0.45, roll: -0.04, share: 0.3 } },
  zone: { event: 'zone', before: 26, after: 44, framing: { round: [0, 0.45], distance: [2.1, 1.35], height: [1.3, 1.5], look: [1.45, 1.6], lens: 38, orbit: 0.15, roll: 0.02, share: 0 } },
  power: { event: 'zone', before: -44, after: 200, framing: { round: [0.3, 1.2], distance: [2.8, 3.2], height: [0.6, 0.5], look: [1.05, 1.05], lens: 44, orbit: 0.8, roll: -0.04, share: 0 } },
  home: { event: 'raidEnd', before: 56, after: 12, framing: { round: [0.15, 0.7], distance: [3.5, 2.7], height: [0.45, 0.45], look: [1.1, 1.15], lens: 42, orbit: 0.3, roll: 0.04, share: 0 }, superRaid: true },
  cheer: { event: 'raidEnd', before: -40, after: 112, framing: { round: [0.1, 0.6], distance: [2.6, 2.1], height: [0.8, 1.0], look: [1.35, 1.45], lens: 40, orbit: 0.3, roll: -0.03, share: 0 }, superRaid: true },
} as const satisfies Record<string, Cut>;
export type CutName = keyof typeof CUTS;

/** The running order. */
export const REEL = Object.keys(CUTS) as readonly CutName[];

/** Ticks played unseen before a cut, so every body is already in full motion when it shows. */
const LEAD = 30;
const LONGEST = 1100;
/** A view this clear is taken at once; otherwise the best of a few. */
const CLEAR = 0.12, TRIES = 14;
/** Raids played before the reel makes do with the cuts it has. */
const RAIDS = 160;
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

  /** `cuts` is what to look for: a cut nobody ever plays must not hold up the game. */
  constructor(private readonly sim: SimModule, private readonly cuts: Readonly<Record<string, Cut>> = CUTS) {}

  get done(): boolean {
    return REEL.every((n) => this.settled(n)) || this.seed > RAIDS && this.found.size > 0;
  }

  private settled(name: CutName): boolean {
    const f = this.found.get(name);
    return !!f && (f.clip.film.cost < CLEAR || f.tries >= TRIES);
  }

  /** The next cut in the running order, once `done`. */
  next(): Clip {
    for (;;) {
      this.at = (this.at + 1) % REEL.length;
      const found = this.found.get(REEL[this.at]!);
      if (found) return found.clip;
    }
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
      const cut = this.cuts[name]!;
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
      const cut = this.cuts[name]!, from = Math.max(LEAD, tick - cut.before), to = tick + cut.after;
      if (to >= this.track.length) continue;
      const shot = this.shots.findLast((s) => s.tick <= from - LEAD)!;
      const film = new Film(this.track, { from, to, star, foe }, cut.framing), had = this.found.get(name), tries = (had?.tries ?? 0) + 1;
      const clip = had && had.clip.film.cost <= film.cost ? had.clip : { name, options: raid.options, snapshot: shot.bytes, inputs: this.inputs.slice(shot.tick, to + 1), from: from - shot.tick, to: to - shot.tick, film };
      this.found.set(name, { clip, tries });
    }
    raid.dispose();
    this.raid = null;
  }
}
