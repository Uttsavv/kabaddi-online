// Lighting tab: an opt-in light rig per backdrop (D.looks[key].lighting) that replaces
// the arena's own hemisphere + directional lights, plus image-based lighting, fitted
// shadows within the quality tier, and a baked spherical-harmonic light probe the game
// can use on phones without baking anything at runtime.
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';
import * as M from './lighting_model.js';

const PROBE_Y = 1.2;

export function install(E) {
  const C = E.ctx, THREE = C.THREE, { scene, renderer } = C;
  const spec = () => E.quality?.spec?.() ?? { shadowMap: 2048, casters: 16 };
  const tierName = () => E.quality?.tier ?? 'high';
  const arenaOf = (key) => C.D.arenas[key] || null;
  const baseFor = (key) => M.lightingDefaults(arenaOf(key));
  const rawLook = (key) => C.D.looks?.[key]?.lighting;
  const lookOf = (key) => (rawLook(key) ? M.sanitize(rawLook(key), baseFor(key)) : null);
  const courtOf = (key) => { const c = arenaOf(key)?.court; return c ? { hx: c.halfL + 1, hz: c.halfW + c.lobby + 1 } : { hx: 4, hz: 4 }; };

  // ---- the rig that stands in for the backdrop's lights while an override exists
  const rig = new THREE.Group(); rig.name = 'Lighting rig';
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.name = 'Sun'; rig.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); hemi.name = 'Sky light'; rig.add(hemi);
  const rim = new THREE.DirectionalLight(0x9fb8ff, 0); rim.name = 'Rim light'; rig.add(rim);
  const probe = new THREE.LightProbe(); probe.name = 'Light probe'; rig.add(probe);
  // Arena courts are unlit (MeshBasic), so shadows land on a transparent catcher instead.
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45, depthWrite: false }));
  catcher.name = 'Shadow catcher'; catcher.receiveShadow = true; catcher.position.y = 0.004; catcher.renderOrder = 1; rig.add(catcher);

  // ---- viewport helpers, only while the tab is open
  const helpers = new THREE.Group(); helpers.name = 'Lighting helpers'; helpers.visible = false; scene.add(helpers);
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 3, 0xffc53d, 0.45, 0.22); helpers.add(arrow);
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffc53d })); helpers.add(sunBall);
  const probeBall = new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }));
  probeBall.position.set(0, PROBE_Y, 0); helpers.add(probeBall);
  const probeRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.006, 6, 48), new THREE.MeshBasicMaterial({ color: 0x38c8f5 }));
  probeRing.position.copy(probeBall.position); helpers.add(probeRing);
  for (const o of [arrow, sunBall, probeRing]) o.traverse((x) => { x.renderOrder = 2; });

  // ---- environment maps, cached by what they depend on
  const envCache = new Map();
  function envFor(L) {
    if (L.ibl.mode === 'none') return null;
    const id = L.ibl.mode === 'studio' ? 'studio' : `sky:${Math.round(L.sun.az)}:${Math.round(L.sun.el)}:${L.ibl.turbidity}:${L.ibl.rayleigh}`;
    if (envCache.has(id)) { const t = envCache.get(id); envCache.delete(id); envCache.set(id, t); return t; }
    const pm = new THREE.PMREMGenerator(renderer);
    let tex;
    if (L.ibl.mode === 'studio') { const room = new RoomEnvironment(); tex = pm.fromScene(room, 0.04).texture; room.dispose?.(); }
    else { const sc = new THREE.Scene(); const s = makeSky(L); sc.add(s); tex = pm.fromScene(sc, 0, 0.1, 100).texture; tex.userData.gain = 0.5 / skyMean(sc); s.geometry.dispose(); s.material.dispose(); }
    pm.dispose();
    envCache.set(id, tex);
    while (envCache.size > 3) { const [k, t] = envCache.entries().next().value; envCache.delete(k); t.dispose(); }
    return tex;
  }
  // The Sky shader is in raw radiance units (sky ~5-20); scale it so intensity 1 means
  // an average sky radiance of 0.5: a real noon sky is a small share of the sun's light.
  function skyMean(sc) {
    const ext = renderer.extensions;
    if (!(ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'))) return 8;
    const n = 8, rt = new THREE.WebGLCubeRenderTarget(n, { type: THREE.HalfFloatType, generateMipmaps: false });
    new THREE.CubeCamera(0.1, 100, rt).update(renderer, sc);
    const buf = new Uint16Array(n * n * 4); let sum = 0;
    for (let f = 0; f < 6; f++) { renderer.readRenderTargetPixels(rt, 0, 0, n, n, buf, f); for (let i = 0; i < buf.length; i += 4) sum += 0.2126 * THREE.DataUtils.fromHalfFloat(buf[i]) + 0.7152 * THREE.DataUtils.fromHalfFloat(buf[i + 1]) + 0.0722 * THREE.DataUtils.fromHalfFloat(buf[i + 2]); }
    rt.dispose();
    const mean = sum / (6 * n * n);
    return Number.isFinite(mean) && mean > 1e-4 ? mean : 8;
  }
  // The sun disc is ~60000x the sky; baked into the map it would swamp every diffuse surface,
  // and the directional sun already carries that light.
  function makeSky(L) {
    const s = new Sky(); s.scale.setScalar(50); const u = s.material.uniforms; u.showSunDisc.value = 0;
    u.turbidity.value = L.ibl.turbidity; u.rayleigh.value = L.ibl.rayleigh; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.fromArray(M.sunDirection(L.sun.az, L.sun.el));
    return s;
  }

  // ---- apply / restore
  const S = { key: null, look: null, hidden: [], savedBg: null, savedBgI: 1, bgTaken: false, myBg: null, savedEnv: null, savedEnvI: 1, myEnv: null, savedShadow: null, shadowOn: false, shadowSize: 0, blobs: new Set() };
  const isMine = (o) => o === rig || o === helpers || o === C.world || o === C.extras;
  function setShadowMap(on, type) {
    if (renderer.shadowMap.enabled === on && (!type || renderer.shadowMap.type === type)) return;
    renderer.shadowMap.enabled = on; if (type) renderer.shadowMap.type = type;
    scene.traverse((o) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) m.needsUpdate = true; });
  }
  function unapply() {
    for (const l of S.hidden) l.visible = true; S.hidden = [];
    rig.removeFromParent();
    if (S.bgTaken && scene.background === S.myBg) { scene.background = S.savedBg; scene.backgroundIntensity = S.savedBgI; }
    S.bgTaken = false;
    if (S.myEnv && scene.environment === S.myEnv) { scene.environment = S.savedEnv; scene.environmentIntensity = S.savedEnvI; }
    S.myBg = S.myEnv = null;
    if (S.savedShadow) { setShadowMap(S.savedShadow.enabled, S.savedShadow.type); S.savedShadow = null; }
    S.shadowSize = 0; syncShadows(); showBlobs();
  }
  function syncShadows() {
    S.shadowOn = S.shadowSize > 0 && renderer.shadowMap.enabled && !!rig.parent;
    sun.castShadow = S.shadowOn; catcher.visible = S.shadowOn;
  }
  function showBlobs() { for (const b of S.blobs) b.visible = true; S.blobs.clear(); }

  function apply() {
    unapply();
    const key = C.backdropKey; S.key = key; const L = lookOf(key); S.look = L;
    if (L) {
      for (const ch of scene.children) if (!isMine(ch)) ch.traverse((o) => { if (o.isLight && o.visible && !o.userData.keepLight) { o.visible = false; S.hidden.push(o); } });
      scene.add(rig);
      const d = new THREE.Vector3().fromArray(M.sunDirection(L.sun.az, L.sun.el));
      sun.position.copy(d).multiplyScalar(30); sun.target.position.set(0, 0, 0);
      const [r, g, b] = M.kelvinToRgb(L.sun.kelvin);
      sun.color.setRGB(r, g, b, THREE.SRGBColorSpace).multiply(new THREE.Color(L.sun.tint)); sun.intensity = L.sun.intensity;
      const useProbe = !!L.probe.sh;
      hemi.color.set(L.sky.sky); hemi.groundColor.set(L.sky.ground); hemi.intensity = L.sky.intensity; hemi.visible = !(useProbe && L.probe.replacesSky);
      rim.color.set(L.rim.color); rim.intensity = L.rim.intensity; rim.visible = L.rim.intensity > 0;
      rim.position.fromArray(M.sunDirection(L.rim.az, L.rim.el)).multiplyScalar(30);
      probe.visible = useProbe; if (useProbe) probe.sh.fromArray(L.probe.sh); probe.intensity = L.probe.intensity;

      const env = envFor(L);
      if (env) { S.savedEnv = scene.environment; S.savedEnvI = scene.environmentIntensity; scene.environment = env; scene.environmentIntensity = L.ibl.intensity * (env.userData.gain ?? 1); S.myEnv = env; }
      if (env && L.ibl.background) {
        S.savedBg = scene.background; S.savedBgI = scene.backgroundIntensity; S.bgTaken = true; S.myBg = env;
        scene.background = env; scene.backgroundIntensity = L.ibl.intensity * (env.userData.gain ?? 1);
      }

      const size = M.shadowSizeFor(L, spec().shadowMap);
      // perf.js owns renderer.shadowMap (tier + phone governor); only without it do we switch it on.
      if (!E.quality && size > 0) { S.savedShadow = { enabled: renderer.shadowMap.enabled, type: renderer.shadowMap.type }; setShadowMap(true, THREE.PCFShadowMap); }
      S.shadowSize = size; syncShadows();
      if (size > 0) {
        if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
        sun.shadow.radius = L.shadows.radius; sun.shadow.bias = L.shadows.bias; sun.shadow.normalBias = L.shadows.normalBias;
        const { hx, hz } = courtOf(key), box = M.fitShadowBox(d.toArray(), hx, hz, 2.4, 30), cam = sun.shadow.camera;
        Object.assign(cam, box); cam.updateProjectionMatrix();
        catcher.scale.set(hx * 2 + 2, 1, hz * 2 + 2); catcher.material.opacity = L.shadows.darkness;
      }
    }
    placeHelpers();
    if (C.TAB === T) C.hud('Lighting · ' + backdropName(), L ? 'Custom light rig' : 'Using the arena\'s built-in lighting');
  }
  function placeHelpers() {
    const L = S.look || baseFor(C.backdropKey);
    const d = new THREE.Vector3().fromArray(M.sunDirection(L.sun.az, L.sun.el));
    const from = d.clone().multiplyScalar(4.2).add(new THREE.Vector3(0, 0.6, 0));
    sunBall.position.copy(from); arrow.position.copy(from); arrow.setDirection(d.clone().negate()); arrow.setLength(2.6, 0.45, 0.22);
    probeBall.visible = probeRing.visible = !!S.look;
  }

  // Real shadows: athletes cast (up to the tier's caster count) and their blob shadows step aside.
  E.onFrame(() => {
    if ((S.shadowSize > 0 && renderer.shadowMap.enabled && !!rig.parent) !== S.shadowOn) syncShadows();
    if (!S.shadowOn) { if (S.blobs.size) showBlobs(); return; }
    const max = spec().casters ?? 16;
    C.actors.forEach((a, i) => {
      const cast = i < max;
      if (a._lightCast !== cast) { a.root.traverse((o) => { if (o.isMesh && o.material?.side !== THREE.BackSide) o.castShadow = cast; }); a._lightCast = cast; }
      if (a.shadow && cast && a.shadow.visible) { a.shadow.visible = false; S.blobs.add(a.shadow); }
    });
  });
  E.onBackdrop(() => { apply(); if (C.TAB === T) { C.renderLib(); C.renderSide(); } });
  E.quality?.onChange?.(() => { apply(); if (C.TAB === T) C.renderSide(); });
  E.onTab((t) => { helpers.visible = t === T; });

  // ---- data edits
  function customise(preset) {
    const key = C.backdropKey, D = C.D;
    D.looks = D.looks || {}; D.looks[key] = D.looks[key] || {};
    const base = baseFor(key), cur = rawLook(key) || base;
    D.looks[key].lighting = preset ? M.applyPreset(cur, preset, base) : M.sanitize(cur, base);
    C.changed('looks'); apply(); C.renderLib(); C.renderSide();
  }
  function resetToArena() {
    const key = C.backdropKey, D = C.D;
    if (D.looks?.[key]) { delete D.looks[key].lighting; if (!Object.keys(D.looks[key]).length) delete D.looks[key]; }
    C.changed('looks'); apply(); C.renderLib(); C.renderSide(); C.toast('Back to the arena\'s built-in lighting');
  }
  let baking = false;
  async function bakeProbe() {
    if (baking || !S.look) return; baking = true; C.renderSide();
    const key = C.backdropKey;
    let rt = null;
    try {
      const make = (type) => new THREE.WebGLCubeRenderTarget(32, { type, generateMipmaps: false });
      const capture = async (type) => {
        rt?.dispose(); rt = make(type);
        const cc = new THREE.CubeCamera(0.05, 200, rt); cc.position.set(0, PROBE_Y, 0);
        const vis = [C.world.visible, C.extras.visible, helpers.visible, probe.visible];
        C.world.visible = C.extras.visible = helpers.visible = probe.visible = false; // the probe sees the venue, not the test props or itself
        try { cc.update(renderer, scene); } finally { [C.world.visible, C.extras.visible, helpers.visible, probe.visible] = vis; }
        return LightProbeGenerator.fromCubeRenderTarget(renderer, rt);
      };
      // Half float keeps bright floodlit surfaces above 1; some phones can't read it back.
      const lp = await capture(THREE.HalfFloatType).catch(() => capture(THREE.UnsignedByteType));
      const sh = lp.sh.toArray().map((v) => +v.toFixed(4));
      if (!sh.every(Number.isFinite)) throw new Error('probe came back empty');
      if (C.backdropKey !== key || !rawLook(key)) return;
      rawLook(key).probe = { ...(rawLook(key).probe || {}), sh };
      C.changed('looks'); apply(); C.toast('Light probe baked: 27 numbers saved in the look');
    } catch (e) { console.warn('probe bake', e); C.toast('Could not bake the probe: ' + e.message); }
    finally { rt?.dispose(); baking = false; if (C.TAB === T) { C.renderLib(); C.renderSide(); } }
  }
  function clearProbe() { const L = rawLook(C.backdropKey); if (!L?.probe) return; L.probe.sh = null; C.changed('looks'); apply(); C.renderLib(); C.renderSide(); }

  // ---- the tab
  E.css(`
    .lgt-swatch{display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;margin-right:6px}
    .lgt-st{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .lgt-tier{font:500 11px var(--font-mono, monospace);color:var(--ink-muted)}
  `);
  const F = C.F;
  const P = (k) => `looks.${C.backdropKey}.lighting.${k}`;
  const backdropName = () => arenaOf(C.backdropKey)?.name || 'Plain void';
  const SECS = [['sun', 'Sun'], ['sky', 'Sky light'], ['rim', 'Rim light'], ['ibl', 'Image-based lighting'], ['shadows', 'Shadows'], ['probe', 'Light probe']];
  const status = (L, k) => {
    if (!L) return k === 'sun' || k === 'sky' ? 'arena' : '–';
    if (k === 'sun') return `${Math.round(L.sun.kelvin)} K`;
    if (k === 'sky') return L.probe.sh && L.probe.replacesSky ? 'probe' : L.sky.intensity.toFixed(2);
    if (k === 'rim') return L.rim.intensity > 0 ? L.rim.intensity.toFixed(2) : 'off';
    if (k === 'ibl') return L.ibl.mode;
    if (k === 'shadows') { const s = M.shadowSizeFor(L, spec().shadowMap); return s ? String(s) : L.shadows.on ? 'blob' : 'off'; }
    return L.probe.sh ? 'baked' : 'none';
  };
  let pick = 'sun';

  const T = E.tab({
    id: 'lighting', name: 'Lighting', transport: false,
    enter() { C.setBackdrop(C.store.get('bd.lighting', C.D.arena)); this.rebuild(true); },
    rebuild(reframe) {
      C.actors.slice().forEach((a) => C.dropActor(a)); C.world.clear();
      C.$('vtools').innerHTML = C.backdropSelect(C.backdropKey);
      const sq = C.D.squads;
      const kit = (t) => ({ jersey: t?.color, shorts: t?.alt, skin: 0.45 });
      this.guys = [C.addActor(kit(sq[0])), C.addActor(kit(sq[1] || sq[0]))];
      this.guys[0].place(-0.85, 0, 18); this.guys[1].place(0.85, 0, -18);
      const mats = [
        new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.04 }),
        new THREE.MeshStandardMaterial({ color: 0xf2f2f2, metalness: 0, roughness: 1 }),
        new THREE.MeshPhysicalMaterial({ color: 0xc58c6a, roughness: 0.55, sheen: 0.4, sheenColor: 0xff9a7a, sheenRoughness: 0.6 }),
      ];
      const geo = new THREE.SphereGeometry(0.17, 40, 24);
      mats.forEach((m, i) => { const s = new THREE.Mesh(geo, m); s.position.set((i - 1) * 0.5, 0.17, 0.9); s.castShadow = true; s.name = ['Chrome', 'Rough white', 'Skin'][i]; C.world.add(s); });
      C.hud('Lighting · ' + backdropName(), S.look ? 'Custom light rig' : 'Using the arena\'s built-in lighting');
      placeHelpers();
      if (reframe) { const k = C.isPhone() ? 1.15 : 1; C.frame([0, 0.85, 0.3], [2 * k, 1.6 + 0.3 * k, 5.4 * k]); }
    },
    update() { const t = performance.now() / 1000; for (const g of this.guys || []) g.pose([{ clip: 'Idle_Loop', time: t % C.DUR('Idle_Loop'), w: 1 }]); },
    libHead() { return `<div class="grp"><span>Lights · ${C.esc(backdropName())}</span></div>`; },
    list() {
      const L = S.look;
      return SECS.map(([k, n]) => `<button class="it ${k === pick ? 'on' : ''}" data-lsec="${k}"><span class="dot" style="${L ? 'background:var(--ink-muted)' : ''}"></span><span style="flex:1">${n}</span><span class="pill">${C.esc(status(L, k))}</span></button>`).join('');
    },
    side() {
      const L = S.look, key = C.backdropKey, tier = tierName(), cap = spec().shadowMap;
      const presets = `<div class="chips">${Object.entries(M.PRESETS).map(([k, p]) => `<button data-lpre="${k}">${p.name}</button>`).join('')}</div>`;
      if (!L) {
        return `<div class="sec"><h3>${C.esc(backdropName())}</h3><p class="mute">Using the arena's built-in lighting.</p>
          <div class="row"><button class="pri" id="lgCust">Customise lighting</button></div>
          <p class="small mute">Starts from the arena's own sky light and sun, so nothing jumps. Saved per backdrop in <code>looks.${C.esc(key)}.lighting</code>; the arena keeps its tone mapping.</p></div>
          <div class="sec"><h3>Start from a preset</h3>${presets}</div>`;
      }
      const [r, g, b] = M.kelvinToRgb(L.sun.kelvin), sw = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
      const sizeOpts = M.SHADOW_SIZES.map((s) => [s, s > cap ? `${s} (above ${tier} tier: ${cap || 'none'})` : String(s)]);
      const shadowNote = cap ? `${tier} tier: up to ${cap} px, ${spec().casters ?? '?'} casters${C.renderer.shadowMap.enabled ? '' : ' (paused by the frame-time governor)'}` : `${tier} tier: no shadow maps, athletes keep blob shadows`;
      return `<div class="sec" data-k="lg-top"><h3>${C.esc(backdropName())} <button class="sm ghost" id="lgReset">Reset to arena lighting</button></h3><p class="small mute">Custom light rig: the arena's own lights are switched off while this is here.</p>${presets}</div>
        <div class="sec" data-lsec="sun"><h3>Sun</h3>${F.num('Azimuth (°)', P('sun.az'), 0, 360, 1)}${F.num('Elevation (°)', P('sun.el'), 1, 89, 0.5)}${F.num('Intensity', P('sun.intensity'), 0, 10, 0.05)}${F.num('Temperature (K)', P('sun.kelvin'), 1000, 15000, 50)}
          <p class="small mute"><span class="lgt-swatch" style="background:${sw}"></span>${Math.round(L.sun.kelvin)} K · 2000 candle, 3000 golden hour, 5500 noon, 6500 overcast, 9000+ shade</p>${F.color('Tint', P('sun.tint'))}</div>
        <div class="sec" data-lsec="sky"><h3>Sky light</h3>${F.color('Sky', P('sky.sky'))}${F.color('Ground bounce', P('sky.ground'))}${F.num('Intensity', P('sky.intensity'), 0, 5, 0.05)}${L.probe.sh && L.probe.replacesSky ? '<p class="small mute">Off: the baked light probe replaces it.</p>' : ''}</div>
        <div class="sec" data-lsec="rim"><h3>Rim light</h3>${F.num('Intensity', P('rim.intensity'), 0, 5, 0.05)}${F.color('Colour', P('rim.color'))}${F.num('Azimuth (°)', P('rim.az'), 0, 360, 1)}${F.num('Elevation (°)', P('rim.el'), 1, 89, 0.5)}<p class="small mute">A back light that separates raiders from the crowd. No shadow, nearly free.</p></div>
        <div class="sec" data-lsec="ibl"><h3>Image-based lighting</h3>${F.sel('Environment', P('ibl.mode'), Object.entries(M.IBL_MODES))}${L.ibl.mode !== 'none' ? F.num('Intensity', P('ibl.intensity'), 0, 3, 0.05) + F.check('Show as background', P('ibl.background')) : ''}
          ${L.ibl.mode === 'sky' ? F.num('Haze (turbidity)', P('ibl.turbidity'), 0.5, 20, 0.5) + F.num('Blue scatter (rayleigh)', P('ibl.rayleigh'), 0, 4, 0.05) + '<p class="small mute">The sky follows the sun.</p>' : ''}
          <p class="small mute">Reflections and soft fill on realistic materials. Baked once into a small map; cheap on every tier.</p></div>
        <div class="sec" data-lsec="shadows"><h3>Shadows</h3>${F.check('Sun casts shadows', P('shadows.on'))}${L.shadows.on ? F.sel('Map size', P('shadows.size'), sizeOpts) + F.num('Softness', P('shadows.radius'), 0, 10, 0.25) + F.num('Darkness', P('shadows.darkness'), 0, 1, 0.01) + F.num('Bias', P('shadows.bias'), -0.01, 0.01, 0.0001) + F.num('Normal bias', P('shadows.normalBias'), 0, 0.2, 0.005) : ''}
          <p class="lgt-tier">${C.esc(shadowNote)}</p><p class="small mute">The shadow camera is fitted to the court and lobby.</p></div>
        <div class="sec" data-lsec="probe"><h3>Light probe</h3><div class="row"><button class="${L.probe.sh ? '' : 'pri'}" id="lgBake" ${baking ? 'disabled' : ''}>${baking ? 'Baking…' : L.probe.sh ? 'Re-bake light probe' : 'Bake light probe'}</button>${L.probe.sh ? '<button class="sm ghost" id="lgClr">Clear</button>' : ''}</div>
          ${L.probe.sh ? F.num('Intensity', P('probe.intensity'), 0, 3, 0.05) + F.check('Replaces the sky light', P('probe.replacesSky')) + `<p class="small mute">Baked: 27 numbers (3rd-order spherical harmonics) at the court centre, ${PROBE_Y} m up.</p>` : '<p class="small mute">Captures the venue around the court centre into 27 numbers. The game lights athletes with them for almost nothing on phones, no baking at runtime.</p>'}</div>`;
    },
    afterSide() {
      const Sd = C.$('side');
      Sd.querySelector('#lgCust')?.addEventListener('click', () => customise());
      Sd.querySelector('#lgReset')?.addEventListener('click', resetToArena);
      Sd.querySelector('#lgBake')?.addEventListener('click', bakeProbe);
      Sd.querySelector('#lgClr')?.addEventListener('click', clearProbe);
      Sd.querySelectorAll('[data-lpre]').forEach((b) => b.addEventListener('click', () => customise(b.dataset.lpre)));
    },
    onChange(path) {
      const key = C.backdropKey; if (!path.startsWith(`looks.${key}.lighting.`)) return;
      C.D.looks[key].lighting = M.sanitize(rawLook(key), baseFor(key));
      clearTimeout(this.h); this.h = setTimeout(() => { apply(); C.renderLib(); }, 60);
      if (/\.(mode|on|replacesSky)$/.test(path)) setTimeout(() => C.renderSide(), 0);
      if (path.endsWith('.kelvin')) { const sw = C.$('side').querySelector('.lgt-swatch'); if (sw) { const [r, g, b] = M.kelvinToRgb(+rawLook(key).sun.kelvin); sw.style.background = `rgb(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0})`; } }
    },
    exit() { helpers.visible = false; },
  });
  C.$('list').addEventListener('click', (e) => {
    if (C.TAB !== T) return; const b = e.target.closest('[data-lsec]'); if (!b) return;
    pick = b.dataset.lsec; C.renderLib();
    const sec = C.$('side').querySelector(`.sec[data-lsec="${pick}"]`); if (sec) { sec.classList.remove('closed'); sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  });

  // The game and other modules read the live rig through this.
  E.lighting = { apply, look: () => S.look, rig, sun, probe };
  apply();
}
