import { el } from './dom.ts';

export type Device = 'keys' | 'touch' | 'pad';
export type Action = 'touch' | 'dodge' | 'swap' | 'burst' | 'awaken';
export const ACTIONS: readonly Action[] = ['touch', 'dodge', 'burst', 'awaken', 'swap'];
/** What is printed on the key or button, or which half of a mouse. */
export type Cap = { readonly face: string; readonly shape: 'key' | 'mouse-left' | 'mouse-right' | 'round' | 'thumb' };
export interface Caps extends Readonly<Record<Action, Cap>> {
  readonly device: Device;
  readonly move: readonly Cap[];
}

const key = (face: string): Cap => ({ face, shape: 'key' });
export const WASD = ['W', 'A', 'S', 'D'].map(key), ARROWS = ['\u2191', '\u2190', '\u2193', '\u2192'].map(key);
export const LEFT: Cap = { face: 'Left click', shape: 'mouse-left' }, RIGHT: Cap = { face: 'Right click', shape: 'mouse-right' };
export const KEY = { KeyJ: key('J'), KeyK: key('K'), Space: key('Space'), KeyL: key('L'), Tab: key('Tab'), ShiftLeft: key('Shift'), ShiftRight: key('Shift'), KeyE: key('E') } as const;
export const round = (face: string): Cap => ({ face, shape: 'round' });
export const thumb = (face: string): Cap => ({ face, shape: 'thumb' });

/** Everything a player can do, with every way to do it, for the lists on the start and pause screens. */
export const WAYS: Record<Device, Record<'move' | Action, string>> = {
  keys: { move: '[W][A][S][D] or arrow keys', touch: '[J] or left click', dodge: '[K], [Space] or right click', swap: '[L] or [Tab]', burst: '[Shift]', awaken: '[E], when it is full' },
  touch: { move: 'Left thumb, anywhere on the left', touch: '[Touch] button, right thumb', dodge: '[Dodge] button, right thumb', swap: '[Switch] button, right thumb', burst: '[Dash] button, right thumb', awaken: '[Awaken] button, when it is full' },
  pad: { move: 'Left stick', touch: '{touch}', dodge: '{dodge}', swap: '{swap}', burst: '{burst}', awaken: '{awaken}, when it is full' },
};

function draw(cap: Cap): HTMLElement {
  const k = document.createElement('kbd');
  k.className = cap.shape;
  if (cap.shape.startsWith('mouse')) k.setAttribute('aria-label', cap.face);
  else k.textContent = cap.face;
  return k;
}

/** Writes text in which {touch}, {dodge}, {swap}, {move}, {back} and {enter} are the caps of the device in hand, and [X] is a cap reading X. Redraws all of it when the device changes. */
export class Writer {
  private readonly said = new Map<HTMLElement, string>();
  private caps: Caps | null = null;

  say(where: HTMLElement | string, text: string): void {
    const at = typeof where === 'string' ? el(where) : where;
    if (this.said.get(at) === text) return;
    this.said.set(at, text);
    this.write(at, text);
  }

  use(caps: Caps): void {
    this.caps = caps;
    document.body.dataset.device = caps.device;
    for (const [at, text] of this.said) this.write(at, text);
  }

  private write(at: HTMLElement, text: string): void {
    const { caps } = this;
    if (!caps) return;
    at.replaceChildren(...text.split(/(\{\w+\}|\[[^\]]+\])/).filter(Boolean).flatMap((part): (Node | string)[] => {
      if (part.startsWith('[')) return [draw({ face: part.slice(1, -1), shape: caps.device === 'touch' ? 'thumb' : 'key' })];
      const act = ACTIONS.find((a) => part === `{${a}}`);
      if (act) return [draw(caps[act])];
      if (part === '{enter}') return caps.device === 'keys' ? [draw(key('Enter'))] : caps.device === 'pad' ? [draw(caps.touch)] : [];
      if (part === '{move}') return caps.move.map(draw);
      if (part === '{back}') return caps.device === 'keys' ? [draw(caps.move[2]!)] : [draw(caps.move[0]!), ' back'];
      return [part];
    }));
  }
}
