import { ACTS, COURT } from '../contract.ts';
import type { GameEvent } from '../contract.ts';
import { HERO, ROSTER } from '../athlete/roster.ts';
import { EFFECTS } from './effects.ts';
import type { Say } from './effects.ts';
import { ACT_NAMES, MOVES } from './moves.ts';
import type { Move } from './moves.ts';
import { Reel } from './reel.ts';
import type { Tab } from './tab.ts';
import { shoot, sideOf, TEAM } from './take.ts';
import type { Source } from './take.ts';
import { Transport } from './transport.ts';
import { button, choice, h, Library, section, select, toast, toggle } from './ui.ts';
import type { Control, Group } from './ui.ts';
import type { View, World } from './world.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';

export const LENSES = [['game', 'Game'], ['side', 'Side'], ['front', 'Front'], ['back', 'Back'], ['feet', 'Feet'], ['free', 'Free']] as const;
export const RAID_LENSES = [['game', 'Game'], ['top', 'From above'], ['side', 'Side'], ['front', 'Front'], ['back', 'Back'], ['free', 'Free']] as const;
export type Lens = (typeof LENSES)[number][0] | (typeof RAID_LENSES)[number][0];
export const EVENT_NAMES: Record<GameEvent['kind'], string> = {
  feint: 'Feint', dodge: 'Dodge', leapOver: 'Hop', dubki: 'Dubki', crossedMidline: 'Midline', baulk: 'Baulk line', bonus: 'Bonus', strike: 'Reach', tag: 'Touch', perfect: 'Clean beat', telegraph: 'Tackle coming',
  tackleMiss: 'Tackle misses', grab: 'Grabbed', breakFree: 'Breaks free', land: 'Hits the mat', play: 'Play called', raidEnd: 'Raid over', burst: 'Dash', awaken: 'Awakens', stray: 'Steps off',
};
export const eventTone = (k: GameEvent['kind']): string => (k === 'tag' || k === 'bonus' || k === 'raidEnd' ? 'point' : k === 'grab' || k === 'telegraph' ? 'out' : k === 'play' ? 'away' : '');

/** Where to stand to see somebody who faces `yaw` from a named side. */
export function stand(lens: Exclude<Lens, 'game' | 'free'>, x: number, z: number, yaw: number, crowd: number, wide: number, tall: number): View {
  if (lens === 'top') {
    const fov = 60, at = tall < 500 ? 4.4 : 3.2, high = Math.max(6, (COURT.halfWidth + 0.7) * tall / wide) / Math.tan((fov * Math.PI) / 360);
    return [[at - 0.02, high, 0], [at, 0, 0], fov];
  }
  const away = lens === 'feet' ? 1.7 : crowd > 4 ? 6.4 : crowd > 2 ? 4.6 : 3.7, a = yaw + { side: Math.PI / 2, front: 0.12, back: Math.PI - 0.2, feet: Math.PI / 2 - 0.4 }[lens], c = Math.cos(a), s = Math.sin(a);
  return [[x + c * away, lens === 'feet' ? 0.3 : crowd > 4 ? 3.1 : 1.25, z + s * away], [x, lens === 'feet' ? 0.18 : 0.85, z], lens === 'feet' ? 40 : 38];
}

/** Lets a drag take the camera from the game, and a button give it back. */
export class Lensman {
  readonly control: Control<Lens>;
  lens: Lens;
  private world: World | null = null;
  private due = true;
  private readonly grab = (): void => {
    const { camera, stage } = this.world!;
    if (this.lens === 'game') {
      const eye = stage.camera.position, to = stage.director.look;
      camera.place([[eye.x, eye.y, eye.z], [to.x, to.y, to.z], stage.director.fov]);
      camera.hold(to.x, 0, to.z);
      this.rebase = true;
      camera.on = true;
    }
    if (this.lens !== 'free') { this.lens = 'free'; this.control.set('free'); }
  };
  private rebase = false;

