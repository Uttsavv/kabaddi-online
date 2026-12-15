#!/usr/bin/env node
// Builds the modular athlete (studio/athlete/kit.glb): a MakeHuman body with the jersey,
// shorts, shoes and hair as separate skinned meshes fitted to it, on the game's rig.
// Usage: npm run build:athlete [-- config.json]   (default: studio/athlete/kit.json)
// Needs python3 with numpy and Pillow. The CC0 MakeHuman data (ara3d-data on npm) is
// downloaded once into ~/.cache/kabaddi and checked against the pinned hash.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DATA = { name: 'ara3d-data', version: '1.3.0', integrity: 'sha512-KxvU3qunHz7aoHeVKOutUVeq+6evcTOJ8wOeTfM/GPve5LTmQjPm8YHudy6/t4MTWPotwo2xPW82iZqL0gIQsw==' };
const here = path.dirname(new URL(import.meta.url).pathname);
const cache = path.join(process.env.KABADDI_CACHE || path.join(os.homedir(), '.cache/kabaddi'), `${DATA.name}-${DATA.version}`);
const assets = path.join(cache, 'package/assets');

if (!fs.existsSync(path.join(assets, 'catalog.json'))) {
  const url = `https://registry.npmjs.org/${DATA.name}/-/${DATA.name}-${DATA.version}.tgz`;
  console.log('downloading', url);
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  const got = 'sha512-' + createHash('sha512').update(buf).digest('base64');
  if (got !== DATA.integrity) throw new Error(`${DATA.name} hash mismatch: ${got}`);
  fs.mkdirSync(cache, { recursive: true });
  const tgz = path.join(cache, 'data.tgz'); fs.writeFileSync(tgz, buf);
  execFileSync('tar', ['xzf', tgz, '-C', cache]); fs.rmSync(tgz);
}

const cfgFile = process.argv[2] || path.join(here, 'kit.json');
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
const out = path.resolve(path.dirname(cfgFile), cfg.glb || 'kit.glb');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'athlete-'));
const env = { ...process.env, MH_DATA: assets, MH_TEX_DIR: assets, MH_MAX_TEX: String(cfg.maxTex || 1024) };
execFileSync('python3', ['-I', path.join(here, 'build.py'), JSON.stringify({ ...cfg, out: path.join(work, 'athlete') })], { stdio: 'inherit', env, cwd: here });
execFileSync(process.execPath, [path.join(here, 'run.mjs'), path.join(work, 'athlete.json'), out], { stdio: 'inherit', env });
fs.rmSync(work, { recursive: true });
