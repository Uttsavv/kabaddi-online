/** A man on the screen: where he stands across it and how far up his head and feet are, all in screen heights. */
export interface Figure { readonly x: number; readonly top: number; readonly foot: number }

/** Shares of a man's height on the screen: from his middle to his shoulder, and across his head. */
const SHOULDER = 0.16, HEAD = 0.13;
/** Half the width of the number, and its height, in screen heights. */
const HALF = 0.05, TALL = 0.1;

/** Where a number about `hit` covers neither him nor, if it can, anybody else. `away` is the side to take when both are as clear, on a screen `wide` across. */
export function aside(hit: Figure, others: readonly Figure[], away: 1 | -1, low: number, wide: number): { side: 1 | -1; x: number; y: number } {
  const y = Math.min(low, hit.top), reach = (SHOULDER + HEAD) * (hit.top - hit.foot) + HALF;
  const hidden = (x: number): number => others.reduce((sum, m) => {
    const over = m.foot < y && m.top > y - TALL;
    return sum + (over ? Math.max(0, SHOULDER * (m.top - m.foot) + HALF - Math.abs(m.x - x)) : 0);
  }, x < HALF || x > wide - HALF ? 1 : 0);
  const near = hit.x + away * reach, far = hit.x - away * reach;
  return hidden(far) < hidden(near) - 0.02 ? { side: away === 1 ? -1 : 1, x: far, y } : { side: away, x: near, y };
}
