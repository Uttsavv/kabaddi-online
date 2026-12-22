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
const STEP = takes('step'), SQUEAK = takes('squeak'), LUNGE = takes('lunge'), SLAP = takes('slap'), GRAB = takes('grab'), CLOTH = takes('cloth'), LAND = takes('land'),
  GRUNT = takes('grunt'), EFFORT = takes('effort'), STRAIN = takes('strain'), OUCH = takes('ouch'), ROAR = ['roar1', 'roar2'] as const satisfies readonly Shot[];
export const WORDS = [0, 1, 2, 3].map((level) => (Object.keys(SHOTS) as Shot[]).filter((n) => n.startsWith(`kabaddi${level}`)));

const BEAT = 0.4;
/** Both halves of the thump on `RaidView`'s heartbeat phase. */
const DUB = 0.24;
const RUNNING = new Set(['move', 'charge', 'windup', 'struggle', 'ready']);

interface Feet { stride: number; vx: number; vz: number; rest: number }

export class Score {
  private readonly m: Mixer;
  private readonly feet: Feet[] = Array.from({ length: 14 }, () => ({ stride: 0, vx: 0, vz: 0, rest: 0 }));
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
  private nextWord = 0;
  private take = 0;
  private chanting = false;
  private phantom = 0;
  private slow = false;
  private leading = false;
  private strainAt = 0;
  private sinceEnd = 0;
  private sinceOhh = 9;
  private power = 0;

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
    chargeStart: () => {
      this.m.play('suck', 'body', 0.3, 0.8);
      this.m.play(this.one(CLOTH), 'body', 0.35);
    },
    chargeFull: () => {
      this.m.play('full', 'hits', 0.7);
      this.punch(0.35);
    },
    strike: (e) => {
      const big = e.power > 0.8;
      this.interrupt(big ? 0.34 : 0.2);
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
      this.punch(1);
      this.dread = 0;
      this.m.play(this.one(SLAP), 'hits', 1.05 + 0.3 * p, this.vary(0.05), pan);
      this.m.play('drop', 'hits', 0.35 + 0.3 * p, 1.1 - 0.15 * p, 0);
      if (p > 0.45) this.m.play(this.one(GRAB), 'hits', 0.6 * p, 1.15, pan);
      this.m.play('full', 'desk', 0.16 + 0.03 * Math.min(4, e.combo), 2 ** (Math.min(7, (e.combo - 1) * 2) / 12), pan);
      this.m.play(this.one(OUCH), 'others', 0.55, this.vary(0.1), pan, 0.03, true);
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
    telegraph: (e, raid) => {
      const d = raid.players[e.actor], dx = e.x - hero(raid).x, dz = e.z - hero(raid).z, far = Math.hypot(dx, dz) || 1;
      const ahead = (Math.cos(this.yaw) * dx + Math.sin(this.yaw) * dz) / far, unseen = ahead < 0.55 ? 1 : 0;
      this.m.play(GRUNT[d.slot % GRUNT.length], 'others', (0.7 + 0.5 * unseen) * (0.5 + 0.7 * this.near(raid, e.x, e.z)), this.vary(0.07), this.pan(raid, e.x, e.z), 0, true);
      this.m.play(this.one(SQUEAK), 'body', 0.3 + 0.2 * unseen, 0.9, this.pan(raid, e.x, e.z), 0.05, true);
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
      this.interrupt(0.3);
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
      this.interrupt(0.5);
      this.m.play('burst', 'hits', 0.9);
      this.m.play(this.one(EFFORT), 'voice', 1, 0.85);
      this.cheer(this.one(ROAR), 0.8, 0.5);
    },
    dodge: () => {
      this.dread *= 0.3;
      this.m.play(this.one(LUNGE), 'body', 0.6, 1.25);
      this.m.play(this.one(SQUEAK), 'body', 0.35, this.vary(0.1));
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
    awaken: () => {
      this.punch(1);
      this.interrupt(1.1);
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
      this.chanting = false;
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

  /** Cuts the chant for a shout and lets it pick up again. */
  private interrupt(seconds: number): void {
    this.m.hush('voice', 0.012);
    this.nextWord = this.m.ctx.currentTime + seconds;
  }

  update(raid: RaidView, events: readonly GameEvent[], heartbeat: number, dt: number, yaw: number): void {
    const { m } = this;
    if (raid.tick < this.tick) this.restart();
    this.tick = raid.tick;
    this.yaw = yaw;
    if (raid.phase !== this.phase) {
      if (raid.phase === 'raid') {
        m.play('whistle', 'desk', 0.42);
        this.chanting = true;
        this.nextWord = m.ctx.currentTime + 0.55;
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
    this.fear(raid, r, live, heartbeat, dt);
    this.tune(raid, r, live, dt);
    this.runners(raid, r, dt);
    this.charge(r, live, dt);
    this.voice(raid, r, live);
  }

  private restart(): void {
    this.dread = this.hit = this.phantom = 0;
    this.excite = 0.2;
    this.slow = this.leading = this.chanting = false;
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

  private fear(raid: RaidView, r: PlayerView, live: boolean, heartbeat: number, dt: number): void {
    const { m } = this, now = m.ctx.currentTime;
    let looming = 0;
    if (live) for (const p of raid.players) if (p.side !== r.side && p.target === r.id && (p.act === 'windup' || p.act === 'tackle')) {
      const far = Math.hypot(p.x - r.x, p.z - r.z), done = p.act === 'tackle' ? 1 : clamp(p.actTime / (p.actSpan || 0.5));
      looming = Math.max(looming, done ** 0.9 * ramp(5, 2.2, far));
    }
    this.dread = near(this.dread, looming, looming > this.dread ? 14 : 7, dt);
    const held = r.act === 'struggle', slow = this.phantom > 0.14 && live, last = live ? ramp(0.35, 0.08, raid.breath) : 0;
    const press = live ? Math.max(ramp(0.32, 0.92, raid.danger), last * 0.8, slow ? 0.75 : 0) : 0, open = 1 - this.dread * (1 - this.hit);
    m.veil.to(Math.max(170, 17000 * (420 / 17000) ** press * (0.16 + 0.84 * open)), now, press > 0.5 || open < 0.7 ? 0.05 : 0.12);
    m.crowd.to((1 - 0.5 * press) * (0.05 + 0.95 * open) * (1 - 0.6 * this.hit), now, 0.03);
    m.music.to((1 - 0.45 * press) * (0.04 + 0.96 * open) * (1 - 0.6 * this.hit) * (held ? 0.8 : 1), now, 0.035);
    m.voice.to((1 - 0.55 * this.dread) * (1 - 0.3 * this.hit), now, 0.02);
    m.body.to(1 - 0.5 * this.dread, now, 0.03);

    const beating = live ? Math.max(ramp(0.05, 0.7, raid.danger), last, slow ? 0.85 : 0, this.dread) : 0;
    m.heart.to(1.15 * beating ** 0.8, now, 0.06);
    if (beating > 0.03) {
      if (heartbeat < this.beat) m.play('lub', 'heart', 1, 0.96 + 0.1 * beating);
      if (heartbeat >= DUB && (this.beat < DUB || this.beat > heartbeat)) m.play('dub', 'heart', 0.72, 0.96 + 0.1 * beating);
    }
    this.beat = heartbeat;
  }

  /** Sparse on the line, building with depth, everything after a touch and on the run home. */
  private tune(raid: RaidView, r: PlayerView, live: boolean, dt: number): void {
    const { m } = this, now = m.ctx.currentTime, speed = this.phantom > 0.14 ? 0.5 : 1;
    this.song += dt * speed;
    const deep = clamp((raid.raidingSide === 0 ? r.x : -r.x) / COURT.bonus), after = raid.phase === 'result', rest = !live && !after;
    const lead = live && (raid.tags > 0 || r.awake || raid.bonusTaken), hot = lead ? 1 : 0;
    const beatIn = lead && !this.leading ? (BEAT - (this.song % BEAT)) / speed : 0;
    this.leading = lead;
    m.loop('pulse', rest ? 0.5 : live ? 0.62 - 0.2 * hot : 0.2, 0.3);
    m.loop('drums', live ? 0.55 * Math.max(hot, ramp(0.12, 0.7, deep)) : 0, live ? 0.12 : 0.2, now + beatIn);
    m.loop('bass', live ? 0.5 * Math.max(hot, ramp(0.3, 0.9, deep)) : 0, live ? 0.12 : 0.2, now + beatIn);
    m.loop('lead', live ? 0.46 * hot * (r.awake ? 1.2 : 1) : 0, live ? 0.02 : 0.2, now + beatIn);

    const heat = clamp(this.excite + (live ? 0.22 * deep + 0.2 * raid.danger : 0.05));
    m.loop('bed', 0.34 + 0.2 * heat, 0.3);
    m.loop('heat', 0.62 * ramp(0.25, 1, heat), 0.18);
    m.loop('chant', live && !hot && raid.danger < 0.6 ? 0.34 * ramp(0.2, 0.7, deep) : hot && raid.danger < 0.5 ? 0.3 : after ? 0 : 0, 0.5);
  }

  /** Every footfall comes from ground speed, and the feet you cannot see are the ones you hear best. */
  private runners(raid: RaidView, r: PlayerView, dt: number): void {
    const threat = Math.hypot(raid.threatX, raid.threatZ), step = dt * (this.phantom > 0.14 ? raid.flow : 1);
    for (let i = 0; i < raid.players.length; i++) {
      const p = raid.players[i], f = this.feet[i], mine = p === r;
      if (!p.onMat || p.y > 0.12) { f.vx = p.vx; f.vz = p.vz; continue; }
      const speed = Math.hypot(p.vx, p.vz), jolt = Math.hypot(p.vx - f.vx, p.vz - f.vz) / Math.max(dt, 1 / 120);
      f.vx = p.vx;
      f.vz = p.vz;
      f.rest -= dt;
      if (!RUNNING.has(p.act) || raid.flow < 0.1) continue;
      const dx = p.x - r.x, dz = p.z - r.z, far = Math.hypot(dx, dz);
      const creep = !mine && threat > 0.01 && far > 0.1 ? ramp(0.8, 1, (dx * raid.threatX + dz * raid.threatZ) / (far * threat)) : 0;
      const loud = mine ? 0.62 : (0.5 + 0.8 * creep) * this.near(raid, p.x, p.z) ** 1.6;
      if (jolt > 26 && speed > 1.6 && f.rest <= 0 && loud > 0.16) {
        f.rest = 0.24 + 0.2 * this.random();
        this.m.play(this.one(SQUEAK), 'body', 0.34 * loud * clamp(jolt / 60, 0.5, 1), this.vary(0.12), mine ? 0 : this.pan(raid, p.x, p.z), 0, true);
      }
      if (speed < 0.5) { f.stride = 0.7; continue; }
      f.stride += step * (1.9 + 0.42 * speed);
      if (f.stride < 1) continue;
      f.stride %= 1;
      if (loud > 0.12) this.m.play(this.one(STEP), 'body', loud * clamp(0.35 + speed / 7), this.vary(0.12), mine ? 0 : this.pan(raid, p.x, p.z), 0, true);
    }
  }

  private charge(r: PlayerView, live: boolean, dt: number): void {
    const c = live && (r.act === 'charge' || r.act === 'struggle') ? clamp(r.charge) : 0;
    this.power = c > 0 ? Math.max(this.power, c) : near(this.power, 0, 14, dt);
    const hum = r.awake && live ? 0.1 : 0;
    this.m.loop('aura', this.power < 0.02 ? hum : 0.12 + 0.42 * this.power, 0.04);
    this.m.loopRate('aura', this.power < 0.02 ? 1 : 0.55 + 1.15 * this.power ** 1.3);
  }

  /** Word after word on one breath: faster, tighter and higher as air runs out and the pack closes. */
  private voice(raid: RaidView, r: PlayerView, live: boolean): void {
    const { m } = this, now = m.ctx.currentTime;
    if (!live || !this.chanting) return;
    if (r.act === 'struggle' && now > this.strainAt) {
      this.strainAt = now + 1.1 + this.random() * 0.7;
      m.play(this.one(STRAIN), 'voice', 0.6, this.vary(0.08));
      this.nextWord = Math.max(this.nextWord, now + 0.45);
    }
    if (now + 0.05 < this.nextWord) return;
    const stress = clamp(0.95 * (1 - raid.breath) ** 1.2 + 0.5 * raid.danger + (r.act === 'struggle' ? 0.25 : 0) + (r.awake ? 0.1 : 0)), level = Math.min(3, Math.floor(stress * 4));
    const set = WORDS[level], rate = (0.97 + 0.1 * (stress * 4 - level)) * this.vary(0.015);
    this.take = (this.take + (this.random() < 0.12 ? 2 : 1)) % set.length;
    const at = Math.max(now, this.nextWord), long = m.play(set[this.take], 'voice', 0.72 + 0.2 * stress, rate, 0, at - now, true);
    this.nextWord = at + long * (0.98 - 0.03 * stress);
  }
}

function hero(raid: RaidView): PlayerView {
  for (const p of raid.players) if (p.raider) return p;
  return raid.players[0];
}
