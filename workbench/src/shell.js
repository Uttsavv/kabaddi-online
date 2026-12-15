// Editor shell: workspaces, editor tabs, docked panels, menus, find box and status bar.
// main.js owns the editors (tabs); this file owns the frame around them.

const I = {
  characters: '<circle cx="12" cy="7" r="4"/><path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
  world: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  game: '<rect x="2" y="7" width="20" height="11" rx="4"/><path d="M7 11v3M5.5 12.5h3M15 12h.01M18 13.5h.01"/>',
  project: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2Z"/>',
  players: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  models: '<circle cx="12" cy="4.5" r="2"/><path d="M6 9l6 1.5L18 9M12 10.5V15M9 21l3-6 3 6"/>',
  animations: '<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 12h20M2 7.5h5M2 16.5h5M17 7.5h5M17 16.5h5"/>',
  animgraph: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M6.5 10v4a3 3 0 0 0 3 3H14"/>',
  videos: '<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  scene: '<path d="M21 12h-8M21 6H8M21 18h-8M3 6v4a2 2 0 0 0 2 2h3M3 10v6a2 2 0 0 0 2 2h3"/>',
  arenas: '<rect x="2" y="5" width="20" height="14" rx="1"/><path d="M12 5v14M2 9h3v6H2M22 9h-3v6h3"/>',
  lighting: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  materials: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="9" ry="3.5"/>',
  post: '<path d="m3 21 9-9M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M12.2 6.2 11 5"/>',
  items: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  tuning: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  sounds: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  sequencer: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M6 13h7M9 16.5h9M8 4v5"/>',
  assets: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  versions: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  data: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  design: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.5-.8 1.5-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7H16a6 6 0 0 0 6-6c0-4.9-4.5-8.4-10-8.4Z"/>',
  play: '<path d="M6 4l14 8-14 8Z"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  expand: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>', collapse: '<path d="m7 20 5-5 5 5M7 4l5 5 5-5"/>',
};
export const icon = (k, s = 16) => `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k] || ''}</svg>`;

// Every visible editor belongs to exactly one workspace (test/workbench-shell.test.mjs checks this).
export const WORKSPACES = [
  { id: 'characters', name: 'Characters', editors: ['players', 'models', 'animations', 'animgraph', 'videos'] },
  { id: 'world', name: 'World', editors: ['scene', 'arenas', 'lighting', 'materials', 'post', 'items'] },
  { id: 'game', name: 'Game', editors: ['tuning', 'sounds', 'sequencer'] },
  { id: 'project', name: 'Project', editors: ['assets', 'versions', 'data', 'design'] },
];

