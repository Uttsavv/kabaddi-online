import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import type { GameEvent, PlayerView, RaidView } from '../src/contract.ts';

type Kit = typeof import('../src/sound/bank') & typeof import('../src/sound/mixer') & typeof import('../src/sound/score') & typeof import('../src/sim/abi');

const root = fileURLToPath(new URL('..', import.meta.url)), assets = join(root, 'assets/sound'), out = mkdtempSync(join(tmpdir(), 'sound-'));
after(() => rmSync(out, { recursive: true, force: true }));
await build({
  stdin: { contents: ['sound/bank', 'sound/mixer', 'sound/score', 'sim/abi'].map((f) => `export * from './src/${f}';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'kit.mjs'), logLevel: 'error',
});
const kit = (await import(pathToFileURL(join(out, 'kit.mjs')).href)) as Kit;
const TICK = 1 / 60, RATE = 48000;

/** Counts what the runtime builds and checks every value handed to an audio parameter. */
class FakeContext {
  currentTime = 0;
  sampleRate = RATE;
  destination = this.node();
  made: Record<string, number> = {};
  automations = 0;
  private param(): object {
    const seen = (v: number, t = 0): void => { assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0, `automation ${v} at ${t}`); this.automations++; };
    return { value: 0, setTargetAtTime: (v: number, t: number, k: number) => { seen(v, t); assert.ok(k > 0); }, setValueAtTime: seen, cancelScheduledValues: () => {} };
  }
  private node(kind = 'destination'): any {
    if (this.made) this.made[kind] = (this.made[kind] ?? 0) + 1;
    const n: any = { connect: (to: unknown) => to, start: (at: number, from: number) => assert.ok(at >= 0 && from >= 0), stop: () => {} };
    for (const p of ['gain', 'pan', 'frequency', 'Q', 'playbackRate', 'threshold', 'ratio', 'knee', 'attack', 'release']) n[p] = this.param();
    return n;
  }
  createGain = () => this.node('gain');
  createStereoPanner = () => this.node('pan');
  createBiquadFilter = () => this.node('filter');
  createWaveShaper = () => this.node('shaper');
  createDynamicsCompressor = () => this.node('compressor');
  createBufferSource = () => this.node('source');
}

const silence = { sampleRate: RATE, getChannelData: () => new Float32Array(RATE) } as unknown as AudioBuffer;
const player = (id: number, over: Partial<PlayerView> = {}): PlayerView => ({
  id, side: id < 7 ? 0 : 1, slot: id % 7, raider: id === 0, human: id === 0, onMat: id === 0 || id > 6, x: id === 0 ? 3 : 4, y: 0, z: id - 10, vx: 0, vz: 0, yaw: 0, act: 'move', actTime: 0, actSpan: 0, actHit: 0,
  dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', role: 'centre', link: -1, aura: 0, intent: 0, stamina: 1, ...over,
});
type Loose = { -readonly [K in keyof RaidView]: RaidView[K] };
const raidView = (over: Partial<RaidView> = {}): Loose => ({
  tick: 1, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 0.8, play: 'shape', bonusOn: true, superTackleOn: false, doOrDie: false, danger: 0.4, threatX: 0, threatZ: 1, crossedBaulk: false, bonusTaken: false, tags: 0, struggle: 0, score: [0, 0],
  players: Array.from({ length: 14 }, (_, i) => player(i)), ...over,
});
const at = { actor: 0, target: 8, x: 3, y: 1, z: 1, dirX: 1, dirZ: 0 };
const EVENTS: { [K in GameEvent['kind']]: GameEvent } = {
  feint: { kind: 'feint', ...at }, dodge: { kind: 'dodge', ...at }, leapOver: { kind: 'leapOver', ...at }, dubki: { kind: 'dubki', ...at }, crossedMidline: { kind: 'crossedMidline', ...at }, baulk: { kind: 'baulk', ...at }, bonus: { kind: 'bonus', ...at },
  strike: { kind: 'strike', ...at, limb: 'handR', power: 1 }, tag: { kind: 'tag', ...at, limb: 'handR', power: 1, combo: 2 }, perfect: { kind: 'perfect', ...at }, telegraph: { kind: 'telegraph', ...at, actor: 9, target: 0, tackle: 'waist' },
  tackleMiss: { kind: 'tackleMiss', ...at, actor: 9, target: 0, tackle: 'waist' }, grab: { kind: 'grab', ...at, actor: 9, target: 0, tackle: 'waist', holders: 2 }, breakFree: { kind: 'breakFree', ...at, holders: 1 },
  land: { kind: 'land', ...at, force: 1 }, play: { kind: 'play', ...at, play: 'gate' }, raidEnd: { kind: 'raidEnd', result: 'escape', points: 2, side: 0, superRaid: false, superTackle: false },
  burst: { kind: 'burst', ...at }, awaken: { kind: 'awaken', ...at }, stray: { kind: 'stray', ...at },
};
/** Lines and plays are for the eyes; only bodies and the crowd make a noise. */
const SILENT = ['crossedMidline', 'baulk', 'play'];

function rig(): { ctx: FakeContext; mixer: InstanceType<Kit['Mixer']>; score: InstanceType<Kit['Score']>; heard: { name: string; bus: string; pan: number }[] } {
  const ctx = new FakeContext(), mixer = new kit.Mixer(ctx as unknown as BaseAudioContext, Object.fromEntries(kit.FILES.map((f) => [f, silence])) as never), score = new kit.Score(mixer), heard: { name: string; bus: string; pan: number }[] = [], play = mixer.play.bind(mixer);
  mixer.play = (name, bus, gain, rate, pan = 0, ...rest) => { heard.push({ name, bus, pan }); return play(name, bus, gain, rate, pan, ...rest); };
  return { ctx, mixer, score, heard };
}

test('sound assets stay inside the download budget', () => {
  const files = readdirSync(assets), total = files.reduce((n, f) => n + statSync(join(assets, f)).size, 0);
  assert.deepEqual(files.sort(), kit.FILES.map((f) => `${f}.mp3`).sort());
  assert.ok(total < 3_000_000, `${total} bytes`);
});

test('everything that happens to a body is heard, and nothing else', () => {
  assert.deepEqual(Object.keys(EVENTS).sort(), [...kit.EVENT].sort());
  for (const e of Object.values(EVENTS)) {
    const { score, heard } = rig(), view = raidView();
    score.update(view, [], TICK, 0);
    const before = heard.length;
    score.update({ ...view, tick: 2 }, [e], TICK, 0);
    assert.equal(heard.length > before, !SILENT.includes(e.kind), e.kind);
  }
});

test('a telegraph is heard on the side it comes from, wherever the camera looks', () => {
  for (const yaw of [0, 1, 2.5, Math.PI, -2]) for (const side of [-1, 1]) {
    const { score, heard } = rig(), view = raidView();
    score.update(view, [], TICK, yaw);
    const hero = view.players[0]!, x = hero.x - Math.sin(yaw) * 2 * side, z = hero.z + Math.cos(yaw) * 2 * side;
    score.update({ ...view, tick: 2 }, [{ kind: 'telegraph', actor: 9, target: 0, tackle: 'waist', x, z }], TICK, yaw);
    const grunt = heard.find((h) => h.name.startsWith('grunt'))!;
    assert.ok(grunt.pan * side > 0.7, `yaw ${yaw} side ${side} pan ${grunt.pan}`);
  }
});

test('music follows the breath and nothing else, and stops dead with the raid', () => {
  const { score, mixer } = rig(), level: Record<string, number> = {}, eases: number[] = [];
  let rate = 0, open = 0, starts = 0;
  mixer.loop = (name, value, ease = 0) => { level[name] = value; if (name === 'raid') eases.push(ease); };
  mixer.press = (r, o) => { rate = r; open = o; };
  mixer.rewind = () => { starts++; };
  const sum = (over: Partial<RaidView>): number => { score.update(raidView(over), [], TICK, 0); return level.raid!; };
  const first = sum({ breath: 1 });
  assert.ok(first > 0);
  assert.equal(sum({ breath: 1, danger: 1, tags: 3 }), first);
  let last = [0, 0, 0];
  for (let b = 1; b >= 0; b -= 0.02) { const now = [sum({ breath: b }), rate, open]; assert.ok(now.every((v, i) => v >= last[i]!), `eases at ${b}`); last = now; }
  assert.ok(last[0]! > first * 1.8 && last[1]! > 1.1);
  assert.equal(starts, 1);
  eases.length = 0;
  assert.equal(sum({ breath: 0.05, phase: 'result' }), 0);
  assert.ok(eases.every((e) => e < 0.02));
});

test('the crowd cheers for the raider getting home and groans when he is caught', () => {
  for (const [e, want] of [[{ result: 'escape', side: 0 }, /roar|triumph/], [{ result: 'caught', side: 1 }, /aww/], [{ result: 'out', side: 1 }, /aww/]] as const) {
    const { score, heard } = rig();
    score.update(raidView(), [], TICK, 0);
    score.update(raidView({ tick: 2, phase: 'result' }), [{ kind: 'raidEnd', points: 1, superRaid: false, superTackle: false, ...e }], TICK, 0);
    assert.match(heard.filter((h) => h.bus === 'crowd').map((h) => h.name).join(), want);
  }
});

test('a frantic minute adds one node a sound and nothing a frame', () => {
  const { ctx, score, mixer } = rig(), kinds = Object.values(EVENTS).filter((e) => e.kind !== 'raidEnd');
  const built = { ...ctx.made }, view = raidView();
  for (let i = 0; i < 3600; i++) {
    view.tick = i + 1;
    view.danger = 0.5 + 0.5 * Math.sin(i / 40);
    view.breath = 1 - (i % 1200) / 1200;
    view.flow = i % 300 < 60 ? 0.25 : 1;
    view.players.forEach((p, k) => { (p as { vx: number }).vx = 6 * Math.sin(i / 9 + k); });
    score.update(view, i % 6 ? [] : [kinds[(i / 6) % kinds.length]!], TICK, i / 50);
    ctx.currentTime += TICK;
  }
  for (const kind of ['gain', 'pan', 'filter', 'compressor', 'shaper']) assert.equal(ctx.made[kind], built[kind], kind);
  assert.equal(ctx.made.source! - built.source!, mixer.plays + 1);
  assert.ok(Object.values(built).reduce((a, b) => a + b, 0) < 120, JSON.stringify(built));
  assert.ok(mixer.plays / 60 < 80, `${mixer.plays / 60} sounds a second`);
});

const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const decode = (file: string): { left: Float32Array; channels: number } => {
  const channels = kit.FILES.includes(file as never) && /sfx|voice/.test(file) ? 1 : 2;
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', join(assets, `${file}.mp3`), '-f', 'f32le', '-ar', String(RATE), '-ac', String(channels), '-'], { maxBuffer: 1 << 28 });
  const all = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
  return { left: channels === 1 ? all : all.filter((_, i) => i % 2 === 0), channels };
};

test('loops close without a step and every sound lies inside its file', { skip: ffmpeg ? false : 'ffmpeg is not installed' }, () => {
  const files = new Map(kit.FILES.map((f) => [f, decode(f).left]));
  const shift = new Map([...files].map(([f, x]) => [f, kit.shiftOf({ sampleRate: RATE, getChannelData: () => x } as unknown as AudioBuffer)]));
  for (const [f, s] of shift) assert.ok(Math.abs(s) < 0.06, `${f} shifted ${s}`);
  for (const [name, [file, start, length]] of Object.entries(kit.LOOPS)) {
    const x = files.get(file)!, a = Math.round((start + shift.get(file)!) * RATE), b = a + Math.round(length * RATE), n = 2400;
    let gap = 0, power = 0;
    for (let i = -n; i < n; i++) { gap += (x[a + i]! - x[b + i]!) ** 2; power += x[a + i]! ** 2; }
    assert.ok(gap / power < 0.16, `${name}: ${(10 * Math.log10(gap / power)).toFixed(1)} dB apart around the seam`);
    let usual = 0;
    for (let i = a; i < b - 1; i++) usual = Math.max(usual, Math.abs(x[i + 1]! - x[i]!));
    assert.ok(Math.abs(x[a]! - x[b - 1]!) <= usual, name);
  }
  for (const [name, [file, start, length]] of Object.entries(kit.SHOTS)) {
    const x = files.get(file)!, a = Math.round((start + shift.get(file)!) * RATE), b = a + Math.round(length * RATE);
    assert.ok(b < x.length, name);
    let top = 0;
    for (let i = a; i < b; i++) top = Math.max(top, Math.abs(x[i]!));
    assert.ok(top > 0.1, `${name} is silent`);
  }
});
