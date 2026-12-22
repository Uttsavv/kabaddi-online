import { RAID_SECONDS } from '../contract.ts';
import type { GameEvent, PlayerView, RaidView } from '../contract.ts';
import { SHOTS } from './bank.ts';
import type { Loop, Shot } from './bank.ts';
import type { Mixer } from './mixer.ts';

type Kind = GameEvent['kind'];
type EventOf<K extends Kind, T = GameEvent> = T extends { kind: infer L } ? (K extends L ? T : never) : never;
type Handlers = { readonly [K in Kind]?: (e: EventOf<K>, raid: RaidView) => void };

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const ramp = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

type Stem<S> = S extends `${infer B}0` ? B : never;
const takes = (stem: Stem<Shot>): Shot[] => (Object.keys(SHOTS) as Shot[]).filter((n) => new RegExp(`^${stem}\\d$`).test(n));
const STEP = takes('step'), SQUEAK = takes('squeak'), REACH = takes('reach'), SLAP = takes('slap'), GRAB = takes('grab'), CLOTH = takes('cloth'), LAND = takes('land'),
  GRUNT = takes('grunt'), EFFORT = takes('effort'), STRAIN = takes('strain'), OUCH = takes('ouch'), ROAR = ['roar1', 'roar2'] as const satisfies readonly Shot[];
export const WORDS = [0, 1, 2, 3].map((level) => (Object.keys(SHOTS) as Shot[]).filter((n) => n.startsWith(`kabaddi${level}`)));

/** Each layer of the music: the breath at which it starts, the breath at which it is all there, and how loud that is. */
export const LAYERS = { pulse: [0.85, 0.4, 0.6], hands: [0.55, 0.32, 0.6], dhol: [0.36, 0.18, 0.8], peak: [0.24, 0.15, 1.05] } as const satisfies Partial<Record<Loop, readonly [from: number, full: number, level: number]>>;
export const layer = (name: keyof typeof LAYERS, breath: number): number => {
  const [from, full, level] = LAYERS[name];
  return level * ramp(from, full, breath);
};
/** How much faster the music runs at the last breath, and the last seconds that are counted out loud. */
const HURRY = 0.1, COUNTDOWN = 5;
const LAYER_NAMES = Object.keys(LAYERS) as (keyof typeof LAYERS)[];
const ON_FEET = new Set<PlayerView['act']>(['move', 'windup', 'struggle', 'ready']);

interface Feet { stride: number; vx: number; vz: number; rest: number }

export class Score {
  private readonly m: Mixer;
  private readonly feet: Feet[] = Array.from({ length: 14 }, () => ({ stride: 0, vx: 0, vz: 0, rest: 0 }));
  private readonly turn = new Map<readonly Shot[], number>();
  private seed = 1;
  private tick = -1;
  private yaw = 0;
  private excite = 0;
  private nextWord = 0;
  private take = 0;
  private left = Infinity;
  private live = false;
  private strainAt = 0;
  private sinceOhh = 9;

  constructor(mixer: Mixer) {
    this.m = mixer;
  }

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Walks a set of takes so the same one never plays twice running. */
  private one(set: readonly Shot[]): Shot {
    const last = this.turn.get(set) ?? 0, next = set.length < 2 ? 0 : (last + 1 + Math.floor(this.random() * (set.length - 1))) % set.length;
    this.turn.set(set, next);
    return set[next];
  }

  private vary(by = 0.06): number {
    return 1 + (this.random() * 2 - 1) * by;
  }

