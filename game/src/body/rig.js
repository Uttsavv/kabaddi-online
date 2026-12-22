// Solves a whole athlete from a few targets: hips, chest, look, two hands and two feet, all in metres in the
// root's own space (+x is his left, +z is forward). It writes bone rotations straight, with no matrix updates in between.
import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three';
import { articulateHand, restFrames } from '../../../raid/src/anatomy.js';

const { clamp } = MathUtils;
const V = () => new Vector3(), Q = () => new Quaternion();
const SIDES = [['l', 1], ['r', -1]];
const FINGERS = /^(index|middle|ring|pinky|thumb)_0[123]_/;

const m = new Matrix4(), c = V(), pp = V();
/** Rotation whose x axis is `dir` and whose y axis leans toward `pole`. */
function basis(out, dir, pole) {
  pp.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (pp.lengthSq() < 1e-8) pp.set(dir.y, dir.z, dir.x).addScaledVector(dir, -(dir.y * dir.x + dir.z * dir.y + dir.x * dir.z));
  pp.normalize();
  c.crossVectors(dir, pp);
  return out.setFromRotationMatrix(m.makeBasis(dir, pp, c));
}

export class Rig {
  constructor(root) {
    this.bones = {};
    root.updateMatrixWorld(true);
    root.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.rest = restFrames(root, this.bones);
    const at = {}, inv = root.matrixWorld.clone().invert();
    for (const n in this.bones) at[n] = V().setFromMatrixPosition(this.bones[n].matrixWorld).applyMatrix4(inv);
    this.at = at;
    this.q = {}; this.p = {}; this.off = {}; this.pre = {};
    for (const n in this.bones) {
      const up = this.bones[n].parent.name;
      this.q[n] = Q(); this.p[n] = at[n].clone();
      this.off[n] = at[up] ? at[n].clone().sub(at[up]) : at[n].clone();
      this.pre[n] = this.rest[up] ? this.rest[up].clone().invert() : Q();
    }
    const dir = (a, b) => at[b].clone().sub(at[a]).normalize();
    this.limb = {};
    for (const [s] of SIDES) for (const [k, a, b, e, pole] of [['arm', 'upperarm', 'lowerarm', 'hand', V().set(0, 0, -1)], ['leg', 'thigh', 'calf', 'foot', V().set(0, 0, 1)]]) {
      const [A, B, E] = [a, b, e].map((n) => `${n}_${s}`);
      this.limb[k + s] = {
        A, B, E, l1: at[A].distanceTo(at[B]), l2: at[B].distanceTo(at[E]),
        i1: basis(Q(), dir(A, B), pole).invert(), i2: basis(Q(), dir(B, E), pole).invert(),
      };
    }
    this.palm = {};
    for (const [s, x] of SIDES) this.palm[s] = basis(Q(), V().set(x, 0, 0), V().set(0, -1, 0)).invert();
    this.curl = { l: -1, r: -1 };
    this.hipToSole = at.foot_l.y;
  }

  /** Where `child` sits once its parent has turned. */
  place(n) {
    const up = this.bones[n].parent.name;
    return this.p[n].copy(this.off[n]).applyQuaternion(this.q[up]).add(this.p[up]);
  }
  write(n) {
    const up = this.bones[n].parent.name;
    const b = this.bones[n].quaternion.copy(this.pre[n]);
    if (this.q[up]) b.multiply(t1.copy(this.q[up]).invert());
    b.multiply(this.q[n]).multiply(this.rest[n]);
  }

  torso(hip, qHip, qChest, qHead) {
    const { q, p, bones } = this;
    p.pelvis.copy(hip);
    bones.pelvis.position.copy(hip).applyQuaternion(this.pre.pelvis);
    q.pelvis.copy(qHip);
    this.write('pelvis');
    for (const [n, k] of [['spine_01', 0.3], ['spine_02', 0.66], ['spine_03', 1]]) {
      q[n].slerpQuaternions(qHip, qChest, k);
      this.place(n);
      this.write(n);
    }
    q.neck_01.slerpQuaternions(qChest, qHead, 0.45);
    this.place('neck_01'); this.write('neck_01');
    q.Head.copy(qHead);
    this.place('Head'); this.write('Head');
  }

