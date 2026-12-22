const PATHS = {
  players: '<circle cx="12" cy="7" r="4"/><path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
  moves: '<circle cx="14" cy="4.5" r="2"/><path d="m5 11 4-3 4 1.5 2 3 4 1M11 13l-2 3-5 1M11 13l3 3-1 5"/>',
  raid: '<rect x="2.5" y="5" width="19" height="14" rx="1"/><path d="M12 5v14M6.5 5v14M17.5 5v14"/>',
  effects: '<path d="m12 3 1.9 5.6L19.5 7l-2.6 5 2.6 5-5.6-1.6L12 21l-1.9-5.6L4.5 17l2.6-5-2.6-5 5.6 1.6Z"/>',
  sounds: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  mute: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  court: '<path d="M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6"/>',
  design: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.5-.8 1.5-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7H16a6 6 0 0 0 6-6c0-4.9-4.5-8.4-10-8.4Z"/>',
  versions: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  notes: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  old: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  play: '<path d="M7 4.5 19 12 7 19.5Z"/>', pause: '<path d="M8 5v14M16 5v14"/>', back: '<path d="M18 5v14L8 12ZM6 5v14"/>', next: '<path d="M6 5v14l10-7ZM18 5v14"/>',
  first: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', loop: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h.01M15 15h.01M15 9h.01M9 15h.01"/>',
} as const;
export type IconName = keyof typeof PATHS;
export const icon = (name: IconName): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;

type Child = Node | string | null | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string | boolean | ((e: never) => void)>> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (v === true) e.setAttribute(k, '');
    else if (typeof v === 'string') e.setAttribute(k, v);
  }
  e.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return e;
}

export function button(label: string, on: () => void, { kind = '', glyph, title }: { kind?: string; glyph?: IconName; title?: string } = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: `btn ${kind}`, onclick: on, ...(title ? { title, 'aria-label': title } : {}) });
  if (glyph) b.innerHTML = icon(glyph);
  if (label) b.append(h('span', {}, label));
  return b;
}

export interface Control<T> { readonly el: HTMLElement; set(v: T): void }

export function choice<T extends string | number>(label: string, options: readonly (readonly [T, string])[], value: T, on: (v: T) => void): Control<T> {
  const set = (v: T): void => { buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v))); };
  const buttons = options.map(([v, name]) => h('button', { type: 'button', onclick: () => { set(v); on(v); } }, name));
  set(value);
  return { el: h('div', { class: 'row' }, label ? h('span', { class: 'label' }, label) : null, h('div', { class: options.length > 5 ? 'seg six' : 'seg', role: 'group', ...(label ? { 'aria-label': label } : {}) }, ...buttons)), set };
}

export function toggle(label: string, value: boolean, on: (v: boolean) => void): Control<boolean> {
  const box = h('input', { type: 'checkbox', role: 'switch', onchange: () => on(box.checked) });
  box.checked = value;
  return { el: h('label', { class: 'row toggle' }, h('span', { class: 'label' }, label), box), set: (v) => { box.checked = v; } };
}

