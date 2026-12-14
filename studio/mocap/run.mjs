import * as esbuild from 'esbuild'; import fs from 'fs'; import { chromium } from 'playwright-core';
const js = (await esbuild.build({ entryPoints: ['rt/driver.js'], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('E', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('C', m.text()); });
await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
await p.evaluate((g) => window.loadTarget(g), fs.readFileSync('assets/athlete.glb').toString('base64'));
for (const j of jobs) { const r = await p.evaluate(([k, d, n, o]) => window.retarget(k, d, n, o), [j.kind, fs.readFileSync(j.file).toString('base64'), j.name, j.opts || {}]); console.log(JSON.stringify(r)); }
fs.writeFileSync(process.argv[3], Buffer.from(await p.evaluate(() => window.exportClips()), 'base64')); console.log('wrote', process.argv[3], fs.statSync(process.argv[3]).size);
await b.close();
