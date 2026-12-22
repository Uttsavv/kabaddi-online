import * as THREE from 'three';
import { BONES } from '../contract.ts';
import type { Pose, Quality, Side } from '../contract.ts';
import { HERO, ROSTER } from '../athlete/roster.ts';
import { Choreographer } from '../motion/index.ts';
import { blankMan, blankRaid } from './blank.ts';
import { loadOld, OldPlayer, oldReady } from './old.ts';
import type { Bench, Tab } from './tab.ts';
import { readActors, sideOf, TEAM } from './take.ts';
import type { Frame } from './take.ts';
import { button, choice, h, Library, section, slider, toast, toggle } from './ui.ts';
import type { Control } from './ui.ts';
import type { View, World } from './world.ts';

const HEAD = BONES.findIndex(([n]) => n === 'head') * 3;
/** Turned so the key light falls on the face. */
const YAW = 2.25;
const AHEAD = [Math.cos(YAW), Math.sin(YAW)] as const, ACROSS = [-Math.sin(YAW), Math.cos(YAW)] as const;
const SPOT = [-1.6, 0] as const;

export const CROWDS = [['one', 'One'], ['team', 'Team'], ['all', 'All 14']] as const;
export const SHOTS = [['body', 'Body'], ['face', 'Face'], ['kit', 'Kit'], ['back', 'Back'], ['shoes', 'Shoes']] as const;
/** How a man looks when he is spent, or has just earned something. The same three numbers the game drives. */
export const STATES = [['aura', 'Aura', 0], ['sweat', 'Sweat', 0.25], ['flush', 'Flush', 0]] as const;
export const POSES = [['ready', 'Ready'], ['guard', 'Guard'], ['bench', 'Relaxed'], ['rest', 'T-pose']] as const;
type Of<T extends readonly (readonly [string, string])[]> = T[number][0];

export const playerGroups = [0, 1].map((side) => ({
  name: side === 0 ? 'Orange' : 'Blue',
  items: ROSTER.slice(side * TEAM, side * TEAM + TEAM).map((p, i) => ({ id: String(side * TEAM + i), name: p.full, hint: p.role, badge: String(p.number), tone: side === 0 ? 'home' : 'away' })),
}));

export class Players implements Tab {
  readonly library = new Library('players', playerGroups, (id) => { this.slot = Number(id); if (this.crowd !== 'one') { this.crowd = 'one'; this.crowds.set('one'); } this.stand(); });
  readonly side: HTMLElement;
  readonly over: HTMLElement;
  private readonly card = h('div', { class: 'plate' });
  private readonly pins = [h('b', { class: 'pin' }, 'New'), h('b', { class: 'pin' }, 'Old')];
  private readonly crowds: Control<Of<typeof CROWDS>>;
  private readonly kits: Control<Side>;
  private readonly shots: Control<Of<typeof SHOTS>>;
  private readonly states: readonly Control<number>[];
  private world: World | null = null;
  private slot = HERO;
  private crowd: Of<typeof CROWDS> = 'one';
  private shot: Of<typeof SHOTS> = 'body';
  private readonly state: Record<(typeof STATES)[number][0], number> = { aura: 0, sweat: 0.25, flush: 0 };
  private posture: Of<typeof POSES> = 'ready';
  private kit: Side = 0;
  private swapped = false;
  private turning = true;
  private wire = false;
  private bones = false;
  private versus = false;
  private old: OldPlayer | null = null;
  private troupe: Choreographer | null = null;
  private cast: number[] = [];
  private spots: (readonly [number, number])[] = [];
  private time = 0;
  private count = 0;
  private aimed = false;

