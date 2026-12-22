import { execFileSync } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const cargo = (...args) => execFileSync('cargo', args, { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });

const { target_directory: target } = JSON.parse(cargo('metadata', '--format-version', '1', '--no-deps'));
const wasm = (to, ...extra) => {
  cargo('build', '-p', 'super-sim-wasm', '--profile', 'wasm', '--target', 'wasm32-unknown-unknown', ...extra);
  copyFileSync(path.join(target, 'wasm32-unknown-unknown/wasm/super_sim_wasm.wasm'), path.join(here, to));
};
wasm('../src/bench/lab.wasm', '--features', 'lab');
wasm('../assets/sim.wasm');
writeFileSync(path.join(here, '../src/sim/abi.ts'), cargo('run', '-q', '--release', '-p', 'super-sim-tools', '--bin', 'abi'));
