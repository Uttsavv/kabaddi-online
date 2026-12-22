import type { SimPlayer, SimView } from '../sim/index';

type Writable<T> = { -readonly [K in keyof T]: T[K] };
export type Shown = Omit<Writable<SimView>, 'score' | 'players'> & { score: [number, number]; players: Writable<SimPlayer>[] };

export const shownFrom = (v: SimView): Shown => ({ ...v, score: [v.score[0], v.score[1]], players: v.players.map((p) => ({ ...p })) });

const { PI } = Math;
export const turn = (to: number, from: number): number => {
  const d = (to - from) % (2 * PI);
  return d > PI ? d - 2 * PI : d < -PI ? d + 2 * PI : d;
};

/** What the server has settled comes from `truth`, what runs on by itself from `now`. */
export function copyHead(to: Shown, truth: SimView, now: SimView): void {
  const { score, players } = to;
  Object.assign(to, truth);
  to.score = score;
  to.players = players;
  score[0] = truth.score[0];
  score[1] = truth.score[1];
  to.tick = now.tick;
  if (now.phase !== truth.phase || now.raidNumber !== truth.raidNumber) return;
  to.time = now.time;
  to.flow = now.flow;
  to.breath = now.breath;
  to.clock = now.clock;
  to.lean = now.lean;
}

/** Whom somebody who only watches looks at, and from which side. */
export class Follow {
  /** Whose view: the side of the man he follows, or always the raider's or the defence's. */
  view: 'auto' | 'raid' | 'defence' = 'auto';
  man = -1;

  /** `side` keeps a player who is out with his own team. */
  next(v: SimView, side: 0 | 1 | null, step: 1 | -1 = 1): void {
    const men = v.players.filter((p) => p.onMat && (side === null || p.side === side)).map((p) => p.id);
    if (!men.length) return;
    const at = men.indexOf(this.man);
    this.man = men[at < 0 ? (step > 0 ? 0 : men.length - 1) : (at + step + men.length) % men.length];
  }

  /** The man the camera stands behind. */
  eyes(v: SimView, side: 0 | 1 | null): number {
    const able = (id: number): boolean => { const p = v.players[id]; return p !== undefined && p.onMat && (side === null || p.side === side); };
    if (!able(this.man)) this.next(v, side);
    const p = v.players[this.man], raids = v.raidingSide;
    const raid = side !== null ? side === raids : this.view === 'auto' ? p === undefined || p.side === raids : this.view === 'raid';
    if (raid) return v.raider;
    if (p && p.side !== raids) return p.id;
    return v.players.find((o) => o.onMat && o.side !== raids && !o.spent)?.id ?? v.raider;
  }
}
