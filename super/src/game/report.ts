import type { Quality } from '../contract.ts';
import type { Account, Story } from './story.ts';

interface Doc { set(data: Record<string, unknown>): Promise<void> }
interface Db { doc(path: string): Doc }
declare global { interface Window { claude?: { use(name: 'db'): Promise<Db | null> } } }

/** Saves one short summary of each raid: how fast it ran and how it went. Nothing about the player is kept. */
export class Report {
  private readonly times = new Float32Array(4096);
  private count = 0;
  private readonly db: Promise<Db | null> = window.claude?.use('db').catch(() => null) ?? Promise.resolve(null);

  begin(): void { this.count = 0; }
  frame(ms: number): void { if (this.count < this.times.length) this.times[this.count++] = ms; }

  async send(quality: Quality, scale: number, result: string, story: Story, account: Account, raid: number): Promise<void> {
    const n = this.count;
    if (n < 60) return;
    const sorted = this.times.slice(0, n).sort();
    const at = (q: number): number => Math.round(sorted[Math.min(n - 1, Math.floor(n * q))] * 10) / 10;
    const run = { at: new Date().toISOString(), quality, scale: Math.round(scale * 100) / 100, frames: n, p50: at(0.5), p90: at(0.9), p99: at(0.99), worst: at(1), wide: innerWidth, high: innerHeight, dpr: devicePixelRatio, raid, result, why: account.title,
      seconds: Math.round(story.seconds * 10) / 10, touches: story.tags.length, bonus: story.bonus, feints: story.feints, misses: story.misses, beaten: story.beaten, plays: story.plays.join(' '), deepest: Math.round(story.deepest * 10) / 10 };
    try { await (await this.db)?.doc(`runs/${run.at.replace(/\D/g, '')}`).set(run); } catch { this.count = 0; }
  }
}
