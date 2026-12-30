import { BONES, BONE_COUNT } from '../contract.ts';
import type { GameEvent, Limb, PlayerView, Pose, RaidView, Side, Skeleton } from '../contract.ts';
import { Choreographer } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';
import type { Say } from './effects.ts';

export const TEAM = 7;
export const TICK = 1 / 60;
const FPS = 30;
const HAND = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Limb, number>;

export interface Source {
  take: string;
  act: string;
  style: string;
  mirrored: boolean;
  /** Seconds into the clip, its length and the moment of contact. */
  at: number;
  length: number;
  hit: number;
}
/** Everything needed to show one moment again. */
export interface Frame {
  view: RaidView;
  events: readonly GameEvent[];
  /** By athlete; null for a man who is not in the scene. */
  poses: readonly (Pose | null)[];
  gaze: readonly (Float32Array | null)[];
  sources: readonly (Source | null)[];
  /** Dilated seconds since the frame before. */
  dt: number;
}

export const sideOf = (slot: number): Side => (slot < TEAM ? 0 : 1);

export function readActors(troupe: Choreographer, poses: readonly Pose[], slotOf: (man: number) => number): Pick<Frame, 'poses' | 'gaze' | 'sources'> {
  const full = { poses: Array<Pose | null>(TEAM * 2).fill(null), gaze: Array<Float32Array | null>(TEAM * 2).fill(null), sources: Array<Source | null>(TEAM * 2).fill(null) };
  troupe.actors.forEach((a, man) => {
    const slot = slotOf(man), p = poses[man], c = a.clip;
    full.poses[slot] = { rot: p.rot.slice(), hips: p.hips.slice(), world: p.world.slice() };
    full.gaze[slot] = a.gazing ? a.gaze.slice() : null;
    full.sources[slot] = { take: c.take, act: c.act, style: c.style || c.group, mirrored: a.mirror === 1, at: a.time / FPS, length: c.n / FPS, hit: c.hit / FPS };
  });
  return full;
}

const parked = (slot: number): PlayerView => ({
  id: slot, side: sideOf(slot), slot: slot % TEAM, raider: false, human: false, onMat: false, touched: false, x: slot < TEAM ? -60 : 60, y: 0, z: slot * 2, vx: 0, vz: 0, yaw: 0, act: 'bench', actTime: 0, actSpan: 0, actHit: 0,
  dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', charge: 0, aura: 0, awake: false, intent: 0, stamina: 1, set: true,
});

/** Works out from the acts what the simulation would have reported. */
class Witness {
  private readonly was: { act: string; time: number; touched: boolean }[] = [];
  private combo = 0;

  private tag(m: PlayerView, men: readonly PlayerView[], poses: readonly Pose[], say: Say): void {
    const by = men.find((o) => o.act === 'strike' && o.side !== m.side);
    if (!by) return;
    const w = poses[by.id].world, h = HAND[by.limb] * 3, dx = m.x - by.x, dz = m.z - by.z, d = Math.hypot(dx, dz) || 1;
    say({ kind: 'tag', actor: by.id, target: m.id, limb: by.limb, power: Math.max(0.3, by.charge), combo: ++this.combo, x: (w[h] + m.x) / 2, y: Math.max(0.5, w[h + 1]), z: (w[h + 2] + m.z) / 2, dirX: dx / d, dirZ: dz / d });
  }

  look(men: readonly PlayerView[], poses: readonly Pose[], say: Say): void {
    men.forEach((m, i) => {
      const b = this.was[i], fresh = b ? m.act !== b.act || m.actTime < b.time - 1e-4 : m.act !== 'move', { x, z } = m, actor = m.id;
      this.was[i] = { act: m.act, time: m.actTime, touched: m.touched };
      if (b && m.touched && !b.touched) this.tag(m, men, poses, say);
      if (!fresh) return;
      const holders = men.filter((o) => o.act === 'hold').length;
      switch (m.act) {
        case 'feint': say({ kind: 'feint', actor, x, z }); break;
        case 'strike': say({ kind: 'strike', actor, target: m.target, limb: m.limb, power: Math.max(0.3, m.charge), x, z }); break;
        case 'dodge': say({ kind: 'dodge', actor, x, z }); break;
        case 'leap': say({ kind: 'leapOver', actor, x, z }); break;
        case 'burst': {
          say({ kind: 'burst', actor, x, z });
          const thrown = men.filter((o) => o.act === 'blown' && o.actTime < 0.05).length;
          if (thrown) say({ kind: 'breakFree', actor, holders: thrown, x, z });
          break;
        }
        case 'awaken': say({ kind: 'awaken', actor, x, z }); break;
        case 'windup': say({ kind: 'telegraph', actor, target: m.target, tackle: m.tackle, x, z }); break;
        case 'whiff': say({ kind: 'tackleMiss', actor, target: m.target, tackle: m.tackle, x, z }); break;
        case 'hold': {
          const held = men[m.target];
          say({ kind: 'grab', actor, target: m.target, tackle: m.tackle, holders, x: (x + held.x) / 2, y: m.tackle === 'ankle' ? 0.3 : m.tackle === 'thigh' ? 0.7 : 1.1, z: (z + held.z) / 2 });
          break;
        }
        case 'down': say({ kind: 'land', actor, force: 0.7, x, z }); break;
        default:
      }
    });
  }
}

