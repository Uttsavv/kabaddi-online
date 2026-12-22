// NODE_PATH=$(npm root -g) node super/tools/stage/check.mjs <dist> [quality ...]: counts work per frame through a robot raid, looks for shaders built after loading, and loses the graphics context.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';

const [dist, ...asked] = process.argv.slice(2), root = resolve(dist), tiers = asked.length ? asked : ['low', 'medium', 'high'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg' };
const server = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html');
  try { r.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream').end(await readFile(join(root, path))); } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'] });
let failed = false;
try {
  for (const quality of tiers) {
    const tab = await browser.newPage({ viewport: { width: 844, height: 390 } });
    tab.on('console', (m) => { if (m.type() === 'error') { console.log(quality, m.text().slice(0, 600)); if (/shader|WebGL/i.test(m.text())) failed = true; } });
    tab.on('pageerror', (e) => { console.log(quality, e.stack); failed = true; });
    await tab.goto(`http://127.0.0.1:${server.address().port}/?step&auto&seed=11&quality=${quality}`);
    await tab.waitForFunction(() => 'ready' in document.body.dataset, null, { timeout: 180_000 });
    const out = await tab.evaluate(async () => {
      const g = window.game, { stage } = g, gl = stage.renderer.getContext();
      stage.adaptive = false;
      stage.counting = true;
      const loaded = stage.renderer.info.programs.length, seen = new Set(), late = [], sum = {}, peak = {};
      let frames = 0;
      const known = new Set(stage.renderer.info.programs.map((p) => p.cacheKey));
      g.match();
      for (let t = 0, over = 0; t < 1800; t++) {
        g.advance(1, false);
        if (g.screen === 'after' && ++over > 150) { over = 0; document.getElementById('next').click(); }
        for (const e of g.raid.events) seen.add(e.kind);
        if (t % 40 && !g.raid.events.some((e) => e.kind !== 'play')) continue;
        stage.render();
        frames++;
        for (const p of stage.renderer.info.programs) if (!known.has(p.cacheKey)) { known.add(p.cacheKey); late.push(`${p.name || p.type} ${p.cacheKey.slice(0, 40)} at tick ${t}`); }
        const s = stage.stats, rows = { ...s.passes, total: [s.calls, s.triangles] };
        for (const k in rows) for (let i = 0; i < 2; i++) { (sum[k] ??= [0, 0])[i] += rows[k][i]; (peak[k] ??= [0, 0])[i] = Math.max(peak[k][i], rows[k][i]); }
      }
      for (const k in sum) sum[k] = sum[k].map((v) => Math.round(v / frames));
      const grab = () => {
        stage.render();
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4), cells = new Float32Array(64);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        for (let i = 0; i < w * h; i++) cells[((i / w / h) * 8 | 0) * 8 + (((i % w) / w) * 8 | 0)] += (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / ((w * h * 3) / 64);
        return cells;
      };
      const before = grab(), ext = gl.getExtension('WEBGL_lose_context');
      ext.loseContext();
      await new Promise((r) => setTimeout(r, 200));
      stage.render();
      ext.restoreContext();
      const from = performance.now();
      while (stage.lost !== false && performance.now() - from < 60_000) await new Promise((r) => setTimeout(r, 50));
      const after = grab();
      let drift = 0;
      for (let i = 0; i < 64; i++) drift = Math.max(drift, Math.abs(before[i] - after[i]));
      return { loaded, late, frames, events: [...seen], average: sum, peak, format: stage.parts?.post.format, textures: stage.renderer.info.memory.textures, restored: stage.lost === false, drift: +drift.toFixed(2) };
    });
    console.log(quality, JSON.stringify(out));
    if (out.late.length || !out.restored || out.drift > 12) failed = true;
    await tab.close();
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failed ? 1 : 0;
