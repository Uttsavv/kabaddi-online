import type { ACTS, COURT, GameEvent, Input, LIMBS, PLAYS, PlayerView, RaidView, ROLES, Side, TACKLES } from '../contract';
import {
  ACT, DIFFICULTY, EVENT, EVENT_FIELD as E, EVENT_STRIDE, EVENTS_AT, HEAD as H, LESSON, LIMB, MODE, PHASE, PLAY, PLAYER as P, PLAYER_STRIDE,
  PLAYERS_AT, RESULT, ROLE, SKILL, STYLE, TACKLE, VIEW_LENGTH,
} from './abi';
import type { COURT_CHECK } from './abi';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Agrees<T extends true> = T;
export type ContractAgrees = [
  Agrees<Same<typeof ACT, typeof ACTS>>,
  Agrees<Same<typeof LIMB, typeof LIMBS>>,
  Agrees<Same<typeof TACKLE, typeof TACKLES>>,
  Agrees<Same<typeof ROLE, typeof ROLES>>,
  Agrees<Same<typeof PLAY, typeof PLAYS>>,
  Agrees<Same<(typeof PHASE)[number], RaidView['phase']>>,
  Agrees<Same<(typeof EVENT)[number], GameEvent['kind']>>,
  Agrees<Same<(typeof RESULT)[number], Extract<GameEvent, { kind: 'raidEnd' }>['result']>>,
  Agrees<Same<typeof COURT_CHECK, typeof COURT>>,
];

export type Difficulty = (typeof DIFFICULTY)[number];
export type Skill = (typeof SKILL)[number];

/** How a robot raider likes to work. */
export type Style = (typeof STYLE)[number];

export type LessonStep = (typeof LESSON)[number];

export interface SimPlayer extends PlayerView {
  /** Has touched the raider or been touched, so is out if he gets home. */
  touched: boolean;
  /** Plays no further part in this raid. */
  spent: boolean;
  /** The corner who leaves a foot out and dares him. */
  baiting: boolean;
  /** 0 to 1, how surely a touch thrown at him now would land. 1 when he is off balance; 0 for a man nobody can touch. */
  open: number;
  /** 0 to 1, how surely a tackle he started now would hold. 0 for the raider and his side. */
  hold: number;
  burst: number;
  /** 1 as a dash ends to 0 when he has his balance back. */
  winded: number;
  awake: boolean;
  /** Worn out by an awakening. */
  weary: boolean;
}

/** What carries over to the next raid of a run. Both teams are listed as slots on the mat. */
export interface Aftermath {
  onMat: readonly [readonly number[], readonly number[]];
  /** Empty raids in a row, for the side that raided. */
  empties: number;
}

export interface SimView extends RaidView {
  raider: number;
  raidNumber: number;
  /** Raids in this match, both sides counted. */
  raids: number;
  holders: number;
  /** After a touch the lobbies are in play and the court is wider. */
  lobbiesOpen: boolean;
  /** 0 to 1 while the raider pushes at a line he is about to step over. */
  lean: number;
  /** 0 to 1 for the side of the person at this screen, 1 when he can awaken. */
  fire: number;
  /** Whom a touch thrown now would go for, or -1 when it would be a feint. */
  mark: number;
  /** The man whose tackle arrives next, or -1. */
  tackler: number;
  /** Points he brings home if he gets there now. */
  stake: number;
  lesson: LessonStep;
  heading: 1 | -1;
  me: number;
  /** Who a press of swap would hand over to, or -1. */
  relief: number;
  /** Seconds left in this half. */
  clock: number;
  half: 1 | 2;
  /** Half time: the result of the last raid stays up until somebody presses on or the break is over. */
  interval: boolean;
  /** Raids past full time, two at a time, while the scores are level. */
  extra: number;
  style: Style;
  players: readonly SimPlayer[];
}

export interface RaidOptions {
  seed: number;
  difficulty: Difficulty;
  /** -1 lets the robots play both sides. */
  humanSide: Side | -1;
  humanSlot: number;
  /** 'raid' and 'lesson' are one raid; 'match' alternates sides. */
  mode: (typeof MODE)[number];
  /** Slots on the mat, for each side. Everyone when left out. */
  onMat?: readonly [readonly number[] | null, readonly number[] | null];
  raidingSide?: Side;
  /** Who raids. The person when his side raids, otherwise slot 0. */
  raiderSlot?: number;
  /** Empty raids already in a row for the raiding side; two make this one do-or-die. */
  empties?: number;
  /** How well a robot raids. Follows the difficulty when left out. */
  raiderSkill?: Skill;
  /** Seconds in each half of a match. Without it a match is counted in raids. */
  half?: number;
  /** Slot who raids for a side whenever he is on the mat; the others only when he is out. Left out, a side's best men take turns. */
  captains?: readonly [number | null, number | null];
  /** How a robot raids. In a match each man has his own way. */
  style?: Style;
  /** Length of a match in raids, both sides counted. A full match when left out. */
  raids?: number;
}

