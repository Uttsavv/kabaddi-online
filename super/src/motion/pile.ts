import type { RaidView, Tackle } from '../contract.ts';
import type { Actor } from './actor.ts';
import { clamp, damp, lerp, smooth, wrap } from './math.ts';

export type Role = 'ankle' | 'thigh' | 'waist' | 'high';
const CHOICE: Record<Tackle, readonly Role[]> = {
  ankle: ['ankle', 'thigh', 'waist', 'high'], thigh: ['thigh', 'ankle', 'waist', 'high'], waist: ['waist', 'high', 'thigh', 'ankle'], block: ['high', 'waist', 'thigh', 'ankle'], dash: ['waist', 'high', 'thigh', 'ankle'],
};
/** Metres from the raider's hips to a holder's, for a body of 1.8 m. */
export const STAND: Record<Role, number> = { ankle: 0.98, thigh: 0.72, waist: 0.66, high: 0.63 };
/** The same once he is down. */
export const MAT: Record<Role, number> = { ankle: 1.22, thigh: 1.0, waist: 0.66, high: 0.8 };
/** The nearest to dead behind him that a man on his back may lie, as an angle: the legs are taken. */
const FLANK = 1.5;
/** The same while nobody has the legs. */
const TRAIL = 1.0;
/** The furthest from dead behind him that a man lies on his legs. */
const CALVES = 0.78;
/** The furthest round to his front, so his head and reaching arms stay clear. */
const OPEN = 1.6;
/** The same while he still stands. */
const ASIDE = 1.9;
/** The furthest round that the men beside him may push a man once he is down: past it he would be on his head. */
const SHOULDER: Record<Role, number> = { ankle: 1.9, thigh: 1.9, waist: 1.9, high: 1.72 };
/** What is left to hold on a man who is already down, best first. */
const LEGS: readonly Role[] = ['thigh', 'ankle'];
/** The angle from dead behind him past which a man gets to his trunk sooner than round to his legs. */
const AHEAD = 1.5;
/** How fast men still move round a raider who is beaten. */
const STAYS_PUT = 0.25;
const TRUNK: readonly Role[] = ['waist', 'high'];

const men: Actor[] = [];
const want = new Float64Array(8);

/** Gives every holder a grip of his own and a place round the raider, so a pile is a pile and not one body inside another. */
export function arrange(raid: RaidView, actors: readonly Actor[], held: number, dt: number) {
  const r = raid.players[held], n0 = Math.min(raid.players.length, actors.length);
  men.length = 0;
  for (let i = 0; i < n0; i++) {
    const p = raid.players[i], a = actors[i];
    if (p.act !== 'hold') { a.role = null; a.holds = -1; continue; }
    a.holds = held;
    if (men.length < want.length) men.push(a);
  }
  const behind = r.yaw + Math.PI, low = actors[held].low, down = low > 0.1;
  const legged = men.some((m) => m.role === 'ankle' || m.role === 'thigh');
  for (const a of men) {
    const p = raid.players[a.index], from = a.role === null ? Math.atan2(p.z - r.z, p.x - r.x) : a.ring;
    const round = wrap(from - behind), crowded = down && men.some((m) => { const his = wrap(m.ring - behind); return m !== a && (m.role === 'waist' || m.role === 'high') && his * round > 0 && (a.role === null || Math.abs(his) >= Math.abs(round)); });
    if (a.role === null || crowded && (a.role === 'waist' || a.role === 'high')) {
      if (a.role === null) a.ring = from;
      const free = (c: Role) => men.every((m) => m === a || m.role !== c);
      a.role = (down ? crowded ? LEGS : Math.abs(wrap(from - behind)) > AHEAD ? [...TRUNK, ...LEGS] : [...LEGS, ...CHOICE[p.tackle]] : a.diving ? CHOICE.ankle : CHOICE[p.tackle]).find(free) ?? a.role ?? 'thigh';
    }
    const legs = a.role === 'ankle' || a.role === 'thigh', off = wrap(from - behind);
    const side = legs ? clamp(off, -CALVES, CALVES) : (off < 0 ? -1 : 1) * clamp(Math.abs(off), legged ? FLANK : TRAIL, legged ? OPEN : TRAIL);
    const up = clamp(off, -ASIDE, ASIDE);
    want[men.indexOf(a)] = behind + wrap(up + (side - up) * low);
  }
  const n = men.length, room = (n < 2 ? 0 : n === 2 ? 1.9 : n === 3 ? 1.65 : (Math.PI * 1.9) / n) * (1 - (n > 3 ? 0.08 : 0.3) * low);
  for (let k = 0; k < 6; k++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const d = wrap(want[j] - want[i]), short = room - Math.abs(d);
    if (short > 0) { const s = (d >= 0 ? 1 : -1) * short * 0.5; want[i] -= s; want[j] += s; }
  }
  for (let i = 0; i < n; i++) {
    const most = lerp(Math.PI, SHOULDER[men[i].role ?? 'waist'], low);
    want[i] = behind + clamp(wrap(want[i] - behind), -most, most);
    const goes = lerp(10, low > 0.1 ? low < 0.9 ? 1.6 : 0.8 : 1, smooth(raid.players[men[i].index].actTime, 0.25, 0.5)) * (r.act === 'pinned' ? lerp(1, STAYS_PUT, smooth(r.actTime, 0, 0.3)) : 1) * dt;
    men[i].ring += clamp(wrap(want[i] - men[i].ring) * damp(raid.players[men[i].index].actTime < 0.3 ? 0.04 : 0.07, dt), -goes, goes);
  }
}