// lib: the left panel's title. hint: how to drive the editor, shown in the status bar.
export const EDITORS = {
  players: { desc: 'Teams and players: names, numbers, kits, builds and ratings.', lib: 'Squads', hint: 'Pick a team, then a player to edit them' },
  models: { desc: 'Athlete body versions. Compare builds, inspect poses and pick the body the game uses.', lib: 'Body versions', hint: 'Drag to orbit, scroll to zoom, right-drag to pan' },
  animations: { desc: 'Which clip plays for each game action, with blend, speed, pose tweaks and partner spacing.', lib: 'Game actions', hint: 'Pick an action on the left, tune it on the right. Space plays' },
  animgraph: { desc: 'State machines that decide which animation the raider and defender play, and when.', lib: 'Anim graphs', hint: 'Drag nodes to move them, click a node or arrow to edit it, drag the bar under the graph to resize' },
  videos: { desc: 'Real Pro Kabaddi footage cut to the moment, side by side with the 3D move.', lib: 'Reference clips', hint: 'Pick a clip. Sync playback keeps the video and the 3D together' },
  scene: { desc: 'Everything in the level as a tree. Select, move, rotate and scale objects.', lib: 'Outliner', hint: 'Click to select · W move · E rotate · R scale · F focus · Esc clears' },
  arenas: { desc: 'Courts and venues: size, lines, surface, crowd and placed props.', lib: 'Arenas', hint: 'Pick an arena, edit it on the right. "Use in game" sets the match arena' },
  lighting: { desc: 'Lights for the current arena, with presets like Floodlit night and Golden hour.', lib: 'Lights', hint: 'Pick a light, or start from a preset on the right' },
  materials: { desc: 'Surface materials for courts, skin and kit: PBR, toon and unlit.', lib: 'Materials', hint: 'Built-in materials are read-only: duplicate one to edit it' },
  post: { desc: 'Post process per backdrop: tone mapping, grade, bloom and vignette.', lib: 'Backdrops', hint: 'Pick a backdrop, then Customise or start from a preset' },
  items: { desc: 'Props: trophies, benches, boards and cameras, and where they sit in each arena.', lib: 'Props', hint: 'Pick a prop to edit its shape, colours and placement' },
  tuning: { desc: 'Every gameplay number: speeds, reach, stamina, AI, cameras and match rules.', lib: 'Settings groups', hint: 'Changed values show in saffron. Click the value to type an exact number' },
  sounds: { desc: 'Sound effects built from layers, and music takes for each moment.', lib: 'Sounds', hint: 'Click the wave or press Play to hear it' },
  sequencer: { desc: 'Replays: camera cuts, actor clips, slow motion and events on a timeline.', lib: 'Sequences', hint: 'Click a key, cut or clip to edit it · drag to move · drag the bar above the timeline to resize' },
  assets: { desc: 'Content browser: every asset in the game data and where it is used.', lib: 'Filters', hint: 'Filter by type, search, and open an asset in its editor' },
  versions: { desc: 'Saved snapshots of the game data and athlete bodies, and what changed between them.', lib: 'Versions', hint: 'Pick two versions to compare. Versions are never deleted' },
  data: { desc: 'Export the one gamedata.json the game loads, import a file or reset to defaults.', lib: 'Contents', hint: 'Copy JSON or download it, then put it in the game folder' },
  design: { desc: 'The design system: colours, type, logos, icons and components.', lib: 'Pages', hint: 'Pick a page on the left' },
  play: { desc: 'Play a raid with the current tuning.', lib: 'Raid log', hint: 'WASD move · Shift sprint · J or Space hand touch · K toe touch · R new raid · Esc stops' },
};
export const wsOf = (id) => WORKSPACES.find((w) => w.editors.includes(id));

const LAYOUT_DEFAULT = { lw: 248, rw: 320, lmin: false, rmin: false };
const W_MIN = 180, W_MAX = 560, STRIP = 28;