interface Exports {
  memory: WebAssembly.Memory;
  create(seed: number, difficulty: number, skill: number, mode: number, mats: number, side: number, raiderSlot: number, raids: number, empties: number, half: number, captains: number, style: number): number;
  teach(session: number, lesson: number): void;
  seat(session: number, side: number, current: number): number;
  relief(session: number, side: number, current: number): number;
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
const EVERYONE = [0, 1, 2, 3, 4, 5, 6];
const mask = (slots: readonly number[] | null | undefined): number => (slots ?? EVERYONE).reduce((m, s) => m | (1 << s), 0);
const captain = (slot: number | null | undefined): number => (slot ?? -1) + 1;
const slots = (m: number): number[] => EVERYONE.filter((s) => (m >> s) & 1);
const ROBOT_SKILL: Record<Difficulty, Skill> = { easy: 'rookie', normal: 'competent', hard: 'expert' };

function blankPlayer(): SimPlayer {
  return {
    id: 0, side: 0, slot: 0, role: 'centre', link: -1, raider: false, human: false, onMat: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, act: 'ready', actTime: 0,
    actSpan: 0, actHit: 0, dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', aura: 0, intent: 0, stamina: 1, touched: false, spent: false, baiting: false, open: 0, hold: 0,
    burst: 0, winded: 0, awake: false, weary: false,
  };
}

function blankView(): MutableView {
  return {
    tick: 0, time: 0, flow: 1, phase: 'intro', raidingSide: 0, breath: 1, play: 'shape', bonusOn: false, superTackleOn: false, doOrDie: false, danger: 0,
    threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false, tags: 0, struggle: 0, score: [0, 0], raider: 0, raidNumber: 1, raids: 1, holders: 0,
    lobbiesOpen: false, lean: 0, fire: 0, mark: -1, tackler: -1, stake: 0, lesson: 'wait', heading: 1, me: -1, relief: -1, clock: 0, half: 1, interval: false, extra: 0,
    style: 'any', players: Array.from({ length: TEAM * 2 }, blankPlayer),
  };
}

type Kind = GameEvent['kind'];
type AnyEvent = {
  kind: Kind; actor: number; target: number; limb: PlayerView['limb']; tackle: PlayerView['tackle'];
  result: (typeof RESULT)[number]; play: RaidView['play']; power: number; combo: number; holders: number; force: number; points: number; x: number; y: number; z: number;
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
  play: (e, d, i) => { e.play = PLAY[d[i + E.play]]; },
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
  feint: PLACE, dodge: PLACE, leapOver: PLACE, dubki: PLACE, crossedMidline: PLACE, baulk: PLACE, bonus: PLACE, burst: PLACE, awaken: PLACE, stray: PLACE,
  play: [...PLACE, 'play'],
  strike: [...PLACE, 'target', 'limb', 'power'],
  tag: [...PLACE, 'target', 'limb', 'power', 'combo', 'y', 'dirX', 'dirZ'],
  perfect: [...PLACE, 'target'],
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
  private seated = 0;
  private swapped = false;

  readonly options: RaidOptions;

  constructor(module: SimModule, options: RaidOptions) {
    this.options = options;
    this.sim = module.raw;
    const { seed, difficulty, humanSide, humanSlot, mode, onMat } = options;
    const skill = options.raiderSkill ?? (humanSide === -1 ? 'expert' : ROBOT_SKILL[difficulty]);
    const side = options.raidingSide ?? 0;
    const raider = options.raiderSlot ?? (humanSide === side ? humanSlot : 0);
    this.session = this.sim.create(
      seed >>> 0, DIFFICULTY.indexOf(difficulty), SKILL.indexOf(skill), MODE.indexOf(mode), mask(onMat?.[0]) | (mask(onMat?.[1]) << TEAM), side, raider,
      options.raids ?? 0, options.empties ?? 0, options.half ?? 0, captain(options.captains?.[0]) | (captain(options.captains?.[1]) << 8), STYLE.indexOf(options.style ?? 'any'),
    );
    this.seat = humanSide === -1 ? -1 : humanSide * TEAM + humanSlot;
    this.read();
  }

  get view(): SimView { return this.current; }
  get events(): readonly GameEvent[] { return this.happened; }

  /** The player the human is steering now, or -1. He raids whenever his side does, and otherwise defends with whoever can best cut the raider off once his own man is out. */
  get controlled(): number { return this.seat; }

  get hash(): number { return this.sim.hash(this.session) >>> 0; }

  step(input: Input): void {
    if (input.swap && !this.swapped && this.current.relief >= 0) this.seat = this.current.relief;
    this.swapped = input.swap === true;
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

  /**
   * Moves a guided raid ('lesson' mode) on. 'wait': they stand still. 'offer': the nearest man steps up to be touched.
   * 'tackle': one man shows a slow tackle and holds it until the raider dodges, which always beats it. 'home': the midline opens and nobody catches him.
   */
  teach(step: LessonStep): void {
    this.sim.teach(this.session, LESSON.indexOf(step));
    this.read();
  }

  /** Who is on the mat for the next raid. Settled once the phase is 'result'. */
  get aftermath(): Aftermath {
    const d = this.floats;
    return { onMat: [slots(d[H.mat0]), slots(d[H.mat1])], empties: d[this.current.raidingSide ? H.empties1 : H.empties0] };
  }

  snapshot(): Uint8Array {
    const length = this.sim.save(this.session);
    return new Uint8Array(this.sim.memory.buffer, this.sim.bytes_at(this.session), length).slice();
  }

  restore(s: Uint8Array): void {
    const room = new Uint8Array(this.sim.memory.buffer, this.sim.bytes_at(this.session));
    if (s.length > 4096) throw new Error('Not a raid snapshot');
    room.set(s);
    if (!this.sim.load(this.session, s.length)) throw new Error('Snapshot is damaged or from another version');
    this.read();
    const { humanSide, humanSlot } = this.options;
    if (humanSide === -1) return;
    const own = humanSide * TEAM;
    this.seat = own + humanSlot;
    for (let i = own; i < own + TEAM; i++) if (this.current.players[i].human) this.seat = i;
    this.seated = this.current.raidNumber;
    this.current.me = this.seat;
  }

  dispose(): void {
    this.sim.destroy(this.session);
    this.session = 0;
  }

  private control(id: number, i: Input): void {
    this.sim.control(this.session, id, i.moveX, i.moveZ, (i.touch ? 1 : 0) | (i.dodge ? 2 : 0) | (i.burst ? 4 : 0) | (i.awaken ? 8 : 0));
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
    v.play = PLAY[d[H.play]];
    v.bonusOn = d[H.bonusOn] !== 0;
    v.superTackleOn = d[H.superTackleOn] !== 0;
    v.doOrDie = d[H.doOrDie] !== 0;
    v.danger = d[H.danger];
    v.threatX = d[H.threatX];
    v.threatZ = d[H.threatZ];
    v.crossedBaulk = d[H.crossedBaulk] !== 0;
    v.bonusTaken = d[H.bonusTaken] !== 0;
    v.tags = d[H.tags];
    v.struggle = d[H.struggle];
    v.score[0] = d[H.score0];
    v.score[1] = d[H.score1];
    v.raider = d[H.raider];
    v.raidNumber = d[H.raidNumber];
    v.raids = d[H.raids];
    v.holders = d[H.holders];
    v.lobbiesOpen = d[H.lobbiesOpen] !== 0;
    v.lean = d[H.lean];
    v.fire = d[this.options.humanSide === 1 ? H.fire1 : H.fire0];
    v.mark = d[H.mark];
    v.tackler = d[H.tackler];
    v.stake = d[H.stake];
    v.lesson = LESSON[d[H.lesson]];
    v.heading = d[H.heading] as 1 | -1;
    v.clock = d[H.clock];
    v.half = d[H.half] as 1 | 2;
    v.interval = d[H.interval] !== 0;
    v.extra = d[H.extra];
    v.style = STYLE[d[H.style]];
    for (let i = 0; i < v.players.length; i++) readPlayer(v.players[i], d, PLAYERS_AT + i * PLAYER_STRIDE);
    this.readEvents(d);
    this.takeSeat();
    v.me = this.seat;
    v.relief = this.seat < 0 ? -1 : this.sim.relief(this.session, this.options.humanSide, this.seat);
  }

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
    // Every raid starts with his own man, or whoever is nearest when that one is out.
    if (this.seated !== v.raidNumber) this.seat = humanSide * TEAM + humanSlot;
    this.seated = v.raidNumber;
    this.seat = this.sim.seat(this.session, humanSide, this.seat);
  }
}

function readPlayer(p: SimPlayer, d: Float32Array, at: number): void {
  p.id = d[at + P.id];
  p.side = d[at + P.side] as Side;
  p.slot = d[at + P.slot];
  p.role = ROLE[d[at + P.role]];
  p.link = d[at + P.link];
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
  p.aura = d[at + P.aura];
  p.intent = d[at + P.intent];
  p.stamina = d[at + P.stamina];
  p.touched = d[at + P.touched] !== 0;
  p.spent = d[at + P.spent] !== 0;
  p.baiting = d[at + P.baiting] !== 0;
  p.open = d[at + P.open];
  p.hold = d[at + P.hold];
  p.burst = d[at + P.burst];
  p.winded = d[at + P.winded];
  p.awake = d[at + P.awake] !== 0;
  p.weary = d[at + P.weary] !== 0;
}
