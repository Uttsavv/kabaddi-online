// The Rust engine in the browser. Every name and number below comes from its own schema.
const S = {};
export default S;
let X;
const td = new TextDecoder();
const mem = (at, n) => new Uint8Array(X.memory.buffer, at, n);

export async function boot(bytes) {
  X = (await WebAssembly.instantiate(bytes, {})).instance.exports;
  const n = X.schema();
  Object.assign(S, JSON.parse(td.decode(mem(X.io(n), n))));
}

const STAT = ['spd', 'str', 'rch', 'agi', 'tkl'];
const FAIR = { spd: 70, str: 70, rch: 70, agi: 70, tkl: 70 };
export const FULL = { seed: 1, perHalf: 5, raidTime: 30, target: 0, golden: true, drill: '', first: 0, level: [2, 2], on: [7, 7], stats: [] };

/** Same bytes as `codec::config` followed by the seats. A Rust test and test/game-engine.test.mjs hold the two together. */
export function packConfig(c, seats) {
  const b = new DataView(new ArrayBuffer(15 + 14 * 5 + 1 + seats.length * 3));
  let at = 0;
  const u8 = (v) => b.setUint8(at++, v);
  b.setUint32(at, c.seed >>> 0, true); at += 4;
  u8(c.perHalf);
  b.setInt16(at, Math.round(c.raidTime * 500), true); at += 2;
  u8(c.target); u8(+c.golden); u8(S.Drill.indexOf(c.drill)); u8(c.first);
  for (const i of [0, 1]) { u8(c.level[i]); u8(c.on[i]); }
  for (let i = 0; i < 14; i++) for (const k of STAT) u8((c.stats[i] ?? FAIR)[k]);
  new Uint8Array(b.buffer).set(packSeats(seats), at);
  return new Uint8Array(b.buffer);
}
const packSeats = (seats) => [seats.length, ...seats.flatMap((s) => [s.id, s.team, s.slot])];
const put = (bytes) => mem(X.io(bytes.length), bytes.length).set(bytes);

export class Match {
  /** `config` is a plain object, or the bytes another machine packed. */
  constructor(config = {}, seats = []) {
    put(config instanceof Uint8Array ? Uint8Array.from([...config, ...packSeats(seats)]) : packConfig({ ...FULL, ...config }, seats));
    this.id = X.create();
    this.h = {};
    this.players = Array.from({ length: 14 }, (_, id) => ({ id, team: +(id > 6), slot: id % 7 }));
    this.events = [];
    this.lastEvent = 0;
    this.read();
  }
  free() { X.end_match(this.id); }
  setSeats(seats) { put(Uint8Array.from(packSeats(seats))); X.seats(this.id); }
  input(seat, i) { X.input(this.id, seat, i.x, i.z, i.press, i.aim); }
  /** Runs one tick. Call `read` to see the result. */
  step(robots = true) { X.step(this.id, robots); }
  save() { const n = X.save(this.id); return mem(X.io(n), n).slice(); }
  load(bytes) { put(bytes); return !!X.load(this.id); }
  read() {
    this.raw = new Float32Array(X.memory.buffer, X.view(this.id), S.head.length + 14 * S.player.length + S.events * S.event.length).slice();
    const h = this.show(this.raw), v = this.raw, ne = S.event.length;
    const fresh = [];
    for (let i = 0, o = v.length - S.events * ne; i < S.events; i++, o += ne) {
      const e = {};
      for (let k = 0; k < ne; k++) e[S.event[k]] = v[o + k];
      if (e.type && e.id !== this.lastEvent && ((e.id - this.lastEvent) & 0xffff) < 0x8000) {
        e.type = S.Ev[e.type];
        e.k = S.Kind[e.k];
        fresh.push(e);
      }
    }
    this.lastEvent = h.eventId;
    this.events = fresh;
    return this;
  }
  /** Fills `h` and `players` from a saved row of numbers. A replay is a list of these. */
  show(v) {
    const nh = S.head.length, np = S.player.length, h = this.h;
    for (let i = 0; i < nh; i++) h[S.head[i]] = v[i];
    h.phase = S.Phase[h.phase];
    h.how = S.How[h.how];
    h.big = S.Big[h.big];
    for (const p of this.players) {
      const o = nh + p.id * np;
      for (let i = 0; i < np; i++) p[S.player[i]] = v[o + i];
      p.st = S.St[p.st];
      p.k = S.Kind[p.k];
    }
    return h;
  }
}
