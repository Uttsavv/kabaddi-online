// Rooms without a server: pages that can hear each other. One of them runs the match, and if it goes another takes over.
import { packConfig, FULL } from '../engine/engine.js';
import { fair } from '../data.js';
import { Guest, Host, LINE, packInputs } from '../session.js';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const random = (n) => crypto.getRandomValues(new Uint32Array(n));
const newCode = () => [...random(4)].map((v) => LETTERS[v % LETTERS.length]).join('');
const b64 = (b) => btoa(String.fromCharCode(...b));
const bytes = (s) => { try { return typeof s === 'string' ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : new Uint8Array(); } catch { return new Uint8Array(); } };
const int = (v, lo, hi, or = lo) => Number.isInteger(v) && v >= lo && v <= hi ? v : or;
const clean = (s) => String(s).replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) || 'Player';
const FIND = 2600, GONE = 1500;

/** The same few calls as the platform's rooms, for two tabs of one browser. */
export function tabs() {
  const peer = [...random(2)].map((v) => v.toString(36)).join('');
  const join = async (name) => {
    const ch = new BroadcastChannel('kabaddi-' + name), all = new Map([[peer, { peer, sameTab: true, presence: {} }]]), fns = new Set();
    let mine = {}, due = false;
    const list = () => [...all.values()], tell = () => { const peers = list(); for (const f of fns) f({ peers }); };
    const send = () => ch.postMessage({ peer, presence: mine });
    ch.onmessage = ({ data }) => {
      if (data.hi) return send();
      if (data.bye) all.delete(data.peer); else all.set(data.peer, { peer: data.peer, sameTab: false, presence: data.presence, at: performance.now() });
      tell();
    };
    ch.postMessage({ hi: true });
    const bye = () => ch.postMessage({ peer, bye: true });
    addEventListener('pagehide', bye);
    const beat = setInterval(() => { send(); for (const [k, p] of all) if (p.at < performance.now() - 3500) { all.delete(k); tell(); } }, 1000);
    return {
      peers: list, onPeers(f) { fns.add(f); queueMicrotask(tell); return () => fns.delete(f); },
      async presence(p) { mine = Object.fromEntries(Object.entries({ ...mine, ...p }).filter(([, v]) => v !== null)); all.set(peer, { peer, sameTab: true, presence: mine }); if (!due) { due = true; setTimeout(() => { due = false; send(); tell(); }, 8); } },
      async leave() { clearInterval(beat); bye(); fns.clear(); ch.close(); removeEventListener('pagehide', bye); },
    };
  };
  return { join };
}

export class PeerLink {
  constructor(net, name, on) {
    Object.assign(this, { net, name, on });
    document.addEventListener('visibilitychange', () => this.bus?.presence({ away: document.hidden || null }));
  }
  async open() {
    this.hall = await this.net.join('hall');
    this.hall.onPeers(({ peers }) => { this.open_ = peers.map((p) => p.presence.room).filter((r) => r && typeof r.code === 'string' && /^[A-Z]{4}$/.test(r.code)).map((r) => ({ code: r.code, host: clean(r.host), people: int(r.people, 1, 14), playing: !!r.playing })); this.on.rooms(this.open_); });
  }
  list() { this.on.rooms(this.open_ ?? []); }
  make(open = false) { return this.enter(newCode(), { epoch: 1, who: {}, level: 1, raids: 2, open }); }
  find() { const r = (this.open_ ?? []).find((o) => !o.playing) ?? this.open_?.[0]; return r ? this.join(r.code) : this.make(true); }
  join(code) { return /^[A-Z]{4}$/.test(code) ? this.enter(code) : this.on.no('A code is four letters.'); }

  async enter(code, hosting = null) {
    if (this.bus) return;
    this.code = code; this.h = hosting; this.shown = ''; this.seenHost = 0; this.game = null; this.session = null;
    try { this.bus = await this.net.join('room-' + code.toLowerCase()); } catch { this.on.no('Could not open that room. Try again.'); return; }
    this.me = this.bus.peers().find((p) => p.sameTab)?.peer;
    this.bus.presence({ name: clean(this.name()), team: null, h: hosting });
    const born = performance.now();
    this.off = this.bus.onPeers(({ peers }) => this.look(peers));
    this.timer = setInterval(() => {
      if (!this.h && !this.host && !this.seenHost && performance.now() - born > FIND) { this.leave(); this.on.no('No room with that code.'); return; }
      this.look(this.bus.peers());
    }, 400);
  }

  look(peers) {
    if (!this.bus) return;
    this.me = peers.find((p) => p.sameTab)?.peer ?? this.me;
    if (!this.me) return;
    const people = peers.filter((p) => typeof p.presence?.name === 'string').sort((a, b) => a.peer < b.peer ? -1 : 1), now = performance.now();
    const claim = (p) => p.peer === this.me ? this.h : p.presence.h && typeof p.presence.h === 'object' ? p.presence.h : null;
    const hosts = people.filter(claim).sort((a, b) => claim(b).epoch - claim(a).epoch || (a.peer < b.peer ? -1 : 1));
    const host = hosts.find((p) => !p.presence.away) ?? (this.h ? hosts[0] : undefined);
    if (host) {
      this.seenHost = now; this.host = host.peer;
      if (host.peer !== this.me) { if (this.h) { this.h = null; this.bus.presence({ h: null, snap: null }); this.hall.presence({ room: null }); } this.last = structuredClone(claim(host)); }
    } else if (this.seenHost && now - this.seenHost > GONE && this.last && people.find((p) => !p.presence.away)?.peer === this.me) {
      this.h = { ...this.last, epoch: this.last.epoch + 1 }; this.host = this.me; this.took = true;
    }
    if (this.h && this.host === this.me) this.manage(people); else if (host) this.follow(host, claim(host));
    this.tell(people);
  }

