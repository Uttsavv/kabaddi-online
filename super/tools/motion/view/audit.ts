import { readFileSync } from 'node:fs';
import { BONES } from '../../../src/contract.ts';
import { ROSTER } from '../../../src/athlete/roster.ts';
import type { Bone, Input, RaidView, Skeleton } from '../../../src/contract.ts';
import { J, overRoll, PARENT } from '../../../src/motion/db.ts';
import { Choreographer, loadMotion } from '../../../src/motion/index.ts';
import { qdiv, qrot } from '../../../src/motion/math.ts';
import type { Range } from '../../../src/motion/range.ts';
import { rangeOf } from '../../../src/motion/range.ts';
import { flesh, overlap, selfOverlap } from './flesh.ts';
import { percentile } from './gauge.ts';
import { PILOTS } from './pilots.ts';
import { sessions } from './play.ts';

const at = Object.fromEntries(BONES.map(([n], i) => [n, i])) as Record<Bone, number>;
const JOINTS: readonly Bone[] = ['hips', 'spine1', 'chest', 'neck', 'head', 'upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'calfL', 'footL', 'thighR', 'calfR', 'footR'];
const ENDS: readonly Bone[] = ['head', 'handL', 'handR', 'footL', 'footR'];
const REACHES: readonly Bone[] = ['handL', 'handR', 'index3L', 'index3R', 'fingers3L', 'fingers3R'];

export function realSkeletons(): Skeleton[] {
  const m = JSON.parse(readFileSync(new URL('../../../assets/athletes/athletes.json', import.meta.url), 'utf8')) as { builds: { height: number; rest: number[] }[] };
  return m.builds.map((b, i) => ({ rest: Float32Array.from(b.rest), height: b.height, temper: ROSTER[i].temper }));
}

const BENDS: readonly (readonly [string, number])[] = [['spine', J.spine1], ['spine', J.chest], ['neck', J.neck], ['neck', J.head], ['shoulder', J.upperArmL], ['shoulder', J.upperArmR], ['wrist', J.handL], ['wrist', J.handR], ['hip', J.thighL], ['hip', J.thighR], ['ankle', J.footL], ['ankle', J.footR]];
const turned = new Float64Array(4);
const way = new Float64Array(3);
const DEGREES = 180 / Math.PI;

/** Radians between two pictures from which an arm that keeps turning back is seen to shake. */
const TREMOR = 0.1;
/** Twice the axis of the turn from one picture's rotation to the next, as long as the angle is small. */
function swing(from: ArrayLike<number>, to: ArrayLike<number>, o: number): readonly [number, number, number] {
  const [ax, ay, az, aw, bx, by, bz, bw] = [from[o], from[o + 1], from[o + 2], from[o + 3], to[o], to[o + 1], to[o + 2], to[o + 3]], s = ax * bx + ay * by + az * bz + aw * bw < 0 ? -2 : 2;
  return [s * (bx * aw - bw * ax - by * az + bz * ay), s * (by * aw - bw * ay - bz * ax + bx * az), s * (bz * aw - bw * az - bx * ay + by * ax)];
}

/** Acts of a man on his own two feet. */
const AFOOT: ReadonlySet<string> = new Set(['move', 'ready', 'watch', 'windup', 'feint', 'dejected']);
const EASY: ReadonlySet<string> = new Set(['watch', 'dejected']);
const NECKED: ReadonlySet<string> = new Set(['move', 'ready', 'watch', 'dejected', 'celebrate', 'strike']);
/** Acts in which a foot may slide. */
const GLIDING: ReadonlySet<string> = new Set(['down', 'blown', 'leap']);

/** Seconds two men take to find each other's hand. */
const TAKEN = 0.4;
/** Seconds a man takes to come down flat once he is pinned. */
const SETTLED = 0.4;

type Table = Record<string, number[]>;
const add = (t: Table, k: string, v: number) => { (t[k] ??= []).push(v); };

export interface Worst { value: number; where: string }

/** Metres from the bone between two joints to the line from another man's hips to his neck. */
function clear(w: Float32Array, a: number, b: number, o: Float32Array): number {
  const h = at.hips * 3, n = at.neck * 3, ux = o[n] - o[h], uy = o[n + 1] - o[h + 1], uz = o[n + 2] - o[h + 2], uu = ux * ux + uy * uy + uz * uz || 1;
  let least = Infinity;
  for (let k = 0; k <= 4; k++) {
    const x = w[a * 3] + (w[b * 3] - w[a * 3]) * k / 4 - o[h], y = w[a * 3 + 1] + (w[b * 3 + 1] - w[a * 3 + 1]) * k / 4 - o[h + 1], z = w[a * 3 + 2] + (w[b * 3 + 2] - w[a * 3 + 2]) * k / 4 - o[h + 2];
    const t = Math.max(0, Math.min(1, (x * ux + y * uy + z * uz) / uu));
    least = Math.min(least, Math.hypot(x - ux * t, y - uy * t, z - uz * t));
  }
  return least;
}

const AIRBORNE: ReadonlySet<string> = new Set(['tackle', 'whiff', 'leap', 'blown', 'down']);

/** What a spectator could fault in raids played by the real simulation on the real bodies. */
export class Audit {
  readonly skate: Table = {};
  readonly spin: Table = {};
  /** Metres by which a hand, a foot or the head goes further over the hips in one picture than in the last. */
  readonly jolt: Table = {};
  /** 1 for each picture in which an arm swings straight back the way it just came, by act. */
  readonly tremble: Table = {};
  private readonly swung = new Map<string, readonly [number, number, number]>();
  readonly pile: Table = {};
  readonly self: Table = {};
  /** Metres from a holder's forearm to the middle of the trunk of the floored man he lies on, by his grip. */
  readonly pierced: Table = {};
  /** Degrees from a joint to the nearest way the capture ever turned it. */
  readonly bent: Table = {};
  /** Degrees the head bends forward, back and to a side on the chest, by act. */
  readonly neck: Table = {};
  /** Degrees a planted man at ease bends his knees, and carries them off the line from hip to ankle. */
  readonly stance: Table = {};
  /** Degrees the knees of a man on his planted feet point away from his toes, by act. */
  readonly splay: Table = {};
  /** Degrees a joint is turned in a way no body allows: a shoulder rolled too far, an elbow or knee bent sideways or backwards. */
  readonly broken: Table = {};
  /** Metres by which a man holding another reaches behind his own shoulder. */
  readonly behind: Table = {};
  /** Head height over standing height, and hand speed, of men who are near the enemy and nearly still. */
  readonly tall: Table = {};
  readonly life: Table = {};
  readonly fly: Table = {};
  readonly bump: Table = {};
  /** The same once the raid is over. */
  readonly after: Table = {};
  /** How far past the line the fingers of a man who is still held go. */
  readonly past: Table = {};
  /** Hips of a man with two or more on him, once he is down. */
  readonly piled: Table = {};
  /** Metres that the hips of a beaten man under a pile lie from where he was beaten. */
  readonly beaten: number[] = [];
  /** Metres a second at which the hips of the men on him move once it is over. */
  readonly rests: number[] = [];
  /** Metres a second at which the hips of the men on a downed raider move at a heave, and between heaves. */
  readonly fights: Record<'heave' | 'between', number[]> = { heave: [], between: [] };
  private pulls = 0;
  private heaved = 0;
  private readonly fellAt: number[] = [];
  /** Hips of the men holding him, once he is down. */
  readonly hung: Table = {};
  /** Metres of the hips and of the lower knee over the mat for a man who kneels over a raider brought down. */
  readonly knelt: Table = {};
  /** Metres along the back of a raider who lies, from his head to the hips of whoever has him by the shoulders. */
  readonly covers: Table = {};
  readonly freed: Table = {};
  readonly buried: Table = {};
  /** Metres a joint goes out and comes back within three pictures, by act. */
  readonly snapped: Table = {};
  private readonly steps = new Map<number, Float32Array>();
  readonly dived: Table = {};
  /** Metres between the wrists of men who have been linked for a while. */
  readonly hands: Table = {};
  /** The raider's team mates: head height over standing height, degrees the face is off him, and the largest share of those standing in one clip. */
  readonly wait: Table = {};
  /** Degrees the chest is bent forward over the hips of a man on his feet. */
  readonly round: Table = {};
  /** Metres a shoe is in the mat, by act. */
  readonly sunk: Table = {};
  /** Seconds in the picture for which both shoes of an upright man who does not dive, leap or hop over a diver are a shin's height off the mat. */
  readonly aloft: Table = {};
  /** For each man and pace: seconds, clips begun, steps begun, and seconds with both feet clear of the mat. */
  readonly gait: Record<string, { time: number; clips: number; steps: number; air: number }> = {};
  readonly worst: Record<string, Worst[]> = {};
  private readonly jolted = new Map<string, { tick: number; by: number[] }>();
  ticks = 0;

  note(kind: string, value: number, where: string) {
    const l = (this.worst[kind] ??= []);
    if (l.length < 12 || value > l[l.length - 1].value) { l.push({ value, where }); l.sort((a, b) => b.value - a.value); l.length = Math.min(12, l.length); }
  }

  watch(raid: RaidView, troupe: Choreographer, skels: readonly Skeleton[], label: string, range: Range) {
    const n = skels.length, rot = skels.map(() => new Float32Array(BONES.length * 4)), world = skels.map(() => new Float32Array(BONES.length * 3)), was = skels.map(() => ({ x: 1e9, z: 0, act: '' })), joined = new Map<number, number>(), clip = skels.map(() => -1), strode = skels.map(() => false);
    const meat = skels.map((s, i) => flesh(troupe.actors[i].body.pose, s.height / 1.8));
    const up = new Float32Array(n);
    return (tick: number) => {
      this.ticks++;
      for (let i = 0; i < n; i++) {
        const p = raid.players[i], a = troupe.actors[i], pose = a.body.pose, dt = a.tick, w = pose.world, o = world[i], h = skels[i].height, w0 = was[i];
        const where = `${label}@${tick} #${i} ${p.act} ${p.actTime.toFixed(2)} ${a.clip.take}:${a.time.toFixed(0)}`;
        if (p.onMat) flesh(pose, h / 1.8, meat[i]);
        const shoes = a.body.p, low = Math.min(shoes[J.footL * 3 + 1], shoes[J.toeL * 3 + 1], shoes[J.footR * 3 + 1], shoes[J.toeR * 3 + 1]);
        up[i] = p.onMat && low > 0.3 && shoes[1] > 0.6 && !AIRBORNE.has(p.act) && a.hopping < 0.02 ? up[i] + 1 / 60 : 0;
        add(this.aloft, p.raider ? 'raider' : 'defender', up[i]);
        if (up[i] > 0.15) this.note('aloft', up[i], where);
        if (p.onMat && tick % 3 === 0) for (const [name, j] of BENDS) {
          qdiv(turned, 0, a.body.g, PARENT[j] * 4, a.body.g, j * 4);
          const far = (range.distance(j, turned, 0) * 180) / Math.PI;
          add(this.bent, name, far);
          if (name === 'hip' && p.act === 'rise') add(this.bent, 'rising hip', far);
          this.note(`bent ${name}`, far, where);
        }
        if (p.onMat && tick % 3 === 0) for (const e of [0, 1]) {
          const { g, p: at3 } = a.body, arm = J.upperArmL + e * 4, leg = J.thighL + e * 4, m = e ? -1 : 1;
          add(this.sunk, p.act, a.body.toe - Math.min(at3[(leg + 2) * 3 + 1], at3[(leg + 3) * 3 + 1]));
          const fault = (name: string, v: number) => { add(this.broken, name, v); this.note(`broken ${name}`, v, where); };
          qdiv(turned, 0, g, PARENT[arm] * 4, g, arm * 4);
          qrot(way, 0, turned, 0, m, 0, 0);
          fault('shoulder', Math.max(Math.abs(overRoll(turned, 0, e === 1)), Math.asin(-0.72) - Math.asin(way[2])) * DEGREES);
          qdiv(turned, 0, g, 0, g, leg * 4); qrot(way, 0, turned, 0, 0, -1, 0);
          fault('hip', Math.max(0, Math.asin(-0.5) - Math.asin(way[2])) * DEGREES);
          qdiv(turned, 0, g, arm * 4, g, (arm + 1) * 4); qrot(way, 0, turned, 0, m, 0, 0);
          fault('elbow', Math.max(Math.abs(Math.asin(way[1])), way[0] * m > 0 ? -way[2] : 0) * DEGREES);
          qdiv(turned, 0, g, leg * 4, g, (leg + 1) * 4); qrot(way, 0, turned, 0, 0, -1, 0);
          fault('knee', Math.max(Math.abs(Math.asin(way[0])), way[1] < 0 ? way[2] : 0) * DEGREES);
          if (p.act === 'hold' && p.actTime > 0.2) {
            qrot(way, 0, g, J.chest * 4, 0, 0, 1);
            const h = (arm + 2) * 3, s = arm * 3;
            add(this.behind, p.act, (at3[s] - at3[h]) * way[0] + (at3[s + 1] - at3[h + 1]) * way[1] + (at3[s + 2] - at3[h + 2]) * way[2]);
          }
        }
        if (p.onMat && tick % 3 === 0) {
          const { g, p: at3 } = a.body, m = NECKED.has(a.act) ? a.act : 'others';
          qdiv(turned, 0, g, J.chest * 4, g, J.head * 4); qrot(way, 0, turned, 0, 0, 1, 0);
          const nod = Math.atan2(way[2], way[1]) * DEGREES, side = Math.abs(Math.asin(way[0])) * DEGREES;
          if (p.act === 'tackle' || p.act === 'whiff' || p.act === 'hold') add(this.dived, p.act, w[1] - w[J.head * 3 + 1]);
          add(this.neck, `${m} forward`, nod); add(this.neck, `${m} back`, -nod); add(this.neck, `${m} side`, side);
          this.note(`neck ${m} side`, side, where);
          if (EASY.has(p.act) && p.actTime > 1.2 && Math.hypot(p.vx, p.vz) < 0.2) for (const e of [0, 1]) {
            const h = (J.thighL + e * 4) * 3, k = h + 3, f = h + 6, u = [0, 1, 2].map((i) => at3[k + i] - at3[h + i]), v = [0, 1, 2].map((i) => at3[f + i] - at3[k + i]);
            const bend = Math.acos(Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v)))) * DEGREES;
            add(this.stance, `${p.act} knee`, bend); this.note(`stance ${p.act}`, bend, where);
          }
        }
        if (p.onMat && tick % 3 === 0 && (AFOOT.has(p.act) || p.act === 'celebrate') && Math.hypot(p.vx, p.vz) < 1) for (const e of [0, 1]) {
          const { g, p: at3 } = a.body, shin = J.calfL + e * 4;
          if (at3[(shin + 1) * 3 + 1] > a.body.ankle + 0.06) continue;
          qrot(way, 0, g, shin * 4, 1, 0, 0);
          const knee = Math.atan2(-way[2], way[0]);
          qrot(way, 0, g, (shin + 1) * 4, 0, 0, 1);
          const off = (knee - Math.atan2(way[0], way[2])) * DEGREES * (e ? -1 : 1), out = ((off % 360) + 540) % 360 - 180;
          add(this.splay, `${p.act} out`, out); add(this.splay, `${p.act} in`, -out);
          this.note(`splay ${p.act}`, Math.abs(out), where);
        }
        if (p.onMat && AFOOT.has(p.act)) {
          const bent = a.body.bow() * DEGREES;
          // He comes out of a reach or a hold still bent from it.
          if (p.actTime > 0.12) { add(this.round, p.act, bent); this.note('round', bent, where); }
          if (p.act === 'move' && was[i].act === 'move' && dt > 0.004) {
            const speed = Math.hypot(p.vx, p.vz), g = (this.gait[speed > 3 ? 'run' : speed > 0.3 ? 'walk' : 'stand'] ??= { time: 0, clips: 0, steps: 0, air: 0 });
            const up = (['toeL', 'toeR'] as const).map((b) => { const k = at[b] * 3 + 1, floor = skels[i].rest[k] + 0.012; return [w[k] >= floor, o[k] >= floor]; });
            g.time += dt;
            if (a.clip.id !== clip[i] && !(a.clip.act === 'gait' && strode[i])) g.clips++;
            for (const [now, before] of up) if (now && !before) g.steps++;
            if (up[0][0] && up[1][0]) g.air += dt;
          }
          clip[i] = a.clip.id;
          strode[i] = a.clip.act === 'gait';
        }
        if (p.onMat && dt > 0.013) for (const b of ['upperArmL', 'upperArmR'] as const) {
          const key = `${i} ${b}`, now = swing(rot[i], pose.rot, at[b] * 4), last = this.swung.get(key) ?? [0, 0, 0], a = Math.hypot(...now), c = Math.hypot(...last);
          this.swung.set(key, now);
          const back = a > TREMOR && c > TREMOR && now[0] * last[0] + now[1] * last[1] + now[2] * last[2] < -0.5 * a * c;
          add(this.tremble, p.act, back ? 1 : 0);
          if (back) this.note('tremble', Math.min(a, c) * DEGREES, `${where} ${b}`);
        }
        if (p.onMat && Math.hypot(p.x - w0.x, p.z - w0.z) < 0.6) {
          let most = 0, which = '';
          for (const b of JOINTS) {
            const k = at[b] * 4, r = pose.rot, q = rot[i], d = Math.abs(r[k] * q[k] + r[k + 1] * q[k + 1] + r[k + 2] * q[k + 2] + r[k + 3] * q[k + 3]), deg = (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
            if (deg > most) { most = deg; which = b; }
          }
          add(this.spin, p.act, most);
          if (dt > 0.012) for (const b of ENDS) {
            const k = at[b] * 3, h = at.hips * 3, now = [0, 1, 2].map((c) => w[k + c] - w[h + c] - o[k + c] + o[h + c]), key = `${i} ${b}`, last = this.jolted.get(key);
            if (last && last.tick === tick - 1) { const v = Math.hypot(...now.map((x, c) => x - last.by[c])); add(this.jolt, b.slice(0, 4), v); this.note(`jolt ${b.slice(0, 4)}`, v, where); }
            this.jolted.set(key, { tick, by: now });
          }
          this.note('spin', most, `${where} ${which} from ${w0.act}`);
          for (const e of ['L', 'R'] as const) {
            const t = at[`toe${e}`] * 3, f = at[`foot${e}`] * 3, floor = skels[i].rest[t + 1] + 0.012, ankle = skels[i].rest[f + 1] + 0.012;
            if (dt > 0.004 && w[t + 1] < floor && o[t + 1] < floor && w[f + 1] < ankle + 0.1 && p.act !== 'blown') {
              const v = Math.hypot(w[t] - o[t], w[t + 2] - o[t + 2]) / dt;
              const act = raid.low > 0.2 && (p.act === 'hold' || p.act === 'struggle') ? 'grounded' : p.act === 'move' && Math.hypot(p.vx, p.vz) > 1.5 ? 'run' : (p.act === 'struggle' || p.act === 'dodge') && p.actTime < 0.12 ? 'entry' : p.act;
              add(this.skate, act, v);
              if (act !== 'run' && !GLIDING.has(p.act)) this.note(`skate ${act}`, v, where);
            }
          }
          if (p.act === 'dodge' && p.raider && p.actTime > 0.12 && dt > 0.004) add(this.skate, 'cut', Math.min(...[at.toeL, at.toeR].map((j) => Math.hypot(w[j * 3] - o[j * 3], w[j * 3 + 2] - o[j * 3 + 2]) / dt)));
          const c = selfOverlap(meat[i]);
          add(this.self, p.act, c);
          this.note('self', c, where);
          if (raid.phase === 'raid' && (p.act === 'move' || p.act === 'feint') && dt > 0.004) {
            const r = raid.players.find((x) => x.raider)!, foe = p.raider ? raid.players.filter((x) => x.side !== p.side && x.onMat).map((x) => Math.hypot(x.x - p.x, x.z - p.z)).sort((x, y) => x - y)[0] : p.side !== r.side ? Math.hypot(r.x - p.x, r.z - p.z) : 99;
            if (foe < 3.6 && Math.hypot(p.vx, p.vz) < 1.4) {
              const who = p.raider ? 'raider' : 'defender', stand = (w[at.head * 3 + 1] - 0) / skels[i].rest[at.head * 3 + 1];
              add(this.tall, who, stand);
              this.note('tall', stand, where);
              const g = (b: Bone) => { const k = at[b] * 3; return Math.hypot(w[k] - w[0] - o[k] + o[0], w[k + 1] - w[1] - o[k + 1] + o[1], w[k + 2] - w[2] - o[k + 2] + o[2]) / dt; };
              add(this.life, who, (g('handL') + g('handR') + g('head')) / 3);
            }
          }
          if (raid.phase === 'raid' && p.act === 'down') add(this.fly, 'floored', 1);
          if (p.act === 'blown') { add(this.fly, 'hips', w[1]); add(this.fly, 'top', Math.max(...['head', 'footL', 'footR', 'handL', 'handR'].map((b) => w[at[b as Bone] * 3 + 1]))); add(this.fly, 'inverted', w[at.hips * 3 + 1] - w[at.head * 3 + 1] > 0.35 && w[1] > 0.9 ? 1 : 0); }
        }
        if (p.onMat) {
          const palm = -Math.min(w[at.handL * 3 + 1], w[at.handR * 3 + 1]);
          add(this.buried, p.raider ? 'raider' : 'defender', palm); this.note('buried', palm, where);
        }
        if (p.onMat && !p.raider && dt > 0.004) {
          if (w0.act === 'hold' && p.act === 'hold' && p.actTime > 0.4 && raid.low >= 1 && raid.players.some((q) => q.act === 'struggle')) this.fights[tick - this.heaved < 15 ? 'heave' : 'between'].push(Math.hypot(w[0] - o[0], w[1] - o[1], w[2] - o[2]) / dt);
          if (w0.act === 'hold' && p.act === 'hold' && raid.players.some((q) => q.act === 'pinned' && q.actTime > 1)) this.rests.push(Math.hypot(w[0] - o[0], w[1] - o[1], w[2] - o[2]) / dt);
          if (w0.act === 'hold' && p.act !== 'hold') {
            const hips = Math.hypot(w[0] - o[0], w[1] - o[1], w[2] - o[2]);
            add(this.freed, 'hips', hips); this.note('freed', hips, where);
          }
          if (p.act === 'rise' && p.actTime < 0.5 && w0.act) for (const k of [at.calfL * 3, at.calfR * 3]) {
            const knee = Math.hypot(w[k] - o[k] - w[0] + o[0], w[k + 1] - o[k + 1] - w[1] + o[1], w[k + 2] - o[k + 2] - w[2] + o[2]);
            add(this.freed, 'knee', knee); this.note('knee', knee, where);
          }
        }
        const step = this.steps.get(i) ?? new Float32Array(w.length);
        let snap = 0;
        for (let k = 0; k < w.length; k += 3) {
          const x = w[k] - o[k], y = w[k + 1] - o[k + 1], z = w[k + 2] - o[k + 2], on = x * step[k] + y * step[k + 1] + z * step[k + 2];
          if (on < 0) snap = Math.max(snap, -on / Math.max(Math.hypot(x, y, z), Math.hypot(step[k], step[k + 1], step[k + 2])));
          step[k] = x; step[k + 1] = y; step[k + 2] = z;
        }
        this.steps.set(i, step);
        if (raid.phase === 'raid' && p.onMat) { add(this.snapped, p.act, snap); this.note('snapped', snap, where); }
        rot[i].set(pose.rot); o.set(w); w0.x = p.x; w0.z = p.z; w0.act = p.act;
      }
      if (raid.phase === 'raid' && tick % 3 === 0) {
        const r = raid.players.find((x) => x.raider)!, clips = new Map<number, number>(), mates = raid.players.filter((p) => p.act === 'watch'), still = mates.filter((p) => troupe.actors[p.id].clip.act !== 'loco');
        for (const p of raid.players) if ((p.mate ?? -1) <= p.id) joined.delete(p.id); else if (raid.time - (joined.get(p.id) ?? (joined.set(p.id, raid.time), raid.time)) > TAKEN) {
          const at3 = (i: number, b: Bone) => { const w = troupe.actors[i].body.pose.world, k = at[b] * 3; return [w[k], w[k + 1], w[k + 2]] as const; }, sides = ['handL', 'handR'] as const;
          add(this.hands, 'linked', Math.min(...sides.flatMap((e) => sides.map((f) => { const u = at3(p.id, e), v = at3(p.mate!, f); return Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]); }))));
        }
        for (const p of mates) {
          const a = troupe.actors[p.id], w = a.body.pose.world, h = at.head * 3;
          qrot(way, 0, a.body.g, J.head * 4, 0, 0, 1);
          const off = Math.abs(Math.atan2(way[0], way[2]) - Math.atan2(r.x - w[h], r.z - w[h + 2])) * DEGREES;
          add(this.wait, 'height', w[h + 1] / skels[p.id].rest[h + 1]);
          add(this.wait, 'look', Math.min(off, 360 - off));
        }
        for (const p of still) { const { id } = troupe.actors[p.id].clip; clips.set(id, (clips.get(id) ?? 0) + 1); }
        if (still.length > 3) add(this.wait, 'alike', Math.max(...clips.values()) / still.length);
      }
      if (Math.abs(raid.struggle - this.pulls) > 0.03) this.heaved = tick;
      this.pulls = raid.struggle;
      const held = raid.players.filter((p) => p.act === 'struggle' || p.act === 'pinned'), holders = raid.players.filter((p) => p.act === 'hold' && p.actTime > 0.2);
      if (held.length && held[0].actTime > 0.15) {
        const w = troupe.actors[held[0].id].body.pose.world, side = raid.raidingSide === 0 ? 1 : -1, far = Math.max(...REACHES.map((b) => -w[at[b] * 3] * side));
        if (held[0].act !== 'pinned') this.fellAt.length = 0; else if (this.fellAt.length === 0) this.fellAt.push(w[0], w[2]); else if (held[0].actTime > SETTLED) this.beaten.push(Math.hypot(w[0] - this.fellAt[0]!, w[2] - this.fellAt[1]!));
        if (raid.low >= 1 && holders.length > 1 && (held[0].act === 'struggle' || held[0].actTime > SETTLED)) add(this.piled, held[0].act, w[1]);
        if (raid.low >= 1) for (const h of holders) if (h.actTime > 0.3 && troupe.actors[h.id].role === 'high') {
          const q = troupe.actors[raid.players.findIndex((o) => o.raider)].body.p, p = troupe.actors[h.id].body.p, n = J.head * 3, x = q[0] - q[n], z = q[2] - q[n + 2];
          add(this.covers, 'high', ((p[0] - q[n]) * x + (p[2] - q[n + 2]) * z) / (Math.hypot(x, z) || 1));
        }
        if (raid.low >= 1) for (const h of holders) if (h.actTime > 0.6) { const { body, clip } = troupe.actors[h.id], y = body.pose.world[1]; if (clip.style === 'kneel') { add(this.knelt, 'hips', y); add(this.knelt, 'knee', Math.min(body.p[J.calfL * 3 + 1], body.p[J.calfR * 3 + 1])); continue; } add(this.hung, h.tackle, y); this.note('hung', y, `${label}@${tick} ${h.id} ${h.tackle} ${troupe.actors[h.id].clip.take}`); }
        add(this.past, held[0].act, far); this.note('past', far, `${label}@${tick} ${held[0].act} ${raid.low.toFixed(2)}`);
      }
      if (held.length) for (const [k, h] of holders.entries()) {
        const lies = troupe.actors[h.id].role;
        if (raid.low > 0.6 && (lies === 'waist' || lies === 'high')) for (const [a, b] of [['foreArmL', 'handL'], ['foreArmR', 'handR']] as const) add(this.pierced, lies, clear(world[h.id], at[a], at[b], world[held[0].id]));
        const d = overlap(meat[h.id], meat[held[0].id]), name = `${holders.length} on 1`;
        add(this.pile, `raider, ${name}`, d); this.note('pile', d, `${label}@${tick} ${h.id}>${held[0].id} ${h.tackle} of ${holders.length}`);
        for (const g of holders.slice(k + 1)) { const e = overlap(meat[h.id], meat[g.id]); add(this.pile, `holders, ${name}`, e); this.note('between', e, `${label}@${tick} ${h.id}:${h.tackle} ${g.id}:${g.tackle} of ${holders.length}`); }
      }
      let deepest = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const p = raid.players[i], q = raid.players[j];
        if (!p.onMat || !q.onMat || p.act === 'hold' || q.act === 'hold' || p.act === 'blown' || q.act === 'blown' || Math.hypot(p.x - q.x, p.z - q.z) > (raid.phase === 'raid' ? 1.3 : 2.3)) continue;
        const d = overlap(meat[i], meat[j]);
        if (p.side === q.side && d > deepest) deepest = d;
        if (d > 0) { const when = raid.phase === 'raid' ? 'bump' : 'after'; add(this[when], p.side === q.side ? 'mates' : 'foes', d); this.note(when, d, `${label}@${tick} ${i}:${p.act} ${j}:${q.act}`); }
      }
      if (raid.phase === 'result') add(this.after, 'deepest between mates', deepest);
    };
  }
}

