// The Rust server. Words are JSON, play is binary.
import { Guest, packInputs } from '../session.js';

const PATIENCE = 40000;
export class ServerLink {
  constructor(url, name, on) { Object.assign(this, { url, name, on }); this.room = null; }
  open() {
    return new Promise((ok, no) => {
      const ws = this.ws = new WebSocket(this.url);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { this.say({ t: 'hello', name: this.name() || 'Player' }); this.alive = setInterval(() => this.say({ t: 'rooms' }), 7000); ok(); };
      ws.onmessage = ({ data }) => typeof data === 'string' ? this.hear(JSON.parse(data)) : this.session?.receive(new DataView(data).getUint16(0, true), new Uint8Array(data, 2));
      ws.onclose = () => { clearInterval(this.alive); no(new Error('closed')); if (ws === this.ws) this.lost(); };
    });
  }
  say(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  hear(m) {
    switch (m.t) {
      case 'rooms': this.on.rooms(m.rooms); break;
      case 'token': this.token = m.token; break;
      case 'room': this.room = m; this.on.room(m); break;
      case 'begin': this.begin(m); break;
      case 'seats': this.session?.match.setSeats(m.seats.map(([id, team, slot]) => ({ id, team, slot }))); break;
      case 'end': this.session = null; this.on.end(); break;
      case 'no': this.room = this.session = this.back = null; this.on.no(m.say); break;
    }
  }
  begin({ config, seats, me }) {
    const list = seats.map(([id, team, slot]) => ({ id, team, slot })), again = !!this.session;
    this.session = new Guest({ config: Uint8Array.from(config), seats: list, me, team: this.room.people.find((p) => p.id === me)?.team ?? 0 }, (sent, n) => { if (this.ws.readyState === 1 && this.ws.bufferedAmount < 4096) this.ws.send(packInputs(sent.slice(-n))); });
    this.back = null;
    if (again) this.on.swap(this.session); else this.on.begin(this.session);
  }
  /** The seat is kept for a while, so keep knocking. */
  async lost() {
    if (!this.room || !this.token) return this.on.lost();
    const { code } = this.room, until = performance.now() + PATIENCE;
    this.on.wait(true);
    for (let gap = 300; performance.now() < until && this.room; gap = Math.min(4000, gap * 1.7)) {
      await new Promise((r) => { setTimeout(r, gap); });
      if (!this.room) return;
      const lost = this.lost;
      this.lost = () => {};
      const ok = await this.open().then(() => true, () => false);
      this.lost = lost;
      if (ok) { this.back = true; this.say({ t: 'back', code, token: this.token }); this.on.wait(false); return; }
    }
    this.room = this.session = null;
    this.on.lost();
  }
  list() { this.say({ t: 'rooms' }); }
  hello() { this.say({ t: 'hello', name: this.name() || 'Player' }); }
  make() { this.hello(); this.say({ t: 'make', open: false }); }
  find() { this.hello(); this.say({ t: 'find' }); }
  join(code) { this.hello(); this.say({ t: 'join', code }); }
  side(team) { this.say({ t: 'side', team }); }
  set(key, value) { this.say({ t: 'set', [key]: value }); }
  start() { this.say({ t: 'start' }); }
  leave() { this.say({ t: 'leave' }); this.room = this.session = this.token = null; }
}
