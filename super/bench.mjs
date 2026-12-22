import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { pack } from './pack.mjs';

const { values } = parseArgs({ options: { dev: { type: 'boolean', default: false }, out: { type: 'string' }, 'no-old': { type: 'boolean', default: false } } });
const here = import.meta.dirname, root = join(here, '..'), src = join(here, 'src/bench'), design = join(root, 'design'), fonts = join(root, 'node_modules');
const out = values.out ? resolve(values.out) : join(here, 'dist-bench'), minify = !values.dev, text = (p) => readFile(p, 'utf8');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const assets = await pack(join(here, 'assets'));
await writeFile(join(out, 'assets.bin'), assets);
await cp(join(src, 'lab.wasm'), join(out, 'lab.wasm'));

const { squads } = JSON.parse(await text(join(root, 'workbench/gamedata.json')));
const skins = Object.fromEntries(squads.flatMap((s) => s.players.map((p) => [p.name, p.skin])));
const options = { bundle: true, minify, logLevel: 'warning' };
await build({ ...options, entryPoints: [join(src, 'main.ts')], outfile: join(out, 'main.js'), format: 'esm', target: 'es2022', define: { PACK_SIZE: String(assets.length), OLD_SKIN: JSON.stringify(skins) } });

const local = (css) => css.replace(/@import\s+url\([^)]*\)\s*;/g, '');
const tokens = local(await text(join(design, 'tokens.css'))), dark = tokens.slice(0, tokens.indexOf('[data-theme="light"]'));
/** The game's own keys, stick and buttons, so that driving a raid here looks as it does there. */
const PADS = /kbd|\.act\b|#(moves|stick|knob|touch|dodge|swap)\b|\.want\b|^@keyframes want$/, NOT = /\.main|#line/;
const pads = (css) => {
  let kept = '';
  for (let i = 0; i < css.length;) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let end = open + 1;
    for (let depth = 1; depth; end++) if (css[end] === '{') depth++; else if (css[end] === '}') depth--;
    const head = css.slice(i, open).trim(), body = css.slice(open + 1, end - 1);
    if (head.startsWith('@media')) { const inside = pads(body); if (inside) kept += `${head}{${inside}}`; }
    else if (head.startsWith('@')) { if (PADS.test(head)) kept += `${head}{${body}}`; }
    else { const mine = head.split(/,(?![^(]*\))/).filter((s) => PADS.test(s) && !NOT.test(s)); if (mine.length) kept += `${mine.join(',')}{${body}}\n`; }
    i = end;
  }
  return kept;
};
const gameCss = await text(join(here, 'src/game/style.css'));
const vars = (css) => [...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]);
await build({ ...options, stdin: { contents: `${tokens}\n${await text(join(src, 'style.css'))}\n${pads(gameCss)}`, loader: 'css', resolveDir: src }, outfile: join(out, 'style.css'), external: ['*.woff2'] });
await cp(join(src, 'index.html'), join(out, 'index.html'));

const svgs = async (dir) => Object.fromEntries(await Promise.all((await readdir(dir)).filter((f) => f.endsWith('.svg')).sort().map(async (f) => [f.slice(0, -4), (await text(join(dir, f))).replace(/<\?xml[^>]*>/, '').replace(/<metadata[\s\S]*?<\/metadata>/g, '')])));
const previews = await Promise.all((await readdir(join(design, 'previews'))).filter((f) => f.endsWith('.html') && !['Cover.html', 'font_options.html'].includes(f)).sort().map(async (f) => {
  const t = await text(join(design, 'previews', f)), card = t.match(/@dsCard([^>]*)-->/)?.[1] ?? '', at = (k) => card.match(new RegExp(`${k}="([^"]*)"`))?.[1] ?? '';
  return { name: f.slice(0, -5), group: at('group'), sub: at('subtitle'), body: t.match(/<body[^>]*>([\s\S]*)<\/body>/)?.[1] ?? '' };
}));
const css = `${tokens}\n${local(await text(join(design, 'components.css')))}`.replaceAll(':root', ':host').replaceAll('[data-theme="dark"]', ':host([data-theme="dark"])').replaceAll('[data-theme="light"]', ':host([data-theme="light"])');
await writeFile(join(out, 'design.json'), JSON.stringify({ css, tokens: vars(dark), game: vars(gameCss).filter(([n], i, all) => all.findIndex(([o]) => o === n) === i), logos: await svgs(join(design, 'logos')), icons: await svgs(join(design, 'icons')), previews }));
await cp(join(root, 'workbench/versions.json'), join(out, 'versions.json'));

for (const [from, to] of [['@fontsource-variable/archivo/files/archivo-latin-standard-normal', 'archivo'], ['@fontsource-variable/archivo/files/archivo-latin-standard-italic', 'archivo-italic'], ['@fontsource/mukta/files/mukta-devanagari-800-normal', 'mukta']]) await cp(join(fonts, `${from}.woff2`), join(out, `${to}.woff2`));
if (values['no-old']) await cp(join(root, 'studio/athlete/roster.glb'), join(out, 'roster.bin'));
else execFileSync('node', ['build.mjs'], { cwd: join(root, 'workbench'), stdio: 'inherit', env: { ...process.env, WB_SPLIT: out } });

const files = await readdir(out), sizes = await Promise.all(files.map(async (f) => (await stat(join(out, f))).size));
console.log(`${files.length} files, ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB`);
