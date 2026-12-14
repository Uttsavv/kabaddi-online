import * as esbuild from 'esbuild'; import fs from 'fs'; import { chromium } from 'playwright-core';
const js = (await esbuild.build({ entryPoints: ['mh/assemble.js'], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const D = '/root/wb/mh/tex/'; const tex = {};
for (const p of data.parts) { if (p.mat.kitmask) tex[p.mat.kitmask] = 'data:image/png;base64,' + fs.readFileSync(p.mat.kitmask).toString('base64'); const f = D + p.mat.map; if (fs.existsSync(f)) tex[p.mat.map] = `data:image/${f.endsWith('png') ? 'png' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64'); else console.log('missing', f); }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('E', e.message)); p.on('console', (m) => console.log('C', m.text()));
await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
const out = await p.evaluate(([g, d, t]) => window.assemble(g, d, t), [fs.readFileSync('assets/athlete_quaternius.glb').toString('base64'), data, tex]);
fs.writeFileSync(process.argv[3], Buffer.from(out, 'base64')); console.log('wrote', process.argv[3], fs.statSync(process.argv[3]).size);
await b.close();
