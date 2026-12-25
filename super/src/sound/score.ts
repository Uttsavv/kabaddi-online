import type { GameEvent, PlayerView, RaidView } from '../contract.ts';
import { COURT } from '../contract.ts';
import { SHOTS } from './bank.ts';
import type { Shot } from './bank.ts';
import type { Mixer } from './mixer.ts';

type Kind = GameEvent['kind'];
type EventOf<K extends Kind, T = GameEvent> = T extends { kind: infer L } ? (K extends L ? T : never) : never;
type Handlers = { readonly [K in Kind]: (e: EventOf<K>, raid: RaidView) => void };

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const ramp = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const near = (now: number, to: number, rate: number, dt: number): number => now + (to - now) * (1 - Math.exp(-rate * dt));

type Stem<S> = S extends `${infer B}0` ? B : never;
const takes = (stem: Stem<Shot>): Shot[] => (Object.keys(SHOTS) as Shot[]).filter((n) => new RegExp(`^${stem}\\d$`).test(n));
const LUNGE = takes('lunge'), SLAP = takes('slap'), GRAB = takes('grab'), CLOTH = takes('cloth'), LAND = takes('land'),
  GRUNT = takes('grunt'), EFFORT = takes('effort'), STRAIN = takes('strain'), ROAR = ['roar1', 'roar2'] as const satisfies readonly Shot[];

const BEAT = 0.4;
/** The share of the breath that is counted down out loud, once a second. */
const LAST = 0.25, COUNTS = 5;
/** Both halves of the thump on `RaidView`'s heartbeat phase. */
const DUB = 0.24;
/** How long the picture of a beaten man holds before he is heard to land. */
const STILL = 14 / 60;
/** The share of the dark by which the last sound has gone. */
const SILENT = 0.5;
/** Metres from home at which a slowed moment is about the line. */
const BRINK = 2;

export class Score {
  private readonly m: Mixer;
  private readonly turn = new Map<readonly Shot[], number>();
  private seed = 1;
  private phase: RaidView['phase'] | '' = '';
  private tick = -1;
  private beat = 0;
  private yaw = 0;
  private hit = 0;
  private dread = 0;
  private excite = 0;
  private song = 0;
  private counted = 0;
  private phantom = 0;
  /** The moment to dodge has been called. */
  private cued = false;
  private slow = false;
  private leading = false;
  private strainAt = 0;
  private sinceEnd = 0;
  private sinceOhh = 9;
  private power = 0;
  /** How far the hall has been silenced, 0 to 1, and whether his heart is silenced with it. */
  private quiet = 0;
  private numb = false;
  private dark = false;
  private landed = false;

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
    return ((-Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / far) * clamp(far / 1.6) * 0.9;
  }

  private near(raid: RaidView, x: number, z: number): number {
    const r = hero(raid);
    return 1 / (1 + Math.hypot(x - r.x, z - r.z) * 0.28);
  }

  private punch(amount: number): void {
    this.hit = Math.max(this.hit, amount);
  }

  private cheer(name: Shot, gain: number, add: number, delay = 0.05): void {
    this.m.play(name, 'crowd', gain, this.vary(0.05), 0, delay);
    this.excite = Math.min(1.2, this.excite + add);
  }

  private ohh(gain: number): void {
    if (this.sinceOhh < 1.2) return;
    this.sinceOhh = 0;
    this.cheer('ohh', gain, 0.15, 0.08);
  }

