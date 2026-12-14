// Shared render pipeline for the game and the Raid Lab: quality tier, frame-time
// governor, tone mapping, image-based lighting and one shadow-casting light.
// No full-screen post passes: glow is drawn as additive sprites, which phones handle far better.
// URL overrides: ?q=low|mid|high, ?gov=0 (fixed resolution).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TIERS, pickTier, makeGovernor, stepGovernor } from './budget.js';

export function createPipeline(canvas, { touch = false } = {}) {
  const q = new URLSearchParams(location.search);
  const tierName = pickTier({ override: q.get('q'), touch, cores: navigator.hardwareConcurrency, memoryGB: navigator.deviceMemory });
  const tier = TIERS[tierName];
  const governed = q.get('gov') !== '0';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.antialias, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = tier.shadowMap > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const gov = makeGovernor(tierName, window.devicePixelRatio || 1);
  renderer.setPixelRatio(gov.dpr);

  let envTex = null;
  const envFor = () => {
    if (!envTex) { const pm = new THREE.PMREMGenerator(renderer); envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); }
    return envTex;
  };

  const W = () => canvas.clientWidth || innerWidth, H = () => canvas.clientHeight || innerHeight;

  // Lens vignette as a static CSS layer: free for the GPU's 3D work, composited by the browser.
  const vignette = document.createElement('div');
  vignette.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 55%,rgba(0,0,0,0) 55%,rgba(0,0,0,.42) 100%)';
  canvas.after(vignette);

  const casters = [], _v = new THREE.Vector3();
  function pickCasters(cam) {
    if (casters.length <= tier.casters) { for (const o of casters) o.castShadow = true; return; }
    for (const o of casters) o.userData.camD = o.getWorldPosition(_v).distanceToSquared(cam.position);
    casters.sort((a, b) => a.userData.camD - b.userData.camD).forEach((o, i) => { o.castShadow = i < tier.casters; });
  }

  const api = {
    renderer, tier: tierName,
    // Called by an arena style: tone mapping, exposure and environment lighting.
    setLook(scene, l = {}) {
      renderer.toneMapping = l.toneMapping ?? THREE.NoToneMapping; renderer.toneMappingExposure = l.exposure ?? 1;
      scene.environment = l.env ? envFor() : null;
      scene.environmentIntensity = l.env ?? 1;
      vignette.style.opacity = l.vignette ? 1 : 0;
    },
    shadowSize: () => (gov.effects.shadows ? tier.shadowMap : 0),
    crowd: tier.crowd,
    // Registers the skinned bodies under root as shadow casters; render() keeps the
    // tier's number of casters, nearest the camera first.
    castShadows(root) {
      casters.length = 0;
      if (!tier.shadowMap) return;
      root.traverse((o) => { if (o.isSkinnedMesh && o.material && o.material.side !== THREE.BackSide) casters.push(o); });
    },
    resize() {
      renderer.setSize(W(), H(), false);
    },
    render(scene, cam, frameMs) {
      renderer.info.reset();
      if (governed && frameMs !== undefined) {
        const ch = stepGovernor(gov, frameMs);
        if (ch && ch.dpr) { renderer.setPixelRatio(gov.dpr); api.resize(); }
        if (ch && ch.shadows === false) { renderer.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
      }
      if (renderer.shadowMap.enabled && casters.length) pickCasters(cam);
      renderer.render(scene, cam);
    },
    stats() {
      const i = renderer.info;
      return { tier: tierName, dpr: gov.dpr, refreshHz: Math.round(1000 / gov.refreshMs), frameMs: +gov.ema.toFixed(2), shadows: renderer.shadowMap.enabled, calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
    },
  };
  window.__render = api;
  return api;
}
