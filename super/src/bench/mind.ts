import { headingOf } from '../contract.ts';
import type { GameEvent, Play, Tackle } from '../contract.ts';
import { PLAY, TACKLE } from '../sim/abi.ts';
import type { Raid, SimModule } from '../sim/index.ts';

export const JOBS = ['shape', 'go', 'gate', 'chase'] as const;
export type Job = (typeof JOBS)[number];
/** What he may give them, in the order the defence counts it. */
export const GIFTS = ['deep', 'side', 'corner', 'back', 'still', 'loiter', 'rush'] as const;
export type Gift = (typeof GIFTS)[number];
export const GIFT_NAMES: Record<Gift, string> = {
  deep: 'Stays deep', side: 'Near a side line', corner: 'Works one corner', back: 'Back turned', still: 'Stands still', loiter: 'Hangs about', rush: 'Walks at a man',
};

export interface Errand { job: Job; x: number; z: number; delay: number; tackle: Tackle }
/** One tick of what the defence is thinking, read from the workbench's own build of the simulation. */
export interface Mind {
  play: Play;
  playTime: number;
  /** Who leads the play and who springs it, by player id, or -1. */
  lead: number;
  mate: number;
  sprung: boolean;
  /** Seconds until they may start something new. */
  rest: number;
  /** He has just reached and missed, as they see it. */
  open: boolean;
  stake: number;
  few: boolean;
  gifts: Record<Gift, readonly [seconds: number, limit: number]>;
  crowding: number;
  feints: number;
  errands: readonly Errand[];
}

interface Exports { memory: WebAssembly.Memory; mind_length(): number; mind_room(): number; mind(session: number, out: number): void }
const HEAD = 28, MAN = 5, AT = 12;

export class Reader {
  private readonly raw: Exports;
  private readonly room: number;
  private readonly length: number;

  constructor(sim: SimModule) {
    this.raw = sim.raw as unknown as Exports;
    this.length = this.raw.mind_length();
    this.room = this.raw.mind_room();
    if (this.length !== HEAD + MAN * 14) throw new Error('lab.wasm is from another version');
  }

  read(raid: Raid): Mind {
    this.raw.mind((raid as unknown as { session: number }).session, this.room);
    const d = new Float32Array(this.raw.memory.buffer, this.room, this.length), turn = headingOf(raid.view);
    return {
      play: PLAY[d[0]], playTime: d[1], lead: d[2], mate: d[3], sprung: d[4] !== 0, rest: d[5], open: d[9] !== 0, stake: d[10], few: d[11] !== 0,
      gifts: Object.fromEntries(GIFTS.map((g, i) => [g, [d[AT + i * 2], d[AT + 1 + i * 2]]])) as unknown as Mind['gifts'], crowding: d[26], feints: d[27],
      errands: Array.from({ length: 14 }, (_, i) => { const o = HEAD + i * MAN; return { job: JOBS[d[o]], x: d[o + 1] * turn, z: d[o + 2] * turn, delay: d[o + 3], tackle: TACKLE[d[o + 4]] }; }),
    };
  }
}

const NEARLY = 0.94, STEP = 0.05;
const spent = ({ gifts }: Mind, g: Gift): boolean => gifts[g][0] + STEP > gifts[g][1] * NEARLY;
const for_ = (m: Mind, g: Gift): string => `${Math.max(m.gifts[g][0], 0.1).toFixed(1)} s`;

/** The reason a play was called, from what they had counted the tick before. The order is the defence's own. */
export function why(play: Play, was: Mind, now: Mind): string {
  switch (play) {
    case 'box': return 'Three or fewer are left, so they wait for him and go together.';
    case 'gate': return now.stake > 0 ? 'He has a point to carry home, so they run across behind him.' : `He stayed deep for ${for_(was, 'deep')}, so the way home is shut.`;
    case 'squeeze': return `He stayed near the side line for ${for_(was, 'side')} and the chain on that side is whole.`;
    case 'bait': return `He faced one corner for ${for_(was, 'corner')}, so the corner shows him a foot.`;
    case 'dash':
      if (now.open) return 'He reached and missed, so the nearest man goes while he is off balance.';
      if (was.feints > 2.35) return 'He has faked too often and they no longer believe him.';
      if (spent(was, 'rush')) return `He walked straight at a man for ${for_(was, 'rush')}.`;
      if (spent(was, 'back')) return `He turned his back on them for ${for_(was, 'back')}.`;
      if (spent(was, 'still')) return `He stood still for ${for_(was, 'still')}.`;
      if (spent(was, 'loiter')) return `He hung about in front of them for ${for_(was, 'loiter')}.`;
      if (was.crowding > 0.3) return 'He stood within reach of a man who had seen enough.';
      return 'A mistake they punished.';
    case 'shape': return was.play === 'shape' ? 'Nothing to punish yet. They hold hands, keep their width and give ground.' : `The ${was.play} is over. They fall back into shape.`;
  }
}
export const called = (events: readonly GameEvent[]): Play | null => { let p: Play | null = null; for (const e of events) if (e.kind === 'play') p = e.play; return p; };
