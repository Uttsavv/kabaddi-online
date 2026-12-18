#!/usr/bin/env node
// Plays every clip the game can show through the game's own pose pipeline
// (fitClip, mixClean, spreadSpine, clampPose, sole correction) and measures each
// frame: joints outside human range, limbs inside the body, parts below the mat,
// two players inside each other and bones that jump between frames.
// `node tools/pose-audit.mjs` prints the report; `--write-baseline` records what is left
// as the ceiling test/pose-audit.test.mjs holds every clip to.
import fs from 'node:fs';
import * as THREE from 'three';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { parse } from '../test/lib/glb.mjs';
import { restFrames, measure, violations, clipFit, fitClip, clampPose, spreadSpine } from '../raid/src/anatomy.js';
import { mixClean } from '../raid/src/clippose.js';
import { movementClips, movements } from '../raid/src/movement.js';
import { soleHeight } from '../raid/src/posture.js';
import { soleCorrection } from '../raid/src/kabaddiPose.js';
import { shapeOf, volumes, depthIn, partOf, lowestPoint, SOLID } from '../raid/src/selfcontact.js';

export const FPS = 30;
// Skin may press this far (metres) into another part's volume before it counts as passing through.
export const DEPTH = 0.02;
// Bones are also tracked at POP_FPS: a step that turns this many degrees more than both
// steps beside it is a snap, not fast motion.
export const POP_FPS = 120, POP_DEG = 10;

const mirror = (n) => n.replace(/_l$/, '_X').replace(/_r$/, '_l').replace(/_X$/, '_r');
const sided = (pairs) => [...new Set(pairs.flatMap(([a, b]) => [[a, b], [mirror(a), mirror(b)]].map((p) => p.join(' '))))].map((p) => p.split(' '));
// [skin of, must stay out of]. Neighbours that share a joint are left out.
export const SELF = sided([
  ['lowerarm_l', 'chest'], ['lowerarm_l', 'belly'], ['hand_l', 'chest'], ['hand_l', 'belly'],
  ['lowerarm_l', 'head'], ['hand_l', 'head'],
  ['lowerarm_l', 'thigh_l'], ['lowerarm_l', 'thigh_r'], ['lowerarm_l', 'calf_l'], ['lowerarm_l', 'calf_r'],
  ['hand_l', 'thigh_l'], ['hand_l', 'thigh_r'], ['hand_l', 'calf_l'], ['hand_l', 'calf_r'],
  ['lowerarm_l', 'lowerarm_r'], ['lowerarm_l', 'upperarm_r'], ['hand_l', 'upperarm_r'], ['hand_l', 'lowerarm_r'],
  ['thigh_l', 'thigh_r'], ['calf_l', 'calf_r'], ['calf_l', 'thigh_r'], ['foot_l', 'calf_r'], ['foot_l', 'foot_r'], ['foot_l', 'thigh_r'],
  ['thigh_l', 'chest'], ['calf_l', 'chest'], ['calf_l', 'belly'], ['foot_l', 'belly'], ['thigh_l', 'head'], ['calf_l', 'head'], ['foot_l', 'chest'], ['foot_l', 'head'],
  ['upperarm_l', 'thigh_l'], ['upperarm_l', 'thigh_r'],
]);
const POPS = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'Head', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r'];

function rigOf(scene) {
  const root = SU.clone(scene), bones = {};
  let body = null;
  root.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh && /SuperHero/i.test(o.name)) body = o; });
  const rest = restFrames(root, bones), names = body.skeleton.bones.map((b) => b.name);
  const si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight, part = [];
  for (let i = 0; i < si.count; i++) {
    let best = -1, w = 0;
    for (let j = 0; j < 4; j++) if (sw.getComponent(i, j) > w) { w = sw.getComponent(i, j); best = si.getComponent(i, j); }
    part.push(w >= 0.5 ? partOf(names[best]) : null);
  }
  return { root, bones, rest, body, part, shoes: root.getObjectByName('Shoes'), fit: clipFit(bones), shape: shapeOf(root) };
}
// The audit's volumes sit a tenth inside the skin the game keeps limbs out of.
const vols = (rig) => volumes(rig.bones, rig.shape, 0.9);
const deepIn = (v, caps) => depthIn(v, 0, caps);

// Skinned vertex positions of the body, by part.
function skin(rig) {
  const { body, part } = rig, out = {};
  body.updateMatrixWorld(true);
  for (let i = 0; i < part.length; i++) if (part[i]) (out[part[i]] ||= []).push(body.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(body.matrixWorld));
  return out;
}

