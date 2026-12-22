import type { Quality } from '../contract.ts';

interface Doc { set(data: Record<string, unknown>): Promise<void> }
interface Db { doc(path: string): Doc }
declare global { interface Window { claude?: { use(name: 'db'): Promise<Db | null> } } }

/** Times every frame of a raid and saves one short summary, so real phones say where the game is slow. Nothing about the player is kept. */
export class Report {
  private readonly times = new Float32Array(4096);
  private count = 0;
  private readonly db: Promise<Db | null> = window.claude?.use('db').catch(() => null) ?? Promise.resolve(null);

  begin(): void { this.count = 0; }
  frame(ms: number): void { if (this.count < this.times.length) this.times[this.count++] = ms; }

  async send(quality: Quality, scale: number, result: string, tags: number): Promise<void> {
    const n = this.count;
    if (n < 60) return;
    const sorted = this.times.slice(0, n).sort();
    const at = (q: number): number => Math.round(sorted[Math.min(n - 1, Math.floor(n * q))] * 10) / 10;
    const run = { at: new Date().toISOString(), quality, scale: Math.round(scale * 100) / 100, frames: n, p50: at(0.5), p90: at(0.9), p99: at(0.99), worst: at(1), wide: innerWidth, high: innerHeight, dpr: devicePixelRatio, result, tags };
    try { await (await this.db)?.doc(`runs/${run.at.replace(/\D/g, '')}`).set(run); } catch { this.count = 0; }
  }
}
