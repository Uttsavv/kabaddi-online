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
  touched: false, dirX: 0, dirZ: 0, target: -1, limb: 'handR', tackle: 'ankle', charge: 0, aura: 0, awake: false, intent: 0, stamina: 1, ...over,
});
type Loose = { -readonly [K in keyof RaidView]: RaidView[K] };
const raidView = (over: Partial<RaidView> = {}): Loose => ({
  tick: 1, time: 0, flow: 1, phase: 'raid', raidingSide: 0, breath: 0.8, meter: 0, danger: 0.4, threatX: 0, threatZ: 1, crossedBaulk: false, bonusTaken: false, tags: 0, chain: 0, struggle: 0, zone: 0, opening: 0, broke: 0, still: false, low: 0, score: [0, 0],
  players: Array.from({ length: 14 }, (_, i) => player(i)), ...over,
});
const at = { actor: 0, target: 8, x: 3, y: 1, z: 1, dirX: 1, dirZ: 0 };
const EVENTS: { [K in GameEvent['kind']]: Extract<GameEvent, { kind: K }> | GameEvent } = {
  feint: { kind: 'feint', ...at }, bite: { kind: 'bite', target: 9, ...at }, awaken: { kind: 'awaken', ...at }, dodge: { kind: 'dodge', ...at }, leapOver: { kind: 'leapOver', ...at },
  crossedMidline: { kind: 'crossedMidline', ...at }, baulk: { kind: 'baulk', ...at }, bonus: { kind: 'bonus', ...at }, stray: { kind: 'stray', ...at }, burst: { kind: 'burst', ...at }, strike: { kind: 'strike', ...at, limb: 'handR', power: 1 },
  tag: { kind: 'tag', ...at, limb: 'handR', power: 1, combo: 2 }, phantom: { kind: 'phantom', ...at }, zone: { kind: 'zone', actor: 0, x: 0, z: 0 }, broke: { kind: 'broke', ...at }, telegraph: { kind: 'telegraph', ...at, actor: 9, target: 0, tackle: 'waist' },
  tackleMiss: { kind: 'tackleMiss', ...at, actor: 9, target: 0, tackle: 'waist' }, grab: { kind: 'grab', ...at, actor: 9, target: 0, tackle: 'waist', holders: 2 }, breakFree: { kind: 'breakFree', ...at, holders: 1 },
  land: { kind: 'land', ...at, force: 1 }, raidEnd: { kind: 'raidEnd', result: 'escape', points: 2, side: 0, superRaid: false, superTackle: false },
};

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

test('every kind of event is heard', () => {
  assert.deepEqual(Object.keys(EVENTS).sort(), [...kit.EVENT].sort());
  for (const e of Object.values(EVENTS)) {
    const { score, heard } = rig(), view = raidView();
    score.update(view, [], 0.5, TICK, 0);
    const before = heard.length;
    score.update({ ...view, tick: 2 }, [e], 0.51, TICK, 0);
    assert.ok(heard.length > before, e.kind);
  }
});

test('a telegraph is heard on the side it comes from, wherever the camera looks', () => {
  for (const yaw of [0, 1, 2.5, Math.PI, -2]) for (const side of [-1, 1]) {
    const { score, heard } = rig(), view = raidView();
    score.update(view, [], 0.5, TICK, yaw);
    const hero = view.players[0]!, x = hero.x - Math.sin(yaw) * 2 * side, z = hero.z + Math.cos(yaw) * 2 * side;
    score.update({ ...view, tick: 2 }, [{ kind: 'telegraph', actor: 9, target: 0, tackle: 'waist', x, z }], 0.51, TICK, yaw);
    const grunt = heard.find((h) => h.name.startsWith('grunt'))!;
    assert.ok(grunt.pan * side > 0.7, `yaw ${yaw} side ${side} pan ${grunt.pan}`);
  }
});

test('the heart beats twice a cycle, on the phase it is given', () => {
  const { ctx, score, heard } = rig(), view = raidView({ danger: 0.9 });
  let beat = 0.9, cycles = 0;
  const wrong: string[] = [];
  for (let i = 0; i < 600; i++) {
    const next = (beat + 2.4 * TICK) % 1, count = heard.length;
    score.update({ ...view, tick: i + 1 }, [], next, TICK, 0);
    const now = heard.slice(count).map((h) => h.name);
    if (next < beat) { cycles++; if (!now.includes('lub')) wrong.push(`no lub at ${i}`); }
    if (now.includes('dub') !== (next >= 0.24 && beat < 0.24)) wrong.push(`dub at ${next}`);
    beat = next;
    ctx.currentTime += TICK;
  }
  assert.ok(cycles > 20);
  assert.deepEqual(wrong.slice(1), []);
});

