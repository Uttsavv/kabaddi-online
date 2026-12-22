import { COURT, RAID_SECONDS, TICK } from '../contract.ts';
import type { GameEvent, Limb, Play, RaidView, Role, Tackle } from '../contract.ts';
import type { RaidEnd, Tally } from './session.ts';

/** Left and right as the raider sees them, which is the other way round from the defence's own names. */
export const NAMES: Record<Role, string> = {
  cornerL: 'the corner on your right', inL: 'the in on your right', coverL: 'the cover on your right', centre: 'the centre',
  coverR: 'the cover on your left', inR: 'the in on your left', cornerR: 'the corner on your left',
};
const corner = (role: Role): boolean => role === 'cornerL' || role === 'cornerR';
const kind = (role: Role): string => role.replace(/[LR]$/, '');

export const WORDS = {
  corner: 'Corner: the deepest man on each side. He goes for ankles.',
  cover: 'Cover: the man a step up from the corner. He dashes and grabs thighs.',
  in: 'In: the man beside the corner, holding his hand. Together they are a chain.',
  centre: 'Centre: the man in the middle, at the back.',
  baulk: 'Baulk line: the first line in their half. A raid only counts once you cross it.',
  bonus: 'Bonus line: the far line. With six or more men on the mat, a foot over it is worth 1.',
  empty: 'Empty raid: home safe with nothing. Two in a row make the next one do-or-die.',
  doOrDie: 'Do-or-die: after two empty raids in a row you must score, or you are out.',
  superTackle: 'Super tackle: a catch made by three men or fewer. It is worth 2.',
  superRaid: 'Super raid: three points or more in one raid.',
  allOut: 'All out: all seven are out. That is 2 more points, and they all come back.',
  revive: 'Revive: each time they catch you, one of their men comes back.',
  dubki: 'Dubki: ducking under joined hands.',
} as const;
export type Word = keyof typeof WORDS;

interface Grab { role: Role; tackle: Tackle; play: Play; sinceMiss: number; sinceTag: number; stood: number; x: number; side: number; breath: number; running: boolean }

/** What happened in one raid, remembered so that the end of it can be explained. */
export class Story {
  readonly plays: Play[] = [];
  readonly tags: { role: Role; limb: Limb; at: number }[] = [];
  grab: Grab | null = null;
  holders = 0;
  feints = 0;
  misses = 0;
  beaten = 0;
  bonus = false;
  baulk = false;
  dubki = false;
  deepest = 0;
  seconds = 0;
  breath = 1;
  side = 0;
  x = 0;
  private missed = -99;
  private reached: Role | null = null;
  private still = 0;

  constructor(readonly doOrDie: boolean) {}

  /** Whom he last reached for and did not get. */
  get baitedBy(): Role | null { return this.reached; }

  update(v: RaidView, events: readonly GameEvent[], ticks: number): void {
    const r = v.players.find((p) => p.raider);
    if (!r) return;
    if (v.phase === 'raid') {
      const x = Math.abs(r.x) * (r.x * (v.raidingSide ? -1 : 1) > 0 ? 1 : -1);
      this.seconds += ticks * TICK;
      this.breath = v.breath;
      this.x = x;
      this.side = Math.abs(r.z);
      this.deepest = Math.max(this.deepest, x);
      this.still = Math.hypot(r.vx, r.vz) < 0.7 ? this.still + ticks * TICK : 0;
    }
    this.baulk ||= v.crossedBaulk;
    this.bonus ||= v.bonusTaken;
    for (const e of events) switch (e.kind) {
      case 'play': if (this.plays.at(-1) !== e.play) this.plays.push(e.play); break;
      case 'feint': this.feints++; break;
      case 'strike':
        this.missed = this.seconds;
        this.misses++;
        this.reached = e.target >= 0 ? v.players[e.target].role : null;
        break;
      case 'tag': {
        const p = v.players[e.target];
        if (this.missed >= 0) { this.missed = -99; this.misses--; this.reached = null; }
        this.tags.push({ role: p.role, limb: e.limb, at: this.seconds });
        break;
      }
      case 'perfect': case 'tackleMiss': this.beaten++; break;
      case 'dubki': this.dubki = true; break;
      case 'grab': {
        const p = v.players[e.actor];
        this.holders = Math.max(this.holders, e.holders);
        this.grab ??= {
          role: p.role, tackle: e.tackle, play: v.play, sinceMiss: this.seconds - this.missed, sinceTag: this.seconds - (this.tags.at(-1)?.at ?? -99),
          stood: this.still, x: this.x, side: this.side, breath: v.breath, running: r.vx * (v.raidingSide ? -1 : 1) < -1.5,
        };
        break;
      }
      case 'breakFree': this.grab = null; break;
      default:
    }
  }
}

