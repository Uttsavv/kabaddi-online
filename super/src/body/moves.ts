import type { Act, PlayerView, RaidView } from '../contract.ts';
import { J, JOINTS } from '../motion/db.ts';
import type { MotionDb } from '../motion/db.ts';
import { qexp, qmul } from '../motion/math.ts';

export interface Clip { name: string; frames: number; read(frame: number, rot: Float64Array, hips: Float64Array): void; face: Act; live?: true }
export interface Takes { clips: { name: string; frames: number; at: number }[] }

const DEG = Math.PI / 180;
type Turns = Readonly<Partial<Record<keyof typeof J, readonly [number, number, number]>>>;
const STILLS: readonly (readonly [string, Turns, number])[] = [
  ['Stand', { spine1: [0, 0, 2], chest: [0, -4, 1], neck: [0, 6, 0], upperArmL: [6, -12, -78], upperArmR: [2, 6, 80], foreArmL: [0, -26, 0], foreArmR: [0, 16, 0], thighL: [0, 4, 4], thighR: [-7, -14, -7], calfR: [12, 0, 0], footL: [0, 6, -4], footR: [-5, -8, 7] }, 0.955],
  ['Arms out', {}, 0.96],
  ['Arms up', { upperArmL: [0, -10, 78], upperArmR: [0, 10, -78], foreArmL: [0, -10, 0], foreArmR: [0, 10, 0] }, 0.96],
  ['Reach', { upperArmL: [0, -88, -4], upperArmR: [0, 88, 4] }, 0.96],
  ['Arms back', { upperArmL: [0, 55, -62], upperArmR: [0, -55, 62], foreArmL: [0, -20, 0], foreArmR: [0, 20, 0] }, 0.96],
  ['Sprint, frozen', { hips: [14, 0, 0], chest: [0, 18, 0], thighL: [-78, 0, 0], calfL: [92, 0, 0], thighR: [16, 0, 0], calfR: [38, 0, 0], footR: [24, 0, 0], upperArmL: [0, 44, -58], foreArmL: [0, -92, 0], upperArmR: [0, 52, 60], foreArmR: [0, 95, 0] }, 0.93],
  ['Squat', { hips: [34, 0, 0], chest: [-14, 0, 0], neck: [-14, 0, 0], thighL: [-122, 26, 10], thighR: [-122, -26, -10], calfL: [116, 0, 0], calfR: [116, 0, 0], footL: [-28, 0, 0], footR: [-28, 0, 0], upperArmL: [0, -70, -26], upperArmR: [0, 70, 26], foreArmL: [0, -30, 0], foreArmR: [0, 30, 0] }, 0.48],
  ['Lunge', { hips: [18, 0, 0], thighL: [-92, 0, 6], calfL: [80, 0, 0], footL: [-6, 0, 0], thighR: [28, 0, -6], calfR: [26, 0, 0], footR: [-20, 0, 0], toeR: [-30, 0, 0], upperArmL: [0, -80, 0], upperArmR: [0, -20, 40], foreArmR: [0, 60, 0] }, 0.66],
];
const ACTS: readonly (readonly [string, Act])[] = [['Raid touch', 'strike'], ['Tackle', 'tackle'], ['Dodge', 'dodge'], ['Leap', 'leap'], ['Struggle', 'struggle'], ['Celebrate', 'celebrate']];

const LIVE: readonly (readonly [string, Act])[] = [['Himself, waiting', 'watch'], ['Himself, ready', 'ready'], ['On guard', 'move'], ['Himself, celebrating', 'celebrate'], ['Himself, beaten', 'dejected']];
export const HANDS = [{ curl: 0.55, spread: 0.04, thumb: 0.3 }, { curl: 0.55, spread: 0.04, thumb: 0.3 }] as const;
export const PLAYER: PlayerView = { id: 0, side: 0, slot: 0, raider: false, human: false, onMat: true, touched: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: Math.PI / 2, act: 'ready', actTime: 1, actSpan: 0, actHit: 0, dirX: 0, dirZ: 1, target: -1, limb: 'handR', tackle: 'ankle', stamina: 1, set: true, aura: 0, awake: false, intent: 0, charge: 0 };

const RAID: RaidView = { tick: 0, time: 0, flow: 1, phase: 'over', raidingSide: 0, breath: 1, meter: 0, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false, tags: 0, chain: 0, struggle: 0, chance: 0, zone: 0, opening: 0, broke: 0, still: false, low: 0, score: [0, 0], players: [] };