  readonly on: Handlers = {
    feint: () => { this.m.play(this.one(CLOTH), 'body', 0.6, 1.2); },
    bite: () => {
      this.ohh(0.7);
    },
    strike: (e) => {
      const big = e.power > 0.8;
      this.m.play(this.one(EFFORT), 'voice', big ? 0.95 : 0.6, big ? 0.92 : this.vary());
      if (big) {
        this.m.play('dash', 'hits', 0.7);
        this.punch(0.8);
      } else {
        this.m.play(this.one(LUNGE), 'body', 0.85, this.vary(0.1));
        this.punch(0.6);
      }
    },
    tag: (e, raid) => {
      const pan = this.pan(raid, e.x, e.z) * 0.6, p = clamp(e.power);
      this.landed = true;
      this.punch(1);
      this.dread = 0;
      this.m.play(this.one(SLAP), 'hits', 0.75 + 0.2 * p, this.vary(0.05), pan);
      this.m.play('full', 'desk', 0.16 + 0.03 * Math.min(4, e.combo), 2 ** (Math.min(7, (e.combo - 1) * 2) / 12), pan);
      this.cheer(this.one(ROAR), 0.6 + 0.12 * Math.min(3, e.combo), 0.5, 0.06);
    },
    phantom: () => {
      this.phantom = 0.2;
      this.slow = true;
      this.dread = 0;
      this.m.play('suck', 'hits', 0.85);
      this.m.play('slowed', 'hits', 0.5, 1, 0, 0.3);
      this.m.play('gasp', 'crowd', 0.6, 0.7, 0, 0.1);
      this.excite = Math.min(1.2, this.excite + 0.2);
    },
    zone: (_, raid) => {
      this.excite = 1.2;
      if (raid.opening === 0) { this.m.play('slowed', 'hits', 0.8, 0.66); return; }
      this.m.hush('hits', 0.01);
      this.m.hush('desk', 0.05);
      this.m.play('suck', 'hits', 0.9, 1.3);
    },
    broke: (e, raid) => {
      const pan = this.pan(raid, e.x, e.z) * 0.6;
      this.punch(1);
      this.dread = 0;
      this.m.play('snap', 'hits', 0.8, 0.8);
      this.m.play(this.one(LAND), 'hits', 0.9, 0.9, pan, STILL);
      this.cheer('ohh', 1.3, 0.5, STILL);
      this.sinceOhh = 0;
    },
    telegraph: (e, raid) => {
      const d = raid.players[e.actor], dx = e.x - hero(raid).x, dz = e.z - hero(raid).z, far = Math.hypot(dx, dz) || 1;
      const ahead = (Math.cos(this.yaw) * dx + Math.sin(this.yaw) * dz) / far, unseen = ahead < 0.55 ? 1 : 0;
      this.m.play(GRUNT[d.slot % GRUNT.length], 'others', (0.7 + 0.5 * unseen) * (0.5 + 0.7 * this.near(raid, e.x, e.z)), this.vary(0.07), this.pan(raid, e.x, e.z), 0, true);
    },
    tackleMiss: (e, raid) => {
      this.dread = 0;
      this.m.play('miss', 'body', 0.75, this.vary(), this.pan(raid, e.x, e.z), 0, true);
      this.ohh(0.8);
    },
    grab: (e, raid) => {
      const pan = this.pan(raid, e.x, e.z) * 0.5;
      this.punch(1);
      this.dread = 0;
      this.m.play(this.one(GRAB), 'hits', 0.95, this.vary(0.05) - 0.04 * (e.holders - 1), pan);
      this.m.play(this.one(STRAIN), 'voice', 0.8, this.vary(), 0, 0.05);
      if (e.holders > 1) this.m.play('pack', 'others', 0.7, this.vary(), pan, 0.08);
      this.cheer('gasp', 0.8, 0.25);
    },
    breakFree: () => {
      this.punch(0.7);
      this.m.play('snap', 'hits', 0.8);
      this.m.play(this.one(EFFORT), 'voice', 0.9, 0.95);
      this.cheer(this.one(ROAR), 0.7, 0.4);
    },
    burst: () => {
      this.punch(1);
      this.m.play('burst', 'hits', 0.9);
      this.m.play(this.one(EFFORT), 'voice', 1, 0.85);
      this.cheer(this.one(ROAR), 0.8, 0.5);
    },
    dodge: () => {
      this.dread *= 0.3;
      this.m.play(this.one(LUNGE), 'body', 0.6, 1.25);
    },
    leapOver: () => {
      this.m.play(this.one(LUNGE), 'body', 0.7, 0.8);
      this.m.play(this.one(EFFORT), 'voice', 0.6, 1.05);
      this.ohh(0.7);
    },
    crossedMidline: () => {
      this.m.play('line', 'desk', 0.65);
      this.excite = Math.min(1.2, this.excite + 0.12);
    },
    baulk: () => { this.m.play('baulk', 'desk', 0.55); },
    bonus: () => {
      this.m.play('bonus', 'desk', 0.7);
      this.cheer(this.one(ROAR), 0.45, 0.2);
    },
    stray: () => {
      this.m.play('bonus', 'desk', 0.7);
      this.ohh(0.7);
    },
    awaken: () => {
      this.punch(1);
      this.m.play('surge', 'hits', 0.65);
      this.m.play('roar', 'voice', 1);
      this.cheer(this.one(ROAR), 0.9, 0.7, 0.35);
    },
    land: (e, raid) => {
      const f = clamp(e.force);
      this.punch(0.5 * f);
      this.m.play(this.one(LAND), 'hits', (0.25 + 0.5 * f) * (0.5 + 0.5 * this.near(raid, e.x, e.z)), this.vary(0.08), this.pan(raid, e.x, e.z), 0, true);
    },
    raidEnd: (e, raid) => {
      const human = raid.players.find((p) => p.human), ours = !human || human.side === e.side, good = (e.result === 'escape') === ours;
      this.sinceEnd = 0;
      this.dread = 0;
      this.m.hush('voice', 0.02);
      this.m.play(e.result === 'escape' ? 'burst' : this.one(LAND), 'hits', 0.8);
      this.m.play('whistles', 'desk', 0.5, 1, 0, 0.12);
      if (e.result === 'escape' || e.result === 'empty') this.m.play('relief', 'voice', 0.8, 1, 0, 0.25);
      else this.m.play('gasp', 'voice', 1, e.result === 'breathless' ? 0.85 : 1, 0, 0.1);
      this.m.play(good ? 'win' : 'lose', 'desk', 1.3, 1, 0, 0.3);
      this.cheer(good && e.result !== 'empty' ? 'triumph' : 'aww', 1.9, good ? 0.8 : 0, 0.1);
      this.punch(0.8);
    },
  };

