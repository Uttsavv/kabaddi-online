import { soleCorrection } from '../../raid/src/kabaddiPose.js';
import { movementClips, movements, strideAction } from '../../raid/src/movement.js';
import { soleHeight } from '../../raid/src/posture.js';
import { courtKit, dressPlayer } from '../../raid/src/courtKit.js';
import { correctiveRig, driveCorrectives } from '../../raid/src/correctives.js';
// Skinned athletes driven by motion-capture style clips (Quaternius Universal
// Animation Library + Universal Base Characters, CC0). Clips are crossfaded per
// player; on top of them an IK layer puts hands and feet exactly where contact
// happens: on a partner's hand in a chain, on the defender being tagged, on the
// raider's waist in a hold, on the mat at the midline.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { clampPose, spreadSpine, restFrames, clipFit, fitClip } from '../../raid/src/anatomy.js';
import { lowestPoint } from '../../raid/src/selfcontact.js';
import { mixClean } from '../../raid/src/clippose.js';

export async function loadAthlete(b64, movesB64) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
  const g = await new GLTFLoader().parseAsync(bin, '');
  const clips = {}; for (const a of g.animations) clips[a.name] = a;
  for (const mb of [].concat(movesB64 || [])) { // kabaddi-specific moves and mocap (same skeleton, bind by bone name)
    const m = await new GLTFLoader().parseAsync(Uint8Array.from(atob(mb), (c) => c.charCodeAt(0)).buffer, '');
    for (const a of m.animations) clips[a.name] = a;
  }
  g.scene.traverse((o) => { if (o.isSkinnedMesh && /SuperHero/i.test(o.name)) paintRegions(o); });
  return { scene: g.scene, clips, basics: movementClips(g.scene) };
}

// 0 = skin (texture), 1 = jersey, 2 = shorts. Worked out from bone weights.
function paintRegions(mesh) {
  const pre = mesh.geometry.attributes._region || mesh.geometry.attributes.region_;
  if (pre) { mesh.geometry.setAttribute('region', pre); return; }
  const g = mesh.geometry, bones = mesh.skeleton.bones.map((b) => b.name);
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position;
  const n = pos.count, reg = new Float32Array(n);
  const grp = (re) => new Set(bones.map((b, i) => (re.test(b) ? i : -1)).filter((i) => i >= 0));
  const TORSO = grp(/^(spine_0[123]|clavicle_[lr])$/), HIPS = grp(/^pelvis$/), THIGH = grp(/^thigh_[lr]$/), ARM = grp(/^(upperarm|lowerarm|hand)_[lr]$/), HEAD = grp(/^(neck_01|Head)$/);
  const v = new THREE.Vector3(); const box = new THREE.Box3().setFromBufferAttribute(pos); const H = box.max.y - box.min.y;
  for (let i = 0; i < n; i++) {
    let wt = 0, wh = 0, wth = 0, wa = 0, wn = 0;
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(i, k), w = sw.getComponent(i, k);
      if (TORSO.has(b)) wt += w; if (HIPS.has(b)) wh += w; if (THIGH.has(b)) wth += w; if (ARM.has(b)) wa += w; if (HEAD.has(b)) wn += w;
    }
    v.fromBufferAttribute(pos, i); const y = (v.y - box.min.y) / H;
    if (wa > 0.35 || wn > 0.35) reg[i] = 0;
    else if (wt > 0.4 && y > 0.56) reg[i] = 1;
    else if ((wh + wth > 0.5 || wt > 0.4) && y > 0.4 && y <= 0.6) reg[i] = 2;
  }
  g.setAttribute('region', new THREE.BufferAttribute(reg, 1));
}

