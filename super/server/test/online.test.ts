import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Bot, binary, kit, line, root, scratch, serve, thumbs, until } from './kit.ts';
import type { Server } from './kit.ts';

const logs = join(scratch, 'logs');
let server: Server;
before(async () => {
  mkdirSync(logs);
  server = await serve({ LOGS: logs, HALF_SECONDS: '8', PER_ADDRESS: '64' });
});
after(() => server.stop());

const place = (b: Bot): string => { const p = b.net.me?.place; return p && p !== 'watch' ? `${p.side}:${p.slot}` : String(p); };
const settled = (what: string, ready: () => boolean): Promise<void> => until(what, ready, 3000);

test('the page was built for this server', () => {
  assert.equal(execFileSync(binary, ['abi'], { encoding: 'utf8' }), readFileSync(join(root, 'src/net/abi.ts'), 'utf8'));
});

test('a lobby: friends on one side, places, readiness, the host and his settings', async () => {
  const [a, b, c] = ['Asha', 'Bala', 'Chitra'].map((n) => new Bot(server.port, n));
  a.net.create();
  await settled('a room', () => a.net.room !== null);
  const { code } = a.net.room!;
  b.net.join(code.toLowerCase(), 0);
  await settled('b in', () => b.net.room !== null);
  c.net.join(code);
  await settled('c in', () => c.net.room?.people.length === 3);
  assert.deepEqual([place(a), place(b), place(c)], ['0:3', '0:1', '1:3']);

  b.net.sit(0, 3);
  await settled('b refused', () => b.refused.length > 0);
  b.net.start();
  await settled('b is not the host', () => b.refused.length > 1);
  a.net.start();
  await settled('not ready', () => a.refused.length > 0);
  assert.deepEqual([b.refused, a.refused], [['taken', 'notHost'], ['notReady']]);

  a.net.place(b.net.room!.me, { side: 1, slot: 3 });
  a.net.set({ level: 'hard', minutes: 5 });
  await settled('swapped', () => place(b) === '1:3' && c.net.room?.minutes === 5);
  assert.deepEqual([place(c), c.net.room?.level], ['0:1', 'hard']);
  c.net.stand();
  await settled('c watches', () => place(c) === 'watch' && a.net.room?.people.find((p) => p.name === 'Chitra')?.place === 'watch');

  a.stop();
  await settled('b is the host', () => b.net.room?.host === b.net.room?.me && b.net.room?.people.length === 2);
  const lost = new Bot(server.port, 'D');
  lost.net.join('ZZZZZ');
  await settled('no such room', () => lost.refused[0] === 'noRoom');
  assert.equal(lost.net.status, 'out');
  b.stop();
  c.stop();
});

test('quick play fills one room and starts once all are ready', async () => {
  const [a, b] = [new Bot(server.port, 'A').run(), new Bot(server.port, 'B').run()];
  a.net.quick();
  await settled('a in', () => a.net.room !== null);
  b.net.quick();
  await settled('b in', () => b.net.room !== null);
  assert.equal(a.net.room!.code, b.net.room!.code);
  a.net.ready(true);
  await settled('counting', () => a.net.room!.startsIn > 0);
  assert.equal(a.net.room!.playing, false);
  b.net.ready(true);
  await settled('playing', () => a.net.view !== null && b.net.view !== null);
  a.stop();
  b.stop();
});