  constructor(first: Lens, lenses: readonly (readonly [Lens, string])[] = LENSES) {
    this.lens = first;
    this.control = choice('Camera', lenses, first, (v) => { if (v === 'free') this.grab(); else { this.lens = v; this.due = true; } });
  }

  enter(world: World): void {
    this.world = world;
    this.due = true;
    if (this.lens === 'free') this.lens = 'game';
    this.control.set(this.lens);
    world.camera.orbit.autoRotate = false;
    world.camera.orbit.addEventListener('start', this.grab);
  }

  leave(): void {
    if (!this.world) return;
    this.world.camera.on = true;
    this.world.camera.orbit.removeEventListener('start', this.grab);
  }

  again(): void { if (this.lens !== 'free') this.due = true; }

  /** Call before showing a frame. Returns whether the view jumped. */
  aim(x: number, z: number, yaw: number, crowd: number): boolean {
    const { camera } = this.world!, was = this.due;
    this.due = false;
    if (was) {
      camera.on = this.lens !== 'game';
      if (this.lens !== 'game' && this.lens !== 'free') { camera.place(stand(this.lens, x, z, yaw, crowd, this.world!.width, this.world!.height)); camera.hold(x, 0, z); }
    } else if (this.rebase) { this.rebase = false; camera.hold(x, 0, z); }
    else if (camera.on && this.lens !== 'top') camera.follow(x, 0, z);
    return was;
  }
}

interface Piece {
  id: string;
  title: string;
  note: string;
  scene: (say: Say) => Scene;
  clip?: string | undefined;
  from?: number | undefined;
}
const pieces = {
  moves: ACTS.flatMap((act) => MOVES[act].map((m: Move): Piece => ({ id: m.id, title: m.name, note: m.note, scene: m.scene, clip: m.clip, from: m.from }))),
  effects: EFFECTS.map((e): Piece => ({ id: e.id, title: e.name, note: e.note, scene: e.script })),
};
export const moveGroups: readonly Group[] = ACTS.map((act) => ({ name: ACT_NAMES[act], items: MOVES[act].map(({ id, name }) => ({ id, name })) }));
export const effectGroups: readonly Group[] = [...new Set(EFFECTS.map((e) => e.group))].map((name) => ({ name, items: EFFECTS.filter((e) => e.group === name).map((e) => ({ id: e.id, name: e.name })) }));

/** Short scenes on the real mat: every move, or every effect. */
export class Theatre implements Tab {
  readonly library: Library;
  readonly side: HTMLElement;
  readonly foot: HTMLElement;
  readonly over: HTMLElement;
  private readonly reel = new Reel();
  private readonly transport = new Transport(this.reel);
  private readonly lens: Lensman;
  private readonly card = h('div', { class: 'plate' });
  private readonly clip = h('div', { class: 'source' });
  private readonly defenders: Control<number>;
  private world: World | null = null;
  private piece: Piece;
  private raider = HERO;
  private defender = 9;
  private seed = 1;
  private focus = 0;
  private men = 1;
  private bones = false;
  private told = '';

  constructor(private readonly kind: keyof typeof pieces) {
    const moves = kind === 'moves', all = pieces[kind];
    this.piece = all[0];
    this.library = new Library(kind, moves ? moveGroups : effectGroups, (id) => { this.piece = all.find((p) => p.id === id)!; this.lens.again(); this.run(); });
    this.library.show(this.piece.id);
    this.lens = new Lensman('game');
    this.foot = this.transport.el;
    const names = ROSTER.map((p, i) => [i, `${p.number} ${p.full}`] as const);
    this.defenders = select('Defender', names, this.defender, (v) => { this.defender = v; if (sideOf(v) === sideOf(this.raider)) { this.raider = (this.raider + TEAM) % (TEAM * 2); raiders.set(this.raider); } this.run(); });
    const raiders = select('Raider', names, this.raider, (v) => { this.raider = v; if (sideOf(v) === sideOf(this.defender)) { this.defender = (this.defender + TEAM) % (TEAM * 2); this.defenders.set(this.defender); } this.run(); });
    this.side = h('div', {},
      section(moves ? 'Watch' : 'Trigger', this.lens.control.el, button(moves ? 'Another take' : 'Play again', () => { if (moves) this.seed++; this.run(); }, { kind: 'strong' }), moves && h('p', { class: 'note' }, 'The game picks a different captured clip each time.')),
      section('Who', raiders.el, this.defenders.el),
      moves && section('Source clip', this.clip),
      section('Overlay', toggle('Skeleton', false, (v) => { this.bones = v; this.world && (this.world.camera.moved = true); }).el));
    this.over = h('div', { class: 'over' }, this.card);
  }

