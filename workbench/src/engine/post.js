// Post Process Volume (UE5 style): one look per backdrop in D.looks[key].post.
// Without a saved look nothing changes from the plain renderer path set up by setBackdrop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputShader } from 'three/addons/shaders/OutputShader.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { TONES, AA, PRESETS, normalizePost, basePost, planPasses, policyOf, bakeLut, lutToStrip, toCube } from './post_lib.js';

const TONE = { none: THREE.LinearToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, reinhard: THREE.ReinhardToneMapping, cineon: THREE.CineonToneMapping };
const toneName = (m) => Object.keys(TONE).find((k) => TONE[k] === m && k !== 'none') || 'none';
// Shader codes for the "before" side of the compare wipe.
const BEFORE = new Map([[THREE.NoToneMapping, 0], [THREE.LinearToneMapping, 1], [THREE.ReinhardToneMapping, 2], [THREE.CineonToneMapping, 3], [THREE.ACESFilmicToneMapping, 4], [THREE.AgXToneMapping, 5], [THREE.NeutralToneMapping, 6]]);
const LUT_N = 32;
const PASS_LABEL = { render: 'Render', ssr: 'SSR', ao: 'GTAO', bloom: 'Bloom', grade: 'Grade + output', fxaa: 'FXAA', smaa: 'SMAA' };

