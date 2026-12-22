import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { Input } from '../../src/contract.ts';
import type { SimModule, SimView } from '../../src/sim/index.ts';
import type { NetOptions, Online, Room } from '../../src/net/index.ts';

type Kit = typeof import('../../src/net') & typeof import('../../src/net/abi') & typeof import('../../src/net/wire') & typeof import('../../src/net/picture') & { loadSim: (b: BufferSource) => Promise<SimModule>; Raid: typeof import('../../src/sim').Raid };

export const root = fileURLToPath(new URL('../..', import.meta.url));
export const scratch = mkdtempSync(join(tmpdir(), 'net-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));

await build({
  stdin: { contents: "export * from './src/net'; export * from './src/net/abi'; export * from './src/net/wire'; export * from './src/net/picture'; export { loadSim, Raid } from './src/sim';", resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(scratch, 'kit.mjs'), logLevel: 'error',
});
export const kit = (await import(pathToFileURL(join(scratch, 'kit.mjs')).href)) as Kit;
export const sim = await kit.loadSim(readFileSync(process.env.SIM_WASM ?? join(root, 'assets/sim.wasm')));

const target = process.env.CARGO_TARGET_DIR ?? join(root, 'server/target');
export const binary = join(target, 'release/super-server');

export interface Server { readonly port: number; readonly lines: string[]; readonly process: ChildProcess; stop(): Promise<void> }

export async function serve(env: Record<string, string> = {}): Promise<Server> {
  const child = spawn(binary, { env: { ...process.env, PORT: '0', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines: string[] = [], reader = createInterface({ input: child.stdout });
  reader.on('line', (l) => lines.push(l));
  await once(reader, 'line');
  const port = Number(lines[0].split(':').at(-1));
  return { port, lines, process: child, stop: async () => { child.kill('SIGKILL'); await once(child, 'exit'); } };
}

export async function until(what: string, ready: () => unknown, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!ready()) {
    if (performance.now() > end) throw new Error(`Waited too long: ${what}`);
    await sleep(10);
  }
}

const REST: Input = { moveX: 0, moveZ: 0, touch: false, dodge: false };

/** A rough stand-in for a person: goes in, touches the nearest man, runs home; or shadows the raider and goes when the ring is full. */
export function thumbs(v: SimView, me: number, beat: number): Input {
  if (v.phase === 'result') return { ...REST, touch: v.interval && beat % 24 < 3 };
  if (v.phase === 'intro' || me < 0) return REST;
  const p = v.players[me], r = v.players[v.raider], h = v.heading, tap = beat % 24 < 3;
  if (p.raider) {
    const foes = v.players.filter((o) => o.side !== p.side && o.onMat && !o.spent).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const foe = foes[0], home = v.tags > 0 || v.breath < 0.35 || !foe;
    const dx = home ? -h : foe.x - p.x, dz = home ? Math.sin(beat / 25) * 0.4 : foe.z - p.z, d = Math.hypot(dx, dz) || 1;
    const sway = Math.sin(beat / 40 + me) * 0.5;
    return { moveX: dx / d, moveZ: dz / d + sway, touch: p.act === 'struggle' ? tap : !home && d < 1.7 && tap, dodge: v.tackler >= 0 && beat % 40 < 3 };
  }
  const dx = r.x + h * 1.8 - p.x, dz = r.z + Math.sin(beat / 50 + me) * 2 - p.z, d = Math.hypot(dx, dz);
  return { moveX: d > 0.3 ? dx / d : 0, moveZ: d > 0.3 ? dz / d : 0, touch: p.hold > 0.55 && tap, dodge: v.mark === me && beat % 50 < 3, swap: beat % 400 < 3 };
}

export class Bot {
  readonly net: Online;
  readonly changes: Room[] = [];
  readonly refused: string[] = [];
  readonly ends: { score: readonly [number, number]; record: string; hash: number }[] = [];
  readonly drove = new Set<number>();
  readonly kinds = new Map<string, number>();
  beat = 0;
  private last = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  onFrame: ((bot: Bot, ticks: number) => void) | null = null;
  input: (v: SimView, me: number, beat: number) => Input = thumbs;

  constructor(port: number, name: string, extra: Partial<NetOptions> = {}) {
    this.net = new kit.Online({
      url: `ws://127.0.0.1:${port}/play`, sim, name,
      onChange: () => { if (this.net.room) this.changes.push(this.net.room); },
      onRefused: (why) => this.refused.push(why), onEnd: (e) => this.ends.push(e), ...extra,
    });
  }

  run(): this {
    this.last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), v = this.net.view, me = this.net.driving;
      this.last = now;
      this.beat++;
      const ticks = this.net.advance(dt, v ? this.input(v, me, this.beat) : REST);
      if (me >= 0) this.drove.add(me);
      for (const e of this.net.events) this.kinds.set(e.kind, (this.kinds.get(e.kind) ?? 0) + 1);
      this.onFrame?.(this, ticks);
    }, 1000 / 60);
    return this;
  }
  stop(): void {
    clearInterval(this.timer);
    this.net.leave();
  }
}

/** A line between page and server that is `rtt` ms long, there and back, and loses a share of its packets. TCP sends a lost one again and holds back what follows it. */
export async function line(to: number, rtt: number, loss: number, seed = 1): Promise<{ port: number; close(): void }> {
  let s = seed;
  const random = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 2 ** 24; };
  const sockets = new Set<Socket>();
  const pipe = (a: Socket, b: Socket): void => {
    let free = 0;
    a.on('data', (chunk) => {
      // Sent again once later packets have told the sender, or after TCP's shortest patience.
      const lost = random() < loss ? Math.min(rtt * 1.25 + 34, 200 + rtt) : 0, jitter = random() * 6;
      const at = Math.max(free, performance.now() + rtt / 2 + jitter + lost);
      free = at;
      setTimeout(() => { if (!b.destroyed) b.write(chunk); }, at - performance.now());
    });
    a.on('close', () => setTimeout(() => b.destroy(), rtt / 2));
    a.on('error', () => b.destroy());
  };
  const server = createServer((near) => {
    const far = connect({ port: to, host: '127.0.0.1', noDelay: true });
    near.setNoDelay(true);
    sockets.add(near).add(far);
    pipe(near, far);
    pipe(far, near);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { port: (server.address() as AddressInfo).port, close: () => { server.close(); for (const x of sockets) x.destroy(); } };
}
