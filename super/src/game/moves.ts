import type { GameEvent, Tackle } from '../contract.ts';
import type { SimView } from '../sim/index.ts';

export const TIERS = ['common', 'skilled', 'rare', 'epic', 'legendary'] as const;
export type Tier = (typeof TIERS)[number];
export const STYLE: Record<Tier, number> = { common: 10, skilled: 25, rare: 60, epic: 120, legendary: 250 };

/** Every move the game knows by name. `seen` counts it in a labelled set of real match highlights, where there is a count. */
export const MOVES = {
  hand: { name: 'Hand touch', tier: 'common', how: 'Reach a man with your hand', seen: 36 },
  cut: { name: 'Sidestep', tier: 'common', how: 'Dodge a tackle that is coming' },
  bonus: { name: 'Bonus', tier: 'common', how: 'A foot over the far line, six or more on the mat', seen: 21 },
  toe: { name: 'Toe touch', tier: 'skilled', how: 'Touch from the edge of your reach' },
  running: { name: 'Running hand touch', tier: 'skilled', how: 'Touch while you run' },
  feint: { name: 'Fake and touch', tier: 'skilled', how: 'Fake first, then touch whoever bites' },
  perfect: { name: 'Perfect sidestep', tier: 'skilled', how: 'Dodge as the ring fills' },
  leap: { name: 'Jump escape', tier: 'skilled', how: 'Dodge a man going for your ankle', seen: 15 },
  dubki: { name: 'Dubki', tier: 'rare', how: 'Dodge at two men holding hands', seen: 9 },
  rush: { name: 'Dash touch', tier: 'rare', how: 'Dash in and touch before he is set' },
  counter: { name: 'Dodge and touch', tier: 'rare', how: 'Perfect dodge, then touch at once' },
  double: { name: 'Double touch', tier: 'rare', how: 'Two touches within two seconds' },
  escape: { name: 'Break free', tier: 'rare', how: 'Pull out of one man\u2019s hold', seen: 13 },
  lastBreath: { name: 'Last breath', tier: 'rare', how: 'Get home in the last two seconds' },
  slip: { name: 'Dash and dodge', tier: 'epic', how: 'Dash at a set man, and dodge as he comes to meet you' },
  frog: { name: 'Perfect jump', tier: 'epic', how: 'Jump an ankle hold as the ring fills', seen: 7 },
  backKick: { name: 'Back kick', tier: 'epic', how: 'Touch a man behind you', seen: 1 },
  dubkiPerfect: { name: 'Perfect dubki', tier: 'epic', how: 'Duck joined hands as the ring fills' },
  reach: { name: 'Hand over the line', tier: 'epic', how: 'Cross the line while they hold you' },
  triple: { name: 'Triple touch', tier: 'epic', how: 'Three touches in a row' },
  lion: { name: 'Lion\u2019s escape', tier: 'legendary', how: 'Pull out of two men or more' },
  untouchable: { name: 'Untouchable', tier: 'legendary', how: 'Three perfect dodges in one raid' },
  superRaid: { name: 'Super raid', tier: 'legendary', how: 'Three points or more in one raid' },
  ankle: { name: 'Ankle hold', tier: 'common', how: 'Tackle as a corner, low', seen: 22 },
  block: { name: 'Block', tier: 'skilled', how: 'Stand in his way as he turns home', seen: 9 },
  waist: { name: 'Waist hold', tier: 'rare', how: 'Tackle from close behind', seen: 7 },
  dash: { name: 'Dash tackle', tier: 'rare', how: 'Tackle him near the side line', seen: 5 },
  thigh: { name: 'Thigh hold', tier: 'rare', how: 'Tackle from the side', seen: 4 },
  chain: { name: 'Chain tackle', tier: 'skilled', how: 'Hold on as a team mate joins' },
  superTackle: { name: 'Super tackle', tier: 'legendary', how: 'Stop him with three men or fewer' },
} as const satisfies Record<string, { readonly name: string; readonly tier: Tier; readonly how: string; readonly seen?: number }>;
export type Move = keyof typeof MOVES;
export const ALL = Object.keys(MOVES) as Move[];
export const tierOf = (m: Move): number => TIERS.indexOf(MOVES[m].tier);

/** Style a raid needs for each letter, best first. */
export const RANKS = [['S+', 1000], ['S', 500], ['A', 220], ['B', 80], ['C', 0]] as const;
export type Rank = (typeof RANKS)[number][0];
export const rankOf = (style: number): Rank => RANKS.find(([, least]) => style >= least)![0];

/** Seconds a run of moves stays alive, how many links go on raising what a move is worth, and seconds in which one move answers another. */
const LINK = 4, LONGEST = 4, ANSWER = 1.6, RUSH = 2.5, DASH = 0.6;
const RUNNING = 3.6, BEHIND = -0.35, LAST = 0.08, SWIFT = 3;
const HOLD: Record<Tackle, Move> = { ankle: 'ankle', thigh: 'thigh', waist: 'waist', block: 'block', dash: 'dash' };

