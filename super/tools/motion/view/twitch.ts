import { BONES } from '../../../src/contract.ts';
import type { Bone, Input } from '../../../src/contract.ts';
import { readFileSync } from 'node:fs';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { realSkeletons } from './audit.ts';
import { percentile } from './gauge.ts';
import { PILOTS } from './pilots.ts';
import { sessions } from './play.ts';

const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;
const WATCHED: readonly Bone[] = ['hips', 'head', 'foreArmL', 'foreArmR', 'handL', 'handR', 'calfL', 'calfR', 'footL', 'footR'];
const SPAN = 2;

export interface Kink { cm: number; joint: Bone; seed: string; tick: number; id: number; act: string; from: string; since: number; clip: string }

/** How far each limb goes out, comes back and goes out again within a tenth of a second, seen from the hips. The hips themselves are seen from the mat. */
export async function kinks(seeds: readonly number[], names: readonly string[] = [...Object.keys(PILOTS), 'robot'], length = 1000): Promise<Kink[]> {
  const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url)), db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const skels = realSkeletons(), open = await sessions(), out: Kink[] = [];
  for (const seed of seeds) for (const name of names) {
    const raid = open(seed, name === 'robot' ? -1 : 0, 'normal', 7, 'match'), troupe = new Choreographer(db, skels, seed), trail: Float32Array[][] = [], acts = skels.map(() => ({ act: '', from: '', since: 0 }));
    const input: { -readonly [K in keyof Input]: Input[K] } = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
    let raids = 0;
    for (let t = 1; t < length; t++) {
      const v = raid.view;
      input.moveX = input.moveZ = 0; input.attack = input.evade = false;
      if (v.phase === 'raid' && v.raidingSide === 0) PILOTS[name]?.(v, t, input);
      raid.step(input);
      const flow = v.flow, poses = troupe.update(v, flow / 60);
      if (v.raidNumber !== raids) { raids = v.raidNumber; trail.length = 0; }
      trail.push(poses.map((p) => { const w = new Float32Array(WATCHED.length * 3); WATCHED.forEach((b, i) => { for (let k = 0; k < 3; k++) w[i * 3 + k] = p.world[at[b] * 3 + k]! - (b === 'hips' ? 0 : p.world[k]!); }); return w; }));
      v.players.forEach((p, i) => { const a = acts[i]!; if (a.act !== p.act) { a.from = a.act; a.act = p.act; a.since = 0; } else a.since++; });
      if (trail.length > SPAN * 3 + 1) trail.shift();
      if (trail.length < SPAN * 3 + 1 || flow < 0.9) continue;
      for (let i = 0; i < skels.length; i++) {
        if (!v.players[i]!.onMat) continue;
        const path = [0, 1, 2, 3].map((k) => trail[k * SPAN]![i]!);
        for (let j = 0; j < WATCHED.length; j++) {
          const o = j * 3, legs = [0, 1, 2].map((k) => [0, 1, 2].map((d) => path[k + 1]![o + d]! - path[k]![o + d]!)), [a, m, b] = legs as [number[], number[], number[]], len = Math.hypot(...m) || 1;
          const back = (l: number[]): number => -(l[0]! * m[0]! + l[1]! * m[1]! + l[2]! * m[2]!) / len;
          const cm = 100 * Math.max(0, Math.min(back(a), back(b), len));
          out.push({ cm, joint: WATCHED[j]!, seed: `${name}/${seed}`, tick: t, id: i, act: v.players[i]!.act, from: acts[i]!.from, since: acts[i]!.since, clip: `${troupe.actors[i]!.clip.act}:${troupe.actors[i]!.clip.take}` });
        }
      }
    }
    raid.dispose();
  }
  return out;
}

if (process.argv[1]?.endsWith('twitch.ts')) {
  const all = await kinks((process.argv[2] ?? '1,2').split(',').map(Number), process.argv[3]?.split(',')), by = (key: (k: Kink) => string): void => {
    const t = new Map<string, number[]>();
    for (const k of all) { const l = t.get(key(k)); if (l) l.push(k.cm); else t.set(key(k), [k.cm]); }
    for (const [n, l] of [...t].filter(([, x]) => x.length > 200).sort((a, b) => b[1].filter((c) => c > 1).length / b[1].length - a[1].filter((c) => c > 1).length / a[1].length)) console.log(n.padEnd(24), String(l.length).padStart(8), 'p50', percentile(l, 0.5).toFixed(2), 'p99', percentile(l, 0.99).toFixed(2), 'p99.9', percentile(l, 0.999).toFixed(2), 'over 1cm', ((1000 * l.filter((c) => c > 1).length) / l.length).toFixed(2) + '/1000');
  };
  by((k) => k.act); console.log(); by((k) => k.joint); console.log(); by((k) => (k.since < 12 ? `${k.from}>${k.act}` : 'settled'));
  const seen = new Set<string>();
  for (const k of [...all].sort((a, b) => b.cm - a.cm)) {
    const key = `${k.seed}${k.id}${Math.round(k.tick / 20)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(k.cm.toFixed(1), k.joint, k.seed, `t${k.tick}`, `#${k.id}`, `${k.from}>${k.act}+${k.since}`, k.clip);
    if (seen.size > 40) break;
  }
}