export interface Account {
  title: string;
  why: string;
  tip: string;
  word: Word | null;
}

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'] as const;
const points = (n: number): string => `${n} point${n === 1 ? '' : 's'}`;
const list = (all: readonly string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const GRIP: Record<Tackle, string> = { ankle: 'He took your ankle', thigh: 'He got both arms round your thigh', waist: 'He caught you round the waist', block: 'He stood in your way and held on', dash: 'He ran into you and drove you off your feet' };

function caught(s: Story): Omit<Account, 'title'> {
  const g = s.grab, word = g ? (kind(g.role) as Word) : null;
  if (!g) return { why: 'They held on until the whistle.', tip: 'When they grab you, push for your line and keep pressing {touch}.', word: 'revive' };
  if (s.breath < 0.03) return { why: 'They held you until your breath ran out.', tip: 'Leave earlier. Each man who gets hold of you makes the pull slower.', word };
  const baited = g.play === 'bait' && g.sinceMiss < 1.6;
  if (baited) return { why: s.baitedBy && corner(s.baitedBy) ? 'You reached for the corner\u2019s foot: that was the bait.' : 'You reached while they were waiting for it: that was the bait.', tip: 'Feint at him first: press {touch} just out of reach. The man who jumps in is the one to touch.', word };
  if (g.sinceMiss < 1.2) return { why: `You reached and missed, and he came while you were off balance. ${GRIP[g.tackle]}.`, tip: 'Get closer before you reach. The mark at a man\u2019s feet says you can touch him.', word };
  if (g.play === 'squeeze' || (g.tackle === 'block' && g.side > COURT.halfWidth - 2.6)) return { why: 'You were close to the side line, and the chain swung in and shut you there.', tip: 'Stay nearer the middle, or press {dodge} at their joined hands to duck under.', word: word === 'corner' || word === 'cover' ? word : 'in' };
  if (g.play === 'dash') return { why: 'You drifted to the side line, and he shoved you while you had no room.', tip: 'Keep a few steps of mat on both sides of you.', word };
  if (s.tags.length && g.sinceTag < 2.5) return { why: 'You had your touch, but they shut the way home before you could turn.', tip: 'Before you touch, see where you will run. The man at the edge leaves you a side to go round.', word };
  if (s.tags.length && (g.play === 'gate' || g.running)) return { why: `You had your touch, but it took you ${Math.round(g.sinceTag)} seconds to get away, and they ran across behind you.`, tip: 'Turn for home the moment you touch someone. If the way is shut, go round the end of them.', word };
  if (g.play === 'gate') return { why: 'You went deep, and they closed the way home behind you.', tip: 'Go in on one side and come out on the other, before they get across.', word };
  if (g.play === 'box') return { why: 'Only a few were left, so they stayed close together and all came at once.', tip: 'Against three or fewer, take one touch from the edge and leave.', word: 'superTackle' };
  if (g.breath < 0.2) return { why: 'You were nearly out of breath, and they knew you had to run.', tip: `Start for home with ${Math.round(RAID_SECONDS * 0.3)} seconds left, not later.`, word };
  if (g.stood > 0.8) return { why: `You stood still in front of them. ${GRIP[g.tackle]}.`, tip: 'Keep stepping from side to side. A man who moves is hard to time.', word };
  if (g.running) return { why: 'You turned your back to run, and he came from behind.', tip: 'Watch the mark at a man\u2019s feet. When it lights, press {dodge}.', word };
  return { why: `${GRIP[g.tackle]} before you moved.`, tip: 'The mark at his feet lights just before he goes. Press {dodge} then.', word };
}

/** What happened and why, in plain words, with one thing to try next time. */
export function explain(s: Story, end: RaidEnd, tally: Tally): Account {
  switch (end.result) {
    case 'escape': {
      const touched = s.tags.map((t) => NAMES[t.role]), did: string[] = [];
      if (touched.length) did.push(touched.length > 3 ? `You touched ${COUNT[touched.length]} men` : `You touched ${list(touched)}`);
      if (s.bonus) did.push(did.length ? 'took the bonus' : 'You took the bonus with a foot over the far line');
      const why = did.length ? `${list(did)}, and got home with ${Math.max(1, Math.ceil(s.breath * RAID_SECONDS))} seconds of breath left.` : 'You got over the line.';
      const held = s.grab ? ' They had hold of you when you crossed, so every man holding you is out too.' : '';
      return {
        title: tally.allOut ? `All out! ${points(tally.mine)}` : end.superRaid ? `Super raid! ${points(tally.mine)}` : `Home with ${points(tally.mine)}`,
        why: why + held,
        tip: tally.allOut ? 'All seven are back for the next raid.' : !s.feints ? 'Try a feint: press {touch} just out of reach, and touch the man who falls for it.'
          : s.breath > 0.6 && tally.mine < 2 ? 'You had breath to spare. Wait longer for a man off balance, and there may be a second touch in it.' : 'Whoever you touched stays out until they catch you.',
        word: tally.allOut ? 'allOut' : end.superRaid ? 'superRaid' : s.bonus ? 'bonus' : null,
      };
    }
    case 'empty': return {
      title: 'Home with nothing', why: 'You crossed the baulk line and came back without touching anyone. That is allowed, and nobody is out.',
      tip: s.plays.includes('shape') && s.feints === 0 ? 'Step in and out in front of one man, and feint until he moves.' : 'Get one touch, then run. One is a good raid.', word: 'empty',
    };
    case 'breathless': return {
      title: 'Out of breath', why: s.grab ? 'They held you until the chant broke.' : `The chant broke with ${Math.max(1, Math.round(s.x))} metres still to go.`,
      tip: 'When the drums start, begin to think of home. When they are loud, run.', word: 'revive',
    };
    case 'out': {
      if (s.doOrDie && !s.tags.length && !s.bonus && s.x < 1) return { title: 'Do-or-die, and nothing scored', why: 'After two empty raids this one had to score. Going home with nothing puts you out.', tip: 'In do-or-die, take the bonus or one quick touch. Do not wait for a better one.', word: 'doOrDie' };
      if (!s.baulk && s.x < 1) return { title: 'You turned back too early', why: 'You came home without crossing the baulk line or touching anyone, so you are out.', tip: 'Cross the first line in their half before you turn round.', word: 'baulk' };
      return { title: 'Over the side line', why: s.grab || s.plays.at(-1) === 'dash' ? 'They pushed you over the edge of the mat.' : 'You stepped off the mat, so you are out.', tip: s.tags.length ? 'Run home up the middle when you can.' : 'The strips along the sides are only open once you have touched someone.', word: 'revive' };
    }
    case 'caught': {
      const a = caught(s), by = s.grab ? NAMES[s.grab.role] : null;
      return { title: end.superTackle ? 'Super tackle: 2 to them' : by ? `Caught by ${by}` : 'Caught', ...a, word: end.superTackle ? 'superTackle' : a.word };
    }
  }
}
