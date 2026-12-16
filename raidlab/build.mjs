// Builds the Raid Lab into one self-contained HTML file: node build.mjs  ->  dist/index.html
// Reuses the arena and audio from ../raid/src, with its own athletes.js (adds the baked move clips).
import * as esbuild from 'esbuild';
import fs from 'fs';
const r = await esbuild.build({ entryPoints: ['src/lab.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none' });
const mocap = fs.readFileSync('../studio/mocap/kabaddi_mocap.glb').toString('base64');
const ath = fs.readFileSync('../studio/athlete/roster.glb').toString('base64');
const mv = fs.readFileSync('../studio/clips/kabaddi_moves.glb').toString('base64');
const html = fs.readFileSync('src/index.html', 'utf8').replace('<script>/*BUNDLE*/</script>', () => `<script>window.__MOCAP__="${mocap}";window.__ATHLETE__="${ath}";window.__MOVES__="${mv}";</script><script>${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html); console.log('bytes', html.length);
