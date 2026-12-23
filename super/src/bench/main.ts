import type { Quality } from '../contract.ts';
import { openPack } from '../game/pack.ts';
import { Sound } from '../sound/index.ts';
import { Court } from './court.ts';
import { Design, Notes, OldGame, Versions } from './pages.ts';
import { Players } from './players.ts';
import { RaidLab } from './raid.ts';
import { Sounds } from './sounds.ts';
import type { Bench, Tab } from './tab.ts';
import { Theatre } from './theatre.ts';
import { button, h, icon, store, toast } from './ui.ts';
import type { IconName } from './ui.ts';
import { World } from './world.ts';

declare const PACK_SIZE: number;

const TABS = [
  ['players', 'Players', 'players'], ['moves', 'Moves', 'moves'], ['raid', 'Raid', 'raid'], ['effects', 'Effects', 'effects'], ['sounds', 'Sounds', 'sounds'],
  ['court', 'Court', 'court'], ['design', 'Design', 'design'], ['versions', 'Versions', 'versions'], ['notes', 'Notes', 'notes'], ['old', 'Old game', 'old'],
] as const satisfies readonly (readonly [string, string, IconName])[];
type Id = (typeof TABS)[number][0];
/** On a phone the rest sit behind More. */
const FRONT: readonly Id[] = ['players', 'moves', 'raid', 'effects'];
const el = (id: string): HTMLElement => document.getElementById(id)!;
const known = (s: string): s is Id => TABS.some(([id]) => id === s);

class Shell implements Bench {
  world: World | null = null;
  quality: Quality = store.get<Quality>('quality', matchMedia('(pointer: coarse)').matches ? 'medium' : 'high');
  sounding = false;
  private readonly make: Record<Id, () => Tab> = {
    players: () => new Players(this), moves: () => new Theatre('moves'), raid: () => new RaidLab(this), effects: () => new Theatre('effects'), sounds: () => new Sounds(this),
    court: () => new Court(this), design: () => new Design(), versions: () => new Versions(), notes: () => new Notes(this), old: () => new OldGame(),
  };
  readonly tabs = new Map<Id, Tab>();
  id: Id = 'players';
  private note = '';
  private engine: Sound | null = null;
  private engineLoad: Promise<void> | null = null;
  private last = 0;
  private opening = 0;
  private dirty = true;
  private readonly links = new Map<Id, HTMLElement>();
  private readonly speaker = button('', () => void this.sound(!this.sounding), { glyph: 'mute', title: 'Sound' });
  steady = false;

