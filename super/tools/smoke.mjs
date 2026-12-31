import { resolve } from 'node:path';
import { launch } from '../../tools/browser.mjs';
import { serve } from './serve.mjs';

const TICKS = 120;
const site = await serve(resolve(import.meta.dirname, '../dist')), browser = await launch();
let failed = false;
try {
  for (const quality of ['low', 'medium', 'high']) {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${site.url}/?step&auto&seed=5&quality=${quality}`);
    await page.waitForFunction(() => 'ready' in document.body.dataset, null, { timeout: 120_000 });
    await page.evaluate((ticks) => { const { game } = window; game.start(); for (let i = 0; i < ticks; i++) game.advance(1, false); game.stage.render(); }, TICKS);
    await page.waitForTimeout(500);
    console.log(`${errors.length ? 'FAIL' : 'ok  '} super, ${quality} quality`);
    for (const e of errors.slice(0, 5)) console.log(`  ${e.slice(0, 600)}`);
    failed ||= errors.length > 0;
    await page.close();
  }
} finally { await browser.close(); site.close(); }
process.exitCode = failed ? 1 : 0;