function toonGradient() {
  const d = new Uint8Array([95, 95, 95, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}
let _grad = null;

function bodyMaterial(style, map, colors, kitMask) {
  let m;
  if (style === 'spike') m = new THREE.MeshToonMaterial({ map, gradientMap: _grad || (_grad = toonGradient()) });
  else if (style === 'neon') m = new THREE.MeshLambertMaterial({ map });
  else m = new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0 });
  if (kitMask) { m.aoMap = kitMask; m.aoMapIntensity = 0; }
  const U = { uJersey: { value: new THREE.Color(colors.jersey) }, uShorts: { value: new THREE.Color(colors.shorts) }, uSkin: { value: new THREE.Color(colors.skin) }, uNeon: { value: style === 'neon' ? 1 : 0 }, uFlash: { value: 0 } };
  m.userData.U = U;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = 'attribute float region; varying float vRegion;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRegion = region;');
    s.fragmentShader = 'uniform vec3 uJersey; uniform vec3 uShorts; uniform vec3 uSkin; uniform float uNeon; uniform float uFlash; varying float vRegion;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float rg = vRegion;
        #ifdef USE_AOMAP
          vec2 km = texture2D(aoMap, vAoMapUv).rg; rg = km.g > 0.5 ? 2.0 : (km.r > 0.5 ? 1.0 : 0.0);
        #endif
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        #ifdef USE_AOMAP
          lum = 0.55 + 0.25 * (lum - 0.55);
        #endif
        if (rg > 1.5) diffuseColor.rgb = uShorts * (0.55 + 1.1 * lum);
        else if (rg > 0.5) diffuseColor.rgb = uJersey * (0.6 + 0.8 * lum);
        else diffuseColor.rgb *= uSkin;
        if (uNeon > 0.5) diffuseColor.rgb = rg > 0.5 ? diffuseColor.rgb * 0.35 : diffuseColor.rgb * 0.25;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uNeon > 0.5 && rg > 0.5 && rg < 1.5) totalEmissiveRadiance += uJersey * 0.55;
        totalEmissiveRadiance += vec3(1.0, 0.25, 0.25) * uFlash;`);
  };
  m.customProgramCacheKey = () => style + '-kb-body';
  return m;
}
function outlineMaterial(color, w) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += objectNormal * ${w.toFixed(4)};`); };
  return m;
}

// ------------------------------------------------------------------ IK utils --
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function rotateBoneWorld(bone, qWorld) {
  // bone.world = qWorld * bone.world  → local = parent.world^-1 * that
  bone.getWorldQuaternion(_q2); _q2.premultiply(qWorld);
  bone.parent.getWorldQuaternion(_q3); _q3.invert(); bone.quaternion.copy(_q3.multiply(_q2));
  bone.updateMatrixWorld(true);
}
function aimBone(bone, child, target, w) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _c.subVectors(_b, _a).normalize(); _d.subVectors(target, _a).normalize();
  _q.setFromUnitVectors(_c, _d); if (w < 1) _q.slerp(_q3.identity(), 1 - w);
  rotateBoneWorld(bone, _q);
}
const _mid = new THREE.Vector3(), _end = new THREE.Vector3(), _pole = new THREE.Vector3(), _tgt = new THREE.Vector3();
function twoBone(upper, lower, end, target, pole, w) {
  if (w <= 0.001) return;
  _pole.copy(pole); _tgt.copy(target); pole = _pole; target = _tgt;
  upper.getWorldPosition(_a); lower.getWorldPosition(_b); end.getWorldPosition(_c);
  const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_c);
  _d.subVectors(target, _a); let dist = _d.length(); _d.divideScalar(dist || 1);
  dist = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, dist));
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _e.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _mid.copy(_a).addScaledVector(_d, x).addScaledVector(_e, h);
  _end.copy(_a).addScaledVector(_d, dist);
  aimBone(upper, lower, _mid, w);
  aimBone(lower, end, _end.clone(), w);
}

