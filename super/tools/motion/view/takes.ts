import { readFileSync, writeFileSync } from 'node:fs';
import { BONES } from '../../../src/contract.ts';
import { defaultSkeleton } from '../../../src/motion/skeleton.ts';
import { mannequin, PALETTES } from './mannequin.ts';
import { Image, render } from './raster.ts';
import type { Ball } from './raster.ts';

const [src, dst, mode = 'side'] = process.argv.slice(2);
const buf = readFileSync(src);
const n = buf.readUInt32LE(0);
const head = JSON.parse(buf.subarray(4, 4 + n).toString());
const data = new Float32Array(buf.buffer.slice(buf.byteOffset + 4 + n, buf.byteOffset + buf.length));
const skel = defaultSkeleton();
const cols = Math.max(...head.takes.map((t: { frames: number[] }) => t.frames.length));
const W = Math.min(190, Math.floor(2600 / cols)), H = 230;
const img = new Image(cols * W, head.takes.length * H);
const J: number = head.names.length;
const map = BONES.map(([b]) => head.names.indexOf(b) as number);
let at = 0;
head.takes.forEach((t: { take: string; frames: number[]; total: number; contacts: number[][] }, row: number) => {
  t.frames.forEach((fr, c) => {
    const rot = new Float32Array(BONES.length * 4), world = new Float32Array(BONES.length * 3), g = new Float32Array(BONES.length * 4);
    const hips = data.subarray(at + J * 4, at + J * 4 + 3);
    BONES.forEach(([, p], i) => {
      if (map[i] >= 0) rot.set(data.subarray(at + map[i] * 4, at + map[i] * 4 + 4), i * 4); else rot[i * 4 + 3] = 1;
      if (p === null) { g.set(rot.subarray(0, 4)); world.set(hips); return; }
      const q = BONES.findIndex(([b]) => b === p);
      const [ax, ay, az, aw] = g.subarray(q * 4), [bx, by, bz, bw] = rot.subarray(i * 4);
      g.set([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], i * 4);
      const x = skel.rest[i * 3] - skel.rest[q * 3], y = skel.rest[i * 3 + 1] - skel.rest[q * 3 + 1], z = skel.rest[i * 3 + 2] - skel.rest[q * 3 + 2];
      const tx = 2 * (ay * z - az * y), ty = 2 * (az * x - ax * z), tz = 2 * (ax * y - ay * x);
      world[i * 3] = world[q * 3] + x + aw * tx + ay * tz - az * ty;
      world[i * 3 + 1] = world[q * 3 + 1] + y + aw * ty + az * tx - ax * tz;
      world[i * 3 + 2] = world[q * 3 + 2] + z + aw * tz + ax * ty - ay * tx;
    });
    at += J * 4 + 3;
    const balls: Ball[] = [];
    mannequin(skel, rot, world, PALETTES[0], balls);
    const d = mode === 'front' ? [0, 0.5, 4.6] : mode === 'x' ? [4.6, 0.5, 0] : [3.4, 0.9, 3.0];
    render(img, c * W, row * H, W, H, { eye: [hips[0] + d[0], 1 + d[1], hips[2] + d[2]], at: [hips[0], 0.85, hips[2]], fov: 28 }, balls);
    img.text(`${fr} ${t.contacts[c][0] ? 'L' : '-'}${t.contacts[c][1] ? 'R' : '-'}`, c * W + 4, row * H + H - 14);
  });
  img.text(`${t.take} /${t.total}`, 4, row * H + 4, 3);
});
writeFileSync(dst, img.png());
