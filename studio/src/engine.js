import { elbowPole, hingeAxis } from './poseMath.js';
// Deterministic move player. A "move" is a little scene: one or more actors,
// each with a clip track (states that crossfade), a root path, a pose overlay
// (bone turns in the actor's own frame), IK targets for hands and feet, and an
// optional foot stepper that plants feet procedurally. Everything is a pure
// function of time, so scrubbing backwards is exact.
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { mixClean } from '../../raid/src/clippose.js';
import { clampPose, restFrames } from '../../raid/src/anatomy.js';
import { SOLID, depthIn, separation, shapeOf, volumes, wrapArms } from '../../raid/src/selfcontact.js';
import { bodyMaterial, outlineMaterial, toonGradient, twoBone, rotateBoneWorld } from './athletes.js';

const D2R = Math.PI / 180;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sm = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, k) => a + (b - a) * k;

export const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const ORDER = Object.fromEntries(BONES.map((b, i) => [b, i]));

// Authoring uses compact arrays; turn them into objects once.
export function prepMove(m) {
  if (m._prep) return m;
  m.lines = m.lines || [];
  m.actors.forEach((a) => {
    a.seq = (a.seq || [[0, 'Idle_Loop']]).map((s) => {
      const [t, c, o = {}] = s;
      const clips = typeof c === 'string' ? [[c, 1]] : c;
      return { t, clips: clips.map(([n, w]) => ({ n, w })), speed: o.speed ?? 1, fade: o.fade ?? (t === 0 ? 0 : 0.2), from: o.from ?? 0, once: !!o.once, sync: o.sync !== false };
    }).sort((x, y) => x.t - y.t);
    const r = a.root || [[0, 0, 0, 0]];
    a.rootK = r.map(([t, x, z, yaw, y = 0, e]) => ({ t, x, z, yaw: yaw * D2R, y, e }));
    // pose: [[t,{bone:[p,y,r]}]] -> per-bone tracks
    if (!a.poseT) {
      a.poseT = {};
      const keys = a.pose || [];
      const bones = new Set(); keys.forEach(([, o]) => Object.keys(o).forEach((b) => bones.add(b)));
      for (const b of bones) a.poseT[b] = keys.map(([t, o]) => [t, (o[b] || [0, 0, 0]).slice()]);
    }
    a.ik = a.ik || {};
    a.osc = a.osc || {};
  });
  m._prep = true;
  return m;
}

export class Actor {
  constructor(asset, look, kit, build) {
    const root = SU.clone(asset.scene);
    this.root = root; this.bones = {}; this.mats = [];
    root.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isSkinnedMesh) {
        o.frustumCulled = false; o.castShadow = true;
        if (/SuperHero/i.test(o.name)) {
          o.material = bodyMaterial(look.mat, o.material.map, kit, o.material.aoMap);
          this.mats.push(o.material); this.body = o;
          if (look.outline) {
            const ol = new THREE.SkinnedMesh(o.geometry, outlineMaterial(0x0b0810, 0.012));
            ol.frustumCulled = false; ol.castShadow = false; o.parent.add(ol); ol.bind(o.skeleton, o.bindMatrix);
          }
        } else if (look.mat === 'spike') {
          const old = o.material;
          o.material = new THREE.MeshToonMaterial({ map: old.map, gradientMap: toonGradient(), transparent: old.transparent, alphaTest: 0.3, side: THREE.DoubleSide });
        }
      }
    });
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    for (const k in asset.clips) {
      const a = this.mixer.clipAction(asset.clips[k]);
      a.setLoop(THREE.LoopRepeat, Infinity); a.play(); a.setEffectiveWeight(0); a.timeScale = 0;
      this.actions[k] = a;
    }
    this.rest = restFrames(root, this.bones);
    const s = build || [1, 1];
    this.scale = new THREE.Vector3(s[0], s[0], s[0]); // height only: a width scale shears a bending body
    root.scale.copy(this.scale);
    this.ikw = {}; this.ikPts = {};
  }
  dispose() { this.mixer.stopAllAction(); this.root.removeFromParent(); this.mats.forEach((m) => m.dispose()); }
}