// ------------------------------------------------------------------ squad --
export class Athletes {
  constructor(scene, style, players, asset, opt = {}) {
    this.scene = scene; this.style = style; this.players = players; this.list = [];
    const outlineW = style === 'spike' && opt.outline !== false ? 0.012 : 0;
    players.forEach((p, i) => {
      const root = SU.clone(asset.scene);
      const player = dressPlayer(root, p.name, p.rosterSlot ?? i);
      const rec = { root, mixer: new THREE.AnimationMixer(root), actions: {}, cur: null, curKey: '', bones: {}, mats: [], ik: { hl: 0, hr: 0, fr: 0 }, twist: 0, flash: 0 };
      rec.face = player?.face;
      if (rec.face?.iris) rec.mats.push(rec.face.eyes.material);
      if (player?.atlas) rec.mats.push(player.shoes.material);
      const skinTone = new THREE.Color().setHSL(0.07, 0.35, 0.36 + 0.3 * (p.skinTone ?? 0.5)).multiplyScalar(1.9);
      root.traverse((o) => {
        if (o.isBone) rec.bones[o.name] = o;
        if (o.isSkinnedMesh) {
          o.frustumCulled = false; o.castShadow = false;
          if (/SuperHero/i.test(o.name)) {
            const colors = { jersey: p.teamColor, shorts: p.teamAlt, skin: skinTone };
            o.material = o.name === 'SuperHero_Court' && o.material.aoMap ? courtKit(o, style, colors, p.num ?? i+1, p.printName ?? p.name, player) : bodyMaterial(style, o.material.map, colors, o.material.aoMap);
            rec.body = o; rec.mats.unshift(o.material);
            if (outlineW > 0) {
              const ol = new THREE.SkinnedMesh(o.geometry, outlineMaterial(0x0b0810, outlineW));
              ol.frustumCulled = false; o.parent.add(ol); ol.bind(o.skeleton, o.bindMatrix); ol.morphTargetInfluences = o.morphTargetInfluences; rec.outline = ol;
            }
          } else if (style === 'spike' && !player) { const old = o.material; o.material = new THREE.MeshToonMaterial({ map: old.map, gradientMap: _grad || (_grad = toonGradient()), transparent: old.transparent, alphaTest: 0.3, side: THREE.DoubleSide }); }
        }
      });
      rec.rest = restFrames(root, rec.bones);
      rec.shoes = root.getObjectByName('Shoes');
      rec.correctives = correctiveRig(root, rec.bones);
      const fit = clipFit(rec.bones);
      for (const k in asset.clips) { const a = rec.mixer.clipAction(fitClip(asset.clips[k], fit.ratio, fit.offset)); rec.actions[k] = a; }
      if (opt.slim && !player) { const h = 0.97 + 0.06 * ((p.skinTone ?? 0.5) - 0.5) * 2; root.userData.scl = [h, h, h]; } // uniform: a width-only scale shears the body as it bends
      for (const k in asset.basics) rec.actions[k] = rec.mixer.clipAction(asset.basics[k]);
      if (player) root.scale.setScalar(player.height);
      scene.add(root); this.list.push(rec);
    });
  }
  dispose() { for (const r of this.list) { this.scene.remove(r.root); r.mixer.stopAllAction(); for (const m of r.mats) m.dispose(); } }

