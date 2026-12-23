import { PILOTS } from './pilots.ts';
import { sessions } from './play.ts';

/** How often in a thousand frames a man on his feet reverses the push he gave the frame before, or the way he turns. */
export async function chatter(seeds: readonly number[], names: readonly string[], length = 3000): Promise<Record<string, { n: number; push: number; turn: number }>> {
  const open = await sessions(), out: Record<string, { n: number; push: number; turn: number }> = {};
  for (const seed of seeds) for (const name of names) {
    const raid = open(seed, name === 'robot' ? -1 : 0, seed % 2 ? 'normal' : 'hard', 7, 'match'), last = raid.view.players.map(() => ({ vx: 0, vz: 0, yaw: 0, ax: 0, az: 0, turn: 0, run: 0 }));
    const input = { moveX: 0, moveZ: 0, attack: false, evade: false, awaken: false };
    for (let t = 1; t < length; t++) {
      const v = raid.view;
      input.moveX = input.moveZ = 0; input.attack = input.evade = false;
      if (v.phase === 'raid' && v.raidingSide === 0) PILOTS[name]?.(v, t, input);
      raid.step(input);
      v.players.forEach((p, i) => {
        const l = last[i]!, ax = p.vx - l.vx, az = p.vz - l.vz, d = p.yaw - l.yaw, turn = Math.atan2(Math.sin(d), Math.cos(d));
        l.run = p.onMat && p.act === 'move' && v.phase === 'raid' ? l.run + 1 : 0;
        if (l.run > 3) {
          const k = !p.raider ? 'defender' : name !== 'robot' && v.raidingSide === 0 ? 'thumb' : 'robot raider', s = (out[k] ??= { n: 0, push: 0, turn: 0 });
          s.n++;
          if (ax * l.ax + az * l.az < -0.01 && Math.min(Math.hypot(ax, az), Math.hypot(l.ax, l.az)) > 0.12) s.push++;
          if (turn * l.turn < 0 && Math.min(Math.abs(turn), Math.abs(l.turn)) > 0.03) s.turn++;
        }
        Object.assign(l, { vx: p.vx, vz: p.vz, yaw: p.yaw, ax, az, turn });
      });
    }
    raid.dispose();
  }
  for (const s of Object.values(out)) { s.push *= 1000 / s.n; s.turn *= 1000 / s.n; }
  return out;
}
