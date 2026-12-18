import { launch, fileUrl } from '../tools/browser.mjs';
import fs from 'fs';
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(fileUrl(import.meta.url, 'dist/index.html'));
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
fs.writeFileSync(new URL('clips/kabaddi_moves.glb', import.meta.url), Buffer.from(r.b64, 'base64'));
// Where each player starts goes to the workbench, which places the clips; the root motion file keeps its old shape.
const metaFile = new URL('../workbench/src/clipmeta.json', import.meta.url), meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
for (const [name, m] of Object.entries(r.motion)) { if (meta[name]) meta[name].start = m.start.map((v, i) => +v.toFixed(i === 2 ? 1 : 3)); delete m.start; }
fs.writeFileSync(metaFile, JSON.stringify(meta));
fs.writeFileSync(new URL('clips/kabaddi_moves_rootmotion.json', import.meta.url), JSON.stringify(r.motion));
console.log(r.names.length, 'clips; reloaded', r.back, 'tracks', r.tracks, 'bytes', Buffer.from(r.b64,'base64').length, errs);
console.log(r.names.join(' '));
await browser.close();
