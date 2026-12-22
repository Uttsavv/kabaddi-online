// Generated from super/server by `super-server abi`.
export const PROTOCOL = '44b7128e';
export const ASK = {
  create: [1, { name: 'text', open: 'flag' }],
  join: [2, { code: 'text', name: 'text', side: 'u8' }],
  quick: [3, { name: 'text', side: 'u8' }],
  back: [4, { code: 'text', token: 'text' }],
  leave: [5, {}],
  sit: [6, { side: 'u8', slot: 'u8' }],
  ready: [7, { on: 'flag' }],
  start: [8, {}],
  place: [9, { who: 'u8', side: 'u8', slot: 'u8' }],
  set: [10, { level: 'u8', minutes: 'u8', open: 'flag' }],
  ping: [11, { at: 'u32' }],
} as const;
export const TELL = {
  welcome: [1, { me: 'u8', code: 'text', token: 'text' }],
  room: [2, { host: 'u8', open: 'flag', quick: 'flag', playing: 'flag', level: 'u8', minutes: 'u8', starts: 'u8', people: [{ id: 'u8', name: 'text', side: 'u8', slot: 'u8', ready: 'flag', here: 'flag', away: 'flag' }] }],
  no: [3, { why: 'u8' }],
  pong: [4, { at: 'u32' }],
  end: [5, { score0: 'u8', score1: 'u8', hash: 'u32', record: 'text' }],
} as const;
export const NO = ['version', 'noRoom', 'full', 'busy', 'tooFast', 'taken', 'notHost', 'notReady', 'playing', 'elsewhere', 'closed', 'nonsense'] as const;
export const MOVES = 32;
export const FRAME = 33;
export const BATCH = 16;
export const TOUCH = 1;
export const DODGE = 2;
export const SWAP = 4;
export const WATCH = 2;
export const ANY = 3;
export const NAME_LENGTH = 16;
export const HALVES = [2, 3, 5] as const;
export const LATE_SECONDS = 3;
export const SEAT_SECONDS = 60;
export const SIZES = [3, 6, 10, 32] as const;
/** name, bits, scale, add */
export const EVENT_BITS = [
  ['kind', 5, 1, 0],
  ['actor', 5, 1, 1],
  ['target', 5, 1, 1],
  ['limb', 2, 1, 0],
  ['tackle', 3, 1, 0],
  ['result', 3, 1, 0],
  ['play', 3, 1, 0],
  ['power', 6, 32, 0],
  ['count', 4, 1, 0],
  ['x', 11, 64, 1024],
  ['y', 7, 32, 0],
  ['z', 11, 64, 1024],
  ['dirX', 8, 127, 127],
  ['dirZ', 8, 127, 127],
  ['side', 1, 1, 0],
  ['superRaid', 1, 1, 0],
  ['superTackle', 1, 1, 0],
] as const;
export const EVENT_COUNT_BITS = 6;
export const FRAME_TICKS = 2;
export const KIND = { flag: 0, u8: 1, i8: 2, u16: 3, u32: 4, f32: 5, angle: 6 } as const;
/** at, kind, scale, slack, rate, by */
export type Field = readonly [number, number, number, number, number, number];
export const WORLD_FIELDS: readonly (readonly Field[])[] = [
  [[22, 4, 1, 0, 1, 0], [26, 5, 60, 1, 1, 0], [50, 5, 60, 1, 1, 0], [57, 5, 60, 1, -1, 0], [130, 5, 60, 1, -1, 0]],
  [[30, 5, 256, 0, 0, 0], [34, 5, 256, 0, 0, 0], [38, 1, 1, 0, 0, 0], [39, 3, 1, 0, 0, 0], [41, 5, 256, 0, 0, 0], [45, 5, 256, 0, 0, 0]],
  [[61, 5, 64, 1, 0, 0], [65, 5, 16, 1, 0, 0], [69, 5, 16, 1, 0, 0], [164, 5, 30, 1, 0, 0], [188, 5, 30, 1, 0, 0]],
  [[88, 5, 16, 1, 0, 0], [79, 5, 60, 1, 0, 0], [94, 5, 256, 0, 0, 0], [98, 5, 60, 1, 1, 0], [102, 5, 60, 1, 1, 0]],
  [[49, 1, 1, 0, 0, 0], [55, 1, 1, 0, 0, 0], [56, 1, 1, 0, 0, 0], [77, 0, 1, 0, 0, 0], [78, 0, 1, 0, 0, 0], [83, 0, 1, 0, 0, 0], [84, 0, 1, 0, 0, 0], [85, 1, 1, 0, 0, 0], [86, 0, 1, 0, 0, 0], [87, 0, 1, 0, 0, 0], [92, 1, 1, 0, 0, 0], [93, 1, 1, 0, 0, 0], [126, 0, 1, 0, 0, 0], [127, 1, 1, 0, 0, 0], [139, 1, 1, 0, 0, 0], [140, 1, 1, 0, 0, 0], [137, 0, 1, 0, 0, 0], [141, 1, 1, 0, 0, 0], [201, 1, 1, 0, 0, 0]],
  [[106, 1, 1, 0, 0, 0], [107, 1, 1, 0, 0, 0], [122, 1, 1, 0, 0, 0], [123, 1, 1, 0, 0, 0], [124, 1, 1, 0, 0, 0], [125, 1, 1, 0, 0, 0], [134, 1, 1, 0, 0, 0], [135, 0, 1, 0, 0, 0], [136, 0, 1, 0, 0, 0], [138, 1, 1, 0, 0, 0], [108, 2, 1, 0, 0, 0], [109, 2, 1, 0, 0, 0], [110, 2, 1, 0, 0, 0], [111, 2, 1, 0, 0, 0], [112, 2, 1, 0, 0, 0], [113, 2, 1, 0, 0, 0], [114, 2, 1, 0, 0, 0], [115, 2, 1, 0, 0, 0], [116, 2, 1, 0, 0, 0], [117, 2, 1, 0, 0, 0], [118, 2, 1, 0, 0, 0], [119, 2, 1, 0, 0, 0], [120, 2, 1, 0, 0, 0], [121, 2, 1, 0, 0, 0]],
  [[4, 1, 1, 0, 0, 0], [5, 1, 1, 0, 0, 0], [6, 1, 1, 0, 0, 0], [9, 1, 1, 0, 0, 0], [11, 1, 1, 0, 0, 0], [13, 3, 1, 0, 0, 0]],
];
export const PLAYER_FIELDS: readonly (readonly Field[])[] = [
  [[814, 5, 32, 1, 0, 0], [818, 5, 32, 1, 0, 0], [802, 5, 256, 1, 0, 1], [806, 5, 256, 1, 0, 2], [822, 6, 512, 1, 0, 0]],
  [[826, 1, 1, 0, 0, 0], [827, 5, 60, 1, 1, 0], [831, 5, 240, 0, 0, 0], [835, 5, 240, 0, 0, 0], [839, 5, 127, 0, 0, 0], [843, 5, 127, 0, 0, 0], [847, 2, 1, 0, 0, 0], [848, 1, 1, 0, 0, 0], [849, 1, 1, 0, 0, 0], [862, 0, 1, 0, 0, 0], [863, 0, 1, 0, 0, 0], [914, 1, 1, 0, 0, 0], [876, 0, 1, 0, 0, 0]],
  [[810, 5, 128, 1, 0, 0], [854, 5, 64, 1, 0, 0], [858, 5, 64, 1, 0, 0], [850, 5, 64, 0, 0, 0], [893, 5, 60, 1, 0, 0], [905, 5, 64, 1, 0, 0], [897, 5, 64, 1, 0, 0], [901, 5, 64, 1, 0, 0]],
  [[793, 1, 1, 0, 0, 0], [794, 2, 1, 0, 0, 0], [795, 0, 1, 0, 0, 0], [796, 0, 1, 0, 0, 0], [798, 0, 1, 0, 0, 0], [799, 0, 1, 0, 0, 0], [800, 0, 1, 0, 0, 0], [801, 0, 1, 0, 0, 0], [913, 0, 1, 0, 0, 0], [797, 0, 1, 0, 0, 0]],
  [[790, 1, 1, 0, 0, 0], [791, 1, 1, 0, 0, 0], [792, 1, 1, 0, 0, 0]],
];
export const OWN_FIELDS: readonly Field[] = [[877, 5, 1024, 0, 0, 0], [881, 5, 1024, 0, 0, 0], [889, 0, 1, 0, 0, 0], [890, 0, 1, 0, 0, 0], [891, 1, 1, 0, 0, 0], [892, 1, 1, 0, 0, 0], [885, 5, 256, 0, 0, 0], [872, 5, 64, 0, 0, 0], [864, 5, 256, 0, 0, 0], [868, 5, 60, 1, 1, 0], [909, 5, 240, 0, 0, 0]];
export const FINE_FIELDS: readonly number[] = [0, 1, 2, 3, 4, 6, 7, 8];
export const FINER = 16;
export const FINER_BITS = 6;
export const DRIFT = 8;
export const PLAYER_BYTES = 163;
export const SNAPSHOT_BYTES = 3072;
export const BLANK: readonly (readonly [number, number])[] = [[146, 255], [147, 255], [199, 128], [200, 63], [223, 255]];
export const SIM_VERSION = [6, 0, 85, 83];
