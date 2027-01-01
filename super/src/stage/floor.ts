import * as THREE from 'three';
import { COURT, type PlayerView, type Pose, type RaidView } from '../contract';
import { JOINT } from './shades';
import { OVERLAY, clamp, damp, ramp, smooth, type Shared } from './shared';

export const REACH = 2.2;
const LONG_REACH = 1.3;
const KIND = { contact: 0, print: 1, arrow: 2, lane: 3, line: 4, ring: 5, target: 6, gauge: 7 } as const;
/** How far inside a line, in metres, the raider is when it starts to warn him and when it is at its brightest. */
const WARN = [0.8, 0.15] as const;
const STRIDE = 12;
export const MARKS = 14 * 3 + 40;
/** What the simulation adds to the shared view. Absent in scripted scenes. */
type Bounds = RaidView & { readonly lobbiesOpen?: boolean; readonly owes?: boolean };
const WHITE = new THREE.Color(1, 0.95, 0.85);
const EDGE = new THREE.Color(1, 0.93, 0.8), OUT = new THREE.Color(1, 0.12, 0.05), WARNS = new THREE.Color(1, 0.02, 0.08), LINE = new THREE.Color();
const GOLD = new THREE.Color(1, 0.62, 0.05), VIOLET = new THREE.Color(0.5, 0.25, 1);
/** Where a warning ring starts, in metres outside the man it closes on, and seconds before the hands land. */
export const CLOSING = [1.1, 0.55] as const;
/** Below this share of his wind a dodge no longer keeps him safe. */
const SPENT = 0.28;
/** Seconds the ring takes to run from one man to the next as the player gets another. */
const HANDS_OVER = 0.2;

/** Everything painted on the mat, in one draw: contact shadows, the reach arc, footprints that glow as a defender coils, the dash lane and the way home. */
/** How much of the ring under the player's man is left while he holds a raider or a dive is on its way. */
const HUSHED = 0.4;

