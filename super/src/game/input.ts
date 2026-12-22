import type { Input } from '../contract.ts';
import { ARROWS, KEY, LEFT, RIGHT, WASD, round, thumb } from './caps.ts';
import type { Action, Cap, Caps, Device } from './caps.ts';
import { el } from './dom.ts';

const ACTIONS: readonly Action[] = ['touch', 'dodge', 'swap'];
const KEYS: Record<string, Action> = { KeyJ: 'touch', KeyK: 'dodge', Space: 'dodge', KeyL: 'swap', Tab: 'swap' };
const MOVES: Record<string, readonly [right: number, up: number]> = {
  KeyW: [0, 1], KeyA: [-1, 0], KeyS: [0, -1], KeyD: [1, 0], ArrowUp: [0, 1], ArrowLeft: [-1, 0], ArrowDown: [0, -1], ArrowRight: [1, 0],
};
const PAD: Record<Action, readonly number[]> = { touch: [0, 2, 7], dodge: [1, 5], swap: [3, 4] };
const FACES = { xbox: ['A', 'B', 'Y'], sony: ['\u2715', '\u25CB', '\u25B3'] } as const;
const DEAD = 0.12, REACH = 46;
/** Radians the view turns for a point of mouse or thumb, and in a second at the end of a pad's stick or with a free pointer against the edge. */
const LOOK = { mouse: 0.0026, thumb: 0.0062, pad: 3.4, edge: 2.6, down: 0.75 } as const;
/** A thumb that lifts this soon, having gone no further than this, was a tap. */
const TAP = { ms: 220, points: 12 } as const;
/** Points around a button that still belong to it. */
const RIM = 16;

/** Reads touch, mouse, keys and gamepad into one stick and three buttons, the third only for a defender, in the layout's own space so a turned layout still steers true. */
export class Controls {
  readonly input: Input & { swap: boolean } = { moveX: 0, moveZ: 0, touch: false, dodge: false, swap: false };
  /** He is defending, so the buttons say and do what a defender's do. */
  guarding = false;
  turned = false;
  private device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  private arrows = false;
  private readonly lastCap: Record<Action, Cap> = { touch: KEY.KeyJ, dodge: KEY.KeyK, swap: KEY.KeyL };
  private faces: readonly [string, string, string] = FACES.xbox;
  private right = 0;
  private up = 0;
  /** Share of the usual speed the view turns at. */
  sense = 1;
  /** The pointer was let go in the middle of play. */
  onFree: () => void = () => {};
  private playing = false;
  private lookX = 0;
  private lookY = 0;
  private edge = 0;
  private heading = 0;
  private readonly lookers = new Map<number, { x: number; y: number; far: number; at: number; free: boolean }>();
  /** Which way the stick pushed, on the screen, when the view began to swing by itself. */
  private kept: number | null = null;
  private stick: { id: number; x: number; y: number } | null = null;
  private readonly fingers = new Map<number, Action>();
  private readonly keys = new Set<string>();
  /** A tap shorter than a tick still counts for one. */
  private readonly tapped = new Set<Action>();
  private readonly held = new Set<Action>();
  private readonly base = el('stick');
  private readonly knob = el('knob');
  private readonly pads: Record<Action, HTMLElement> = { touch: el('touch'), dodge: el('dodge'), swap: el('swap') };
  private readonly moveKeys = [...document.querySelectorAll<HTMLElement>('#moves kbd')];

