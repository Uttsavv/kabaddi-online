import type { Input } from '../contract.ts';
import { ACTIONS, ARROWS, KEY, LEFT, RIGHT, WASD, round, thumb } from './caps.ts';
import type { Action, Cap, Caps, Device } from './caps.ts';
import { el } from './dom.ts';

const KEYS: Record<string, Action> = { KeyJ: 'touch', KeyK: 'dodge', Space: 'dodge', KeyL: 'swap', Tab: 'swap', ShiftLeft: 'burst', ShiftRight: 'burst', KeyE: 'awaken' };
const MOVES: Record<string, readonly [right: number, up: number]> = {
  KeyW: [0, 1], KeyA: [-1, 0], KeyS: [0, -1], KeyD: [1, 0], ArrowUp: [0, 1], ArrowLeft: [-1, 0], ArrowDown: [0, -1], ArrowRight: [1, 0],
};
const PAD: Record<Action, readonly number[]> = { touch: [0, 7], dodge: [1, 5], burst: [2, 6], awaken: [3], swap: [4] };
const FACES = {
  xbox: { touch: 'A', dodge: 'B', burst: 'X', awaken: 'Y', swap: 'LB' }, sony: { touch: '\u2715', dodge: '\u25CB', burst: '\u25A1', awaken: '\u25B3', swap: 'L1' },
} as const satisfies Record<string, Record<Action, string>>;
const DEAD = 0.12, REACH = 46;

/** Reads touch, mouse, keys and gamepad into one stick and the buttons that do something now, in the layout's own space so a turned layout still steers true. */
export class Controls {
  readonly input: Input & Record<Action, boolean> = { moveX: 0, moveZ: 0, touch: false, dodge: false, burst: false, awaken: false, swap: false };
  /** Buttons that do nothing now, so they are not on the screen and a thumb near them means another. */
  readonly off = new Set<Action>(['awaken']);
  /** He is defending, so the buttons say and do what a defender's do. */
  guarding = false;
  turned = false;
  private device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  private arrows = false;
  private readonly lastCap: Record<Action, Cap> = { touch: KEY.KeyJ, dodge: KEY.KeyK, swap: KEY.KeyL, burst: KEY.ShiftLeft, awaken: KEY.KeyE };
  private faces: Record<Action, string> = FACES.xbox;
  private right = 0;
  private up = 0;
  private stick: { id: number; x: number; y: number } | null = null;
  private readonly fingers = new Map<number, Action>();
  private readonly keys = new Set<string>();
  /** A tap shorter than a tick still counts for one. */
  private readonly tapped = new Set<Action>();
  private readonly held = new Set<Action>();
  private readonly base = el('stick');
  private readonly knob = el('knob');
  private readonly pads: Record<Action, HTMLElement> = { touch: el('touch'), dodge: el('dodge'), swap: el('swap'), burst: el('burst'), awaken: el('awaken') };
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
    this.tell();
  }

  get caps(): Caps {
    const { device } = this;
    if (device === 'touch') return { device, move: [thumb('left thumb')], touch: thumb(this.guarding ? 'Tackle' : 'Touch'), dodge: thumb(this.guarding ? 'Hop back' : 'Dodge'), swap: thumb('Switch'), burst: thumb('Dash'), awaken: thumb('Awaken') };
    if (device === 'pad') return { device, move: [round('L')], touch: round(this.faces.touch), dodge: round(this.faces.dodge), swap: round(this.faces.swap), burst: round(this.faces.burst), awaken: round(this.faces.awaken) };
    return { device, move: this.arrows ? ARROWS : WASD, ...this.lastCap };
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

  clear(): void {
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
    for (const a of ACTIONS) if (!this.off.has(a) && (a !== 'swap' || this.guarding) && this.outside(a, x, y) < this.outside(act, x, y)) act = a;
    this.fingers.set(e.pointerId, act);
    this.tapped.add(act);
  };

  private readonly move = (e: PointerEvent): void => {
    const s = this.stick;
    if (!s || s.id !== e.pointerId) return;
    const [x, y] = this.place(e);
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

  /** Distance from a button's rim. Every point on the right belongs to the nearest one, so a thumb never misses. */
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

  /** `yaw` is the camera's heading, which the stick is read against. */
  read(yaw: number): Input {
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
    const i = this.input, c = Math.cos(yaw), s = Math.sin(yaw);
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
