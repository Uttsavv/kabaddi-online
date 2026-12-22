import { readFileSync, writeFileSync } from 'node:fs';
import { defaultSkeleton, loadMotion } from '../../../src/motion/index.ts';
import { Body } from '../../../src/motion/body.ts';
import { JOINTS } from '../../../src/motion/db.ts';
import { mannequin, PALETTES } from './mannequin.ts';
import { Image, render } from './raster.ts';
import type { Ball } from './raster.ts';

/** clips.ts <act> <out.png> [columns] : every take of an act as the game stores it. */
const [act, out, columns = '14'] = process.argv.slice(2);
const file = readFileSync(new URL('../../../assets/motion.bin', import.meta.url));
const db = loadMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), list = db.byAct.get(act) ?? [], cols = Number(columns);
const W = 170, H = 190, img = new Image(cols * W, list.length * H), skel = defaultSkeleton(), body = new Body(db, skel), rot = new Float64Array(JOINTS * 4), hips = new Float64Array(3);
const hand = { curl: 0.3, spread: 0.3, thumb: 0.2 };
list.forEach((c, row) => {
  for (let i = 0; i < cols; i++) {
    const f = (i / (cols - 1)) * (c.n - 1.01), balls: Ball[] = [];
    db.sample(c, f, 0, rot, hips);
    body.fk(rot, hips[0], hips[1], hips[2]);
    body.write([hand, hand], 0);
    mannequin(skel, body.pose.rot, body.pose.world, PALETTES[0], balls);
    render(img, i * W, row * H, W - 2, H - 2, { eye: [3.6, 1.3, 2.4], at: [0, 0.8, 0], fov: 32 }, balls);
    img.text(`${f.toFixed(0)}${f >= c.hit && f - (c.n - 1.01) / (cols - 1) < c.hit ? ' HIT' : ''}`, i * W + 4, row * H + H - 14);
  }
  img.text(`${c.style} ${c.take} ${c.dir.toFixed(1)} ${c.lie} ${c.limb}`, 4, row * H + 4);
});
writeFileSync(out, img.png());
