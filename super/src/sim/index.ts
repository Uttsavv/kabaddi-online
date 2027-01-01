import type { ACTS, COURT, GameEvent, Input, LIMBS, PlayerView, RaidView, Side, TACKLES, Warning } from '../contract';
import {
  ACT, DIFFICULTY, EVADE, EVENT, EVENT_FIELD as E, EVENT_STRIDE, EVENTS_AT, HEAD as H, LIMB, MODE, PHASE, PLAYER as P, PLAYER_STRIDE,
  GUARD, PLAYERS_AT, RESULT, SKILL, SNAPSHOT_MAX, TACKLE, TEMPER, VIEW_LENGTH,
} from './abi';
import type { COURT_CHECK } from './abi';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Agrees<T extends true> = T;
export type ContractAgrees = [
  Agrees<Same<typeof ACT, typeof ACTS>>,
  Agrees<Same<typeof LIMB, typeof LIMBS>>,
  Agrees<Same<typeof TACKLE, typeof TACKLES>>,
  Agrees<Same<(typeof PHASE)[number], RaidView['phase']>>,
  Agrees<Same<(typeof EVENT)[number], GameEvent['kind']>>,
  Agrees<Same<(typeof RESULT)[number], Extract<GameEvent, { kind: 'raidEnd' }>['result']>>,
  Agrees<Same<typeof COURT_CHECK, typeof COURT>>,
];

export type Difficulty = (typeof DIFFICULTY)[number];
export type Skill = (typeof SKILL)[number];

export interface SimPlayer extends PlayerView {
  /** Which evade `act` is, since 'dodge' covers both a sidestep and a spin. */
  evade: (typeof EVADE)[number];
  temper: (typeof TEMPER)[number];
  /** Lunging at a feint. */
  bit: boolean;
}

export interface SimView extends RaidView {
  raider: number;
  raidNumber: number;
  holders: number;
  doOrDie: boolean;
  lobbiesOpen: boolean;
  /** Too deep to turn back for nothing: he needs a touch or the baulk line before the midline is home. */
  owes: boolean;
  lastStand: boolean;
  phantom: boolean;
  /** Clean dodges toward the power, which is ready at `READS`. */
  reads: number;
  /** Both teams' awaken meters. `meter` is the raiding side's. */
  meters: [number, number];
  /** 0 to 1 while the raider pushes at a line he is about to step over. */
  lean: number;
  /** 1 to 0 while the defending side is awakened by its own full meter. */
  rally: number;
  /** Raids in this match, both sides counted. */
  raids: number;
  /** 0 to 1 toward the moment the holders' grip gives. */
  heave: number;
  /** How exposed the raider is, 0 set to 1 helpless. */
  open: number;
  /** How the defence has set itself up for this raid. */
  guard: (typeof GUARD)[number];
  /** Who a touch would go to now, or -1. */
  mark: number;
  /** The team-mate who comes to meet a raider home with points, or -1. */
  greets: number;
  /** How a held raider stands by his grip, his breath and the line, whichever is nearest to ending it: 1 free, 0 lost. */
  chance: number;
  players: readonly SimPlayer[];
}

export interface RaidOptions {
  seed: number;
  difficulty: Difficulty;
  /** -1 lets the robots play both sides. */
  humanSide: Side | -1;
  humanSlot: number;
  mode: (typeof MODE)[number];
  defenders: number;
  /** How well a robot raids. Follows the difficulty when left out. */
  raiderSkill?: Skill;
  /** Length of a match in raids, both sides counted. A full match when left out. */
  raids?: number;
  /** Meters that fill and can be spent on an awakening. Off when left out. */
  powers?: boolean;
}

interface Exports {
  memory: WebAssembly.Memory;
  create(seed: number, difficulty: number, skill: number, mode: number, defenders: number, raiderSlot: number, raids: number, powers: number): number;
  seat(session: number, side: number, current: number): number;
  destroy(session: number): void;
  control(session: number, player: number, x: number, z: number, buttons: number): void;
  step(session: number): void;
  view_at(session: number): number;
  bytes_at(session: number): number;
  save(session: number): number;
  load(session: number, length: number): number;
  hash(session: number): number;
}

export interface SimModule {
  readonly raw: Exports;
}

export async function loadSim(bytes: BufferSource): Promise<SimModule> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return { raw: instance.exports as unknown as Exports };
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };
type MutableView = Omit<Writable<SimView>, 'score' | 'players'> & { score: [number, number]; players: SimPlayer[] };