  // desired = { clip, speed (timeScale), once, key, fade, t0 }
  play(i, d) {
    const r = this.list[i];
    const key = d.clip + '|' + (d.key ?? '');
    const a = r.actions[d.clip]; if (!a) return;
    const previous = r.cur;
    if (key !== r.curKey) {
      const fade = d.fade ?? 0.18;
      a.reset(); a.enabled = true; a.setEffectiveWeight(1);
      a.setLoop(d.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!d.once;
      if (d.t0) a.time = d.t0 * a.getClip().duration;
      a.play();
      if (r.cur && r.cur !== a) a.crossFadeFrom(r.cur, fade, false); else if (r.cur) a.fadeIn(fade);
      r.cur = a; r.curKey = key;
    }
    a.setEffectiveTimeScale(d.metresPerSecond == null ? d.speed ?? 1
      : strideAction(a, previous, d.metresPerSecond, r.root.scale.y));
  }

  // Place the root, run the mixer, then layer twist + IK on top.
  update(i, dt, o) {
    const r = this.list[i];
    mixClean(r.mixer, dt);
    r.root.position.set(o.x, o.y || 0, o.z);
    r.root.rotation.set(0, Math.PI / 2 - o.bodyYaw, 0);
    // Grounded reaches hinge at the hips. Keep whole-body rotation for flight.
    r.pitch = (r.pitch || 0) + ((o.pitch || 0) - (r.pitch || 0)) * Math.min(1, dt * (o.pitchRate || 10));
    const hinge = r.pitch * .70 * (1-THREE.MathUtils.smoothstep(r.pitch,.32,1.12));
    if (Math.abs(r.pitch) > 0.001) r.root.rotateX(r.pitch-hinge);
    r.root.position.y = (o.y || 0) - (o.stance ? o.stance.drop : 0);
    if (r.root.userData.scl) r.root.scale.set(...r.root.userData.scl);
    r.root.updateMatrixWorld(true);
    if (Math.abs(hinge)>.001) {
      const lateral = _e.set(Math.sin(o.bodyYaw),0,-Math.cos(o.bodyYaw));
      rotateBoneWorld(r.bones.spine_01,_q.setFromAxisAngle(lateral,hinge));
    }
    if (o.stance && !globalThis.NOSTANCE) {
      this.stance(r, o, _e.set(Math.cos(o.bodyYaw), 0, Math.sin(o.bodyYaw)));
      // hands out in front unless something else is holding them
      const f = _e.set(Math.cos(o.bodyYaw), 0, Math.sin(o.bodyYaw)), rx = -f.z, rz = f.x, hy = o.stance.hy ?? 0.6, rch = o.stance.reach ?? 0.42;
      if (!o.hl) o.hl = new THREE.Vector3(o.x + f.x * rch - rx * 0.3, hy, o.z + f.z * rch - rz * 0.3);
      if (!o.hr) o.hr = new THREE.Vector3(o.x + f.x * rch + rx * 0.3, hy, o.z + f.z * rch + rz * 0.3);
    }
    // upper body turns toward where the player is looking (side-steps, backpedals)
    let tw = o.faceYaw != null ? -angle(o.bodyYaw, o.faceYaw) : 0;
    tw = Math.max(-1.4, Math.min(1.4, tw));
    r.twist += (tw - r.twist) * Math.min(1, dt * 12);
    if (Math.abs(r.twist) > 0.01) for (const b of ['spine_01', 'spine_02', 'spine_03']) { _q.setFromAxisAngle(_up, r.twist / 3); rotateBoneWorld(r.bones[b], _q); }
    // Resolve the hip hinge before reaching so it cannot pull a hand off its target.
    // The native stride already distributes twist and impact through the
    // spine. Redistributing that curve a second time stiffens the ribs.
    const native = movements[r.cur?.getClip().name];
    if (!native || o.stance || o.step || Math.abs(r.twist) > .01 || o.hl || o.hr || o.fr)
      spreadSpine(r.root, r.bones, r.rest);
    // IK: hands/foot ease in and out so contact never snaps
    const B = r.bones;
    const blend = (k, on) => { r.ik[k] += ((on ? 1 : 0) - r.ik[k]) * Math.min(1, dt * (on ? 16 : 8)); return r.ik[k]; };
    const fwd = _e.set(Math.cos(o.bodyYaw), 0, Math.sin(o.bodyYaw)).clone();
    const wl = blend('hl', !!o.hl), wr = blend('hr', !!o.hr), wf = blend('fr', !!o.fr);
    if (o.hl) r.tl = (r.tl || new THREE.Vector3()).copy(o.hl);
    if (o.hr) r.tr = (r.tr || new THREE.Vector3()).copy(o.hr);
    if (o.fr) r.tf = (r.tf || new THREE.Vector3()).copy(o.fr);
    if (wl > 0.01 && r.tl) twoBone(B.upperarm_l, B.lowerarm_l, B.hand_l, r.tl, _d.copy(fwd).multiplyScalar(-1).add(_c.set(0, -1, 0)).normalize(), wl);
    if (wr > 0.01 && r.tr) twoBone(B.upperarm_r, B.lowerarm_r, B.hand_r, r.tr, _d.copy(fwd).multiplyScalar(-1).add(_c.set(0, -1, 0)).normalize(), wr);
    if (wf > 0.01 && r.tf) twoBone(B.thigh_r, B.calf_r, B.foot_r, r.tf, fwd.clone(), wf);
    if (o.step && !globalThis.NOFEET) this.stepFeet(r, dt, o, fwd); else if (r.feet) r.feet = null;
    // Preserve authored bend planes unless a procedural target changed them.
    const solved = native && Math.max(wl,wr,wf)<=.01 && !o.step && !o.stance;
    clampPose(r.root, r.bones, r.rest, true, solved, r.cur);
    driveCorrectives(r.correctives);
    // Measure the actual sole after IK. Leave upward travel intact on jumps.
    if (r.shoes) {
      r.root.updateMatrixWorld(true);
      r.root.position.y += soleCorrection(soleHeight(r.shoes) - Math.max(0, r.root.position.y), o.stance || o.step ? null : r.cur);
      // a body lying on the mat rests on it, whatever part is lowest
      r.root.position.y -= Math.min(0, lowestPoint(r.root));
    }
    // hit flash
    r.flash = Math.max(0, r.flash - dt * 3);
    if (r.mats[0]) r.mats[0].userData.U.uFlash.value = Math.max(r.flash * 0.8, r.tint || 0);
  }
  // Procedural footwork: feet stay planted on the mat while the body slides, and step
  // (one at a time, with a small lift) when they fall too far behind. Gives a real
  // side-shuffle / backpedal from a crouched stance instead of a forward walk played sideways.
  stepFeet(r, dt, o, fwd) {
    const B = r.bones;
    const S = o.stance || { drop: 0, width: 0.17 };
    fwd = fwd.clone(); const rt = new THREE.Vector3(-fwd.z, 0, fwd.x); // body right
    const rest = (side, out) => { const sg = side === 'l' ? -1 : 1; return out.set(o.x + rt.x * S.width * sg + fwd.x * (sg * 0.06), r.ankleY ?? 0.09, o.z + rt.z * S.width * sg + fwd.z * (sg * 0.06)); };
    if (!r.feet) r.feet = ['l', 'r'].map((s) => ({ s, bone: B['foot_' + s], thigh: B['thigh_' + s], calf: B['calf_' + s], p: rest(s, new THREE.Vector3()), from: new THREE.Vector3(), to: new THREE.Vector3(), t: -1, w: 0 }));
    const vx = o.vx || 0, vz = o.vz || 0, sp = Math.hypot(vx, vz);
    const want = new THREE.Vector3();
    for (const f of r.feet) {
      rest(f.s, want);
      const other = r.feet[0] === f ? r.feet[1] : r.feet[0];
      if (f.t < 0) {
        const d = Math.hypot(want.x - f.p.x, want.z - f.p.z);
        if (d > 0.16 + Math.min(0.1, sp * 0.03) && (other.t < 0 || other.t > other.dur * 0.6)) {
          f.from.copy(f.p); f.to.set(want.x + vx * 0.12, want.y, want.z + vz * 0.12); f.t = 0; f.dur = clampN(0.2 - sp * 0.025, 0.1, 0.2);
        }
      }
      if (f.t >= 0) {
        f.t += dt; const k = Math.min(1, f.t / f.dur);
        f.p.lerpVectors(f.from, f.to, k * k * (3 - 2 * k)); f.p.y = f.to.y + Math.sin(Math.PI * k) * 0.08;
        if (k >= 1) { f.t = -1; f.p.y = f.to.y; }
      }
      f.w = Math.min(1, f.w + dt * 6);
      const sg = f.s === 'l' ? -1 : 1;
      const pole = new THREE.Vector3(fwd.x + rt.x * sg * 0.35, 0.1, fwd.z + rt.z * sg * 0.35).normalize();
      twoBone(f.thigh, f.calf, f.bone, f.p, pole, f.w);
    }
  }
  // A kabaddi ready stance built on the plain standing idle: hips dropped, wide feet,
  // chest leaning in, chin up, hands out in front at waist height.
  stance(r, o, fwd) {
    const S = o.stance, B = r.bones;
    const rt = new THREE.Vector3(-fwd.z, 0, fwd.x);
    _q.setFromAxisAngle(rt, -S.lean); rotateBoneWorld(B.spine_01, _q);
    _q.setFromAxisAngle(rt, S.lean * 0.8); rotateBoneWorld(B.neck_01, _q);
  }
  handPos(i, side, out) { return this.list[i].bones[side === 'l' ? 'hand_l' : 'hand_r'].getWorldPosition(out); }
  bonePos(i, name, out) { return this.list[i].bones[name].getWorldPosition(out); }
  flash(i) { this.list[i].flash = 1; }
}
function clampN(v, a, b) { return Math.max(a, Math.min(b, v)); }
function angle(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
