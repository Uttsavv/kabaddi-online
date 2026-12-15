import * as esbuild from 'esbuild';
import fs from 'fs';
const r = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none', loader: { '.glb':'binary', '.json': 'json' }, define: { 'process.env.NODE_ENV': '"production"' } });
const js = r.outputFiles[0].text;
const ath = fs.readFileSync('../raid/assets/athlete.glb').toString('base64');
const mv = fs.readFileSync('../studio/clips/kabaddi_moves.glb').toString('base64');
const raider = fs.readFileSync('../studio/athlete/raider.glb').toString('base64');
const cover = fs.readFileSync('../studio/athlete/cover.glb').toString('base64');
const kit = fs.readFileSync('../studio/athlete/kit.glb').toString('base64');
const mhr = fs.readFileSync('../studio/athlete/mhr.glb').toString('base64');
const fit = fs.readFileSync('../studio/athlete/fit.glb').toString('base64');
const league = fs.readFileSync('../raid/assets/league.glb').toString('base64');
const mh = fs.readFileSync('../studio/athlete/athlete_mh.glb').toString('base64');
const mc = fs.readFileSync('../studio/mocap/kabaddi_mocap.glb').toString('base64');
const mcInfo = fs.readFileSync('../studio/mocap/mocap_info.json', 'utf8');
const loader = fs.readFileSync('gamedata.js', 'utf8');
// Design system (copied from the project's kabaddi/design): tokens + components CSS, and the Design tab's content.
const tokens = fs.readFileSync('../design/tokens.css', 'utf8').replace(/@import\s+url\([^)]*\)\s*;/g, '') + '\n' + fs.readFileSync('../design/components.css', 'utf8').replace(/@import\s+url\([^)]*\)\s*;/g, '');
const svgs = (dir) => Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort().map((f) => [f.replace(/\.svg$/, ''), fs.readFileSync(dir + '/' + f, 'utf8').replace(/<\?xml[^>]*>/, '').replace(/<metadata[\s\S]*?<\/metadata>/g, '')]));
const previews = fs.readdirSync('../design/previews').filter((f) => f.endsWith('.html') && f !== 'Cover.html').sort().map((f) => { const t = fs.readFileSync('../design/previews/' + f, 'utf8'); const m = t.match(/@dsCard([^>]*)-->/) || []; const a = (k) => ((m[1] || '').match(new RegExp(k + '="([^"]*)"')) || [])[1] || ''; return { name: f.replace('.html', ''), group: a('group'), sub: a('subtitle'), body: (t.match(/<body[^>]*>([\s\S]*)<\/body>/) || [, ''])[1] }; });
const design = { logos: svgs('../design/logos'), icons: svgs('../design/icons'), previews };
const html = fs.readFileSync('src/index.html', 'utf8').replace('/*TOKENS*/', () => tokens).replace('<script>/*BUNDLE*/</script>', () =>
  `<script>window.__ATHLETE__="${ath}";window.__MOVES__="${mv}";window.__RAIDER__="${raider}";window.__COVER__="${cover}";window.__KIT__="${kit}";window.__MHR__="${mhr}";window.__FIT__="${fit}";window.__LEAGUE__="${league}";window.__BODY_MH__="${mh}";window.__MOCAP__="${mc}";window.__MOCAP_INFO__=${mcInfo};window.__LOADER__=${JSON.stringify(loader).replace(/</g, '\\u003c')};window.__DESIGN__=${JSON.stringify(design).replace(/</g, '\\u003c')};</script><script>${js.replace(/<\/script/g, '<\\/script')}</script>`);
const out = process.env.WB_OUT || 'dist/index.html';
fs.mkdirSync(out.replace(/\/[^/]*$/, ''), { recursive: true });
fs.writeFileSync(out, html);
console.log('bytes', html.length);