const TEAM = 7;
const ROBOT_SKILL: Record<Difficulty, Skill> = { first: 'basher', easy: 'basher', normal: 'competent', hard: 'expert' };

function blankPlayer(): SimPlayer {
  return {
    id: 0, side: 0, slot: 0, raider: false, human: false, onMat: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, act: 'ready', actTime: 0, actSpan: 0,
    actHit: 0, dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', charge: 0, aura: 0, awake: false, intent: 0, stamina: 1, set: true, evade: 'step',
    temper: 'ghost', touched: false, bit: false,
  };
}

function blankView(): MutableView {
  return {
    tick: 0, time: 0, flow: 1, phase: 'intro', raidingSide: 0, breath: 1, meter: 0, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: false,
    bonusTaken: false, tags: 0, chain: 0, struggle: 0, zone: 0, opening: 0, broke: 0, still: false, reads: 0, low: 0, score: [0, 0], raider: 0, raidNumber: 1, holders: 0, doOrDie: false, lobbiesOpen: false, owes: false,
    lastStand: false, phantom: false, meters: [0, 0], lean: 0, rally: 0, raids: 1, heave: 0, open: 0, guard: 'even', mark: -1, greets: -1, chance: 0, players: Array.from({ length: TEAM * 2 }, blankPlayer),
  };
}

type Kind = GameEvent['kind'];
type AnyEvent = {
  kind: Kind; actor: number; target: number; limb: PlayerView['limb']; tackle: PlayerView['tackle'];
  result: (typeof RESULT)[number]; power: number; combo: number; holders: number; force: number; points: number; x: number; y: number; z: number;
  dirX: number; dirZ: number; side: Side; superRaid: boolean; superTackle: boolean;
};
type EventOf<K extends Kind, T = GameEvent> = T extends { kind: infer L } ? (K extends L ? T : never) : never;
type Reader = (event: AnyEvent, data: Float32Array, at: number) => void;

const READ = {
  actor: (e, d, i) => { e.actor = d[i + E.actor]; },
  target: (e, d, i) => { e.target = d[i + E.target]; },
  limb: (e, d, i) => { e.limb = LIMB[d[i + E.limb]]; },
  tackle: (e, d, i) => { e.tackle = TACKLE[d[i + E.tackle]]; },
  result: (e, d, i) => { e.result = RESULT[d[i + E.result]]; },
  power: (e, d, i) => { e.power = d[i + E.power]; },
  force: (e, d, i) => { e.force = d[i + E.power]; },
  combo: (e, d, i) => { e.combo = d[i + E.count]; },
  holders: (e, d, i) => { e.holders = d[i + E.count]; },
  points: (e, d, i) => { e.points = d[i + E.count]; },
  x: (e, d, i) => { e.x = d[i + E.x]; },
  y: (e, d, i) => { e.y = d[i + E.y]; },
  z: (e, d, i) => { e.z = d[i + E.z]; },
  dirX: (e, d, i) => { e.dirX = d[i + E.dirX]; },
  dirZ: (e, d, i) => { e.dirZ = d[i + E.dirZ]; },
  side: (e, d, i) => { e.side = d[i + E.side] as Side; },
  superRaid: (e, d, i) => { e.superRaid = d[i + E.superRaid] !== 0; },
  superTackle: (e, d, i) => { e.superTackle = d[i + E.superTackle] !== 0; },
} satisfies Record<string, Reader>;
type Field = keyof typeof READ;

const PLACE = ['actor', 'x', 'z'] as const;
const FIELDS = {
  feint: PLACE, awaken: PLACE, dodge: PLACE, leapOver: PLACE, crossedMidline: PLACE, baulk: PLACE, bonus: PLACE, burst: PLACE, zone: PLACE, stray: PLACE,
  strike: [...PLACE, 'target', 'limb', 'power'],
  tag: [...PLACE, 'target', 'limb', 'power', 'combo', 'y', 'dirX', 'dirZ'],
  phantom: [...PLACE, 'target'], bite: [...PLACE, 'target'], broke: [...PLACE, 'target'],
  telegraph: [...PLACE, 'target', 'tackle'],
  tackleMiss: [...PLACE, 'target', 'tackle'],
  grab: [...PLACE, 'target', 'tackle', 'holders', 'y'],
  breakFree: [...PLACE, 'holders'],
  land: [...PLACE, 'force'],
  raidEnd: ['result', 'points', 'side', 'superRaid', 'superTackle'],
} as const satisfies { [K in Kind]: readonly (Field & keyof EventOf<K>)[] };

