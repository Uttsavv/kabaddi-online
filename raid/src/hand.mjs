// Play by hand with real keyboard/mouse, a frame strip every 250ms.
import { chromium } from 'playwright-core';
const [,, W='1280', H='720', mob='0', tag='d'] = process.argv;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: +W, height: +H }, isMobile: mob==='1', hasTouch: mob==='1' })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('file:///home/claude/kb/dist/index.html');
await page.waitForFunction(() => document.getElementById('load').classList.contains('hide'));
await page.click('#play');
let n = 0; const snap = async (l) => { await page.screenshot({ path: `shots/hand/${tag}_${String(n++).padStart(2,'0')}_${l}.png` }); };
const st = () => page.evaluate(() => { const g = KB.game, r = g.raider; return { ph: g.phase, x: r && +r.x.toFixed(2), z: r && +r.z.toFixed(2), d: r && +g.depth(r.x).toFixed(2), sp: r && +Math.hypot(r.vx,r.vz).toFixed(2), tl: g.touchedList.length, sc: g.teams.map(t=>t.score), o: g.options ? (()=>{const o=g.options(); return [o.a1&&o.a1.l, o.tip]; })() : null }; });
for (let i = 0; i < 8; i++) { await page.waitForTimeout(250); }
await snap('pre'); console.log('pre', JSON.stringify(await st()));
await page.mouse.click(640, 360); // lock + maybe tag
await page.keyboard.down('KeyW');
for (let i = 0; i < 8; i++) { await page.waitForTimeout(300); await snap('walk'); console.log('walk', JSON.stringify(await st())); }
await page.keyboard.up('KeyW');
for (let i = 0; i < 3; i++) { await page.keyboard.down('KeyA'); await page.waitForTimeout(250); await page.keyboard.up('KeyA'); await snap('left'); console.log('left', JSON.stringify(await st())); }
await page.mouse.click(640, 360); await page.waitForTimeout(150); await snap('tag'); console.log('tag', JSON.stringify(await st()));
await page.waitForTimeout(200); await snap('tag2');
await page.keyboard.down('KeyS'); await page.keyboard.down('ShiftLeft');
for (let i = 0; i < 8; i++) { await page.waitForTimeout(300); await snap('back'); console.log('back', JSON.stringify(await st())); }
await page.keyboard.up('KeyS'); await page.keyboard.up('ShiftLeft');
await page.waitForTimeout(1500); await snap('end'); console.log('end', JSON.stringify(await st()));
console.log(errs);
await browser.close();
