import type { GameEvent, Input, Side } from '../contract';
import { DIFFICULTY } from '../sim/abi';
import type { Difficulty, SimModule, SimView } from '../sim/index';
import { ANY, FRAME, HALVES, NO, PROTOCOL, SEAT_SECONDS, WATCH } from './abi';
import { Play } from './play';
import type { PlayStats } from './play';
import { Follow } from './shown';
import { Watch } from './watch';
import { decodeTell, encodeAsk } from './wire';
import type { AskBody, AskKind, Told } from './wire';

export { HALVES, LATE_SECONDS, NAME_LENGTH, SEAT_SECONDS } from './abi';
export type { Follow } from './shown';

export type Refusal = (typeof NO)[number];
export type Minutes = (typeof HALVES)[number];
/** A place in a team, or 'watch' beside the court. */
export type Place = { readonly side: Side; readonly slot: number } | 'watch';

export interface Person {
  readonly id: number;
  readonly name: string;
  readonly place: Place;
  readonly ready: boolean;
  /** False while his connection is lost; his place is kept and a robot plays for him. */
  readonly here: boolean;
  /** He has not touched the controls for a while, so a robot plays for him until he does. */
  readonly away: boolean;
}

export interface Room {
  readonly code: string;
  readonly me: number;
  readonly host: number;
  readonly open: boolean;
  /** Starts by itself soon after the first person is ready. */
  readonly quick: boolean;
  readonly playing: boolean;
  readonly level: Difficulty;
  readonly minutes: Minutes;
  /** Seconds to the start when this arrived, or 0. */
  readonly startsIn: number;
  readonly people: readonly Person[];
}

export interface MatchEnd {
  readonly score: readonly [number, number];
  /** Names the server's record of the match, and what playing it again must end in. */
  readonly record: string;
  readonly hash: number;
}

/** 'lost' is trying to get back; 'out' has nothing to go back to. */
export type Status = 'out' | 'joining' | 'in' | 'lost';
/** Hands a place on to a page that is loaded again. Anybody who has it can take the place, so it is never shown. */
export interface Pass { readonly code: string; readonly token: string }

export interface NetOptions {
  /** Where the server answers, such as wss://host/play. */
  readonly url: string;
  readonly sim: SimModule;
  readonly name: string;
  /** Something in `status`, `room` or `pass` is new. */
  readonly onChange?: () => void;
  readonly onRefused?: (why: Refusal) => void;
  readonly onEnd?: (end: MatchEnd) => void;
  readonly socket?: (url: string) => WebSocket;
}

export interface NetStats extends PlayStats {
  /** Seconds there and back. */
  rtt: number;
  bytesIn: number;
  bytesOut: number;
}

const PING_EVERY = 1000, RETRY = [200, 400, 800, 1500, 3000] as const;
const sideCode = (side: Side | 'watch' | undefined): number => (side === undefined ? ANY : side === 'watch' ? WATCH : side);

export class Online {
  status: Status = 'out';
  room: Room | null = null;
  pass: Pass | null = null;
  readonly follow = new Follow();
  private name: string;
  private readonly url: string;
  private socket: WebSocket | null = null;
  private first: Uint8Array<ArrayBuffer> | null = null;
  private play: Play | null = null;
  private watch: Watch | null = null;
  private pinger: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private mine = -1;
  private lostAt = 0;
  private tries = 0;
  private rtts: number[] = [];
  private readonly counted = { bytesIn: 0, bytesOut: 0 };

  constructor(private readonly options: NetOptions) {
    this.name = options.name;
    this.url = `${options.url}?v=${PROTOCOL}`;
  }

  /** Opens a room and sits down on side 0. An open room can be found by quick play. */
  create(o: { open?: boolean } = {}): void { this.enter('create', { name: this.name, open: o.open ?? false }); }
  /** With a side given, a friend sits on that side or is told it is full. */
  join(code: string, side?: Side | 'watch'): void { this.enter('join', { code, name: this.name, side: sideCode(side) }); }
  quick(side?: Side): void { this.enter('quick', { name: this.name, side: sideCode(side) }); }
  resume(pass: Pass): void { this.pass = pass; this.enter('back', pass); }

  leave(): void {
    if (this.status === 'in') this.ask('leave', {});
    this.close('out');
  }

  sit(side: Side, slot: number): void { this.ask('sit', { side, slot }); }
  stand(): void { this.ask('sit', { side: WATCH, slot: 0 }); }
  ready(on: boolean): void { this.ask('ready', { on }); }
  /** For the host. */
  start(): void { this.ask('start', {}); }
  /** For the host. Whoever is in that place changes with him. */
  place(who: number, place: Place): void { this.ask('place', place === 'watch' ? { who, side: WATCH, slot: 0 } : { who, ...place }); }
  /** For the host. */
  set(o: { level?: Difficulty; minutes?: Minutes; open?: boolean }): void {
    const r = this.room;
    if (r) this.ask('set', { level: DIFFICULTY.indexOf(o.level ?? r.level), minutes: o.minutes ?? r.minutes, open: o.open ?? r.open });
  }

  get me(): Person | null { return this.room?.people.find((p) => p.id === this.room?.me) ?? null; }
  get side(): Side | null { const place = this.me?.place; return place && place !== 'watch' ? place.side : null; }
  /** The man he moves now, or -1 when he is out, waits for his turn or watches. */
  get driving(): number { return this.play?.driving ?? -1; }

