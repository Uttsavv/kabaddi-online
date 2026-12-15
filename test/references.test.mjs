import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { fmtT, parseT, referenceTime } from '../workbench/src/referenceTime.js';

const read = name => JSON.parse(readFileSync(new URL('../workbench/'+name, import.meta.url)));
const reviewed = read('src/reviewed.json');
const meta = read('src/clipmeta.json');
const db = read('src/videos_db.json');
const { outputFiles } = await build({
  entryPoints: [new URL('../workbench/src/data.js', import.meta.url).pathname],
  bundle: true, format: 'esm', write: false
});
const data = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const slots = new Map(data.SLOTS.map(s => [s.id, s]));
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, a + ' ≠ ' + b);

test('reviewed angles have unique IDs, precise boundaries, known moves and valid cues', () => {
  const ids = new Set(db.map(v => v.id));
  const angles = new Set();
  for (const v of reviewed) {
    assert.ok(v.id && !ids.has(v.id), v.id);
    ids.add(v.id);
    const key = [v.slot, v.inst, v.angle].join('/');
    assert.ok(v.inst && v.angle && !angles.has(key), key);
    angles.add(key);
    assert.match(v.vid, /^[\w-]{11}$/);
    assert.ok(v.start >= 0 && v.end > v.start && v.note && v.kind);
    const slot = slots.get(v.slot);
    assert.ok(slot && meta[slot.clip], v.slot);
    for (const t of [v.start, v.end]) close(parseT(fmtT(t)), t);
    const dur = meta[slot.clip].dur / slot.speed;
    const clock = referenceTime({ ...v, check: 'eye' }, slot, dur);
    if (v.cue != null || v.clip || v.clipTime != null) {
      assert.ok(clock.anchored && v.event, v.id);
      close(clock.animation(v.cue), v.clipTime / slot.speed);
      close(clock.video(v.clipTime / slot.speed), v.cue);
    }
    close(clock.animation(v.start - 1), 0);
    close(clock.animation(v.end + 1), dur);
    for (let i=0; i<=100; i++) {
      const t = i / 100 * dur;
      close(clock.animation(clock.video(t)), t);
    }
  }
});

test('old saves retain archive records and user edits without duplicate reviews', () => {
  const list = read('gamedata.json').videos;
  data.mergeVideoDb(list);
  assert.ok(db.every(row => list.some(v => v.id === row.id)));
  assert.ok(reviewed.every(row => list.filter(v => v.id === row.id).length === 1));
  const first = list.find(v => v.id === reviewed[0].id);
  first.note = 'My correction';
  assert.equal(data.mergeVideoDb(list), 0);
  assert.equal(list.find(v => v.id === first.id).note, 'My correction');
  assert.equal(data.defaults().videos[0].id, reviewed[0].id);
});

test('speed, slot changes, invalid bounds and unreviewed ranges', () => {
  const v = { ...reviewed.find(v => v.id === 'review_dubki_front'), check:'eye' };
  const clock = referenceTime(v, { clip:v.clip, speed:2 }, 1.3);
  close(clock.animation(v.cue), v.clipTime / 2);
  const alternate = referenceTime(v, {clip:'MC_duck'}, 3);
  assert.equal(alternate.anchored, false);
  close(alternate.animation((v.start + v.end) / 2), 1.5);
  const archive = referenceTime({ start:30, end:50 }, null, 2);
  close(archive.animation(40), 1);
  close(archive.video(2), 50);
  close(referenceTime({ start:30, end:0 }, null, 2).video(1), 31);
  assert.ok(Number.isNaN(parseT('1:65')));
  assert.ok(Number.isNaN(parseT('-1')));
  assert.equal(fmtT(59.999), '1:00');
});
