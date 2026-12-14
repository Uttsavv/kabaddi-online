// Content Browser index: every asset in the game data as one flat list with
// "uses" and "used by" links. Pure (no DOM, no three.js) so node tests can run it.

export const TYPES = [
  ['clip', 'Animations', 'animations'],
  ['action', 'Actions', 'animations'],
  ['body', 'Bodies', 'models'],
  ['item', 'Items', 'items'],
  ['arena', 'Arenas', 'arenas'],
  ['sound', 'Sounds', 'sounds'],
  ['music', 'Music', 'sounds'],
  ['material', 'Materials', 'materials'],
  ['sequence', 'Sequences', 'sequencer'],
  ['animGraph', 'Anim graphs', 'animgraph'],
  ['look', 'Looks', 'lighting'],
  ['snapshot', 'Snapshots', 'versions'],
];
export const TYPE_LABEL = Object.fromEntries(TYPES.map(([t, l]) => [t, l]));
export const TYPE_TAB = Object.fromEntries(TYPES.map(([t, , tab]) => [t, tab]));

// Only these can be referenced from the data, so only these can be "unused".
// Actions, sounds and music are read by the game code itself; arenas,
// sequences, graphs and snapshots are top-level things you open.
const REFERABLE = new Set(['clip', 'item', 'material', 'look', 'body']);

export function clipSourceOf(name) { return name.startsWith('KB_') ? 'kabaddi' : name.startsWith('MC_') ? 'mocap' : 'base'; }
const CLIP_GROUP = { kabaddi: 'Kabaddi moves', base: 'Base mocap (Quaternius)', mocap: 'Real mocap (CMU, retargeted)' };

const size = (v) => { try { return JSON.stringify(v).length; } catch (e) { return 0; } };
const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});

// Walk any data object and collect references. Clip names are distinctive, so
// any string equal to one counts; short ids (items, sounds, looks...) only
// count under a key that names their kind, so a colour or a label never matches.
const HINTS = [['item', /item|prop/i], ['material', /mat(erial)?s?$|material/i], ['look', /look/i], ['sound', /sound|sfx/i], ['music', /music|track/i]];
function scanRefs(value, sets, out, key = '') {
  if (typeof value === 'string') {
    if (sets.clip.has(value)) out.add('clip:' + value);
    for (const [t, re] of HINTS) if (re.test(key) && sets[t].has(value)) out.add(t + ':' + value);
  } else if (Array.isArray(value)) for (const v of value) scanRefs(v, sets, out, key);
  else if (value && typeof value === 'object') for (const k in value) scanRefs(value[k], sets, out, typeof value[k] === 'object' && /^\d+$/.test(k) ? key : k);
  return out;
}

