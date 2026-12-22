// One page with everything inside: engine, athletes, courts, music and fonts, packed once and unpacked in the browser.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const here = new URL('.', import.meta.url).pathname, root = here + '../';
const read = (f) => fs.readFileSync(root + f);
const engine = process.argv.includes('--engine');
if (engine) {
  execFileSync('cargo', ['build', '--profile', 'wasm', '--target', 'wasm32-unknown-unknown', '-p', 'kabaddi-wasm'], { cwd: root + 'engine', stdio: 'inherit' });
  fs.copyFileSync(root + 'engine/target/wasm32-unknown-unknown/wasm/kabaddi_wasm.wasm', here + 'engine.wasm');
}
/** Keeps the body and drops the old clips: every move is made live now. */
function bodyOnly(glb) {
  const n = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + n)), bin = glb.subarray(28 + n);
  delete j.animations;
  const used = new Set();
  for (const m of j.meshes) for (const p of m.primitives) { used.add(p.indices); for (const a of [p.attributes, ...(p.targets ?? [])]) for (const k in a) used.add(a[k]); }
  for (const s of j.skins) used.add(s.inverseBindMatrices);
  const views = new Set(j.images.map((i) => i.bufferView));
  for (const i of used) { const a = j.accessors[i]; if (a.bufferView !== undefined) views.add(a.bufferView); if (a.sparse) views.add(a.sparse.indices.bufferView).add(a.sparse.values.bufferView); }
  const parts = [];
  let at = 0;
  j.bufferViews.forEach((v, i) => {
    if (!views.has(i)) { Object.assign(v, { byteOffset: 0, byteLength: 4 }); return; }
    const b = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), pad = -b.length & 3;
    v.byteOffset = at; at += b.length + pad; parts.push(b, Buffer.alloc(pad));
  });
  j.accessors.forEach((a, i) => { if (!used.has(i)) { delete a.sparse; Object.assign(a, { bufferView: undefined, count: 1, byteOffset: undefined }); } });
  j.buffers[0].byteLength = at;
  const text = Buffer.from(JSON.stringify(j)), head = Buffer.concat([text, Buffer.alloc(-text.length & 3, 32)]), body = Buffer.concat(parts), out = Buffer.alloc(20);
  out.write('glTF'); out.writeUInt32LE(2, 4); out.writeUInt32LE(28 + head.length + body.length, 8); out.writeUInt32LE(head.length, 12); out.write('JSON', 16);
  const mid = Buffer.alloc(8); mid.writeUInt32LE(body.length); mid.write('BIN\0', 4);
  return Buffer.concat([out, head, mid, body]);
}
const files = {
  engine: read('game/engine.wasm'), roster: bodyOnly(read('studio/athlete/roster.glb')), pavilion: read('raid/assets/pavilion.glb'), village: read('raid/assets/village.glb'),
  menu: read('audio/kabaddi_menu_A.mp3'), raid: read('audio/kabaddi_raidloop_A.mp3'), sting: read('audio/kabaddi_stinger_A.mp3'), win: read('audio/kabaddi_victory_B.mp3'),
};
const index = {};
let at = 0;
for (const k in files) { index[k] = [at, files[k].length]; at += files[k].length; }
const pack = gzipSync(Buffer.concat(Object.values(files)), { level: 9 });

// The two venue kits load from the pack instead of being bundled a second time.
const packed = { name: 'packed', setup(b) {
  b.onResolve({ filter: /\.glb$/ }, (a) => ({ path: a.path, namespace: 'packed' }));
  b.onLoad({ filter: /.*/, namespace: 'packed' }, (a) => ({ contents: `import { files } from './pack.js'; export default { get buffer() { return files.${a.path.match(/(\w+)\.glb/)[1]}; } };`, resolveDir: here + 'src' }));
} };
const js = (await esbuild.build({ entryPoints: [here + 'src/main.js'], bundle: true, minify: !process.argv.includes('--debug'), format: 'iife', target: 'es2022', write: false, legalComments: 'none', plugins: [packed] })).outputFiles[0].text;
const svg = (f) => read(`design/logos/${f}.svg`).toString().replace(/<metadata>.*?<\/metadata>/s, '').replace(/ xmlns:c2pa="[^"]*"/, '');
const font = (f) => read(`node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-${f}.woff2`).toString('base64');
const fonts = ['normal', 'italic'].map((s) => `@font-face{font-family:Archivo;font-style:${s};font-weight:100 900;font-stretch:62% 125%;src:url(data:font/woff2;base64,${font(s)}) format("woff2")}`).join('');
const tokens = read('design/tokens.css').toString().replace(/@import .*\n/, '');
const html = read('game/src/index.html').toString()
  .replace('/*STYLE*/', () => fonts + tokens + read('game/src/style.css'))
  .replace('<!--CHANT-->', () => svg('chant-lockup-ondark'))
  .replace('<!--SCRIPT-->', () => `<script>window.PACK=[${JSON.stringify(index)},"${pack.toString('base64')}"]</script><script>${js.replace(/<\/script/g, '<\\/script')}</script>`);
fs.mkdirSync(here + 'dist', { recursive: true });
fs.writeFileSync(here + 'dist/index.html', html);
console.log(`game ${(html.length / 1e6).toFixed(1)} MB`);