  private pan(raid: RaidView, x: number, z: number): number {
    const r = hero(raid), dx = x - r.x, dz = z - r.z, far = Math.hypot(dx, dz);
    if (far < 0.05) return 0;
    return ((-Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / far) * clamp(far / 1.6) * 0.8;
  }

  private near(raid: RaidView, x: number, z: number): number {
    const r = hero(raid);
    return 1 / (1 + Math.hypot(x - r.x, z - r.z) * 0.28);
  }

  private cheer(name: Shot, gain: number, add: number, delay = 0.08): void {
    this.m.play(name, 'crowd', gain, this.vary(0.05), 0, delay);
    this.excite = Math.min(1, this.excite + add);
  }

  private ohh(gain: number): void {
    if (this.sinceOhh < 1.5) return;
    this.sinceOhh = 0;
    this.cheer('ohh', gain, 0.2, 0.1);
  }

  private readonly on: Handlers = {
    strike: () => {
      this.m.play(this.one(REACH), 'body', 0.7, this.vary(0.1));
      this.interrupt(0.16);
      this.m.play(this.one(EFFORT), 'voice', 0.45, this.vary());
    },
    feint: () => {
      this.m.play(this.one(REACH), 'body', 0.45, 1.15);
      this.m.play(this.one(SQUEAK), 'body', 0.3, this.vary(0.1));
    },
    tag: (e, raid) => {
      const pan = this.pan(raid, e.x, e.z) * 0.6;
      this.m.play(this.one(SLAP), 'hits', 1, this.vary(0.05), pan);
      this.m.play(this.one(OUCH), 'others', 0.5, this.vary(0.1), pan, 0.04);
      if (home(raid) === raid.players[e.target].side) this.cheer('gasp', 0.7, 0.2);
      else this.cheer(this.one(ROAR), 0.7 + 0.12 * Math.min(3, e.combo), 0.45);
    },
    bonus: () => this.cheer(this.one(ROAR), 0.5, 0.25),
    telegraph: (e, raid) => {
      const d = raid.players[e.actor];
      this.m.play(GRUNT[d.slot % GRUNT.length], 'others', 0.55 + 0.6 * this.near(raid, e.x, e.z), this.vary(0.07), this.pan(raid, e.x, e.z));
      this.m.play(this.one(SQUEAK), 'body', 0.35, 0.9, this.pan(raid, e.x, e.z), 0.05);
    },
    tackleMiss: (e, raid) => {
      this.m.play(this.one(CLOTH), 'body', 0.6, this.vary(), this.pan(raid, e.x, e.z));
      this.ohh(0.7);
    },
    perfect: () => this.ohh(0.9),
    grab: (e, raid) => {
      const pan = this.pan(raid, e.x, e.z) * 0.5;
      this.interrupt(0.3);
      this.m.play(this.one(GRAB), 'hits', 0.9, this.vary(0.05) - 0.04 * (e.holders - 1), pan);
      this.m.play(this.one(STRAIN), 'voice', 0.7, this.vary(), 0, 0.05);
      if (e.holders > 1) this.m.play('pack', 'others', 0.55, this.vary(), pan, 0.08);
      // The house is with the player: a hold on his raider takes its breath away, a hold by his side brings it to its feet.
      if (home(raid) === raid.players[e.actor].side) this.cheer(this.one(ROAR), 0.7, 0.4);
      else this.cheer('gasp', 0.8, 0.3);
    },
    breakFree: () => {
      this.m.play(this.one(CLOTH), 'body', 0.8);
      this.interrupt(0.3);
      this.m.play(this.one(EFFORT), 'voice', 0.8, 0.95);
      this.cheer(this.one(ROAR), 0.8, 0.4);
    },
    dodge: () => {
      this.m.play(this.one(CLOTH), 'body', 0.55, 1.1);
      this.m.play(this.one(SQUEAK), 'body', 0.45, this.vary(0.1));
    },
    leapOver: () => {
      this.m.play(this.one(EFFORT), 'voice', 0.5, 1.05);
      this.ohh(0.8);
    },
    dubki: () => {
      this.m.play(this.one(CLOTH), 'body', 0.8, 0.9);
      this.ohh(0.8);
    },
    play: (e, raid) => {
      // His own side calling the play. When he raids he has to see it instead.
      if (home(raid) === 1 - raid.raidingSide && e.play !== 'shape') this.m.play('pack', 'others', 0.3, this.vary(0.08), this.pan(raid, e.x, e.z));
    },
    land: (e, raid) => {
      const f = clamp(e.force);
      this.m.play(this.one(LAND), 'hits', (0.25 + 0.6 * f) * (0.5 + 0.5 * this.near(raid, e.x, e.z)), this.vary(0.08), this.pan(raid, e.x, e.z));
    },
    raidEnd: (e, raid) => {
      const good = e.side === (home(raid) ?? 0);
      this.m.hush('voice', 0.02);
      this.m.play('whistle', 'desk', 0.4, 1, 0, 0.1);
      if (e.result === 'escape' || e.result === 'empty') this.m.play('relief', 'voice', 0.8, 1, 0, 0.35);
      else this.m.play('gasp', 'voice', 0.9, e.result === 'breathless' ? 0.85 : 1, 0, 0.15);
      if (e.result === 'empty') this.excite *= 0.3;
      else this.cheer(good ? (e.points > 1 ? 'triumph' : this.one(ROAR)) : 'aww', good ? 1.1 + 0.15 * Math.min(4, e.points) : 1.2, good ? 0.6 : 0.1, 0.12);
    },
  };

  /** Cuts the chant for a shout and lets it pick up again. */
  private interrupt(seconds: number): void {
    this.m.hush('voice', 0.012);
    this.nextWord = this.m.ctx.currentTime + seconds;
  }

  update(raid: RaidView, events: readonly GameEvent[], dt: number, yaw: number): void {
    const { m } = this, live = raid.phase === 'raid';
    if (raid.tick < this.tick) {
      this.excite = 0;
      this.live = false;
      m.hush('voice');
    }
    this.tick = raid.tick;
    this.yaw = yaw;
    if (live && !this.live) this.nextWord = m.ctx.currentTime + 0.3;
    this.live = live;
    for (const e of events) (this.on[e.kind] as ((e: GameEvent, raid: RaidView) => void) | undefined)?.(e, raid);

    this.sinceOhh += dt;
    this.excite = Math.max(0, this.excite - dt * 0.22);
    this.music(raid, live);
    this.stands(raid, live);
    this.runners(raid, dt);
    this.voice(raid, live);
  }

  /** Follows the breath and nothing else, and stops dead with the raid. */
  private music(raid: RaidView, live: boolean): void {
    for (const name of LAYER_NAMES) this.m.loop(name, live ? layer(name, raid.breath) : 0, live ? 0.25 : 0.012);
    this.m.hurry(1 + HURRY * ramp(0.4, 0, raid.breath));
    const left = live ? Math.ceil(raid.breath * RAID_SECONDS) : 0;
    if (left && left < this.left && left <= COUNTDOWN) this.m.play('tick', 'desk', 0.5 + 0.12 * (COUNTDOWN - left), 0.8 + 0.05 * (COUNTDOWN - left));
    this.left = left || Infinity;
  }

  private stands(raid: RaidView, live: boolean): void {
    this.m.loop('bed', 0.5 + 0.2 * this.excite, 0.4);
    this.m.loop('heat', 0.6 * ramp(0.2, 1, this.excite + (live ? 0.25 * raid.danger + 0.35 * ramp(0.35, 0.05, raid.breath) : 0)), 0.3);
    this.m.crowd.to(raid.flow < 0.7 && live ? 0.35 : 1, this.m.ctx.currentTime, 0.05);
  }

  private runners(raid: RaidView, dt: number): void {
    const r = hero(raid);
    for (let i = 0; i < raid.players.length; i++) {
      const p = raid.players[i], f = this.feet[i], mine = p === r;
      if (!p.onMat || p.y > 0.12) { f.vx = p.vx; f.vz = p.vz; continue; }
      const speed = Math.hypot(p.vx, p.vz), jolt = Math.hypot(p.vx - f.vx, p.vz - f.vz) / Math.max(dt, 1 / 120);
      f.vx = p.vx;
      f.vz = p.vz;
      f.rest -= dt;
      if (!ON_FEET.has(p.act) || raid.flow < 0.1) continue;
      const loud = mine ? 0.42 : 0.24 * this.near(raid, p.x, p.z) ** 1.6, pan = mine ? 0 : this.pan(raid, p.x, p.z);
      if (jolt > 32 && speed > 2 && f.rest <= 0 && loud > 0.1) {
        f.rest = 0.3 + 0.3 * this.random();
        this.m.play(this.one(SQUEAK), 'body', 0.45 * loud * clamp(jolt / 50, 0.5, 1), this.vary(0.12), pan);
      }
      if (speed < (mine ? 0.8 : 2)) { f.stride = 0.7; continue; }
      f.stride += dt * raid.flow * (1.6 + 0.4 * speed);
      if (f.stride < 1) continue;
      f.stride %= 1;
      if (loud > 0.1) this.m.play(this.one(STEP), 'body', loud * clamp(0.35 + speed / 8), this.vary(0.12), pan);
    }
  }

  /** Word after word on one breath. As it runs out the words come faster and rougher, and some of them fail. */
  private voice(raid: RaidView, live: boolean): void {
    const { m } = this, now = m.ctx.currentTime;
    if (!live) return;
    if (hero(raid).act === 'struggle' && now > this.strainAt) {
      this.strainAt = now + 1.1 + this.random() * 0.7;
      m.play(this.one(STRAIN), 'voice', 0.6, this.vary(0.08));
      this.nextWord = Math.max(this.nextWord, now + 0.45);
    }
    if (now + 0.05 < this.nextWord) return;
    const spent = clamp(1 - raid.breath), level = Math.min(3, Math.floor(spent * 4)), ragged = ramp(0.6, 1, spent);
    const set = WORDS[level], rate = (0.96 + 0.08 * (spent * 4 - level)) * this.vary(0.015 + 0.05 * ragged);
    this.take = (this.take + (this.random() < 0.12 ? 2 : 1)) % set.length;
    const at = Math.max(now, this.nextWord), long = m.play(set[this.take], 'voice', (0.55 + 0.42 * spent) * (1 - 0.4 * ragged * this.random()), rate, 0, at - now);
    const rest = 0.1 * (1 - spent) + (this.random() < 0.3 * ragged ? 0.12 + 0.1 * this.random() : 0);
    this.nextWord = at + long * 0.97 + rest;
  }
}

/** The side of the person at this screen, or null when nobody is. */
const home = (raid: RaidView): 0 | 1 | null => raid.players[raid.me ?? -1]?.side ?? raid.players.find((p) => p.human)?.side ?? null;

function hero(raid: RaidView): PlayerView {
  for (const p of raid.players) if (p.raider) return p;
  return raid.players[0];
}
