import type { GameEvent, Input } from '../contract';
import { Raid } from '../sim/index';
import type { SimModule, SimPlayer, SimView } from '../sim/index';
import { BATCH, DODGE, SWAP, TOUCH } from './abi';
import { Picture } from './picture';
import { copyHead, shownFrom, turn } from './shown';
import type { Shown } from './shown';
import { encodeMoves } from './wire';
import type { Move } from './wire';

const TICK = 1 / 60, RING = 256;
/** Ticks an input should reach the server before it is needed. */
const EARLY = 2;
/** Frames over which that is judged. */
const PACED = 60;
/** Furthest the page runs ahead of the last frame before it waits. */
const REACH = 60;
const REST: Move = { x: 0, z: 0, buttons: 0 };
/** Seconds in which a correction fades, for his own man and for the others. */
const FADE = [0.08, 0.12] as const;
const SNAP = 2;
/** What a man brings about by himself; anything else waits until the server has said so. */
const HIS: ReadonlySet<string> = new Set<SimPlayer['act']>(['move', 'strike', 'feint', 'dodge', 'leap', 'slide', 'windup', 'tackle', 'whiff', 'rise']);
const OWN: ReadonlySet<string> = new Set<GameEvent['kind']>(['feint', 'dodge', 'leapOver', 'dubki', 'strike', 'telegraph']);

export const ghost = (sim: SimModule): Raid => new Raid(sim, { seed: 0, difficulty: 'easy', humanSide: -1, humanSlot: 0, mode: 'match' });
const byte = (v: number): number => Math.max(-127, Math.min(127, Math.round(v * 127) || 0));
const toMove = (i: Input): Move => ({ x: byte(i.moveX), z: byte(i.moveZ), buttons: (i.touch ? TOUCH : 0) | (i.dodge ? DODGE : 0) | (i.swap ? SWAP : 0) });
const toInput = (m: Move): Input => ({ moveX: m.x / 127, moveZ: m.z / 127, touch: (m.buttons & TOUCH) !== 0, dodge: (m.buttons & DODGE) !== 0 });

export interface PlayStats {
  /** Ticks the page runs ahead of the last frame. */
  lead: number;
  /** Ticks to spare when an input reached the server, most of the time. */
  margin: number;
  /** Metres his own man was moved by the last frame, before smoothing. */
  correction: number;
}

/**
 * The match as somebody who plays in it sees it. His own man answers at once: the page runs the sim ahead with his inputs, and runs it
 * again from each frame. The others are carried on from the last frame to the same moment, so what he reaches for is where he sees it.
 */
export class Play {
  private readonly picture = new Picture();
  private readonly truth: Raid;
  private readonly now: Raid;
  private readonly moves: Move[] = Array.from({ length: RING }, () => REST);
  private readonly inputs: (Input | null)[] = Array.from({ length: 14 }, () => null);
  private readonly offsets = Array.from({ length: 14 }, () => ({ x: 0, z: 0, yaw: 0 }));
  private readonly margins: number[] = [];
  private readonly said: { kind: string; tick: number }[] = [];
  private readonly heard: GameEvent[] = [];
  private unsent = 0;
  private server = 0;
  private owed = 0;
  private rate = 1;
  private started = false;
  tick = 0;
  readonly view: Shown;
  events: GameEvent[] = [];
  readonly stats: PlayStats = { lead: 0, margin: 0, correction: 0 };

  constructor(sim: SimModule, private readonly send: (b: Uint8Array<ArrayBuffer>) => void) {
    this.truth = ghost(sim);
    this.now = ghost(sim);
    this.view = shownFrom(this.now.view);
  }

  get ready(): boolean { return this.started; }
  /** The man he moves, or -1 while he can only watch. */
  get driving(): number { return this.picture.driving; }
  get relief(): number { return this.picture.relief; }

