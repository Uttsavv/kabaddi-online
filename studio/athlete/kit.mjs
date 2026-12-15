#!/usr/bin/env node
// Builds the modular athlete (studio/athlete/kit.glb): a MakeHuman body with the jersey,
// shorts, shoes and hair as separate skinned meshes fitted to it, on the game's rig.
// Usage: npm run build:athlete [-- config.json]   (default: studio/athlete/kit.json)
// Needs python3 with numpy and Pillow.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makehumanAssets } from './data.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const assets = await makehumanAssets();

const cfgFile = process.argv[2] || path.join(here, 'kit.json');
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
const out = path.resolve(path.dirname(cfgFile), cfg.glb || 'kit.glb');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'athlete-'));
const env = { ...process.env, MH_DATA: assets, MH_TEX_DIR: assets, MH_MAX_TEX: String(cfg.maxTex || 1024) };
execFileSync('python3', ['-I', path.join(here, 'build.py'), JSON.stringify({ ...cfg, out: path.join(work, 'athlete') })], { stdio: 'inherit', env, cwd: here });
execFileSync(process.execPath, [path.join(here, 'run.mjs'), path.join(work, 'athlete.json'), out], { stdio: 'inherit', env });
fs.rmSync(work, { recursive: true });
