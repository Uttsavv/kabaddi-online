/* global kit */
// NODE_PATH=$(npm root -g) node super/tools/sound/render.mjs <record.json> <out.wav> [--only heart,voice] [--seconds n]
// Plays a recorded raid through the real runtime on an offline context, one tick at a time.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { open } from './page.mjs';

const { values: o, positionals: [record, out] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string', default: '' }, seconds: { type: 'string' } } });
const root = join(import.meta.dirname, '../..');
const bundle = await build({ stdin: { contents: `export * from './src/sound/index.ts'; import { SHOTS } from './src/sound/bank.ts'; export const LENGTHS = (name) => SHOTS[name][2];`, resolveDir: root, loader: 'ts' }, bundle: true, format: 'iife', globalName: 'kit', write: false });
const { tab, close } = await open(root, '/', { '/index.html': '<!doctype html><script src="kit.js"></script>', '/kit.js': bundle.outputFiles[0].text, '/record.json': await readFile(record) });
const made = await tab.evaluate(async ([only, seconds]) => {
  const rows = await (await fetch('/record.json')).json(), long = Number(seconds) || rows.length / 60, ctx = new OfflineAudioContext(2, Math.floor(long * 48000), 48000);
  const sound = new kit.Sound(), buffers = await kit.decodeAll('/assets/sound'), plays = [];
  sound.attach(ctx, buffers);
  const m = sound.mixer, play = m.play.bind(m);
  let tick = 0;
  m.play = (name, bus, gain, ...rest) => { plays.push([+(ctx.currentTime + (rest[2] ?? 0)).toFixed(4), name, bus, +gain.toFixed(2), +(rest[1] ?? 0).toFixed(2)]); return play(name, bus, gain, ...rest); };
  if (only.length) {
    const solo = m.play, loop = m.loop.bind(m), home = { bed: 'crowd', heat: 'crowd', chant: 'crowd', aura: 'hits' };
    m.play = (name, bus, ...rest) => (only.includes(bus) ? solo(name, bus, ...rest) : kit.LENGTHS(name));
    m.loop = (name, ...rest) => { if (only.includes(home[name] ?? 'music')) loop(name, ...rest); };
  }
  const last = Math.min(rows.length, Math.floor(long * 60) - 1);
  let cpu = 0;
  const turn = () => {
    const r = rows[tick++], t0 = performance.now();
    sound.update(r.view, r.events, r.beat, 1 / 60, r.yaw);
    cpu += performance.now() - t0;
    if (tick < last) ctx.suspend(tick / 60).then(turn);
    ctx.resume();
  };
  ctx.suspend(0).then(turn);
  const t0 = performance.now(), b = await ctx.startRendering(), wall = performance.now() - t0;
  const x = new Int16Array(b.length * 2), l = b.getChannelData(0), r = b.getChannelData(1);
  for (let i = 0; i < b.length; i++) { x[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767; x[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
  let s = '';
  const u = new Uint8Array(x.buffer);
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return { pcm: btoa(s), plays, wall, cpu: cpu / last, seconds: long, memory: Object.values(buffers).reduce((n, q) => n + q.length * q.numberOfChannels * 4, 0) / 1e6 };
}, [o.only.split(',').filter(Boolean), o.seconds]);
await close();
const pcm = Buffer.from(made.pcm, 'base64'), h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
await writeFile(out, Buffer.concat([h, pcm]));
await writeFile(out.replace(/\.wav$/, '.json'), JSON.stringify(made.plays));
console.log(`${made.seconds.toFixed(1)} s rendered in ${(made.wall / 1000).toFixed(1)} s, ${made.plays.length} sounds started, ${made.cpu.toFixed(3)} ms a tick, ${made.memory.toFixed(0)} MB decoded`);
