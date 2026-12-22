import * as THREE from 'three';
import { COURT, type PlayerView, type Pose, type RaidView } from '../contract';
import { JOINT, OVERLAY, clamp, damp, smooth, type Shared } from './shared';

/** From this far a touch would land, when the view does not say whom it would go for. */
export const REACH = 1.7;
const KIND = { contact: 0, own: 1, touch: 2, threat: 3, line: 4, odds: 5 } as const;
const STRIDE = 12;
export const MARKS = 14 * 3 + 12;
const PALE = new THREE.Color(1, 0.97, 0.88);
const GOLD = new THREE.Color(1, 0.72, 0.06);
const GOING = new THREE.Color(0.1, 1, 0.3);
const ALARM = new THREE.Color(1, 0.035, 0.03);
const NEVER = new Set<PlayerView['act']>(['touched', 'bench', 'down', 'pinned', 'hold', 'celebrate', 'dejected', 'ready']);

/** What the simulation may add to the shared view, each an id or -1: whom a touch would go for now, and whose tackle arrives next. */
type Aim = Omit<RaidView, 'players'> & { readonly mark?: number; readonly tackler?: number; readonly relief?: number; readonly players: readonly (PlayerView & { readonly hold?: number })[] };

/** How surely a tackle would hold, in the three words a player is taught. */
export type Chance = 'no' | 'risky' | 'open';
export const chance = (odds: number): Chance => (odds < 0.3 ? 'no' : odds < 0.6 ? 'risky' : 'open');