function rootAt(a, t) {
  const K = a.rootK; let i = 0;
  while (i < K.length - 1 && K[i + 1].t <= t) i++;
  const k0 = K[i], k1 = K[Math.min(i + 1, K.length - 1)];
  let u = k1.t > k0.t ? clamp((t - k0.t) / (k1.t - k0.t), 0, 1) : 0;
  if (k1.e === 's') u = sm(u); else if (k1.e === 'i') u = u * u; else if (k1.e === 'o') u = 1 - (1 - u) * (1 - u);
  let dy = k1.yaw - k0.yaw;
  const o = { x: lerp(k0.x, k1.x, u), z: lerp(k0.z, k1.z, u), yaw: k0.yaw + dy * u, y: lerp(k0.y, k1.y, u) };
  const O = a.osc;
  if (O.bob) o.y += -Math.abs(Math.sin(Math.PI * O.bob[1] * t)) * O.bob[0];
  if (O.sway) { const s = Math.sin(2 * Math.PI * O.sway[1] * t) * O.sway[0]; o.x += -Math.cos(o.yaw) * s; o.z += Math.sin(o.yaw) * s; }
  if (O.jump) for (const [t0, t1, h] of O.jump) if (t >= t0 && t <= t1) o.y += 4 * h * ((t - t0) / (t1 - t0)) * (1 - (t - t0) / (t1 - t0));
  if (a._sep) {
    const f = clamp(t * SEP_HZ, 0, a._sepN - 1), i = Math.min(Math.floor(f), a._sepN - 2), u = f - i, S = a._sep;
    o.x += lerp(S[i * 2], S[i * 2 + 2], u); o.z += lerp(S[i * 2 + 1], S[i * 2 + 3], u);
  }
  return o;
}
const fwdOf = (yaw, v) => v.set(Math.sin(yaw), 0, Math.cos(yaw));
const rightOf = (yaw, v) => v.set(-Math.cos(yaw), 0, Math.sin(yaw));

function trackAt(K, t) {
  if (t <= K[0][0]) return K[0][1];
  for (let i = 0; i < K.length - 1; i++) {
    if (t < K[i + 1][0]) {
      const u = sm((t - K[i][0]) / (K[i + 1][0] - K[i][0]));
      const a = K[i][1], b = K[i + 1][1];
      return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
    }
  }
  return K[K.length - 1][1];
}

// Precomputed from the root path only, so it is exact under scrubbing.
const HZ = 120, SEP_HZ = 30, SEP_RETURN = 0.5; // m/s a pushed-off player drifts back onto their path
function planFeet(a, dur) {
  const F = a.feet; if (!F) return;
  const n = Math.ceil(dur * HZ) + 1;
  const st = F.stance || [[-0.16, 0.06], [0.16, -0.06]];
  const stride = F.stride ?? 0.24, lift = F.lift ?? 0.09, sdur = F.dur ?? 0.16;
  const out = [new Float32Array(n * 3), new Float32Array(n * 3)];
  const fv = new THREE.Vector3(), rv = new THREE.Vector3();
  const want = (t, i, lead, r, rp) => {
    fwdOf(r.yaw, fv); rightOf(r.yaw, rv);
    const [sx, sz] = st[i];
    return [r.x + rv.x * sx + fv.x * sz + (r.x - rp.x) * HZ * lead, r.z + rv.z * sx + fv.z * sz + (r.z - rp.z) * HZ * lead];
  };
  const t0f = F.from ?? 0; const feet = [0, 1].map((i) => { const r = rootAt(a, t0f); const p = want(t0f, i, 0, r, r); return { p, s0: null, s1: null, t0: 0 }; });
  let prev = rootAt(a, 0), still = 0, last = -1;
  for (let k = 0; k < n; k++) {
    const t = k / HZ, r = rootAt(a, t);
    const v = Math.hypot(r.x - prev.x, r.z - prev.z) * HZ;
    still = v < 0.15 ? still + 1 / HZ : 0;
    for (let i = 0; i < 2; i++) {
      const f = feet[i], o = feet[1 - i];
      if (f.s0) {
        const u = (t - f.t0) / f.d;
        if (u >= 1) { f.p = f.s1; f.s0 = null; }
      } else if (!o.s0 && t >= (F.from ?? 0) && t <= (F.to ?? dur) && (last !== i || still > 0.25)) {
        const w = want(t, i, 0.11, r, prev);
        const d = Math.hypot(w[0] - f.p[0], w[1] - f.p[1]);
        if (d > stride || (still > 0.25 && d > 0.07)) { f.s0 = f.p; f.s1 = w; f.t0 = t; f.d = clamp(sdur * (0.8 + d * 0.6), 0.12, 0.3); last = i; }
      }
      let x = f.p[0], z = f.p[1], y = 0;
      if (f.s0) { const u = clamp((t - f.t0) / f.d, 0, 1), e = sm(u); x = lerp(f.s0[0], f.s1[0], e); z = lerp(f.s0[1], f.s1[1], e); y = Math.sin(Math.PI * u) * lift; }
      out[i][k * 3] = x; out[i][k * 3 + 1] = y; out[i][k * 3 + 2] = z;
    }
    prev = r;
  }
  a._feet = out; a._feetN = n;
}

