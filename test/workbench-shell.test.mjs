import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WORKSPACES, EDITORS, wsOf, icon } from '../workbench/src/shell.js';

const src = ['workbench/src/main.js', ...fs.readdirSync('workbench/src/engine').map((f) => 'workbench/src/engine/' + f)]
  .filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const tabs = [...src.matchAll(/\btab\(\{\s*id: '([^']+)', name: '[^']+'([^\n]*)/g)].map(([, id, rest]) => ({ id, hidden: /hidden: true/.test(rest) }));

test('the sources register the editors the shell lays out', () => {
  assert.ok(tabs.length >= 18, `found ${tabs.length} tabs`);
});

test('every visible editor sits in exactly one workspace', () => {
  for (const t of tabs.filter((x) => !x.hidden)) {
    assert.equal(WORKSPACES.filter((w) => w.editors.includes(t.id)).length, 1, t.id);
    assert.equal(wsOf(t.id).editors.includes(t.id), true);
  }
  const ids = new Set(tabs.map((t) => t.id));
  for (const w of WORKSPACES) for (const id of w.editors) assert.ok(ids.has(id), `${w.name} lists "${id}", which no tab registers`);
});

test('every editor says what it does, names its left panel, has a hint and an icon', () => {
  for (const t of tabs) {
    const e = EDITORS[t.id];
    assert.ok(e, `EDITORS has no entry for "${t.id}"`);
    assert.match(e.desc, /^[A-Z].{20,110}\.$/, `${t.id}: desc should be one sentence`);
    assert.ok(e.lib && e.lib.length <= 18, `${t.id}: lib title`);
    assert.ok(e.hint && e.hint.length <= 120, `${t.id}: hint`);
    assert.match(icon(t.id), /<path|<circle|<rect/, `${t.id}: icon`);
  }
  for (const w of WORKSPACES) assert.match(icon(w.id), /<path|<circle|<rect/, `${w.id}: icon`);
});

test('workspaces stay small enough to scan', () => {
  assert.ok(WORKSPACES.length <= 5);
  for (const w of WORKSPACES) assert.ok(w.editors.length >= 2 && w.editors.length <= 6, w.name);
});
