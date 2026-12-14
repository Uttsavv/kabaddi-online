// Real touch play on an emulated iPhone: thumb on the joystick, taps on the buttons.
import { chromium } from 'playwright-core';
const [,, W='390', H='844', tag='p'] = process.argv;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: +W, height: +H }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('file:///home/claude/kb/dist/index.html');
await page.waitForFunction(() => document.getElementById('load').classList.contains('hide'));
await page.tap('#play');
let n = 0; const snap = async (l) => page.screenshot({ path: `shots/hand/${tag}_${String(n++).padStart(2,'0')}_${l}.png` });
const S0 = { x: 80, y: +H - 160 };
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
let stickOn = false;
async function stick(dx, dy) { const p = [{ x: S0.x + dx, y: S0.y + dy, id: 1 }]; if (!stickOn) { await touch('touchStart', [{ x: S0.x, y: S0.y, id: 1 }]); stickOn = true; } await touch('touchMove', p); }
async function release() { if (stickOn) { await touch('touchEnd', []); stickOn = false; } }
const st = () => page.evaluate(() => { const g = KB.game, r = g.raider, o = g.options(); return { ph: g.phase, d: r && +g.depth(r.x).toFixed(2), z: r && +r.z.toFixed(2), tl: g.touchedList.length, sc: g.teams.map(t => t.score), a1: o.a1 && o.a1.ok, now: !!o.now, tip: o.tip, ur: g.userRaiding() }; });
const tapBtn = async (id) => { const b = await page.$('#' + id); const bb = await b.boundingBox(); await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); };
const log = [];
for (let raid = 0; raid < 4; raid++) {
  await page.waitForFunction(() => KB.game.phase === 'raid', null, { timeout: 20000 });
  const s = await st();
  if (s.ur) {
    // walk in
    for (let i = 0; i < 14; i++) { const q = await st(); if (q.ph !== 'raid') break; if (q.a1) break; await stick(0, -40); await page.waitForTimeout(200); if (i % 3 === 0) await snap('in'); }
    let q = await st(); await snap('reach'); log.push(['reach', q]);
    if (q.a1) { await release(); await tapBtn('b1'); await page.waitForTimeout(250); await snap('tag'); }
    // home: full stick down = sprint
    for (let i = 0; i < 20; i++) { q = await st(); log.push(['h', q.d, q.ph, await page.evaluate(() => { const r = KB.game.raider; return [+Math.hypot(r.vx, r.vz).toFixed(1), r.act && r.act.type, KB.game.chains.map(c => c.closing > 0 ? 'C' : '-').join('')]; })]); if (q.ph !== 'raid') break; await stick(0, 50); await page.waitForTimeout(200); if (i % 3 === 0) await snap('home'); }
    for (let i = 0; i < 15; i++) { q = await st(); if (q.ph !== 'struggle') break; await tapBtn('b1'); await page.waitForTimeout(60); }
    await release();
  } else {
    for (let i = 0; i < 70; i++) { const q = await st(); if (q.ph !== 'raid') break; if (q.now) { await tapBtn('b1'); await snap('surround'); log.push(['now', q]); break; } if (i % 8 === 0) await snap('def'); await page.waitForTimeout(150); }
    for (let i = 0; i < 20; i++) { const q = await st(); if (q.ph !== 'struggle') break; await tapBtn('b1'); await page.waitForTimeout(60); }
  }
  await page.waitForFunction(() => KB.game.phase === 'post', null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(300); await snap('result');
  log.push(['end', await st(), await page.evaluate(() => document.getElementById('banner').innerText.replace(/\n/g, ' '))]);
}
console.log(log.map(l => JSON.stringify(l)).join('\n')); console.log('errs', errs, await page.evaluate(() => document.getElementById('fps').textContent));
await browser.close();