// One game frame of `rig` playing `action`, as raid/src/athletes.js update() does with no IK.
function pose(rig, mixer, action, t) {
  const { root, bones, rest } = rig;
  root.position.set(0, 0, 0);
  action.time = t; mixClean(mixer, 0);
  root.updateMatrixWorld(true);
  const native = movements[action.getClip().name];
  if (!native) spreadSpine(root, bones, rest);
  clampPose(root, bones, rest, true, !!native, action);
  root.updateMatrixWorld(true);
  if (rig.shoes) { root.position.y += soleCorrection(soleHeight(rig.shoes) - Math.max(0, root.position.y), action); root.updateMatrixWorld(true); }
  root.position.y -= Math.min(0, lowestPoint(root)); root.updateMatrixWorld(true);
}

function worse(map, key, v, t) { const w = map.get(key); if (!w || v > w.v) map.set(key, { v, t }); }

/** Deepest point of each [skin, volume] pair, in metres past DEPTH: [[`skin/volume`, metres]]. */
export function selfContacts(rig, pairs = SELF) {
  const vol = vols(rig), verts = skin(rig), out = [];
  for (const [x, y] of pairs) {
    let worst = -Infinity;
    for (const v of verts[x] || []) worst = Math.max(worst, deepIn(v, vol[y]));
    if (worst > DEPTH) out.push([`${x}/${y}`, worst]);
  }
  return out;
}
const lowest = (verts) => Math.min(...Object.values(verts).flat().map((v) => v.y));

/** Every finding on one body: [{ clip, kind, what, amount, t }]. Amounts are degrees or metres. */
export async function audit(bodyFile = 'studio/athlete/roster.glb', { clips: only } = {}) {
  const g = await parse(bodyFile);
  const extra = (await Promise.all(['studio/clips/kabaddi_moves.glb', 'studio/mocap/kabaddi_mocap.glb'].map(parse))).flatMap((x) => x.animations);
  const rig = rigOf(g.scene);
  const basics = movementClips(rig.root);
  const all = [...g.animations, ...extra, ...Object.values(basics)].filter((c) => !only || only.includes(c.name));
  const mixer = new THREE.AnimationMixer(rig.root);
  const findings = [];
  const prev = {}, q = new THREE.Quaternion();
  for (const clip of all) {
    const fitted = movements[clip.name] ? clip : fitClip(clip, rig.fit.ratio, rig.fit.offset);
    mixer.stopAllAction();
    const action = mixer.clipAction(fitted); action.reset().play();
    const range = new Map(), self = new Map(), floor = new Map(), pop = new Map();
    const n = Math.max(2, Math.round(clip.duration * POP_FPS)), steps = [];
    for (let i = 0; i <= n; i++) {
      const t = Math.min(clip.duration - 1e-4, i / POP_FPS);
      pose(rig, mixer, action, t);
      const step = {};
      for (const b of POPS) {
        rig.bones[b].getWorldQuaternion(q);
        if (i) step[b] = q.angleTo(prev[b]) * 180 / Math.PI;
        prev[b] = q.clone();
      }
      steps.push([t, step]);
      if (i % (POP_FPS / FPS)) continue;
      for (const v of violations(measure(rig.root, rig.bones, rig.rest), 0.5)) worse(range, `${v.joint} ${v.part}`, Math.max(v.range[0] - v.value, v.value - v.range[1]), t);
      for (const [k, v] of selfContacts(rig)) worse(self, k, v, t);
      const low = lowest(skin(rig));
      if (low < -DEPTH) worse(floor, 'skin', -low, t);
    }
    for (let i = 2; i < steps.length - 1; i++) for (const b of POPS) {
      const jump = steps[i][1][b] - Math.max(steps[i - 1][1][b], steps[i + 1][1][b]);
      if (jump > POP_DEG) worse(pop, b, jump, steps[i][0]);
    }
    const push = (kind, m, digits) => { for (const [what, { v, t }] of m) findings.push({ clip: clip.name, kind, what, amount: +v.toFixed(digits), t: +t.toFixed(2) }); };
    push('joint range', range, 0); push('limb inside body', self, 3); push('below the mat', floor, 3); push('pop', pop, 0);
    mixer.uncacheAction(fitted); mixer.uncacheClip(fitted);
  }
  return { findings, clips: all.length, shape: rig.shape };
}

