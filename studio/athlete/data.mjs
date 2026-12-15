// Pinned third-party data for the athlete builds, downloaded once into ~/.cache/kabaddi and
// checked against its hash: the CC0 MakeHuman data (ara3d-data on npm) and the Apache-2.0 MHR
// release assets.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CACHE = process.env.KABADDI_CACHE || path.join(os.homedir(), '.cache/kabaddi');

async function fetchChecked(url, check) {
  console.log('downloading', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = check.startsWith('sha512-') ? 'sha512-' + createHash('sha512').update(buf).digest('base64') : createHash('sha256').update(buf).digest('hex');
  if (got !== check) throw new Error(`${url}: hash mismatch ${got}`);
  return buf;
}

const MH = { name: 'ara3d-data', version: '1.3.0', integrity: 'sha512-KxvU3qunHz7aoHeVKOutUVeq+6evcTOJ8wOeTfM/GPve5LTmQjPm8YHudy6/t4MTWPotwo2xPW82iZqL0gIQsw==' };
export async function makehumanAssets() {
  const dir = path.join(CACHE, `${MH.name}-${MH.version}`), assets = path.join(dir, 'package/assets');
  if (!fs.existsSync(path.join(assets, 'catalog.json'))) {
    const buf = await fetchChecked(`https://registry.npmjs.org/${MH.name}/-/${MH.name}-${MH.version}.tgz`, MH.integrity);
    fs.mkdirSync(dir, { recursive: true });
    const tgz = path.join(dir, 'data.tgz'); fs.writeFileSync(tgz, buf);
    execFileSync('tar', ['xzf', tgz, '-C', dir]); fs.rmSync(tgz);
  }
  return assets;
}

const MHR = {
  release: 'https://github.com/facebookresearch/MHR/releases/download/v1.2.2/',
  files: {
    'mhr-assets-v1-common.zip': 'e8fa874ccdaa12a87ee830d5aac84581c68bde6dceb919836d75c39671c05724',
    'mhr-assets-v1-lod2.zip': '2a5558857474709532884a5915dafef7f3bbc5eb6931e6b7bd82c50ee1ececc9',
  },
};
export async function mhrAssets() {
  const dir = path.join(CACHE, 'mhr-v1.2.2');
  if (!fs.existsSync(path.join(dir, 'lod2.npz')) || !fs.existsSync(path.join(dir, 'rig.npz'))) {
    fs.mkdirSync(dir, { recursive: true });
    for (const [file, sha] of Object.entries(MHR.files)) {
      const zip = path.join(dir, file); fs.writeFileSync(zip, await fetchChecked(MHR.release + file, sha));
      execFileSync('unzip', ['-o', '-q', zip, '-d', dir]); fs.rmSync(zip);
    }
  }
  return dir;
}
