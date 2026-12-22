import type { Quality } from '../contract.ts';
import type { Sound } from '../sound/index.ts';
import type { Library } from './ui.ts';
import type { World } from './world.ts';

/** What the frame around the tabs offers them. */
export interface Bench {
  readonly world: World | null;
  readonly quality: Quality;
  setQuality(q: Quality): void;
  /** What a note written now is about. */
  about(): string;
  play(on: boolean): void;
  /** Whether the game's sound follows what is shown. */
  sound(on: boolean): Promise<void>;
  readonly sounding: boolean;
  /** The sound engine, loaded and woken. Call it from a tap. */
  audio(): Promise<Sound | null>;
}

export interface Tab {
  readonly library?: Library;
  readonly side?: HTMLElement;
  readonly foot?: HTMLElement;
  readonly over?: HTMLElement;
  /** Fills the window instead of the 3D view. */
  readonly page?: HTMLElement;
  /** Called when the tab opens, and again whenever the 3D world is rebuilt. */
  enter?(world: World): void;
  leave?(): void;
  /** Returns whether the picture changed. */
  tick?(world: World, dt: number, moved: boolean): boolean;
  key?(code: string): boolean;
  about?(): string;
}
