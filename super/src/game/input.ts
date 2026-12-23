import type { Input } from '../contract.ts';

type Button = 'attack' | 'evade';
const BUTTONS: readonly Button[] = ['attack', 'evade'];
const KEYS: Record<string, Button> = { KeyJ: 'attack', KeyK: 'evade', Space: 'evade' };
const PAD: readonly (readonly [Button, readonly number[]])[] = [['attack', [2, 7]], ['evade', [0, 1]]];
const DEAD = 0.18, REACH = 46;
/** The evade band: its inner rim as a share of the outer, and how far up from the bottom edge it runs. */
const BAND = { inner: 0.6875, sweep: 0.86 };

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found as T;
};

/** Reads touch, mouse, keys and gamepad into one stick and two buttons, in the layout's own space so a turned layout still steers true. */
export class Controls {
  readonly input: Input = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
  touch = matchMedia('(pointer: coarse)').matches;
  turned = false;
  private right = 0;
  private up = 0;
  private stick: { id: number; x: number; y: number } | null = null;
  private readonly fingers = new Map<number, Button>();
  private readonly keys = new Set<string>();
  /** A tap shorter than a tick still counts for one. */
  private readonly tapped = new Set<Button>();
  private readonly held = new Set<Button>();
  private readonly base = el('stick');
  private readonly knob = el('knob');
  private readonly pads: Record<Button, HTMLElement> = { attack: el('attack'), evade: el('evade') };

  constructor(private readonly field: HTMLElement) {
    field.addEventListener('pointerdown', this.down);
    field.addEventListener('pointermove', this.move);
    for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) field.addEventListener(kind, this.release);
    field.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const kind of ['touchstart', 'touchmove'] as const) field.addEventListener(kind, (e) => e.preventDefault(), { passive: false });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      this.touch = false;
      this.keys.add(e.code);
      const b = KEYS[e.code];
      if (b) { this.tapped.add(b); e.preventDefault(); }
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
  }

  clear(): void {
    this.keys.clear();
    this.fingers.clear();
    this.tapped.clear();
    this.stick = null;
    this.right = this.up = 0;
    this.rest();
  }

  private rest(): void {
    this.base.classList.remove('on');
    this.base.style.translate = this.knob.style.translate = '0 0';
  }

  /** Page point to layout point. */
  private place(e: PointerEvent): [number, number] {
    return this.turned ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY];
  }

  private readonly down = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      this.touch = false;
      const b: Button = e.button === 2 ? 'evade' : 'attack';
      this.fingers.set(e.button === 2 ? -2 : -1, b);
      this.tapped.add(b);
      return;
    }
    this.touch = true;
    this.field.setPointerCapture(e.pointerId);
    const [x, y] = this.place(e), wide = this.turned ? innerHeight : innerWidth;
    if (x < wide * 0.45) {
      this.stick = { id: e.pointerId, x, y };
      this.base.style.translate = `${x}px ${y}px`;
      this.base.classList.add('on');
      this.knob.style.translate = '0 0';
      return;
    }
    const b = this.nearest(x, y);
    this.fingers.set(e.pointerId, b);
    this.tapped.add(b);
  };

  /** Every point on the right belongs to a button, so a thumb never misses. */
  private nearest(x: number, y: number): Button {
    let best: Button = 'attack', score = Infinity;
    for (const b of BUTTONS) {
      const d = this.outside(b, x, y);
      if (d < score) { score = d; best = b; }
    }
    return best;
  }

  private readonly move = (e: PointerEvent): void => {
    const s = this.stick;
    if (!s || s.id !== e.pointerId) { this.roll(e); return; }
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

  /** A thumb rolled from one button onto another presses it, so a fake can turn into a dodge without lifting. */
  private roll(e: PointerEvent): void {
    const from = this.fingers.get(e.pointerId);
    if (!from || e.pointerType === 'mouse') return;
    const [x, y] = this.place(e), to = this.nearest(x, y);
    if (to === from || this.outside(to, x, y) > 0 || this.outside(from, x, y) < 0) return;
    this.fingers.set(e.pointerId, to);
    this.tapped.add(to);
  }

  /** Distance from a button's edge, negative inside it. Attack fills the corner and evade is a band around it. */
  private outside(b: Button, x: number, y: number): number {
    const dx = (this.turned ? innerHeight : innerWidth) - x, dy = (this.turned ? innerWidth : innerHeight) - y;
    const d = Math.hypot(dx, dy), r = this.pads[b].offsetWidth;
    if (b === 'attack') return d - r;
    const inner = r * BAND.inner, over = Math.atan2(dy, dx) - BAND.sweep;
    const across = Math.max(inner - d, d - r);
    return over <= 0 ? across : Math.hypot(Math.max(0, across), d * Math.sin(Math.min(over, Math.PI / 2)));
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

  /** `yaw` is the camera's heading, which the stick is read against. */
  read(yaw: number): Input {
    const has = (...codes: string[]): number => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    let right = this.right + has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft');
    let up = this.up + has('KeyW', 'ArrowUp') - has('KeyS', 'ArrowDown');
    this.held.clear();
    for (const b of this.fingers.values()) this.held.add(b);
    for (const k of this.keys) if (KEYS[k]) this.held.add(KEYS[k]);
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      right += pad.axes[0] ?? 0;
      up -= pad.axes[1] ?? 0;
      for (const [b, ids] of PAD) if (ids.some((i) => pad.buttons[i]?.pressed)) this.held.add(b);
    }
    const length = Math.hypot(right, up);
    const push = length < DEAD ? 0 : Math.min(1, (length - DEAD) / (0.85 - DEAD)) / length;
    right *= push; up *= push;
    const i = this.input, c = Math.cos(yaw), s = Math.sin(yaw);
    i.moveX = c * up - s * right;
    i.moveZ = s * up + c * right;
    for (const b of BUTTONS) {
      i[b] = this.held.has(b) || this.tapped.has(b);
      this.pads[b].classList.toggle('down', this.held.has(b));
    }
    this.tapped.clear();
    return i;
  }
}