export function buildAssetIndex({ D = {}, VERSIONS = {}, clipNames = [], clipSource = clipSourceOf, meta = {} } = {}) {
  const E = new Map();
  const add = (type, key, name, group, extra = {}) => {
    const e = { id: type + ':' + key, key, type, name: name || key, group, refs: [], usedBy: [], versions: [], versionOf: [], ...extra };
    E.set(e.id, e); return e;
  };
  const items = obj(D.items), arenas = obj(D.arenas), sounds = obj(D.sounds), music = obj(D.music), materials = obj(D.materials);
  const sequences = obj(D.sequences), graphs = obj(D.animGraphs), looks = obj(D.looks), slots = obj(D.slots), models = obj(D.models);
  const sets = { clip: new Set(clipNames), item: new Set(Object.keys(items)), material: new Set(Object.keys(materials)), look: new Set(Object.keys(looks)), sound: new Set(Object.keys(sounds)), music: new Set(Object.keys(music)) };
  const label = meta.clipLabel || ((n) => n.replace(/_/g, ' '));
  const slotDef = Object.fromEntries((meta.slots || []).map((s) => [s.id, s]));
  const slotGroup = Object.fromEntries(meta.slotGroups || []);

  for (const n of clipNames) {
    const src = (typeof clipSource === 'function' ? clipSource(n) : clipSource?.[n]) || clipSourceOf(n);
    add('clip', n, label(n), CLIP_GROUP[src] || 'Loaded: ' + src, { source: src, bytes: meta.clipBytes?.(n), dur: meta.clipDur?.(n) });
  }
  // Actions and versions can name clips that are not loaded; show them as missing rather than dropping the link.
  const clipRef = (c) => { if (!E.has('clip:' + c)) add('clip', c, label(c), 'Missing clips', { source: clipSourceOf(c), missing: true }); return 'clip:' + c; };

  for (const [id, s] of Object.entries(slots)) {
    const def = slotDef[id];
    const e = add('action', id, def?.name || id, slotGroup[def?.group] || 'Other actions', { game: true, bytes: size(s) });
    if (s?.clip) e.refs.push(clipRef(s.clip));
    const vers = (VERSIONS.clips || {})[id];
    if (vers) e.versions = vers.map((c, i) => ({ id: clipRef(c), label: `v${i + 1} · ${label(c)}`, cur: c === s?.clip }));
  }
  for (const [id, vers] of Object.entries(VERSIONS.clips || {})) for (const c of vers) {
    const ce = E.get(clipRef(c)); if (!ce.versionOf.includes('action:' + id)) ce.versionOf.push('action:' + id);
    if (E.has('action:' + id)) ce.versions = E.get('action:' + id).versions;
  }

  const bodyList = VERSIONS.body || [];
  const inGameBody = models.athlete?.body;
  const bodyVers = bodyList.map((b) => ({ id: 'body:' + b.id, label: `${b.id} · ${b.label}`, date: b.date, file: b.file, cur: b.id === inGameBody }));
  for (const b of bodyList) add('body', b.id, b.label, 'Athlete bodies', { versions: bodyVers, file: b.file, date: b.date, note: b.note });
  for (const [id, m] of Object.entries(models)) {
    const e = add('body', 'model:' + id, m?.name || id, 'Character models', { id: 'model:' + id, game: true, bytes: size(m), versions: bodyVers });
    if (m?.body && E.has('body:' + m.body)) e.refs.push('body:' + m.body);
  }

  for (const [id, it] of Object.entries(items)) add('item', id, it?.name, 'Items', { kind: it?.kind, color: it?.color, bytes: size(it) });
  for (const [id, s] of Object.entries(sounds)) add('sound', id, s?.name, 'Sounds', { game: true, bytes: size(s), layers: s?.layers?.length || 0 });
  for (const [id, m] of Object.entries(music)) add('music', id, m?.name, 'Music', { game: true, bytes: size(m), file: m?.file, when: m?.when });
  for (const [id, m] of Object.entries(materials)) add('material', id, m?.name, 'Materials', { color: m?.color || m?.base, bytes: size(m) });
  for (const [id, l] of Object.entries(looks)) add('look', id, l?.name, 'Looks', { bytes: size(l) });
  for (const [id, a] of Object.entries(arenas)) add('arena', id, a?.name, 'Arenas', { game: id === D.arena, color: a?.mat, bytes: size(a) });
  for (const [id, s] of Object.entries(sequences)) add('sequence', id, s?.name, 'Sequences', { bytes: size(s) });
  for (const [id, g] of Object.entries(graphs)) add('animGraph', id, g?.name, 'Anim graphs', { bytes: size(g) });

  const scan = (type, src) => { for (const [id, v] of Object.entries(src)) { const e = E.get(type + ':' + id); for (const r of scanRefs(v, sets, new Set())) if (r !== e.id && !e.refs.includes(r)) e.refs.push(r); } };
  scan('arena', arenas); scan('item', items); scan('material', materials); scan('look', looks); scan('sequence', sequences); scan('animGraph', graphs);

  const snaps = [...(meta.snapshots || [])].sort((a, b) => (a.at || 0) - (b.at || 0));
  const snapVers = snaps.map((s, i) => ({ id: 'snapshot:' + s.id, label: s.label || `Snapshot ${i + 1}`, at: s.at }));
  for (const s of snaps) add('snapshot', s.id, s.label, 'Saved snapshots', { at: s.at, bytes: s.json ? s.json.length : undefined, versions: snapVers });

  for (const e of E.values()) for (const r of e.refs) { const t = E.get(r); if (t && !t.usedBy.includes(e.id)) t.usedBy.push(e.id); }
  return [...E.values()];
}

export function byId(entries) { return new Map(entries.map((e) => [e.id, e])); }
export function usedBy(entries, id) { return entries.find((e) => e.id === id)?.usedBy || []; }
export function isUnused(e) { return REFERABLE.has(e.type) && !e.game && !e.missing && e.usedBy.length === 0 && e.versionOf.length === 0; }
export function unused(entries) { return entries.filter(isUnused); }

export function search(entries, q = '', types = null) {
  const T = types && (types instanceof Set ? types : new Set(types));
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (T && T.size && !T.has(e.type)) return false;
    if (!words.length) return true;
    const hay = `${e.name} ${e.key} ${e.group} ${TYPE_LABEL[e.type]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function fmtBytes(n) {
  if (n == null) return '';
  return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
}
