// One stick, four buttons, one pointer. Keyboard, mouse, gamepad and touch all end up here.
const KEY = { KeyJ: 0, KeyK: 1, Space: 2, KeyL: 3, Enter: 0, ShiftLeft: 2, ShiftRight: 2, KeyE: 1, Tab: 3, KeyQ: 3 };
const PAD = { 0: 2, 2: 0, 3: 1, 1: 3, 7: 0, 5: 1, 6: 2, 4: 3 };
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

export class Input {
  constructor(surface) {
    this.held = new Set(); this.pressed = 0; this.pad = 0; this.stick = [0, 0];
    this.pointer = null; this.mode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'key'; this.on = false;
    addEventListener('keydown', (e) => {
      if (!this.on || e.target.matches?.('input')) return;
      if (e.code in MOVE || e.code in KEY) { e.preventDefault(); this.use('key'); }
      if (!e.repeat) { this.held.add(e.code); if (e.code in KEY) this.press(KEY[e.code]); }
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => { this.held.clear(); this.stick = [0, 0]; });
    surface.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.pointer = [e.clientX, e.clientY]; });
    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || !this.on) return;
      this.use('key'); this.pointer = [e.clientX, e.clientY];
      this.press(e.button === 2 ? 1 : e.button === 1 ? 2 : 0);
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  use(mode) { if (this.mode !== mode) { this.mode = mode; this.onMode?.(mode); } }
  press(i) { this.pressed |= 1 << i; this.onPress?.(i); }
  /** Right and up on the screen, at most 1 long. */
  read() {
    let [x, y] = this.stick;
    for (const k of this.held) if (MOVE[k]) { x += MOVE[k][0]; y += MOVE[k][1]; }
    const g = navigator.getGamepads?.().find((p) => p?.connected);
    if (g) {
      const [gx, gy] = [g.axes[0] ?? 0, -(g.axes[1] ?? 0)];
      if (Math.hypot(gx, gy) > 0.2) { x += gx; y += gy; this.use('pad'); }
      let bits = 0;
      for (const b in PAD) if (g.buttons[b]?.pressed) bits |= 1 << b;
      for (const b in PAD) if (bits & ~this.pad & (1 << b)) { this.use('pad'); this.press(PAD[b]); }
      this.pad = bits;
    }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return [x, y];
  }
  take() { const p = this.pressed; this.pressed = 0; return p; }
}

/** The stick appears under the left thumb wherever it lands. Buttons fire on touch, not on release. */
export function touchControls(input, zone, knob, buttons) {
  let id = null, ox = 0, oy = 0;
  const R = 54;
  const move = (e) => {
    let dx = e.clientX - ox, dy = e.clientY - oy;
    const l = Math.hypot(dx, dy) || 1;
    // The base follows a thumb that wanders off.
    if (l > R) { const k = 1 - R / l; ox += dx * k; oy += dy * k; dx *= R / l; dy *= R / l; }
    knob.style.transform = `translate(${ox}px, ${oy}px)`;
    knob.firstElementChild.style.transform = `translate(${dx}px, ${dy}px)`;
    const p = Math.min(1, l / R), power = p < 0.16 ? 0 : Math.min(1, (p - 0.1) / 0.75), n = Math.min(l, R);
    input.stick = [dx / n * power, -dy / n * power];
  };
  zone.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || id !== null) return;
    id = e.pointerId; ox = e.clientX; oy = e.clientY;
    zone.setPointerCapture(id); input.use('touch'); knob.classList.add('on'); move(e);
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const up = (e) => { if (e.pointerId === id) { id = null; input.stick = [0, 0]; knob.classList.remove('on'); } };
  zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
  buttons.forEach((b, i) => b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType !== 'mouse') input.use('touch');
    b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 90);
    input.press(i);
  }));
}
