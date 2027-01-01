import type { GameEvent, PlayerView, Quality } from '../contract.ts';
import { ROSTER } from '../athlete/roster.ts';
import { Choreographer } from '../motion/index.ts';
import type { Bench, Tab } from './tab.ts';
import { readActors, sideOf, TEAM, TICK } from './take.ts';
import type { Frame } from './take.ts';
import { button, choice, h, Library, section, toggle } from './ui.ts';
import type { View, World } from './world.ts';

export const PLACES: readonly (readonly [id: string, name: string, note: string, view: View])[] = [
  ['raider', 'Raider\'s eye', 'From the midline into the defending half.', [[-1.2, 1.7, 0.4], [4, 0.9, 0], 58]],
  ['desk', 'Commentary desk', 'The whole court from the side.', [[0, 3.6, 10.4], [0, 0.2, 0], 48]],
  ['corner', 'Corner', 'Lines, lobby and boards.', [[-8.4, 2.2, 6.6], [0.5, 0, -0.5], 50]],
  ['lines', 'Lines', 'Baulk and bonus lines close up.', [[2.4, 0.9, 2.3], [4.6, 0, 0.6], 45]],
  ['mat', 'Mat', 'The grain of the mat at shoe height.', [[0.3, 0.16, 1.1], [2.4, 0.02, -0.4], 40]],
  ['stands', 'Stands', 'The crowd and the boards in front of it.', [[0, 1.5, 3], [0, 2.4, -10], 44]],
  ['roof', 'Roof', 'Lamps and rigging.', [[-3, 0.6, 3], [2, 7, -3], 62]],
  ['above', 'From above', 'The court as a plan.', [[0, 11.6, 0.4], [0, 0, 0], 56]],
];

/** The hall by itself or with both teams waiting. */
export class Court implements Tab {
  readonly library = new Library('places', [{ name: 'Stand at', items: PLACES.map(([id, name]) => ({ id, name })) }], () => { this.aimed = false; });
  readonly side: HTMLElement;
  readonly over: HTMLElement;
  private readonly card = h('div', { class: 'plate' });
  private men = true;
  private live = true;
  private aimed = false;
  private troupe: Choreographer | null = null;
  private count = 0;
  private time = 0;
  private readonly said: GameEvent[] = [];

  constructor(bench: Bench) {
    this.library.show('raider');
    const cheer = (e: GameEvent) => () => { this.said.push(e); };
    this.side = h('div', {},
      section('Hall', toggle('Both teams on the mat', true, (v) => { this.men = v; }).el, toggle('Crowd and lights move', true, (v) => { this.live = v; }).el, choice<Quality>('Quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], bench.quality, (q) => bench.setQuality(q)).el),
      section('Crowd', h('div', { class: 'pair' },
        button('Cheer a touch', cheer({ kind: 'tag', actor: 0, target: 10, limb: 'handR', power: 1, combo: 1, x: 3, y: 1, z: 0, dirX: 1, dirZ: 0 })),
        button('Cheer an escape', cheer({ kind: 'raidEnd', result: 'escape', points: 3, side: 0, superRaid: true, superTackle: false }))), h('p', { class: 'note' }, 'The stands stand up and take the colour of the raiding team.')));
    this.over = h('div', { class: 'over' }, this.card);
  }

  about(): string { return PLACES.find(([id]) => id === this.library.current)![1]; }

  enter(world: World): void {
    this.troupe = new Choreographer(world.motion, world.athletes.map((a) => a.skeleton), 5);
    this.aimed = false;
    world.camera.orbit.autoRotate = false;
  }

  tick(world: World, dt: number, moved: boolean): boolean {
    if (!this.aimed) {
      const [, name, note, view] = PLACES.find(([id]) => id === this.library.current)!;
      this.aimed = true;
      const [from, at, fov] = view, wide = Math.max(1, Math.min(1.9, 1.5 / (world.width / world.height)));
      world.camera.orbit.maxDistance = 20;
      world.camera.place([from.map((v, i) => at[i] + (v - at[i]) * (from[1] > 3 ? wide : 1)) as unknown as View[0], at, fov]);
      this.card.replaceChildren(h('strong', {}, name), h('span', {}, note));
      moved = true;
    }
    if (!this.live && !moved && !this.said.length) return false;
    const step = this.live ? dt : 0;
    this.time += step;
    const players = ROSTER.map((_, id): PlayerView => {
      const side = sideOf(id), i = id % TEAM, x = side ? 3.4 + (i % 2) * 0.9 : -3.4 - (i % 2) * 0.9;
      return { id, side, slot: i, raider: id === 0, human: false, onMat: this.men, touched: false, x, y: 0, z: (i - 3) * 1.25, vx: 0, vz: 0, yaw: side ? Math.PI : 0, act: 'ready', actTime: this.time, actSpan: 0, actHit: 0, dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', charge: 0, aura: 0, awake: false, intent: 0, stamina: 1, set: true };
    });
    const view = { tick: this.count++, time: this.time, flow: 1, phase: 'raid' as const, raidingSide: 0 as const, breath: 1, meter: 0, danger: 0, threatX: 0, threatZ: 0, crossedBaulk: false, bonusTaken: false, tags: 0, chain: 0, struggle: 0, chance: 0, zone: 0, opening: 0, broke: 0, still: false, low: 0, score: [0, 0] as const, players };
    const read = readActors(this.troupe!, this.troupe!.update(view, step || TICK / 100), (i) => i), said = this.said.splice(0);
    const frame: Frame = { view, events: said, dt: step, ...read, poses: this.men ? read.poses : read.poses.map(() => null) };
    world.present(frame, null, 0, said, step);
    return true;
  }

  leave(): void { this.troupe = null; }

  key(code: string): boolean {
    if (code === 'ArrowDown') this.library.move(1);
    else if (code === 'ArrowUp') this.library.move(-1);
    else return false;
    return true;
  }
}