/** The game as one man sees it when he waits, gets ready, guards or celebrates. */
export function alone(face: Act, time: number, x: number): { man: PlayerView; raid: RaidView } {
  const guarding = face === 'move', man: PlayerView = { ...PLAYER, act: face, actTime: time, x, intent: guarding ? 1 : 0 };
  const raider: PlayerView = { ...PLAYER, id: 1, side: 1, raider: true, act: 'move', x, z: 2.4, yaw: -Math.PI / 2, onMat: guarding };
  return { man, raid: { ...RAID, phase: guarding ? 'raid' : 'over', time, players: [man, raider] } };
}

const next = new Float64Array(JOINTS * 4), hipsNext = new Float64Array(3), q = new Float64Array(4);
/** The turns and hips of a clip between two of its frames, with the turns someone has added by hand. */
export function moment(c: Clip, frame: number, extra: Float64Array, rot: Float64Array, hips: Float64Array): void {
  const f = Math.floor(frame), u = frame - f;
  c.read(f, rot, hips);
  c.read(Math.min(c.frames - 1, f + 1), next, hipsNext);
  for (let j = 0; j < JOINTS; j++) {
    let d = 0, n = 0;
    for (let k = 0; k < 4; k++) d += rot[j * 4 + k] * next[j * 4 + k];
    for (let k = 0; k < 4; k++) n += (rot[j * 4 + k] = rot[j * 4 + k] * (1 - u) + next[j * 4 + k] * (d < 0 ? -u : u)) ** 2;
    for (let k = 0; k < 4; k++) rot[j * 4 + k] /= Math.sqrt(n);
    if (extra[j * 3] || extra[j * 3 + 1] || extra[j * 3 + 2]) { qexp(q, 0, extra[j * 3] * DEG, extra[j * 3 + 1] * DEG, extra[j * 3 + 2] * DEG); qmul(rot, j * 4, rot, j * 4, q, 0); }
  }
  for (let k = 0; k < 3; k++) hips[k] = hips[k] * (1 - u) + hipsNext[k] * u;
}

export function repertoire(bin: ArrayBuffer, index: Takes, db: MotionDb): Clip[] {
  const wide = 3 + JOINTS * 4;
  return [
    ...LIVE.map(([name, face]): Clip => ({ name, face, frames: 600, live: true, read: () => {} })),
    ...index.clips.map(({ name, frames, at }): Clip => {
      const a = new Int16Array(bin, at, frames * wide), [x, y, z, w] = Array.from(a.subarray(3, 7), (v) => v / 32767);
      const yaw = -Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), c = Math.cos(yaw), s = Math.sin(yaw), ahead = new Float64Array(4);
      qexp(ahead, 0, 0, yaw, 0);
      return { name, frames, face: 'ready', read(f, r, h) { for (let k = 0; k < 3; k++) h[k] = a[f * wide + k] / 4000; for (let k = 0; k < JOINTS * 4; k++) r[k] = a[f * wide + 3 + k] / 32767; qmul(r, 0, ahead, 0, r, 0); [h[0], h[2]] = [h[0] * c + h[2] * s, h[2] * c - h[0] * s]; } };
    }),
    ...STILLS.map(([name, turns, y]): Clip => ({ name, frames: 1, face: 'ready', read(_, r, h) {
      h[0] = 0; h[1] = y; h[2] = 0;
      for (let j = 0; j < JOINTS; j++) for (let k = 0; k < 4; k++) r[j * 4 + k] = k === 3 ? 1 : 0;
      for (const [n, [x, yy, z]] of Object.entries(turns)) {
        const o = J[n as keyof typeof J] * 4;
        qexp(r, o, 0, yy * DEG, 0); qexp(q, 0, x * DEG, 0, 0); qmul(r, o, r, o, q, 0); qexp(q, 0, 0, 0, z * DEG); qmul(r, o, r, o, q, 0);
      }
    } })),
    ...ACTS.flatMap(([name, act]): Clip[] => {
      const c = db.byAct.get(act)?.[0];
      return c ? [{ name, frames: c.n, face: act, read(f, r, h) { const at = c.at + Math.min(c.n - 1, f); for (let k = 0; k < 3; k++) h[k] = db.hips[at * 3 + k]; for (let k = 0; k < JOINTS * 4; k++) r[k] = db.rot[at * JOINTS * 4 + k]; } }] : [];
    }),
  ];
}

