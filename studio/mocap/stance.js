// Ready stances solved from sports-science targets instead of copied from mocap: knee flexion, the
// trunk-to-shin angle, foot width, centre of mass over the feet, hands and gaze. The result is a set of
// joint positions that driver.js retargets like any mocap frame, plus the feet and hand targets that
// studio/src/moves.js keeps the stance in while a move steps and shuffles.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const D2R = Math.PI / 180;

// Research targets (kabaddi/research/human_modelling_for_athletes.md, section 3): knee 55-62 deg,
// hip 60-75 deg, trunk-shin within +-10 deg, feet 40-75 % of leg length apart, CoM over mid-foot.
export const STANCES = {
  raider: { knee: 58, trunkShin: 6, width: 0.55, stagger: [0.07, -0.07], toeOut: 10, com: 0.5, comFront: 0.5, lumbar: 16,
    hand: { up: 0.14, side: 0.3, reach: 0.86 }, gaze: -6 },
  defender: { knee: 62, trunkShin: 9, width: 0.75, stagger: [0.13, -0.11], toeOut: 12, com: 0.55, comFront: 0.65, lumbar: 16,
    hand: { up: 0.2, side: 0.32, reach: 0.88 }, gaze: 0 },
};

// the rig bones solveStance reads, as UE names
export const STANCE_BONES = ['pelvis', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r',
  'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r'];

// Winter (2009) segment mass fractions
const MASS = { trunk: 0.497, head: 0.081, uparm: 0.028, forearm: 0.016, hand: 0.006, thigh: 0.1, shank: 0.0465, foot: 0.0145 };

function knee(hip, ankle, l1, l2, pole) {
  const d = ankle.clone().sub(hip); const dist = Math.min(l1 + l2 - 1e-4, d.length()); d.normalize();
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return hip.clone().addScaledVector(d, x).addScaledVector(p, h);
}
const ang = (a, b) => a.angleTo(b) / D2R;
const sag = (v) => Math.atan2(v.z, v.y) / D2R; // lean of a vector from vertical, forward positive