  constructor() {
    const nav = el('nav');
    for (const [id, name, glyph] of TABS) {
      const a = h('a', { href: `#${id}`, ...(FRONT.includes(id) ? {} : { class: 'rest' }) });
      a.innerHTML = `${icon(glyph)}<span>${name}</span>`;
      this.links.set(id, a);
      nav.append(a);
    }
    const more = button('', () => document.body.classList.toggle('more'), { kind: 'more' });
    more.innerHTML = `${icon('more')}<span>More</span>`;
    nav.append(more);
    nav.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) document.body.classList.remove('more'); });
    el('bar').append(this.speaker);
    this.speaker.setAttribute('aria-pressed', 'false');
    addEventListener('pointerdown', (e) => { if (document.body.classList.contains('more') && !(e.target as Element).closest('#nav')) document.body.classList.remove('more'); });
    addEventListener('hashchange', () => this.route());
    document.addEventListener('keydown', (e) => {
      this.key(e);
      // The game's controls listen on the window and swallow their letters, which must only happen in a raid.
      if (!document.body.classList.contains('driving')) e.stopPropagation();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.engine?.sleep(); else if (this.sounding) this.engine?.wake(); });
    new ResizeObserver(() => this.fit()).observe(el('view'));
  }

  get tab(): Tab {
    let t = this.tabs.get(this.id);
    if (!t) this.tabs.set(this.id, (t = this.make[this.id]()));
    return t;
  }

  private key(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || !this.world) return;
    const at = e.target as HTMLElement;
    if (at.matches('input:not([type=range]):not([type=checkbox]), textarea, select')) return;
    if (/^Arrow/.test(e.code) && at.matches('input')) return;
    if (e.code === 'Space' && at.matches('button, input, summary, a')) return;
    if (/^Digit\d$/.test(e.code) && !document.body.classList.contains('driving')) { const i = (Number(e.code.slice(5)) + 9) % 10; location.hash = TABS[i][0]; return; }
    if (this.tab.key?.(e.code)) e.preventDefault();
  }

  route(): void {
    const asked = location.hash.slice(1), id = known(asked) ? asked : 'players';
    if (id === this.id && el('library').dataset.tab === id) return;
    if (id === 'notes') this.note = this.describe();
    this.tab.leave?.();
    this.id = id;
    this.mount();
  }

  private mount(): void {
    const t = this.tab, { id } = this;
    document.body.classList.remove('listing', 'more');
    document.body.dataset.tab = id;
    document.body.classList.toggle('paged', t.page !== undefined);
    document.body.classList.toggle('listed', t.library !== undefined);
    for (const [k, a] of this.links) if (k === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    el('library').dataset.tab = id;
    el('library').replaceChildren(...(t.library ? [t.library.el] : []));
    el('picker').replaceChildren(...(t.library ? [t.library.bar] : []));
    el('side').replaceChildren(...(t.side ? [t.side] : []));
    el('side').scrollTop = 0;
    el('foot').replaceChildren(...(t.foot ? [t.foot] : []));
    el('over').replaceChildren(...(t.over ? [t.over] : []));
    el('page').replaceChildren(...(t.page ? [t.page] : []));
    document.title = `${TABS.find(([k]) => k === id)![1]}, Kabaddi workbench`;
    if (t.library) t.library.show(t.library.current);
    if ('open' in t) (t as Tab & { open(): void }).open();
    if (this.world) this.world.sound = this.sounding && !t.page ? this.engine : null;
    if (this.sounding && t.page && id !== 'sounds') this.engine?.sleep(); else if (this.sounding) this.engine?.wake();
    this.fit();
    this.enter();
  }

  private enter(): void {
    const w = this.world;
    if (!w) return;
    w.camera.on = true;
    w.camera.orbit.maxDistance = 12;
    Promise.resolve(this.tab.enter?.(w)).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
    this.dirty = true;
  }

  private describe(): string {
    const name = TABS.find(([k]) => k === this.id)![1], more = this.tab.about?.();
    return more ? `${name}: ${more}` : name;
  }

  about(): string { return this.note || 'the workbench'; }

  play(on: boolean): void {
    document.body.classList.toggle('turned', on && matchMedia('(pointer: coarse)').matches && innerHeight > innerWidth);
    this.fit();
  }

  fit(): void {
    const v = el('view');
    if (document.body.classList.contains('driving')) {
      const turned = matchMedia('(pointer: coarse)').matches && innerHeight > innerWidth;
      document.body.classList.toggle('turned', turned);
      v.style.width = turned ? `${innerHeight}px` : '';
      v.style.height = turned ? `${innerWidth}px` : '';
    } else {
      document.body.classList.remove('turned');
      v.style.width = v.style.height = '';
    }
    if (v.clientWidth === this.world?.width && v.clientHeight === this.world.height) return;
    this.world?.resize(v.clientWidth, v.clientHeight);
    this.dirty = true;
  }

  async audio(): Promise<Sound | null> {
    const e = (this.engine ??= new Sound());
    this.engineLoad ??= e.load('assets/sound/');
    await this.engineLoad;
    e.wake();
    return e.mixer ? e : null;
  }

  async sound(on: boolean): Promise<void> {
    this.sounding = on;
    this.speaker.innerHTML = icon(on ? 'sounds' : 'mute');
    this.speaker.setAttribute('aria-pressed', String(on));
    if (on) {
      const e = await this.audio();
      if (this.world && this.sounding && !this.tab.page) this.world.sound = e;
    } else {
      if (this.world) this.world.sound = null;
      if (this.id !== 'sounds') this.engine?.sleep();
    }
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    store.set('quality', q);
    void this.open();
  }

  /** Builds the 3D world for the chosen quality in place of the one before. */
  async open(): Promise<void> {
    const turn = ++this.opening, box = el('view'), canvas = h('canvas', {});
    const old = this.world;
    this.world = null;
    if (old) { this.tab.leave?.(); document.body.dataset.state = 'busy'; old.dispose(); old.canvas.remove(); }
    box.prepend(canvas);
    try {
      let n = 0;
      const w = await World.open(canvas, this.quality, () => { el('fill').style.scale = `${0.8 + (++n / 4) * 0.2} 1`; });
      if (turn !== this.opening) { w.dispose(); canvas.remove(); return; }
      this.world = w;
      w.sound = this.sounding && !this.tab.page ? this.engine : null;
      w.resize(box.clientWidth, box.clientHeight);
      this.enter();
      document.body.dataset.state = 'ready';
    } catch (e) {
      canvas.remove();
      document.body.dataset.state = 'failed';
      el('trouble').textContent = `The 3D view could not start: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  async start(): Promise<void> {
    this.id = known(location.hash.slice(1)) ? (location.hash.slice(1) as Id) : 'players';
    this.mount();
    try {
      await openPack('assets.bin', PACK_SIZE, (share) => { el('fill').style.scale = `${share * 0.8} 1`; });
    } catch (e) {
      document.body.dataset.state = 'failed';
      el('trouble').textContent = `Could not load: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    await this.open();
    if (!this.steady) requestAnimationFrame(this.frame);
  }

  /** Moves on by `dt` seconds and draws when something changed. */
  advance(dt: number): void {
    const w = this.world, t = this.tab;
    if (!w || t.page || !t.tick) return;
    const moved = w.camera.update(dt) || this.dirty;
    this.dirty = false;
    if (t.tick(w, dt, moved)) w.render();
  }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    if (!document.hidden) this.advance(dt);
  };
}

const bench = new Shell();
declare global { interface Window { bench: Shell } }
window.bench = bench;
bench.steady = new URLSearchParams(location.search).has('step');
await bench.start();