export interface SliderShape { min: number; max: number; step: number; unit?: string; base?: number }
export function slider(label: string, { min, max, step, unit = '', base }: SliderShape, value: number, on: (v: number) => void): Control<number> {
  const places = Math.max(0, Math.min(3, -Math.floor(Math.log10(step) + 1e-9)));
  const range = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label, oninput: () => { show(); on(Number(range.value)); } });
  const out = h('output', {}), reset = h('button', { type: 'button', class: 'reset', title: `Back to ${base}`, 'aria-label': `Reset ${label}`, onclick: () => { set(base!); on(base!); } });
  reset.innerHTML = icon('first');
  const el = h('div', { class: 'row slide' }, h('span', { class: 'label' }, label), range, out, base === undefined ? null : reset);
  const show = (): void => {
    const v = Number(range.value);
    out.textContent = `${v.toFixed(places)}${unit}`;
    el.classList.toggle('changed', base !== undefined && Math.abs(v - base) > step * 0.4);
    range.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`);
  };
  const set = (v: number): void => { range.value = String(v); show(); };
  set(value);
  return { el, set };
}

export function select<T extends string | number>(label: string, options: readonly (readonly [T, string])[], value: T, on: (v: T) => void): Control<T> {
  const box = h('select', { 'aria-label': label, onchange: () => on(options[box.selectedIndex][0]) }, ...options.map(([, name]) => h('option', {}, name)));
  const set = (v: T): void => { box.selectedIndex = options.findIndex(([o]) => o === v); };
  set(value);
  return { el: h('label', { class: 'row' }, h('span', { class: 'label' }, label), box), set };
}

export function section(title: string, ...children: Child[]): HTMLDetailsElement {
  return h('details', { class: 'section', open: true }, h('summary', {}, title), h('div', { class: 'body' }, ...children));
}
export const closed = (d: HTMLDetailsElement): HTMLDetailsElement => { d.open = false; return d; };

export interface Item { id: string; name: string; hint?: string; badge?: string; tone?: string }
export interface Group { name: string; items: readonly Item[] }

/** The list on the left. On a phone it is a sheet behind a bar with the current name. */
export class Library {
  readonly el = h('div', { class: 'library' });
  readonly bar: HTMLElement;
  private readonly rows = new Map<string, HTMLElement>();
  private readonly order: Item[];
  private readonly title = h('b', {});
  private readonly sub = h('small', {});
  current = '';

  constructor(private readonly what: string, groups: readonly Group[], private readonly on: (id: string) => void) {
    this.order = groups.flatMap((g) => g.items);
    const find = groups.length > 3 ? h('input', { type: 'search', placeholder: `Find ${what}`, 'aria-label': `Find ${what}`, id: `find-${what.replace(/\W/g, '-')}`, oninput: () => {
      const q = find!.value.trim().toLowerCase();
      for (const i of this.order) this.rows.get(i.id)!.hidden = !`${i.name} ${i.hint ?? ''}`.toLowerCase().includes(q);
      for (const g of this.el.querySelectorAll<HTMLElement>('.group')) g.hidden = !g.querySelector('.item:not([hidden])');
    } }) : null;
    this.el.append(h('header', {}, h('b', {}, what[0].toUpperCase() + what.slice(1)), button('', () => this.open(false), { glyph: 'close', title: 'Close the list', kind: 'quiet' })));
    if (find) this.el.append(find);
    for (const g of groups) this.el.append(h('div', { class: 'group' }, h('h3', {}, g.name), ...g.items.map((i) => {
      const row = h('button', { type: 'button', class: 'item', onclick: () => { this.open(false); this.pick(i.id); } }, i.badge ? h('i', { 'data-tone': i.tone ?? '' }, i.badge) : null, h('span', {}, i.name), i.hint ? h('small', {}, i.hint) : null);
      this.rows.set(i.id, row);
      return row;
    })));
    const now = h('button', { type: 'button', class: 'now', onclick: () => this.open(true) }, h('span', {}, this.title, this.sub));
    now.insertAdjacentHTML('beforeend', icon('down'));
    this.bar = h('div', { class: 'picker' }, button('', () => this.move(-1), { glyph: 'left', title: 'Previous' }), now, button('', () => this.move(1), { glyph: 'right', title: 'Next' }));
  }

  open(on: boolean): void { document.body.classList.toggle('listing', on); if (on) this.rows.get(this.current)?.scrollIntoView({ block: 'center' }); }

  show(id: string): void {
    this.rows.get(this.current)?.removeAttribute('aria-current');
    this.current = id;
    const i = this.order.find((o) => o.id === id), row = this.rows.get(id);
    row?.setAttribute('aria-current', 'true');
    if (row && this.el.offsetParent) {
      const a = row.offsetTop, { scrollTop, clientHeight } = this.el;
      if (a < scrollTop + 40 || a > scrollTop + clientHeight - 60) this.el.scrollTop = a - clientHeight / 2;
    }
    this.title.textContent = i?.name ?? '';
    this.sub.textContent = i?.hint ?? this.what;
  }

  pick(id: string): void { this.show(id); this.on(id); }
  move(by: number): void {
    const i = this.order.findIndex((o) => o.id === this.current);
    this.pick(this.order[(i + by + this.order.length) % this.order.length].id);
  }
}

let fade = 0;
export function toast(text: string): void {
  const t = document.getElementById('toast')!;
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(fade);
  fade = window.setTimeout(() => t.classList.remove('on'), 2600);
}

export async function copy(text: string, done: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('This browser will not copy. Select the text instead.'); }
}

export const store = {
  get<T>(key: string, other: T): T { try { const v = localStorage.getItem(`bench.${key}`); return v ? (JSON.parse(v) as T) : other; } catch { return other; } },
  set(key: string, v: unknown): void { try { localStorage.setItem(`bench.${key}`, JSON.stringify(v)); } catch { /* full or blocked: only this visit */ } },
};