// rest: bone name -> world position at the rig's rest (T) pose, character facing +z, left +x, feet on y=0
export function solveStance(rest, spec) {
  const R = (n) => rest[n].clone();
  const L1 = R('thigh_l').distanceTo(R('calf_l')), L2 = R('calf_l').distanceTo(R('foot_l'));
  const legLen = L1 + L2, ankY = (R('foot_l').y + R('foot_r').y) / 2;
  const pelvis0 = R('pelvis');
  const upper = ['spine_03', 'neck_01', 'Head', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r'];
  const off = Object.fromEntries(upper.map((n) => [n, R(n).sub(pelvis0)]));
  const arm = { up: R('upperarm_l').distanceTo(R('lowerarm_l')), fore: R('lowerarm_l').distanceTo(R('hand_l')) };
  const footLen = R('foot_l').distanceTo(R('ball_l'));
  const ballY = (R('ball_l').y + R('ball_r').y) / 2;
  const sides = ['l', 'r'], sg = { l: 1, r: -1 };
  const ankle = {}, ball = {}, toeDir = {};
  sides.forEach((s, i) => {
    toeDir[s] = V(sg[s] * Math.sin(spec.toeOut * D2R), 0, Math.cos(spec.toeOut * D2R));
    ankle[s] = V(sg[s] * spec.width * legLen / 2, ankY, spec.stagger[i]);
    const flat = Math.sqrt(Math.max(0, footLen ** 2 - (ankY - ballY) ** 2));
    ball[s] = ankle[s].clone().addScaledVector(toeDir[s], flat).setY(ballY);
  });
  const H = R('Head').y + 0.1 * legLen; // standing height, close enough for ratios
  let py = pelvis0.y - 0.15, pz = 0, tau = 20;
  let S, m;
  for (let it = 0; it < 600; it++) {
    // the pelvis tips a little less than the chest: the low back flattens instead of arching (neutral spine)
    const pel = V(0, py, pz), rot = (a) => new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a * D2R);
    const low = rot(tau - spec.lumbar / 2), high = rot(tau + spec.lumbar / 2);
    const P = (n) => off[n].clone().applyQuaternion(low).add(pel);
    const chest = P('spine_03'), U = (n) => off[n].clone().sub(off.spine_03).applyQuaternion(high).add(chest);
    S = { hips: pel.clone(), chest, neck: U('neck_01'), lsh: U('clavicle_l'), rsh: U('clavicle_r'), larm: U('upperarm_l'), rarm: U('upperarm_r'), lup: P('thigh_l'), rup: P('thigh_r') };
    // the head keeps its rest set on the neck, pitched so the eyes look `gaze` degrees above level
    S.head = S.neck.clone().add(off.Head.clone().sub(off.neck_01).applyAxisAngle(V(1, 0, 0), -spec.gaze * D2R));
    const kneeF = {}, shin = {};
    for (const s of sides) {
      S[s + 'foot'] = ankle[s].clone(); S[s + 'toe'] = ball[s].clone();
      S[s + 'leg'] = knee(S[s + 'up'], ankle[s], L1, L2, toeDir[s]);
      kneeF[s] = 180 - ang(S[s + 'up'].clone().sub(S[s + 'leg']), ankle[s].clone().sub(S[s + 'leg']));
      shin[s] = sag(S[s + 'leg'].clone().sub(ankle[s]));
      // hands: in front at the spec height, elbows bent so the hand sits `reach` of the arm's length away
      const sh = S[s + 'arm'], y = py + spec.hand.up, x = sg[s] * spec.hand.side;
      const d = spec.hand.reach * (arm.up + arm.fore), dz = Math.sqrt(Math.max(0, d * d - (y - sh.y) ** 2 - (x - sh.x) ** 2));
      S[s + 'hand'] = V(x, y, sh.z + dz);
      S[s + 'fore'] = knee(sh, S[s + 'hand'], arm.up, arm.fore, V(sg[s] * 0.4, -1, -0.3).normalize());
    }
    const kMean = (kneeF.l + kneeF.r) / 2, shinMean = (shin.l + shin.r) / 2;
    // centre of mass (segment midpoints) and where it should be: between ankle and ball, weighted to the front foot
    const mid = (a, b) => S[a].clone().add(S[b]).multiplyScalar(0.5);
    let com = V(), M = 0; const add = (p, w) => { com.addScaledVector(p, w); M += w; };
    add(mid('hips', 'neck'), MASS.trunk); add(S.head, MASS.head);
    for (const s of sides) {
      add(mid(s + 'arm', s + 'fore'), MASS.uparm); add(mid(s + 'fore', s + 'hand'), MASS.forearm); add(S[s + 'hand'], MASS.hand);
      add(mid(s + 'up', s + 'leg'), MASS.thigh); add(mid(s + 'leg', s + 'foot'), MASS.shank); add(mid(s + 'foot', s + 'toe'), MASS.foot);
    }
    com.multiplyScalar(1 / M);
    const front = ankle.l.z >= ankle.r.z ? 'l' : 'r', back = front === 'l' ? 'r' : 'l';
    const sup = (s) => ankle[s].z + spec.com * (ball[s].z - ankle[s].z);
    const want = spec.comFront * sup(front) + (1 - spec.comFront) * sup(back);
    tau += 0.3 * (shinMean + spec.trunkShin - tau);
    py += 0.0015 * (kMean - spec.knee);
    pz -= 0.5 * (com.z - want);
    const thigh = (s) => S[s + 'leg'].clone().sub(S[s + 'up']);
    const trunkV = S.neck.clone().sub(S.hips);
    m = { knee: kMean, hip: sides.map((s) => 180 - ang(trunkV.clone().setX(0), thigh(s).setX(0))).reduce((a, b) => a + b) / 2, trunk: tau, shin: shinMean,
      trunkShin: tau - shinMean, comError: com.z - want, handHeight: S.lhand.y / H, width: spec.width, elbow: 180 - ang(S.larm.clone().sub(S.lfore), S.lhand.clone().sub(S.lfore)) };
  }
  // feet and hands for the moves (studio/src/moves.js), in the player's frame around the hips: [right, up, forward]
  const z0 = S.hips.z, r3 = (v) => Math.round(v * 1000) / 1000;
  const feet = [[r3(-ankle.l.x), r3(ankle.l.z - z0)], [r3(-ankle.r.x), r3(ankle.r.z - z0)]];
  const hands = { l: [r3(-S.lhand.x), r3(S.lhand.y), r3(S.lhand.z - z0)], r: [r3(-S.rhand.x), r3(S.rhand.y), r3(S.rhand.z - z0)] };
  return { S, feet, hands, metrics: m };
}
