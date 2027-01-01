export const COURT = {
  halfLength: 8,
  halfWidth: 6.2,
  lobby: 1,
  baulk: 4.6,
  bonus: 5.8,
} as const;

export const TICK = 1 / 60;

export const ACTS = [
  'move', 'feint', 'strike', 'dodge', 'leap', 'struggle', 'burst',
  'windup', 'tackle', 'whiff', 'hold', 'blown', 'stagger', 'down', 'rise',
  'pinned', 'awaken', 'celebrate', 'dejected', 'ready', 'bench', 'watch',
] as const;
export type Act = (typeof ACTS)[number];

export const LIMBS = ['handL', 'handR', 'footL', 'footR'] as const;
export type Limb = (typeof LIMBS)[number];

export const TACKLES = ['ankle', 'thigh', 'waist', 'block', 'dash'] as const;
export type Tackle = (typeof TACKLES)[number];

export type Side = 0 | 1;

/** Court space: x along the length with the midline at 0, y up, z across. Yaw 0 faces +x and turns toward +z. */
export interface PlayerView {
  id: number;
  side: Side;
  slot: number;
  raider: boolean;
  human: boolean;
  onMat: boolean;
  /** Has been touched, so is out if the raider gets home. */
  touched: boolean;
  /** The team mate whose hand he holds in the chain, or -1. */
  mate?: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  act: Act;
  /** Dilated seconds since the act began. */
  actTime: number;
  /** Planned length of the act, or 0 when open-ended. */
  actSpan: number;
  /** Start of the active window inside the act. */
  actHit: number;
  /** World direction of a strike, dodge, tackle or knockback. */
  dirX: number;
  dirZ: number;
  /** Player this act is aimed at, or -1. */
  target: number;
  limb: Limb;
  tackle: Tackle;
  /** How far a feint is shown or a defender's dive is coiled, 0 to 1. */
  charge: number;
  aura: number;
  awake: boolean;
  /** 0 calm to 1 about to launch a tackle. */
  intent: number;
  stamina: number;
  /** On balance: a touch or a grab at him from the front finds nobody. */
  set: boolean;
}

/** A grab or a touch about to land on the man the player steers. */
export interface Warning {
  by: number;
  /** Seconds until it lands if nothing changes. */
  eta: number;
  /** A dodge pressed now is a clean one. */
  clean: boolean;
  /** His own touch or grab would still get there first. */
  beat: boolean;
}

export interface RaidView {
  warning?: Warning | null;
  /** The way the player's man goes if he dodges now, zero length when nobody lunges and the stick rests. */
  escape?: readonly [x: number, z: number];
  /** The team-mate who comes to meet a raider home with points, or -1. */
  greets?: number;
  tick: number;
  /** Dilated seconds since the raid began. */
  time: number;
  /** Current flow of time, 1 is real time. */
  flow: number;
  phase: 'intro' | 'raid' | 'result' | 'over';
  raidingSide: Side;
  breath: number;
  meter: number;
  /** 0 safe to 1 a tackle is landing. */
  danger: number;
  /** World direction of the worst threat the raider cannot see, zero length when there is none. */
  threatX: number;
  threatZ: number;
  crossedBaulk: boolean;
  bonusTaken: boolean;
  tags: number;
  chain: number;
  struggle: number;
  /** How a held raider stands by his grip, his breath and the line, whichever is nearest to ending it: 1 free, 0 lost. */
  chance: number;
  /** How much of the Zone is left, 1 as it opens and 0 outside it. */
  zone: number;
  /** The dark before the Zone: 1 as it falls, 0 once the hall is back. */
  opening: number;
  /** A man dived at a feint: 1 as the picture stops, 0 once play is back at full speed. */
  broke: number;
  /** The moment is hanging: a first reach, a first touch or grip, the last metre. */
  still: boolean;
  /** 0 while a held raider is on his feet, 1 once he is down on the mat. */
  low: number;
  score: readonly [number, number];
  players: readonly PlayerView[];
}