  constructor(bench: Bench) {
    this.crowds = choice('Show', CROWDS, 'one', (v) => { this.crowd = v; this.stand(); });
    this.kits = choice<Side>('Kit', [[0, 'Orange'], [1, 'Blue']], 0, (v) => { this.swapped = v !== sideOf(this.slot); this.kit = v; this.stand(false); if (this.versus) void this.compare(false); });
    this.shots = choice('View', SHOTS, 'body', (v) => { this.shot = v; this.aimed = false; if (v !== 'body') { this.turning = false; turn.set(false); } });
    const turn = toggle('Turntable', true, (v) => { this.turning = v; });
    const versus = toggle('Old model beside him', false, (v) => { this.versus = v; void this.compare(); });
    this.states = STATES.map(([id, name, at]) => slider(name, { min: 0, max: 1, step: 0.01 }, at, (v) => { this.state[id] = v; this.wear(); }));
    this.library.show(String(HERO));
    this.side = h('div', {},
      section('Look', this.crowds.el, this.shots.el, this.kits.el, choice('Pose', POSES, 'ready', (v) => { this.posture = v; this.stand(false); }).el, turn.el),
      section('Compare', versus.el, h('p', { class: 'note' }, 'The same player from the game before this one, in the same pose under the same lights.')),
      section('State', ...this.states.map((c) => c.el), h('div', { class: 'pair' }, button('Fresh', () => this.feel([0, 0.12, 0])), button('Spent', () => this.feel([0, 1, 1])), button('Earned it', () => this.feel([1, 0.6, 0.3]))),
        h('p', { class: 'note' }, 'Sweat and flush rise as stamina falls. Aura only comes with a super raid, a super tackle or an all out.')),
      section('Model', choice<Quality>('Quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], bench.quality, (q) => bench.setQuality(q)).el,
        toggle('Wireframe', false, (v) => { this.wire = v; this.world?.wire(v); }).el, toggle('Skeleton', false, (v) => { this.bones = v; }).el));
    this.over = h('div', { class: 'over' }, this.card, ...this.pins);
  }

  private feel(to: readonly number[]): void {
    STATES.forEach(([id], i) => { this.state[id] = to[i]; this.states[i].set(to[i]); });
    this.wear();
  }

  private wear(): void { if (this.world) Object.assign(this.world, { sweat: this.state.sweat, flush: this.state.flush }); }

  about(): string { return this.crowd === 'one' ? `${ROSTER[this.slot].full}, ${this.shot}` : `Line-up: ${this.crowd}`; }

  enter(world: World): void {
    this.world = world;
    this.wear();
    world.wire(this.wire);
    this.old?.dispose();
    this.old = null;
    this.stand();
    if (this.versus) void this.compare();
  }

  leave(): void {
    const w = this.world;
    if (!w) return;
    w.undress();
    w.sweat = w.flush = null;
    w.wire(false);
    w.camera.orbit.autoRotate = false;
    if (this.old) this.old.root.visible = false;
  }

  /** Puts the chosen men on the mat. */
  private stand(aim = true): void {
    const w = this.world;
    if (!w) return;
    const { slot, crowd } = this;
    this.cast = crowd === 'one' ? [slot] : crowd === 'team' ? ROSTER.flatMap((_, i) => (sideOf(i) === sideOf(slot) ? [i] : [])) : ROSTER.map((_, i) => i);
    this.spots = this.cast.map((s, i) => {
      if (crowd === 'one') return SPOT;
      const row = crowd === 'all' ? sideOf(s) : 0, k = (crowd === 'all' ? s % TEAM : i) - 3, x = k * 0.92 + (row ? 0.46 : 0) - (crowd === 'all' ? 0.23 : 0), back = row * 1.1 + Math.abs(k) * -0.06;
      return [SPOT[0] + ACROSS[0] * x - AHEAD[0] * back, SPOT[1] + ACROSS[1] * x - AHEAD[1] * back] as const;
    });
    if (aim) {
      this.kit = this.swapped && crowd === 'one' ? ((1 - sideOf(slot)) as Side) : sideOf(slot);
      this.kits.set(this.kit);
    }
    w.undress();
    if (crowd !== 'all') for (const s of this.cast) w.dress(s, this.kit);
    this.troupe = new Choreographer(w.motion, this.cast.map((s) => w.athletes[s].skeleton), 3 + slot);
    if (aim) this.aimed = false;
    this.describe();
    if (this.versus && aim) void this.compare();
  }

  private describe(): void {
    const { world: w, slot, crowd } = this, p = ROSTER[slot];
    if (!w) return;
    if (crowd !== 'one') { this.card.replaceChildren(h('strong', {}, crowd === 'all' ? 'Both teams' : sideOf(slot) ? 'Blue' : 'Orange'), h('span', {}, `${this.cast.length} players`)); return; }
    const a = w.athletes[slot];
    this.card.replaceChildren(h('strong', {}, h('i', {}, String(p.number)), ` ${p.full}`), h('span', {}, `${p.role}, ${a.skeleton.height.toFixed(2)} m`));
  }

  private async compare(aim = true): Promise<void> {
    this.old?.dispose();
    this.old = null;
    if (aim) this.aimed = false;
    if (!this.versus || this.crowd !== 'one' || !this.world) return;
    try {
      const { slot, world } = this;
      if (!oldReady()) toast('Loading the old model');
      const scene = await loadOld();
      if (!this.versus || slot !== this.slot || world !== this.world) return;
      this.old = new OldPlayer(scene, { ...ROSTER[slot], team: this.kit }, slot, world.athletes[slot].skeleton);
      world.stage.scene.add(this.old.root);
    } catch (e) { toast(`Old model: ${e instanceof Error ? e.message : String(e)}`); }
  }

  private view(head: number, hx: number, hz: number): View {
    const { crowd, shot } = this, wide = (this.world?.width ?? 1) / (this.world?.height ?? 1);
    const at = (d: number, y: number, side = 0, sign = 1): readonly [number, number, number] => [SPOT[0] + AHEAD[0] * d * sign + ACROSS[0] * side, y, SPOT[1] + AHEAD[1] * d * sign + ACROSS[1] * side];
    if (crowd !== 'one') {
      const d = Math.min(11, Math.max(4.6, 7.4 / Math.min(wide, 1.7)) + (crowd === 'all' ? 0.6 : 0));
      return shot === 'face' ? [at(3, head, 0.4), at(0, head - 0.12), 36] : [at(d, 1.35, 0.6), at(0, 0.98), 36];
    }
    const side = this.versus ? 0.45 : 0, more = this.versus ? 1 : 0;
    switch (shot) {
      case 'face': {
        const x = hx - SPOT[0], z = hz - SPOT[1], near = (v: readonly [number, number, number]): readonly [number, number, number] => [v[0] + x, v[1], v[2] + z];
        return [near(at(0.95 + more * 0.55, head + 0.06, 0.16 + side)), near(at(0, head + 0.05, side)), 30];
      }
      case 'kit': return [at(1.7 + more * 0.6, 1.3, 0.3 + side), at(0, 1.1, side), 32];
      case 'back': return [at(3 + more * 0.4, 1.4, -0.5 + side, -1), at(0, 1.02, side), 34];
      case 'shoes': return [at(1.35 + more * 0.4, 0.42, 0.5 + side), at(0, 0.12, side), 36];
      default: return [at(3.1 + more * 0.5, 1.2, 0.5 + side), at(0, 0.93, side), 36];
    }
  }

  private frame(dt: number): Frame {
    const { posture } = this;
    this.time += dt;
    const act = posture === 'guard' ? 'move' : posture === 'rest' ? 'ready' : posture;
    const players = ROSTER.map((_, s) => {
      const i = this.cast.indexOf(s), [x, z] = i < 0 ? [60, 60] : this.spots[i];
      return blankMan(s, { side: i < 0 || this.crowd === 'all' ? sideOf(s) : this.kit, raider: i === 0, onMat: i >= 0, x, z, yaw: YAW, act: i < 0 ? 'bench' : act, actTime: this.time, aura: this.state.aura });
    });
    const view = blankRaid(players, { tick: this.count++, time: this.time, phase: 'over', raidingSide: this.kit });
    const men = this.cast.map((s, i) => ({ ...players[s], id: i })), poses = this.troupe!.update({ ...view, players: men }, dt);
    const read = readActors(this.troupe!, poses, (i) => this.cast[i]);
    if (posture === 'rest') this.cast.forEach((s, i) => { (read.poses as (Pose | null)[])[s] = this.rest(s, this.spots[i]); (read.gaze as (Float32Array | null)[])[s] = null; });
    return { view, events: [], dt, ...read };
  }

  private rest(slot: number, [x, z]: readonly [number, number]): Pose {
    const { rest } = this.world!.athletes[slot].skeleton, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - YAW), v = new THREE.Vector3();
    const rot = new Float32Array(BONES.length * 4), world = new Float32Array(rest.length);
    for (let i = 3; i < rot.length; i += 4) rot[i] = 1;
    q.toArray(rot, 0);
    for (let i = 0; i < rest.length; i += 3) v.fromArray(rest, i).applyQuaternion(q).add(new THREE.Vector3(x, 0, z)).toArray(world, i);
    return { rot, hips: world.slice(0, 3), world };
  }