/** Players of one multi-actor move placed as the workbench places them: [{ clip, kind, what, amount, t }]. */
export async function auditPairs(bodyFile = 'studio/athlete/roster.glb', { moves: only } = {}) {
  const meta = JSON.parse(fs.readFileSync('workbench/src/clipmeta.json', 'utf8'));
  const travel = JSON.parse(fs.readFileSync('studio/clips/kabaddi_moves_rootmotion.json', 'utf8'));
  const g = await parse(bodyFile), clips = Object.fromEntries((await parse('studio/clips/kabaddi_moves.glb')).animations.map((c) => [c.name, c]));
  const groups = {};
  for (const [name, m] of Object.entries(meta)) if (name.includes('__') && clips[name] && (!only || only.includes(m.move))) (groups[m.move] ||= []).push(name);
  const findings = [];
  for (const [move, names] of Object.entries(groups)) {
    const cast = names.map((name) => {
      const rig = rigOf(g.scene), mixer = new THREE.AnimationMixer(rig.root);
      const action = mixer.clipAction(fitClip(clips[name], rig.fit.ratio, rig.fit.offset)); action.play();
      return { name, role: name.split('__')[1], rig, mixer, action, start: meta[name].start };
    });
    const dur = Math.max(...cast.map((c) => c.action.getClip().duration)), worst = new Map();
    for (let i = 0; i <= Math.round(dur * FPS); i++) {
      const t = i / FPS;
      const posed = cast.map((c) => {
        pose(c.rig, c.mixer, c.action, Math.min(t, c.action.getClip().duration - 1e-4));
        const [x0, z0, yaw] = c.start, [dx, dz, dyaw] = motionAt(travel[c.name], t), y0 = yaw * Math.PI / 180;
        c.rig.root.position.set(x0 - Math.cos(y0) * dx + Math.sin(y0) * dz, c.rig.root.position.y, z0 + Math.sin(y0) * dx + Math.cos(y0) * dz);
        c.rig.root.rotation.set(0, (yaw + dyaw) * Math.PI / 180, 0);
        c.rig.root.updateMatrixWorld(true);
        return { vols: vols(c.rig), verts: skin(c.rig) };
      });
      for (let a = 0; a < cast.length; a++) for (let b = 0; b < cast.length; b++) {
        if (a === b) continue;
        // Grips tangle hands and arms; what no one may be inside is another player's trunk, head or thighs.
        for (const [x, verts] of Object.entries(posed[a].verts)) for (const y of SOLID) {
          const caps = posed[b].vols[y];
          let deep = -Infinity;
          for (let k = 0; k < verts.length; k += 2) deep = Math.max(deep, deepIn(verts[k], caps));
          if (deep > DEPTH) worse(worst, `${cast[a].role} ${x} in ${cast[b].role} ${y}`, deep, t);
        }
      }
    }
    for (const [what, { v, t }] of worst) findings.push({ clip: move, kind: 'players inside each other', what, amount: +v.toFixed(3), t: +t.toFixed(2) });
  }
  return findings;
}
function motionAt(R, t) {
  if (!R) return [0, 0, 0];
  const M = R.motion;
  if (t <= M[0][0]) return M[0].slice(1);
  for (let i = 0; i < M.length - 1; i++) if (M[i + 1][0] >= t) {
    const u = (t - M[i][0]) / (M[i + 1][0] - M[i][0] || 1);
    return [1, 2, 3].map((j) => M[i][j] + (M[i + 1][j] - M[i][j]) * u);
  }
  return M[M.length - 1].slice(1);
}

export const BASELINE = 'test/pose-audit.baseline.json';
export const key = (f) => `${f.clip} | ${f.kind} | ${f.what}`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const write = process.argv.includes('--write-baseline'), body = process.argv.slice(2).find((a) => a.endsWith('.glb')) || 'studio/athlete/roster.glb';
  const { findings, clips } = await audit(body);
  const all = [...findings, ...await auditPairs(body)];
  console.log(`${clips} clips on ${body}: ${all.length} findings`);
  for (const f of all) console.log(`${f.clip}\t${f.kind}\t${f.what}\t${f.amount}\tat ${f.t}s`);
  if (write) {
    fs.writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(all.map((f) => [key(f), f.amount]).sort(([a], [b]) => a.localeCompare(b))), null, 1) + '\n');
    console.log(`wrote ${BASELINE}`);
  }
}
