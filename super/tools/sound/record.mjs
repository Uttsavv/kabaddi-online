// NODE_PATH=$(npm root -g) node super/tools/sound/record.mjs <dist> <out.json> [--seed 9] [--ticks 1500] [--script pilot.js]
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { open } from './page.mjs';

const { values: o, positionals: [dist, out] } = parseArgs({ allowPositionals: true, options: { seed: { type: 'string', default: '9' }, ticks: { type: 'string', default: '1500' }, script: { type: 'string' } } });
const { tab, close } = await open(resolve(dist), `/?step&quality=low&seed=${o.seed}${o.script ? '' : '&auto'}`);
await tab.waitForFunction(() => 'ready' in document.body.dataset, null, { timeout: 120_000 });
const rows = await tab.evaluate(([code, ticks]) => {
  const g = window.game, steer = code ? (0, eval)(code) : null, state = {}, rows = [];
  let now = 0;
  if (steer) g.controls.read = () => {
    const c = steer(g.raid.view, now, state), i = g.controls.input;
    i.moveX = c.up ?? 0; i.moveZ = c.right ?? 0; i.touch = !!c.touch; i.dodge = !!c.dodge;
    return i;
  };
  g.match();
  while (now < ticks) {
    now++;
    g.advance(1, false);
    rows.push(JSON.parse(JSON.stringify({ view: g.raid.view, events: g.raid.events, yaw: g.stage.cameraYaw })));
  }
  return rows;
}, [o.script ? await readFile(resolve(o.script), 'utf8') : null, Number(o.ticks)]);
await writeFile(out, JSON.stringify(rows, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
for (const [i, r] of rows.entries()) for (const e of r.events) console.log((i / 60).toFixed(2), e.kind, e.result ?? '');
await close();
