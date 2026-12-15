// node studio/athlete/poses.mjs out.json rig.glb clips.glb... : write samplePoses() for mhr_body.py
import * as esbuild from 'esbuild'; import fs from 'fs'; import { launch } from '../../tools/browser.mjs';
const [out, rig, ...clipFiles] = process.argv.slice(2);
const names = JSON.parse(process.env.POSE_BONES); const per = +(process.env.POSE_PER_CLIP || 4);
const js = (await esbuild.build({ entryPoints: [new URL('poses.js', import.meta.url).pathname], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const b = await launch(); const p = await b.newPage(); p.on('pageerror', (e) => console.log('E', e.message));
await p.setContent('<html></html>'); await p.addScriptTag({ content: js });
const r = await p.evaluate(([g, c, n, k]) => window.samplePoses(g, c, n, k), [fs.readFileSync(rig).toString('base64'), clipFiles.map((f) => fs.readFileSync(f).toString('base64')), per, names]);
fs.writeFileSync(out, JSON.stringify({ names, samples: r })); console.log('poses', r.length); await b.close();
