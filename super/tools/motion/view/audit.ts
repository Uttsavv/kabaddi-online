import { readFileSync } from 'node:fs';
import { BONES } from '../../../src/contract.ts';
import type { Bone, Input, Pose, RaidView, Skeleton } from '../../../src/contract.ts';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { depth, flesh, overlap, selfOverlap } from './flesh.ts';
import { percentile } from './gauge.ts';
import { PILOTS } from './pilots.ts';
import { sessions } from './play.ts';
import { SCENES } from './scenes.ts';

const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;
const JOINTS: readonly Bone[] = ['hips', 'spine1', 'chest', 'neck', 'head', 'upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'calfL', 'footL', 'thighR', 'calfR', 'footR'];
const BUILDS = [0, 1, 2, 3, 4, 1, 3, 2, 1, 3, 4, 3, 1, 2];

export function realSkeletons(): Skeleton[] {
  const m = JSON.parse(readFileSync(new URL('../../../assets/athletes/athletes.json', import.meta.url), 'utf8')) as { builds: { height: number; rest: number[] }[] };
  return BUILDS.map((b) => ({ rest: Float32Array.from(m.builds[b].rest), height: m.builds[b].height }));
}

/** Acts in which a foot may slide. */
const GLIDING: ReadonlySet<string> = new Set(['down', 'blown', 'leap']);

type Table = Record<string, number[]>;
const add = (t: Table, k: string, v: number) => { (t[k] ??= []).push(v); };

export interface Worst { value: number; where: string }

/** What a spectator could fault in raids played by the real simulation on the real bodies. */
export class Audit {
  readonly skate: Table = {};
  readonly spin: Table = {};
  readonly pile: Table = {};
  readonly self: Table = {};
  /** Head height over standing height, and hand speed, of men who are near the enemy and nearly still. */
  readonly tall: Table = {};
  readonly life: Table = {};
  readonly fly: Table = {};
  readonly bump: Table = {};
  /** Metres between the wrists of two men who hold hands. */
  readonly clasp: number[] = [];
  /** How deep a holder's palm sits in the raider, negative when it is off him. */
  readonly palm: Table = {};
  readonly worst: Record<string, Worst[]> = {};
  ticks = 0;

  note(kind: string, value: number, where: string) {
    const l = (this.worst[kind] ??= []);
    if (l.length < 12 || value > l[l.length - 1].value) { l.push({ value, where }); l.sort((a, b) => b.value - a.value); l.length = Math.min(12, l.length); }
  }

  watch(raid: RaidView, troupe: Choreographer, skels: readonly Skeleton[], label: string) {
    const n = skels.length, rot = skels.map(() => new Float32Array(BONES.length * 4)), world = skels.map(() => new Float32Array(BONES.length * 3)), was = skels.map(() => ({ x: 1e9, z: 0, act: '' }));
    const since = new Uint16Array(n * n), meat = skels.map((s, i) => flesh(troupe.actors[i].body.pose, s.height / 1.8));
    return (tick: number) => {
      this.ticks++;
      for (let i = 0; i < n; i++) {
        const p = raid.players[i], a = troupe.actors[i], pose = a.body.pose, dt = a.tick, w = pose.world, o = world[i], h = skels[i].height, w0 = was[i];
        const where = `${label}@${tick} #${i} ${p.act} ${p.actTime.toFixed(2)} ${a.clip.take}:${a.time.toFixed(0)}`;
        if (p.onMat) flesh(pose, h / 1.8, meat[i]);
        if (p.onMat && Math.hypot(p.x - w0.x, p.z - w0.z) < 0.6) {
          let most = 0, which = '';
          for (const b of JOINTS) {
            const k = at[b] * 4, r = pose.rot, q = rot[i], d = Math.abs(r[k] * q[k] + r[k + 1] * q[k + 1] + r[k + 2] * q[k + 2] + r[k + 3] * q[k + 3]), deg = (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
            if (deg > most) { most = deg; which = b; }
          }
          add(this.spin, p.act, most);
          this.note('spin', most, `${where} ${which} from ${w0.act}`);
          for (const e of ['L', 'R'] as const) {
            const t = at[`toe${e}`] * 3, f = at[`foot${e}`] * 3, floor = skels[i].rest[t + 1] + 0.012, ankle = skels[i].rest[f + 1] + 0.012;
            if (dt > 0.004 && w[t + 1] < floor && o[t + 1] < floor && w[f + 1] < ankle + 0.1 && p.act !== 'blown') {
              const v = Math.hypot(w[t] - o[t], w[t + 2] - o[t + 2]) / dt;
              add(this.skate, p.act, v);
              if (!GLIDING.has(p.act)) this.note(`skate ${p.act}`, v, where);
            }
          }
          const c = selfOverlap(meat[i]);
          add(this.self, p.act, c);
          this.note('self', c, where);
          if (raid.phase === 'raid' && p.act === 'move' && dt > 0.004) {
            const r = raid.players.find((x) => x.raider)!, foe = p.raider ? raid.players.filter((x) => x.side !== p.side && x.onMat).map((x) => Math.hypot(x.x - p.x, x.z - p.z)).sort((x, y) => x - y)[0] : p.side !== r.side ? Math.hypot(r.x - p.x, r.z - p.z) : 99;
            if (foe < 3.6 && Math.hypot(p.vx, p.vz) < 1.4) {
              const who = p.raider ? 'raider' : 'defender', stand = (w[at.head * 3 + 1] - 0) / skels[i].rest[at.head * 3 + 1];
              add(this.tall, who, stand);
              this.note('tall', stand, where);
              const g = (b: Bone) => { const k = at[b] * 3; return Math.hypot(w[k] - w[0] - o[k] + o[0], w[k + 1] - w[1] - o[k + 1] + o[1], w[k + 2] - w[2] - o[k + 2] + o[2]) / dt; };
              add(this.life, who, (g('handL') + g('handR') + g('head')) / 3);
            }
          }
          if (p.act === 'blown') { add(this.fly, 'hips', w[1]); add(this.fly, 'top', Math.max(...['head', 'footL', 'footR', 'handL', 'handR'].map((b) => w[at[b as Bone] * 3 + 1]))); add(this.fly, 'inverted', w[at.hips * 3 + 1] - w[at.head * 3 + 1] > 0.35 && w[1] > 0.9 ? 1 : 0); }
        }
        rot[i].set(pose.rot); o.set(w); w0.x = p.x; w0.z = p.z; w0.act = p.act;
      }
      const held = raid.players.filter((p) => p.act === 'struggle' || p.act === 'pinned'), holders = raid.players.filter((p) => p.act === 'hold' && p.actTime > 0.2);
      if (held.length) for (const [k, h] of holders.entries()) {
        const d = overlap(meat[h.id], meat[held[0].id]), name = `${holders.length} on 1`;
        for (const e of ['L', 'R'] as const) add(this.palm, h.tackle, depth(meat[held[0].id], troupe.actors[h.id].body.pose, `hand${e}`));
        add(this.pile, `raider, ${name}`, d); this.note('pile', d, `${label}@${tick} ${h.id}>${held[0].id} ${h.tackle} of ${holders.length}`);
        for (const g of holders.slice(k + 1)) { const e = overlap(meat[h.id], meat[g.id]); add(this.pile, `holders, ${name}`, e); this.note('between', e, `${label}@${tick} ${h.id}:${h.tackle} ${g.id}:${g.tackle} of ${holders.length}`); }
      }
      if (raid.phase === 'raid') for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const p = raid.players[i], q = raid.players[j];
        since[i * n + j] = p.link === j || q.link === i ? since[i * n + j] + 1 : 0;
        if (since[i * n + j] > 30) { const gap = nearest(troupe.actors[i].body.pose, troupe.actors[j].body.pose); this.clasp.push(gap); this.note('clasp', gap, `${label}@${tick} ${i} ${j}`); }
        if (!p.onMat || !q.onMat || p.act === 'hold' || q.act === 'hold' || p.act === 'blown' || q.act === 'blown' || Math.hypot(p.x - q.x, p.z - q.z) > 1.3) continue;
        const d = overlap(meat[i], meat[j]);
        if (d > 0) { add(this.bump, p.side === q.side ? 'mates' : 'foes', d); this.note('bump', d, `${label}@${tick} ${i}:${p.act} ${j}:${q.act}`); }
      }
    };
  }
}

function nearest(a: Pose, b: Pose) {
  let best = Infinity;
  for (const e of ['handL', 'handR'] as const) for (const f of ['handL', 'handR'] as const) best = Math.min(best, Math.hypot(...[0, 1, 2].map((k) => a.world[at[e] * 3 + k] - b.world[at[f] * 3 + k])));
  return best;
}

const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url));

