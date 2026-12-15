// Sample the game's clips: for frames of every clip, each bone's world rotation relative to its
// rest, after the same clamp the game applies. mhr_body.py fits MHR to these poses to bake
// correctives that hold up in the poses the game actually plays.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clampPose, restFrames } from '../../raid/src/anatomy.js';
import { mixClean } from '../../raid/src/clippose.js';

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
window.samplePoses = async (rigB64, clipB64s, perClip, names) => {
  const g = await new GLTFLoader().parseAsync(b64(rigB64), ''); const s = g.scene;
  const bones = {}; s.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const rest = restFrames(s, bones); s.updateMatrixWorld(true);
  const q0 = Object.fromEntries(names.map((n) => [n, bones[n].getWorldQuaternion(new THREE.Quaternion()).invert()]));
  const clips = [...g.animations]; for (const c of clipB64s) clips.push(...(await new GLTFLoader().parseAsync(b64(c), '')).animations);
  const out = []; const q = new THREE.Quaternion();
  for (const clip of clips) {
    const m = new THREE.AnimationMixer(s); const a = m.clipAction(clip); a.play();
    for (let k = 0; k < perClip; k++) {
      m.setTime(((k + 0.5) / perClip) * clip.duration); mixClean(m, 0); clampPose(s, bones, rest); s.updateMatrixWorld(true);
      out.push({ clip: clip.name, t: (k + 0.5) / perClip, q: names.map((n) => bones[n].getWorldQuaternion(q).multiply(q0[n]).toArray().map((x) => +x.toFixed(5))) });
    }
    m.stopAllAction(); m.uncacheRoot(s);
  }
  return out;
};
