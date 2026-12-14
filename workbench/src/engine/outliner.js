// Scene tab: a UE5-style level editor. World Outliner (#list), Details (#side),
// a transform gizmo, and a collision view (athlete capsules, court lines, reach rings).
// Edits are live and transient, except arena props, which write back to D.arenas[key].props.
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { flattenTree, kindOf, triCount, capsuleBetween, CAPSULES, courtLines } from './outliner_model.js';

const ROW_CAP = 400;
const SEL_GREY = 0xa7adb8;
const COL = { capsule: 0x3ccf7a, boundary: 0xffffff, lobby: 0x9aa3b2, midline: 0xffffff, baulk: 0x38c8f5, bonus: 0xffc53d };
// Same keys and colours as the Tuning tab's reach rings, so the two read alike.
const RAIDER_RINGS = { handReach: 0xffd23f, toeReach: 0xff7a1a, aimAssist: 0x3ccf7a, lab_tagReach: 0xff4d5e };
const DEF_RINGS = { closeRange: 0x2f7bff, holdRange: 0x9cc2ff, diveRange: 0xb48cff, lab_pounceRange: 0x22c7a9, keepGap: 0xffffff, lab_catchR: 0xff3fa4 };
const D2R = Math.PI / 180;
const EYE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>';
const EYE_OFF = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 2l12 12M6.3 3.8A6.6 6.6 0 0 1 8 3.5c4.1 0 6.5 4.5 6.5 4.5a11 11 0 0 1-1.9 2.4M9.9 12.2A6.4 6.4 0 0 1 8 12.5C3.9 12.5 1.5 8 1.5 8a11 11 0 0 1 2.2-2.7"/></svg>';

const CSS = `
.olr{gap:6px;min-height:34px;padding-top:2px;padding-bottom:2px;cursor:pointer;user-select:none;white-space:nowrap}
.olr .oltw{width:14px;flex:none;color:var(--ink-faint);font-size:10px;text-align:center;align-self:stretch;display:grid;place-items:center}
.olr .olb{flex:none;font:500 8.5px/1 var(--font-mono);color:var(--ink-muted);background:var(--surface-3);border-radius:3px;padding:3px 0;width:42px;text-align:center;text-transform:uppercase;letter-spacing:.03em}
.olr .oln{flex:1;overflow:hidden;text-overflow:ellipsis}
.olr .tag{margin-left:0}
.olr .oleye{flex:none;width:24px;height:22px;display:grid;place-items:center;color:var(--ink-muted);border-radius:4px}
.olr .oleye:hover{background:var(--surface-3)}
.olr.hid .oln,.olr.hid .oleye{color:var(--ink-faint)}
.olr.on .olb{background:var(--surface-1)}
#libhead .olq{display:flex;gap:4px;width:100%}
#libhead .olq input{flex:1}
.olv3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
.olv3 input{width:100%;font-family:var(--font-mono);padding:0 4px;-moz-appearance:textfield;appearance:textfield}
.olv3 input::-webkit-inner-spin-button,.olv3 input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.olkv{display:grid;grid-template-columns:minmax(0,40%) minmax(0,1fr);gap:2px 6px;font-size:12px;margin:6px 0}
.olkv>span:nth-child(odd){color:var(--ink-muted);text-align:right}
.olkv>span:nth-child(even){font-family:var(--font-mono)}
.olleg{display:flex;flex-wrap:wrap;gap:3px 10px;font-size:11px;margin-top:4px}
.olleg i{display:inline-block;width:10px;height:3px;border-radius:2px;vertical-align:middle;margin-right:4px}
@media (min-width:861px){.olr{min-height:22px}}
`;