const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url));

export async function audit(seeds: readonly number[], names: readonly string[] = [...Object.keys(PILOTS), 'robot'], length = 900): Promise<Audit> {
  const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), out = new Audit(), skels = realSkeletons(), open = await sessions();
  for (const seed of seeds) for (const name of names) {
    const raid = open(seed, name === 'robot' ? -1 : 0, name === 'martyr' ? 'normal' : name === 'wrestler' ? 'easy' : 'hard', name === 'wrestler' ? 1 : 7), troupe = new Choreographer(db, skels, seed), see = out.watch(raid.view, troupe, skels, `${name}/${seed}`, rangeOf(db));
    const input: { -readonly [K in keyof Input]: Input[K] } = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
    for (let t = 1; t < length && raid.view.phase !== 'over'; t++) {
      input.moveX = input.moveZ = 0; input.attack = input.evade = false;
      if (raid.view.phase === 'raid') PILOTS[name]?.(raid.view, t, input);
      raid.step(input);
      troupe.update(raid.view, raid.view.flow / 60);
      see(t);
    }
    raid.dispose();
  }
  return out;
}

if (process.argv[1]?.endsWith('audit.ts')) {
  const seeds = (process.argv[2] ?? '1,2,3,4').split(',').map(Number), a = await audit(seeds, process.argv[3] ? process.argv[3].split(',') : undefined);
  const row = (t: Table, f = 3) => { for (const [k, l] of Object.entries(t).sort()) console.log(`  ${k.padEnd(18)} n ${String(l.length).padStart(6)}  p50 ${percentile(l, 0.5).toFixed(f)}  p95 ${percentile(l, 0.95).toFixed(f)}  p99.9 ${percentile(l, 0.999).toFixed(f)}`); };
  for (const k of ['skate', 'spin', 'jolt', 'tremble', 'neck', 'stance', 'splay', 'pile', 'self', 'bent', 'bump', 'after', 'tall', 'life', 'fly', 'past', 'piled', 'hung', 'knelt', 'covers', 'freed', 'buried', 'snapped', 'dived', 'hands', 'wait'] as const) { console.log(k); row(a[k], k === 'spin' ? 1 : 3); }
  for (const [k, l] of Object.entries(a.worst)) { console.log('worst', k); for (const w of l.slice(0, Number(process.argv[4] ?? 6))) console.log('  ', w.value.toFixed(3), w.where); }
}
