import type { GameEvent } from '../contract.ts';
import { TICK } from './take.ts';
import type { Frame } from './take.ts';
import type { World } from './world.ts';

/** How much is replayed before a jump, so sparks and dust in the air at that moment are there. */
const RUN_UP = 80;
const NONE: readonly GameEvent[] = [];

/** Plays recorded frames at any speed and in either direction. `grow` may add frames when the end is reached. */
export class Reel {
  frames: Frame[] = [];
  at = 0;
  playing = true;
  loop = true;
  speed = 1;
  grow: (() => boolean) | null = null;
  onEnd: (() => void) | null = null;
  private shown = -1;
  private stale = true;
  private fresh = false;
  private readonly heard: GameEvent[] = [];

  get last(): number { return Math.max(0, this.frames.length - 1); }
  get index(): number { return Math.min(this.last, Math.floor(this.at + 1e-6)); }
  get frame(): Frame | undefined { return this.frames[this.index]; }

  load(frames: Frame[], at = 0): void {
    this.frames = frames;
    this.at = Math.min(at, this.last);
    this.shown = -1;
    this.stale = this.fresh = true;
  }

  seek(at: number): void {
    this.at = Math.max(0, Math.min(this.last, at));
    this.stale = true;
  }

  step(by: number): void {
    this.playing = false;
    if (by > 0 && this.index + by > this.last) this.grow?.();
    this.seek(this.index + by);
  }

  /** Forget frames after this one. */
  cut(): void { this.frames.length = this.index + 1; }

  /** Moves on by `real` seconds and shows the result. Returns whether anything changed. */
  tick(world: World, real: number, force: boolean): boolean {
    let dt = 0;
    if (this.playing && this.frames.length) {
      dt = real * this.speed;
      this.at += (dt * world.pace) / TICK;
      while (this.at >= this.last && this.grow?.());
      if (this.at > this.last) {
        if (this.loop && !this.grow) { this.at = this.at - this.last < 2 ? 0 : (this.at % Math.max(1, this.last)); this.shown = -1; this.stale = this.fresh = true; }
        else { this.at = this.last; this.playing = false; this.onEnd?.(); }
      }
    }
    const f = this.frame;
    if (!f) return false;
    const i = this.index, u = this.at - i, next = this.frames[i + 1] ?? null;
    if (this.stale || i < this.shown) this.rewind(world, i);
    this.heard.length = 0;
    for (let k = this.shown + 1; k <= i; k++) this.heard.push(...this.frames[k].events);
    const changed = dt > 0 || this.stale || force;
    if (!changed) return false;
    this.shown = i;
    this.stale = false;
    world.present(f, next, u, this.heard.length ? this.heard : NONE, dt);
    return true;
  }

  /** The stage only runs forwards, so a jump starts again a little earlier and catches up in one go. */
  private rewind(world: World, to: number): void {
    const back = to > this.shown && to - this.shown < RUN_UP && !this.fresh && this.shown >= 0 ? this.shown + 1 : Math.max(0, to - RUN_UP), { stage } = world, sound = world.sound;
    world.sound = null;
    if (back !== this.shown + 1 || this.fresh) {
      stage.update({ ...this.frames[back].view, tick: Infinity }, NONE, [], 0);
      stage.update({ ...this.frames[back].view, tick: -2 }, NONE, [], 0);
    }
    for (let k = back; k < to; k++) world.present(this.frames[k], null, 0, this.frames[k].events, TICK, to - k > 8);
    world.sound = sound;
    this.shown = to - 1;
    this.fresh = false;
  }
}