export class Stage {
  constructor(scene, asset) {
    this.scene = scene; this.asset = asset; this.lanes = [];
    this.v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.q3 = new THREE.Quaternion();
    this.ANK = 0.08;
  }
  clear() { for (const L of this.lanes) for (const A of L.actors) A.dispose(); this.lanes = []; }
  // lanes: [{move, ox}] ; look, kits(team)->colors, builds(name)->[h,w]
  build(lanes, look, kitFor, buildFor) {
    this.clear();
    for (const { move, ox } of lanes) {
      prepMove(move);
      const actors = move.actors.map((d) => {
        const A = new Actor(this.asset, look, kitFor(d), buildFor(d));
        A.def = d; this.scene.add(A.root); return A;
      });
      if (!move._separated) { this.separatePaths(move, actors); move._separated = true; move.actors.forEach((d) => { d._feet = null; }); }
      for (const d of move.actors) if (d.feet && !d._feet) planFeet(d, move.dur);
      this.lanes.push({ move, ox, actors });
    }
  }
  replan(move) { move._separated = false; move.actors.forEach((d) => { d._feet = null; if (d.feet) planFeet(d, move.dur); }); }

  evalLane(L, t) {
    const { move, ox, actors } = L;
    // pass 1: clips, root, pose overlay
    for (const A of actors) this.evalBody(A, t, ox, move);
    // pass 2: IK (may read other actors' bones)
    for (const A of actors) this.evalIK(A, t, ox, actors, move);
    for (const A of actors) clampPose(A.root, A.bones, A.rest);
    if (actors.length > 1) for (const A of actors) {
      const shape = shapeOf(A.root);
      if (shape) wrapArms(A.bones, shape, actors.filter((o) => o !== A && shapeOf(o.root)).map((o) => volumes(o.bones, shapeOf(o.root))));
    }
  }

  // Two players can't stand in the same place. Before anything plays, walk the move and
  // record how far each path must move so no trunk, head or thigh is inside another
  // player's, easing back once they are clear; rootAt adds it, so feet are planned and IK reaches from where bodies are.
  separatePaths(move, actors) {
    for (const A of actors) A.def._sep = null;
    if (actors.length < 2) return;
    const n = Math.ceil(move.dur * SEP_HZ) + 1, sep = actors.map(() => new Float32Array(n * 2));
    for (let k = 0; k < n; k++) {
      const t = Math.min(move.dur, k / SEP_HZ);
      for (const A of actors) { this.evalBody(A, t, 0, move); this.ground(A); }
      actors.forEach((A, i) => { // start from last frame's offset, eased back toward the planned path
        if (!k) return;
        const dx = sep[i][k * 2 - 2], dz = sep[i][k * 2 - 1], f = Math.max(0, 1 - SEP_RETURN / SEP_HZ / (Math.hypot(dx, dz) || 1));
        A.root.position.x += dx * f; A.root.position.z += dz * f; A.root.updateMatrixWorld(true);
      });
      for (let it = 0; it < 8; it++) {
        const push = separation(actors.map((A) => A.root));
        if (push.every((p) => p.lengthSq() < 1e-8)) break;
        actors.forEach((A, i) => { A.root.position.x += push[i].x * 0.6; A.root.position.z += push[i].z * 0.6; A.root.updateMatrixWorld(true); });
      }
      actors.forEach((A, i) => { sep[i][k * 2] = A.root.position.x - A.r.x; sep[i][k * 2 + 1] = A.root.position.z - A.r.z; });
    }
    actors.forEach((A, i) => { A.def._sep = sep[i]; A.def._sepN = n; });
  }

  // Lift a body whose skin is below the mat, as the bake does (a dive or a fall lands on it).
  ground(A) {
    if (!A.skin) { A.skin = []; A.root.traverse((x) => { if (x.isSkinnedMesh) A.skin.push(x); }); }
    A.root.updateMatrixWorld(true);
    let low = Infinity;
    for (const m of A.skin) for (let i = 0; i < m.geometry.attributes.position.count; i += 7) low = Math.min(low, m.getVertexPosition(i, this.v[4]).applyMatrix4(m.matrixWorld).y);
    if (low < 0) { A.root.position.y -= low; A.root.updateMatrixWorld(true); }
  }

