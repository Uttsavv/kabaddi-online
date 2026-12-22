import { readFileSync, writeFileSync } from 'node:fs';
import { Choreographer, defaultSkeleton, loadMotion } from '../../../src/motion/index.ts';
import { mannequin, PALETTES } from './mannequin.ts';
import { Image, render } from './raster.ts';
import type { Ball } from './raster.ts';
import { play } from './play.ts';
import { SCENES } from './scenes.ts';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const name: string = args.scene ?? 'sprint', view: string = args.view ?? 'side';
const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url));
const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const scene = args.sim ? null : SCENES[name](), game = args.sim ? await play(Number(args.sim)) : null;
const focus = scene?.focus ?? -1, length = scene?.length ?? 6, world = game?.view ?? scene!.stage.view;
const from = Number(args.from ?? 0), to = Number(args.to ?? length), every = Number(args.every ?? 2), who = Number(args.focus ?? focus);
const skels = world.players.map((_, i) => defaultSkeleton(1.72 + ((i * 37) % 11) * 0.016));
const troupe = new Choreographer(db, skels, Number(args.seed ?? 0));
const W = Number(args.w ?? 230), H = Number(args.h ?? 250), cols = Number(args.cols ?? 11);
const shots: { flip: number; balls: Ball[]; x: number; z: number; yaw: number; label: string }[] = [];
let yaw = 0, now = 0, flip = 1;
for (let i = 0; now < to; i++) {
  now += 1 / 60;
  let dt = 1 / 60;
  if (game) dt = game.step(); else { scene!.stage.step(dt); now = world.time; }
  const poses = troupe.update(world, dt);
  const m = who < 0 ? world.players.find((p) => p.raider)! : world.players[who];
  flip = m.raider && m.side === 1 ? -1 : 1;
  yaw += (m.yaw - yaw) * 0.05;
  if (now < from || i % every) continue;
  const balls: Ball[] = [];
  poses.forEach((p, k) => mannequin(skels[k], p.rot, p.world, PALETTES[world.players[k].side], balls));
  const a = troupe.actors[world.players.indexOf(m)];
  shots.push({ flip, balls, x: m.x, z: m.z, yaw, label: `${now.toFixed(2)} ${m.act} ${a.clip.act === 'loco' ? '' : ''}${a.clip.take}${a.mirror ? '-' : ''}:${a.time.toFixed(0)}` });
}
const rows = Math.ceil(shots.length / cols), img = new Image(cols * W, rows * H);
shots.forEach((s, i) => {
  const eye = view === 'rear' ? [s.x - 3.6 * s.flip, 1.5, s.z + 0.5] : view === 'front' ? [s.x + 4.2, 1.3, s.z + 0.8] : view === 'wide' ? [s.x - 5, 3.4, s.z - 5] : view === 'x' ? [s.x + 0.4, 1.2, s.z - 4.6] : [s.x + 2.6, 1.3, s.z - 3.8];
  const at = view === 'rear' ? [s.x + 1.2 * s.flip, 0.85, s.z] : view === 'wide' ? [s.x, 0.7, s.z] : [s.x, 0.85, s.z];
  const fov = view === 'rear' ? 44 : view === 'wide' ? 34 : Number(args.fov ?? 28);
  render(img, (i % cols) * W, Math.floor(i / cols) * H, W - 2, H - 2, { eye, at, fov }, s.balls);
  img.text(s.label, (i % cols) * W + 3, Math.floor(i / cols) * H + H - 14);
});
writeFileSync(args.out ?? `/home/user/lab/motion/strip_${name}_${view}.png`, img.png());
