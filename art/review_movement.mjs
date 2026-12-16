// Capture the actual Models viewport. Sample at fixed times even on software GL.
import { chromium } from 'playwright-core';
import { fileUrl } from '../tools/browser.mjs';
import fs from 'node:fs';
import { movements } from '../raid/src/movement.js';

const work = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1116, height: 716 } });
page.on('pageerror', (e) => console.error(e.message));
try {
  await page.goto(fileUrl(import.meta.url, '../workbench/dist/index.html') + '#models');
  await page.waitForFunction(() => window.WB);
  for (const [dir, model, player, angle, arm, rate] of [
    ['front', 'v12', 0, 0, '', 1],
    ['side', 'v11', 8, 90, '', 0.5],
    ['hands', 'v12', 0, 0, 'r', 0.5],
    ['reverse', 'v11', 8, 40, 'l', 1],
  ]) {
    const folder = work + '/' + dir;
    fs.mkdirSync(folder, { recursive: true });
    let frame = 0;
    await page.evaluate(
      ({ model, player, angle, arm, rate }) => {
        const click = (s) => document.querySelector(s).click();
        const select = (id, value) => {
          const el = document.getElementById(id);
          el.value = value;
          el.dispatchEvent(new Event('change'));
        };
        click('[data-md="body:' + model + '"]');
        select('mdPlayer', player);
        select('speed', rate);
        click('[data-view="' + angle + '"]');
        if (document.getElementById('mdLead').textContent.startsWith(model === 'v11' ? 'Right' : 'Left'))
          click('#mdLead');
        click('[data-arm="' + arm + '"]');
        window.WB.P.playing = false;
      },
      { model, player, angle, arm, rate },
    );
    for (const [name, motion] of Object.entries(movements)) {
      if (arm && !['idle', 'run', 'wave'].includes(name)) continue;
      console.log(dir, name, frame, Date.now());
      await page.evaluate((name) => {
        const clip = document.getElementById('mdClip');
        clip.value = name;
        clip.dispatchEvent(new Event('change'));
      }, name);
      const n = Math.round(motion.duration * 25);
      for (let i = 0; i < n; i++) {
        const data = await page.evaluate(
          async (t) => {
            window.WB.P.t = t;
            await new Promise((resolve) => requestAnimationFrame(resolve));
            return document.querySelector('canvas.gl').toDataURL('image/jpeg', 0.94).split(',')[1];
          },
          (motion.duration * i) / n,
        );
        fs.writeFileSync(folder + '/' + String(frame++).padStart(4, '0') + '.jpg', Buffer.from(data, 'base64'));
      }
    }
  }
} finally {
  await browser.close();
}
