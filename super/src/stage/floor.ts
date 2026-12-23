import * as THREE from 'three';
import { COURT, type GameEvent, type PlayerView, type Pose, type RaidView } from '../contract';
import { JOINT } from './shades';
import { OVERLAY, clamp, damp, ramp, smooth, type Shared } from './shared';

export const REACH = 2.2;
const LONG_REACH = 1.3;
const DASH = [2.6, 6] as const;
const KIND = { contact: 0, print: 1, reach: 2, lane: 3, line: 4, ring: 5 } as const;
const STRIDE = 12;
export const MARKS = 14 * 3 + 40;
/** What the simulation adds to the shared view. Absent in scripted scenes. */
type Bounds = RaidView & { readonly lobbiesOpen?: boolean };
const WHITE = new THREE.Color(1, 0.95, 0.85);
const EDGE = new THREE.Color(1, 0.93, 0.8), OUT = new THREE.Color(1, 0.12, 0.05), LINE = new THREE.Color();
const COLD = new THREE.Color(0.55, 0.62, 0.75);

/** Everything painted on the mat, in one draw: contact shadows, the reach arc, footprints that glow as a defender coils, the dash lane and the way home. */
export class Floor {
  readonly mesh: THREE.Mesh;
  readonly tagged = new Set<number>();
  count = 0;
  private readonly data = new Float32Array(MARKS * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly near = new Float32Array(16);
  private home = 0;
  private side: number = COURT.halfWidth - COURT.lobby;
  private ring = 0;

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
          float v = 0.0;
          if (vKind < 1.5) {
            float r = length(q);
            v = pow(max(0.0, 1.0 - r), 1.6) * (0.55 + 0.45 * p) + smoothstep(0.10, 0.0, abs(r - 0.72 + 0.35 * p)) * p * 0.7;
          } else if (vKind < 2.5) {
            float x = vP.x + p, r = length(vec2(x, vP.y)), s = atan(vP.y, x) * p / vForm.y;
            float w = fwidth(r) + 0.012, fade = max(0.0, 1.0 - s * s);
            v = smoothstep(0.03 + w, 0.03, abs(r - p)) * fade + smoothstep(p - 0.55, p, r) * step(r, p) * fade * 0.22;
          } else if (vKind < 3.5) {
            float along = q.x * 0.5 + 0.5, m = along * vForm.x * 2.0;
            float chev = fract(m * 1.4 - abs(q.y) * 0.8 - uTime * p);
            v = smoothstep(1.0, 0.86, abs(q.y)) * (0.10 + 0.40 * smoothstep(0.42, 0.5, chev) * smoothstep(1.0, 0.9, chev)) * smoothstep(0.0, 0.25, along) * smoothstep(1.0, 0.97, along)
              + smoothstep(0.93, 0.965, along) * smoothstep(1.0, 0.985, along) * 0.8;
          } else if (vKind < 4.5) v = (exp(-q.x * q.x * 9.0) * 0.45 + smoothstep(0.2, 0.05, abs(q.x))) * smoothstep(1.0, 0.8, abs(q.y));
          else {
            float r = length(q), w = fwidth(r);
            v = smoothstep(p + w, p, abs(r - 0.86)) * (0.6 + 0.4 * step(0.5, fract(atan(q.y, q.x) * 0.9549 + uTime * 0.25)));
          }
          v *= a;
          if (v < 0.003) discard;
          gl_FragColor = vec4(vTint.rgb * v, v * vTint.a);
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
    this.tagged.clear();
    this.near.fill(0);
    this.home = 0;
  }

