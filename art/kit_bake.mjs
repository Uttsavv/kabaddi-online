// Evaluate the match material directly in the mesh's UV layout for Cycles.
// This keeps the team colours, numbers and sewn borders identical to the game.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { launch } from '../tools/browser.mjs';

export async function bakeKit(file, work, players) {
  const js = await build({ entryPoints:['art/kit_uv.js'], bundle:true, write:false });
  const browser = await launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()); });
    await page.addScriptTag({content:js.outputFiles[0].text});
    await page.evaluate(data=>window.prepareKit(data),fs.readFileSync(file).toString('base64'));
    for (const {id,name,num,team,shorts,skin} of players) {
      const maps = await page.evaluate(input=>window.bakePlayer(input),{id,name,num,team,shorts,skin});
      if (errors.length) throw new Error(errors.join('\n'));
      for (const [key,data] of Object.entries(maps)) {
        fs.writeFileSync(path.join(work,key+'.png'),Buffer.from(data,'base64'));
      }
    }
  } finally {
    await browser.close();
  }
}