type Complete = { [K in Kind]: Same<(typeof FIELDS)[K][number] | 'kind', keyof EventOf<K>> }[Kind];
export type EventsComplete = Agrees<Complete>;

const READERS: Record<Kind, readonly Reader[]> = Object.fromEntries(
  Object.entries(FIELDS).map(([kind, fields]) => [kind, fields.map((f) => READ[f])]),
) as unknown as Record<Kind, readonly Reader[]>;

/** One raid or match. `view` and `events` are the same objects every tick: copy what must outlive a step. */
export class Raid {
  private readonly sim: Exports;
  private session: number;
  private readonly current = blankView();
  private readonly happened: GameEvent[] = [];
  private readonly pool = new Map<Kind, GameEvent[]>();
  private readonly used = new Map<Kind, number>();
  private floats = new Float32Array(0);
  private seat: number;

  readonly options: RaidOptions;

  constructor(module: SimModule, options: RaidOptions) {
    this.options = options;
    this.sim = module.raw;
    const { seed, difficulty, humanSide, humanSlot, mode, defenders } = options;
    const skill = options.raiderSkill ?? (humanSide === -1 ? 'expert' : ROBOT_SKILL[difficulty]);
    this.session = this.sim.create(seed >>> 0, DIFFICULTY.indexOf(difficulty), SKILL.indexOf(skill), MODE.indexOf(mode), defenders, humanSide === 0 ? humanSlot : 1, options.raids ?? 0, options.powers ? 1 : 0);
    this.seat = humanSide === -1 ? -1 : humanSide * TEAM + humanSlot;
    this.read();
  }

  get view(): SimView { return this.current; }
  get events(): readonly GameEvent[] { return this.happened; }

  /** The player the human is steering now, or -1. He raids whenever his side does, and otherwise defends with whoever can best cut the raider off once his own man is out. */
  get controlled(): number { return this.seat; }

  get hash(): number { return this.sim.hash(this.session) >>> 0; }

  step(input: Input): void {
    if (this.seat >= 0) this.control(this.seat, input);
    this.advance();
  }

  /** For online play: one entry per player id, null where a robot plays. */
  stepAll(inputs: readonly (Input | null)[]): void {
    for (let id = 0; id < inputs.length; id++) {
      const input = inputs[id];
      if (input) this.control(id, input);
    }
    this.advance();
  }

  snapshot(): Uint8Array {
    const length = this.sim.save(this.session);
    return new Uint8Array(this.sim.memory.buffer, this.sim.bytes_at(this.session), length).slice();
  }

  restore(s: Uint8Array): void {
    const room = new Uint8Array(this.sim.memory.buffer, this.sim.bytes_at(this.session));
    if (s.length > SNAPSHOT_MAX) throw new Error('Not a raid snapshot');
    room.set(s);
    if (!this.sim.load(this.session, s.length)) throw new Error('Snapshot is damaged or from another version');
    this.read();
    const { humanSide, humanSlot } = this.options;
    if (humanSide === -1) return;
    const own = humanSide * TEAM;
    this.seat = own + humanSlot;
    for (let i = own; i < own + TEAM; i++) if (this.current.players[i].human) this.seat = i;
    this.takeSeat();
  }

  dispose(): void {
    this.sim.destroy(this.session);
    this.session = 0;
  }

  private control(id: number, i: Input): void {
    this.sim.control(this.session, id, i.moveX, i.moveZ, (i.attack ? 1 : 0) | (i.evade ? 2 : 0) | (i.awaken ? 4 : 0));
  }

  private advance(): void {
    this.sim.step(this.session);
    this.read();
  }