export class Floor {
  readonly mesh: THREE.Mesh;
  count = 0;
  private readonly data = new Float32Array(MARKS * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly near = new Float32Array(16);
  private home = 0;
  /** Seconds the marks still stay faint, so that a touch has the picture to itself. */
  private quiet = 0;
  private goal = 0;
  private side: number = COURT.halfWidth - COURT.lobby;
  private ring = 0;
  private lock = 0;
  private aimX = 0;
  private aimZ = 0;
  private shut = false;
  private way = 0;
  private arrow = 0;
  /** How clearly the other marks are drawn. While a tackler comes, his warning has the floor to itself. */
  private loud = 1;

  constructor(private readonly shared: Shared) {
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aAt', 'aForm', 'aTint'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...OVERLAY,
      uniforms: { uTime: shared.time },
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aForm, aTint;
        varying vec2 vP; flat varying vec4 vForm, vTint; flat varying float vKind;
        void main() {
          vP = position.xz * aForm.xy; vForm = aForm; vTint = aTint; vKind = aAt.w;
          float c = cos(aAt.z), s = sin(aAt.z);
          vec4 mv = viewMatrix * vec4(aAt.x + vP.x * c - vP.y * s, 0.008 + 0.002 * step(0.5, aAt.w), aAt.y + vP.x * s + vP.y * c, 1.0);
          mv.xyz *= 0.999;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vP; flat varying vec4 vForm, vTint; flat varying float vKind;
        void main() {
          float p = vForm.z, a = vForm.w;
          vec2 q = vP / vForm.xy;
          if (vKind < 0.5) { float d = max(0.0, 1.0 - length(q)); gl_FragColor = vec4(0.0, 0.0, 0.0, min(0.92, d * d * a)); return; }
          float v = 0.0, rim = 0.0;
          if (vKind < 1.5) {
            float r = length(q);
            v = pow(max(0.0, 1.0 - r), 1.6) * (0.55 + 0.45 * p) + smoothstep(0.10, 0.0, abs(r - 0.72 + 0.35 * p)) * p * 0.7;
          } else if (vKind < 2.5) {
            float w = fwidth(q.x) + 0.01, side = abs(q.y), wide = mix(0.26, 1.0 - q.x, step(0.0, q.x));
            v = smoothstep(wide + w, wide - w, side) * smoothstep(-1.0, -0.5, q.x);
            rim = step(0.5, vTint.a) * smoothstep(0.07 + w, 0.07 - w, wide - side);
          } else if (vKind < 3.5) {
            float along = q.x * 0.5 + 0.5, m = along * vForm.x * 2.0;
            float chev = fract(m * 1.4 - abs(q.y) * 0.8 - uTime * p);
            float w = fwidth(m * 1.4) + fwidth(q.y) + 0.02;
            v = smoothstep(1.0, 0.8, abs(q.y)) * smoothstep(0.38 - w, 0.38, chev) * smoothstep(0.58 + w, 0.58, chev) * step(0.02, chev) * step(chev, 0.98) * smoothstep(0.0, 0.35, along) * smoothstep(1.0, 0.8, along);
          } else if (vKind < 4.5) v = (exp(-q.x * q.x * 9.0) * 0.45 + smoothstep(0.2, 0.05, abs(q.x))) * smoothstep(1.0, 0.8, abs(q.y));
          else if (vKind > 6.5) {
            float r = length(q), w = fwidth(r), turn = fract(atan(q.y, q.x) * 0.15915 + 0.5);
            v = smoothstep(0.032 + w, 0.032, abs(r - 0.86)) * (turn < p ? 1.0 : 0.16) + 0.10 * smoothstep(0.30, 0.0, abs(r - 0.86)) * step(r, 0.86);
          } else if (vKind > 5.5) {
            float r = length(q), w = fwidth(r);
            float part = abs(fract(atan(q.y, q.x) * 0.63662 + 0.5) - 0.5), cut = fwidth(part) + 0.01;
            v = smoothstep(p + w, p, abs(r - 0.86)) * smoothstep(0.34 + cut, 0.34, part) + 0.10 * smoothstep(0.9, 0.2, r);
          } else {
            float r = length(q), w = fwidth(r);
            v = smoothstep(p + w, p, abs(r - 0.86)) * (0.6 + 0.4 * step(0.5, fract(atan(q.y, q.x) * 0.9549 + uTime * 0.25)));
          }
          v *= a;
          if (v < 0.003) discard;
          gl_FragColor = vec4(mix(vTint.rgb, vec3(1.3), rim) * v, vKind > 3.5 && vKind < 4.5 ? min(1.0, v) * 0.95 : v * vTint.a);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  private mark(kind: number, x: number, z: number, angle: number, half: number, wide: number, form: number, alpha: number, c: THREE.Color, gain = 1, cover = 0): void {
    if (this.count >= MARKS || alpha <= 0.004) return;
    const d = this.data, o = this.count++ * STRIDE;
    d[o] = x; d[o + 1] = z; d[o + 2] = angle; d[o + 3] = kind;
    d[o + 4] = half; d[o + 5] = wide; d[o + 6] = form; d[o + 7] = alpha;
    d[o + 8] = c.r * gain; d[o + 9] = c.g * gain; d[o + 10] = c.b * gain; d[o + 11] = cover;
  }

  private contact(x: number, z: number, h: number, size: number, dark: number, fall: number): void {
    const s = size + h * 0.35;
    this.mark(KIND.contact, x, z, 0, s, s, 0, dark / (1 + h * fall), WHITE);
  }

  clear(): void {
    this.near.fill(0);
    this.lock = 0;
    this.home = 0;
    this.goal = 0;
  }

  update(raid: Bounds, poses: readonly Pose[], dt: number, follow = -1, target = -1, veil?: Readonly<Float32Array>): void {
    this.count = 0;
    const P = raid.players;
    let r: PlayerView | null = null;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world;
      if (p.raider) r = p;
      if (!w || (veil?.[i] ?? 0) > 0.5) continue;
      for (let f = 0; f < 2; f++) {
        const j = f ? JOINT.footR : JOINT.footL, t = f ? JOINT.toeR : JOINT.toeL;
        const x = (w[j]! + w[t]!) / 2, z = (w[j + 2]! + w[t + 2]!) / 2, h = Math.max(0, w[j + 1]! - 0.08);
        this.contact(x, z, h, 0.3, 1.25, 6);
      }
      this.contact(w[JOINT.hips]!, w[JOINT.hips + 2]!, Math.max(0, w[JOINT.hips + 1]! - 0.15), 0.75, 0.7, 1.1);
    }
    if (!r) return;
    const live = raid.phase === 'raid', attack = raid.raidingSide === 0 ? 1 : -1, held = r.act === 'struggle' || r.act === 'pinned';
    const depth = r.x * attack;
    const loud = this.loud = damp(this.loud, this.quiet > 0 || (raid.warning && raid.warning.eta < CLOSING[1]) ? 0 : 1, this.quiet > 0 ? 40 : 22, dt);
    this.quiet -= dt;
    const team = ramp(r.side), reach = REACH * (r.awake ? LONG_REACH : 1), time = this.shared.time.value;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world, k = i & 15;
      if (p.side === r.side) continue;
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz);
      const open = live && !held && p.onMat && !p.touched && (p.act === 'move' || p.act === 'windup' || p.act === 'tackle' || p.act === 'whiff' || p.act === 'stagger');
      this.near[k] = damp(this.near[k]!, open && d < reach ? 1 : 0, 14, dt);
      const n = this.near[k]!;
      if (P[follow] === r && i !== target) this.mark(KIND.ring, p.x, p.z, 0, 0.44, 0.44, 0.04, n * 0.55 * loud, p.set ? ramp(p.side).main : GOLD);
      if (!live || !w || !p.onMat) continue;
      if (P[follow] && !P[follow]!.raider && i !== follow) continue;
      const winding = p.act === 'windup', coil = held ? 0 : winding ? 1 : p.act === 'tackle' ? 0.7 : smooth(0.55, 1, p.intent) * 0.45 * smooth(5, 3, d);
      if (coil > 0.02) {
        const rate = p.actSpan > 0 && winding ? clamp(p.actTime / p.actSpan, 0, 1) : 0, c = ramp(p.side);
        for (let f = 0; f < 2; f++) {
          const j = f ? JOINT.toeR : JOINT.toeL;
          this.mark(KIND.print, w[j]!, w[j + 2]!, Math.atan2(-dz, -dx), 0.34 + 0.16 * rate, 0.24, rate, coil * 0.4 * loud, winding ? c.hot : c.main, 1.1 + 0.9 * rate);
        }
      }
    }
    this.lock = damp(this.lock, P[target] ? 1 : 0, P[target] ? 20 : 26, dt);
    if (P[target]) {
      this.aimX = P[target].x; this.aimZ = P[target].z;
      this.shut = P[target].set;
    }
    const steered = P[follow];
    if (this.lock > 0.02) {
      const size = 0.72 + (P[target] ? 0.45 * (1 - this.lock) : 0) + 0.02 * Math.sin(time * 9), tint = this.shut ? ramp(P[target]?.side ?? 1).main : GOLD, gain = this.shut ? 1.1 : 1.6;
      this.mark(KIND.target, this.aimX, this.aimZ, 0, size, size, this.shut ? 0.03 : 0.06, this.lock * loud, tint, gain, 0.2);
      if (steered) {
        const dx = this.aimX - steered.x, dz = this.aimZ - steered.z, d = Math.hypot(dx, dz), long = d - 0.62 - size * 0.86;
        if (long > 0.08) this.mark(KIND.line, steered.x + (dx / d) * (0.62 + long / 2), steered.z + (dz / d) * (0.62 + long / 2), Math.atan2(dz, dx) + Math.PI / 2, 0.09, long / 2, 0, this.lock * 0.8 * loud, tint, gain);
      }
    }
    this.ring = damp(this.ring, live && !held && Math.max(0, r.y) < 0.2 ? 1 : 0, 8, dt);
    const own = P[follow], mine = own === r;
    this.pass(own, poses[follow]?.world);
    if (mine) this.wind(r, attack, this.ring * (HUSHED + (1 - HUSHED) * loud));
    else this.mark(KIND.ring, r.x, r.z, 0, 0.62, 0.62, 0.03, this.ring * 0.9, team.hot, 1.2);
    if (own && own !== r && own.onMat && raid.phase !== 'over') this.wind(own, -attack, this.grip = damp(this.grip, raid.phase === 'result' ? 0 : own.act === 'hold' ? HUSHED : 1, 8, dt));
    this.warn(raid, own);
    this.dodge(raid, own, dt);
    const inner = COURT.halfWidth - COURT.lobby, far = COURT.halfLength;
    this.side = raid.lobbiesOpen ? damp(this.side, COURT.halfWidth, 9, dt) : inner;
    if (live) {
      const pulse = 0.75 + 0.25 * Math.sin(time * 16);
      const guard = own && !mine && own.onMat && own.act === 'move' ? own : null;
      for (let e = -1; e < 2; e += 2) {
        const near = Math.max(held ? 0 : smooth(...WARN, this.side - r.z * e), guard ? smooth(...WARN, this.side - guard.z * e) : 0);
        LINE.copy(EDGE).lerp(OUT, near);
        this.mark(KIND.line, (attack * far) / 2, this.side * e, Math.PI / 2, 0.16 + 0.12 * near, far / 2, 0, 0.55 + 0.45 * near * pulse, LINE, 1 + near);
      }
      const near = Math.max(held ? 0 : smooth(...WARN, far - depth), guard ? smooth(...WARN, far - guard.x * attack) : 0);
      LINE.copy(EDGE).lerp(OUT, near);
      this.mark(KIND.line, attack * far, 0, 0, 0.16 + 0.12 * near, this.side, 0, 0.55 + 0.45 * near * pulse, LINE, 1 + near);
    }
    const earned = raid.tags > 0 || raid.bonusTaken || held;
    this.goal = damp(this.goal, live && !earned && !raid.crossedBaulk && depth > 0 ? 1 : 0, 6, dt);
    this.mark(KIND.line, attack * COURT.baulk, 0, 0, 0.2, inner, 0, this.goal * 0.6, team.main, 1.5);
    if (live && raid.owes) this.mark(KIND.line, 0, 0, 0, 0.3, COURT.halfWidth, 0, smooth(1.8, 0.3, depth), OUT, 1.8);
    this.home = damp(this.home, live && earned ? 1 : 0, live ? 5 : 16, dt);
    if (this.home > 0.02) {
      this.mark(KIND.line, 0, 0, 0, 0.34, COURT.halfWidth, 0, this.home * 0.5, team.main, 1.5);
      if (depth > 0.8) this.mark(KIND.lane, r.x - (attack * depth) / 2 - attack * 0.2, r.z, attack > 0 ? Math.PI : 0, Math.max(0.2, depth / 2 - 0.3), 0.26, 2.2, this.home * 0.7 * loud * (1 - 0.85 * this.lock), team.hot, 1.2);
    }
  }

  /** The spot under the player's man, how far off his last man stood, and when the ring set off from there. */
  private readonly at = { x: 0, z: 0 };
  private readonly from = { x: 0, z: 0 };
  private since = -1;
  private grip = 1;
  private owned = -1;
  private pass(own: PlayerView | undefined, w: Float32Array | undefined): void {
    if (!own) { this.owned = -1; return; }
    const under = (k: number): number => w![JOINT.hips + k]! / 2 + (w![JOINT.toeL + k]! + w![JOINT.toeR + k]!) / 4;
    const x = w ? under(0) : own.x, z = w ? under(2) : own.z;
    if (own.id !== this.owned) {
      this.from.x = this.at.x - x; this.from.z = this.at.z - z;
      this.since = this.owned < 0 || Math.hypot(this.from.x, this.from.z) > 8 ? -HANDS_OVER : this.shared.time.value;
      this.owned = own.id;
    }
    this.at.x = x; this.at.z = z;
  }

  /** The white ring he stands in, and his stamina as how much is left of a second one round it. */
  private wind(p: PlayerView, ahead: number, alpha: number): void {
    const left = (1 - clamp((this.shared.time.value - this.since) / HANDS_OVER, 0, 1)) ** 2, x = this.at.x + this.from.x * left, z = this.at.z + this.from.z * left, long = Math.hypot(this.from.x, this.from.z) * left;
    if (left > 0.01) this.mark(KIND.line, this.at.x + this.from.x * left / 2, this.at.z + this.from.z * left / 2, Math.atan2(this.from.z, this.from.x) + Math.PI / 2, 0.14, long / 2, 0, alpha, WHITE, 1.6);
    const turn = ahead > 0 ? 0 : Math.PI, spent = p.stamina < SPENT;
    this.mark(KIND.gauge, x, z, turn, 0.62, 0.62, 1, alpha * (0.4 + 0.55 * this.loud), WHITE, 1.15);
    this.mark(KIND.gauge, x, z, turn, 0.75, 0.75, p.stamina, alpha * 0.8 * smooth(1, 0.94, p.stamina) * (0.25 + 0.75 * this.loud), spent ? OUT : WHITE, spent ? 1.6 : 0.8);
  }

  /** An arrow at the player's feet, the way he goes if he dodges now: faint while nobody comes, in the colour of the warning once somebody does. */
  private dodge(raid: RaidView, own: PlayerView | undefined, dt: number): void {
    const [x, z] = raid.escape ?? [0, 0], far = Math.hypot(x, z), w = raid.warning, soon = !!w && !w.beat && w.eta < CLOSING[1];
    if (far > 0.1) {
      const to = Math.atan2(z, x), turn = Math.atan2(Math.sin(to - this.way), Math.cos(to - this.way));
      this.way = this.arrow < 0.05 ? to : this.way + turn * (1 - Math.exp(-dt * 28));
    }
    this.arrow = damp(this.arrow, own && own.act !== 'leap' && far > 0.1 && raid.phase === 'raid' ? soon ? 1 : 0.35 * (1 - this.lock) * this.loud : 0, 16, dt);
    if (!own || this.arrow < 0.03) return;
    const half = soon ? 0.46 : 0.2, at = (soon ? 1.15 : 0.74) + half;
    this.mark(KIND.arrow, own.x + Math.cos(this.way) * at, own.z + Math.sin(this.way) * at, this.way, half, soon ? 0.4 : 0.18, 0, this.arrow, !soon ? WHITE : w.clean ? VIOLET : WARNS, soon ? w.clean ? 1.8 : 1.25 : 1, soon ? 0.9 : 0);
  }

  /** A ring that shrinks onto the player's man and meets him as the hands do: gold while his own hand would be first, red once it would not, violet when a dodge is clean. */
  private warn(raid: RaidView, own: PlayerView | undefined): void {
    const w = raid.warning, by = w ? raid.players[w.by] : undefined;
    if (!w || !own || !by || by.touched || w.eta > CLOSING[1]) return;
    const near = 1 - clamp(w.eta / CLOSING[1], 0, 1), size = 0.66 + CLOSING[0] * (1 - near), tint = w.clean ? VIOLET : w.beat ? GOLD : WARNS, gain = 2;
    this.mark(KIND.ring, own.x, own.z, 0, size, size, w.clean ? 0.07 : 0.04, 0.55 + 0.45 * near, tint, gain, 0.3);
    const dx = own.x - by.x, dz = own.z - by.z, d = Math.hypot(dx, dz), long = d - 1.1;
    this.mark(KIND.ring, by.x, by.z, 0, 0.5, 0.5, 0.06, (0.5 + 0.5 * near) * smooth(size, size + 0.5, d), tint, gain, 0.3);
    if (long > 0.1) this.mark(KIND.line, by.x + (dx / d) * (0.5 + long / 2), by.z + (dz / d) * (0.5 + long / 2), Math.atan2(dz, dx) + Math.PI / 2, 0.16, long / 2, 0, 0.45 + 0.4 * near, tint, gain);
  }

  hush(seconds: number): void { this.quiet = seconds; }

  flush(): void {
    this.geometry.instanceCount = this.count;
    this.buffer.needsUpdate = true;
  }
}
