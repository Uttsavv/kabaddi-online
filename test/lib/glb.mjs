import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlb } from '../../tools/check-assets.mjs';

// GLTFLoader without a DOM: drop textures, keep meshes, skins and animations.
export async function parse(file) {
  const { json, bin } = readGlb(fs.readFileSync(file));
  for (const k of ['images', 'textures', 'samplers']) delete json[k];
  for (const m of json.materials || []) {
    for (const k of ['normalTexture', 'emissiveTexture', 'occlusionTexture']) delete m[k];
    if (m.pbrMetallicRoughness) { delete m.pbrMetallicRoughness.baseColorTexture; delete m.pbrMetallicRoughness.metallicRoughnessTexture; }
  }
  const j = Buffer.from(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4));
  const b = bin ? Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]) : null;
  const out = Buffer.alloc(12 + 8 + j.length + (b ? 8 + b.length : 0));
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16); j.copy(out, 20);
  if (b) { out.writeUInt32LE(b.length, 20 + j.length); out.writeUInt32LE(0x004e4942, 24 + j.length); b.copy(out, 28 + j.length); }
  return new GLTFLoader().parseAsync(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '');
}


export function writeGlb({ json, bin }) {
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20), chunks = [j, bin && pad(bin, 0)].filter(Boolean);
  const total = 12 + chunks.reduce((n, c) => n + 8 + c.length, 0), out = Buffer.alloc(total);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  let off = 12;
  chunks.forEach((c, i) => { out.writeUInt32LE(c.length, off); out.writeUInt32LE(i ? 0x004e4942 : 0x4e4f534a, off + 4); c.copy(out, off + 8); off += 8 + c.length; });
  return out;
}