/** Everything drawn on the mat, in one draw: contact shadows, three quiet foot markers and the midline when points ride on it. */
export class Floor {
  readonly mesh: THREE.Mesh;
  count = 0;
  /** Man a touch would go for now, or -1. */
  aim = -1;
  private readonly data = new Float32Array(MARKS * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly touch = new Float32Array(16);
  private readonly threat = new Float32Array(16);
  private own = 0;
  private near = 0;
  private odds = 0;
  private stake = 0;

  constructor(private readonly shared: Shared) {
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aAt', 'aForm', 'aTint'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aForm, aTint;
        varying vec2 vP; flat varying vec4 vForm; flat varying vec3 vTint; flat varying float vKind;
        void main() {
          vP = position.xz * aForm.xy; vForm = aForm; vTint = aTint.rgb; vKind = aAt.w;
          float c = cos(aAt.z), s = sin(aAt.z);
          vec4 mv = viewMatrix * vec4(aAt.x + vP.x * c - vP.y * s, 0.008 + 0.002 * step(0.5, aAt.w), aAt.y + vP.x * s + vP.y * c, 1.0);
          mv.xyz *= 0.999;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; flat varying vec4 vForm; flat varying vec3 vTint; flat varying float vKind;
        float line(float d, float half_) { float w = fwidth(d) * 0.9; return smoothstep(half_ + w, half_ - w, abs(d)); }
        void main() {
          float p = vForm.z, a = vForm.w;
          vec2 q = vP / vForm.xy;
          if (vKind < 0.5) { float d = max(0.0, 1.0 - length(q)); gl_FragColor = vec4(0.0, 0.0, 0.0, min(0.72, d * d * a)); return; }
          float r = length(vP), v = 0.0;
          if (vKind < 1.5) v = line(r - 0.42, 0.016);
          else if (vKind < 2.5) v = line(r - 0.52, 0.030) + 0.14 * smoothstep(0.52, 0.30, r);
          else if (vKind < 3.5) {
            float fill = 0.62 * p, point = vP.x - 0.62;
            v = line(r - 0.62, 0.026) + 0.50 * smoothstep(fill + 0.02, fill - 0.02, r)
              + smoothstep(0.02, -0.02, abs(vP.y) - (0.26 - point) * 0.8) * step(0.06, point) * step(point, 0.26);
          } else if (vKind > 4.5) {
            // A dial that fills from his front as the odds rise: broken and faint for no, whole and thick for open.
            float turn = abs(atan(vP.y, vP.x)) / 3.14159, on = smoothstep(p + 0.01, p - 0.01, turn), open = step(0.999, p);
            v = max(line(r - 0.72, 0.022) * 0.55 * step(0.5, fract(turn * 9.0)), line(r - 0.72, 0.045 + 0.03 * open) * on) + open * 0.22 * smoothstep(0.72, 0.3, r);
          } else v = 0.75 * line(vP.x, 0.045) + 0.26 * exp(-abs(vP.x) * 6.0) * smoothstep(1.0, 0.8, abs(q.x));
          v = min(v, 1.0) * a;
          if (v < 0.003) discard;
          gl_FragColor = vec4(vTint * v, v * 0.8);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  private mark(kind: number, x: number, z: number, angle: number, half: number, wide: number, form: number, alpha: number, c: THREE.Color): void {
    if (this.count >= MARKS || alpha <= 0.004) return;
    const d = this.data, o = this.count++ * STRIDE;
    d[o] = x; d[o + 1] = z; d[o + 2] = angle; d[o + 3] = kind;
    d[o + 4] = half; d[o + 5] = wide; d[o + 6] = form; d[o + 7] = alpha;
    d[o + 8] = c.r; d[o + 9] = c.g; d[o + 10] = c.b;
  }

  private contact(x: number, z: number, h: number, size: number, dark: number, fall: number): void {
    const s = size + h * 0.35;
    this.mark(KIND.contact, x, z, 0, s, s, 0, dark / (1 + h * fall), PALE);
  }

  clear(): void {
    this.touch.fill(0);
    this.threat.fill(0);
    this.own = this.stake = this.near = this.odds = 0;
  }

  /** `quiet` hides every marker, for shots that are not play. */
  update(raid: Aim, poses: readonly Pose[], dt: number, quiet: boolean): void {
    this.count = 0;
    this.aim = -1;
    const P = raid.players;
    let r: PlayerView | null = null;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world;
      if (p.raider) r = p;
      if (!w) continue;
      for (let f = 0; f < 2; f++) {
        const j = f ? JOINT.footR : JOINT.footL, t = f ? JOINT.toeR : JOINT.toeL;
        this.contact((w[j]! + w[t]!) / 2, (w[j + 2]! + w[t + 2]!) / 2, Math.max(0, w[j + 1]! - 0.08), 0.27, 1.1, 6);
      }
      this.contact(w[JOINT.hips]!, w[JOINT.hips + 2]!, Math.max(0, w[JOINT.hips + 1]! - 0.15), 0.75, 0.6, 1.1);
    }
    if (!r) return;
    const live = raid.phase === 'raid' && !quiet, held = r.act === 'struggle' || r.act === 'pinned';
    this.stake = damp(this.stake, live && (raid.tags > 0 || raid.bonusTaken || held) ? 1 : 0, 4, dt);
    this.mark(KIND.line, 0, 0, 0, 0.6, COURT.halfWidth, 0, this.stake * (0.85 + 0.15 * Math.sin(this.shared.time.value * 3)), PALE);

    const me = raid.me !== undefined && raid.me >= 0 ? P[raid.me] : undefined;
    if (me && me.side !== r.side) { this.guard(raid, r, me, dt, live && !held, live); return; }
    let near = REACH;
    for (const p of P) {
      if (p.side === r.side || !p.onMat || NEVER.has(p.act)) continue;
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (raid.mark === undefined ? d < near : p.id === raid.mark) { this.aim = p.id; near = d; }
    }
    if (!live || held) this.aim = -1;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, k = i & 15;
      if (p.side === r.side) continue;
      const coming = live && p.onMat && (p.act === 'windup' || p.act === 'tackle'), warn = !live || !p.onMat || p.act !== 'move' ? 0 : p.id === raid.tackler ? 0.8 : p.id === this.aim ? 0 : smooth(0.8, 1, p.intent) * 0.6;
      this.touch[k] = damp(this.touch[k]!, p.id === this.aim && !coming ? 1 : 0, 16, dt);
      this.threat[k] = damp(this.threat[k]!, coming ? 1 : warn, coming ? 24 : 12, dt);
      this.mark(KIND.touch, p.x, p.z, 0, 0.6, 0.6, 0, this.touch[k]! * 0.95, GOLD);
      const rate = p.act === 'windup' && p.actSpan > 0 ? clamp(p.actTime / p.actSpan, 0, 1) : p.act === 'tackle' ? 1 : 0;
      this.mark(KIND.threat, p.x, p.z, Math.atan2(r.z - p.z, r.x - p.x), 0.95, 0.95, rate, this.threat[k]! * 0.95, ALARM);
    }
    this.own = damp(this.own, live && !held && r.y < 0.2 ? 1 : 0, 8, dt);
    this.mark(KIND.own, r.x, r.z, 0, 0.5, 0.5, 0, this.own * 0.6, PALE);
  }

  /** While he defends: his own ring, which turns red in reach of a hand, the odds at the raider's feet, and a faint ring under whoever is better placed. */
  private guard(raid: Aim, r: PlayerView, me: PlayerView & { readonly hold?: number }, dt: number, free: boolean, live: boolean): void {
    const far = Math.hypot(me.x - r.x, me.z - r.z), up = me.onMat && !NEVER.has(me.act), reached = free && up && (raid.mark === me.id || (r.act === 'strike' && r.target === me.id && r.actTime <= r.actHit));
    this.own = damp(this.own, live && up ? 1 : 0, 10, dt);
    this.mark(reached ? KIND.touch : KIND.own, me.x, me.z, 0, 0.6, 0.6, 0, this.own * (reached ? 1 : 0.95), reached ? ALARM : PALE);
    this.near = damp(this.near, live && up && (free ? far < 4.2 : true) ? 1 : 0, 8, dt);
    const odds = me.hold ?? 0;
    this.odds = damp(this.odds, odds, 14, dt);
    const word = chance(this.odds);
    this.mark(KIND.odds, r.x, r.z, Math.atan2(me.z - r.z, me.x - r.x), 0.85, 0.85, word === 'open' ? 1 : clamp(this.odds / 0.6, 0, 0.98), this.near * (word === 'no' ? 0.75 : 1), word === 'open' ? GOING : word === 'risky' ? GOLD : PALE);
    const other = raid.relief !== undefined && raid.relief >= 0 ? raid.players[raid.relief] : undefined;
    if (live && other && Math.hypot(other.x - r.x, other.z - r.z) + 1 < far) this.mark(KIND.own, other.x, other.z, 0, 0.6, 0.6, 0, 0.35, PALE);
  }

  flush(): void {
    this.geometry.instanceCount = this.count;
    this.buffer.needsUpdate = true;
  }
}
