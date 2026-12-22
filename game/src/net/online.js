// Playing with other people. Finds the best way to reach them, then keeps the menus and the match in step.
import { TEAMS, squads } from '../data.js';
import { save } from '../save.js';
import { PeerLink, tabs } from './peers.js';
import { ServerLink } from './server.js';

const within = (ms, p) => Promise.race([p, new Promise((r) => { setTimeout(r, ms, null); })]);
const asked = new URLSearchParams(location.search);

/** The page's own server, a server named in the page, or the rooms the page's host offers. */
async function reach(name, on) {
  if (asked.get('net') === 'tabs') return new PeerLink(tabs(), name, on);
  const room = window.claude?.use && await within(12000, window.claude.use('room').catch(() => null));
  if (room) return new PeerLink(room, name, on);
  const base = document.querySelector('meta[name=game-server]')?.content || (location.protocol.startsWith('http') ? location.origin : '');
  if (!base) return null;
  const live = await within(4000, fetch(base + '/live').then((r) => r.json()).catch(() => null));
  return Number.isInteger(live?.kabaddi) ? new ServerLink(base.replace(/^http/, 'ws') + '/play', name, on) : null;
}

export class Online {
  constructor(ui) {
    this.ui = ui; this.rooms = [];
    const link = (f) => (...a) => { if (this.link) f(this.link, ...a); };
    this.actions = {
      online: () => { this.show('online'); this.connect(); },
      host: link((l) => l.make()), find: link((l) => l.find()),
      join: link((l) => l.join(ui.menu.code)), enter: link((l, code) => l.join(code)),
      side: link((l, t) => l.side(+t)), room: link((l, k, v) => l.set(k, v)), kickoff: link((l) => l.start()),
      leave: () => { this.leave(); this.show('online'); },
      lobby: () => { if (!this.room) { this.show('online'); return; } ui.attract(); this.show('lobby'); },
    };
  }
  show(page, note = '') {
    const { menu } = this.ui, { room } = this;
    if (page === 'lobby') menu.show('lobby', { ...room, host: room.people.find((p) => p.id === room.me)?.host, note }); else menu.show('online', { rooms: this.rooms, note, busy: !this.link });
  }
  on(page) { return !this.ui.menu.el.hidden && this.ui.menu.page === page; }

  async connect() {
    if (this.link || this.busy) { this.link?.list(); return; }
    this.busy = true;
    this.show('online', 'Connecting…');
    let link = await reach(() => save.name, {
      rooms: (r) => { if (JSON.stringify(r) === JSON.stringify(this.rooms)) return; this.rooms = r; if (this.on('online')) this.show('online'); },
      room: (r) => { this.room = r; this.name(); if (this.on('online') || this.on('lobby')) this.show('lobby'); },
      begin: (s) => this.begin(s),
      swap: (s) => { if (this.live) { this.ui.game.swap(s); this.live = s; this.name(); } },
      end: () => { if (this.live && !this.on('over')) this.actions.lobby(); this.live = null; },
      no: (say) => { const was = this.live; this.live = null; if (!this.link?.room) this.room = null; if (was) this.ui.attract(); this.show(this.room ? 'lobby' : 'online', say); },
      wait: (w) => { this.waiting = w; },
      lost: () => { const was = this.live || this.room; this.link = this.live = this.room = null; if (was) { this.ui.attract(); this.show('online', 'The connection was lost.'); } else if (this.on('online')) this.show('online', 'The connection was lost.'); },
    }).catch(() => null);
    if (link) await link.open().catch(() => { link = null; });
    this.link = link; this.busy = false;
    link?.list();
    if (this.on('online')) this.show('online', link ? '' : 'Online play cannot be reached from here right now.');
  }
  name() { if (this.live) this.live.names = new Map(this.room.people.map((p) => [p.id, p.name])); }
  begin(session) {
    const { ui } = this, teams = [TEAMS[0], TEAMS[1]];
    this.live = session; this.name();
    ui.menu.hide(); ui.audio.play('raid');
    ui.game.lesson = null;
    ui.game.start(session, { teams, looks: squads(...teams).looks, venue: 'arena', roster: ui.roster(), onEnd: ({ h }) => { const r = ui.summary(h, session.team); ui.finish({ title: ui.verdict(r.margin), teams, ...r, again: ['lobby', 'Back to the room'] }, r.margin > 0); } });
  }
  /** True while the match cannot hear us. */
  get stalled() { return !!this.live && (this.waiting || this.live.stuck); }
  leave() { this.link?.leave(); this.live = this.room = null; }
}