  constructor(private readonly field: HTMLElement, private readonly changed: (caps: Caps) => void) {
    field.addEventListener('pointerdown', this.down);
    field.addEventListener('pointermove', this.move);
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) field.addEventListener(kind, this.release);
    field.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const kind of ['touchstart', 'touchmove'] as const) field.addEventListener(kind, (e) => e.preventDefault(), { passive: false });
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.hold('touch'); }, { capture: true });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || (e.target as HTMLElement).tagName === 'INPUT') return;
      const act = KEYS[e.code], way = MOVES[e.code];
      if (act) {
        this.tapped.add(act);
        this.hold('keys', act, KEY[e.code as keyof typeof KEY]);
        if ((e.target as HTMLElement).tagName !== 'BUTTON' && (act !== 'swap' || this.guarding)) e.preventDefault();
      } else if (way) {
        const arrows = e.code.startsWith('Arrow');
        if (arrows !== this.arrows || this.device !== 'keys') { this.arrows = arrows; this.device = 'keys'; this.tell(); }
        if (arrows) e.preventDefault();
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    document.addEventListener('pointerlockchange', () => { if (this.playing && !document.pointerLockElement) this.onFree(); });
    this.tell();
  }

  get caps(): Caps {
    const { device } = this;
    if (device === 'touch') return { device, move: [thumb('left thumb')], touch: thumb(this.guarding ? 'Tackle' : 'Touch'), dodge: thumb(this.guarding ? 'Hop back' : 'Dodge'), swap: thumb('Switch') };
    if (device === 'pad') return { device, move: [round('L')], touch: round(this.faces[0]), dodge: round(this.faces[1]), swap: round(this.faces[2]) };
    return { device, move: this.arrows ? ARROWS : WASD, touch: this.lastCap.touch, dodge: this.lastCap.dodge, swap: this.lastCap.swap };
  }

  guard(on: boolean): void {
    if (on === this.guarding) return;
    this.guarding = on;
    this.tell();
  }

  private hold(device: Device, act?: Action, cap?: Cap): void {
    if (device === this.device && (!act || !cap || this.lastCap[act] === cap)) return;
    this.device = device;
    if (act && cap) this.lastCap[act] = cap;
    this.tell();
  }

  private tell(): void {
    this.moveKeys.forEach((k, i) => { k.textContent = (this.arrows ? ARROWS : WASD)[i].face; });
    this.changed(this.caps);
  }

  /** Play has the pointer, a menu does not. Where a page may not hold it, the pointer turns the view as it moves and goes on turning it at the edge. */
  play(on: boolean): void {
    this.playing = on;
    if (!on) { if (document.pointerLockElement) document.exitPointerLock(); }
    else this.seize();
  }

  private seize(): void {
    if (this.device === 'touch' || document.pointerLockElement) return;
    try { (this.field.requestPointerLock() as unknown as Promise<void> | undefined)?.catch(() => undefined); } catch { return; }
  }

  /** How far to turn the view since the last frame, in radians. */
  look(dt: number): readonly [right: number, down: number] {
    const pad = this.pad(), bend = (v: number): number => (Math.abs(v) < DEAD ? 0 : v * Math.abs(v)), k = LOOK.pad * dt;
    const right = (this.lookX + bend(pad?.axes[2] ?? 0) * k + this.edge * LOOK.edge * dt) * this.sense, down = (this.lookY + bend(pad?.axes[3] ?? 0) * k * 0.6) * this.sense * LOOK.down;
    this.lookX = this.lookY = 0;
    return [right, down];
  }

  clear(): void {
    this.lookers.clear();
    this.kept = null;
    this.lookX = this.lookY = this.edge = 0;
    this.keys.clear();
    this.fingers.clear();
    this.tapped.clear();
    this.stick = null;
    this.right = this.up = 0;
    this.rest();
  }

  /** The stick waits, faint, where a thumb usually lands. */
  private rest(): void {
    this.base.classList.remove('on');
    this.base.style.translate = '';
    this.knob.style.translate = '0 0';
  }

  /** Page point to layout point. */
  private place(e: PointerEvent): [number, number] {
    return this.turned ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY];
  }

  private readonly down = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      this.seize();
      const right = e.button === 2, act: Action = right ? 'dodge' : 'touch';
      this.fingers.set(right ? -2 : -1, act);
      this.tapped.add(act);
      this.hold('keys', act, right ? RIGHT : LEFT);
      return;
    }
    this.field.setPointerCapture(e.pointerId);
    const [x, y] = this.place(e), wide = this.turned ? innerHeight : innerWidth;
    if (x < wide * 0.45) {
      this.stick = { id: e.pointerId, x, y };
      this.base.style.translate = `${x}px ${y}px`;
      this.base.classList.add('on');
      this.knob.style.translate = '0 0';
      return;
    }
    let act: Action = 'touch';
    for (const a of ACTIONS) if ((a !== 'swap' || this.guarding) && this.outside(a, x, y) < this.outside(act, x, y)) act = a;
    const free = this.outside(act, x, y) > RIM;
    this.lookers.set(e.pointerId, { x, y, far: 0, at: e.timeStamp, free });
    if (free) return;
    this.fingers.set(e.pointerId, act);
    this.tapped.add(act);
  };

  private readonly move = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      this.lookX += e.movementX * LOOK.mouse;
      this.lookY += e.movementY * LOOK.mouse;
      const at = e.clientX / innerWidth;
      this.edge = document.pointerLockElement ? 0 : at > 0.94 ? (at - 0.94) / 0.06 : at < 0.06 ? (at - 0.06) / 0.06 : 0;
      return;
    }
    const s = this.stick, [x, y] = this.place(e), l = this.lookers.get(e.pointerId);
    if (l) {
      this.lookX += (x - l.x) * LOOK.thumb;
      this.lookY += (y - l.y) * LOOK.thumb;
      l.far += Math.hypot(x - l.x, y - l.y);
      l.x = x; l.y = y;
    }
    if (!s || s.id !== e.pointerId) return;
    let dx = x - s.x, dy = y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > REACH) {
      const k = REACH / d;
      s.x += dx * (1 - k); s.y += dy * (1 - k);
      dx *= k; dy *= k;
      this.base.style.translate = `${s.x}px ${s.y}px`;
    }
    this.knob.style.translate = `${dx}px ${dy}px`;
    this.right = dx / REACH;
    this.up = -dy / REACH;
  };

  /** Distance from a button's rim. Anywhere else on the right turns the view, and a tap there touches. */
  private outside(act: Action, x: number, y: number): number {
    const p = this.pads[act], r = p.offsetWidth / 2;
    return Math.hypot(x - p.offsetLeft - r, y - p.offsetTop - r) - r;
  }

  private readonly release = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      if (e.type === 'pointerup') this.fingers.delete(e.button === 2 ? -2 : -1);
      return;
    }
    if (this.stick?.id === e.pointerId) {
      this.stick = null;
      this.right = this.up = 0;
      this.rest();
    }
    const l = this.lookers.get(e.pointerId);
    if (l?.free && e.type === 'pointerup' && l.far < TAP.points && e.timeStamp - l.at < TAP.ms) this.tapped.add('touch');
    this.lookers.delete(e.pointerId);
    this.fingers.delete(e.pointerId);
  };

  private pad(): Gamepad | null {
    for (const p of navigator.getGamepads?.() ?? []) if (p?.connected) return p;
    return null;
  }

  /** True while the pad's button for the main choice on a screen is down. */
  get confirm(): boolean {
    const p = this.pad();
    return !!p && (p.buttons[0]?.pressed || p.buttons[9]?.pressed) === true;
  }

  /** `yaw` is the camera's heading, which the stick is read against. While the view is `swinging` by itself, a stick held through it goes on meaning what it meant. */
  read(yaw: number, swinging = false): Input {
    let { right, up } = this;
    this.held.clear();
    for (const act of this.fingers.values()) this.held.add(act);
    for (const k of this.keys) {
      if (KEYS[k]) this.held.add(KEYS[k]);
      const way = MOVES[k];
      if (way) { right += way[0]; up += way[1]; }
    }
    const pad = this.pad();
    if (pad) {
      const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
      let used = Math.hypot(x, y) > 0.3;
      right += x;
      up -= y;
      for (const act of ACTIONS) if (PAD[act].some((i) => pad.buttons[i]?.pressed)) { this.held.add(act); used = true; }
      if (used && this.device !== 'pad') {
        this.faces = /sony|dual(sense|shock)|playstation|054c/i.test(pad.id) ? FACES.sony : FACES.xbox;
        this.hold('pad');
      }
    }
    const length = Math.hypot(right, up);
    const push = length < DEAD ? 0 : Math.min(1, (length - DEAD) / (0.8 - DEAD)) / length;
    const way = Math.atan2(right, up), last = this.kept;
    if (!push || (last !== null && Math.abs(Math.atan2(Math.sin(way - last), Math.cos(way - last))) > 0.6)) this.kept = null;
    else if (last === null && swinging) this.kept = way;
    if (this.kept === null) this.heading = yaw;
    const i = this.input, c = Math.cos(this.heading), s = Math.sin(this.heading);
    i.aim = yaw;
    this.moveKeys.forEach((k, n) => k.classList.toggle('down', [up > DEAD, right < -DEAD, up < -DEAD, right > DEAD][n]));
    right *= push; up *= push;
    i.moveX = c * up - s * right;
    i.moveZ = s * up + c * right;
    for (const act of ACTIONS) {
      i[act] = this.held.has(act) || this.tapped.has(act);
      this.pads[act].classList.toggle('down', i[act] === true);
    }
    this.tapped.clear();
    return i;
  }
}
