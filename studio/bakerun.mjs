import { chromium } from 'playwright-core';
import fs from 'fs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('file:///root/wb/dist/index.html');
await page.waitForFunction(() => document.getElementById('load').classList.contains('hide'), null, { timeout: 60000 });
const r = await page.evaluate(async () => {
  const ids = WB.MOVES.filter(m => !['game','clip','lab','chars'].includes(m.group)).map(m => m.id);
  const { buf, motion, names } = await WB.bakeAll(ids);
  // round trip: reload and compare a pose
  const clips = await WB.loadClips(buf.slice(0));
  const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return { b64: btoa(s), motion, names, back: clips.length, tracks: clips[0].tracks.length };
});
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/kabaddi_moves.glb', Buffer.from(r.b64, 'base64'));
fs.writeFileSync('out/kabaddi_moves_rootmotion.json', JSON.stringify(r.motion));
console.log(r.names.length, 'clips; reloaded', r.back, 'tracks', r.tracks, 'bytes', Buffer.from(r.b64,'base64').length, errs);
console.log(r.names.join(' '));
await browser.close();
