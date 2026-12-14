// Props made from simple shapes (or a loaded .glb). buildItem(item, surface)
// returns a Group standing on y = 0, about real-world size in metres.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { surfMat, textTexture } from './arena.js';

const glbCache = new Map();
export async function loadItemGLB(item) {
  if (!item.glb) return null;
  if (glbCache.has(item.glb)) return glbCache.get(item.glb);
  const bin = Uint8Array.from(atob(item.glb), (c) => c.charCodeAt(0)).buffer;
  const g = await new GLTFLoader().parseAsync(bin, '');
  const box = new THREE.Box3().setFromObject(g.scene); g.scene.position.y -= box.min.y;
  glbCache.set(item.glb, g.scene); return g.scene;
}
export function cachedGLB(item) { return item.glb ? glbCache.get(item.glb) : null; }

export function buildItem(it, surface = 'standard') {
  const g = new THREE.Group();
  const M = (c, o = {}) => surfMat(surface, { color: c, ...o });
  const col = M(it.color), acc = M(it.accent);
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d), Cy = (a, b, h, n = 16) => new THREE.CylinderGeometry(a, b, h, n);
  const label = (w, h, bg, fg) => new THREE.MeshBasicMaterial({ map: textTexture(it.text || it.name, bg, fg, 1024, Math.round(1024 * h / w)) });
  switch (it.kind) {
    case 'trophy': {
      add(B(0.34, 0.08, 0.34), acc, 0, 0.04); add(Cy(0.11, 0.15, 0.22), acc, 0, 0.19);
      add(Cy(0.035, 0.05, 0.16), col, 0, 0.38); const cup = add(new THREE.SphereGeometry(0.16, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), M(it.color, { side: THREE.DoubleSide, metalness: 0.6, roughness: 0.3 }), 0, 0.6, 0, Math.PI);
      cup.scale.set(1, 1.2, 1);
      for (const s of [-1, 1]) add(new THREE.TorusGeometry(0.07, 0.018, 8, 16), col, s * 0.18, 0.56, 0, 0, 0, 0);
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 20), col, 0, 0.6);
      break;
    }
    case 'bench': {
      add(B(3, 0.06, 0.45), col, 0, 0.45); add(B(3, 0.5, 0.05), col, 0, 0.75, -0.22);
      for (const x of [-1.4, 0, 1.4]) { add(B(0.06, 0.45, 0.4), acc, x, 0.22); }
      break;
    }
    case 'chair': {
      for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) add(Cy(0.025, 0.025, 1.6, 6), acc, x, 0.8, z);
      add(B(0.7, 0.05, 0.7), col, 0, 1.6); add(B(0.7, 0.6, 0.05), col, 0, 1.9, -0.33); add(B(0.05, 0.05, 1.2), acc, 0.3, 0.6, 0.3, 0.9);
      break;
    }
    case 'adboard': {
      add(B(4, 0.8, 0.12), col, 0, 0.5); const f = add(new THREE.PlaneGeometry(3.9, 0.7), label(3.9, 0.7, it.accent, '#ffffff'), 0, 0.5, 0.061);
      f.renderOrder = 1; break;
    }
    case 'scoreboard': {
      add(B(0.18, 3, 0.18), acc, -1.4, 1.5); add(B(0.18, 3, 0.18), acc, 1.4, 1.5);
      add(B(3.4, 1.2, 0.2), col, 0, 3.4); add(new THREE.PlaneGeometry(3.2, 1.0), label(3.2, 1.0, '#05060a', it.accent), 0, 3.4, 0.101);
      break;
    }
    case 'cone': { add(Cy(0.02, 0.13, 0.32, 16), col, 0, 0.18); add(Cy(0.075, 0.095, 0.06, 16), acc, 0, 0.17); add(B(0.3, 0.02, 0.3), col, 0, 0.01); break; }
    case 'bottle': { add(Cy(0.04, 0.04, 0.2, 16), M(it.color, { transparent: true, opacity: 0.7 }), 0, 0.1); add(Cy(0.02, 0.04, 0.04, 16), M(it.color, { transparent: true, opacity: 0.7 }), 0, 0.22); add(Cy(0.018, 0.018, 0.03, 12), acc, 0, 0.255); break; }
    case 'towel': { add(B(0.5, 0.04, 0.3), col, 0, 0.02); add(B(0.5, 0.041, 0.04), acc, 0, 0.02, 0.1); add(B(0.5, 0.041, 0.04), acc, 0, 0.02, -0.1); break; }
    case 'camera': {
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; add(Cy(0.02, 0.02, 1.5, 6), acc, Math.cos(a) * 0.28, 0.7, Math.sin(a) * 0.28, Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2); }
      add(B(0.3, 0.3, 0.6), col, 0, 1.5); add(Cy(0.09, 0.11, 0.3, 16), col, 0, 1.5, 0.42, Math.PI / 2); add(Cy(0.08, 0.08, 0.01, 16), M('#0b2b5a', { metalness: 0.8, roughness: 0.1 }), 0, 1.5, 0.575, Math.PI / 2);
      add(new THREE.SphereGeometry(0.03, 8, 6), M(it.accent, { emissive: it.accent }), 0.12, 1.68, 0.2);
      break;
    }
    case 'flag': { add(Cy(0.015, 0.015, 1.5, 6), acc, 0, 0.75); add(new THREE.PlaneGeometry(0.4, 0.28), M(it.color, { side: THREE.DoubleSide }), 0.2, 1.35); break; }
    case 'screen': {
      add(B(0.25, 4, 0.25), M('#30333c'), 0, 2); add(B(5, 2.8, 0.2), col, 0, 4.6); add(new THREE.PlaneGeometry(4.8, 2.6), label(4.8, 2.6, it.accent, '#ffffff'), 0, 4.6, 0.101);
      break;
    }
    case 'drum': {
      const d = add(Cy(0.22, 0.22, 0.6, 20), col, 0, 0.6, 0, 0, 0, Math.PI / 2);
      for (const s of [-1, 1]) add(Cy(0.225, 0.225, 0.02, 20), acc, s * 0.3, 0.6, 0, 0, 0, Math.PI / 2);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; add(Cy(0.006, 0.006, 0.6, 4), M('#6b4a2b'), 0, 0.6 + Math.sin(a) * 0.225, Math.cos(a) * 0.225, 0, 0, Math.PI / 2); }
      add(B(0.5, 0.6, 0.06), M('#3b2a1a'), 0, 0.3, 0); d.castShadow = true;
      break;
    }
    case 'speaker': {
      for (let i = 0; i < 3; i++) { add(B(0.7, 0.6, 0.6), col, 0, 0.3 + i * 0.62); add(Cy(0.2, 0.2, 0.02, 20), acc, 0, 0.3 + i * 0.62, 0.301, Math.PI / 2); }
      break;
    }
    case 'plant': { add(Cy(0.2, 0.15, 0.35, 12), acc, 0, 0.175); for (let i = 0; i < 7; i++) { const a = i * 0.9; const l = add(new THREE.ConeGeometry(0.08, 0.8, 5), col, Math.cos(a) * 0.08, 0.7, Math.sin(a) * 0.08, Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4); l.scale.z = 0.3; } break; }
    case 'glb': {
      const s = cachedGLB(it); if (s) g.add(s.clone(true)); else add(B(0.5, 0.5, 0.5), M('#888'), 0, 0.25);
      break;
    }
    default: add(B(0.5, 0.5, 0.5), col, 0, 0.25);
  }
  g.scale.setScalar(it.scale || 1);
  return g;
}