export async function audit(seeds: readonly number[], names: readonly string[] = [...Object.keys(PILOTS), 'robot'], length = 900): Promise<Audit> {
  const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), out = new Audit(), skels = realSkeletons(), open = await sessions();
  for (const seed of seeds) for (const name of names) {
    const raid = open(seed, name === 'robot' ? -1 : 0, name === 'martyr' ? 'normal' : 'hard'), troupe = new Choreographer(db, skels, seed), see = out.watch(raid.view, troupe, skels, `${name}/${seed}`);
    const input: { -readonly [K in keyof Input]: Input[K] } = { moveX: 0, moveZ: 0, touch: false, dodge: false };
    for (let t = 1; t < length && raid.view.phase !== 'over'; t++) {
      input.moveX = input.moveZ = 0; input.touch = input.dodge = false;
      if (raid.view.phase === 'raid') PILOTS[name]?.(raid.view, t, input);
      raid.step(input);
      troupe.update(raid.view, raid.view.flow / 60);
      see(t);
    }
    raid.dispose();
  }
  return out;
}

/** The scripted scenes, played on the real bodies. */
export function rehearse(seeds: readonly number[], names: readonly string[] = Object.keys(SCENES)): Audit {
  const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), out = new Audit(), all = realSkeletons();
  for (const seed of seeds) for (const name of names) {
    const { stage, length } = SCENES[name](), skels = stage.men.map((_, i) => all[(i + seed) % all.length]), troupe = new Choreographer(db, skels, seed), see = out.watch(stage.view, troupe, skels, `${name}/${seed}`);
    for (let t = 1; stage.view.time < length; t++) { stage.step(1 / 60); troupe.update(stage.view, 1 / 60); see(t); }
  }
  return out;
}

if (process.argv[1]?.endsWith('audit.ts')) {
  const [, , mode = 'stage', list = '1,2,3,4', only, worst = '6'] = process.argv, seeds = list.split(',').map(Number), names = only ? only.split(',') : undefined;
  const a = mode === 'sim' ? await audit(seeds, names) : rehearse(seeds, names);
  const row = (t: Table, f = 3) => { for (const [k, l] of Object.entries(t).sort()) console.log(`  ${k.padEnd(18)} n ${String(l.length).padStart(6)}  p50 ${percentile(l, 0.5).toFixed(f)}  p95 ${percentile(l, 0.95).toFixed(f)}  p99.9 ${percentile(l, 0.999).toFixed(f)}`); };
  for (const k of ['skate', 'spin', 'pile', 'palm', 'self', 'bump', 'tall', 'life', 'fly'] as const) { console.log(k); row(a[k], k === 'spin' ? 1 : 3); }
  row({ clasp: a.clasp });
  for (const [k, l] of Object.entries(a.worst)) { console.log('worst', k); for (const w of l.slice(0, Number(worst))) console.log('  ', w.value.toFixed(3), w.where); }
}