// The one combined full-screen pass: OutputPass's tone map + sRGB, then LUT, vignette and grain.
// Extending OutputPass keeps its tone-mapping/colour-space defines in step with the renderer.
const GRADE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse; uniform sampler2D tBefore; uniform sampler2D tLut;
uniform float lutOn, lutSize, vignette, grain, time, wipe, beforeTone, beforeExposure, aspect;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
varying vec2 vUv;
vec3 lut(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  float n = lutSize, b = c.b * (n - 1.0), b0 = floor(b), b1 = min(b0 + 1.0, n - 1.0);
  vec2 uv = vec2((c.r * (n - 1.0) + 0.5) / (n * n), (c.g * (n - 1.0) + 0.5) / n);
  return mix(texture2D(tLut, uv + vec2(b0 / n, 0.0)).rgb, texture2D(tLut, uv + vec2(b1 / n, 0.0)).rgb, b - b0);
}
vec3 toneBefore(vec3 c) {
  if (beforeTone < 0.5) return c;
  c *= beforeExposure / toneMappingExposure;
  if (beforeTone < 1.5) return LinearToneMapping(c);
  if (beforeTone < 2.5) return ReinhardToneMapping(c);
  if (beforeTone < 3.5) return CineonToneMapping(c);
  if (beforeTone < 4.5) return ACESFilmicToneMapping(c);
  if (beforeTone < 5.5) return AgXToneMapping(c);
  return NeutralToneMapping(c);
}
void main() {
  bool before = vUv.x < wipe;
  vec3 c;
  if (before) c = toneBefore(texture2D(tBefore, vUv).rgb);
  else {
    c = texture2D(tDiffuse, vUv).rgb;
    #ifdef LINEAR_TONE_MAPPING
      c = LinearToneMapping(c);
    #elif defined( REINHARD_TONE_MAPPING )
      c = ReinhardToneMapping(c);
    #elif defined( CINEON_TONE_MAPPING )
      c = CineonToneMapping(c);
    #elif defined( ACES_FILMIC_TONE_MAPPING )
      c = ACESFilmicToneMapping(c);
    #elif defined( AGX_TONE_MAPPING )
      c = AgXToneMapping(c);
    #elif defined( NEUTRAL_TONE_MAPPING )
      c = NeutralToneMapping(c);
    #endif
  }
  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
  #endif
  if (!before) {
    if (lutOn > 0.5) c = lut(c);
    vec2 q = (vUv - 0.5) * vec2(aspect, 1.0) / max(aspect, 1.0);
    c *= 1.0 - vignette * smoothstep(0.25, 0.75, length(q) * 1.414);
    if (grain > 0.0) {
      float n = fract(sin(dot(gl_FragCoord.xy + fract(time) * 97.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += n * grain * 0.18 * (1.0 - abs(y * 2.0 - 1.0) * 0.6);
    }
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

class GradePass extends OutputPass {
  constructor(lutTex) {
    super();
    this.material.dispose();
    this.uniforms = {
      ...THREE.UniformsUtils.clone(OutputShader.uniforms),
      tBefore: { value: null }, tLut: { value: lutTex }, lutOn: { value: 0 }, lutSize: { value: LUT_N }, vignette: { value: 0 }, grain: { value: 0 },
      time: { value: 0 }, wipe: { value: -1 }, beforeTone: { value: 0 }, beforeExposure: { value: 1 }, aspect: { value: 1 },
    };
    this.material = new THREE.RawShaderMaterial({ name: 'GradeShader', uniforms: this.uniforms, vertexShader: OutputShader.vertexShader, fragmentShader: GRADE_FRAG });
    this._fsQuad.material = this.material;
  }
  setSize(w, h) { this.uniforms.aspect.value = w / Math.max(1, h); }
}

// Copies the plain scene render aside so the compare wipe can show it untouched.
class SnapshotPass extends Pass {
  constructor() {
    super(); this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.mat = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms), vertexShader: CopyShader.vertexShader, fragmentShader: CopyShader.fragmentShader });
    this.quad = new FullScreenQuad(this.mat);
  }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(renderer, writeBuffer, readBuffer) { this.mat.uniforms.tDiffuse.value = readBuffer.texture; renderer.setRenderTarget(this.rt); this.quad.render(renderer); }
  dispose() { this.rt.dispose(); this.mat.dispose(); this.quad.dispose(); }
}

export function install(E) {
  const ctx = E.ctx, { renderer, scene, camera, $, esc } = ctx;
  const S = { composer: null, sig: '', p: {}, savedExp: null, baseTone: renderer.toneMapping, compare: false, wipe: 0.5, lutKey: '', plan: null, w: 0, h: 0, actors: [], props: [] };
  const lutTex = new THREE.DataTexture(new Uint8Array(LUT_N * LUT_N * LUT_N * 4), LUT_N * LUT_N, LUT_N, THREE.RGBAFormat);
  lutTex.magFilter = lutTex.minFilter = THREE.LinearFilter; lutTex.generateMipmaps = false; lutTex.colorSpace = THREE.NoColorSpace;
  const v2 = new THREE.Vector2();

  E.css(`
.pp-off{opacity:.45;pointer-events:none}
.pp-tier{font:500 10.5px var(--font-ui);color:var(--ink-faint);text-transform:none;letter-spacing:0;margin-left:6px}
.pp-vig{position:absolute;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0) 40%,rgba(0,0,0,.9) 100%);z-index:1}
.pp-wipe{position:absolute;top:0;width:28px;margin-left:-14px;cursor:ew-resize;touch-action:none;z-index:2;display:none}
.pp-wipe::before{content:'';position:absolute;left:13px;top:0;bottom:0;width:2px;background:rgba(255,255,255,.8)}
.pp-wipe span{position:absolute;bottom:calc(var(--trh,44px) + 10px);font:500 11px var(--font-ui);background:rgba(15,17,21,.75);color:var(--ink);padding:2px 7px;border-radius:999px;white-space:nowrap}
.pp-wipe .b{right:20px}.pp-wipe .a{left:20px}
.pp-pipe{font:400 11px var(--font-mono);color:var(--ink-muted)}
.pp-ch{display:grid;grid-template-columns:auto 1fr 1fr 1fr;gap:2px 6px;align-items:center;font-size:11px;color:var(--ink-muted)}
.pp-ch input{width:100%;min-width:0;font:400 11px var(--font-mono)}
`);
  const canvas = renderer.domElement;
  const vig = document.createElement('div'); vig.className = 'pp-vig'; canvas.after(vig);
  const wipeEl = document.createElement('div'); wipeEl.className = 'pp-wipe'; wipeEl.innerHTML = '<span class="b">Before</span><span class="a">After</span>'; vig.after(wipeEl);
  const fitOverlays = () => {
    const r = canvas.getBoundingClientRect(), v = ctx.view.getBoundingClientRect();
    Object.assign(vig.style, { left: r.left - v.left + 'px', top: r.top - v.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    Object.assign(wipeEl.style, { left: r.left - v.left + S.wipe * r.width + 'px', top: r.top - v.top + 'px', height: r.height + 'px' });
  };
  new ResizeObserver(fitOverlays).observe(canvas);
  wipeEl.addEventListener('pointerdown', (e) => { wipeEl.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); });
  wipeEl.addEventListener('pointermove', (e) => {
    if (!wipeEl.hasPointerCapture(e.pointerId)) return;
    const r = canvas.getBoundingClientRect(); S.wipe = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)); fitOverlays();
  });

  const tier = () => E.quality?.tier ?? 'high';
  const key = () => ctx.backdropKey || 'studio';
  const raw = (k = key()) => ctx.D.looks?.[k]?.post;
  const onTab = () => ctx.TAB?.id === 'post';

  function teardown() {
    if (!S.composer) return;
    for (const p of S.composer.passes) p.dispose?.();
    S.composer.dispose(); S.composer = null; S.sig = ''; S.p = {};
    if (E.renderOverride === render) E.renderOverride = null;
  }
  function render(dt) { S.composer.render(dt); }

  function build(plan, compare) {
    teardown();
    renderer.getDrawingBufferSize(v2); const w = Math.max(1, v2.x), h = Math.max(1, v2.y);
    const c = new EffectComposer(renderer); c.setPixelRatio(1); c.setSize(w, h);
    const P = {};
    for (const id of plan.passes) {
      let pass;
      if (id === 'render') pass = new RenderPass(scene, camera);
      else if (id === 'ssr') pass = new SSRPass({ renderer, scene, camera, width: w, height: h, selects: null });
      else if (id === 'ao') pass = new GTAOPass(scene, camera, w, h);
      else if (id === 'bloom') {
        // Half the composer size on top of the pass's own halving: bloom is soft, pixels are not.
        pass = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.6, 0.4, 0.85);
        const set = pass.setSize.bind(pass); pass.setSize = (a, b) => set(Math.max(1, a / 2), Math.max(1, b / 2));
      } else if (id === 'grade') pass = new GradePass(lutTex);
      else if (id === 'fxaa') pass = new FXAAPass();
      else if (id === 'smaa') pass = new SMAAPass();
      P[id] = pass; c.addPass(pass);
      if (compare && (id === 'render' || id === 'ssr')) { P.snap = new SnapshotPass(); c.addPass(P.snap); }
    }
    S.composer = c; S.p = P; S.w = w; S.h = h;
    E.renderOverride = render;
  }

  function refreshLut(grade) {
    const k = JSON.stringify(grade); if (k === S.lutKey) return; S.lutKey = k;
    lutTex.image.data.set(lutToStrip(bakeLut(grade, LUT_N), LUT_N)); lutTex.needsUpdate = true;
  }

  function apply() {
    const saved = raw(), t = tier(), pol = policyOf(t);
    const compare = S.compare && onTab() && !!saved;
    // Low tier has no composer to wipe with, so Compare flips the whole frame (A/B).
    const post = saved && !(compare && !pol.composer) ? normalizePost(saved) : null;
    if (post) {
      if (S.savedExp == null) S.savedExp = renderer.toneMappingExposure;
      renderer.toneMapping = TONE[post.tone]; renderer.toneMappingExposure = post.exposure;
    } else {
      renderer.toneMapping = S.baseTone;
      if (S.savedExp != null) { renderer.toneMappingExposure = S.savedExp; S.savedExp = null; }
    }
    const wipe = compare && pol.composer;
    const plan = planPasses(post, t, { compare: wipe }); S.plan = plan;
    vig.style.opacity = plan.cssVignette;
    wipeEl.style.display = wipe ? 'block' : 'none'; if (wipe) fitOverlays();
    if (!plan.composer) { teardown(); return; }
    const sig = plan.passes.join('>') + (wipe ? '+cmp' : '');
    if (sig !== S.sig) { build(plan, wipe); S.sig = sig; }
    const P = S.p;
    if (P.bloom) Object.assign(P.bloom, { threshold: post.bloom.threshold, strength: post.bloom.strength, radius: post.bloom.radius });
    if (P.ao) { P.ao.blendIntensity = post.ao.intensity; P.ao.updateGtaoMaterial({ radius: post.ao.radius }); }
    if (P.ssr) Object.assign(P.ssr, { maxDistance: post.ssr.maxDistance, thickness: post.ssr.thickness, opacity: post.ssr.opacity });
    if (plan.lut) refreshLut(post.grade);
    const u = P.grade.uniforms;
    u.lutOn.value = plan.lut ? 1 : 0; u.vignette.value = post.vignette; u.grain.value = pol.grain ? post.grain : 0;
    u.wipe.value = wipe ? S.wipe : -1; u.tBefore.value = P.snap ? P.snap.rt.texture : null;
    u.beforeTone.value = BEFORE.get(S.baseTone) ?? 4; u.beforeExposure.value = S.savedExp ?? renderer.toneMappingExposure;
  }

  E.onBeforeRender(() => {
    if (!S.composer) return;
    renderer.getDrawingBufferSize(v2);
    if (v2.x !== S.w || v2.y !== S.h) { S.w = v2.x; S.h = v2.y; S.composer.setSize(Math.max(1, S.w), Math.max(1, S.h)); }
    const u = S.p.grade.uniforms; u.time.value = performance.now() / 1000;
    if (u.wipe.value >= 0) u.wipe.value = S.wipe;
  });
  E.onBackdrop(() => {
    // setBackdrop just chose the backdrop's own tone mapping: that is "today's look".
    if (S.savedExp != null) { renderer.toneMappingExposure = S.savedExp; S.savedExp = null; }
    S.baseTone = renderer.toneMapping;
    apply();
  });
  E.onTab((t) => { if (t.id !== 'post' && S.compare) { S.compare = false; } apply(); });
  E.quality?.onChange?.(() => { apply(); if (onTab()) { ctx.renderSide(); hudLine(); } });

  // ----------------------------------------------------------------- the tab
  const backdrops = () => [['studio', 'Plain void'], ...Object.entries(ctx.D.arenas).map(([k, a]) => [k, a.name])];
  const bdName = (k) => backdrops().find(([x]) => x === k)?.[1] || k;
  function setLook(post) {
    const D = ctx.D, k = key();
    if (!D.looks || typeof D.looks !== 'object') D.looks = {};
    if (post) { D.looks[k] = { ...(D.looks[k] || {}), post }; } else if (D.looks[k]) { delete D.looks[k].post; if (!Object.keys(D.looks[k]).length) delete D.looks[k]; }
    ctx.changed(); apply(); ctx.renderLib(); ctx.renderSide(); hudLine(); vtools();
  }
  const pipeText = () => {
    const p = S.plan; if (!raw()) return 'Default look: plain render, no composer.';
    if (!p || !p.composer) return `${S.compare && !policyOf(tier()).composer ? 'Showing the original (A/B). ' : ''}Renderer only: tone map + exposure${p?.cssVignette ? ' + CSS vignette' : ''}.`;
    return p.passes.map((x) => PASS_LABEL[x]).join(' → ');
  };
  function hudLine() {
    if (!onTab()) return;
    ctx.hud('Post process · ' + bdName(key()), (raw() ? 'Customised' : 'Default look') + ' · ' + tier() + ' tier');
    const el = document.getElementById('ppPipe'); if (el) el.textContent = pipeText();
  }
  function vtools() {
    if (!onTab()) return;
    const on = !!raw(), low = !policyOf(tier()).composer;
    $('vtools').innerHTML = ctx.backdropSelect(key()) +
      `<button id="ppCmp" class="${S.compare && on ? 'on' : ''}" ${on ? '' : 'disabled'} title="${low ? 'A/B: flip between the original and this look' : 'Wipe: original on the left, this look on the right'}">${low ? 'A/B' : 'Compare'}</button>`;
    $('vtools').querySelector('#ppCmp').onclick = () => { S.compare = !S.compare; apply(); vtools(); hudLine(); };
  }

  const gate = (html, ok) => (ok ? html : `<div class="pp-off">${html.replace(/<(input|select|button)/g, '<$1 disabled')}</div>`);
  const tierNote = (ok, text = 'High tier only') => (ok ? '' : `<span class="pp-tier">${text}</span>`);
  function channels(label, b, min, max, step) {
    return `<div class="pp-ch"><span>${label}</span>${[0, 1, 2].map((i) => `<input type="number" data-b="${b}.${i}" data-t="n" min="${min}" max="${max}" step="${step}" value="${ctx.getP(ctx.D, b + '.' + i)}" aria-label="${label} ${'RGB'[i]}">`).join('')}</div>`;
  }

  function addScene() {
    const { D, DATA } = ctx;
    const T0 = D.squads[0], T1 = D.squads[1];
    const build = (n) => DATA.BUILDS?.[n]?.s || [1, 1];
    const r = ctx.addActor({ jersey: T0.color, shorts: T0.alt, skin: 0.55 }, build('tall')); r.place(-1.3, 0.2, 90);
    const ds = [[1.1, -1.1], [1.5, 0.2], [1.1, 1.5]].map(([x, z], i) => { const d = ctx.addActor({ jersey: T1.color, shorts: T1.alt, skin: 0.4 + i * 0.08 }, build('cover')); d.place(x, z, -90); return d; });
    S.actors = [r, ...ds];
    // A bright emissive ring and LED bar: well above 1.0 in linear light so bloom has something to catch.
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.05, 16, 64), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff7a1a, emissiveIntensity: 6 }));
    ring.position.set(0, 1.5, -2.4); g.add(ring);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.05, 12), new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.5, metalness: 0.6 }));
    pole.position.set(0, 0.525, -2.4); g.add(pole);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 0.06), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x4fb3ff, emissiveIntensity: 4 }));
    bar.position.set(0, 2.45, -2.6); g.add(bar);
    ctx.world.add(g); S.props = [ring];
  }

  E.tab({
    id: 'post', name: 'Post process', transport: false,
    enter() { ctx.setBackdrop(ctx.store.get('bd.post', 'studio')); this.rebuild(true); },
    rebuild(reframe) {
      S.actors.forEach((a) => ctx.dropActor(a)); S.actors = []; ctx.world.clear();
      addScene(); vtools(); apply(); hudLine();
      ctx.renderLib(); if (!reframe) ctx.renderSide();
      if (reframe) { const k = ctx.isPhone() ? 1.6 : 1; ctx.frame([0.1, 1.05, 0], [0.9 * k, 1.75 * k, 6.2 * k]); }
    },
    update() {
      const t = performance.now() / 1000, dur = ctx.DUR('Idle_Loop');
      S.actors.forEach((a, i) => a.pose([{ clip: 'Idle_Loop', time: (t + i * 0.37) % dur, w: 1 }]));
      for (const p of S.props) p.rotation.y = t * 0.6;
    },
    libHead() { return '<div class="grp">Backdrops</div>'; },
    list() {
      const L = ctx.D.looks || {};
      return backdrops().map(([k, n]) => `<button class="it ${k === key() ? 'on' : ''}" data-pp="${esc(k)}"><span class="dot" style="${L[k]?.post ? 'background:var(--jeet)' : ''}"></span><span>${esc(n)}<small>${L[k]?.post ? 'Customised look' : 'Default look'}</small></span></button>`).join('');
    },
    side() {
      const t = tier(), pol = policyOf(t), saved = raw(), k = key();
      const presets = `<div class="chips">${Object.entries(PRESETS).map(([id, p]) => `<button data-preset="${id}" title="${esc(p.note)}">${esc(p.name)}</button>`).join('')}</div>`;
      const head = `<div class="sec"><h3>Post process volume</h3><p class="small mute">One look per backdrop: <b>${esc(bdName(k))}</b>. Quality tier: <b>${t}</b>.</p>`;
      if (!saved) {
        return head + `<p class="small mute">This backdrop renders with its default look (${toneName(S.baseTone) === 'aces' ? 'ACES Filmic' : 'no tone mapping'}, no post passes). Customise to tune tone, grade, bloom and more. Nothing changes until you do.</p>
          <div class="row"><button class="pri" id="ppCust">Customise</button></div></div>
          <div class="sec"><h3>Start from a preset</h3>${presets}<p class="small mute">Broadcast for TV raids, Anime for toon arenas, Cinematic for replays and do-or-die moments.</p></div>`;
      }
      const b = `looks.${k}.post`;
      normalizeInPlace(k);
      return head + `<p class="pp-pipe" id="ppPipe">${esc(pipeText())}</p><div class="row"><button class="sm ghost" id="ppReset">Back to default look</button></div></div>
        <div class="sec"><h3>Presets</h3>${presets}</div>
        <div class="sec"><h3>Exposure and tone</h3>${ctx.F.sel('Tone mapping', b + '.tone', TONES)}${ctx.F.num('Exposure', b + '.exposure', 0.2, 4, 0.01)}<p class="small mute">Cheap: applied on every tier.</p></div>
        <div class="sec"><h3>Colour grading ${tierNote(pol.grade, 'Mid tier and up')}</h3>${gate(`${ctx.F.num('Temperature', b + '.grade.temperature', -1, 1, 0.01)}${ctx.F.num('Tint', b + '.grade.tint', -1, 1, 0.01)}${ctx.F.num('Contrast', b + '.grade.contrast', 0.5, 1.6, 0.01)}${ctx.F.num('Saturation', b + '.grade.saturation', 0, 2, 0.01)}${ctx.F.num('Vibrance', b + '.grade.vibrance', -1, 1, 0.01)}
          <p class="small mute" style="margin:8px 0 4px">Lift · gamma · gain (R G B)</p>${channels('Lift', b + '.grade.lift', -0.3, 0.3, 0.01)}${channels('Gamma', b + '.grade.gamma', 0.4, 2.5, 0.01)}${channels('Gain', b + '.grade.gain', 0.4, 2, 0.01)}`, pol.grade)}
          <div class="row" style="margin-top:8px"><button class="sm" id="ppCube">Export .cube</button><button class="sm" id="ppCubeCopy">Copy .cube</button></div><p class="small mute">The grade as a ${LUT_N}³ LUT for the game (applied after tone mapping, sRGB).</p></div>
        <div class="sec"><h3>Lens</h3>${ctx.F.num('Vignette', b + '.vignette', 0, 1, 0.01)}${gate(ctx.F.num('Film grain', b + '.grain', 0, 1, 0.01), pol.grain)}${pol.grain ? '' : '<p class="small mute">Low tier: vignette is a free CSS layer; grain needs mid tier.</p>'}</div>
        <div class="sec"><h3>Bloom ${tierNote(pol.bloom)}</h3>${gate(`${ctx.F.check('Bloom', b + '.bloom.on')}${ctx.F.num('Threshold', b + '.bloom.threshold', 0, 2, 0.01)}${ctx.F.num('Strength', b + '.bloom.strength', 0, 3, 0.01)}${ctx.F.num('Radius', b + '.bloom.radius', 0, 1, 0.01)}`, pol.bloom)}</div>
        <div class="sec"><h3>Ambient occlusion ${tierNote(pol.ao)}</h3>${gate(`${ctx.F.check('GTAO', b + '.ao.on')}${ctx.F.num('Intensity', b + '.ao.intensity', 0, 1, 0.01)}${ctx.F.num('Radius', b + '.ao.radius', 0.05, 1, 0.01)}`, pol.ao)}</div>
        <div class="sec"><h3>Anti-aliasing</h3>${gate(ctx.F.sel('Method', b + '.aa', AA), pol.aa.length > 1)}<p class="small mute">${pol.aa.length > 1 ? (pol.aa.includes('smaa') ? 'Used when post passes are on (the composer bypasses MSAA).' : 'Mid tier: FXAA only; SMAA is high tier only.') : 'Low tier: no composer, the renderer keeps its own AA.'}</p></div>
        <div class="sec" data-closed="1"><h3>Screen-space reflections ${tierNote(pol.ssr)}</h3>${gate(`<p class="small mute">Experimental. High tier only and off by default: it re-renders the scene several times.</p>${ctx.F.check('SSR', b + '.ssr.on')}${ctx.F.num('Max distance', b + '.ssr.maxDistance', 0.5, 20, 0.1)}${ctx.F.num('Thickness', b + '.ssr.thickness', 0.001, 0.1, 0.001)}${ctx.F.num('Opacity', b + '.ssr.opacity', 0, 1, 0.01)}`, pol.ssr)}</div>`;
    },
    afterSide() {
      const Sd = $('side');
      const cust = Sd.querySelector('#ppCust'); if (cust) cust.onclick = () => setLook(basePost(toneName(S.baseTone)));
      Sd.querySelectorAll('[data-preset]').forEach((el) => { el.onclick = () => { setLook(JSON.parse(JSON.stringify(PRESETS[el.dataset.preset].post))); ctx.toast(PRESETS[el.dataset.preset].name + ' look on ' + bdName(key())); }; });
      const rs = Sd.querySelector('#ppReset'); if (rs) rs.onclick = () => { S.compare = false; setLook(null); };
      const cube = () => { const p = normalizePost(raw()); return toCube(bakeLut(p.grade, LUT_N), LUT_N, 'Kabaddi ' + bdName(key())); };
      const fn = () => 'kabaddi_' + key().replace(/[^\w-]+/g, '_') + '.cube';
      const ex = Sd.querySelector('#ppCube'); if (ex) ex.onclick = () => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([cube()], { type: 'text/plain' })); a.download = fn(); document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000); ctx.toast('Exported ' + fn());
      };
      const cp = Sd.querySelector('#ppCubeCopy'); if (cp) cp.onclick = async () => {
        const txt = cube();
        try { await navigator.clipboard.writeText(txt); ctx.toast('Copied ' + fn()); } catch { ctx.modal(`<h3>${esc(fn())}</h3><textarea style="min-height:50vh">${esc(txt)}</textarea><div class="row"><button data-close>Close</button></div>`); }
      };
    },
    onChange(path) {
      apply(); hudLine();
      if (/\.(on|tone|aa)$/.test(path)) vtools();
    },
    exit() { S.actors = []; S.props = []; },
  });

  // Older saves: fill the look's missing fields once so every slider has a value to bind to.
  function normalizeInPlace(k) {
    const cur = ctx.D.looks[k].post, n = normalizePost(cur);
    if (JSON.stringify(cur) !== JSON.stringify(n)) ctx.D.looks[k].post = n;
  }

  $('list').addEventListener('click', (e) => {
    if (!onTab()) return;
    const el = e.target.closest('[data-pp]'); if (!el) return;
    ctx.store.set('bd.post', el.dataset.pp); ctx.setBackdrop(el.dataset.pp); ctx.TAB.rebuild();
  });
}