export function install(E) {
  const C = E.ctx; const { THREE } = C;
  const S = { sel: null, q: '', open: new Map(), cap: ROW_CAP, rows: [], mode: 'translate', showBones: C.store.get('ol.bones', false), collision: C.store.get('ol.col', false), cast: [], dirtyArena: false };
  const actorOf = new WeakMap();
  const ed = new THREE.Group(); ed.name = 'Scene editor'; ed.userData.editorOnly = true;
  const colG = new THREE.Group(); colG.userData.editorOnly = true; ed.add(colG);
  let box = null;
  E.css(CSS);

  const tc = new TransformControls(C.camera, C.renderer.domElement);
  tc.enabled = false;
  const gizmo = tc.getHelper(); gizmo.userData.editorOnly = true; ed.add(gizmo);
  tc.addEventListener('dragging-changed', (e) => { C.controls.enabled = !e.value; });
  tc.addEventListener('mouseDown', () => { S.grab = true; });
  tc.addEventListener('objectChange', () => { if (S.sel) afterEdit(S.sel, true); });

  const $ = C.$;
  const active = () => C.TAB === T;
  const tier = () => E.quality?.tier ?? 'high';
  const fmtTris = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
  const r3 = (v, d = 3) => +v.toFixed(d);
  const isEditor = (o) => { for (let p = o; p; p = p.parent) if (p.userData?.editorOnly) return true; return false; };
  const inScene = (o) => { let p = o; while (p.parent) p = p.parent; return p === C.scene; };
  const inArena = (o) => { const g = C.arena?.group; for (let p = o; p; p = p.parent) if (p === g) return true; return false; };
  const defaultOpen = (o, depth) => depth === 0 || o === C.world || !!o.userData.olOpen;
  const isOpen = (o, depth) => (S.open.has(o.uuid) ? S.open.get(o.uuid) : defaultOpen(o, depth));

  // ---------------------------------------------------------------- level
  function nameLevel() {
    C.scene.name ||= 'Level';
    C.world.name ||= 'World';
    C.extras.name ||= 'Extras';
    const A = C.D.arenas[C.backdropKey], ar = C.arena;
    if (!ar || !A) return;
    ar.group.name = 'Arena · ' + A.name; ar.group.userData.olOpen = true;
    let pg = ar.group.children.find((c) => c.userData.olProps);
    if (!pg && ar.props.length) { pg = new THREE.Group(); pg.name = 'Props'; pg.userData.olProps = pg.userData.olOpen = true; ar.group.add(pg); }
    ar.props.forEach((o) => {
      const p = o.userData.prop; if (pg && o.parent !== pg) pg.add(o);
      o.name = 'Prop · ' + (C.D.items[p.item]?.name || p.item);
      o.userData.olPick = true;
      if (o.userData.olBase == null) o.userData.olBase = o.scale.x / (p.s || 1);
    });
    // The arena builds its pieces unnamed: name them, and fold the many small
    // set pieces (stands, walls, windows, trees) into one closed group.
    let set = ar.group.children.find((c) => c.userData.olSet);
    const n = {}, label = (c) => {
      const gp = c.geometry?.parameters || {}, t = c.geometry?.type;
      if (t === 'BoxGeometry' && gp.height === 0.55) return 'Stand tier';
      if (t === 'PlaneGeometry') return gp.width === 2.6 ? 'Window' : gp.height === 14 ? 'Wall' : gp.height === 1.1 ? 'Banner' : gp.width === 2.2 ? 'Light shaft' : gp.height === 0.7 ? 'LED board' : 'Panel';
      if (t === 'ConeGeometry') return 'Light cone';
      if (c.isGroup && c.children.length === 2) return 'Tree';
      return null;
    };
    for (const c of ar.group.children.slice()) {
      if (c.name || c.userData.olSet) continue;
      const gp = c.geometry?.parameters || {};
      if (c.isInstancedMesh) c.name = 'Crowd';
      else if (c.isLight) c.name = c.type.replace(/Light$/, ' light');
      else if (c.geometry?.type === 'PlaneGeometry' && c.material?.map && Math.abs(c.position.y - 0.002) < 1e-4) c.name = 'Court mat';
      else if (c.geometry?.type === 'PlaneGeometry' && gp.width >= 100) c.name = 'Floor';
      else if (c.isGridHelper) c.name = 'Floor grid';
      else {
        const l = label(c); if (!l) continue;
        if (!set) { set = new THREE.Group(); set.name = 'Set dressing'; set.userData.olSet = true; ar.group.add(set); }
        c.name = `${l} ${(n[l] = (n[l] || 0) + 1)}`; set.add(c);
      }
    }
  }

  function buildSquads() {
    const D = C.D, DATA = C.DATA; S.cast = [];
    D.squads.slice(0, 2).forEach((Tm, ti) => {
      const g = new THREE.Group(); g.name = 'Team · ' + Tm.name; g.userData.olOpen = true; C.world.add(g);
      const sh = new THREE.Group(); sh.name = 'Contact shadows'; g.add(sh);
      const sp = C.spots(Tm), side = ti === 0 ? 1 : -1;
      Tm.players.forEach((p, i) => {
        const raider = p.role === 'Raider';
        const a = C.addActor({ jersey: Tm.color, shorts: Tm.alt, skin: p.skin }, DATA.BUILDS[p.build]?.s || [1, 1]);
        const [x, z] = sp[i]; a.place(side * x, side * z, (raider ? 90 : -90) * side);
        g.add(a.root); a.root.name = `${p.role} · ${p.name}`; a.root.userData.olPick = true; actorOf.set(a.root, a);
        if (a.shadow) { sh.add(a.shadow); a.shadow.name = 'Shadow · ' + p.name; a.shadow.userData.olNoPick = true; }
        const slot = D.slots[raider ? 'raider_idle' : 'def_ready'];
        S.cast.push({ a, clip: slot.clip, off: i * 0.37 + ti, ti, raider, caps: null });
      });
    });
  }

  // ------------------------------------------------------------ collision
  function clearCollision() {
    while (colG.children.length) { const o = colG.children.pop(); o.geometry?.dispose(); o.material?.dispose(); }
    for (const c of S.cast) c.caps = null;
    S.rings = [];
  }
  function buildCollision() {
    clearCollision(); if (!S.collision) return;
    const A = C.D.arenas[C.backdropKey];
    if (A?.court) {
      const L = courtLines(A.court);
      for (const [k, segs] of Object.entries(L)) {
        if (!segs.length) continue;
        // Thin floor strips rather than GL lines, which are 1px and vanish against the painted court.
        const w = k === 'lobby' ? 0.03 : 0.06, pts = [];
        for (const [x0, z0, x1, z1] of segs) {
          const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w / 2, nz = (dx / l) * w / 2;
          pts.push(x0 + nx, 0, z0 + nz, x1 + nx, 0, z1 + nz, x1 - nx, 0, z1 - nz, x0 + nx, 0, z0 + nz, x1 - nx, 0, z1 - nz, x0 - nx, 0, z0 - nz);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COL[k], transparent: true, opacity: k === 'lobby' ? 0.7 : 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        m.position.y = 0.014; m.renderOrder = 2; colG.add(m);
      }
    }
    const raider = S.cast.find((c) => c.ti === 0 && c.raider) || S.cast[0];
    const def = S.cast.find((c) => c.ti === 1 && c.a.root.name.startsWith('Centre')) || S.cast.find((c) => c.ti === 1 && !c.raider);
    const rings = (set, who) => { if (!who) return; for (const [k, col] of Object.entries(set)) { const v = C.D.tuning?.[k]; if (!(v > 0)) continue; const m = C.ring(v, col, 0.02 + S.rings.length * 0.001, 0.03, 0.9); colG.add(m); S.rings.push({ m, who }); } };
    rings(RAIDER_RINGS, raider); rings(DEF_RINGS, def);
  }
  const capMat = () => new THREE.MeshBasicMaterial({ color: COL.capsule, wireframe: true, transparent: true, opacity: 0.55 });
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vh = new THREE.Vector3();
  function updateCollision() {
    for (const c of S.cast) {
      const B = c.a.bones; c.a.root.updateMatrixWorld(true);
      const wide = c.a.root.scale.x;
      if (!c.caps) {
        c.caps = [];
        const mat = capMat();
        for (const [from, to, r] of [...CAPSULES, ['Head', null, 0.1]]) {
          if (!B[from] || (to && !B[to])) continue;
          const len = to ? B[from].getWorldPosition(va).distanceTo(B[to].getWorldPosition(vb)) : 0.12;
          const m = new THREE.Mesh(new THREE.CapsuleGeometry(r * wide, Math.max(0.001, len), 2, 8), mat);
          colG.add(m); c.caps.push({ m, from, to });
        }
      }
      for (const k of c.caps) {
        B[k.from].getWorldPosition(va);
        if (k.to) B[k.to].getWorldPosition(vb);
        else {
          // The head has no tip bone: extend 12 cm past Head along the neck.
          if (B.neck_01) B.neck_01.getWorldPosition(vh); else vh.set(va.x, va.y - 0.1, va.z);
          vb.subVectors(va, vh).normalize().multiplyScalar(0.12).add(va);
        }
        const cap = capsuleBetween(va, vb);
        k.m.position.copy(cap.center); k.m.quaternion.copy(cap.quaternion);
      }
    }
    for (const r of S.rings) { r.m.position.x = r.who.a.root.position.x; r.m.position.z = r.who.a.root.position.z; }
  }

  // ------------------------------------------------------------ selection
  function select(o, reveal) {
    S.sel = o || null; S.lastScale = o?.scale.x;
    if (box) { ed.remove(box); box.geometry.dispose(); box.material.dispose(); box = null; }
    tc.detach();
    if (o) {
      if (o !== C.scene) { box = new THREE.BoxHelper(o, SEL_GREY); box.userData.editorOnly = true; box.material.depthTest = false; box.material.transparent = true; box.renderOrder = 999; ed.add(box); }
      if (o !== C.scene && o !== C.world) { tc.attach(o); setMode(S.mode); }
      if (reveal) for (let p = o.parent; p; p = p.parent) S.open.set(p.uuid, true);
    }
    if (reveal) { renderList(); $('list').querySelector('.olr.on')?.scrollIntoView({ block: 'nearest' }); }
    else $('list').querySelectorAll('.olr').forEach((el) => el.classList.toggle('on', S.rows[+el.dataset.r]?.obj === o));
    C.renderSide();
  }
  function setMode(m) {
    S.mode = m; tc.setMode(m);
    const prop = !!S.sel?.userData.prop;
    // Props are placed on the floor by x, z, turn and size, so only those handles show.
    tc.showX = !(prop && m === 'rotate'); tc.showZ = !(prop && m === 'rotate'); tc.showY = !(prop && m === 'translate');
    document.querySelectorAll('#vtools [data-olm]').forEach((b) => b.classList.toggle('on', b.dataset.olm === m));
  }
  function focusSel() {
    const o = S.sel; if (!o) return;
    const bb = new THREE.Box3().setFromObject(o); const c = new THREE.Vector3(); let size = 1;
    if (bb.isEmpty()) o.getWorldPosition(c); else { bb.getCenter(c); size = bb.getSize(new THREE.Vector3()).length(); }
    const dir = new THREE.Vector3().subVectors(C.camera.position, C.controls.target).normalize();
    const dist = Math.min(40, Math.max(1.6, size * 1.4)) * (C.isPhone() ? 1.3 : 1);
    C.frame(c.toArray(), c.clone().addScaledVector(dir, dist).toArray());
  }

  // Called after any transform edit (gizmo or Details).
  function afterEdit(o, fromGizmo) {
    const p = o.userData.prop;
    if (p) {
      o.rotation.x = 0; o.rotation.z = 0;
      const prev = S.lastScale ?? o.scale.x; const s = [o.scale.x, o.scale.y, o.scale.z].reduce((a, v) => (Math.abs(v - prev) > Math.abs(a - prev) ? v : a), prev);
      o.scale.setScalar(Math.max(0.05, s)); S.lastScale = o.scale.x;
      p.x = r3(o.position.x, 2); p.z = r3(o.position.z, 2); p.rot = r3(o.rotation.y / D2R, 1); p.s = r3(o.scale.x / (o.userData.olBase || 1), 3);
      if (Math.abs(o.position.y) > 0.001 || p.y != null) p.y = r3(o.position.y, 2);
      C.changed();
    } else if (inArena(o)) S.dirtyArena = true;
    const a = actorOf.get(o);
    if (a) { a.baseY = o.position.y - a.gy * o.scale.y; a.shadow?.position.set(o.position.x, 0.004, o.position.z); }
    if (fromGizmo) syncTransform();
  }
  function syncTransform() {
    const o = S.sel; if (!o) return;
    $('side').querySelectorAll('[data-sx]').forEach((el) => {
      if (el === document.activeElement) return;
      const [g, ax] = el.dataset.sx.split('.');
      if (g === 'p') el.value = r3(o.position[ax]); else if (g === 'r') el.value = r3(o.rotation[ax] / D2R, 1); else if (g === 's') el.value = r3(o.scale[ax]);
    });
  }

  // ------------------------------------------------------------ outliner
  function rows() { return (S.rows = flattenTree(C.scene, { showBones: S.showBones, filter: S.q, isOpen, skip: isEditor })); }
  function renderList() { if (active()) $('list').innerHTML = T.list(); }
  function rowHTML(r, i) {
    const o = r.obj, hid = !o.visible;
    const tw = r.kids && !S.q ? (isOpen(o, r.depth) ? '▾' : '▸') : '';
    return `<div class="it olr${o === S.sel ? ' on' : ''}${hid ? ' hid' : ''}" data-r="${i}" style="padding-left:${2 + r.depth * 10}px" title="${C.esc(o.type)}"><span class="oltw" data-tw>${tw}</span><span class="olb">${r.kind}</span><span class="oln">${C.esc(r.name)}</span><span class="tag">${r.tris ? fmtTris(r.tris) : ''}</span><span class="oleye" data-eye title="${hid ? 'Show' : 'Hide'}">${hid ? EYE_OFF : EYE}</span></div>`;
  }

  // -------------------------------------------------------------- details
  const num = (k, v, step = 0.01) => `<input type="number" data-sx="${k}" step="${step}" value="${v}">`;
  const v3 = (label, g, get, step, dis = '') => `<label class="fld"><span>${label}</span><span class="olv3">${['x', 'y', 'z'].map((a) => num(g + '.' + a, get(a), step).replace('<input', `<input aria-label="${label} ${a}" ${dis.includes(a) ? 'disabled' : ''}`)).join('')}</span></label>`;
  const chk = (label, k, on, dis) => `<label class="row" style="justify-content:space-between"><span>${label}</span><input type="checkbox" data-sx="${k}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}></label>`;
  const kv = (pairs) => `<div class="olkv">${pairs.map(([k, v]) => `<span>${C.esc(k)}</span><span>${C.esc(String(v))}</span>`).join('')}</div>`;
  const hex = (c) => '#' + c.getHexString();
  const fld = (label, inner) => `<label class="fld"><span>${label}</span>${inner}</label>`;

  function levelSide() {
    let objs = 0, tris = 0, meshes = 0, lights = 0;
    C.scene.traverse((o) => { if (isEditor(o)) return; objs++; if (o.isLight) lights++; if (o.isMesh) { meshes++; tris += triCount(o.geometry) * (o.isInstancedMesh ? o.count : 1); } });
    const info = C.renderer.info.render;
    return `<div class="sec" data-k="ol-level"><h3>Level</h3>${kv([['Backdrop', C.D.arenas[C.backdropKey]?.name || 'Plain void'], ['Athletes', S.cast.length], ['Objects', objs], ['Meshes', meshes], ['Lights', lights], ['Triangles', fmtTris(tris)], ['Draw calls', info.calls]])}
      <p class="small mute">Click an object in the outliner or the viewport. W move, E rotate, R scale, F focus, Esc clears. Changes here are a preview, except moving a prop, which saves to the arena.</p></div>` + legendSec();
  }
  function legendSec() {
    if (!S.collision) return '';
    const it = [['Athlete capsules', COL.capsule], ['Court boundary', COL.boundary], ['Lobby', COL.lobby], ['Baulk line', COL.baulk], ['Bonus line', COL.bonus]];
    return `<div class="sec" data-k="ol-col"><h3>Collision view</h3><div class="olleg">${it.map(([l, c]) => `<span><i style="background:#${c.toString(16).padStart(6, '0')}"></i>${l}</span>`).join('')}</div>
      <p class="small mute">Capsules follow the bones (pelvis to neck, arms, legs, head). Rings: raider reach around the raider, defender ranges around the centre. Edit the numbers in the Tuning tab.</p></div>`;
  }
  function objSide(o) {
    const kind = kindOf(o), prop = o.userData.prop, a = actorOf.get(o), low = tier() === 'low';
    let h = `<div class="sec" data-k="ol-obj"><h3>${C.esc(o.name || o.type)} <span class="pill small">${kind}</span></h3>
      ${fld('Name', `<input type="text" data-sx="name" value="${C.esc(o.name)}">`)}${kv([['Type', o.type], ['Children', o.children.length]])}
      ${prop ? `<p class="small mute">Arena prop: moving, turning or sizing it saves to ${C.esc(C.D.arenas[C.backdropKey]?.name || 'the arena')}.</p>` : ''}
      ${o.isBone ? '<p class="small mute">Bones are driven by the animation, so edits here are overwritten every frame.</p>' : ''}
      ${a ? '<p class="small mute">Athlete: move or turn to preview a placement. Not saved.</p>' : ''}</div>`;
    h += `<div class="sec" data-k="ol-tr"><h3>Transform</h3>${v3('Position', 'p', (x) => r3(o.position[x]), 0.05)}${v3('Rotation°', 'r', (x) => r3(o.rotation[x] / D2R, 1), 1, prop ? 'xz' : '')}${v3('Scale', 's', (x) => r3(o.scale[x]), 0.05)}</div>`;
    h += `<div class="sec" data-k="ol-rend"><h3>Rendering</h3>${chk('Visible', 'vis', o.visible)}${o.isMesh || o.isLine ? chk('Cast shadow', 'cs', o.castShadow) + chk('Receive shadow', 'rs', o.receiveShadow) : ''}${chk('Frustum culled', 'fc', o.frustumCulled)}${fld('Render order', num('ro', o.renderOrder, 1))}</div>`;
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]).slice(0, 4) : [];
    mats.forEach((m, i) => {
      let b = kv([['Type', m.type]]);
      if (m.color) b += fld('Colour', `<input type="color" data-sx="m.${i}.color" value="${hex(m.color)}">`);
      if (m.roughness != null) b += fld('Roughness', num(`m.${i}.roughness`, r3(m.roughness, 2), 0.05));
      if (m.metalness != null) b += fld('Metalness', num(`m.${i}.metalness`, r3(m.metalness, 2), 0.05));
      if (m.emissive) b += fld('Emissive', `<input type="color" data-sx="m.${i}.emissive" value="${hex(m.emissive)}">`) + fld('Emissive strength', num(`m.${i}.emissiveIntensity`, r3(m.emissiveIntensity ?? 1, 2), 0.1));
      if (m.transparent) b += fld('Opacity', num(`m.${i}.opacity`, r3(m.opacity, 2), 0.05));
      if ('wireframe' in m) b += chk('Wireframe', `m.${i}.wireframe`, m.wireframe);
      h += `<div class="sec" data-k="ol-mat${i}"><h3>Material${mats.length > 1 ? ' ' + (i + 1) : ''}${m.name ? ' · ' + C.esc(m.name) : ''}</h3>${b}</div>`;
    });
    if (o.geometry) {
      const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
      const sz = g.boundingBox ? g.boundingBox.getSize(new THREE.Vector3()) : null;
      h += `<div class="sec" data-k="ol-geo"><h3>Geometry</h3>${kv([['Vertices', g.attributes.position?.count ?? 0], ['Triangles', triCount(g)], ...(o.isInstancedMesh ? [['Instances', o.count], ['Total triangles', triCount(g) * o.count]] : []), ['Size (local)', sz ? `${r3(sz.x, 2)} × ${r3(sz.y, 2)} × ${r3(sz.z, 2)} m` : '–']])}</div>`;
    } else if (!o.isLight && o !== C.scene) {
      const bb = new THREE.Box3().setFromObject(o), sz = bb.isEmpty() ? null : bb.getSize(new THREE.Vector3());
      let t = 0; o.traverse((x) => { if (x.isMesh && !isEditor(x)) t += triCount(x.geometry) * (x.isInstancedMesh ? x.count : 1); });
      h += `<div class="sec" data-k="ol-geo"><h3>Bounds</h3>${kv([['Triangles', fmtTris(t)], ['Size (world)', sz ? `${r3(sz.x, 2)} × ${r3(sz.y, 2)} × ${r3(sz.z, 2)} m` : '–']])}</div>`;
    }
    if (o.isLight) {
      h += `<div class="sec" data-k="ol-light"><h3>Light</h3>${fld('Colour', `<input type="color" data-sx="l.color" value="${hex(o.color)}">`)}${o.groundColor ? fld('Ground colour', `<input type="color" data-sx="l.ground" value="${hex(o.groundColor)}">`) : ''}${fld('Intensity', num('l.intensity', r3(o.intensity, 2), 0.05))}
        ${o.shadow ? chk('Cast shadow' + (low ? ' (not on low quality)' : ''), 'l.cs', o.castShadow, low) + kv([['Shadow map', `${o.shadow.mapSize.x} px`], ['Renderer shadows', C.renderer.shadowMap.enabled ? 'on' : 'off']]) : ''}</div>`;
    }
    return h;
  }

  function onSideInput(e) {
    if (!active() || !S.sel) return;
    const el = e.target.closest('[data-sx]'); if (!el) return;
    const o = S.sel, k = el.dataset.sx, n = +el.value, isNum = el.type === 'number';
    if (isNum && !isFinite(n)) return;
    const [g, ax, f] = k.split('.');
    if (g === 'p' || g === 'r' || g === 's') {
      if (g === 'p') o.position[ax] = n; else if (g === 'r') o.rotation[ax] = n * D2R;
      else if (o.userData.prop) { o.scale.setScalar(n); S.lastScale = n; } else o.scale[ax] = n;
      afterEdit(o, false); box?.update(); return;
    }
    if (inArena(o) && !o.userData.prop) S.dirtyArena = true;
    if (k === 'name') { o.name = el.value; const r = S.rows.findIndex((x) => x.obj === o); const row = $('list').querySelector(`[data-r="${r}"] .oln`); if (row) row.textContent = el.value || o.type; return; }
    if (k === 'vis') { o.visible = el.checked; renderList(); return; }
    if (k === 'cs') { o.castShadow = el.checked; return; }
    if (k === 'rs') { o.receiveShadow = el.checked; return; }
    if (k === 'fc') { o.frustumCulled = el.checked; return; }
    if (k === 'ro') { o.renderOrder = n | 0; return; }
    if (g === 'm') {
      const m = (Array.isArray(o.material) ? o.material : [o.material])[+ax]; if (!m) return;
      if (f === 'color' || f === 'emissive') m[f].set(el.value);
      else if (f === 'wireframe') m.wireframe = el.checked;
      else m[f] = n;
      return;
    }
    if (g === 'l') {
      if (ax === 'color') o.color.set(el.value); else if (ax === 'ground') o.groundColor.set(el.value);
      else if (ax === 'intensity') o.intensity = n; else if (ax === 'cs' && tier() !== 'low') o.castShadow = el.checked;
    }
  }

  // ----------------------------------------------------------------- tab
  const T = E.tab({
    id: 'scene', name: 'Scene', transport: false,
    enter() {
      C.setBackdrop(C.store.get('bd.scene', C.D.arena));
      C.scene.add(ed); tc.enabled = true; S.sel = null; S.dirtyArena = false;
      this.rebuild(true);
    },
    rebuild(reframe) {
      select(null);
      clearCollision();
      for (const a of C.actors.slice()) C.dropActor(a);
      C.world.clear();
      $('vtools').innerHTML = C.backdropSelect(C.backdropKey) + [['translate', 'Move', 'W'], ['rotate', 'Rotate', 'E'], ['scale', 'Scale', 'R']].map(([m, l, k]) => `<button data-olm="${m}" class="${S.mode === m ? 'on' : ''}" title="${l} (${k})">${l}</button>`).join('') +
        `<button id="olCol" class="${S.collision ? 'on' : ''}" title="Athlete capsules, court lines and reach rings">Collision</button><button id="olFocus" title="Focus the selection (F)">Focus</button>`;
      nameLevel(); buildSquads(); buildCollision();
      const A = C.D.arenas[C.backdropKey];
      C.hud('Scene', `${A ? A.name : 'Plain void'} · ${S.cast.length} athletes`);
      if (reframe) { const k = C.camera.aspect < 1 ? 1.55 : C.isPhone() ? 0.8 : 1; C.frame([0, 0.4, 0], [0, 8.5 * k, 12.5 * k]); }
      C.renderLib(); C.renderSide();
    },
    update() { const t = performance.now() / 1000; for (const c of S.cast) c.a.pose([{ clip: c.clip, time: (t + c.off) % C.DUR(c.clip), w: 1 }]); },
    libHead() { return `<div class="olq"><input type="search" id="olQ" placeholder="Search outliner" value="${C.esc(S.q)}" aria-label="Search outliner"><button class="sm ${S.showBones ? 'on' : ''}" id="olBones" title="List skeleton bones">Show bones</button></div>`; },
    list() {
      const all = rows(), shown = all.slice(0, S.cap);
      return shown.map(rowHTML).join('') + (all.length > S.cap ? `<div class="row" style="padding:6px"><span class="small mute">${all.length - S.cap} more rows</span><button class="sm" id="olMore">Show more</button></div>` : '') + (all.length ? '' : '<p class="small mute" style="padding:8px">Nothing matches.</p>');
    },
    side() { return S.sel && inScene(S.sel) ? objSide(S.sel) : levelSide(); },
    exit() {
      select(null); tc.enabled = false; C.controls.enabled = true; clearCollision();
      C.scene.remove(ed); S.cast = [];
      // Transient edits to the arena itself go away with a fresh build of it.
      if (S.dirtyArena) { S.dirtyArena = false; C.setBackdrop(C.backdropKey, true); }
    },
  });

  E.onFrame(() => {
    if (!active()) return;
    if (S.sel && !inScene(S.sel)) select(null);
    if (box) box.update();
    if (S.collision && S.cast.length) updateCollision();
  });
  E.onBackdrop(() => { if (active()) { S.sel = null; nameLevel(); } });

  // ---------------------------------------------------------- DOM events
  $('list').addEventListener('click', (e) => {
    if (!active()) return;
    if (e.target.id === 'olMore') { S.cap += ROW_CAP; renderList(); return; }
    const row = e.target.closest('.olr'); if (!row) return;
    const r = S.rows[+row.dataset.r]; if (!r) return;
    if (e.target.closest('[data-eye]')) { r.obj.visible = !r.obj.visible; if (inArena(r.obj) && !r.obj.userData.prop) S.dirtyArena = true; renderList(); if (r.obj === S.sel) C.renderSide(); return; }
    if (e.target.closest('[data-tw]') && r.kids && !S.q) { S.open.set(r.obj.uuid, !isOpen(r.obj, r.depth)); renderList(); return; }
    select(r.obj);
  });
  $('list').addEventListener('dblclick', (e) => { if (active() && e.target.closest('.olr') && !e.target.closest('[data-eye],[data-tw]')) focusSel(); });
  $('libhead').addEventListener('input', (e) => { if (active() && e.target.id === 'olQ') { S.q = e.target.value; S.cap = ROW_CAP; renderList(); } });
  $('libhead').addEventListener('click', (e) => { if (active() && e.target.id === 'olBones') { S.showBones = !S.showBones; C.store.set('ol.bones', S.showBones); e.target.classList.toggle('on', S.showBones); renderList(); } });
  $('side').addEventListener('input', onSideInput);
  $('vtools').addEventListener('click', (e) => {
    if (!active()) return;
    const m = e.target.closest('[data-olm]'); if (m) { setMode(m.dataset.olm); return; }
    if (e.target.id === 'olCol') { S.collision = !S.collision; C.store.set('ol.col', S.collision); e.target.classList.toggle('on', S.collision); buildCollision(); C.renderSide(); return; }
    if (e.target.id === 'olFocus') focusSel();
  });

  // Viewport pick: on pointerup, if the pointer barely moved and the gizmo wasn't grabbed.
  const dom = C.renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  dom.addEventListener('pointerdown', (e) => { if (active()) { S.down = [e.clientX, e.clientY]; S.grab = tc.dragging || (tc.axis != null && !!tc.object); } });
  dom.addEventListener('pointerup', (e) => {
    if (!active() || !S.down) return;
    const moved = Math.hypot(e.clientX - S.down[0], e.clientY - S.down[1]); S.down = null;
    if (moved > 6 || S.grab || tc.dragging) { S.grab = false; return; }
    const rc = dom.getBoundingClientRect();
    ndc.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(ndc, C.camera);
    const targets = C.scene.children.filter((c) => c !== ed && !c.userData.editorOnly);
    const hit = ray.intersectObjects(targets, true).find(({ object: o }) => {
      if (!(o.isMesh) || o.userData.olNoPick || isEditor(o)) return false;
      for (let p = o; p; p = p.parent) if (!p.visible) return false;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      return !(m && m.transparent && m.opacity < 0.3);
    });
    if (!hit) { select(null); return; }
    let pick = hit.object;
    // Like Unreal, a click picks the actor (athlete or prop); Alt-click picks the exact mesh.
    if (!e.altKey) for (let p = hit.object; p; p = p.parent) if (p.userData.olPick) { pick = p; break; }
    select(pick, true);
  });
  addEventListener('keydown', (e) => {
    if (!active() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input,select,textarea,[contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'w') setMode('translate'); else if (k === 'e') setMode('rotate'); else if (k === 'r') setMode('scale');
    else if (k === 'f') focusSel(); else if (k === 'escape' && S.sel) select(null); else return;
    e.preventDefault();
  });

  // Handle for scripted checks: WB.ENG.outliner.select('Raider')
  E.outliner = {
    S,
    select(q) {
      let o = q; if (typeof q === 'string') { const s = q.toLowerCase(); C.scene.traverse((x) => { if (!o?.isObject3D && !isEditor(x) && x.name.toLowerCase().includes(s)) o = x; }); }
      if (o?.isObject3D) select(o, true); return S.sel?.name || null;
    },
    setCollision(on) { S.collision = !!on; C.store.set('ol.col', S.collision); document.getElementById('olCol')?.classList.toggle('on', S.collision); buildCollision(); C.renderSide(); },
    setMode, focus: focusSel,
  };
}