export interface Found { readonly move: Move; readonly chain: number }

/** Names what the player does in one raid, keeps the run of moves going and adds up its style. */
export class Run {
  readonly found: Found[] = [];
  style = 0;
  chain = 0;
  /** 0 to 1, how much of the run's time is left. */
  life = 0;
  private clock = 0;
  private readonly at = { feint: -9, perfect: -9, dodge: -9, burst: -9 };
  private readonly tags: number[] = [];
  private readonly out = new Set<number>();
  private dodging: Move = 'cut';
  private perfects = 0;
  private held = false;

  get rank(): Rank { return rankOf(this.style); }
  /** The rarest thing he did. */
  get best(): Move | null { return this.found.reduce<Move | null>((b, f) => (b && tierOf(b) >= tierOf(f.move) ? b : f.move), null); }
  get heat(): number { return this.life > 0 ? Math.min(1, Math.max(0, this.chain - 1) / 4) : 0; }

  /** Returns the moves found in these events. The list is new only when it is not empty. */
  update(v: SimView, events: readonly GameEvent[], dt: number): readonly Found[] {
    this.clock += dt * v.flow;
    this.life = Math.max(0, this.life - (dt * v.flow) / LINK);
    if (!this.life) this.chain = 0;
    const from = this.found.length, me = v.players[v.me >= 0 ? v.me : v.raider]!;
    for (const e of events) if (me.side === v.raidingSide) this.raiding(v, e); else this.guarding(v, e, me.id);
    this.held = v.players[v.raider]!.act === 'struggle';
    return from === this.found.length ? NOTHING : this.found.slice(from);
  }

  private raiding(v: SimView, e: GameEvent): void {
    const { at, clock } = this, r = v.players[v.raider]!;
    switch (e.kind) {
      case 'feint': at.feint = clock; break;
      case 'burst': at.burst = clock; break;
      case 'dodge': case 'leapOver': case 'dubki':
        at.dodge = clock;
        this.dodging = e.kind === 'dodge' ? 'cut' : e.kind === 'leapOver' ? 'leap' : 'dubki';
        break;
      case 'perfect':
        at.perfect = clock;
        at.dodge = -9;
        this.add(clock - at.burst < DASH ? 'slip' : this.dodging === 'cut' ? 'perfect' : this.dodging === 'leap' ? 'frog' : 'dubkiPerfect');
        if (++this.perfects === SWIFT) this.add('untouchable');
        break;
      case 'tackleMiss': if (clock - at.dodge < ANSWER) { at.dodge = -9; this.add(this.dodging); } break;
      case 'tag': {
        // A man already diving can be touched again before he is done; he only goes out once.
        if (this.out.has(e.target)) break;
        this.out.add(e.target);
        const behind = Math.cos(r.yaw) * e.dirX + Math.sin(r.yaw) * e.dirZ < BEHIND, foot = e.limb.startsWith('foot');
        this.tags.push(clock);
        const last = this.tags.at(-2) ?? -9, before = this.tags.at(-3) ?? -9;
        this.add(clock - before < RUSH * 1.6 ? 'triple' : clock - last < RUSH ? 'double' : clock - at.perfect < ANSWER ? 'counter' : foot && behind ? 'backKick'
          : clock - at.burst < DASH ? 'rush' : clock - at.feint < ANSWER ? 'feint' : Math.hypot(r.vx, r.vz) > RUNNING ? 'running' : foot ? 'toe' : 'hand');
        break;
      }
      case 'bonus': this.add('bonus'); break;
      case 'breakFree': this.add(e.holders > 1 ? 'lion' : 'escape'); break;
      case 'raidEnd':
        if (e.result !== 'escape') break;
        if (this.held) this.add('reach');
        if (v.breath < LAST) this.add('lastBreath');
        if (e.superRaid) this.add('superRaid');
        break;
      default:
    }
  }

  private guarding(v: SimView, e: GameEvent, me: number): void {
    if (e.kind === 'grab') {
      if (e.actor === me) this.add(HOLD[e.tackle]);
      else if (e.holders > 1 && v.players[me]!.act === 'hold') this.add('chain');
    } else if (e.kind === 'raidEnd' && e.superTackle) this.add('superTackle');
  }

  /** A move done again in the same raid is worth half, so variety pays. */
  private add(move: Move): void {
    const again = this.found.some((f) => f.move === move);
    this.chain++;
    this.life = 1;
    this.style += Math.round(STYLE[MOVES[move].tier] * (again ? 0.5 : 1) * (1 + 0.25 * Math.min(LONGEST, this.chain - 1)));
    this.found.push({ move, chain: this.chain });
  }
}
const NOTHING: readonly Found[] = [];