export type GameEvent =
  | { kind: 'feint' | 'awaken' | 'dodge' | 'leapOver' | 'crossedMidline' | 'baulk' | 'bonus' | 'burst' | 'zone' | 'stray'; actor: number; x: number; z: number }
  | { kind: 'strike'; actor: number; target: number; limb: Limb; power: number; x: number; z: number }
  | { kind: 'tag'; actor: number; target: number; limb: Limb; power: number; combo: number; x: number; y: number; z: number; dirX: number; dirZ: number }
  | { kind: 'phantom' | 'bite' | 'broke'; actor: number; target: number; x: number; z: number }
  | { kind: 'telegraph' | 'tackleMiss'; actor: number; target: number; tackle: Tackle; x: number; z: number }
  | { kind: 'grab'; actor: number; target: number; tackle: Tackle; holders: number; x: number; y: number; z: number }
  | { kind: 'breakFree'; actor: number; holders: number; x: number; z: number }
  | { kind: 'land'; actor: number; force: number; x: number; z: number }
  | { kind: 'raidEnd'; result: 'escape' | 'caught' | 'breathless' | 'out' | 'empty'; points: number; side: Side; superRaid: boolean; superTackle: boolean };

export interface Input {
  /** World-space stick, length 0 to 1. */
  moveX: number;
  moveZ: number;
  attack: boolean;
  evade: boolean;
  awaken: boolean;
}

/** Rest pose is a T-pose facing +z with +x to the athlete's left and every bone's rest rotation identity. */
export const BONES = [
  ['hips', null], ['spine1', 'hips'], ['spine2', 'spine1'], ['chest', 'spine2'], ['neck', 'chest'], ['head', 'neck'], ['jaw', 'head'],
  ['clavL', 'chest'], ['upperArmL', 'clavL'], ['upperTwistL', 'upperArmL'], ['foreArmL', 'upperArmL'], ['foreTwistL', 'foreArmL'], ['handL', 'foreArmL'],
  ['thumb1L', 'handL'], ['thumb2L', 'thumb1L'], ['index1L', 'handL'], ['index2L', 'index1L'], ['fingers1L', 'handL'], ['fingers2L', 'fingers1L'],
  ['clavR', 'chest'], ['upperArmR', 'clavR'], ['upperTwistR', 'upperArmR'], ['foreArmR', 'upperArmR'], ['foreTwistR', 'foreArmR'], ['handR', 'foreArmR'],
  ['thumb1R', 'handR'], ['thumb2R', 'thumb1R'], ['index1R', 'handR'], ['index2R', 'index1R'], ['fingers1R', 'handR'], ['fingers2R', 'fingers1R'],
  ['thighL', 'hips'], ['thighTwistL', 'thighL'], ['calfL', 'thighL'], ['footL', 'calfL'], ['toeL', 'footL'],
  ['thighR', 'hips'], ['thighTwistR', 'thighR'], ['calfR', 'thighR'], ['footR', 'calfR'], ['toeR', 'footR'],
  ['thumb3L', 'thumb2L'], ['index3L', 'index2L'], ['fingers3L', 'fingers2L'], ['ring1L', 'handL'], ['ring2L', 'ring1L'], ['ring3L', 'ring2L'], ['little1L', 'handL'], ['little2L', 'little1L'], ['little3L', 'little2L'],
  ['thumb3R', 'thumb2R'], ['index3R', 'index2R'], ['fingers3R', 'fingers2R'], ['ring1R', 'handR'], ['ring2R', 'ring1R'], ['ring3R', 'ring2R'], ['little1R', 'handR'], ['little2R', 'little1R'], ['little3R', 'little2R'],
] as const;
export type Bone = (typeof BONES)[number][0];
export const BONE_COUNT = BONES.length;

/** Metres, athlete space, BONE_COUNT * 3 rest positions. */
/** What a player is like: it shows in his face, his stance and his habits. */
export type Temper = 'locked' | 'serious' | 'loose' | 'joker';

/** One stretch of a body: the middle line it runs along in the frame of the joint that carries it, and the distance to the skin in rings along that line. */
export interface GirthPart { readonly by: number; readonly start: Float64Array; readonly axis: Float64Array; readonly ahead: Float64Array; readonly side: Float64Array; readonly length: number; readonly radius: Float64Array; /** An egg about `start`, with its three half widths for a radius. */ readonly egg?: true }
export interface Girth { readonly parts: readonly GirthPart[] }

export interface Skeleton {
  rest: Float32Array;
  height: number;
  temper?: Temper;
  /** How thick he is, which keeps his arms and legs out of the rest of him. */
  girth?: Girth;
}

/** One athlete's solved pose for one frame. */
export interface Pose {
  /** Local rotations, BONE_COUNT * 4, xyzw. */
  rot: Float32Array;
  /** Hips position in world metres. The athlete root sits at the world origin with no rotation. */
  hips: Float32Array;
  /** World joint positions, BONE_COUNT * 3. */
  world: Float32Array;
  /** The limb he touches with, where the body has chosen for itself. */
  limb?: Limb | undefined;
}

export type Quality = 'low' | 'medium' | 'high';
