import { clamp } from './shared';

const WINDOW = 10;
const STEP = 0.05;
const HITCH = 120;
const VSYNC = 1000 / 60;

/** Picks how much of the screen to render from measured frame times. It drops within a third of a second and climbs back one careful step at a time. */
export class Pacer {
  scale = 1;
  /** 0 draws everything, 1 drops the mirror, 2 also halves the shadow rate. */
  relief = 0;
  private readonly times = new Float32Array(WINDOW);
  private count = 0;
  private rest = 0;
  private calm = 0;
  private wait = 180;
  private probing = 0;
  private budget = VSYNC;
  private before = 1;

  constructor(private readonly least: number, private readonly reliefs = 2) {}

  /** The mean of the window without its worst frame, so a lone hitch changes nothing. */
  private mean(): number {
    let sum = 0, worst = 0;
    for (const t of this.times) { sum += t; if (t > worst) worst = t; }
    return (sum - worst) / (WINDOW - 1);
  }

  frame(ms: number): void {
    if (ms > HITCH || ms <= 0) return;
    this.times[this.count++ % WINDOW] = ms;
    if (this.rest > 0) { this.rest--; this.count = 0; return; }
    if (this.count < WINDOW) return;
    const t = this.mean();
    if (t > this.budget * 1.13) this.drop(t);
    else {
      this.probing = Math.max(0, this.probing - 1);
      if (this.budget > VSYNC && t < this.budget * 0.8) this.budget = VSYNC;
      if (t > this.budget * 1.05) this.calm = 0;
      else if (++this.calm >= this.wait) this.climb();
    }
  }

  private drop(t: number): void {
    if (this.probing > 0) this.wait = Math.min(3600, this.wait * 2);
    this.probing = 0;
    this.calm = 0;
    this.count = 0;
    this.rest = 4;
    if (this.scale > this.least) {
      if (this.scale === 1 && this.relief === 0) this.before = t;
      const want = this.scale * Math.sqrt(clamp(this.budget / t, 0.5, 0.93));
      this.scale = Math.max(this.least, Math.floor(want / STEP + 1e-6) * STEP);
    } else if (this.relief < this.reliefs) this.relief++;
    else {
      // Nothing left to give and still slow: the display itself is capped, as in low power mode, so detail costs nothing.
      if (t > this.before * 0.93) { this.scale = 1; this.relief = 0; }
      this.budget = Math.max(VSYNC, t);
    }
  }

  private climb(): void {
    this.calm = 0;
    if (this.relief > 0) this.relief--;
    else if (this.scale < 1) this.scale = Math.min(1, Math.round((this.scale + STEP) / STEP) * STEP);
    else return;
    this.probing = 100;
  }
}