  /** What to draw, or null while there is no match to see. The same object every time. */
  get view(): SimView | null { const m = this.match; return m?.ready ? m.view : null; }
  /** What happened during the last `advance`. */
  get events(): readonly GameEvent[] { return this.match?.events ?? []; }
  get stats(): NetStats { return { lead: 0, margin: 0, correction: 0, ...this.play?.stats, rtt: this.rtt, ...this.counted }; }

  /** Once for every picture drawn, with the seconds since the last. Returns the ticks that passed. */
  advance(seconds: number, input: Input): number {
    const m = this.match;
    if (!m) return 0;
    const ticks = m instanceof Play ? m.advance(seconds, input) : m.advance(seconds);
    if (m.ready && this.driving < 0) m.view.me = this.follow.eyes(m.view, this.side);
    return ticks;
  }

  next(): void { this.turn(1); }
  previous(): void { this.turn(-1); }

  private turn(step: 1 | -1): void { const v = this.view; if (v && this.driving < 0) this.follow.next(v, this.side, step); }
  private get match(): Play | Watch | null { return this.play ?? this.watch; }
  private get rtt(): number { return this.rtts.length ? Math.min(...this.rtts) / 1000 : 0.1; }

  private enter<K extends 'create' | 'join' | 'quick' | 'back'>(kind: K, body: AskBody<K>): void {
    this.close('joining');
    this.first = encodeAsk<AskKind>(kind, body as AskBody<AskKind>);
    this.open();
  }

  private open(): void {
    const s = (this.options.socket ?? ((url) => new WebSocket(url)))(this.url);
    this.socket = s;
    s.binaryType = 'arraybuffer';
    s.onopen = () => {
      this.ping();
      if (this.first) this.send(this.first);
      this.pinger = setInterval(() => this.ping(), PING_EVERY);
    };
    s.onmessage = (e: MessageEvent<unknown>) => { if (this.socket === s && e.data instanceof ArrayBuffer) this.hear(new Uint8Array(e.data)); };
    s.onclose = () => { if (this.socket === s) this.dropped(); };
  }

  private send(b: Uint8Array<ArrayBuffer>): void {
    if (this.socket?.readyState !== 1) return;
    this.counted.bytesOut += b.length;
    this.socket.send(b);
  }
  private ask<K extends AskKind>(kind: K, body: AskBody<K>): void { this.send(encodeAsk(kind, body)); }
  private ping(): void { this.ask('ping', { at: Math.round(performance.now()) >>> 0 }); }

  private hear(b: Uint8Array): void {
    this.counted.bytesIn += b.length;
    if (b[0] === FRAME) {
      if (this.side === null) (this.watch ??= new Watch(this.options.sim)).frame(b);
      else (this.play ??= new Play(this.options.sim, (m) => this.send(m))).frame(b, this.rtt);
      return;
    }
    const told = decodeTell(b);
    if (told) this.told(told);
  }

  private told(t: Told): void {
    switch (t.kind) {
      case 'welcome':
        this.pass = { code: t.code, token: t.token };
        this.first = encodeAsk('back', this.pass);
        this.mine = t.me;
        this.status = 'in';
        this.tries = this.lostAt = 0;
        this.clear();
        break;
      case 'room': {
        const { pass } = this, side = this.side;
        if (!pass) return;
        this.room = {
          code: pass.code, me: this.mine, host: t.host, open: t.open, quick: t.quick, playing: t.playing, level: DIFFICULTY[t.level], startsIn: t.starts,
          minutes: HALVES.find((m) => m === t.minutes) ?? HALVES[0],
          people: t.people.map(({ side: s, slot, ...p }) => ({ ...p, place: s === 0 || s === 1 ? { side: s, slot } : 'watch' })),
        };
        if (side !== this.side) this.clear();
        break;
      }
      case 'no': {
        const why = NO[t.why];
        if (this.status !== 'in' || why === 'elsewhere' || why === 'closed') this.close('out');
        this.options.onRefused?.(why);
        break;
      }
      case 'pong': {
        this.rtts.push((Math.round(performance.now()) >>> 0) - t.at);
        if (this.rtts.length > 8) this.rtts.shift();
        return;
      }
      case 'end': this.options.onEnd?.({ score: [t.score0, t.score1], record: t.record, hash: t.hash }); return;
    }
    this.options.onChange?.();
  }

  /** Drops what was seen of a match; the next frame starts it again from the whole. */
  private clear(): void {
    this.play?.dispose();
    this.watch?.dispose();
    this.play = this.watch = null;
  }

  private dropped(): void {
    clearInterval(this.pinger);
    this.socket = null;
    if (!this.pass || (this.status !== 'in' && this.status !== 'lost')) { this.close('out'); this.options.onChange?.(); return; }
    this.lostAt ||= performance.now();
    if (performance.now() - this.lostAt > SEAT_SECONDS * 1000) this.close('out');
    else {
      this.status = 'lost';
      this.retry = setTimeout(() => this.open(), RETRY[Math.min(this.tries++, RETRY.length - 1)]);
    }
    this.options.onChange?.();
  }

  private close(to: 'out' | 'joining'): void {
    clearInterval(this.pinger);
    clearTimeout(this.retry);
    const s = this.socket;
    this.socket = null;
    s?.close();
    this.clear();
    this.status = to;
    this.room = null;
    if (to === 'out') this.pass = null;
    this.lostAt = this.tries = 0;
  }
}
