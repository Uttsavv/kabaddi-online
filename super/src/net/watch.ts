import type { GameEvent } from '../contract';
import type { SimModule } from '../sim/index';
import { Picture } from './picture';
import { ghost } from './play';
import { copyHead, shownFrom, turn } from './shown';
import type { Shown } from './shown';

const TICK = 1 / 60;
/** Ticks of frames kept in hand, so that a late one does not show. */
const HAND = 8;
const FAR = 45;

/** A match shown a few seconds late, between the frames the server sends. */
export class Watch {
  private readonly picture = new Picture();
  private readonly waiting: { tick: number; shot: Uint8Array; events: readonly GameEvent[] }[] = [];
  private from;
  private to;
  private started = false;
  private clock = 0;
  readonly view: Shown;
  events: GameEvent[] = [];

  constructor(sim: SimModule) {
    this.from = ghost(sim);
    this.to = ghost(sim);
    this.view = shownFrom(this.to.view);
  }

  get ready(): boolean { return this.started; }

  frame(bytes: Uint8Array): void {
    const frame = this.picture.read(bytes);
    if (frame) this.waiting.push({ ...frame, shot: this.picture.snapshot().slice() });
  }

  advance(seconds: number): number {
    this.events = [];
    const newest = this.waiting.at(-1)?.tick ?? this.to.view.tick;
    if (!this.started) {
      if (this.waiting.length < HAND / 2) return 0;
      this.started = true;
      this.next();
      this.clock = this.to.view.tick;
    }
    // A new match counts from the start again.
    if (newest < this.clock - FAR || newest > this.clock + FAR) {
      while (this.waiting.length > 1) this.next();
      this.clock = newest - HAND;
    }
    const before = this.clock, off = newest - HAND - this.clock;
    this.clock = Math.min(newest, this.clock + seconds / TICK * (1 + Math.max(-0.1, Math.min(0.1, off * 0.02))));
    while (this.waiting.length && this.to.view.tick < this.clock) this.next();
    this.show();
    return Math.max(0, Math.round(this.clock - before));
  }

  dispose(): void {
    this.from.dispose();
    this.to.dispose();
  }

  private next(): void {
    const f = this.waiting.shift();
    if (!f) return;
    [this.from, this.to] = [this.to, this.from];
    this.to.restore(f.shot);
    this.events.push(...f.events);
  }

  private show(): void {
    const a = this.from.view, b = this.to.view, { view } = this, same = a.raidNumber === b.raidNumber && b.tick > a.tick;
    const k = same ? Math.max(0, Math.min(1, (this.clock - a.tick) / (b.tick - a.tick))) : 1;
    copyHead(view, b, b);
    b.players.forEach((q, i) => {
      const p = a.players[i], to = view.players[i];
      Object.assign(to, q);
      if (!same) return;
      to.x = p.x + (q.x - p.x) * k;
      to.y = p.y + (q.y - p.y) * k;
      to.z = p.z + (q.z - p.z) * k;
      to.yaw = p.yaw + turn(q.yaw, p.yaw) * k;
      to.actTime = p.act === q.act && q.actTime > p.actTime ? p.actTime + (q.actTime - p.actTime) * k : q.actTime;
    });
  }
}
