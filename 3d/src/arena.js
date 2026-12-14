// Indoor arena: mat with regulation markings, sitting blocks, LED boards and a
// GPU-animated crowd (one instanced draw call; bounce happens in the shader).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonGradient, outlineMaterial } from './rig.js';

export const FX = 5, LX = 6, EZ = 6.5, BAULK = 3.75, BONUS = 4.75;

function matTexture() {
  const W = 1024, H = 1280, ppm = W / 16; // texture spans 16m x 20m
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const m = (v) => v * ppm;
  const cx = W / 2, cz = H / 2;
  x.fillStyle = '#141a33'; x.fillRect(0, 0, W, H); // apron
  // lobbies
  x.fillStyle = '#c4462a';
  x.fillRect(cx - m(LX), cz - m(EZ), m(LX * 2), m(EZ * 2));
  // field: two halves, slightly different shade like broadcast mats
  const grd = x.createLinearGradient(0, cz - m(EZ), 0, cz + m(EZ));
  grd.addColorStop(0, '#1e56b8'); grd.addColorStop(0.5, '#2465cc'); grd.addColorStop(1, '#1e56b8');
  x.fillStyle = grd;
  x.fillRect(cx - m(FX), cz - m(EZ), m(FX * 2), m(EZ * 2));
  // mat tiles (1m squares) with subtle seams
  x.strokeStyle = 'rgba(0,0,0,0.13)'; x.lineWidth = 2;
  for (let i = -LX; i <= LX; i++) { x.beginPath(); x.moveTo(cx + m(i), cz - m(EZ)); x.lineTo(cx + m(i), cz + m(EZ)); x.stroke(); }
  for (let j = -EZ; j <= EZ; j++) { x.beginPath(); x.moveTo(cx - m(LX), cz + m(j)); x.lineTo(cx + m(LX), cz + m(j)); x.stroke(); }
  // speckle noise for texture
  const img = x.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 10; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(img, 0, 0);
  // baked arena spotlight: bright centre pool, dark falloff (no lighting cost)
  const sp = x.createRadialGradient(cx, cz, m(2), cx, cz, m(11));
  sp.addColorStop(0, 'rgba(255,255,240,0.10)'); sp.addColorStop(0.55, 'rgba(0,0,20,0)'); sp.addColorStop(1, 'rgba(0,0,20,0.55)');
  x.fillStyle = sp; x.fillRect(0, 0, W, H);
  // centre emblem
  x.save(); x.translate(cx, cz); x.globalAlpha = 0.18; x.fillStyle = '#fff';
  x.beginPath(); x.arc(0, 0, m(1.1), 0, Math.PI * 2); x.lineWidth = 6; x.strokeStyle = '#fff'; x.stroke();
  x.font = `bold ${m(0.55)}px system-ui,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.rotate(Math.PI / 2); x.fillText('KABADDI', 0, 0);
  x.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function lineGeometry() {
  const parts = [];
  const strip = (x0, z0, x1, z1, w) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const g = new THREE.PlaneGeometry(w, len); g.rotateX(-Math.PI / 2);
    g.rotateY(Math.atan2(x1 - x0, z1 - z0));
    g.translate((x0 + x1) / 2, 0.006, (z0 + z1) / 2);
    parts.push(g);
  };
  const W = 0.06;
  for (const s of [-1, 1]) {
    strip(s * FX, -EZ, s * FX, EZ, W); // sidelines
    strip(s * LX, -EZ, s * LX, EZ, W); // lobby outer
    strip(-LX, s * EZ, LX, s * EZ, W); // end lines
    strip(-FX, s * BAULK, FX, s * BAULK, W); // baulk
    strip(-FX, s * BONUS, FX, s * BONUS, W); // bonus
  }
  strip(-LX - 0.3, 0, LX + 0.3, 0, 0.1); // midline
  return mergeGeometries(parts);
}

function ledTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1024, 0);
  g.addColorStop(0, '#ff7a1a'); g.addColorStop(0.5, '#c21d6b'); g.addColorStop(1, '#ff7a1a');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 64);
  x.fillStyle = '#fff'; x.font = 'bold 40px system-ui,sans-serif'; x.textBaseline = 'middle';
  const words = ['KABADDI', '★', 'RAID', '★', 'TACKLE', '★', 'DO OR DIE', '★', 'SUPER TACKLE', '★'];
  let px = 16; for (const w of words) { x.fillText(w, px, 34); px += x.measureText(w).width + 22; }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildArena(scene, renderer, quality) {
  scene.background = new THREE.Color(0x07060f);
  scene.fog = new THREE.Fog(0x07060f, 26, 70);

  const hemi = new THREE.HemisphereLight(0xcfd8ff, 0x3a2050, 1.1);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight(0x7fb0ff, 1.1); rim.position.set(8, 6, 14); scene.add(rim);
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
  sun.position.set(-6, 18, -9); sun.target.position.set(0, 0, 0);
  scene.add(sun, sun.target);
  {
    sun.shadow.mapSize.set(1024, 1024);
    const s = sun.shadow.camera; s.left = -9; s.right = 9; s.top = 10; s.bottom = -10; s.near = 5; s.far = 40;
    sun.shadow.bias = -0.0008;
  }

  // floor + mat
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshLambertMaterial({ color: 0x0d0b18 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.02; scene.add(floor);
  const tex = matTexture();
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const matLit = new THREE.MeshLambertMaterial({ map: tex }), matFlat = new THREE.MeshBasicMaterial({ map: tex });
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(16, 20), matFlat);
  mat.rotation.x = -Math.PI / 2; scene.add(mat);
  const setShadows = (on) => {
    renderer.shadowMap.enabled = on; sun.castShadow = on; mat.receiveShadow = on;
    mat.material = on ? matLit : matFlat; matLit.needsUpdate = true;
  };
  const lines = new THREE.Mesh(lineGeometry(), new THREE.MeshBasicMaterial({ color: 0xf4f6ff, polygonOffset: true, polygonOffsetFactor: -2 }));
  scene.add(lines);
  // midline glow strip, pulses during struggles
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 0.5), glowMat);
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.01; scene.add(glow);

  // sitting blocks behind each end line
  const benchG = new THREE.BoxGeometry(7.4, 0.42, 0.7);
  for (const [s, col] of [[-1, 0xff7a1a], [1, 0x2b7bff]]) {
    const b = new THREE.Mesh(benchG, new THREE.MeshLambertMaterial({ color: 0x23203a }));
    b.position.set(0, 0.21, s * (EZ + 1.55)); scene.add(b);
    const top = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.05, 0.7), new THREE.MeshLambertMaterial({ color: col }));
    top.position.set(0, 0.44, s * (EZ + 1.55)); scene.add(top);
  }

  // LED boards
  const led = ledTexture();
  led.repeat.set(3, 1);
  const ledMat = new THREE.MeshBasicMaterial({ map: led });
  const boards = [];
  const board = (w, x, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.75), ledMat);
    m.position.set(x, 0.55, z); m.rotation.y = ry; scene.add(m); boards.push(m);
  };
  board(24, -10.5, 0, Math.PI / 2); board(24, 10.5, 0, -Math.PI / 2);
  board(21, 0, 12, Math.PI); board(21, 0, -12, 0);

  // stands: stepped tiers + crowd
  const tierParts = [], fans = [];
  const rows = quality === 'low' ? 8 : 11;
  const addSide = (axis, sign, from, to, start) => {
    for (let r = 0; r < rows; r++) {
      const d = start + r * 0.95, h = 0.9 + r * 0.55;
      const len = to - from;
      const g = new THREE.BoxGeometry(axis === 'x' ? 0.95 : len, h, axis === 'x' ? len : 0.95);
      g.translate(axis === 'x' ? sign * d : 0, h / 2 - 0.02, axis === 'x' ? 0 : sign * d);
      tierParts.push(g);
      for (let u = from + 0.3; u < to - 0.2; u += 0.62) {
        if (Math.random() < 0.06) continue;
        const jitter = (Math.random() - 0.5) * 0.12;
        const px = axis === 'x' ? sign * d : u + jitter, pz = axis === 'x' ? u + jitter : sign * d;
        fans.push([px, h, pz, axis, sign]);
      }
    }
  };
  addSide('x', 1, -13, 13, 11.6); addSide('x', -1, -13, 13, 11.6);
  addSide('z', 1, -10.5, 10.5, 13.2); addSide('z', -1, -10.5, 10.5, 13.2);
  const tiers = new THREE.Mesh(mergeGeometries(tierParts), new THREE.MeshLambertMaterial({ color: 0x17132b }));
  scene.add(tiers);

  const fanG = mergeGeometries([
    (() => { const g = new THREE.BoxGeometry(0.4, 0.5, 0.28); g.translate(0, 0.25, 0); return g; })(),
    (() => { const g = new THREE.SphereGeometry(0.12, 6, 4); g.translate(0, 0.64, 0); return g; })(),
  ]);
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0.2 } };
  const fanMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient() });
  fanMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uExcite = uniforms.uExcite;
    sh.vertexShader = 'uniform float uTime; uniform float uExcite;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
       float hop = max(0.0, sin(uTime * (6.0 + fract(ph) * 3.0) + ph));
       transformed.y += hop * hop * 0.22 * uExcite;
       if (position.y > 0.3 && position.y < 0.55) transformed.x += sin(uTime * 4.0 + ph) * 0.04 * uExcite;
       #endif`);
  };
  fanMat.customProgramCacheKey = () => 'crowd';
  const crowd = new THREE.InstancedMesh(fanG, fanMat, fans.length);
  const palette = [0xff7a1a, 0xff9a3c, 0x2b7bff, 0x3d8bff, 0xffffff, 0xe8d9c0, 0xffd23f, 0x9b4dff, 0x2a2a35, 0xd6336c];
  const m4 = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler();
  fans.forEach(([x, y, z, axis, sign], i) => {
    e.set(0, axis === 'x' ? -sign * Math.PI / 2 : (sign > 0 ? Math.PI : 0), 0);
    q.setFromEuler(e);
    const s = 0.9 + Math.random() * 0.2;
    m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
    crowd.setMatrixAt(i, m4);
    // home end (z<0) leans orange, away end leans blue
    let c = palette[(Math.random() * palette.length) | 0];
    if (axis === 'z' && Math.random() < 0.6) c = sign < 0 ? 0xff7a1a : 0x2b7bff;
    crowd.setColorAt(i, col.setHex(c).multiplyScalar(0.55 + Math.random() * 0.35));
  });
  scene.add(crowd);
  if (quality !== 'low') {
    const ol = new THREE.InstancedMesh(fanG, outlineMaterial(0.025), fans.length);
    ol.instanceMatrix = crowd.instanceMatrix; scene.add(ol);
    // outline must bounce with the fans: reuse the same shader patch
    const om = ol.material, prev = om.onBeforeCompile;
    om.onBeforeCompile = (sh) => { prev(sh); fanMat.onBeforeCompile(sh); };
    om.customProgramCacheKey = () => 'crowd-outline';
  }

  // light rig + soft volumetric cones (additive, cheap)
  const coneMat = new THREE.MeshBasicMaterial({ color: 0x8fa8ff, transparent: true, opacity: 0.045, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc });
  for (const [x, z] of [[-6, -7], [6, -7], [-6, 7], [6, 7], [-9, 0], [9, 0]]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 0.6), lampMat);
    lamp.position.set(x, 15, z); scene.add(lamp);
    if (quality !== 'low') {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5, 15, 20, 1, true), coneMat);
      cone.position.set(x * 0.8, 7.5, z * 0.8); scene.add(cone);
    }
  }

  return {
    setShadows,
    update(t, excite, struggle) {
      uniforms.uTime.value = t;
      uniforms.uExcite.value += (excite - uniforms.uExcite.value) * 0.05;
      led.offset.x = (t * 0.03) % 1;
      glowMat.opacity += ((struggle ? 0.35 + 0.2 * Math.sin(t * 10) : 0) - glowMat.opacity) * 0.15;
    },
  };
}
