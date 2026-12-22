import type { GameEvent } from '../contract';
import { EVENT, LIMB, PLAY, RESULT, TACKLE } from '../sim/abi';
import {
  BLANK, DRIFT, EVENT_BITS, EVENT_COUNT_BITS, FINE_FIELDS, FINER, FINER_BITS, KIND, OWN_FIELDS, PLAYER_BYTES, PLAYER_FIELDS, SIM_VERSION, SNAPSHOT_BYTES, WORLD_FIELDS,
} from './abi';
import type { Field } from './abi';
import { Bits } from './wire';

const PLAYERS = 14, HEADER = 8, TAU = Math.PI * 2;
const WORLD = WORLD_FIELDS.flat(), PLAYER = PLAYER_FIELDS.flat();
const TICK_AT = 0, VEL_X = 0;

type Raw = Record<(typeof EVENT_BITS)[number][0], number>;

function gameEvent(r: Raw): GameEvent {
  const kind = EVENT[r.kind], place = { actor: r.actor, x: r.x, z: r.z }, { target } = r, side = r.side === 1 ? 1 : 0;
  switch (kind) {
    case 'strike': return { kind, ...place, target, limb: LIMB[r.limb], power: r.power };
    case 'tag': return { kind, ...place, target, limb: LIMB[r.limb], power: r.power, combo: r.count, y: r.y, dirX: r.dirX, dirZ: r.dirZ };
    case 'perfect': return { kind, ...place, target };
    case 'telegraph': case 'tackleMiss': return { kind, ...place, target, tackle: TACKLE[r.tackle] };
    case 'grab': return { kind, ...place, target, tackle: TACKLE[r.tackle], holders: r.count, y: r.y };
    case 'breakFree': return { kind, ...place, holders: r.count };
    case 'land': return { kind, ...place, force: r.power };
    case 'play': return { kind, ...place, play: PLAY[r.play] };
    case 'raidEnd': return { kind, result: RESULT[r.result], points: r.count, side, superRaid: r.superRaid === 1, superTackle: r.superTackle === 1 };
    default: return { kind, ...place };
  }
}

export interface Frame {
  readonly tick: number;
  readonly events: readonly GameEvent[];
}

/** Follows the server's frames and turns each into a snapshot the sim can load. */
export class Picture {
  private readonly q = new Int32Array(WORLD.length + PLAYERS * PLAYER.length);
  private readonly own = new Int32Array(OWN_FIELDS.length);
  private readonly fine = new Int32Array(FINE_FIELDS.length);
  private owner = -1;
  private started = false;
  private readonly bytes = new Uint8Array(HEADER + SNAPSHOT_BYTES);
  private readonly data = new DataView(this.bytes.buffer);
  driving = -1;
  relief = -1;
  /** Ticks the newest input the server had was early. */
  margin = 0;

  constructor() {
    this.bytes.set(SIM_VERSION);
    for (const [at, byte] of BLANK) this.bytes[HEADER + at] = byte;
  }

  /** Null for a frame that tells a difference from one this page never had. */
  read(frame: Uint8Array): Frame | null {
    this.driving = (frame[1] & 15) - 1;
    this.relief = (frame[1] >> 4) - 1;
    this.margin = (frame[2] << 24) >> 24;
    const b = new Bits(frame, 3), changes: number[] = [];
    if (this.driving >= 0) {
      for (let i = 0; i < this.fine.length; i++) this.fine[i] = b.get(FINER_BITS) - 2 ** (FINER_BITS - 1);
      for (const f of OWN_FIELDS) changes.push(change(b, f));
      b.close();
    }
    const start = b.flag(), ticks = b.get(3), events: GameEvent[] = [];
    for (let n = b.get(EVENT_COUNT_BITS); n > 0; n--) {
      const raw = {} as Raw;
      for (const [name, bits, scale, add] of EVENT_BITS) raw[name] = (b.get(bits) - add) / scale;
      events.push(gameEvent(raw));
    }
    if (!start && !this.started) return null;
    if (start) this.q.fill(0);
    this.started = true;
    const passed = start ? 0 : ticks;
    this.section(b, WORLD_FIELDS, 0, passed);
    for (let i = 0; i < PLAYERS; i++) this.section(b, PLAYER_FIELDS, WORLD.length + i * PLAYER.length, passed);
    if (this.driving >= 0) {
      const same = this.owner === this.driving && !start;
      if (!same) this.own.fill(0);
      OWN_FIELDS.forEach((f, i) => { this.own[i] = apply(f, this.own[i] + (same ? f[4] * ticks : 0), changes[i]); });
    }
    this.owner = this.driving;
    return { tick: this.q[TICK_AT] >>> 0, events };
  }

  /** The same bytes every time: copy what must outlive the next call. */
  snapshot(): Uint8Array {
    WORLD.forEach((f, i) => this.write(f, 0, this.q[i], 1));
    for (let p = 0, at = WORLD.length; p < PLAYERS; p++) for (const f of PLAYER) this.write(f, p * PLAYER_BYTES, this.q[at++], 1);
    for (let p = 0; p < PLAYERS; p++) for (const f of OWN_FIELDS) this.write(f, p * PLAYER_BYTES, 0, 1);
    if (this.driving >= 0) {
      const base = this.driving * PLAYER_BYTES, at = WORLD.length + this.driving * PLAYER.length;
      FINE_FIELDS.forEach((k, i) => this.write(PLAYER[k], base, this.q[at + k] * FINER + this.fine[i], FINER));
      OWN_FIELDS.forEach((f, i) => this.write(f, base, this.own[i], 1));
    }
    let sum = 0x811c9dc5;
    for (let i = HEADER; i < this.bytes.length; i++) sum = Math.imul(sum ^ this.bytes[i], 0x01000193);
    this.data.setUint32(4, sum, true);
    return this.bytes;
  }

  private section(b: Bits, groups: readonly (readonly Field[])[], start: number, ticks: number): void {
    const { q } = this, any = b.flag(), vx = q[start + VEL_X], vz = q[start + VEL_X + 1];
    let i = start;
    for (const fields of groups) {
      const hot = any && b.flag();
      for (const f of fields) {
        const by = f[5], moved = by === 0 ? f[4] * ticks : Math.trunc(((by === 1 ? vx : vz) * ticks * DRIFT) / 60);
        q[i] = apply(f, add(f, q[i], moved), hot ? change(b, f) : 0);
        i++;
      }
    }
  }

  private write(f: Field, base: number, v: number, finer: number): void {
    const at = HEADER + f[0] + base, d = this.data;
    switch (f[1]) {
      case KIND.flag: case KIND.u8: d.setUint8(at, v); break;
      case KIND.i8: d.setInt8(at, v); break;
      case KIND.u16: d.setUint16(at, v, true); break;
      case KIND.u32: d.setUint32(at, v, true); break;
      case KIND.f32: d.setFloat32(at, v / (f[2] * finer), true); break;
      default: { const turn = v / (f[2] * finer); d.setFloat32(at, (turn - Math.round(turn)) * TAU, true); }
    }
  }
}

const add = (f: Field, a: number, d: number): number => (f[1] === KIND.angle ? (a + d) & (f[2] - 1) : (a + d) | 0);
const change = (b: Bits, f: Field): number => (!b.flag() ? 0 : f[1] === KIND.flag ? 1 : b.number());
const apply = (f: Field, guess: number, d: number): number => (f[1] === KIND.flag ? guess ^ d : add(f, guess, d));