  update(raid: Bounds, events: readonly GameEvent[], poses: readonly Pose[], dt: number): void {
    for (const e of events) if (e.kind === 'tag') this.tagged.add(e.target);
    this.count = 0;
    const P = raid.players;
    let r: PlayerView | null = null;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world;
      if (p.raider) r = p;
      if (!w) continue;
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
    const team = ramp(r.side), reach = REACH * (r.awake ? LONG_REACH : 1), time = this.shared.time.value;
    let best = Infinity, pick = -1;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!, w = poses[i]?.world, k = i & 15;
      if (p.side === r.side) continue;
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz);
      const open = live && !held && p.onMat && !this.tagged.has(p.id) && (p.act === 'move' || p.act === 'windup' || p.act === 'tackle' || p.act === 'whiff' || p.act === 'stagger');
      this.near[k] = damp(this.near[k]!, open ? smooth(reach + 1.5, reach, d) * (d < reach ? 1 : 0.5) : 0, 14, dt);
      const n = this.near[k]!;
      if (n > 0.02) {
        const hot = d < reach;
        this.mark(KIND.reach, r.x + (dx / d) * reach, r.z + (dz / d) * reach, Math.atan2(dz, dx), 0.62, reach * (hot ? 0.62 : 0.46), reach, n, hot ? team.hot : team.main, hot ? 1.0 : 0.6);
        if (hot && d < best) { best = d; pick = i; }
      }
      if (!live || !w || !p.onMat) continue;
      const winding = p.act === 'windup', coil = winding ? 1 : p.act === 'tackle' ? 0.7 : smooth(0.55, 1, p.intent) * 0.45 * smooth(5, 3, d);
      if (coil > 0.02) {
        const rate = p.actSpan > 0 && winding ? clamp(p.actTime / p.actSpan, 0, 1) : 0, c = ramp(p.side);
        const beat = winding ? 0.8 + 0.2 * Math.sin(time * 40) : 1;
        for (let f = 0; f < 2; f++) {
          const j = f ? JOINT.toeR : JOINT.toeL;
          this.mark(KIND.print, w[j]!, w[j + 2]!, Math.atan2(-dz, -dx), 0.42 + 0.2 * rate, 0.3, rate, coil * beat, winding ? c.hot : c.main, 1.2 + 1.6 * rate);
        }
      }
    }
    if (pick >= 0) this.mark(KIND.ring, P[pick]!.x, P[pick]!.z, 0, 0.5, 0.5, 0.05, this.near[pick & 15]!, team.hot, 1.1);
    this.ring = damp(this.ring, live && !held && Math.max(0, r.y) < 0.2 ? 1 : 0, 8, dt);
    this.mark(KIND.ring, r.x, r.z, 0, 0.5, 0.5, 0.035, this.ring * 0.4, team.main, 1);
    if (live && r.act === 'charge') {
      const l = (DASH[0] + (DASH[1] - DASH[0]) * r.charge) * (r.awake ? LONG_REACH : 1), full = r.charge > 0.97;
      this.mark(KIND.lane, r.x + (Math.cos(r.yaw) * l) / 2, r.z + (Math.sin(r.yaw) * l) / 2, r.yaw, l / 2, 0.42, 3.4, 0.5 + 0.5 * r.charge, full ? team.hot : team.main, 1.1 + r.charge);
    }
    const inner = COURT.halfWidth - COURT.lobby, far = COURT.halfLength;
    this.side = raid.lobbiesOpen ? damp(this.side, COURT.halfWidth, 9, dt) : inner;
    if (live) {
      const pulse = 0.75 + 0.25 * Math.sin(time * 16);
      for (let e = -1; e < 2; e += 2) {
        const near = smooth(1.3, 0.25, this.side - r.z * e);
        LINE.copy(EDGE).lerp(OUT, near);
        this.mark(KIND.line, (attack * far) / 2, this.side * e, Math.PI / 2, 0.16 + 0.12 * near, far / 2, 0, 0.55 + 0.45 * near * pulse, LINE, 1 + 1.6 * near);
      }
      const near = smooth(1.3, 0.25, far - depth);
      LINE.copy(EDGE).lerp(OUT, near);
      this.mark(KIND.line, attack * far, 0, 0, 0.16 + 0.12 * near, this.side, 0, 0.55 + 0.45 * near * pulse, LINE, 1 + 1.6 * near);
    }
    const earned = raid.tags > 0 || raid.bonusTaken || held;
    this.home = damp(this.home, live && earned ? 1 : 0, 5, dt);
    if (this.home > 0.02) {
      this.mark(KIND.line, 0, 0, 0, 0.34, COURT.halfWidth, 0, this.home * (0.5 + 0.2 * Math.sin(time * 5)), team.main, 1.5);
      if (depth > 0.8) this.mark(KIND.lane, r.x - (attack * depth) / 2 - attack * 0.2, r.z, attack > 0 ? Math.PI : 0, Math.max(0.2, depth / 2 - 0.3), 0.26, 2.2, this.home * 0.34, COLD, 0.8);
    }
  }

  flush(): void {
    this.geometry.instanceCount = this.count;
    this.buffer.needsUpdate = true;
  }
}
