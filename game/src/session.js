import S, { Match } from './engine/engine.js';

const TICK = 1 / 60;
/** The match runs here, with robots in every seat nobody has. */
export class Solo {
  constructor(config, seats = [], me = null) {
    this.match = new Match(config, seats);
    this.me = me; this.prev = this.match.raw; this.late = 0; this.k = 1; this.solo = true;
  }
  before() {}
  after() {}
  advance(dt, input, onTick) {
    this.late = Math.min(this.late + dt, 0.1);
    if (this.me !== null) this.match.input(this.me, input);
    while (this.late >= TICK) {
      this.late -= TICK;
      this.prev = this.match.raw;
      this.before();
      this.match.step();
      this.match.read();
      this.after();
      onTick(this.match);
    }
    this.k = this.late / TICK;
  }
  close() { this.match.free(); }
}

const newer = (a, b) => a !== b && ((a - b) & 0xffff) < 0x8000;
const cent = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 100);
export const LINE = 12, EVERY = 2;
const AHEAD = 60;

/** The match runs somewhere else. Your own moves show at once, and are quietly put right when the real answer comes. */
export class Guest {
  constructor({ config, seats, me, team }, send) {
    this.match = new Match(config, seats);
    this.me = me; this.team = team; this.send = send;
    this.prev = this.match.raw; this.late = 0; this.k = 1; this.solo = false;
    this.seq = 0; this.sent = []; this.fresh = 0; this.seen = this.match.lastEvent; this.first = true;
    this.off = Array.from({ length: 14 }, () => ({ x: 0, z: 0, yaw: 0 }));
  }
  /** `done` is the last of our inputs the match had used when `bytes` was taken. Only the newest matters. */
  receive(done, bytes) { this.news = [done, bytes]; this.heard = performance.now(); }
  get stuck() { return this.sent.length >= AHEAD; }

  /** Our own swing is ours to show. Everything else waits for the truth. */
  own(e) { return e.type === 'swing' && this.match.players[e.p]?.seat === this.me; }
  guess(i) {
    const { match } = this;
    this.prev = match.raw;
    match.input(this.me, { x: i[0] / 100, z: i[1] / 100, press: i[2], aim: i[3] });
    match.step(false);
    match.read();
    const mine = match.events.filter((e) => this.own(e));
    match.lastEvent = this.seen;
    return mine;
  }
  settle(onTick) {
    const { match } = this, [done, bytes] = this.news, was = match.raw, step = this.prev;
    this.news = null;
    match.lastEvent = this.seen;
    if (!match.load(bytes)) return;
    match.read();
    const events = this.first ? [] : match.events.filter((e) => !this.own(e));
    this.seen = match.lastEvent;
    this.sent = this.sent.filter((s) => newer(s.seq, done));
    for (const s of this.sent) this.guess(s.i);
    this.bridge(was, step);
    match.events = events;
    if (events.length) onTick(match);
    match.events = [];
    this.first = false;
  }
  /** Moves the picture onto the corrected match without anybody jumping. */
  bridge(was, step) {
    const nh = S.head.length, np = S.player.length, now = this.match.raw, prev = now.slice(), at = ['x', 'z', 'yaw'].map((k) => S.player.indexOf(k));
    this.off.forEach((o, i) => {
      const b = nh + i * np, [dx, dz, dy] = at.map((c) => was[b + c] - now[b + c]);
      const far = this.first || Math.hypot(dx + o.x, dz + o.z) > 1.6;
      o.x = far ? 0 : o.x + dx; o.z = far ? 0 : o.z + dz;
      o.yaw = far ? 0 : Math.atan2(Math.sin(o.yaw + dy), Math.cos(o.yaw + dy));
      for (const c of at) prev[b + c] = far ? now[b + c] : now[b + c] - (was[b + c] - step[b + c]);
    });
    this.prev = prev;
  }
  advance(dt, input, onTick) {
    if (this.news) this.settle(onTick);
    const fade = Math.exp(-dt * 9);
    for (const o of this.off) { o.x *= fade; o.z *= fade; o.yaw *= fade; }
    this.late = Math.min(this.late + dt, 0.1);
    this.press = (this.press ?? 0) | input.press;
    while (this.late >= TICK) {
      this.late -= TICK;
      if (this.stuck) continue;
      const i = [cent(input.x), cent(input.z), this.press, input.aim];
      this.press = 0;
      this.seq = (this.seq + 1) & 0xffff;
      this.sent.push({ seq: this.seq, i });
      this.match.events = this.guess(i);
      onTick(this.match);
      if (++this.fresh >= EVERY) { this.send(this.sent, this.fresh); this.fresh = 0; }
    }
    this.k = this.stuck ? 1 : this.late / TICK;
  }
  close() { this.match.free(); }
}
/** A first number, then four bytes for each tick. */
export function packInputs(list) {
  const b = new Uint8Array(2 + list.length * 4), v = new DataView(b.buffer);
  v.setUint16(0, list[0].seq, true);
  list.forEach(({ i }, n) => i.forEach((x, k) => { b[2 + n * 4 + k] = x & 255; }));
  return b;
}

/** One guest's inputs, waiting for their tick. Extra ones are dropped, so nobody can hurry. */
class Line {
  wait = []; last = [0, 0, 0, -1]; done = 0;
  take(b) {
    if (b.length < 6 || (b.length - 2) % 4 || b.length > 2 + LINE * 4) return;
    const v = new DataView(b.buffer, b.byteOffset), first = v.getUint16(0, true);
    for (let at = 2, n = first; at < b.length; at += 4, n = (n + 1) & 0xffff) {
      if (this.newest !== undefined && !newer(n, this.newest)) continue;
      this.newest = n;
      this.wait.push([n, [v.getInt8(at), v.getInt8(at + 1), b[at + 2], v.getInt8(at + 3)]]);
    }
    while (this.wait.length > LINE) this.next();
  }
  next() {
    const held = this.last[2], w = this.wait.shift();
    this.last = [...(w ? w[1] : this.last)];
    this.last[2] = held | (w ? w[1][2] : 0);
    if (w) this.done = w[0];
    return this.last;
  }
}
/** The match runs here for everybody in the room. */
export class Host extends Solo {
  constructor({ config, seats, me, team, from }, send) {
    super(config, seats, me);
    if (from) { this.match.load(from); this.match.setSeats(seats); this.match.lastEvent = 0; this.match.read(); this.match.events = []; this.prev = this.match.raw; }
    this.team = team; this.solo = false; this.send = send; this.lines = new Map(); this.n = 0;
  }
  take(seat, bytes) { if (!this.lines.has(seat)) this.lines.set(seat, new Line()); this.lines.get(seat).take(bytes); }
  seats(list) { this.match.setSeats(list); for (const id of this.lines.keys()) if (!list.some((s) => s.id === id)) this.lines.delete(id); }
  before() {
    for (const [seat, line] of this.lines) {
      if (line.wait.length > 5) line.next();
      const i = line.next();
      this.match.input(seat, { x: Math.max(-1, i[0] / 100), z: Math.max(-1, i[1] / 100), press: i[2], aim: i[3] });
      line.last[2] = 0;
    }
  }
  after() { if (++this.n % EVERY === 0) this.send(this.match.save(), Object.fromEntries([...this.lines].map(([id, l]) => [id, l.done]))); }
}