  evalBody(A, t, ox, move) {
    const d = A.def, S = d.seq;
    let i = 0; while (i < S.length - 1 && S[i + 1].t <= t) i++;
    for (const k in A.actions) A.actions[k].setEffectiveWeight(0);
    const cur = S[i], prev = i > 0 ? S[i - 1] : null;
    const wCur = cur.fade > 0 && prev ? sm(clamp((t - cur.t) / cur.fade, 0, 1)) : 1;
    const apply = (s, ws) => {
      if (ws <= 0) return;
      let phase = null;
      for (const c of s.clips) {
        const a = A.actions[c.n]; if (!a) continue;
        const dur = a.getClip().duration;
        let ct = s.from + (t - s.t) * s.speed;
        if (s.once) ct = clamp(ct, 0, dur - 1e-3);
        else {
          if (phase == null) phase = ((ct / dur) % 1 + 1) % 1;
          ct = s.sync ? phase * dur : ((ct % dur) + dur) % dur;
        }
        a.time = ct; a.setEffectiveWeight(a.getEffectiveWeight() + ws * c.w);
      }
    };
    apply(cur, wCur); if (prev) apply(prev, 1 - wCur);
    mixClean(A.mixer, 0);
    const r = rootAt(d, t);
    A.r = r;
    A.root.position.set(r.x + ox, r.y, r.z);
    A.root.rotation.set(0, r.yaw, 0);
    A.root.updateMatrixWorld(true);
    // pose overlay in the actor's own frame
    const pt = d.poseT; if (!pt) return;
    const [left, up, fwd] = this.v;
    fwdOf(r.yaw, fwd); rightOf(r.yaw, left).negate(); up.set(0, 1, 0);
    const names = Object.keys(pt).sort((a, b) => (ORDER[a] ?? 99) - (ORDER[b] ?? 99));
    for (const b of names) {
      const bone = A.bones[b]; if (!bone || !pt[b].length) continue;
      const [p, y, ro] = trackAt(pt[b], t);
      if (!p && !y && !ro) continue;
      this.q.setFromAxisAngle(up, y * D2R);
      this.q2.setFromAxisAngle(left, p * D2R); this.q.multiply(this.q2);
      this.q2.setFromAxisAngle(fwd, ro * D2R); this.q.multiply(this.q2);
      rotateBoneWorld(bone, this.q);
    }
  }

  resolve(spec, A, actors, ox, out) {
    const r = A.r;
    if (spec.a != null || spec.b) {
      const T = spec.a != null ? actors[spec.a] : A;
      if (spec.b) {
        T.bones[spec.b].getWorldPosition(out);
        if (spec.o) { const tr = T.r, f = fwdOf(tr.yaw, this.v[3]); out.addScaledVector(f, spec.o[2]); rightOf(tr.yaw, f); out.addScaledVector(f, spec.o[0]); out.y += spec.o[1]; }
        return T === A ? out : this.onSkin(T, out);
      }
      return this.local(T.r, spec.l, ox, out);
    }
    if (spec.l) return this.local(r, spec.l, ox, out);
    if (spec.p) return out.set(spec.p[0] + ox, spec.p[1], spec.p[2]);
    if (spec.g) return out.set(spec.g[0] + ox, this.ANK + (spec.g[2] || 0), spec.g[1]);
    if (spec.mid) {
      const P = actors[spec.mid[0]].r, Q = actors[spec.mid[1]].r;
      return out.set((P.x + Q.x) / 2 + ox + (spec.o ? spec.o[0] : 0), spec.y ?? 0.9, (P.z + Q.z) / 2 + (spec.o ? spec.o[1] : 0));
    }
    return out.set(0, 0, 0);
  }
  // A hand that takes hold of another player rests on their skin, not inside their trunk,
  // head or thighs (hands and arms may meet: a grip or a high five).
  onSkin(T, out) {
    const shape = shapeOf(T.root); if (!shape) return out;
    const vols = volumes(T.bones, shape), n = this.v[3], palm = 0.03 * T.root.scale.y;
    for (let k = 0; k < 4; k++) {
      let worst = 0, dir = null;
      for (const k of SOLID) { const d = depthIn(out, palm, vols[k], n); if (d > worst) { worst = d; dir = n.clone(); } }
      if (!dir) break;
      out.addScaledVector(dir, worst);
    }
    return out;
  }
  local(r, l, ox, out) {
    const f = fwdOf(r.yaw, this.v[3]);
    out.set(r.x + ox + f.x * l[2], l[1] + r.y, r.z + f.z * l[2]);
    rightOf(r.yaw, f); out.x += f.x * l[0]; out.z += f.z * l[0];
    return out;
  }