  update(raid: RaidView, events: readonly GameEvent[], heartbeat: number, dt: number, yaw: number): void {
    const { m } = this;
    if (raid.tick < this.tick) this.restart();
    this.tick = raid.tick;
    this.yaw = yaw;
    if (raid.phase !== this.phase) {
      if (raid.phase === 'raid') {
        m.play('whistle', 'desk', 0.42);
      }
      this.phase = raid.phase;
    }
    const r = hero(raid), live = raid.phase === 'raid';
    for (const e of events) (this.on[e.kind] as (e: GameEvent, raid: RaidView) => void)(e, raid);

    this.sinceEnd += dt;
    this.sinceOhh += dt;
    this.hit = Math.max(0, this.hit - dt * 3.6);
    this.excite = Math.max(0, this.excite - dt * (this.excite > 0.7 ? 0.28 : 0.16));
    this.clock(raid, dt);
    this.silence(raid, r, live, dt);
    this.fear(raid, r, live, heartbeat, dt);
    this.tune(raid, r, live, dt);
    this.charge(r, live, dt);
    this.strain(r, live);
  }

  private restart(): void {
    this.dread = this.hit = this.phantom = this.quiet = 0;
    this.numb = this.dark = this.landed = false;
    this.excite = 0.2;
    this.slow = this.leading = false;
    this.phase = '';
    this.sinceEnd = 99;
    this.m.hush('voice');
    this.m.hush('desk', 0.05);
  }

  /** Hit stop is too short to bend a tape; a phantom or a slow finish is not. */
  private clock(raid: RaidView, dt: number): void {
    if (raid.flow < 0.7) this.phantom += dt;
    else if (this.phantom > 0) {
      if (this.slow) this.m.play('snap', 'hits', 0.75);
      this.phantom = 0;
      this.slow = false;
    }
    const slowed = this.phantom > 0.14;
    this.m.tape(slowed ? clamp(0.33 + 0.67 * raid.flow, 0.5, 1) : 1, slowed ? 0.05 : 0.025);
  }

  /** Takes the sound away just before the moment that matters, so that what follows lands. */
  private silence(raid: RaidView, r: PlayerView, live: boolean, dt: number): void {
    const dark = live && raid.opening > 0;
    if (this.dark && !dark && live && raid.zone > 0) {
      this.punch(1);
      this.m.play('drop', 'hits', 1);
      this.m.play('burst', 'hits', 0.7);
      this.cheer(this.one(ROAR), 0.8, 0.5, 0.12);
    }
    this.dark = dark;
    if (!raid.still) this.landed = false;
    const reach = live && raid.still && r.act === 'strike' && !this.landed, line = live && raid.still && !reach && raid.tags > 0 && Math.abs(r.x) < BRINK;
    this.numb = dark || reach;
    const want = dark ? ramp(0, SILENT, 1 - raid.opening) : reach ? 1 : line ? 0.85 : 0;
    this.quiet = dark ? Math.max(this.quiet, want) : want > this.quiet ? near(this.quiet, want, 30, dt) : want;
  }