test('fourteen play a match with a drop, a cheat and somebody watching, and the record of it plays back the same', { timeout: 240_000 }, async () => {
  let cut = false;
  const sockets: WebSocket[] = [];
  const shaky = (url: string): WebSocket => { const s = new WebSocket(cut ? 'ws://127.0.0.1:1/' : url); sockets.push(s); return s; };
  const bots = Array.from({ length: 14 }, (_, i) => new Bot(server.port, `P${i}`, i === 5 ? { socket: shaky } : {}).run());
  bots[0].net.create();
  await settled('a room', () => bots[0].net.room !== null);
  const { code } = bots[0].net.room!;
  for (const b of bots.slice(1)) b.net.join(code);
  const watcher = new Bot(server.port, 'Watcher').run();
  await settled('all in', () => bots.every((b) => b.net.room?.people.length === 14));
  watcher.net.join(code, 'watch');
  assert.equal(new Set(bots.map(place)).size, 14);

  const cheat = new Bot(server.port, 'Cheat');
  cheat.net.join(code, 0);
  await settled('no fifteenth place', () => cheat.refused[0] === 'full');
  cheat.net.resume({ code, token: '0'.repeat(32) });
  await settled('no stolen place', () => cheat.refused[1] === 'noRoom');

  for (const b of bots) b.net.ready(true);
  await settled('all ready', () => bots[0].net.room!.people.every((p) => p.ready || p.place === 'watch'));
  bots[0].net.start();
  await settled('a match', () => bots.every((b) => b.net.view !== null));

  let fastest = 0, late = Infinity, benched = 0;
  const corrections: number[] = [];
  watcher.onFrame = () => { const v = watcher.net.view; if (v && bots[0].net.room?.playing) late = Math.min(late, bots[0].net.view!.tick - v.tick); };
  for (const b of bots) {
    b.onFrame = () => {
      const v = b.net.view;
      if (!v || !b.net.room?.playing) return;
      if (b.net.driving >= 0) corrections.push(b.net.stats.correction);
      else if (b.net.side !== null) { benched++; assert.equal(v.players[v.me].side, b.net.side); }
      for (const p of v.players) if (p.raider && p.act === 'move') fastest = Math.max(fastest, Math.hypot(p.vx, p.vz));
    };
  }

  await sleep(2500);
  // A page somebody has rewritten, on a place of his own: ticks that never come, a stick beyond its rim, then a flood.
  const liar = bots[9], pass = liar.net.pass!, raw = new WebSocket(`ws://127.0.0.1:${server.port}/play?v=${kit.PROTOCOL}`);
  raw.binaryType = 'arraybuffer';
  const told: string[] = [];
  raw.onmessage = (e: MessageEvent<ArrayBuffer>) => { const t = kit.decodeTell(new Uint8Array(e.data)); if (t) told.push(t.kind === 'no' ? kit.NO[t.why] : t.kind); };
  await new Promise((r) => { raw.onopen = r; });
  raw.send(kit.encodeAsk('back', pass));
  await settled('he has moved to the other page', () => told[0] === 'welcome' && liar.net.status === 'out');
  assert.deepEqual(liar.refused, ['elsewhere']);
  const wild = Array.from({ length: 16 }, () => ({ x: 127, z: 127, buttons: 255 })), tick = bots[0].net.view!.tick;
  for (let i = 0; i < 40; i++) { raw.send(kit.encodeMoves(tick + i, wild)); raw.send(kit.encodeMoves(i * 100_000, wild)); await sleep(30); }
  assert.equal(raw.readyState, WebSocket.OPEN);
  for (let i = 0; i < 400; i++) raw.send(kit.encodeMoves(tick + i, wild));
  await settled('the flood is cut off', () => raw.readyState === WebSocket.CLOSED);
  assert.equal(told.at(-1), 'tooFast');
  liar.net.resume(pass);
  await settled('his place is still his', () => liar.net.status === 'in');

  const dropped = bots[5], home = place(dropped);
  cut = true;
  sockets.at(-1)!.close();
  await settled('the others see him gone', () => bots[0].net.room!.people.find((p) => p.name === 'P5')?.here === false);
  assert.equal(dropped.net.status, 'lost');
  const side = Number(home[0]), slot = Number(home[2]);
  await sleep(1500);
  assert.equal(bots[0].net.view!.players[side * 7 + slot].human, false);
  cut = false;
  await until('he is back', () => dropped.net.status === 'in' && dropped.net.view !== null, 6000);
  assert.equal(place(dropped), home);

  await until('the end', () => bots.every((b) => b.ends.length === 1), 180_000);
  await until('the end for the watcher', () => watcher.ends.length === 1, 6000);
  const { record, hash, score } = bots[0].ends[0];
  assert.ok(bots.every((b) => b.ends[0].hash === hash));
  assert.ok(late > 170, `the watcher was only ${late} ticks behind`);
  assert.ok(fastest < 5.6, `somebody ran at ${fastest}`);
  assert.ok(benched > 0);
  assert.ok(watcher.drove.size === 0 && watcher.kinds.get('raidEnd')! >= 2);
  corrections.sort((a, b) => a - b);
  assert.ok(corrections[Math.floor(corrections.length / 2)] < 0.01, 'the page does not run the sim the server runs');

  await until('the record', () => readdirSync(logs).includes(`${record}.klog`), 2000);
  const file = join(logs, `${record}.klog`), out = execFileSync(binary, ['check', file], { encoding: 'utf8' });
  assert.match(out, new RegExp(`${score[0]} to ${score[1]} .*hash ${hash.toString(16).padStart(8, '0')}`));
  const bytes = readFileSync(file);
  bytes[bytes.length - 2] ^= 1;
  writeFileSync(join(scratch, 'forged.klog'), bytes);
  assert.equal(spawnSync(binary, ['check', join(scratch, 'forged.klog')]).status, 1);
  assert.ok(bots.every((b) => b.net.room?.playing === false));
  for (const b of [...bots, watcher]) b.stop();
});

test('a line of 200 ms that loses packets still plays, and his own man answers at once', { timeout: 60_000 }, async () => {
  const far = await line(server.port, 200, 0.02), a = new Bot(far.port, 'Far').run();
  a.net.create();
  await settled('a room', () => a.net.room !== null);
  a.net.start();
  await until('his man', () => a.net.driving >= 0 && a.net.view?.phase === 'raid', 10_000);
  await sleep(1500);
  const free = (): boolean => { const v = a.net.view!, p = v.players[a.net.driving]; return v.phase === 'raid' && p?.act === 'move' && Math.abs(p.z) < 3; };
  let gained = 0;
  for (let i = 0; i < 20 && gained < 1; i++) {
    await until('him to be free', free, 20_000);
    const me = a.net.driving, was = a.net.view!.players[me].vz, way = was > 0 ? -1 : 1;
    a.input = () => ({ moveX: 0, moveZ: way, touch: false, dodge: false });
    await sleep(100);
    if (a.net.driving === me) gained = (a.net.view!.players[me].vz - was) * way;
    a.input = thumbs;
    await sleep(300);
  }
  assert.ok(gained >= 1, `he gained ${gained} m/s in 100 ms`);
  assert.ok(a.net.stats.rtt > 0.19);
  a.stop();
  far.close();
});
