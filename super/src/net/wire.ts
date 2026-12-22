import { ASK, BATCH, MOVES, SIZES, TELL } from './abi';

type Shape = 'u8' | 'u32' | 'flag' | 'text' | readonly [Fields];
interface Fields { readonly [name: string]: Shape }
type Value<S> = S extends 'flag' ? boolean : S extends 'text' ? string : S extends 'u8' | 'u32' ? number : S extends readonly [infer F] ? readonly Body<F>[] : never;
type Body<F> = { readonly [K in keyof F]: Value<F[K]> };

export type AskKind = keyof typeof ASK;
export type AskBody<K extends AskKind> = Body<(typeof ASK)[K][1]>;
export type TellKind = keyof typeof TELL;
export type Told = { [K in TellKind]: { readonly kind: K } & Body<(typeof TELL)[K][1]> }[TellKind];

const text = { to: new TextEncoder(), from: new TextDecoder('utf-8', { fatal: true }) };

export function encodeAsk<K extends AskKind>(kind: K, body: AskBody<K>): Uint8Array<ArrayBuffer> {
  const [id, fields] = ASK[kind], out: number[] = [id], values = body as Readonly<Record<string, unknown>>;
  for (const [name, shape] of Object.entries(fields as Fields)) {
    const v = values[name];
    if (shape === 'u8') out.push(Number(v) & 255);
    else if (shape === 'u32') for (let i = 0; i < 4; i++) out.push((Number(v) >>> (8 * i)) & 255);
    else if (shape === 'flag') out.push(v ? 1 : 0);
    else { const b = text.to.encode(String(v)).subarray(0, 120); out.push(b.length, ...b); }
  }
  return Uint8Array.from(out);
}

const TELLS = new Map(Object.entries(TELL).map(([kind, [id, fields]]) => [id as number, { kind, fields: fields as Fields }]));

export function decodeTell(b: Uint8Array): Told | null {
  const tell = TELLS.get(b[0]);
  if (!tell) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 1;
  const read = (shape: Shape): unknown => {
    if (shape === 'u8') return d.getUint8(at++);
    if (shape === 'flag') return d.getUint8(at++) !== 0;
    if (shape === 'u32') { at += 4; return d.getUint32(at - 4, true); }
    const n = d.getUint8(at++);
    if (shape === 'text') { at += n; if (at > b.length) throw new RangeError('Text runs past the end'); return text.from.decode(b.subarray(at - n, at)); }
    return Array.from({ length: n }, () => body(shape[0]));
  };
  const body = (fields: Fields): Record<string, unknown> => Object.fromEntries(Object.entries(fields).map(([name, shape]) => [name, read(shape)]));
  return { kind: tell.kind, ...body(tell.fields) } as Told;
}

export interface Move { readonly x: number; readonly z: number; readonly buttons: number }

/** One entry for each tick from `first` on. */
export function encodeMoves(first: number, moves: readonly Move[]): Uint8Array<ArrayBuffer> {
  const n = Math.min(moves.length, BATCH), b = new Uint8Array(5 + n * 3);
  b[0] = MOVES;
  new DataView(b.buffer).setUint32(1, first, true);
  for (let i = 0; i < n; i++) b.set([moves[i].x & 255, moves[i].z & 255, moves[i].buttons], 5 + i * 3);
  return b;
}

export class Bits {
  private at: number;
  constructor(private readonly from: Uint8Array, start = 0) { this.at = start * 8; }

  get(bits: number): number {
    if (this.at + bits > this.from.length * 8) throw new RangeError('Frame runs past the end');
    let v = 0;
    for (let got = 0; got < bits;) {
      const skip = this.at & 7, take = Math.min(8 - skip, bits - got);
      v += ((this.from[this.at >> 3] >> skip) & ((1 << take) - 1)) * 2 ** got;
      got += take;
      this.at += take;
    }
    return v;
  }
  flag(): boolean { return this.get(1) === 1; }
  number(): number {
    const z = this.get(SIZES[this.get(2)]);
    return (z >>> 1) ^ -(z & 1);
  }
  close(): void { this.at = (this.at + 7) & ~7; }
}