/** What a man does without end, so that he takes up another way of it after a while, and the seconds he keeps to the first. */
const RESTLESS: ReadonlySet<string> = new Set(['bench', 'dejected']), KEEPS = 1.2;

export interface Cast {
  /** Athlete who does the move, and the one he does it with. */
  lead: number;
  partner: number;
}
export interface Take {
  frames: Frame[];
  focus: number;
  /** Frame the interesting part starts at. */
  from: number;
}

/** Gives every man in a scene an athlete. The lead's side follows from who plays him, and everybody else follows from that. */
export function assign(scene: Scene, { lead, partner }: Cast): number[] {
  const { men } = scene.stage, raids = men[scene.focus].raider, other = sideOf(partner) === sideOf(lead) ? (partner + TEAM) % (TEAM * 2) : partner;
  const used = new Set([lead, other]);
  let met = false;
  return men.map((m, i) => {
    if (i === scene.focus) return lead;
    const team = m.raider === raids ? sideOf(lead) : sideOf(other);
    if (team === sideOf(other) && !met) { met = true; return other; }
    for (let s = team * TEAM; s < (team + 1) * TEAM; s++) if (!used.has(s)) { used.add(s); return s; }
    throw new Error('The scene has more men than a team');
  });
}

export interface Shoot {
  scene: (say: Say) => Scene;
  cast: Cast;
  seed: number;
  /** Metres into the defenders' half. */
  at: number;
  clip?: string | undefined;
  from?: number | undefined;
}

/** Runs a scene once through the real choreographer and keeps every frame, so it can be scrubbed both ways. */
export function shoot(db: MotionDb, skeletons: readonly Skeleton[], { scene: make, cast, seed, at, clip, from = 0 }: Shoot): Take {
  for (let tried = 0; ; tried++) {
    const said: GameEvent[] = [], scene = make((e) => said.push(e)), { stage, focus, length } = scene, slots = assign(scene, cast);
    const troupe = new Choreographer(db, slots.map((s) => skeletons[s]), seed + tried * 97), witness = new Witness(), frames: Frame[] = [];
    const raidingSide = sideOf(slots[stage.men.findIndex((m) => m.raider)]), flip = raidingSide === 0 ? 1 : -1;
    let total = 0, refused = false;
    while (total < length) {
      said.length = 0;
      stage.step(TICK);
      total += TICK;
      const men: PlayerView[] = stage.men.map((m, i) => ({
        ...m, side: sideOf(slots[i]), x: (m.x + at) * flip, z: m.z * flip, vx: m.vx * flip, vz: m.vz * flip, dirX: m.dirX * flip, dirZ: m.dirZ * flip, yaw: flip > 0 ? m.yaw : m.yaw + Math.PI,
      }));
      const v = stage.view, view: RaidView = { ...v, raidingSide, threatX: v.threatX * flip, threatZ: v.threatZ * flip, players: men };
      const dt = TICK * stage.flow, poses = troupe.update(view, dt), events: GameEvent[] = [];
      const cue = (e: GameEvent): void => {
        const o = { ...e };
        if ('actor' in o) o.actor = slots[o.actor];
        if ('target' in o && o.target >= 0) o.target = slots[o.target];
        if ('side' in o) o.side = raidingSide;
        events.push(o);
      };
      for (const e of said) cue('x' in e ? { ...e, x: (e.x + at) * flip, z: e.z * flip } : e);
      witness.look(men, poses, cue);
      const own = troupe.actors[focus].clip;
      if (clip && own.style !== clip && own.take !== clip && !(RESTLESS.has(own.act) && total > KEEPS)) { refused = true; break; }
      const players = Array.from({ length: TEAM * 2 }, (_, s) => parked(s));
      men.forEach((m, i) => { players[slots[i]] = { ...m, id: slots[i], slot: slots[i] % TEAM, target: m.target >= 0 ? slots[m.target] : -1 }; });
      frames.push({ view: { ...view, players }, events, dt, ...readActors(troupe, poses, (i) => slots[i]) });
    }
    if (!refused) return { frames, focus: cast.lead, from: Math.round(from / TICK) };
    if (tried > 80) throw new Error(`The motion library never picks ${clip}`);
  }
}

/** `out` becomes the pose `u` of the way from `a` to `b`. */
export function blend(a: Pose, b: Pose, u: number, out: Pose): void {
  for (let i = 0; i < BONE_COUNT * 4; i += 4) {
    const p = a.rot, q = b.rot, o = out.rot, dot = p[i] * q[i] + p[i + 1] * q[i + 1] + p[i + 2] * q[i + 2] + p[i + 3] * q[i + 3], k = dot < 0 ? -u : u;
    let n = 0;
    for (let c = i; c < i + 4; c++) { o[c] = p[c] * (1 - u) + q[c] * k; n += o[c] * o[c]; }
    n = 1 / Math.sqrt(n || 1);
    for (let c = i; c < i + 4; c++) o[c] *= n;
  }
  for (let i = 0; i < 3; i++) out.hips[i] = a.hips[i] * (1 - u) + b.hips[i] * u;
  for (let i = 0; i < BONE_COUNT * 3; i++) out.world[i] = a.world[i] * (1 - u) + b.world[i] * u;
}
export const emptyPose = (): Pose => ({ rot: new Float32Array(BONE_COUNT * 4), hips: new Float32Array(3), world: new Float32Array(BONE_COUNT * 3) });