  /** Bends a limb so its end meets `target`. The middle joint leans toward `pole`. */
  reach(key, target, pole) {
    const L = this.limb[key], { q, p } = this;
    const from = this.place(L.A);
    d.subVectors(target, from);
    const len = clamp(d.length(), Math.abs(L.l1 - L.l2) + 0.06, (L.l1 + L.l2) * 0.997);
    d.normalize();
    const x = (L.l1 * L.l1 - L.l2 * L.l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, L.l1 * L.l1 - x * x));
    side.copy(pole).addScaledVector(d, -pole.dot(d));
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1).addScaledVector(d, -d.z);
    side.normalize();
    a.copy(d).multiplyScalar(x / L.l1).addScaledVector(side, h / L.l1);
    b.copy(d).multiplyScalar((len - x) / L.l2).addScaledVector(side, -h / L.l2);
    basis(q[L.A], a, side).multiply(L.i1);
    basis(q[L.B], b, side).multiply(L.i2);
    p[L.B].copy(from).addScaledVector(a, L.l1);
    p[L.E].copy(p[L.B]).addScaledVector(b, L.l2);
    this.write(L.A);
    this.write(L.B);
    return b;
  }

  /** `palm` is the way the palm should face. The forearm shares the twist, so the wrist never wrings. */
  arm(s, target, pole, palm, bend) {
    const x = s === 'l' ? 1 : -1, { q, p } = this;
    const clav = 'clavicle_' + s, chest = q.spine_03;
    this.place(clav);
    // The shoulder blade goes a little way with the hand.
    e.subVectors(target, p[clav]).applyQuaternion(t1.copy(chest).invert()).multiplyScalar(1 / 0.7);
    t2.setFromEuler(euler.set(0, clamp(-x * e.z * 0.3, -0.35, 0.35), clamp(x * (e.y + 0.35) * 0.42, -0.45, 0.45)));
    q[clav].copy(chest).multiply(t2);
    this.write(clav);
    const L = this.limb['arm' + s], hand = 'hand_' + s;
    f.copy(this.reach('arm' + s, target, pole));
    e.copy(f).applyAxisAngle(g.crossVectors(f, palm).normalize(), bend);
    basis(q[hand], e, palm).multiply(this.palm[s]);
    // Swing-twist about the forearm.
    t1.copy(q[hand]).multiply(t2.copy(q[L.B]).invert());
    const k = t1.x * f.x + t1.y * f.y + t1.z * f.z;
    let twist = 2 * Math.atan2(k, t1.w);
    if (twist > Math.PI) twist -= 2 * Math.PI; else if (twist < -Math.PI) twist += 2 * Math.PI;
    const kept = clamp(twist, -1.5, 1.5);
    if (kept !== twist) q[hand].premultiply(t2.setFromAxisAngle(f, kept - twist));
    q[L.B].premultiply(t2.setFromAxisAngle(f, kept * 0.55));
    this.write(L.B);
    this.write(hand);
  }

  grip(s, curl) {
    if (Math.abs(curl - this.curl[s]) < 0.03) return;
    this.curl[s] = curl;
    const { bones, rest } = this;
    articulateHand((n, qw) => {
      if (FINGERS.test(n) && bones[n]) bones[n].quaternion.copy(rest[bones[n].parent.name]).invert().multiply(qw).multiply(rest[n]);
    }, s, s === 'l' ? 1 : -1, curl * 3.2, 0.09 * (1 - curl * 0.6));
  }

  leg(s, ankle, pole, qFoot, toe) {
    this.reach('leg' + s, ankle, pole);
    const foot = 'foot_' + s, ball = 'ball_' + s;
    this.q[foot].copy(qFoot);
    this.write(foot);
    this.q[ball].copy(qFoot).multiply(t1.setFromAxisAngle(X, -toe));
    this.write(ball);
  }
}
const X = new Vector3(1, 0, 0);
const a = V(), b = V(), d = V(), e = V(), f = V(), g = V(), side = V(), t1 = Q(), t2 = Q();
const euler = new Euler();
