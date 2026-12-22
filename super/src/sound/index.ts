import type { GameEvent, RaidView } from '../contract.ts';

export type Cue = 'tap' | 'start' | 'again';

export class Sound {
  volume = 1;
  async load(_baseUrl: string): Promise<void> {}
  /** Browsers only allow sound after a touch, so call this from one. */
  wake(): void {}
  sleep(): void {}
  update(_raid: RaidView, _events: readonly GameEvent[], _heartbeat: number, _realDt: number): void {}
  cue(_kind: Cue): void {}
}
