import { BONES, BONE_COUNT, COURT } from '../contract.ts';
import type { Act, GameEvent, Limb, PlayerView, Pose, RaidView, Side, Skeleton } from '../contract.ts';
import { Choreographer } from '../motion/index.ts';
import type { MotionDb } from '../motion/index.ts';
import type { Scene } from '../../tools/motion/view/scenes.ts';
import { blankMan } from './blank.ts';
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

const parked = (slot: number): PlayerView => blankMan(slot, { onMat: false, act: 'bench', x: slot < TEAM ? -60 : 60, z: slot * 2 });
const LINES = [['crossedMidline', 0], ['baulk', COURT.baulk], ['bonus', COURT.bonus]] as const;

/** Works out from the acts what the simulation would have reported. */
class Witness {
  private readonly was: { act: Act; time: number; x: number }[] = [];
  private combo = 0;
  private readonly passed = new Set<string>();

  /** `men` are in court space, turned so that the raid goes toward +x. */
  look(men: readonly PlayerView[], poses: readonly Pose[], say: Say): void {
    let shaken = 0;
    men.forEach((m, i) => {
      const b = this.was[i], fresh = b ? m.act !== b.act || m.actTime < b.time - 1e-4 : m.act !== 'move', { x, z } = m, actor = m.id;
      this.was[i] = { act: m.act, time: m.actTime, x };
      if (m.raider && b) for (const [kind, line] of LINES) if (b.x < line && x >= line && !this.passed.has(kind)) { this.passed.add(kind); say({ kind, actor, x, z }); }
      if (!fresh) return;
      if (b?.act === 'hold' && m.act === 'blown') shaken++;
      const { target, tackle, limb } = m;
      switch (m.act) {
        case 'strike': say({ kind: 'strike', actor, target, limb, power: 0.5, x, z }); break;
        case 'feint': say({ kind: 'feint', actor, x, z }); break;
        case 'touched': {
          const by = men.find((o) => o.act === 'strike' && o.side !== m.side);
          if (!by) break;
          const w = poses[by.id].world, h = HAND[by.limb] * 3, far = Math.hypot(x - by.x, z - by.z) || 1;
          say({ kind: 'tag', actor: by.id, target: actor, limb: by.limb, power: 0.5, combo: ++this.combo, x: x - ((x - by.x) / far) * 0.25, y: Math.max(0.5, w[h + 1]), z: z - ((z - by.z) / far) * 0.25, dirX: (x - by.x) / far, dirZ: (z - by.z) / far });
          break;
        }
        case 'dodge': say({ kind: 'dodge', actor, x, z }); break;
        case 'leap': say({ kind: 'leapOver', actor, x, z }); break;
        case 'slide': say({ kind: 'dubki', actor, x, z }); break;
        case 'windup': say({ kind: 'telegraph', actor, target, tackle, x, z }); break;
        case 'whiff': say({ kind: 'tackleMiss', actor, target, tackle, x, z }); break;
        case 'hold': {
          const held = men[target];
          say({ kind: 'grab', actor, target, tackle, holders: men.filter((o) => o.act === 'hold').length, x: (x + held.x) / 2, y: tackle === 'ankle' ? 0.3 : tackle === 'thigh' ? 0.7 : 1.1, z: (z + held.z) / 2 });
          break;
        }
        case 'down': say({ kind: 'land', actor, force: 0.7, x, z }); break;
        default:
      }
    });
    const r = men.find((m) => m.raider);
    if (shaken && r) say({ kind: 'breakFree', actor: r.id, holders: shaken, x: r.x, z: r.z });
  }
}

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
  clip?: string | undefined;
  from?: number | undefined;
}

/** Runs a scene once through the real choreographer and keeps every frame, so it can be scrubbed both ways. */
export function shoot(db: MotionDb, skeletons: readonly Skeleton[], { scene: make, cast, seed, clip, from = 0 }: Shoot): Take {
  for (let tried = 0; ; tried++) {
    const said: GameEvent[] = [], scene = make((e) => said.push(e)), { stage, focus, length } = scene, slots = assign(scene, cast);
    const troupe = new Choreographer(db, slots.map((s) => skeletons[s]), seed + tried * 97), witness = new Witness(), frames: Frame[] = [];
    const lead = stage.men.findIndex((m) => m.raider), raidingSide = lead < 0 ? (1 - sideOf(slots[focus])) as Side : sideOf(slots[lead]), flip = raidingSide === 0 ? 1 : -1;
    let total = 0, refused = false;
    while (total < length) {
      said.length = 0;
      stage.step(TICK);
      total += TICK;
      const men: PlayerView[] = stage.men.map((m, i) => ({
        ...m, side: sideOf(slots[i]), x: m.x * flip, z: m.z * flip, vx: m.vx * flip, vz: m.vz * flip, dirX: m.dirX * flip, dirZ: m.dirZ * flip, yaw: flip > 0 ? m.yaw : m.yaw + Math.PI,
      }));
      const v = stage.view, view: RaidView = { ...v, raidingSide, threatX: v.threatX * flip, threatZ: v.threatZ * flip, players: men };
      const dt = TICK * stage.flow, poses = troupe.update(view, dt), events: GameEvent[] = [];
      const cue = (e: GameEvent): void => {
        const o = { ...e };
        if ('actor' in o) o.actor = slots[o.actor];
        if ('target' in o && o.target >= 0) o.target = slots[o.target];
        if ('side' in o) o.side = o.side === 0 ? raidingSide : (1 - raidingSide) as Side;
        events.push(o);
      };
      const turned = (e: GameEvent): void => cue('dirX' in e ? { ...e, x: e.x * flip, z: e.z * flip, dirX: e.dirX * flip, dirZ: e.dirZ * flip } : 'x' in e ? { ...e, x: e.x * flip, z: e.z * flip } : e);
      for (const e of said) turned(e);
      witness.look(stage.men, poses, turned);
      const own = troupe.actors[focus].clip;
      if (clip && own.style !== clip && own.take !== clip) { refused = true; break; }
      const players = Array.from({ length: TEAM * 2 }, (_, s) => parked(s));
      men.forEach((m, i) => { players[slots[i]] = { ...m, id: slots[i], slot: slots[i] % TEAM, target: m.target >= 0 ? slots[m.target] : -1, link: m.link >= 0 ? slots[m.link] : -1 }; });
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
