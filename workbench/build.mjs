import * as esbuild from 'esbuild';
import fs from 'fs';
import { createHash } from 'node:crypto';
const r = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none', loader: { '.glb':'binary', '.json': 'json' }, define: { 'process.env.NODE_ENV': '"production"' } });
const js = r.outputFiles[0].text;
const MODELS = {
  __ATHLETE__: '../raid/assets/athlete.glb',
  __MOVES__: '../studio/clips/kabaddi_moves.glb',
  __RAIDER__: '../studio/athlete/raider.glb',
  __COVER__: '../studio/athlete/cover.glb',
  __ROSTER__: '../studio/athlete/roster.glb',
  __ROSTER_DETAIL__: '../studio/athlete/roster-detail.glb',
  __COURT__: '../studio/athlete/court.glb',
  __DETAIL__: '../studio/athlete/court-detail.glb',
  __KIT__: '../studio/athlete/kit.glb',
  __MHR__: '../studio/athlete/mhr.glb',
  __FIT__: '../studio/athlete/fit.glb',
  __LEAGUE__: '../raid/assets/league.glb',
  __BODY_MH__: '../studio/athlete/athlete_mh.glb',
  __MOCAP__: '../studio/mocap/kabaddi_mocap.glb',
};
const mcInfo = fs.readFileSync('../studio/mocap/mocap_info.json', 'utf8');
const loader = fs.readFileSync('gamedata.js', 'utf8');
// Design system (copied from the project's kabaddi/design): tokens + components CSS, and the Design tab's content.
const tokens = fs.readFileSync('../design/tokens.css', 'utf8').replace(/@import\s+url\([^)]*\)\s*;/g, '') + '\n' + fs.readFileSync('../design/components.css', 'utf8').replace(/@import\s+url\([^)]*\)\s*;/g, '');
const svgs = (dir) => Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort().map((f) => [f.replace(/\.svg$/, ''), fs.readFileSync(dir + '/' + f, 'utf8').replace(/<\?xml[^>]*>/, '').replace(/<metadata[\s\S]*?<\/metadata>/g, '')]));
const previews = fs.readdirSync('../design/previews').filter((f) => f.endsWith('.html') && f !== 'Cover.html').sort().map((f) => { const t = fs.readFileSync('../design/previews/' + f, 'utf8'); const m = t.match(/@dsCard([^>]*)-->/) || []; const a = (k) => ((m[1] || '').match(new RegExp(k + '="([^"]*)"')) || [])[1] || ''; return { name: f.replace('.html', ''), group: a('group'), sub: a('subtitle'), body: (t.match(/<body[^>]*>([\s\S]*)<\/body>/) || [, ''])[1] }; });
const design = { logos: svgs('../design/logos'), icons: svgs('../design/icons'), previews };
const later = `window.__MOCAP_INFO__=${mcInfo};window.__LOADER__=${JSON.stringify(loader).replace(/</g, '\\u003c')};window.__DESIGN__=${JSON.stringify(design).replace(/</g, '\\u003c')};`;
const page = (models) => fs.readFileSync('src/index.html', 'utf8').replace('/*TOKENS*/', () => tokens).replace('<script>/*BUNDLE*/</script>', () => `<script>${models}${later}</script><script>${js.replace(/<\/script/g, '<\\/script')}</script>`);
const split = process.env.WB_SPLIT;
if (split) {
  // Models as files beside the page. The bodies share many buffers, so each distinct one is stored once.
  const MOST = 24e6, files = [], seen = new Map(), index = {}, digest = (bytes) => createHash('sha1').update(bytes).digest('hex');
  let open = null;
  const place = (bytes) => {
    const key = digest(bytes);
    if (!seen.has(key)) {
      if (!open || open.size + bytes.length > MOST) files.push((open = { name: `old-${files.length}.bin`, parts: [], size: 0 }));
      seen.set(key, [files.indexOf(open), open.size, bytes.length]);
      open.parts.push(bytes);
      open.size += bytes.length;
    }
    return seen.get(key);
  };
  const pieces = (b) => {
    const base = 28 + b.readUInt32LE(12), views = JSON.parse(b.subarray(20, base - 8)).bufferViews.map((v) => [base + (v.byteOffset || 0), v.byteLength]).sort((p, q) => p[0] - q[0]), out = [];
    let at = 0;
    for (const [start, length] of views) {
      if (start < at || !length) continue;
      if (start > at) out.push([at, start]);
      out.push([start, (at = start + length)]);
    }
    if (at < b.length) out.push([at, b.length]);
    return out;
  };
  // The new workbench shows this one by itself, so it stays whole.
  const whole = fs.readFileSync(MODELS.__ROSTER__);
  files.push({ name: 'roster.bin', parts: [whole], size: whole.length });
  for (const [from, to] of pieces(whole)) seen.set(digest(whole.subarray(from, to)), [0, from, to - from]);
  for (const [name, path] of Object.entries(MODELS)) { const b = fs.readFileSync(path); index[name] = pieces(b).map(([from, to]) => place(b.subarray(from, to))); }
  const loads = `const F=${JSON.stringify(files.map((f) => f.name))}.map((u)=>fetch(u).then((r)=>{if(!r.ok)throw new Error(u+": "+r.status);return r.arrayBuffer()}));for(const[n,p]of Object.entries(${JSON.stringify(index)}))window[n]=async()=>{const b=await Promise.all(F),o=new Uint8Array(p.reduce((s,x)=>s+x[2],0));let a=0;for(const[f,i,l]of p){o.set(new Uint8Array(b[f],i,l),a);a+=l}return o.buffer};`;
  const local = '<style>@font-face{font-family:Archivo;src:url(archivo.woff2) format("woff2");font-weight:100 900;font-stretch:62% 125%}@font-face{font-family:Archivo;src:url(archivo-italic.woff2) format("woff2");font-weight:100 900;font-stretch:62% 125%;font-style:italic}@font-face{font-family:Mukta;src:url(mukta.woff2) format("woff2");font-weight:600 800}</style>';
  fs.mkdirSync(split, { recursive: true });
  for (const f of files) fs.writeFileSync(`${split}/${f.name}`, Buffer.concat(f.parts));
  fs.writeFileSync(`${split}/old.html`, page(`{${loads}}`).replace(/<link[^>]*fonts\.g[^>]*>\s*/g, '').replace('<style>', () => `${local}<style>`));
} else {
  const html = page(Object.entries(MODELS).map(([n, p]) => `window.${n}="${fs.readFileSync(p).toString('base64')}";`).join(''));
  const out = process.env.WB_OUT || 'dist/index.html';
  fs.mkdirSync(out.replace(/\/[^/]*$/, ''), { recursive: true });
  fs.writeFileSync(out, html);
  console.log('bytes', html.length);
}
