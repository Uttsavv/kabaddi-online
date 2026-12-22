import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

/** Every asset in one file: the length of the index, the index as JSON, then the files. */
export async function pack(assets) {
  const index = {}, bodies = [];
  let end = 0;
  for (const f of (await readdir(assets, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && e.name !== 'licences.json').sort((a, b) => join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
    const path = join(f.parentPath, f.name), body = await readFile(path);
    index[relative(assets, path)] = [end, body.length];
    bodies.push(body);
    end += body.length;
  }
  const head = Buffer.from(JSON.stringify(index)), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  return Buffer.concat([size, head, ...bodies]);
}