export function mountShell({ $, esc, store, toast, isPhone, getTab, getTabs, go }) {
  const app = $('app'), root = document.documentElement;
  const L = { ...LAYOUT_DEFAULT, ...store.get('layout', {}) };
  const lastIn = store.get('ws.last', {});
  const tabName = (id) => getTabs().find((t) => t.id === id)?.name || id;

  function applyLayout() {
    const ph = isPhone();
    root.style.setProperty('--lw', (L.lmin ? STRIP : L.lw) + 'px');
    root.style.setProperty('--rw', (L.rmin ? STRIP : L.rw) + 'px');
    $('lib').classList.toggle('min', !ph && L.lmin); $('dock').classList.toggle('min', !ph && L.rmin);
    store.set('layout', L);
    dispatchEvent(new Event('resize'));
  }
  const toggle = (k) => { L[k] = !L[k]; applyLayout(); };

  // ---------------------------------------------------------------- top bar
  const MENUS = {
    File: () => [
      ['Save & export…', () => go('data'), 'data'],
      ['Versions…', () => go('versions'), 'versions'],
      ['Content browser', () => go('assets'), 'assets'],
      '-',
      ['Play a raid', () => document.getElementById('pieBtn')?.click(), 'play'],
    ],
    Window: () => [
      [(L.lmin ? 'Show ' : 'Hide ') + 'left panel', () => toggle('lmin'), 'chevL', 'Ctrl ['],
      [(L.rmin ? 'Show ' : 'Hide ') + 'Details panel', () => toggle('rmin'), 'chevR', 'Ctrl ]'],
      ['Perf stats overlay', () => document.querySelector('#etools .eperf-tool button')?.click(), 'tuning'],
      '-',
      ['Reset layout', () => { Object.assign(L, LAYOUT_DEFAULT); applyLayout(); toast('Layout reset'); }],
    ],
    Help: () => [
      ['Find an editor…', openFind, 'search', 'Ctrl K'],
      ['All editors', overview, 'assets'],
      ['Keyboard shortcuts', shortcuts, 'help', '?'],
    ],
  };
  const menus = $('menus');
  menus.innerHTML = Object.keys(MENUS).map((m) => `<button type="button" data-menu="${m}" aria-haspopup="menu">${m}</button>`).join('');
  const pop = document.createElement('div'); pop.id = 'menupop'; pop.setAttribute('role', 'menu'); document.body.appendChild(pop);
  let popFor = null;
  function closeMenu() { pop.classList.remove('on'); popFor?.classList.remove('open'); popFor = null; }
  function openMenu(b) {
    if (popFor === b) return closeMenu();
    closeMenu(); popFor = b; b.classList.add('open');
    const items = MENUS[b.dataset.menu]();
    pop.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button type="button" role="menuitem" data-i="${i}">${it[2] ? icon(it[2], 14) : '<i class="ico"></i>'}<span>${esc(it[0])}</span>${it[3] ? `<kbd>${it[3]}</kbd>` : ''}</button>`).join('');
    pop.onclick = (e) => { const x = e.target.closest('[data-i]'); if (!x) return; closeMenu(); items[+x.dataset.i][1](); };
    const r = b.getBoundingClientRect(); pop.style.left = r.left + 'px'; pop.style.top = r.bottom + 2 + 'px'; pop.classList.add('on');
  }
  menus.addEventListener('click', (e) => { const b = e.target.closest('[data-menu]'); if (b) openMenu(b); });
  menus.addEventListener('pointerover', (e) => { const b = e.target.closest('[data-menu]'); if (b && popFor && popFor !== b) openMenu(b); });
  addEventListener('pointerdown', (e) => { if (popFor && !e.target.closest('#menupop,#menus')) closeMenu(); }, true);

  $('ws').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ws]'); if (!b) return;
    const w = WORKSPACES.find((x) => x.id === b.dataset.ws);
    go(lastIn[w.id] && w.editors.includes(lastIn[w.id]) ? lastIn[w.id] : w.editors[0]);
  });
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); if (e.target.closest('#edhelp')) overview(); });

  let shown = '';
  function renderTabs() {
    const t = getTab(), w = wsOf(t.id), info = EDITORS[t.id] || {};
    if (t.id !== shown) { shown = t.id; if (q.value) { q.value = ''; filterSide(); } }
    if (w) { lastIn[w.id] = t.id; store.set('ws.last', lastIn); }
    $('ws').innerHTML = WORKSPACES.map((x) => `<button type="button" data-ws="${x.id}" class="${x === w ? 'on' : ''}" title="${esc(x.editors.map(tabName).join(', '))}">${icon(x.id, 15)}<span>${x.name}</span></button>`).join('');
    const eds = w ? w.editors : [t.id];
    $('tabs').innerHTML = `<div class="etabs" role="tablist">${eds.map((id) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === t.id}" class="${id === t.id ? 'on' : ''}" title="${esc(EDITORS[id]?.desc || '')}">${icon(id, 14)}<span>${esc(tabName(id))}</span></button>`).join('')}</div>` +
      `<p class="edesc">${esc(info.desc || '')}</p><button type="button" id="edhelp" class="ghost" title="All editors and what they do">${icon('help', 14)}</button>`;
    $('libtitle').querySelector('span').textContent = info.lib || 'Library';
    $('hint').textContent = info.hint || '';
  }

  // ---------------------------------------------------------------- docks
  for (const [id, k] of [['libtitle', 'lmin'], ['sidetitle', 'rmin']]) {
    $(id).addEventListener('click', (e) => { if (e.target.closest('.dmin') || $(id).parentElement.classList.contains('min')) toggle(k); });
  }
  for (const [id, wk, mk, sign] of [['splitL', 'lw', 'lmin', 1], ['splitR', 'rw', 'rmin', -1]]) {
    const s = $(id);
    s.addEventListener('pointerdown', (e) => {
      if (isPhone()) return;
      e.preventDefault(); s.setPointerCapture(e.pointerId); s.classList.add('drag'); app.classList.add('resizing');
      const x0 = e.clientX, w0 = L[mk] ? STRIP : L[wk];
      s.onpointermove = (m) => {
        const w = w0 + sign * (m.clientX - x0);
        if (w < W_MIN * 0.6) { if (!L[mk]) { L[mk] = true; applyLayout(); } return; }
        L[mk] = false; L[wk] = Math.round(Math.max(W_MIN, Math.min(W_MAX, w))); applyLayout();
      };
      s.onpointerup = () => { s.onpointermove = s.onpointerup = null; s.classList.remove('drag'); app.classList.remove('resizing'); };
    });
    s.addEventListener('dblclick', () => { L[mk] = false; L[wk] = LAYOUT_DEFAULT[wk]; applyLayout(); });
  }

  // Details: filter rows by label, open or close every section.
  const side = $('side'), q = $('sideq');
  function filterSide() {
    const v = q.value.trim().toLowerCase();
    side.classList.toggle('filtering', !!v);
    for (const sec of side.querySelectorAll('.sec')) {
      const h = sec.querySelector(':scope>h3,:scope>h2'); let any = !v || (h?.textContent || '').toLowerCase().includes(v);
      const secHit = any;
      for (const r of sec.querySelectorAll(':scope>.fld,:scope>.tune,:scope>label.row,:scope>.layer .fld')) {
        const hit = !v || secHit || r.textContent.toLowerCase().includes(v);
        r.classList.toggle('qhide', !hit); any ||= hit;
      }
      sec.classList.toggle('qhide', !any);
    }
    let none = side.querySelector(':scope>.qnone');
    const empty = !!v && !side.querySelector('.sec:not(.qhide)');
    if (empty && !none) { none = document.createElement('p'); none.className = 'qnone'; side.prepend(none); }
    if (none) { none.hidden = !empty; none.textContent = `No settings here match "${q.value.trim()}".`; }
  }
  q.addEventListener('input', filterSide);
  new MutationObserver(() => { if (q.value) filterSide(); }).observe(side, { childList: true });
  $('sidetools').addEventListener('click', (e) => {
    const b = e.target.closest('[data-all]'); if (!b) return;
    const close = b.dataset.all === 'close';
    side.querySelectorAll('.sec').forEach((sec) => { if (sec.classList.contains('closed') !== close) sec.querySelector(':scope>h3,:scope>h2')?.click(); });
  });

  // ---------------------------------------------------------------- find + help
  const fx = document.createElement('div'); fx.id = 'find'; fx.innerHTML = `<div class="fbox" role="dialog" aria-label="Find an editor"><label>${icon('search', 16)}<input id="findq" placeholder="Find an editor or command" autocomplete="off"></label><div id="findl" role="listbox"></div></div>`;
  document.body.appendChild(fx);
  let fsel = 0, frows = [];
  const commands = () => [
    ...getTabs().filter((t) => !t.hidden).map((t) => ({ id: t.id, label: t.name, sub: (wsOf(t.id)?.name || '') + ' · ' + (EDITORS[t.id]?.desc || ''), run: () => go(t.id) })),
    { id: 'chevL', label: (L.lmin ? 'Show' : 'Hide') + ' left panel', sub: 'Window', run: () => toggle('lmin') },
    { id: 'chevR', label: (L.rmin ? 'Show' : 'Hide') + ' Details panel', sub: 'Window', run: () => toggle('rmin') },
    { id: 'tuning', label: 'Reset layout', sub: 'Window', run: () => { Object.assign(L, LAYOUT_DEFAULT); applyLayout(); } },
    { id: 'play', label: 'Play a raid', sub: 'Play in the editor with the current tuning', run: () => document.getElementById('pieBtn')?.click() },
    { id: 'help', label: 'Keyboard shortcuts', sub: 'Help', run: shortcuts },
  ];
  function drawFind() {
    const v = $('findq').value.trim().toLowerCase();
    frows = commands().filter((c) => !v || (c.label + ' ' + c.sub).toLowerCase().includes(v));
    fsel = Math.min(fsel, Math.max(0, frows.length - 1));
    $('findl').innerHTML = frows.map((c, i) => `<button type="button" role="option" data-f="${i}" class="${i === fsel ? 'on' : ''}">${icon(c.id, 16)}<span><b>${esc(c.label)}</b><small>${esc(c.sub)}</small></span></button>`).join('') || '<p class="mute">Nothing matches</p>';
    $('findl').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function openFind() { fx.classList.add('on'); $('findq').value = ''; fsel = 0; drawFind(); $('findq').focus(); }
  function closeFind() { fx.classList.remove('on'); }
  const runFind = (i) => { const c = frows[i]; closeFind(); c?.run(); };
  $('findq').addEventListener('input', () => { fsel = 0; drawFind(); });
  $('findq').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); fsel = (fsel + (e.key === 'ArrowDown' ? 1 : -1) + frows.length) % Math.max(1, frows.length); drawFind(); }
    else if (e.key === 'Enter') runFind(fsel);
    else if (e.key === 'Escape') closeFind();
  });
  fx.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) runFind(+b.dataset.f); else if (e.target === fx) closeFind(); });
  $('findBtn').addEventListener('click', openFind);

  const sheet = document.createElement('div'); sheet.id = 'sheet'; document.body.appendChild(sheet);
  sheet.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { sheet.classList.remove('on'); go(b.dataset.tab); } else if (e.target === sheet || e.target.closest('[data-x]')) sheet.classList.remove('on'); });
  function overview() {
    sheet.innerHTML = `<div class="sbox"><header><h3>All editors</h3><button type="button" class="ghost" data-x>Close</button></header><div class="ovw">${WORKSPACES.map((w) => `<section><h4>${icon(w.id, 15)}${w.name}</h4>${w.editors.map((id) => `<button type="button" data-tab="${id}">${icon(id, 16)}<span><b>${esc(tabName(id))}</b><small>${esc(EDITORS[id].desc)}</small></span></button>`).join('')}</section>`).join('')}</div></div>`;
    sheet.classList.add('on');
  }
  function shortcuts() {
    const K = [['Ctrl K', 'Find an editor or command'], ['Ctrl [', 'Hide or show the left panel'], ['Ctrl ]', 'Hide or show the Details panel'], ['?', 'This list'], ['Space', 'Play or pause the preview'], [', and .', 'Step one frame back or forward'], ['Esc', 'Close menus, stop playing'],
      ['Drag a panel edge', 'Resize the panel. Drag it to the edge to collapse it, double-click to reset'], ['Click a section title', 'Open or close the section']];
    sheet.innerHTML = `<div class="sbox narrow"><header><h3>Keyboard shortcuts</h3><button type="button" class="ghost" data-x>Close</button></header><table class="keys">${K.map(([k, d]) => `<tr><td><kbd>${k}</kbd></td><td>${d}</td></tr>`).join('')}</table></div>`;
    sheet.classList.add('on');
  }

  addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input,textarea,select,[contenteditable]');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); fx.classList.contains('on') ? closeFind() : openFind(); }
    else if (mod && e.key === '[') { e.preventDefault(); toggle('lmin'); }
    else if (mod && e.key === ']') { e.preventDefault(); toggle('rmin'); }
    else if (e.key === 'Escape') { closeMenu(); closeFind(); sheet.classList.remove('on'); }
    else if (e.key === '?' && !typing) shortcuts();
  });

  matchMedia('(max-width:860px)').addEventListener('change', applyLayout);
  applyLayout();
  if (!store.get('shell.seen', false)) { store.set('shell.seen', true); setTimeout(() => toast('New layout: drag panel edges to resize, Ctrl K finds any editor', 5200), 2500); }
  return { renderTabs, openFind, overview };
}
