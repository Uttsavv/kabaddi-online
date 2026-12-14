import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
window.inspect = async (fbx64, glb64) => {
  const out = {};
  const f = new FBXLoader().parse(b64(fbx64), '');
  const bones = []; f.traverse((o) => { if (o.isBone) { const p = new THREE.Vector3(); o.updateWorldMatrix(true,false); o.getWorldPosition(p); bones.push([o.name, o.parent && o.parent.name, p.toArray().map(v=>+v.toFixed(2))]); } });
  out.fbx = { bones, clips: f.animations.map((a) => [a.name, a.duration, a.tracks.length, a.tracks.slice(0,4).map(t=>t.name)]) };
  if (glb64) { const g = await new GLTFLoader().parseAsync(b64(glb64), ''); const gb=[]; g.scene.traverse((o)=>{ if(o.isBone && !/index|middle|ring|pinky|thumb/.test(o.name)){const p=new THREE.Vector3(); o.updateWorldMatrix(true,false); o.getWorldPosition(p); gb.push([o.name,p.toArray().map(v=>+v.toFixed(2))]);}}); out.glb=gb; }
  return out;
};
