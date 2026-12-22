import type {} from '../game/report.ts';
import type { Bench, Tab } from './tab.ts';
import { button, copy, h, store, toast } from './ui.ts';

const json = async <T>(url: string): Promise<T> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as T;
};
const lead = (title: string, text: string): HTMLElement => h('header', { class: 'lead' }, h('h1', {}, title), h('p', {}, text));
const when = (iso: string): string => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

abstract class Page implements Tab {
  readonly sheet = h('div', { class: 'sheet' });
  readonly page = h('div', { class: 'page' }, this.sheet);
  private filled: Promise<void> | null = null;

  protected abstract fill(): Promise<void> | void;

  open(): void {
    this.filled ??= Promise.resolve(this.fill()).catch((e: unknown) => {
      this.filled = null;
      this.sheet.replaceChildren(h('p', { class: 'note' }, `Could not load: ${e instanceof Error ? e.message : String(e)}`), button('Try again', () => this.open()));
    });
  }
}

interface DesignData {
  css: string;
  tokens: readonly (readonly [name: string, value: string])[];
  game: readonly (readonly [name: string, value: string])[];
  logos: Record<string, string>;
  icons: Record<string, string>;
  previews: readonly { name: string; group: string; sub: string; body: string }[];
}
const title = (s: string): string => { const t = s.replace(/^--/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').toLowerCase(); return t[0].toUpperCase() + t.slice(1); };
const swatch = ([name, value]: readonly [string, string]): HTMLElement => {
  const s = h('button', { type: 'button', class: 'swatch', title: `Copy ${name}`, onclick: () => void copy(value, `${name} copied`) }, h('i', { style: `background:${value}` }), h('b', {}, title(name)), h('small', {}, value));
  return s;
};

export class Design extends Page {
  protected async fill(): Promise<void> {
    this.sheet.replaceChildren(lead('Design', 'Colours, type, marks and parts that every screen is built from. Tap a colour to copy it.'));
    const d = await json<DesignData>('design.json'), colour = (v: string): boolean => /^(#|rgb)/.test(v);
    const picture = (name: string, svg: string): HTMLElement => { const f = h('figure', {}, h('figcaption', {}, title(name))); f.insertAdjacentHTML('afterbegin', svg); return f; };
    const section = (name: string, note: string, ...rest: HTMLElement[]): HTMLElement => h('section', { class: 'block' }, h('h2', {}, name), h('p', { class: 'note' }, note), ...rest);
    this.sheet.append(
      section('In the new game', 'Read from the game\'s own style sheet.', h('div', { class: 'swatches' }, ...d.game.filter(([, v]) => colour(v)).map(swatch))),
      section('Palette', 'Dark theme, used by the tools.', h('div', { class: 'swatches' }, ...d.tokens.filter(([, v]) => colour(v)).map(swatch))),
      section('Type', 'Archivo for everything, narrow for display. Mukta only for the chant.', h('div', { class: 'type' }, h('p', { class: 'narrow' }, 'Super Raid 7 2'), h('p', {}, 'Seven defenders, one breath, thirty seconds.'), h('p', { class: 'chant', lang: 'hi' }, '\u0915\u092c\u0921\u094d\u0921\u0940'))),
      section('Logos', '', h('div', { class: 'art logos' }, ...Object.entries(d.logos).map(([n, s]) => picture(n, s)))),
      section('Icons', '', h('div', { class: 'art' }, ...Object.entries(d.icons).map(([n, s]) => picture(n, s)))),
      section('Parts', 'From the design system, live.', h('div', { class: 'parts' }, ...d.previews.map((p) => {
        const box = h('div', {}), root = box.attachShadow({ mode: 'open' });
        root.innerHTML = `<style>${d.css}\n:host{display:block;color:var(--ink);font-family:var(--font-ui)}</style>${p.body}`;
        for (const x of root.querySelectorAll('script')) x.remove();
        return h('article', {}, h('b', {}, title(p.name)), p.sub ? h('small', {}, p.sub) : null, box);
      }))));
  }
}

interface Entry { id: string; label?: string; date?: string; file?: string; note?: string; clip?: string; kind?: string }
interface Registry { about: string; super: readonly Entry[]; body: readonly Entry[]; clips: Record<string, readonly Entry[]>; music: readonly { file: string }[]; design: readonly Entry[] }

export class Versions extends Page {
  protected async fill(): Promise<void> {
    this.sheet.replaceChildren(lead('Versions', 'Everything that was ever in the game, newest first. Nothing is deleted.'));
    const r = await json<Registry>('versions.json'), row = (e: Entry, now = false): HTMLElement => h('li', {}, h('b', {}, e.label ?? e.clip ?? e.id), now ? h('em', {}, 'Current') : null, h('small', {}, [e.date ? when(e.date) : '', e.kind ?? '', e.file ?? ''].filter(Boolean).join('. ')), e.note ? h('p', {}, e.note) : null);
    const list = (es: readonly Entry[], now = false): HTMLElement => h('ol', { class: 'versions' }, ...[...es].reverse().map((e, i) => row(e, now && i === 0)));
    const fold = (name: string, count: number, ...rest: HTMLElement[]): HTMLElement => h('details', { class: 'section' }, h('summary', {}, name, h('small', {}, String(count))), h('div', { class: 'body' }, ...rest));
    this.sheet.append(h('section', { class: 'block' }, h('h2', {}, 'New game'), list(r.super, true)),
      h('section', { class: 'block' }, h('h2', {}, 'Design'), list(r.design)),
      h('section', { class: 'block' }, h('h2', {}, 'Old game'), fold('Players', r.body.length, list(r.body)), fold('Moves', Object.values(r.clips).flat().length, ...Object.entries(r.clips).map(([n, es]) => h('div', {}, h('h3', {}, title(n)), list(es)))), fold('Music', r.music.length, list(r.music.map(({ file }) => ({ id: file, label: title(file.split('/').pop()!.replace(/\.\w+$/, '')), file }))))));
  }
}

interface Note { at: number; about: string; text: string; sent?: boolean }
/** Remarks on what was on screen, kept here and in the page's shared data where it has any. */
export class Notes extends Page {
  private readonly box = h('textarea', { id: 'note', rows: '5', placeholder: 'What should change?', 'aria-label': 'Note', oninput: () => { store.set('draft', this.box.value); } });
  private readonly tag = h('p', { class: 'note' });
  private readonly list = h('ol', { class: 'versions' });
  private notes = store.get<Note[]>('notes', []);

  constructor(private readonly bench: Bench) { super(); }

  protected fill(): void {
    this.box.value = store.get('draft', '');
    this.sheet.append(lead('Notes', 'Write what you see. Each note remembers what was open when you came here.'),
      h('section', { class: 'block' }, this.tag, this.box, h('div', { class: 'pair' }, button('Save note', () => void this.save(), { kind: 'strong' }), button('Copy all', () => { if (this.notes.length) void copy(this.text(), 'Notes copied. Paste them in the chat.'); else toast('No notes yet'); }))), h('section', { class: 'block' }, h('h2', {}, 'Saved'), this.list));
    this.show();
  }

  override open(): void { super.open(); this.tag.textContent = `About: ${this.bench.about()}`; }

  private text(): string { return this.notes.map((n) => `- ${n.about}: ${n.text}`).join('\n'); }

  private async save(): Promise<void> {
    const text = this.box.value.trim();
    if (!text) { toast('Write something first'); this.box.focus(); return; }
    const note: Note = { at: Date.now(), about: this.bench.about(), text };
    this.notes.push(note);
    this.box.value = '';
    store.set('draft', '');
    store.set('notes', this.notes);
    this.show();
    toast('Note saved in this browser');
    if (!window.claude?.use) return;
    try {
      const db = await window.claude.use('db');
      if (!db) return;
      await db.doc(`feedback/${note.at}`).set({ markdown: `${note.about}: ${text}`, count: 1, tab: note.about, at: note.at });
      note.sent = true;
      store.set('notes', this.notes);
      this.show();
      toast('Note saved and shared');
    } catch (e) { console.warn(e); }
  }

  private show(): void {
    this.list.replaceChildren(...[...this.notes].reverse().map((n) => h('li', {}, h('b', {}, n.about), h('small', {}, `${new Date(n.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}${n.sent ? '. Shared' : ''}`), h('p', {}, n.text), button('Remove', () => { this.notes = this.notes.filter((o) => o !== n); store.set('notes', this.notes); this.show(); }, { kind: 'quiet' }))));
    if (!this.notes.length) this.list.replaceChildren(h('li', {}, h('small', {}, 'None yet.')));
  }
}

/** The workbench of the game before this one, whole, fetched only when asked for. */
export class OldGame extends Page {
  protected fill(): void {
    const open = button('Open it', () => {
      const f = h('iframe', { src: 'old.html', title: 'Old workbench' });
      this.page.replaceChildren(f);
    }, { kind: 'strong' });
    this.sheet.append(lead('Old game', 'The workbench as it was: old players, moves, arenas, sounds, videos, saved versions and the tuning that gamedata.json carries. It still works on the old game.'), h('section', { class: 'block' }, open, h('p', { class: 'note' }, 'About 40 MB, so it loads only now.')));
  }
}