  evalIK(A, t, ox, actors, move) {
    const d = A.def, B = A.bones, r = A.r;
    const fw = fwdOf(r.yaw, new THREE.Vector3()), rt = rightOf(r.yaw, new THREE.Vector3());
    const tgt = new THREE.Vector3(), tB = new THREE.Vector3();
    A.ikPts = {};
    // feet from the stepper
    const base = {};
    if (d._feet) {
      const F = d.feet, from = F.from ?? 0, to = F.to ?? move.dur, ramp = F.ramp ?? 0.15;
      let w = 1; if (from > 0) w = Math.min(w, sm(clamp((t - from) / ramp, 0, 1))); if (to < move.dur) w = Math.min(w, sm(clamp((to - t) / ramp, 0, 1)));
      const k = clamp(Math.round(t * HZ), 0, d._feetN - 1);
      ['fl', 'fr'].forEach((limb, i) => { const a = d._feet[i]; base[limb] = { w, p: new THREE.Vector3(a[k * 3] + ox, this.ANK + a[k * 3 + 1], a[k * 3 + 2]) }; });
    }
    const limbs = new Set([...Object.keys(d.ik), ...Object.keys(base)]);
    for (const limb of limbs) {
      let w = 0, p = null;
      if (base[limb]) { w = base[limb].w; p = base[limb].p.clone(); }
      const K = d.ik[limb];
      if (K && K.length) {
        // find surrounding keys
        let i = 0; while (i < K.length - 1 && K[i + 1][0] <= t) i++;
        const k0 = K[i], k1 = K[Math.min(i + 1, K.length - 1)];
        let u = k1[0] > k0[0] ? sm(clamp((t - k0[0]) / (k1[0] - k0[0]), 0, 1)) : 0;
        if (t < k0[0]) u = 0;
        const w0 = k0[1] ? 1 : 0, w1 = k1[1] ? 1 : 0;
        // taking hold or letting go: the target travels between the clip's own hand and the key, and
        // the weight is full halfway, so the limb moves through space instead of slerping half a turn
        const into = !w0 && w1, out = w0 && !w1, wk = into ? sm(clamp(2 * u, 0, 1)) : out ? sm(clamp(2 - 2 * u, 0, 1)) : lerp(w0, w1, u);
        if (wk > 0.001) {
          const s0 = k0[1] || k1[1], s1 = k1[1] || k0[1];
          this.resolve(s0, A, actors, ox, tgt); this.resolve(s1, A, actors, ox, tB);
          if (into || out) {
            const own = B[(limb[0] === 'h' ? 'hand_' : 'foot_') + limb[1]].getWorldPosition(this.v[4]);
            if (into) tgt.copy(own).lerp(tB, u); else tgt.lerp(own, u);
          } else tgt.lerp(tB, u);
          if (p && w > 0) { p.lerp(tgt, wk); w = Math.max(w, wk); } else { p = tgt.clone(); w = wk; }
        }
      }
      if (!p || w < 0.001) continue;
      A.ikPts[limb] = { p, w };
      const side = limb[1] === 'l' ? -1 : 1;
      if (limb[0] === 'h') {
        const pole = elbowPole(fw, side);
        const s = limb[1];
        twoBone(B['upperarm_' + s], B['lowerarm_' + s], B['hand_' + s], p, pole, w, hingeAxis(A.rest, 'upperarm_' + s));
      } else {
        const s = limb[1];
        const foot = B['foot_' + s];
        foot.getWorldQuaternion(this.q3);
        const pole = fw.clone().addScaledVector(rt, side * 0.15).normalize();
        if (d.kneePole && d.kneePole[limb]) { const kp = d.kneePole[limb]; pole.set(0, kp[1], 0).addScaledVector(fw, kp[2]).addScaledVector(rt, kp[0]).normalize(); }
        twoBone(B['thigh_' + s], B['calf_' + s], foot, p, pole, w, hingeAxis(A.rest, 'thigh_' + s));
        // keep the sole as the clip had it so planted feet stay flat
        foot.parent.getWorldQuaternion(this.q2).invert();
        this.q.copy(this.q2).multiply(this.q3);
        foot.quaternion.slerp(this.q, w); foot.updateMatrixWorld(true);
      }
    }
  }
}
