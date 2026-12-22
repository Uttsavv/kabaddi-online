// NODE_PATH=$(npm root -g) node super/tools/stage/grounds.mjs <dist> [quality] [mud hall arena]: compares every ground with the arena for work per frame, memory on the graphics card, what stays behind after switching, and how well lines and men stand out.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';

const [dist, quality = 'medium', ...asked] = process.argv.slice(2), root = resolve(dist), names = ['arena', ...(asked.length ? asked : ['mud', 'hall']).filter((n) => n !== 'arena')];
/** The least the picture may offer: brightness of a line over the floor beside it, and how far each kit's colours are from what is behind them (CIELAB). */
const LEAST = { line: 2.8, faintest: 1.25, kit: 30, lost: 0.15 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const got = {};
const server = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html');
  try { const body = await readFile(join(root, path)); const own = path.match(/stage\/(\w+)\//)?.[1]; if (own) (got[own] ??= {})[path] = body.length; r.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream').end(body); } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const browser = await createRequire(import.meta.url)('playwright').chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const wrong = [], need = (ok, what) => { if (!ok) wrong.push(what); };
try {
  const tab = await browser.newPage({ viewport: { width: 844, height: 390 } });
  tab.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text().slice(0, 600)); });
  tab.on('pageerror', (e) => wrong.push(e.stack));
  await tab.goto(`http://127.0.0.1:${server.address().port}/?step&auto&seed=9&quality=${quality}`);
  await tab.waitForFunction(() => 'ready' in document.body.dataset, null, { timeout: 180_000 });
  need(!Object.keys(got).length, 'a ground was fetched before anybody asked for it');
  const out = await tab.evaluate(async (names) => {
    const g = window.game, { stage } = g, { renderer } = stage, gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, all = {};
    stage.adaptive = false;
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i)), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const lum = (px, i) => 0.2126 * LIN[px[i]] + 0.7152 * LIN[px[i + 1]] + 0.0722 * LIN[px[i + 2]];
    const lab = (px, i) => { const r = LIN[px[i]], v = LIN[px[i + 1]], b = LIN[px[i + 2]], x = f((0.4124 * r + 0.3576 * v + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * v + 0.0722 * b), z = f((0.0193 * r + 0.1192 * v + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
    const shot = () => { stage.render(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
    const mask = () => { const rt = stage.parts.post.scene, wide = rt.texture.type === 1016, a = wide ? new Uint16Array(W * H * 4) : new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, a); return (i) => a[i * 4 + 3] > (wide ? 0x3866 : 140); };
    const at = (list, k) => list.sort((a, b) => a - b)[Math.floor(k * (list.length - 1))], round = (v) => Math.round(v * 100) / 100;
    const men = stage.athletes.map((a) => a.object), hide = (test) => men.forEach((m, i) => { m.visible = !test(i); });
    for (const name of names) {
      await stage.ground(name);
      const built = renderer.info.programs.length;
      g.seed = 9; g.play();
      const sum = { calls: 0, triangles: 0 }, line = [], kit = [[], []];
      for (let t = 1; t <= 1500; t++) {
        g.advance(1, false);
        if (g.screen === 'after') document.getElementById('next').click();
        if (t % 150) continue;
        stage.render();
        const s = stage.stats; sum.calls = Math.max(sum.calls, s.calls); sum.triangles = Math.max(sum.triangles, s.triangles);
        if (stage.director.staged) continue;
        const marks = stage.parts.floor.mesh; marks.visible = false;
        hide(() => true); const bare = shot();
        for (const side of [0, 1]) {
          hide((i) => (i < 7 ? 0 : 1) !== side); const px = shot(), body = mask();
          for (let i = 0; i < W * H; i += 3) if (body(i)) { const a = lab(px, i * 4), b = lab(bare, i * 4); kit[side].push(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); }
        }
        hide(() => false); marks.visible = true;
        const v = stage.camera.position.clone(), look = (x, z) => { v.set(x, 0.002, z).project(stage.camera); const X = Math.round((v.x * 0.5 + 0.5) * W - 0.5), Y = Math.round((v.y * 0.5 + 0.5) * H - 0.5); return Math.abs(v.z) < 1 && X > 1 && Y > 1 && X < W - 2 && Y < H - 2 ? lum(bare, (Y * W + X) * 4) : null; };
        const test = (x, z, dx, dz) => { const on = look(x, z), a = look(x + dx, z + dz), b = look(x - dx, z - dz); if (on !== null && a !== null && b !== null) line.push((on + 0.05) / (Math.max(a, b) + 0.05)); };
        for (let k = -0.95; k < 1; k += 0.05) {
          for (const x of [-8, -5.85, -4.6, 0, 4.6, 5.85, 8]) test(x, k * 5, 0.32, 0);
          for (const z of [-6.2, -5, 5, 6.2]) test(k * 8, z, 0, 0.3);
        }
      }
      const pictures = Object.values(stage.scenery.tex), bytes = pictures.reduce((n, p) => n + (p.image.width * p.image.height * 4 * 4) / 3, 0);
      all[name] = { ...sum, late: renderer.info.programs.length - built, pictures: pictures.length, megabytes: round(bytes / 1e6), line: round(at(line, 0.5)), faintest: round(at(line, 0.05)), samples: line.length, orange: round(at(kit[0], 0.5)), blue: round(at(kit[1], 0.5)), orangeLost: round(kit[0].filter((d) => d < 12).length / kit[0].length), blueLost: round(kit[1].filter((d) => d < 12).length / kit[1].length) };
    }
    const held = () => { stage.render(); const { memory, programs } = renderer.info; return { geometries: memory.geometries, textures: memory.textures, programs: programs.length }; }, rounds = [];
    for (let i = 0; i < 6; i++) for (const n of names) { await stage.ground(n); g.advance(2, false); (rounds[i] ??= {})[n] = held(); }
    const race = names.map((n) => stage.ground(n)); await Promise.all([...race, stage.ground(names[1])]); g.advance(2, false); const raced = held();
    const level = () => { const px = shot(); let n = 0; for (let i = 0; i < W * H; i++) n += lum(px, i * 4); return n / (W * H); }, before = level(), ext = gl.getExtension('WEBGL_lose_context');
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 200));
    ext.restoreContext();
    for (let i = 0; i < 600 && stage.lost !== false; i++) await new Promise((r) => setTimeout(r, 50));
    return { all, rounds, raced, last: stage.place, back: stage.lost === false && Math.abs(level() / before - 1) < 0.05 };
  }, names);
  const a = out.all.arena;
  for (const [n, s] of Object.entries(out.all)) {
    const files = Object.values(got[n] ?? {}).reduce((x, y) => x + y, 0);
    console.log(n, JSON.stringify({ ...s, download: files }));
    if (n !== 'arena') { need(s.calls <= a.calls, `${n}: ${s.calls} draws`); need(s.triangles <= a.triangles, `${n}: ${s.triangles} triangles`); need(s.megabytes <= a.megabytes, `${n}: ${s.megabytes} MB of pictures`); need(files < 1.5e6, `${n}: ${files} bytes to fetch`); }
    need(s.late <= 0, `${n}: ${s.late} shaders built during play`);
    need(s.line >= LEAST.line && s.faintest >= LEAST.faintest, `${n}: lines too faint`);
    for (const k of ['orange', 'blue']) need(s[k] >= LEAST.kit && s[`${k}Lost`] <= LEAST.lost, `${n}: ${k} kit too close to the floor`);
  }
  console.log('held', JSON.stringify(out.rounds[1]), 'after 6 rounds', JSON.stringify(out.rounds[5]), 'after a race', out.last, JSON.stringify(out.raced));
  need(JSON.stringify(out.rounds[1]) === JSON.stringify(out.rounds[5]), 'switching leaves something behind');
  need(out.last === names[1] && JSON.stringify(out.raced) === JSON.stringify(out.rounds[5][names[1]]), 'two requests at once leave something behind');
  need(out.back, 'the ground did not come back after the graphics context was lost');
} finally {
  await browser.close();
  server.close();
}
for (const w of wrong) console.log('WRONG', w);
process.exitCode = wrong.length ? 1 : 0;