test('a phantom drops the world an octave and hit stop does not', () => {
  for (const [ticks, want] of [[5, []], [40, [0.5]]] as const) {
    const { score, mixer } = rig(), view = raidView(), speeds = new Set<number>(), tape = mixer.tape.bind(mixer);
    mixer.tape = (speed, ease) => { speeds.add(speed); tape(speed, ease); };
    for (let i = 0; i < ticks; i++) score.update({ ...view, tick: i + 1, flow: ticks < 10 ? 0.04 : 0.25 }, ticks > 10 && !i ? [EVENTS.phantom] : [], 0.5, TICK, 0);
    assert.deepEqual([...speeds].filter((v) => v < 1), want);
  }
});

test('the hall is silent in the dark and comes back in one blow', () => {
  const { ctx, score, mixer, heard } = rig(), view = raidView({ danger: 0.9 }), buses = ['crowd', 'music', 'voice', 'body', 'heart'] as const, level: Record<string, number> = {};
  for (const b of buses) { const to = mixer[b].to.bind(mixer[b]); mixer[b].to = (v, ...rest) => { level[b] = v; to(v, ...rest); }; }
  const run = (from: number, ticks: number, opening: (i: number) => number, events: GameEvent[] = []): void => {
    for (let i = 0; i < ticks; i++) { score.update({ ...view, tick: from + i, zone: opening(i) || from > 30 ? 1 : 0, opening: opening(i), flow: 0.04 }, i ? [] : events, 0.5, TICK, 0); ctx.currentTime += TICK; }
  };
  run(1, 30, () => 0);
  assert.ok(buses.every((b) => level[b]! > 0), JSON.stringify(level));
  run(31, 35, (i) => 1 - i / 36, [EVENTS.zone]);
  assert.deepEqual(buses.map((b) => level[b]), buses.map(() => 0));
  const before = heard.length;
  run(66, 1, () => 0);
  assert.ok(heard.slice(before).some((h) => h.name === 'drop'));
  assert.ok(buses.every((b) => level[b]! > 0), JSON.stringify(level));
});

test('nobody says the name of the game and nobody is heard walking', () => {
  const names = [...Object.keys(kit.SHOTS), ...Object.keys(kit.LOOPS)];
  assert.deepEqual(names.filter((n) => /kabaddi|chant|step|squeak|ouch/.test(n)), []);
});

test('the music climbs and the last five seconds are counted as the breath runs out', () => {
  const { ctx, score, mixer, heard } = rig(), view = raidView({ danger: 0 }), paces: number[] = [], tempo = mixer.tempo.bind(mixer);
  mixer.tempo = (rate) => { paces.push(rate); tempo(rate); };
  for (let i = 0; i < 1200; i++) {
    score.update({ ...view, tick: i + 1, breath: 1 - i / 1200 }, [], 0.5, TICK, 0);
    ctx.currentTime += TICK;
  }
  assert.ok(paces.every((p, i) => !i || p >= paces[i - 1]!), 'never slows');
  assert.ok(paces[0] === 1 && paces.at(-1)! > 1.1);
  assert.equal(heard.filter((h) => h.name === 'tick').length, 5);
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
    score.update(view, i % 6 ? [] : [kinds[(i / 6) % kinds.length]!], (i * 0.04) % 1, TICK, i / 50);
    ctx.currentTime += TICK;
  }
  for (const kind of ['gain', 'pan', 'filter', 'compressor', 'shaper']) assert.equal(ctx.made[kind], built[kind], kind);
  assert.equal(ctx.made.source! - built.source!, mixer.plays);
  assert.ok(Object.values(built).reduce((a, b) => a + b, 0) < 120, JSON.stringify(built));
  assert.ok(mixer.plays / 60 < 80, `${mixer.plays / 60} sounds a second`);
});

const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const decode = (file: string): { left: Float32Array; channels: number } => {
  const channels = kit.FILES.includes(file as never) && /bass|sfx/.test(file) ? 1 : 2;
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
