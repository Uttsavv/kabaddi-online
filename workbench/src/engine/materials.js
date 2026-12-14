// Materials tab: a parameter-based material editor ("shader graph lite") with a live preview,
// a shader cost card per quality tier, and JSON the game can read. Built-in presets are read-only
// until duplicated into D.materials.
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MODELS, PRESETS, RANGES, TIER_NAMES, sanitize, resolve, costEstimate, libraryGroups, libraryPrograms, freeId } from './materials_model.js';
import { makeMaterial, makeOutline } from './materials_factory.js';

const CSS = `
#matCost .stat{margin:6px 0}
#matCost .stat b{font-size:16px}
#matCost .pills{display:flex;gap:4px;flex-wrap:wrap;margin:6px 0}
#matCost p{margin:4px 0}
.matro{color:var(--ink-muted);font-size:12px;margin:4px 0 8px}
#side .matsec .rng input[type=number]{font-family:var(--font-mono)}
`;

export function install(E) {
  const C = E.ctx, { THREE, $, esc, store, toast } = C;
  E.css(CSS);
  const S = { sel: store.get('mat.sel', '@court_toon'), spin: store.get('mat.spin', true), env: store.get('mat.env', true), tier: '', meshes: [], env0: undefined, envTex: null, t: 0 };
  let geos = null, refreshH = 0;

  const user = () => C.D.materials || {};
  const defOf = (id) => PRESETS[id] || user()[id];
  const isPreset = (id) => !!PRESETS[id];
  const tierOf = () => S.tier || E.quality?.tier || 'high';
  const active = () => C.TAB === tab;

  // Fill defaults in memory so data-b paths like materials.x.rim.power exist; saved only on the next edit.
  function fill(id) { const m = user()[id]; if (m) C.D.materials[id] = sanitize(m); }

  function geometry() {
    if (geos) return geos;
    geos = [
      ['Sphere', new THREE.SphereGeometry(0.5, 48, 32)],
      ['Rounded box', new RoundedBoxGeometry(0.82, 0.82, 0.82, 4, 0.12)],
      ['Torus knot', new THREE.TorusKnotGeometry(0.3, 0.1, 160, 20)],
      ['Court swatch', new THREE.PlaneGeometry(1.05, 1.05)],
    ];
    return geos;
  }

  function envMap() {
    if (!S.envTex) { const g = new THREE.PMREMGenerator(C.renderer); S.envTex = g.fromScene(new RoomEnvironment(), 0.04).texture; g.dispose(); }
    return S.envTex;
  }
  // Only borrow scene.environment while this tab is open, and only when nothing else set one.
  function applyEnv() {
    if (S.env0 === undefined) S.env0 = C.scene.environment === S.envTex ? null : C.scene.environment;
    C.scene.environment = S.env && !S.env0 ? envMap() : S.env0;
  }
  function restoreEnv() { if (S.env0 !== undefined) { if (C.scene.environment === S.envTex) C.scene.environment = S.env0; S.env0 = undefined; } }

  function vtools() {
    const t = E.quality?.tier || 'high';
    $('vtools').innerHTML = C.backdropSelect(C.backdropKey) +
      `<select id="matTier" aria-label="Preview tier"><option value="">Tier: ${esc(t)} (current)</option>${TIER_NAMES.map((n) => `<option value="${n}" ${S.tier === n ? 'selected' : ''}>Preview as ${n}</option>`).join('')}</select>` +
      `<button id="matEnv" class="${S.env ? 'on' : ''}" title="Room reflections for metals (only when the backdrop has none)">Reflections</button>` +
      `<button id="matSpin" class="${S.spin ? 'on' : ''}">Spin</button>`;
  }

  function dress() {
    const def = defOf(S.sel), tier = tierOf();
    const m = makeMaterial(def, tier, THREE), o = makeOutline(def, tier, THREE);
    for (const mesh of S.meshes) {
      mesh.material = m;
      const hull = mesh.children[0];
      if (o && !hull) mesh.add(new THREE.Mesh(mesh.geometry, o));
      else if (o) hull.material = o;
      else if (hull) mesh.remove(hull);
    }
    const c = costEstimate(def, tier);
    C.hud(sanitize(def).name, `${MODELS[c.model]} · ${c.cls.replace(/^Mesh|Material$/g, '')} · ${tier} tier${isPreset(S.sel) ? ' · built-in' : ''}`);
  }

  // A 2x2 grid when the view is tall, a row when it is wide; distance fits the shapes to the view.
  function layout() {
    const el = C.renderer.domElement, w = el.clientWidth || 1, h = el.clientHeight || 1, tall = h > w * 0.9;
    const t = Math.tan(THREE.MathUtils.degToRad(C.camera.fov / 2)), fit = (hw, hh) => Math.max(hw / (t * (w / h)), hh / t) * 1.6;
    // Phones keep the viewport tools over the top of the view, so aim a little higher.
    const lift = C.isPhone() ? 0.2 : 0;
    if (tall) { const d = fit(1.25, 1.2), y = 1.18 + lift; return { pos: [[-0.62, 1.78], [0.62, 1.78], [-0.62, 0.58], [0.62, 0.58]], target: [0, y, 0], cam: [0, y + d * 0.13, d] }; }
    const d = fit(2.7, 0.7), y = 0.72 + lift; return { pos: [[-2.05, 0.75], [-0.68, 0.75], [0.68, 0.75], [2.05, 0.75]], target: [0, y, 0], cam: [0, y + d * 0.13, d] };
  }

  const tab = E.tab({
    id: 'materials', name: 'Materials', transport: false,
    enter() {
      if (!defOf(S.sel)) S.sel = '@court_toon';
      fill(S.sel);
      C.setBackdrop(store.get('bd.materials', 'studio'));
      applyEnv();
      this.rebuild(true);
    },
    rebuild(reframe) {
      vtools();
      C.world.clear(); S.meshes = [];
      const L = layout();
      geometry().forEach(([name, g], i) => {
        const mesh = new THREE.Mesh(g); mesh.name = name;
        mesh.position.set(L.pos[i][0], L.pos[i][1], 0);
        if (name === 'Court swatch') mesh.rotation.x = -0.95;
        C.world.add(mesh); S.meshes.push(mesh);
      });
      dress();
      if (reframe) C.frame(L.target, L.cam);
    },
    update(dt) {
      if (!S.spin) return;
      S.t += dt;
      S.meshes.forEach((m, i) => { if (i === 3) m.rotation.z = Math.sin(S.t * 0.4) * 0.6; else m.rotation.y += dt * 0.45; });
    },
    exit() { restoreEnv(); },
    libHead() {
      const defs = [...Object.values(PRESETS), ...Object.values(user())];
      return `<div class="row small mute" style="padding:2px 8px">${defs.length} materials · ${libraryPrograms(defs, tierOf())} shader programs on ${esc(tierOf())}</div>`;
    },
    list() {
      return libraryGroups(user()).map(([m, l]) => `<div class="grp">${esc(MODELS[m])}<span class="small">${l.length}</span></div>` + l.map(([id, d]) => {
        const s = sanitize(d), c = costEstimate(s, 'mid');
        return `<button class="it ${id === S.sel ? 'on' : ''}" data-mat="${esc(id)}"><span class="dot" style="background:${esc(s.model === 'unlit' && s.emissiveIntensity > 0 ? s.emissive : s.color)}"></span><span>${esc(s.name)}<small>${isPreset(id) ? 'Built-in' : 'Yours'}${c.phoneSafe ? '' : ' · desktop only'}</small></span>${isPreset(id) ? '<span class="tag">built-in</span>' : ''}</button>`;
      }).join('')).join('') +
        `<div class="row" style="padding:8px"><select id="matNewM" style="flex:1" aria-label="Model for the new material">${Object.entries(MODELS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><button class="sm" id="matNew">New</button></div>`;
    },
    side() {
      const def = sanitize(defOf(S.sel)), ro = isPreset(S.sel), m = def.model, b = 'materials.' + S.sel;
      const dis = ro ? 'disabled' : '';
      const bind = (k) => (ro ? '' : `data-b="${esc(b + '.' + k)}"`);
      const val = (k) => k.split('.').reduce((a, x) => a?.[x], def);
      const num = (l, k, step) => { const [lo, hi] = RANGES[k]; const v = val(k); return `<label class="fld"><span>${esc(l)}</span><span class="rng"><input type="range" ${bind(k)} data-t="n" min="${lo}" max="${hi}" step="${step}" value="${v}" ${dis}><input type="number" ${bind(k)} data-t="n" min="${lo}" max="${hi}" step="${step}" value="${v}" ${dis}></span></label>`; };
      const col = (l, k) => `<label class="fld"><span>${esc(l)}</span><span class="row" style="margin:0"><input type="color" ${bind(k)} value="${esc(val(k))}" ${dis}><span class="mute small">${esc(val(k))}</span></span></label>`;
      const chk = (l, k) => `<label class="row" style="justify-content:space-between"><span>${esc(l)}</span><input type="checkbox" ${bind(k)} data-t="b" ${val(k) ? 'checked' : ''} ${dis}></label>`;
      const sel = (l, k, opts) => `<label class="fld"><span>${esc(l)}</span><select ${bind(k)} ${dis}>${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === val(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      const txt = (l, k) => `<label class="fld"><span>${esc(l)}</span><input type="text" ${bind(k)} value="${esc(val(k))}" ${dis}></label>`;
      const sec = (title, body, k) => `<div class="sec matsec" data-k="${k}"><h3>${title}</h3>${body}</div>`;
      const lit = m !== 'unlit';
      return sec(`${esc(def.name)} <span class="row" style="margin:0;gap:4px"><button class="sm" id="matDup">Duplicate</button>${ro ? '' : '<button class="sm ghost" id="matDel">Delete</button>'}</span>`,
        (ro ? '<p class="matro">Built-in preset: read-only. Duplicate it to edit.</p>' : '') + txt('Name', 'name') + sel('Model', 'model', Object.entries(MODELS)), 'head') +
        sec('Base', col('Colour', 'color') +
          (m === 'pbr' || m === 'matcap' ? num(m === 'matcap' ? 'Gloss spread' : 'Roughness', 'roughness', 0.01) : '') +
          (m === 'pbr' ? num('Metalness', 'metalness', 0.01) : ''), 'base') +
        (m === 'toon' ? sec('Toon', num('Bands', 'toon.steps', 1) + num('Band softness', 'toon.softness', 0.01) +
          chk('Specular band', 'specular.on') + num('Band size', 'specular.size', 0.01) + num('Band strength', 'specular.intensity', 0.01) +
          num('Outline (m)', 'outline', 0.001) + '<p class="small mute">Outline is an inverted hull: one extra draw per mesh. 0 turns it off.</p>', 'toon') : '') +
        (lit ? sec('Rim', chk('Rim light', 'rim.on') + col('Rim colour', 'rim.color') + num('Tightness', 'rim.power', 0.1) + num('Strength', 'rim.intensity', 0.01), 'rim') : '') +
        (m !== 'matcap' ? sec('Emissive', col('Glow colour', 'emissive') + num('Glow strength', 'emissiveIntensity', 0.05) +
          (m === 'unlit' ? '<p class="small mute">Unlit adds glow to the base colour: brightest look for the least cost (court lines, LED boards).</p>' : ''), 'emis') : '') +
        sec('Advanced', num('Opacity', 'opacity', 0.01) +
          (m === 'pbr' ? `${num('Sheen', 'sheen.amount', 0.01)}${col('Sheen colour', 'sheen.color')}<p class="small mute">Sheen (fabric) <span class="pill tit">high tier only</span>: phones get plain PBR.</p>` : ''), 'adv') +
        `<div class="sec" data-k="cost"><h3>Shader cost</h3><div id="matCost">${costHTML()}</div></div>` +
        `<div class="sec" data-k="game"><h3>For the game</h3><p class="small mute">Material id: <code>${esc(S.sel)}</code></p><div class="row"><button class="sm" id="matCopy">Copy JSON</button></div></div>`;
    },
    afterSide() {
      const Sd = $('side');
      Sd.querySelector('#matDup').onclick = () => {
        const d = sanitize(defOf(S.sel)); d.name = (d.name + ' copy').slice(0, 60);
        C.D.materials = C.D.materials || {};
        const id = freeId(d.name, C.D.materials); C.D.materials[id] = d; select(id); C.changed(); toast('Duplicated: now editable');
      };
      const del = Sd.querySelector('#matDel');
      if (del) del.onclick = () => { delete C.D.materials[S.sel]; C.changed(); select('@court_toon'); };
      Sd.querySelector('#matCopy').onclick = async () => {
        const d = sanitize(defOf(S.sel)), json = JSON.stringify({ [S.sel]: d }, null, 2);
        try { await navigator.clipboard.writeText(json); toast('Copied material JSON'); } catch (e) { console.log(json); toast('Clipboard blocked: JSON printed to the console'); }
      };
    },
    onChange(p) {
      if (!p.startsWith('materials.' + S.sel + '.')) return;
      C.D.materials[S.sel] = sanitize(C.D.materials[S.sel]);
      const k = p.slice(('materials.' + S.sel + '.').length);
      if (k === 'model') { C.renderSide(); C.renderLib(); dress(); return; }
      clearTimeout(refreshH);
      refreshH = setTimeout(() => {
        dress(); const c = $('matCost'); if (c) c.innerHTML = costHTML();
        if (k === 'name' || k === 'color' || k === 'emissive' || k === 'opacity' || k.startsWith('sheen')) C.renderLib();
      }, 60);
    },
  });

  function costHTML() {
    const def = defOf(S.sel), tier = tierOf(), c = costEstimate(def, tier), r = resolve(def, tier);
    const tiers = TIER_NAMES.map((t) => `${t} ${costEstimate(def, t).cls.replace(/^Mesh|Material$/g, '')}`).join(' · ');
    return `<div class="stat"><div><b>${c.programs}</b><span>programs</span></div><div><b>${c.textures}</b><span>textures</span></div><div><b>${c.alu.toFixed(1)}×</b><span>cost vs unlit</span></div></div>
      <div class="pills"><span class="pill">${esc(c.cls)}</span>${c.phoneSafe ? '<span class="pill cap">Phone-safe</span>' : '<span class="pill tit">Not phone-safe</span>'}<span class="pill">${c.transparent ? 'transparent' : 'opaque'}</span>${r.rim ? '<span class="pill">rim</span>' : ''}${r.spec ? '<span class="pill">spec band</span>' : ''}${c.drawsPerMesh > 1 ? '<span class="pill">2 draws</span>' : ''}</div>
      ${c.warnings.map((w) => `<p class="small warn">${esc(w)}</p>`).join('')}${c.notes.map((w) => `<p class="small mute">${esc(w)}</p>`).join('')}
      <p class="small mute">Per tier: ${esc(tiers)}. Equal features share one compiled program, whatever the colours.</p>`;
  }

  function select(id) {
    S.sel = id; store.set('mat.sel', id); fill(id);
    C.renderLib(); C.renderSide(); dress();
  }

  $('list').addEventListener('click', (e) => {
    if (!active()) return;
    if (e.target.id === 'matNew') {
      const model = $('matNewM').value, d = sanitize({ ...(model === 'toon' ? PRESETS['@court_toon'] : {}), model, name: 'New ' + MODELS[model].split(' ')[0].toLowerCase() + ' material' });
      C.D.materials = C.D.materials || {};
      const id = freeId(d.name, C.D.materials); C.D.materials[id] = d; select(id); C.changed(); return;
    }
    const b = e.target.closest('[data-mat]'); if (b) select(b.dataset.mat);
  });
  $('vtools').addEventListener('change', (e) => { if (active() && e.target.id === 'matTier') { S.tier = e.target.value; dress(); C.renderLib(); C.renderSide(); } });
  $('vtools').addEventListener('click', (e) => {
    if (!active()) return;
    if (e.target.id === 'matSpin') { S.spin = !S.spin; store.set('mat.spin', S.spin); e.target.classList.toggle('on', S.spin); }
    if (e.target.id === 'matEnv') { S.env = !S.env; store.set('mat.env', S.env); e.target.classList.toggle('on', S.env); applyEnv(); }
  });
  // Show the clamped value once a typed number is committed (not while typing, which would fight the user).
  $('side').addEventListener('change', (e) => {
    const el = e.target, p = el.dataset?.b;
    if (!active() || el.type !== 'number' || !p?.startsWith('materials.' + S.sel + '.')) return;
    const v = p.slice(('materials.' + S.sel + '.').length).split('.').reduce((a, k) => a?.[k], user()[S.sel]);
    if (v !== undefined) for (const o of el.parentElement.querySelectorAll('input')) o.value = v;
  });
  E.onBackdrop(() => { if (active()) { S.env0 = undefined; applyEnv(); } });
  E.quality?.onChange?.(() => { if (active()) { vtools(); dress(); C.renderLib(); C.renderSide(); } });
}
