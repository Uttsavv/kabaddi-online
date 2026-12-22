#!/usr/bin/env node
import { launch, fileUrl } from './browser.mjs';

const BUILDS = ['raid', 'raidlab', 'studio', 'workbench', '3d', 'game'];
const which = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const file = process.argv.includes('--committed') ? 'index.html' : 'dist/index.html';
const browser = await launch();
let failed = 0;
for (const b of which.length ? which : BUILDS) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(m.text()); });
  await page.goto(fileUrl(import.meta.url, `../${b}/${file}`));
  await page.waitForTimeout(4000);
  await page.mouse.click(640, 360);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${b}/${file}`);
  for (const e of errors.slice(0, 5)) console.log(`  ${e}`);
  if (errors.length) failed++;
  await page.close();
}
await browser.close();
process.exitCode = failed ? 1 : 0;