  /** Host: who sits where, and what everyone has pressed. */
  manage(people) {
    const h = this.h, who = {}, here = people.slice(0, 14), count = [0, 0];
    for (const p of here) if (h.who[p.peer]) { who[p.peer] = [...h.who[p.peer]]; count[who[p.peer][1]]++; }
    for (const p of here) {
      if (!who[p.peer]) { const used = Object.values(who).map((w) => w[0]), id = Array.from({ length: 14 }, (_, i) => i).find((i) => !used.includes(i)), team = +(count[1] < count[0]); who[p.peer] = [id, team]; count[team]++; }
      const want = p.presence.team;
      if ((want === 0 || want === 1) && want !== who[p.peer][1] && count[want] < 7) { count[who[p.peer][1]]--; who[p.peer][1] = want; count[want]++; }
    }
    const n = [0, 0], seats = here.filter((p) => !p.presence.away || p.peer === this.me).map((p) => { const [id, team] = who[p.peer]; return { id, team, slot: n[team]++ }; });
    h.who = who;
    const [me, team] = who[this.me], key = JSON.stringify(seats);
    if (h.game && !(this.session instanceof Host)) {
      const from = bytes(this.snap), had = this.session, config = bytes(h.game.config);
      new DataView(config.buffer).setUint32(0, random(1)[0], true);
      this.session = new Host({ config, seats, me, team, from: from.length ? from : null }, this.out);
      if (had) this.on.swap(this.session); else this.on.begin(this.session);
    } else if (this.session && key !== this.seated) this.session.seats(seats);
    this.seated = key;
    if (this.session) {
      this.session.team = team;
      for (const p of here) if (p.peer !== this.me && !p.presence.away && p.presence.in !== this.taken?.[p.peer]) { (this.taken ??= {})[p.peer] = p.presence.in; this.session.take(who[p.peer][0], bytes(p.presence.in)); }
    }
    this.publish(people);
  }
  publish(people) {
    const text = JSON.stringify(this.h);
    if (text === this.said) return;
    this.said = text;
    this.bus.presence({ h: this.h });
    this.hall.presence({ room: this.h.open ? { code: this.code, host: clean(this.name()), people: people.length, playing: !!this.h.game } : null });
  }
  out = (snap, done) => {
    const { h } = this.session.match;
    this.snap = b64(snap);
    this.bus?.presence({ snap: { b: this.snap, done } });
    if (h.phase === 'over' && h.pt > 7) { this.h.game = null; this.publish(this.bus.peers()); setTimeout(() => { this.session = null; this.on.end(); }); }
  };

  follow(host, h) {
    this.said = null;
    const seat = h.who?.[this.me], id = h.game?.id;
    if (!seat) return;
    const [me, team] = [int(seat[0], 0, 13), int(seat[1], 0, 1)];
    if (!id) { if (this.session) { this.session = null; this.on.end(); } return; }
    const snap = host.presence.snap;
    if (this.session instanceof Host || !this.session || this.game !== id || this.session.from !== host.peer) {
      if (!snap && this.session && this.game === id) return;
      const again = this.session && this.game === id;
      this.game = id;
      this.session = new Guest({ config: bytes(h.game.config), seats: [], me, team }, (sent) => this.bus?.presence({ in: b64(packInputs(sent.slice(-LINE))) }));
      this.session.from = host.peer;
      if (again) this.on.swap(this.session); else this.on.begin(this.session);
    }
    this.session.team = team;
    if (snap && snap !== this.heard) { this.heard = snap; this.snap = snap.b; this.session.receive(int(snap.done?.[me], 0, 65535), bytes(snap.b)); }
  }
  tell(people) {
    const h = this.h ?? this.last;
    if (!h?.who?.[this.me]) return;
    const room = {
      code: this.code, me: int(h.who[this.me][0], 0, 13), open: !!h.open, level: int(h.level, 1, 4), raids: int(h.raids, 1, 10), playing: !!h.game,
      people: people.filter((p) => h.who[p.peer]).map((p) => ({ id: int(h.who[p.peer][0], 0, 13), team: int(h.who[p.peer][1], 0, 1), name: clean(p.presence.name), host: p.peer === this.host })),
    };
    const text = JSON.stringify(room);
    if (text !== this.shown) { this.shown = text; this.room = room; this.on.room(room); }
  }
  side(team) { this.bus?.presence({ team }); }
  set(key, value) { if (this.h && ['level', 'raids', 'open'].includes(key)) { this.h[key] = value; this.look(this.bus.peers()); } }
  start() {
    if (!this.h || this.h.game) return;
    const config = packConfig({ ...FULL, seed: 0, perHalf: this.h.raids, first: random(1)[0] & 1, level: [this.h.level, this.h.level], stats: fair() }, []).slice(0, -1);
    this.snap = null; this.session = null;
    this.h.game = { id: random(1)[0], config: b64(config) };
    this.look(this.bus.peers());
  }
  leave() {
    clearInterval(this.timer); this.off?.();
    this.bus?.leave(); this.hall?.presence({ room: null });
    this.bus = this.h = this.host = this.last = this.session = this.room = this.said = this.taken = this.snap = null;
  }
}
