import * as esbuild from 'esbuild'; import fs from 'fs'; import { launch } from '../../tools/browser.mjs';
const js = (await esbuild.build({ entryPoints: [new URL('driver.js', import.meta.url).pathname], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const b = await launch();
const p = await b.newPage(); p.on('pageerror', (e) => console.log('E', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('C', m.text()); });
await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
await p.evaluate((g) => window.loadTarget(g), fs.readFileSync(new URL('../../raid/assets/athlete.glb', import.meta.url)).toString('base64'));
const stances = {};
for (const j of jobs) {
  const r = await p.evaluate(([k, d, n, o]) => window.retarget(k, d, n, o), [j.kind, j.kind === 'stance' ? j.file : fs.readFileSync(j.file).toString('base64'), j.name, j.opts || {}]);
  if (r.stance) { stances[j.file] = { clip: j.name, ...r.stance }; delete r.stance; }
  console.log(JSON.stringify(r));
}
// where the moves keep the feet and hands while a stance clip plays (studio/src/moves.js)
fs.writeFileSync(new URL('stances.json', import.meta.url), JSON.stringify(stances, null, 1) + '\n');
fs.writeFileSync(process.argv[3], Buffer.from(await p.evaluate(() => window.exportClips()), 'base64')); console.log('wrote', process.argv[3], fs.statSync(process.argv[3]).size);
await b.close();
