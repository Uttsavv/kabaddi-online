import * as esbuild from 'esbuild'; import fs from 'fs'; import { launch } from '../../tools/browser.mjs';
import { readGlb } from '../../tools/check-assets.mjs'; import { writeGlb } from '../../test/lib/glb.mjs';
const js = (await esbuild.build({ entryPoints: [new URL('assemble.js', import.meta.url).pathname], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const D = (process.env.MH_TEX_DIR || new URL('tex/', import.meta.url).pathname).replace(/\/?$/, '/'); const tex = {};
for (const p of data.parts) { if (p.mat.kitmask) tex[p.mat.kitmask] = 'data:image/png;base64,' + fs.readFileSync(p.mat.kitmask).toString('base64'); const f = p.mat.map.startsWith('/') ? p.mat.map : D + p.mat.map; if (fs.existsSync(f)) tex[p.mat.map] = `data:image/${f.endsWith('png') ? 'png' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64'); else console.log('missing', f); }
const b = await launch();
const p = await b.newPage(); p.on('pageerror', (e) => console.log('E', e.message)); p.on('console', (m) => console.log('C', m.text()));
await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
const out = await p.evaluate(([g, d, t, o]) => window.assemble(g, d, t, o), [fs.readFileSync(process.argv[4] || new URL('../../raid/assets/athlete.glb', import.meta.url).pathname).toString('base64'), data, tex, { maxTex: +process.env.MH_MAX_TEX || 2048 }]);
fs.writeFileSync(process.argv[3], canonical(Buffer.from(out, 'base64'))); console.log('wrote', process.argv[3], fs.statSync(process.argv[3]).size);
await b.close();

// GLTFExporter writes images in the order their encodes finish: lay every buffer view out again in
// view order, images by image index, so the same input always gives the same bytes
function canonical(buf) {
  const { json, bin } = readGlb(buf), views = json.bufferViews, imgView = new Map((json.images || []).map((im, i) => [im.bufferView, i]));
  const order = views.map((_, i) => i).sort((a, b) => (imgView.has(a) - imgView.has(b)) || (imgView.has(a) ? imgView.get(a) - imgView.get(b) : a - b));
  const parts = []; let off = 0; const remap = new Map();
  for (const i of order) {
    const v = views[i], data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), pad = (4 - (data.length % 4)) % 4;
    remap.set(i, order.indexOf(i)); parts.push(data, Buffer.alloc(pad)); v.byteOffset = off; off += data.length + pad;
  }
  json.bufferViews = order.map((i) => views[i]);
  for (const a of json.accessors || []) if (a.bufferView !== undefined) a.bufferView = remap.get(a.bufferView);
  for (const im of json.images || []) im.bufferView = remap.get(im.bufferView);
  json.buffers[0].byteLength = off;
  return writeGlb({ json, bin: Buffer.concat(parts) });
}
