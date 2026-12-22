// Three ways to watch. Raiding sits close behind his shoulder and always looks at the men who want him, so home is always
// toward you. Defending stands tall behind your own end. Everything between raids is television.
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

const { clamp, damp, lerp, degToRad: rad } = MathUtils;
const V = () => new Vector3();
const eye = V(), aim = V(), a = V();
const side = (team) => (team ? 1 : -1);

export class Camera extends PerspectiveCamera {
  constructor() {
    super(55, 1, 0.1, 160);
    this.eye = V().set(0, 6, 12); this.aim = V(); this.lens = 55;
    this.shake = 0; this.time = 0; this.cut = true;
    this.steady = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.panX = 0;
  }
  bump(power) { if (!this.steady) this.shake = Math.min(1, this.shake + power); }

  raid(view, h, players, r, back = 0) {
    const s = side(h.att), me = view[r.id];
    // Face the pack, but only turn a little: the stick has to keep meaning the same thing.
    let z = 0, w = 0;
    for (const p of players) if (p.team !== h.att && !p.out) { const d = Math.hypot(view[p.id].x - me.x, view[p.id].z - me.z), k = 1 / (0.6 + d * d); z += (view[p.id].z - me.z) * k; w += k; }
    this.panX = damp(this.panX, clamp((w ? z / w : 0) * 0.13, -0.32, 0.32), 2.2, this.dt);
    const home = clamp((me.vx * s - 1.2) / 2.6, 0, 1), held = r.st === 'held';
    this.flee = damp(this.flee ?? 0, held ? 0.35 : h.touches || home ? Math.max(home, h.touches ? 0.45 : 0) : 0, 2.6, this.dt);
    const f = this.flee, tall = this.aspect < 1;
    const far = lerp(tall ? 3.3 : 2.75, tall ? 5 : 4.3, f) + back, up = lerp(1.82, 2.5, f) + back * 0.35 + (tall ? 0.35 : 0);
    const off = lerp(tall ? 0.28 : 0.62, 0.15, f), ang = this.panX;
    const fx = -s * Math.cos(ang), fz = Math.sin(ang);
    eye.set(me.x - fx * far + -fz * off, up, me.z - fz * far + fx * off);
    const look = lerp(2.4, 1.1, f), over = off * 0.75;
    aim.set(me.x + fx * look - fz * over, lerp(tall ? 0.75 : 1.02, 0.75, f), me.z + fz * look + fx * over);
    return lerp(58, 60, f);
  }
  defend(view, h, me, r) {
    const s = side(1 - h.att), at = me.id >= 0 ? view[me.id] : { x: s * 5, z: 0 }, ra = r ? view[r.id] : { x: 0, z: 0 };
    const tall = this.aspect < 1;
    const z = lerp(ra.z, at.z, 0.5), x = lerp(ra.x, at.x, 0.45);
    eye.set(clamp(Math.abs(x) + (tall ? 6.2 : 5.4), 7, 11.4) * s, tall ? 5.6 : 4.3, z * 0.7);
    aim.set(x - s * (tall ? 0.6 : 0.9), 0.35, z * 0.86);
    return tall ? 56 : 48;
  }
  wide(focus, t) {
    eye.set(focus.x * 0.5 + 1.6 * Math.sin(t * 0.16), 3.9, 9.2);
    aim.set(focus.x * 0.85, 0.7, focus.z * 0.5 - 0.3);
    return 42;
  }
  replay(p, s, t) {
    eye.set(p.x * 0.8 + 2.6 * Math.sin(t * 0.3), 1.15, p.z + s * 4.4);
    aim.set(p.x, 0.75, p.z);
    return 40;
  }
  /** Low and close on the man of the moment. */
  hero(p, t, s) {
    const ang = p.yaw + 0.5 * s + t * 0.22;
    eye.set(p.x + Math.cos(ang) * 3.0, 0.85, p.z + Math.sin(ang) * 3.0);
    aim.set(p.x, 1.05, p.z);
    return 42;
  }
  intro(t) {
    const u = MathUtils.smootherstep(t, 0, 4.2), ang = lerp(0.35, Math.PI / 2, u), d = lerp(9.6, 9.3, u);
    eye.set(Math.cos(ang) * d, lerp(1.5, 4.4, u), Math.sin(ang) * d);
    aim.set(0, lerp(1.2, 0.3, u), 0);
    return lerp(44, 58, u);
  }
  /** Glides to the shot chosen this frame. `stiff` is how tightly it follows. */
  settle(lens, dt, stiff = 6) {
    this.time += dt;
    const k = this.cut ? 1 : 1 - Math.exp(-stiff * dt);
    this.cut = false;
    this.eye.lerp(eye, k);
    this.aim.lerp(aim, Math.min(1, k * 1.25));
    this.lens += (lens - this.lens) * k;
    // Narrow screens open the lens until the court still fits.
    this.fov = this.aspect < 1.2 ? clamp(2 * Math.atan(Math.tan(rad(this.lens) / 2) * Math.pow(1.2 / this.aspect, 0.42)) * 180 / Math.PI, 30, 82) : this.lens;
    this.position.copy(this.eye);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    const q = this.shake * this.shake * 0.11, t = this.time * 38;
    this.position.add(a.set(Math.sin(t) * q, Math.sin(t * 1.3 + 2) * q, Math.sin(t * 0.9 + 4) * q));
    this.lookAt(this.aim);
    this.updateProjectionMatrix();
    this.updateMatrixWorld();
  }
}
