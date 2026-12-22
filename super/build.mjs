import { cp, mkdir, rm, stat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false }, out: { type: 'string' } } });
const here = import.meta.dirname, out = values.out ? resolve(values.out) : join(here, 'dist'), fonts = join(here, '../node_modules');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const minify = !values.dev;
await build({ entryPoints: [join(here, 'src/game/main.ts')], outfile: join(out, 'main.js'), bundle: true, minify, format: 'esm', target: 'es2022', logLevel: 'warning' });
await build({ entryPoints: [join(here, 'src/game/style.css')], outfile: join(out, 'style.css'), bundle: true, minify, external: ['*.woff2'], logLevel: 'warning' });
await cp(join(here, 'src/game/index.html'), join(out, 'index.html'));
await cp(join(here, 'assets'), join(out, 'assets'), { recursive: true });
await cp(join(fonts, '@fontsource-variable/archivo/files/archivo-latin-standard-italic.woff2'), join(out, 'archivo.woff2'));
await cp(join(fonts, '@fontsource/mukta/files/mukta-devanagari-800-normal.woff2'), join(out, 'mukta.woff2'));
const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
const sizes = await Promise.all(files.map((f) => stat(join(f.parentPath, f.name))));
console.log(`${files.length} files, ${(sizes.reduce((s, f) => s + f.size, 0) / 1e6).toFixed(1)} MB`);
