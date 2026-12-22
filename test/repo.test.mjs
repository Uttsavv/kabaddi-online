import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);

// studio/index.html is deliberately an older build: it embeds mocap clips that are no longer in studio/mocap/kabaddi_mocap.glb.
const IN_SYNC = ['raid', 'raidlab', 'workbench', '3d', 'game'];

for (const dir of IN_SYNC) {
  test(`${dir}/index.html is the build of ${dir}/src`, () => {
    execFileSync('node', ['build.mjs'], { cwd: dir, stdio: 'ignore' });
    assert.ok(fs.readFileSync(`${dir}/dist/index.html`).equals(fs.readFileSync(`${dir}/index.html`)),
      `run "npm run build:${dir}" and copy ${dir}/dist/index.html over ${dir}/index.html`);
  });
}

test('every third-party binary asset has a row in the README licence table', () => {
  const table = fs.readFileSync('README.md', 'utf8').split('## Third-party assets and licences')[1];
  const patterns = [...table.matchAll(/^\| `([^`]+)`/gm)].map((m) => new RegExp(`^${m[1].replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`));
  const binaries = tracked.filter((f) => /\.(glb|gltf|fbx|bvh|mp3|ogg|wav)$/.test(f));
  assert.deepEqual(binaries.filter((f) => !patterns.some((p) => p.test(f))), []);
});
