export const COURT = {
  halfLength: 8,
  halfWidth: 6.2,
  lobby: 1.2,
  baulk: 4.6,
  bonus: 5.85,
} as const;

export const TICK = 1 / 60;
export const RAID_SECONDS = 30;

export const ACTS = [
  'move', 'strike', 'feint', 'dodge', 'leap', 'slide', 'struggle',
  'windup', 'tackle', 'whiff', 'hold', 'blown', 'stagger', 'down', 'rise',
  'pinned', 'touched', 'celebrate', 'dejected', 'ready', 'bench',
] as const;
export type Act = (typeof ACTS)[number];

export const LIMBS = ['handL', 'handR', 'footL', 'footR'] as const;
export type Limb = (typeof LIMBS)[number];

export const TACKLES = ['ankle', 'thigh', 'waist', 'block', 'dash'] as const;
export type Tackle = (typeof TACKLES)[number];

/** Where each of the seven stands, seen by the defence looking at the midline, left to right. */
export const ROLES = ['cornerL', 'inL', 'coverL', 'centre', 'coverR', 'inR', 'cornerR'] as const;
export type Role = (typeof ROLES)[number];

/** What the defence is doing together. Each has a tell and an answer. */
export const PLAYS = ['shape', 'bait', 'squeeze', 'dash', 'gate', 'box'] as const;
export type Play = (typeof PLAYS)[number];

export type Side = 0 | 1;

/** Court space: x along the length with the midline at 0, y up, z across. Yaw 0 faces +x and turns toward +z. */
export interface PlayerView {
  id: number;
  side: Side;
  slot: number;
  role: Role;
  /** Team mate whose hand he holds, or -1. */
  link: number;
  raider: boolean;
  human: boolean;
  onMat: boolean;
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
  /** 0 outside the few moments that earn one. */
  aura: number;
  /** 0 calm to 1 about to launch a tackle. */
  intent: number;
  stamina: number;
  /** 1 as a dash begins to 0 at its end. */
  burst?: number;
  /** Faster and harder to throw off for a few seconds, and worn out after. */
  awake?: boolean;
}

export interface RaidView {
  tick: number;
  /** Dilated seconds since the raid began. */
  time: number;
  /** Current flow of time, 1 is real time. */
  flow: number;
  phase: 'intro' | 'raid' | 'result' | 'over';
  raidingSide: Side;
  /** World x the raid goes toward. Side 0 raids toward +1 and side 1 toward -1 unless they have changed ends. */
  heading?: 1 | -1;
  /** Id of the player the person at this screen steers now, or -1. */
  me?: number;
  /** 1 a full chest to 0 the chant breaks, over RAID_SECONDS. */
  breath: number;
  play: Play;
  /** Six or more on the mat, so the bonus line pays. */
  bonusOn: boolean;
  /** Three or fewer on the mat, so a tackle is worth two. */
  superTackleOn: boolean;
  doOrDie: boolean;
  /** 0 safe to 1 a tackle is landing. */
  danger: number;
  /** World direction of the worst threat the raider cannot see, zero length when there is none. */
  threatX: number;
  threatZ: number;
  crossedBaulk: boolean;
  bonusTaken: boolean;
  tags: number;
  struggle: number;
  score: readonly [number, number];
  /** After a touch the lobbies are in play and the court is wider. */
  lobbiesOpen?: boolean;
  players: readonly PlayerView[];
}

export type GameEvent =
  | { kind: 'feint' | 'dodge' | 'leapOver' | 'dubki' | 'crossedMidline' | 'baulk' | 'bonus' | 'burst' | 'awaken'; actor: number; x: number; z: number }
  | { kind: 'strike'; actor: number; target: number; limb: Limb; power: number; x: number; z: number }
  | { kind: 'tag'; actor: number; target: number; limb: Limb; power: number; combo: number; x: number; y: number; z: number; dirX: number; dirZ: number }
  /** A dodge inside the last moment of a tackle. */
  | { kind: 'perfect'; actor: number; target: number; x: number; z: number }
  | { kind: 'telegraph' | 'tackleMiss'; actor: number; target: number; tackle: Tackle; x: number; z: number }
  | { kind: 'grab'; actor: number; target: number; tackle: Tackle; holders: number; x: number; y: number; z: number }
  | { kind: 'breakFree'; actor: number; holders: number; x: number; z: number }
  | { kind: 'land'; actor: number; force: number; x: number; z: number }
  | { kind: 'play'; play: Play; actor: number; x: number; z: number }
  /** A defender stepped off the court, so he is out and it is a point. */
  | { kind: 'stray'; actor: number; x: number; z: number }
  | { kind: 'raidEnd'; result: 'escape' | 'caught' | 'breathless' | 'out' | 'empty'; points: number; side: Side; superRaid: boolean; superTackle: boolean };

export interface Input {
  /** World-space stick, length 0 to 1. */
  moveX: number;
  moveZ: number;
  /** Touch when he raids, tackle when he defends. */
  touch: boolean;
  /** Dodge when he raids, hop back when he defends. */
  dodge: boolean;
  /** A dash: fast, and off balance after it. */
  burst?: boolean;
  awaken?: boolean;
  /** Take over the best placed team mate. Only while defending. */
  swap?: boolean;
}

export const headingOf = (raid: Pick<RaidView, 'heading' | 'raidingSide'>): 1 | -1 => raid.heading ?? (raid.raidingSide ? -1 : 1);

/** Rest pose is a T-pose facing +z with +x to the athlete's left and every bone's rest rotation identity. */
export const BONES = [
  ['hips', null], ['spine1', 'hips'], ['spine2', 'spine1'], ['chest', 'spine2'], ['neck', 'chest'], ['head', 'neck'], ['jaw', 'head'],
  ['clavL', 'chest'], ['upperArmL', 'clavL'], ['upperTwistL', 'upperArmL'], ['foreArmL', 'upperArmL'], ['foreTwistL', 'foreArmL'], ['handL', 'foreArmL'],
  ['thumb1L', 'handL'], ['thumb2L', 'thumb1L'], ['index1L', 'handL'], ['index2L', 'index1L'], ['fingers1L', 'handL'], ['fingers2L', 'fingers1L'],
  ['clavR', 'chest'], ['upperArmR', 'clavR'], ['upperTwistR', 'upperArmR'], ['foreArmR', 'upperArmR'], ['foreTwistR', 'foreArmR'], ['handR', 'foreArmR'],
  ['thumb1R', 'handR'], ['thumb2R', 'thumb1R'], ['index1R', 'handR'], ['index2R', 'index1R'], ['fingers1R', 'handR'], ['fingers2R', 'fingers1R'],
  ['thighL', 'hips'], ['thighTwistL', 'thighL'], ['calfL', 'thighL'], ['footL', 'calfL'], ['toeL', 'footL'],
  ['thighR', 'hips'], ['thighTwistR', 'thighR'], ['calfR', 'thighR'], ['footR', 'calfR'], ['toeR', 'footR'],
] as const;
export type Bone = (typeof BONES)[number][0];
export const BONE_COUNT = BONES.length;

/** Metres, athlete space, BONE_COUNT * 3 rest positions. */
export interface Skeleton {
  rest: Float32Array;
  height: number;
}

/** One athlete's solved pose for one frame. */
export interface Pose {
  /** Local rotations, BONE_COUNT * 4, xyzw. */
  rot: Float32Array;
  /** Hips position in world metres. The athlete root sits at the world origin with no rotation. */
  hips: Float32Array;
  /** World joint positions, BONE_COUNT * 3. */
  world: Float32Array;
}

export type Quality = 'low' | 'medium' | 'high';