  about(): string { return `${this.piece.title}, ${this.transport.el.querySelector('.clock')?.textContent ?? ''}, take ${this.seed}`; }

  enter(world: World): void {
    this.world = world;
    this.lens.enter(world);
    this.run();
  }

  leave(): void { this.lens.leave(); }

  private run(): void {
    const w = this.world, p = this.piece;
    if (!w) return;
    try {
      const trial = p.scene(() => {}), raids = trial.stage.men[trial.focus].raider;
      const cast = raids ? { lead: this.raider, partner: this.defender } : { lead: this.defender, partner: this.raider };
      const take = shoot(w.motion, w.athletes.map((a) => a.skeleton), { scene: p.scene, cast, seed: this.seed, clip: p.clip, from: p.from });
      this.focus = take.focus;
      this.men = trial.stage.men.length;
      this.reel.load(take.frames, take.from);
      this.reel.playing = true;
      this.transport.mark(take.frames.flatMap((f, at) => f.events.map((e) => ({ at, name: EVENT_NAMES[e.kind], tone: eventTone(e.kind) }))));
      this.card.replaceChildren(h('strong', {}, p.title), h('span', {}, p.note));
    } catch (e) { toast(`${p.title}: ${e instanceof Error ? e.message : String(e)}`); }
  }

  private tell(s: Source | null | undefined): void {
    if (this.kind !== 'moves' || !s) return;
    const at = Math.min(s.at, s.length), text = `${s.take}${s.style ? `, ${s.style}` : ''}${s.mirrored ? ', mirrored' : ''}`, key = `${text}${at.toFixed(2)}`;
    if (key === this.told) return;
    this.told = key;
    this.clip.replaceChildren(h('b', {}, s.take), h('span', {}, [s.act === 'loco' ? 'motion library' : ACT_NAMES[s.act as keyof typeof ACT_NAMES] ?? s.act, s.style, s.mirrored ? 'mirrored' : ''].filter(Boolean).join(', ')),
      h('div', { class: 'phase', style: `--at:${(at / s.length) * 100}%;--hit:${s.hit > 0 ? (s.hit / s.length) * 100 : -10}%` }), h('small', {}, `${at.toFixed(2)} of ${s.length.toFixed(2)} s${s.hit > 0 ? `, contact at ${s.hit.toFixed(2)} s` : ''}`));
  }

  tick(world: World, dt: number, moved: boolean): boolean {
    const now = this.reel.frame;
    if (!now) return false;
    const lead = now.view.players[this.focus], jumped = this.lens.aim(lead.x, lead.z, lead.yaw, this.men);
    if (jumped) world.camera.update(0);
    const changed = this.reel.tick(world, dt, moved || jumped), f = this.reel.frame!;
    this.transport.update();
    this.tell(f.sources[this.focus]);
    if (!changed) return false;
    world.marks.begin(world.stage.camera);
    if (this.bones) f.poses.forEach((_, i) => { const p = f.poses[i] && world.pose(i); if (p) world.marks.skeleton(p); });
    world.marks.end();
    return true;
  }

  key(code: string): boolean {
    if (code === 'ArrowDown') this.library.move(1);
    else if (code === 'ArrowUp') this.library.move(-1);
    else return this.transport.key(code);
    return true;
  }
}
