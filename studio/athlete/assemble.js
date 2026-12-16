import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
const loadTex = (url) => new Promise((res, rej) => new THREE.TextureLoader().load(url, (t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, rej));
window.assemble = async (glb64, data, texUrls, opts = {}) => {
  const g = await new GLTFLoader().parseAsync(b64(glb64), '');
  const scene = g.scene; scene.updateMatrixWorld(true);
  let skel = null; const drop = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) { if (!skel) skel = o.skeleton; drop.push(o); } });
  // bind pose: reset skeleton to its bind (rest) pose
  scene.updateMatrixWorld(true);
  const bones = skel.bones; const B = Object.fromEntries(bones.map((b) => [b.name, b]));
  const restQ = new Map(), restP = new Map();
  for (const b of bones) { restQ.set(b, b.getWorldQuaternion(new THREE.Quaternion())); restP.set(b, b.getWorldPosition(new THREE.Vector3())); }
  // ground shift so the lowest body vertex sits on y=0
  let minY = 1e9; for (const part of data.parts) for (const p of part.pos) minY = Math.min(minY, p[1]);
  const shift = new THREE.Vector3(0, -minY, 0);
  const J = {}; for (const k in data.joints) J[k] = new THREE.Vector3(...data.joints[k]).add(shift);
  const s = (J.Head.y - J.pelvis.y) / (restP.get(B.Head).y - restP.get(B.pelvis).y);
  // walk hierarchy (bones array is not guaranteed parent-first)
  const order = []; const seen = new Set(); const visit = (b) => { if (seen.has(b)) return; if (b.parent && b.parent.isBone) visit(b.parent); seen.add(b); order.push(b); }; bones.forEach(visit);
  const newW = new Map();
  for (const b of order) {
    let w;
    if (J[b.name]) w = J[b.name].clone();
    else if (b.parent && b.parent.isBone && newW.has(b.parent)) { const d = restP.get(b).clone().sub(restP.get(b.parent)).multiplyScalar(s); w = newW.get(b.parent).clone().add(d); }
    else w = restP.get(b).clone();
    newW.set(b, w);
    // keep rest world orientation, set world position
    const pm = b.parent.matrixWorld; const inv = pm.clone().invert();
    b.position.copy(w.clone().applyMatrix4(inv));
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert(); b.quaternion.copy(pq.multiply(restQ.get(b)));
    b.updateMatrixWorld(true);
  }
  for (const n of ['root','pelvis','spine_01','Head','hand_l','foot_l']) { const b = B[n]; console.log(n, b ? JSON.stringify([restP.get(b)?.toArray().map(v=>+v.toFixed(3)), newW.get(b)?.toArray().map(v=>+v.toFixed(3)), b.getWorldPosition(new THREE.Vector3()).toArray().map(v=>+v.toFixed(3)), b.parent.name, b.parent.scale.x]) : 'none'); }
  console.log('s', s, 'nbones', bones.length, 'order', order.length);
  const skeleton = new THREE.Skeleton(bones); // inverses computed from current (new rest) pose
  const host = drop[0].parent;
  drop.forEach((o) => o.removeFromParent());
  for (const p of data.parts) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(p.pos.length * 3); p.pos.forEach((v, i) => { pos[i*3] = v[0] + shift.x; pos[i*3+1] = v[1] + shift.y; pos[i*3+2] = v[2] + shift.z; });
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.uv.flatMap((u) => [u[0], 1 - u[1]])), 2));
    const si = new Uint16Array(p.si.length * 4), sw = new Float32Array(p.sw.length * 4);
    p.si.forEach((arr, i) => arr.forEach((n, k) => { const bi = bones.indexOf(B[n]); si[i*4+k] = bi < 0 ? bones.indexOf(B.pelvis) : bi; sw[i*4+k] = bi < 0 ? 0 : p.sw[i][k]; }));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (p.pattern) geo.setAttribute('_pattern', new THREE.BufferAttribute(new Float32Array(p.pattern.flat()), 4));
    if (p.reg) geo.setAttribute('_region', new THREE.BufferAttribute(new Float32Array(p.reg), 1));
    geo.setIndex(p.idx);
    if (p.nrm) geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.nrm.flat()), 3)); else geo.computeVertexNormals();
    if (p.morphs) {
      geo.morphAttributes.position = p.morphs.map((k) => new THREE.BufferAttribute(new Float32Array(k.pos.flat()), 3));
      geo.morphAttributes.normal = p.morphs.map((k) => new THREE.BufferAttribute(new Float32Array(k.nrm.flat()), 3));
      geo.morphTargetsRelative = true;
    }
    const map = texUrls[p.mat.map] ? await loadTex(texUrls[p.mat.map]) : null;
    const km = p.mat.kitmask && texUrls[p.mat.kitmask] ? await loadTex(texUrls[p.mat.kitmask]) : null; if (km) km.colorSpace = THREE.NoColorSpace;
    if (map && /\.jpg$/.test(p.mat.map)) map.userData.mimeType = 'image/jpeg';
    const mat = new THREE.MeshStandardMaterial({ map, aoMap: km, aoMapIntensity: km ? 0 : 1, color: p.mat.color || '#ffffff', roughness: p.name === 'Eyes' ? 0.1 : 0.6, metalness: 0, side: p.mat.double ? THREE.DoubleSide : THREE.FrontSide, alphaTest: p.mat.alpha === 'mask' ? 0.35 : 0, transparent: false });
    mat.name = p.name;
    const mesh = new THREE.SkinnedMesh(geo, mat); mesh.name = p.name; if (p.mat.tint) mesh.userData.tint = p.mat.tint;
    if (p.roster) mesh.userData.roster = p.roster;
    if (p.morphs) { mesh.updateMorphTargets(); mesh.morphTargetDictionary = Object.fromEntries(p.morphs.map((k, i) => [k.name, i])); mesh.userData.correctives = p.drivers; }
    host.add(mesh); mesh.bind(skeleton, mesh.matrixWorld);
  }
  window.__mh = { scene, animations: g.animations };
  if (opts.noExport) return 'ok';
  const ab = await new Promise((res, rej) => new GLTFExporter().parse(scene, res, rej, { binary: true, animations: g.animations, maxTextureSize: opts.maxTex || 2048 }));
  let str = ''; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) str += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(str);
};
