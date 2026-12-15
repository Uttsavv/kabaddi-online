#!/usr/bin/env node
// Builds the MHR athlete (studio/athlete/mhr.glb): the Meta Momentum Human Rig body (Apache-2.0)
// on the game's rig with its pose correctives as morphs, skin texture baked from the MakeHuman
// skin, and the modular kit (studio/athlete/kit.json) carried over from the MakeHuman body.
// Usage: npm run build:mhr [-- mhr.json]
// Needs python3 with numpy, scipy, Pillow, torch and mhr==1.2.2 (pip install mhr==1.2.2).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makehumanAssets, mhrAssets } from './data.mjs';

const here = path.dirname(new URL(import.meta.url).pathname), root = path.join(here, '../..');
const cfgFile = process.argv[2] || path.join(here, 'mhr.json');
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
const out = path.resolve(path.dirname(cfgFile), cfg.glb || 'mhr.glb');
const kitCfg = JSON.parse(fs.readFileSync(path.join(here, cfg.kit || 'kit.json'), 'utf8'));
const mh = await makehumanAssets(), mhr = await mhrAssets();
// MHR_WORK=dir keeps the intermediate files there and reuses them: rerun to refit the kit only
const keep = process.env.MHR_WORK, work = keep || fs.mkdtempSync(path.join(os.tmpdir(), 'mhr-'));
fs.mkdirSync(work, { recursive: true });
const have = (f) => keep && fs.existsSync(path.join(work, f));
const env = { ...process.env, MH_DATA: mh, MH_TEX_DIR: mh, MH_MAX_TEX: String(cfg.maxTex || 1024) };
const py = (script, arg) => execFileSync('python3', ['-I', path.join(here, script), JSON.stringify(arg)], { stdio: 'inherit', env, cwd: here });
const at = (f) => path.join(work, f), rig = path.join(root, 'raid/assets/athlete.glb');

// the poses the correctives are fitted over: every clip the game plays
const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', ...['l', 'r'].flatMap((s) => ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball'].map((b) => `${b}_${s}`))];
if (!have('poses.json')) execFileSync(process.execPath, [path.join(here, 'poses.mjs'), at('poses.json'), rig, rig, path.join(root, 'studio/mocap/kabaddi_mocap.glb'), path.join(root, 'studio/clips/kabaddi_moves.glb')],
  { stdio: 'inherit', env: { ...env, POSE_BONES: JSON.stringify(BONES) } });
if (!have('body.json')) py('mhr_body.py', { ...cfg, assets: mhr, rig, out: at('body'), poses: at('poses.json') });
if (!have('kit.json')) py('build.py', { ...kitCfg, restBody: true, out: at('kit') });
if (!have('skin.jpg')) py('skin_bake.py', { mhr: at('body.json'), mh: at('kit.json'), out: at('skin.jpg'), size: cfg.skinSize || 2048 });
const body = JSON.parse(fs.readFileSync(at('body.json'), 'utf8'));
Object.assign(body.parts[0].mat, { map: at('skin.jpg'), color: '#ffffff' }); fs.writeFileSync(at('skinned.json'), JSON.stringify(body));
py('mhr_kit.py', { ...(cfg.fit || {}), mhr: at('skinned.json'), kit: at('kit.json'), out: at('athlete.json') });
execFileSync(process.execPath, [path.join(here, 'run.mjs'), at('athlete.json'), out], { stdio: 'inherit', env });
if (!keep) fs.rmSync(work, { recursive: true });