  private fear(raid: RaidView, r: PlayerView, live: boolean, heartbeat: number, dt: number): void {
    const { m } = this, now = m.ctx.currentTime;
    let looming = 0;
    if (live) for (const p of raid.players) if (p.side !== r.side && p.target === r.id && (p.act === 'windup' || p.act === 'tackle')) {
      const far = Math.hypot(p.x - r.x, p.z - r.z), done = p.act === 'tackle' ? 1 : clamp(p.actTime / (p.actSpan || 0.5));
      looming = Math.max(looming, done ** 0.9 * ramp(5, 2.2, far));
    }
    this.dread = near(this.dread, looming, looming > this.dread ? 14 : 7, dt);
    const clean = live && raid.warning?.clean === true;
    if (clean && !this.cued) m.play('tick', 'desk', 1.1, 1.8);
    this.cued = clean;
    const held = r.act === 'struggle', slow = this.phantom > 0.14 && live, last = live ? ramp(0.35, 0.08, raid.breath) : 0;
    const press = live ? Math.max(ramp(0.32, 0.92, raid.danger) * (1 - last), slow ? 0.75 : 0) : 0, open = 1 - this.dread * (1 - this.hit);
    m.veil.to(Math.max(170, 17000 * (420 / 17000) ** press * (0.16 + 0.84 * open)), now, press > 0.5 || open < 0.7 ? 0.05 : 0.12);
    const loud = 1 - this.quiet;
    m.crowd.to(loud * (1 - 0.5 * press) * (0.05 + 0.95 * open) * (1 - 0.6 * this.hit), now, 0.03);
    m.music.to(loud * (1 - 0.45 * press) * (0.04 + 0.96 * open) * (1 - 0.6 * this.hit) * (held ? 0.8 : 1), now, 0.035);
    m.voice.to((this.dark ? loud : 1) * (1 - 0.55 * this.dread) * (1 - 0.3 * this.hit), now, 0.02);
    m.body.to((this.dark ? loud : 1) * (1 - 0.5 * this.dread), now, 0.03);

    const beating = live ? Math.max(ramp(0.05, 0.7, raid.danger), last, slow ? 0.85 : 0, this.dread) : 0;
    m.heart.to((this.numb ? loud : 1) * 1.15 * beating ** 0.8, now, this.numb ? 0.02 : 0.06);
    if (beating > 0.03) {
      if (heartbeat < this.beat) m.play('lub', 'heart', 1, 0.96 + 0.1 * beating);
      if (heartbeat >= DUB && (this.beat < DUB || this.beat > heartbeat)) m.play('dub', 'heart', 0.72, 0.96 + 0.1 * beating);
    }
    this.beat = heartbeat;
  }

  /** Sparse on the line, building with depth, everything after a touch, and faster and higher as the breath runs out. */
  private tune(raid: RaidView, r: PlayerView, live: boolean, dt: number): void {
    const { m } = this, now = m.ctx.currentTime, speed = this.phantom > 0.14 ? 0.5 : 1;
    const tight = live ? ramp(0.55, 0.05, raid.breath) : 0, pace = 1 + 0.16 * tight;
    this.song += dt * speed * pace;
    m.tempo(pace);
    const deep = clamp((raid.raidingSide === 0 ? r.x : -r.x) / COURT.bonus), after = raid.phase === 'result', rest = !live && !after;
    const lead = live && (raid.tags > 0 || r.awake || raid.bonusTaken), hot = lead ? 1 : 0;
    const count = live && raid.breath < LAST ? Math.ceil((raid.breath / LAST) * COUNTS) : 0;
    if (count && count !== this.counted) m.play('tick', 'desk', 0.55 + 0.5 * tight, 1 + 0.5 * tight);
    this.counted = count;
    const beatIn = lead && !this.leading ? (BEAT - (this.song % BEAT)) / (speed * pace) : 0;
    this.leading = lead;
    m.loop('pulse', rest ? 0.5 : live ? 0.62 - 0.2 * hot + 0.3 * tight : 0.2, 0.3);
    m.loop('drums', live ? (0.55 + 0.2 * tight) * Math.max(hot, tight, ramp(0.12, 0.7, deep)) : 0, live ? 0.12 : 0.2, now + beatIn);
    m.loop('bass', live ? (0.5 + 0.15 * tight) * Math.max(hot, tight, ramp(0.3, 0.9, deep)) : 0, live ? 0.12 : 0.2, now + beatIn);
    m.loop('lead', live ? 0.46 * hot * (r.awake ? 1.2 : 1) : 0, live ? 0.02 : 0.2, now + beatIn);

    const heat = clamp(this.excite + (live ? 0.22 * deep + 0.2 * raid.danger : 0.05));
    m.loop('bed', 0.34 + 0.2 * heat, 0.3);
    m.loop('heat', 0.62 * ramp(0.25, 1, heat), 0.18);
  }

  private charge(r: PlayerView, live: boolean, dt: number): void {
    const c = live && r.act === 'struggle' ? clamp(r.charge) : 0;
    this.power = c > 0 ? Math.max(this.power, c) : near(this.power, 0, 14, dt);
    const hum = r.awake && live && !this.dark ? 0.1 : 0;
    this.m.loop('aura', this.power < 0.02 ? hum : 0.12 + 0.42 * this.power, 0.04);
    this.m.loopRate('aura', this.power < 0.02 ? 1 : 0.55 + 1.15 * this.power ** 1.3);
  }

  private strain(r: PlayerView, live: boolean): void {
    const now = this.m.ctx.currentTime;
    if (!live || r.act !== 'struggle' || now < this.strainAt) return;
    this.strainAt = now + 1.1 + this.random() * 0.7;
    this.m.play(this.one(STRAIN), 'voice', 0.6, this.vary(0.08));
  }
}

function hero(raid: RaidView): PlayerView {
  for (const p of raid.players) if (p.raider) return p;
  return raid.players[0];
}