  private read(): void {
    if (this.floats.buffer !== this.sim.memory.buffer) {
      this.floats = new Float32Array(this.sim.memory.buffer, this.sim.view_at(this.session), VIEW_LENGTH);
    }
    const d = this.floats;
    const v = this.current;
    v.tick = d[H.tick];
    v.time = d[H.time];
    v.flow = d[H.flow];
    v.phase = PHASE[d[H.phase]];
    v.raidingSide = d[H.raidingSide] as Side;
    v.breath = d[H.breath];
    v.meter = d[H.meter];
    v.danger = d[H.danger];
    v.threatX = d[H.threatX];
    v.threatZ = d[H.threatZ];
    v.crossedBaulk = d[H.crossedBaulk] !== 0;
    v.bonusTaken = d[H.bonusTaken] !== 0;
    v.tags = d[H.tags];
    v.chain = d[H.chain];
    v.struggle = d[H.struggle];
    v.score[0] = d[H.score0];
    v.score[1] = d[H.score1];
    v.raider = d[H.raider];
    v.raidNumber = d[H.raidNumber];
    v.holders = d[H.holders];
    v.doOrDie = d[H.doOrDie] !== 0;
    v.guard = GUARD[d[H.guard]!]!;
    v.lobbiesOpen = d[H.lobbiesOpen] !== 0;
    v.owes = d[H.owes] !== 0;
    this.warning.by = d[H.hitBy];
    this.warning.eta = d[H.hitIn];
    this.warning.clean = d[H.hitClean] !== 0;
    this.warning.beat = d[H.hitBeat] !== 0;
    this.escape[0] = d[H.dodgeX];
    this.escape[1] = d[H.dodgeZ];
    v.escape = this.escape;
    v.warning = d[H.hitBy] < 0 ? null : this.warning;
    v.lastStand = d[H.lastStand] !== 0;
    v.phantom = d[H.phantom] !== 0;
    v.meters[0] = d[H.meter0];
    v.meters[1] = d[H.meter1];
    v.lean = d[H.lean];
    v.rally = d[H.rally];
    v.raids = d[H.raids];
    v.heave = d[H.heave];
    v.low = d[H.low];
    v.zone = d[H.zone];
    v.opening = d[H.opening];
    v.broke = d[H.broke];
    v.still = d[H.still] === 1;
    v.reads = d[H.reads];
    v.open = d[H.open];
    v.mark = d[H.mark];
    v.greets = d[H.greets];
    v.chance = d[H.chance];
    for (let i = 0; i < v.players.length; i++) readPlayer(v.players[i], d, PLAYERS_AT + i * PLAYER_STRIDE);
    this.readEvents(d);
    this.takeSeat();
  }

  private readonly escape: [number, number] = [0, 0];
  private readonly warning: Warning = { by: -1, eta: 0, clean: false, beat: false };

  private readEvents(d: Float32Array): void {
    this.happened.length = 0;
    this.used.clear();
    const count = d[EVENTS_AT];
    for (let n = 0; n < count; n++) {
      const at = EVENTS_AT + 1 + n * EVENT_STRIDE;
      const kind = EVENT[d[at + E.kind]];
      let pool = this.pool.get(kind);
      if (!pool) this.pool.set(kind, (pool = []));
      const index = this.used.get(kind) ?? 0;
      this.used.set(kind, index + 1);
      const event = (pool[index] ??= { kind } as GameEvent);
      for (const read of READERS[kind]) read(event as unknown as AnyEvent, d, at);
      this.happened.push(event);
    }
  }

  private takeSeat(): void {
    const { humanSide, humanSlot } = this.options;
    if (humanSide === -1) return;
    const v = this.current;
    if (v.raidingSide === humanSide) {
      this.seat = v.raider;
      return;
    }
    if (v.phase !== 'intro' && v.phase !== 'raid') return;
    const current = v.phase === 'intro' ? humanSide * TEAM + humanSlot : this.seat;
    this.seat = this.sim.seat(this.session, humanSide, current);
  }
}

function readPlayer(p: SimPlayer, d: Float32Array, at: number): void {
  p.id = d[at + P.id];
  p.side = d[at + P.side] as Side;
  p.slot = d[at + P.slot];
  p.raider = d[at + P.raider] !== 0;
  p.human = d[at + P.human] !== 0;
  p.onMat = d[at + P.onMat] !== 0;
  p.x = d[at + P.x];
  p.y = d[at + P.y];
  p.z = d[at + P.z];
  p.vx = d[at + P.vx];
  p.vz = d[at + P.vz];
  p.yaw = d[at + P.yaw];
  p.act = ACT[d[at + P.act]];
  p.actTime = d[at + P.actTime];
  p.actSpan = d[at + P.actSpan];
  p.actHit = d[at + P.actHit];
  p.dirX = d[at + P.dirX];
  p.dirZ = d[at + P.dirZ];
  p.target = d[at + P.target];
  p.limb = LIMB[d[at + P.limb]];
  p.tackle = TACKLE[d[at + P.tackle]];
  p.charge = d[at + P.charge];
  p.aura = d[at + P.aura];
  p.awake = d[at + P.awake] !== 0;
  p.intent = d[at + P.intent];
  p.set = d[at + P.set] === 1;
  p.stamina = d[at + P.stamina];
  p.evade = EVADE[d[at + P.evade]];
  p.temper = TEMPER[d[at + P.temper]];
  p.touched = d[at + P.touched] !== 0;
  p.mate = d[at + P.mate];
  p.bit = d[at + P.bit] !== 0;
}
