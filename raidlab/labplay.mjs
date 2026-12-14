// Plays the raid lab with one thumb, like a person: drag up toward a defender, then drag down home.
import { chromium } from 'playwright-core';
const [,, W='390', H='844', N='6', tag='lp'] = process.argv;
const SHOTS = process.env.SHOTS === '1';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: +W, height: +H }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto('file:///home/claude/kb/dist/lab.html');
await page.waitForFunction(() => !document.getElementById('goBtn').classList.contains('hide'), null, { timeout: 60000 });
if (SHOTS) await page.screenshot({ path: `shots/lab/${tag}_intro.png` });
await page.tap('#goBtn');
let n = 0; const snap = (l) => page.screenshot({ path: `shots/lab/${tag}_${String(n++).padStart(3,'0')}_${l}.png` });
const S0 = { x: +W * 0.5, y: +H * 0.7 }; let on = false;
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
async function stick(dx, dy) { if (!on) { await touch('touchStart', [{ x: S0.x, y: S0.y, id: 1 }]); on = true; } await touch('touchMove', [{ x: S0.x + dx, y: S0.y + dy, id: 1 }]); }
async function rel() { if (on) { await touch('touchEnd', []); on = false; } }
async function swipeDown() { await touch('touchStart', [{ x: S0.x, y: S0.y - 80, id: 3 }]); for (let k = 1; k <= 4; k++) await touch('touchMove', [{ x: S0.x, y: S0.y - 80 + k * 30, id: 3 }]); await touch('touchEnd', []); }
const st = () => page.evaluate(() => { const { G, R, pairs } = LAB; return { ph: G.phase, x: +R.x.toFixed(2), z: +R.z.toFixed(2), tags: G.tags, p: pairs.map(p => p.st[0]).join(''), res: G.result && G.result.title, act: R.act && R.act.type }; });
const out = [];
for (let r = 0; r < +N; r++) {
  await page.waitForFunction(() => LAB.G.phase === 'live', null, { timeout: 15000 });
  const log = []; const side = [0, -20, 20, -35, 35, 10][r % 6];
  let q;
  for (let i = 0; i < 60; i++) { q = await st(); if (q.ph !== 'live' || q.tags) break; await stick(side, -50); await page.waitForTimeout(100); if (SHOTS && i % 5 === 0) await snap('in'); }
  log.push('tag@' + q.x);
  if (SHOTS) await snap('tag');
  for (let i = 0; i < 60; i++) { q = await st(); if (q.ph !== 'live') break; await stick(0, 55); log.push(q.x + q.p + (q.act ? q.act[0] : '')); await page.waitForTimeout(100); if (SHOTS && i % 3 === 0) await snap('out'); }
  await rel(); q = await st();
  if (q.ph === 'struggle') { log.push('STRUG@' + q.x); if (SHOTS) await snap('strug'); for (let i = 0; i < 30; i++) { q = await st(); if (q.ph !== 'struggle') break; await swipeDown(); await page.waitForTimeout(40); } }
  await page.waitForFunction(() => LAB.G.phase === 'result', null, { timeout: 35000 }).catch(() => {});
  await page.waitForTimeout(700); if (SHOTS) await snap('result');
  q = await st(); out.push(`raid ${r}: ${q.res} tags=${q.tags} | ${log.join(' ')}`);
  await page.evaluate(() => LAB.newRaid());
}
console.log(out.join('\n')); console.log('errs', errs.slice(0, 5));
await browser.close();
