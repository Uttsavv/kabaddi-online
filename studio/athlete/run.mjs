import * as esbuild from 'esbuild'; import fs from 'fs'; import { launch } from '../../tools/browser.mjs';
import { readGlb } from '../../tools/check-assets.mjs'; import { writeGlb } from '../../test/lib/glb.mjs';
const js = (await esbuild.build({ entryPoints: [new URL('assemble.js', import.meta.url).pathname], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
// Pass a single JSON string through Playwright. Serializing millions of
// numeric morph samples as remote objects exhausts Node's heap.
const raw = fs.readFileSync(process.argv[2], 'utf8');
const D = (process.env.MH_TEX_DIR || new URL('tex/', import.meta.url).pathname).replace(/\/?$/, '/'); const tex = {};
for (const p of JSON.parse(raw).parts) { if (p.mat.kitmask) tex[p.mat.kitmask] = 'data:image/png;base64,' + fs.readFileSync(p.mat.kitmask).toString('base64'); const f = p.mat.map.startsWith('/') ? p.mat.map : D + p.mat.map; if (fs.existsSync(f)) tex[p.mat.map] = `data:image/${f.endsWith('png') ? 'png' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64'); else console.log('missing', f); }
const b = await launch();
const p = await b.newPage(); p.on('pageerror', (e) => console.log('E', e.message)); p.on('console', (m) => console.log('C', m.text()));
await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
const out = await p.evaluate(([g, d, t, o]) => window.assemble(g, JSON.parse(d), t, o), [fs.readFileSync(process.argv[4] || new URL('../../raid/assets/athlete.glb', import.meta.url).pathname).toString('base64'), raw, tex, { maxTex: +process.env.MH_MAX_TEX || 2048 }]);
fs.writeFileSync(process.argv[3], canonical(sparseMorphs(Buffer.from(out, 'base64')))); console.log('wrote', process.argv[3], fs.statSync(process.argv[3]).size);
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
  for (const a of json.accessors || []) if (a.sparse) { a.sparse.indices.bufferView = remap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = remap.get(a.sparse.values.bufferView); }
  for (const im of json.images || []) im.bufferView = remap.get(im.bufferView);
  json.buffers[0].byteLength = off;
  return writeGlb({ json, bin: Buffer.concat(parts) });
}

// Morph targets touch a few joints' skin each: store only the vertices they move (glTF sparse accessors)
function sparseMorphs(buf) {
  const { json, bin } = readGlb(buf); const parts = [bin]; let off = bin.length;
  const add = (b) => { const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; } json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length }); parts.push(b); off += b.length; return json.bufferViews.length - 1; };
  for (const m of json.meshes) for (const pr of m.primitives) for (const t of pr.targets || []) for (const k in t) {
    const a = json.accessors[t[k]], v = json.bufferViews[a.bufferView], src = new Float32Array(bin.buffer.slice(bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0) + a.count * 12));
    const idx = []; for (let i = 0; i < a.count; i++) if (src[i * 3] || src[i * 3 + 1] || src[i * 3 + 2]) idx.push(i);
    if (idx.length > a.count * 0.6) continue;
    const vals = new Float32Array(idx.length * 3); idx.forEach((i, j) => vals.set(src.subarray(i * 3, i * 3 + 3), j * 3));
    const ib = add(Buffer.from(new Uint32Array(idx).buffer)), vb = add(Buffer.from(vals.buffer));
    delete a.bufferView; delete a.byteOffset; a.sparse = { count: idx.length, indices: { bufferView: ib, componentType: 5125 }, values: { bufferView: vb } };
    if (!idx.length) { a.sparse.count = 1; a.sparse.indices.bufferView = add(Buffer.from(new Uint32Array([0]).buffer)); a.sparse.values.bufferView = add(Buffer.from(new Float32Array(3).buffer)); }
  }
  const all = Buffer.concat(parts); json.buffers[0].byteLength = all.length;
  return dropUnused(json, all);
}
// the dense views the sparse ones replaced: drop them
function dropUnused(json, bin) {
  const used = new Set(); for (const a of json.accessors) { if (a.bufferView !== undefined) used.add(a.bufferView); if (a.sparse) { used.add(a.sparse.indices.bufferView); used.add(a.sparse.values.bufferView); } }
  for (const im of json.images || []) used.add(im.bufferView);
  const keep = json.bufferViews.map((_, i) => i).filter((i) => used.has(i)), remap = new Map(keep.map((i, j) => [i, j])), parts = []; let off = 0;
  const views = keep.map((i) => { const v = json.bufferViews[i], d = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), pad = (4 - (d.length % 4)) % 4; parts.push(d, Buffer.alloc(pad)); const nv = { ...v, byteOffset: off }; off += d.length + pad; return nv; });
  json.bufferViews = views;
  for (const a of json.accessors) { if (a.bufferView !== undefined) a.bufferView = remap.get(a.bufferView); if (a.sparse) { a.sparse.indices.bufferView = remap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = remap.get(a.sparse.values.bufferView); } }
  for (const im of json.images || []) im.bufferView = remap.get(im.bufferView);
  json.buffers[0].byteLength = off; return writeGlb({ json, bin: Buffer.concat(parts) });
}
