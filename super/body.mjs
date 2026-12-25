import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

/** Older bodies are taken out of git with the code that drew them. */
const { values } = parseArgs({ options: { out: { type: 'string' }, dev: { type: 'boolean', default: false } } });
const here = import.meta.dirname, root = join(here, '..'), src = join(here, 'src/body'), out = resolve(values.out ?? join(here, 'dist-body')), modules = join(root, 'node_modules');
const releases = JSON.parse(await readFile(join(src, 'releases.json'), 'utf8'));
/** Every version shares one three.js, so that they can stand in one scene. */
const shared = { name: 'shared', setup: (b) => b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })) };
const options = { bundle: true, minify: !values.dev, format: 'esm', target: 'es2022', logLevel: 'warning' };
async function pack(dir) {
  const names = (await readdir(dir)).sort(), files = await Promise.all(names.map((n) => readFile(join(dir, n)))), index = {}, size = Buffer.alloc(4);
  let at = 0;
  files.forEach((f, i) => { index[names[i]] = [at, f.length]; at += f.length; });
  const head = Buffer.from(JSON.stringify(index));
  size.writeUInt32LE(head.length);
  return Buffer.concat([size, head, ...files]);
}
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({ ...options, stdin: { contents: "export * from 'three';", resolveDir: here }, outfile: join(out, 'three.js') });
await build({ ...options, stdin: { contents: "export * from 'three/addons/controls/OrbitControls.js';", resolveDir: here }, plugins: [shared], outfile: join(out, 'orbit.js') });
await build({ ...options, entryPoints: [join(src, 'main.ts')], plugins: [shared], external: ['three/addons/controls/OrbitControls.js'], outfile: join(out, 'main.js') });
for (const { id, ref } of releases) {
  let from = here;
  if (ref) {
    from = await mkdtemp(join(tmpdir(), 'body-'));
    execFileSync('tar', ['-x', '-C', from], { input: execFileSync('git', ['archive', ref, 'super/src', 'super/assets/athletes'], { cwd: root, maxBuffer: 1 << 28 }) });
    await symlink(modules, join(from, 'node_modules'));
    from = join(from, 'super');
  }
  await build({ ...options, stdin: { contents: "export { Athlete, loadAthletes } from './src/athlete/index.ts'; export { ROSTER } from './src/athlete/roster.ts';", resolveDir: from }, plugins: [shared], inject: [join(src, 'pack.ts')], outfile: join(out, 'versions', id, 'athlete.js') });
  await mkdir(join(out, 'versions', id, 'athletes'));
  await writeFile(join(out, 'versions', id, 'athletes/all.bin'), await pack(join(from, 'assets/athletes')));
}
await writeFile(join(out, 'versions.json'), JSON.stringify(releases));
for (const f of ['index.html', 'style.css', 'moves.bin', 'moves.json']) await cp(join(src, f), join(out, f));
await cp(join(here, 'assets/motion.bin'), join(out, 'motion.bin'));
await cp(join(modules, '@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'), join(out, 'archivo.woff2'));
const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()), sizes = await Promise.all(files.map(async (f) => (await stat(join(f.parentPath, f.name))).size));
console.log(`${files.length} files, ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB`);