  tick(world: World, dt: number): boolean {
    if (!this.troupe) return false;
    const f = this.frame(dt), lead = this.cast[0], at = f.poses[lead]!.world, head = at[HEAD + 1];
    if (!this.aimed) { this.aimed = true; world.camera.place(this.view(head, at[HEAD], at[HEAD + 2])); }
    Object.assign(world.camera.orbit, { autoRotate: this.turning, autoRotateSpeed: 2.4 });
    world.present(f, null, 0, f.events, dt);
    const { marks, stage } = world;
    marks.begin(stage.camera);
    if (this.bones) for (const s of this.cast) marks.skeleton(f.poses[s]!);
    marks.end();
    const beside = 0.9;
    if (this.old) {
      this.old.root.visible = this.versus && this.crowd === 'one';
      this.old.pose(f.poses[lead]!, ACROSS[0] * beside, ACROSS[1] * beside);
    }
    this.pins.forEach((pin, i) => {
      const at = this.old && this.crowd === 'one' && this.shot !== 'face'  ? world.project(SPOT[0] + ACROSS[0] * beside * i, head + 0.28, SPOT[1] + ACROSS[1] * beside * i) : null;
      pin.hidden = at === null;
      if (at) pin.style.translate = `${at[0]}px ${at[1]}px`;
    });
    return true;
  }

  key(code: string): boolean {
    if (code === 'ArrowDown' || code === 'ArrowRight') this.library.move(1);
    else if (code === 'ArrowUp' || code === 'ArrowLeft') this.library.move(-1);
    else return false;
    return true;
  }
}