  /** `rtt` in seconds. */
  frame(bytes: Uint8Array, rtt: number): void {
    const { picture, truth, now } = this, frame = picture.read(bytes);
    if (!frame) return;
    this.server = frame.tick;
    const shot = picture.snapshot();
    truth.restore(shot);
    for (const e of frame.events) if (!this.already(e)) this.heard.push(e);
    const fresh = !this.started || this.tick <= frame.tick || this.tick > frame.tick + RING / 2;
    if (fresh) this.jump(frame.tick + Math.ceil(rtt / TICK) + EARLY + 1);
    else this.pace(picture.margin);
    this.started = true;
    const me = this.driving, was = now.view.players.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw }));
    const raid = now.view.raidNumber;
    now.restore(shot);
    this.carry(truth.view);
    for (let t = frame.tick + 1; t <= this.tick; t++) this.ahead(t);
    const jumped = fresh || raid !== now.view.raidNumber;
    now.view.players.forEach((p, i) => {
      const o = this.offsets[i], b = was[i], dx = b.x - p.x, dz = b.z - p.z;
      if (i === me) this.stats.correction = jumped ? 0 : Math.hypot(dx, dz);
      o.x += dx;
      o.z += dz;
      o.yaw = turn(o.yaw + b.yaw, p.yaw);
      if (jumped || Math.hypot(o.x, o.z) > SNAP) o.x = o.z = o.yaw = 0;
    });
    this.stats.lead = this.tick - frame.tick;
  }

  /** Runs on by `seconds` of the page's clock, and returns how many ticks that was. */
  advance(seconds: number, input: Input): number {
    this.events = this.heard.splice(0);
    if (!this.started) return 0;
    this.owed = Math.min(this.owed + seconds / TICK * this.rate, 8);
    let ticks = 0;
    for (; this.owed >= 1 && this.tick < this.server + REACH; this.owed--, ticks++) {
      this.tick++;
      this.note(toMove(input));
      this.ahead(this.tick);
      for (const e of this.now.events) {
        if (!('actor' in e) || e.actor !== this.driving || !OWN.has(e.kind)) continue;
        this.said.push({ kind: e.kind, tick: this.tick });
        this.events.push({ ...e });
      }
    }
    this.owed %= 1;
    this.show(seconds);
    return ticks;
  }

  dispose(): void {
    this.truth.dispose();
    this.now.dispose();
  }

  private jump(to: number): void {
    const last = this.moves[this.tick % RING];
    for (let t = Math.max(this.tick, to - RING) + 1; t <= to; t++) this.moves[t % RING] = last;
    this.tick = to;
    this.unsent = 0;
    this.margins.length = 0;
    this.rate = 1;
  }

  /**
   * Runs a little faster or slower so that most inputs arrive just before they are needed. Going by the latest ones would keep a line that
   * loses packets far ahead all the time, and the server carries on with the last input when one is missing.
   */
  private pace(margin: number): void {
    const m = this.margins;
    m.push(margin);
    if (m.length > PACED) m.shift();
    const low = [...m].sort((a, b) => a - b)[Math.floor(m.length * 0.4)], off = low - EARLY;
    this.stats.margin = low;
    this.rate = 1 - Math.max(-0.08, Math.min(0.05, off * 0.012));
    if (m.length > PACED / 2 && off < -10) this.jump(this.tick - off);
  }

  private note(m: Move): void {
    const before = this.moves[(this.tick - 1) % RING];
    this.moves[this.tick % RING] = m;
    this.unsent++;
    if (this.unsent < 2 && m.buttons === before.buttons) return;
    const n = Math.min(this.unsent, BATCH), first = this.tick - n + 1;
    this.send(encodeMoves(first, Array.from({ length: n }, (_, i) => this.moves[(first + i) % RING])));
    this.unsent = 0;
  }

  /** Everybody else keeps going the way he was. */
  private carry(v: SimView): void {
    v.players.forEach((p, i) => {
      const top = p.raider ? (Math.hypot(p.vx, p.vz) > 2.8 ? 5 : 2.6) : 4;
      this.inputs[i] = p.onMat ? { moveX: p.vx / top, moveZ: p.vz / top, touch: false, dodge: false } : null;
    });
  }

  private ahead(tick: number): void {
    const me = this.driving;
    if (me >= 0) this.inputs[me] = toInput(this.moves[tick % RING]);
    this.now.stepAll(this.inputs);
  }

  private already(e: GameEvent): boolean {
    if (!('actor' in e) || e.actor !== this.driving || !OWN.has(e.kind)) return false;
    const i = this.said.findIndex((s) => s.kind === e.kind && Math.abs(s.tick - this.server) < 30);
    while (this.said.length && this.said[0].tick < this.server - 60) this.said.shift();
    if (i < 0) return false;
    this.said.splice(i, 1);
    return true;
  }

  private show(seconds: number): void {
    const { view, truth, now } = this, me = this.driving, late = (this.tick - this.server) * TICK;
    copyHead(view, truth.view, now.view);
    now.view.players.forEach((p, i) => {
      const o = this.offsets[i], keep = Math.exp(-seconds / FADE[i === me ? 0 : 1]), to = view.players[i], t = truth.view.players[i];
      o.x *= keep;
      o.z *= keep;
      o.yaw *= keep;
      if (HIS.has(p.act) || p.act === t.act) Object.assign(to, p);
      else { Object.assign(to, t); to.actTime = t.actTime + late; }
      to.x = p.x + o.x;
      to.z = p.z + o.z;
      to.yaw = p.yaw + o.yaw;
      to.human = t.human;
      to.link = t.link;
      to.open = t.open;
      to.hold = t.hold;
    });
    view.me = me;
    view.relief = this.relief;
  }
}
