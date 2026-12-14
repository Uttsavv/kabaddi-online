// Kabaddi moves built from the 28 generic mocap clips. Coordinates: metres on
// the mat. The raider usually starts at x=0 facing +x (yaw 90), defenders face
// -x (yaw -90). Root keys: [t, x, z, yawDeg, y, ease]. IK targets:
//   {l:[right, up, fwd]}         a point in the player's own frame (up is above the mat)
//   {a:i, b:'bone', o:[r,u,f]}   a bone of player i (or self), offset in that player's frame
//   {g:[x, z, lift]}             a spot on the mat
//   {mid:[i,j], y}               halfway between two players (linked hands)
// A key whose target is 0 means "let go".
export * from './moves_base.js';

const ST = [['Idle_Loop', 0.45], ['Crouch_Idle_Loop', 0.55]]; // half-crouch kabaddi stance
const LOW = [['Idle_Loop', 0.3], ['Crouch_Idle_Loop', 0.7]];
const LEAN = { spine_01: [8, 0, 0], spine_02: [10, 0, 0], Head: [-14, 0, 0] };
const DLEAN = { spine_01: [12, 0, 0], spine_02: [8, 0, 0], neck_01: [-12, 0, 0], Head: [-28, 0, 0] };
const FEET = { stance: [[-0.2, 0.1], [0.2, -0.1]] };
const DFEET = { stance: [[-0.27, 0.12], [0.27, -0.08]] };
const RL = (t) => [t, { l: [-0.36, 0.95, 0.42] }], RR = (t) => [t, { l: [0.36, 0.95, 0.42] }];
const DR = (t) => [t, { l: [-0.34, 0.82, 0.5] }], DRR = (t) => [t, { l: [0.34, 0.82, 0.5] }];
const R = (o) => ({ name: 'Raider', team: 0, ...o });
const D = (o) => ({ name: 'Defender', team: 1, ...o });
const clapKeys = (side, n, dt, t0 = 0, h = 1.2, f = 0.36) => { const k = []; for (let i = 0; i <= n; i++) k.push([t0 + i * dt, { l: [side * (i % 2 ? 0.02 : 0.22), h + (i % 2 ? 0.04 : 0), f + (i % 2 ? 0.03 : 0)] }]); return k; };

const M = [];
const add = (m) => { M.push(m); return m; };
const MID = (x, len = 7) => ({ x, len, label: 'Midline', c: '#ffffff' });
const BAULK = (x) => ({ x, len: 7, label: 'Baulk line', c: '#dfe6f0' });
const BONUS = (x) => ({ x, len: 7, label: 'Bonus line', c: '#ffd23f' });

// ================================================================ characters
add({ id: 'char-lineup', name: 'Body types line-up', group: 'chars', dur: 3, tags: true, cam: 'side',
  real: 'PKL players play under an 85 kg cap, so nobody is huge: lean wrestlers and sprinters. Three raider builds (tall reacher, low dodger, power raider) and two defender builds (corner, cover). Change team colours and skin tone in Look.',
  actors: [
    R({ name: 'Tall reacher', build: 'tall', seq: [[0, 'Idle_Loop']], root: [[0, -2.4, 0, 0]] }),
    R({ name: 'Low dodger', build: 'dodger', seq: [[0, 'Idle_Loop', { from: 0.7 }]], root: [[0, -1.2, 0, 0]], skinD: -0.2 }),
    R({ name: 'Power raider', build: 'power', seq: [[0, 'Idle_FoldArms_Loop']], root: [[0, 0, 0, 0]], skinD: 0.15 }),
    D({ name: 'Corner', build: 'corner', seq: [[0, 'Idle_FoldArms_Loop', { from: 1 }]], root: [[0, 1.2, 0, 0]], skinD: -0.1 }),
    D({ name: 'Cover', build: 'cover', seq: [[0, 'Idle_Loop', { from: 1.4 }]], root: [[0, 2.4, 0, 0]], skinD: 0.25 }),
  ] });
add({ id: 'char-turntable', name: 'Turntable', group: 'chars', dur: 8, cam: 'close',
  real: 'One player turning slowly so you can check the model, kit colours and outline from every side.',
  actors: [R({ seq: [[0, 'Idle_Loop']], root: [[0, 0, 0, 0], [8, 0, 0, 360]] })] });

// ================================================================ base
add({ id: 'idle-raider-walkin', name: 'Raider walk-in', group: 'base', dur: 4.2, cam: 'side', lines: [MID(-2.2)],
  real: 'Walks to the midline calm and upright, crosses it, slaps both thighs and drops into the ready crouch. The chant ("kabaddi, kabaddi") runs the whole raid.',
  actors: [R({
    seq: [[0, 'Walk_Loop', { speed: 1.1 }], [1.5, ST, { fade: 0.4 }]],
    root: [[0, -3.6, 0, 90], [1.5, -1.71, 0, 90], [2.0, -1.45, 0, 90, -0.02, 'o'], [4.2, -1.45, 0, 90, -0.02]],
    feet: { ...FEET, from: 1.45, ramp: 0.25 },
    pose: [[0, {}], [1.7, {}], [2.3, LEAN], [4.2, LEAN]],
    ik: {
      hl: [[2.0, 0], [2.4, { b: 'thigh_l', o: [0, -0.2, 0.12] }], [2.55, { l: [-0.3, 0.95, 0.3] }], [2.75, { b: 'thigh_l', o: [0, -0.2, 0.12] }], RL(3.0), RL(4.2)],
      hr: [[2.0, 0], [2.4, { b: 'thigh_r', o: [0, -0.2, 0.12] }], [2.55, { l: [0.3, 0.95, 0.3] }], [2.75, { b: 'thigh_r', o: [0, -0.2, 0.12] }], RR(3.0), RR(4.2)],
    },
  })] });

add({ id: 'idle-raider-prowl', name: 'Raider prowl (ready stance)', group: 'base', dur: 3, cam: 'tq', vs: 'game-stance',
  real: 'Knees bent, hips low, chest forward, both hands out at waist height with open palms. Small shuffling steps all the time, weight shifting side to side every 0.3 to 0.5 s. Eyes up on the defence.',
  actors: [R({
    seq: [[0, ST]],
    root: [[0, 0, 0, 90], [0.4, 0.05, 0.28, 90, -0.03, 's'], [0.75, 0.05, 0.28, 90, -0.03], [1.25, -0.05, -0.22, 90, -0.04, 's'], [1.55, -0.05, -0.22, 90, -0.04], [2.1, 0.1, 0.05, 90, -0.02, 's'], [3, 0, 0, 90, 0, 's']],
    feet: { ...FEET, stride: 0.17 }, osc: { bob: [0.025, 2.6] },
    pose: [[0, { ...LEAN, Head: [-14, 10, 0] }], [0.8, { ...LEAN, Head: [-14, -12, 0] }], [1.6, { ...LEAN, Head: [-14, 14, 0] }], [2.4, { ...LEAN, Head: [-14, -6, 0] }], [3, { ...LEAN, Head: [-14, 10, 0] }]],
    ik: { hl: [RL(0), [0.5, { l: [-0.4, 1.0, 0.36] }], [1.1, { l: [-0.34, 0.9, 0.46] }], RL(3)], hr: [RR(0), [0.5, { l: [0.33, 0.9, 0.46] }], [1.1, { l: [0.4, 1.0, 0.36] }], RR(3)] },
  })] });

add({ id: 'raider-feint', name: 'Raider feint (left, then right)', group: 'base', dur: 2.4, cam: 'tq',
  real: 'A sharp dip of hip and shoulder one way with a half step, then straight back the other way. It takes 0.2 to 0.3 s and is meant to pull the corner out of position.',
  actors: [R({
    seq: [[0, ST]],
    root: [[0, 0, 0, 90], [0.5, 0, 0, 90], [0.72, 0.08, -0.38, 90, -0.09, 'o'], [0.9, 0.05, -0.3, 90, -0.06], [1.12, 0.12, 0.3, 90, -0.09, 's'], [1.35, 0.1, 0.25, 90, -0.05], [2.4, 0, 0, 90, 0, 's']],
    feet: { ...FEET, stride: 0.16, dur: 0.12 },
    pose: [[0.5, LEAN], [0.72, { ...LEAN, spine_01: [14, 0, -12], spine_02: [14, 8, -10] }], [0.9, LEAN], [1.12, { ...LEAN, spine_01: [14, 0, 12], spine_02: [14, -8, 10] }], [1.4, LEAN]],
    ik: { hl: [RL(0), RL(0.5), [0.72, { l: [-0.5, 0.75, 0.38] }], [1.12, { l: [-0.25, 1.0, 0.45] }], RL(1.5)], hr: [RR(0), RR(0.5), [0.72, { l: [0.25, 1.0, 0.45] }], [1.12, { l: [0.5, 0.75, 0.38] }], RR(1.5)] },
  })] });

add({ id: 'idle-def-ready', name: 'Defender ready', group: 'base', dur: 2.6, cam: 'tq',
  real: 'Wide stance, knees bent, weight on the front foot, upper body leaning in, neck up and eyes on the raider, arms forward.',
  actors: [D({
    seq: [[0, LOW]],
    root: [[0, 0, 0, -90, -0.02], [0.7, 0.04, 0.18, -90, -0.04, 's'], [1.4, 0.04, -0.15, -90, -0.04, 's'], [2.6, 0, 0, -90, -0.02, 's']],
    feet: { ...DFEET, stride: 0.2 }, osc: { bob: [0.02, 1.6] },
    pose: [[0, DLEAN], [2.6, DLEAN]],
    ik: { hl: [DR(0), [1.0, { l: [-0.36, 0.86, 0.46] }], DR(2.6)], hr: [DRR(0), [1.0, { l: [0.3, 0.8, 0.54] }], DRR(2.6)] },
  })] });

add({ id: 'def-chain-shuffle', name: 'Linked chain shuffle', group: 'base', dur: 3.2, cam: 'tq', vs: 'game-chain', lines: [BAULK(-0.9)],
  real: 'Three defenders hold wrists and move sideways together in a low crouch, keeping the gap and mirroring the raider. Nobody chases alone.',
  actors: (() => {
    const path = (x, z0) => [[0, x, z0, x > 0 ? -90 : 90, -0.03], [0.9, x, z0 + 0.7, x > 0 ? -90 : 90, -0.05, 's'], [1.2, x, z0 + 0.7, x > 0 ? -90 : 90, -0.05], [2.3, x, z0 - 0.45, x > 0 ? -90 : 90, -0.05, 's'], [3.2, x, z0, x > 0 ? -90 : 90, -0.03, 's']];
    const r = R({ seq: [[0, ST]], root: path(-0.4, 0), feet: FEET, pose: [[0, LEAN]], ik: { hl: [RL(0)], hr: [RR(0)] } });
    const ds = [-0.95, 0, 0.95].map((z, i) => D({ name: ['Left corner', 'Cover', 'Right corner'][i], seq: [[0, LOW]], root: path(1.3, z), feet: { ...DFEET, stride: 0.2 }, pose: [[0, DLEAN]], ik: {} }));
    // facing -x a defender's right hand points to -z: link 1.hl+2.hr and 2.hl+3.hr (actor 0 is the raider)
    ds[0].ik.hl = [[0, { mid: [1, 2], y: 0.82 }]]; ds[1].ik.hr = [[0, { mid: [1, 2], y: 0.82 }]];
    ds[1].ik.hl = [[0, { mid: [2, 3], y: 0.82 }]]; ds[2].ik.hr = [[0, { mid: [2, 3], y: 0.82 }]];
    ds[0].ik.hr = [DRR(0)]; ds[2].ik.hl = [DR(0)];
    return [r, ...ds];
  })() });

// ================================================================ raiding
add({ id: 'raid-hand-touch', name: 'Hand touch', group: 'raid', dur: 2.2, cam: 'side', vs: 'game-hand-touch',
  real: 'Lean in, a quick dab of the palm at the defender\'s arm or shoulder, and snap back. About 0.25 s to reach and 0.2 s to return. The legs stay under the body; the chest and arm do the reaching.',
  actors: [
    R({ seq: [[0, ST]],
      root: [[0, 0, 0, 90], [0.35, 0, 0, 90], [0.6, 0.38, 0, 90, -0.08, 'o'], [0.78, 0.4, 0, 90, -0.08], [1.05, -0.05, 0, 90, -0.02, 's'], [2.2, 0, 0, 90, 0, 's']],
      feet: { ...FEET, stride: 0.22 },
      pose: [[0, LEAN], [0.35, LEAN], [0.6, { spine_01: [16, 0, 0], spine_02: [18, -10, 0], Head: [-20, 0, 0] }], [0.8, { spine_01: [16, 0, 0], spine_02: [18, -10, 0], Head: [-20, 0, 0] }], [1.1, LEAN]],
      ik: { hl: [RL(0), RL(0.35), [0.6, { l: [-0.42, 1.05, 0.2] }], RL(1.1)], hr: [RR(0), RR(0.35), [0.6, { a: 1, b: 'lowerarm_l', o: [0, 0.02, -0.06] }], [0.78, { a: 1, b: 'lowerarm_l', o: [0, 0.02, -0.06] }], [1.05, { l: [0.3, 1.0, 0.35] }], RR(1.3)] } }),
    D({ seq: [[0, LOW]],
      root: [[0, 1.35, 0, -90, -0.03], [0.7, 1.35, 0, -90, -0.03], [1.0, 1.6, 0, -90, -0.05, 'o'], [2.2, 1.35, 0, -90, -0.03, 's']],
      feet: DFEET, pose: [[0, DLEAN], [0.7, DLEAN], [0.85, { spine_01: [-4, 0, 0], spine_02: [-6, 0, 0], Head: [-8, 0, 0] }], [1.3, DLEAN]],
      ik: { hl: [DR(0), DR(0.7), [0.85, { l: [-0.3, 1.05, 0.3] }], DR(1.4)], hr: [DRR(0), DRR(0.7), [0.85, { l: [0.36, 0.95, 0.35] }], DRR(1.4)] } }),
  ] });

add({ id: 'raid-running-hand-touch', name: 'Running hand touch', group: 'raid', dur: 2.2, cam: 'tq', lines: [MID(-2.4)],
  real: 'Run across the mat, stretch the whole arm to tag a defender who is backing off, and sprint straight home. The arm reaches while the legs keep running.',
  actors: [
    R({ seq: [[0, 'Jog_Fwd_Loop'], [1.05, 'Sprint_Loop', { fade: 0.3, speed: 0.75 }]],
      root: [[0, 0.1, -2.2, 0], [0.62, 0.2, -0.1, 0], [0.92, -0.25, 0.55, -55, 0, 's'], [1.25, -1.1, 0.9, -80], [2.2, -3.6, 1.2, -90]],
      pose: [[0, {}], [0.45, {}], [0.62, { spine_02: [5, 15, -14], Head: [0, 20, 0] }], [0.9, {}]],
      ik: { hl: [[0.4, 0], [0.62, { a: 1, b: 'upperarm_l' }], [0.72, { a: 1, b: 'upperarm_l' }], [0.95, 0]] } }),
    D({ seq: [[0, LOW], [1.1, 'Jog_Fwd_Loop', { fade: 0.3 }]],
      root: [[0, 1.05, 0.2, -90, -0.03], [0.8, 1.4, 0.2, -110, -0.05, 'o'], [1.1, 1.3, 0.3, -120], [2.2, -0.6, 1.0, -110]],
      feet: { ...DFEET, to: 1.15 }, pose: [[0, DLEAN], [1.1, DLEAN], [1.4, {}]],
      ik: { hl: [DR(0), DR(0.9), [1.2, 0]], hr: [DRR(0), DRR(0.9), [1.2, 0]] } }),
  ] });

add({ id: 'raid-turning-hand-touch', name: 'Turning hand touch', group: 'raid', dur: 2.2, cam: 'tq',
  real: 'Spin on the planted foot while the trailing arm sweeps across a defender, then spin out and go home.',
  actors: [
    R({ seq: [[0, ST], [1.15, 'Jog_Fwd_Loop', { fade: 0.25 }]],
      root: [[0, 0.1, 0, 90], [0.35, 0.15, 0, 90], [0.85, 0.25, 0.05, 270, -0.06, 's'], [1.15, 0.0, 0.05, 270], [2.2, -2.4, 0.05, 270]],
      feet: { ...FEET, to: 1.15, stride: 0.2, dur: 0.12 },
      pose: [[0, LEAN], [0.35, LEAN], [0.6, { spine_01: [14, 0, 10], spine_02: [14, 0, 12] }], [1.0, LEAN], [1.3, {}]],
      ik: { hl: [RL(0), RL(0.35), [1.1, 0]], hr: [RR(0), RR(0.35), [0.5, { l: [0.85, 1.15, 0.1] }], [0.85, { l: [0.8, 1.1, -0.2] }], [1.1, 0]] } }),
    D({ seq: [[0, LOW]],
      root: [[0, 1.25, 0, -90, -0.03]], feet: DFEET, pose: [[0, DLEAN]], ik: { hl: [DR(0)], hr: [DRR(0)] } }),
  ] });

add({ id: 'raid-toe-touch', name: 'Toe touch', group: 'raid', dur: 2.2, cam: 'side', vs: 'game-toe-touch',
  real: 'From a safe distance, drop low under the defenders\' hands and flick the leg straight out to tap a defender\'s foot with the toe, then pull back. The chest leans back to balance the long leg.',
  actors: [
    R({ seq: [[0, ST], [0.4, LOW, { fade: 0.2 }], [1.15, ST, { fade: 0.3 }]],
      root: [[0, 0, 0, 90], [0.35, 0, 0, 90], [0.62, 0.18, 0, 90, -0.16, 'o'], [0.8, 0.18, 0, 90, -0.16], [1.1, 0, 0, 90, -0.02, 's'], [2.2, 0, 0, 90]],
      feet: { ...FEET, stride: 0.26 },
      pose: [[0, LEAN], [0.35, LEAN], [0.62, { spine_01: [-12, 0, 0], spine_02: [-6, 0, 0], Head: [10, 0, 0] }], [0.82, { spine_01: [-12, 0, 0], spine_02: [-6, 0, 0], Head: [10, 0, 0] }], [1.15, LEAN]],
      ik: {
        fr: [[0.35, 0], [0.62, { a: 1, b: 'foot_l', o: [0, 0.02, 0.12] }], [0.8, { a: 1, b: 'foot_l', o: [0, 0.02, 0.12] }], [1.05, 0]],
        hl: [RL(0), RL(0.35), [0.62, { l: [-0.6, 1.0, -0.05] }], [0.82, { l: [-0.6, 1.0, -0.05] }], RL(1.15)],
        hr: [RR(0), RR(0.35), [0.62, { l: [0.55, 1.1, 0.1] }], [0.82, { l: [0.55, 1.1, 0.1] }], RR(1.15)],
      } }),
    D({ seq: [[0, LOW]], root: [[0, 1.12, 0, -90, -0.03], [0.75, 1.12, 0, -90, -0.03], [1.0, 1.32, 0, -90, -0.04, 'o'], [2.2, 1.12, 0, -90, -0.03, 's']], feet: DFEET,
      pose: [[0, DLEAN], [0.72, DLEAN], [0.85, { ...DLEAN, Head: [20, 0, 0] }], [1.4, DLEAN]], ik: { hl: [DR(0)], hr: [DRR(0)] } }),
  ] });

add({ id: 'raid-bonus', name: 'Bonus (foot past the line)', group: 'raid', dur: 3.2, cam: 'side', lines: [BAULK(-0.1), BONUS(0.95)],
  real: 'Only with 6 or more defenders. One foot lands past the bonus line while the other foot is in the air at that moment, then he retreats. A one-leg balance pose with the arms wide.',
  actors: [R({
    seq: [[0, ST]],
    root: [[0, -0.9, 0, 90], [0.8, 0.3, 0, 90, -0.03], [1.1, 0.48, 0, 90, -0.14, 'o'], [1.5, 0.48, 0, 90, -0.14], [1.85, 0.3, 0, 90, -0.03, 's'], [3.2, -0.9, 0, 90, 0]],
    feet: { ...FEET, stride: 0.26 },
    pose: [[0, LEAN], [0.8, LEAN], [1.1, { spine_01: [12, 0, 0], spine_02: [16, 0, 0], Head: [-18, 0, 0] }], [1.5, { spine_01: [12, 0, 0], spine_02: [16, 0, 0], Head: [-18, 0, 0] }], [1.9, LEAN]],
    kneePole: { fl: [0, -0.4, 1] },
    ik: {
      fr: [[0.8, 0], [1.1, { g: [1.18, 0.12] }], [1.5, { g: [1.18, 0.12] }], [1.8, 0]],
      fl: [[0.8, 0], [1.1, { l: [-0.12, 0.42, -0.5] }], [1.5, { l: [-0.12, 0.42, -0.5] }], [1.8, 0]],
      hl: [RL(0), RL(0.8), [1.1, { l: [-0.78, 1.2, 0.0] }], [1.5, { l: [-0.78, 1.2, 0.0] }], RL(1.9)],
      hr: [RR(0), RR(0.8), [1.1, { l: [0.78, 1.25, 0.05] }], [1.5, { l: [0.78, 1.25, 0.05] }], RR(1.9)],
    },
  })] });

add({ id: 'raid-side-kick', name: 'Side kick', group: 'raid', dur: 2, cam: 'front',
  real: 'Kick sideways to touch a defender while the hips and balance stay over the standing leg. The body tilts away from the kick.',
  actors: [
    R({ seq: [[0, ST]], root: [[0, 0, 0, 90], [0.4, 0, 0, 90], [0.65, 0, -0.12, 90, -0.1, 'o'], [0.85, 0, -0.12, 90, -0.1], [1.15, 0, 0, 90, 0, 's']],
      feet: FEET, kneePole: { fl: [-1, 0.2, 0.3] },
      pose: [[0, LEAN], [0.4, LEAN], [0.65, { spine_01: [6, 0, 16], spine_02: [6, 0, 12], Head: [-8, 0, -14] }], [0.85, { spine_01: [6, 0, 16], spine_02: [6, 0, 12], Head: [-8, 0, -14] }], [1.15, LEAN]],
      ik: { fl: [[0.4, 0], [0.65, { a: 1, b: 'foot_r', o: [0, 0.03, 0.1] }], [0.85, { a: 1, b: 'foot_r', o: [0, 0.03, 0.1] }], [1.1, 0]],
        hl: [RL(0), RL(0.4), [0.65, { l: [-0.45, 1.25, 0.2] }], [0.85, { l: [-0.45, 1.25, 0.2] }], RL(1.15)], hr: [RR(0), RR(0.4), [0.65, { l: [0.6, 0.95, 0.1] }], [0.85, { l: [0.6, 0.95, 0.1] }], RR(1.15)] } }),
    D({ seq: [[0, LOW]], root: [[0, 0.15, -1.05, 180, -0.03], [0.75, 0.15, -1.05, 180, -0.03], [1.0, 0.15, -1.3, 180, -0.04, 'o'], [2, 0.15, -1.05, 180, -0.03, 's']], feet: DFEET,
      pose: [[0, DLEAN], [0.75, DLEAN], [0.85, { ...DLEAN, Head: [20, 0, 0] }], [1.3, DLEAN]], ik: { hl: [DR(0)], hr: [DRR(0)] } }),
  ] });

add({ id: 'raid-back-kick', name: 'Back kick (mule kick)', group: 'raid', dur: 2, cam: 'side',
  real: 'With his back to the defence, the raider tips forward and kicks straight backward to touch the defender chasing him.',
  actors: [
    R({ seq: [[0, ST]], root: [[0, 0.1, 0, -90], [0.35, 0.1, 0, -90], [0.6, 0.18, 0, -90, -0.1, 'o'], [0.8, 0.18, 0, -90, -0.1], [1.1, 0.1, 0, -90, 0, 's']],
      feet: FEET, kneePole: { fr: [0, -1, -0.2] },
      pose: [[0, LEAN], [0.35, LEAN], [0.6, { spine_01: [26, 0, 0], spine_02: [22, 0, 0], Head: [-30, 0, 0] }], [0.8, { spine_01: [26, 0, 0], spine_02: [22, 0, 0], Head: [-30, 0, 0] }], [1.1, LEAN]],
      ik: { fr: [[0.35, 0], [0.6, { a: 1, b: 'calf_l', o: [0, -0.05, 0.12] }], [0.8, { a: 1, b: 'calf_l', o: [0, -0.05, 0.12] }], [1.05, 0]],
        hl: [RL(0), RL(0.35), [0.6, { l: [-0.3, 0.55, 0.5] }], [0.8, { l: [-0.3, 0.55, 0.5] }], RL(1.1)], hr: [RR(0), RR(0.35), [0.6, { l: [0.3, 0.55, 0.5] }], [0.8, { l: [0.3, 0.55, 0.5] }], RR(1.1)] } }),
    D({ seq: [[0, LOW]], root: [[0, 1.2, 0, -90, -0.03], [0.7, 1.2, 0, -90, -0.03], [0.95, 1.45, 0, -90, -0.04, 'o'], [2, 1.2, 0, -90, -0.03, 's']], feet: DFEET,
      pose: [[0, DLEAN], [0.7, DLEAN], [0.8, { spine_01: [-4, 0, 0], spine_02: [-4, 0, 0] }], [1.3, DLEAN]], ik: { hl: [DR(0)], hr: [DRR(0)] } }),
  ] });

add({ id: 'raid-scorpion-kick', name: 'Scorpion kick', group: 'raid', dur: 2.4, cam: 'side',
  real: 'Turn away from a crouching defender and curl one leg back, up and over your own body, to touch him like a sting. It is done from far away, so it is safe.',
  actors: [
    R({ seq: [[0, ST], [0.45, LOW, { fade: 0.25 }], [1.3, ST, { fade: 0.35 }]],
      root: [[0, 0, 0, -90], [0.45, 0, 0, -90], [0.8, 0.1, 0, -90, -0.08, 'o'], [1.1, 0.1, 0, -90, -0.08], [1.5, 0, 0, -90, 0, 's']],
      feet: { ...FEET }, kneePole: { fr: [0, -1, 0.3] },
      pose: [[0, LEAN], [0.45, LEAN], [0.8, { spine_01: [40, 0, 0], spine_02: [30, 0, 0], Head: [-40, 0, 0] }], [1.1, { spine_01: [40, 0, 0], spine_02: [30, 0, 0], Head: [-40, 0, 0] }], [1.5, LEAN]],
      ik: { fr: [[0.45, 0], [0.8, { a: 1, b: 'Head', o: [0, 0.1, -0.02] }], [1.05, { a: 1, b: 'Head', o: [0, 0.1, -0.02] }], [1.4, 0]],
        hl: [RL(0), RL(0.45), [0.8, { l: [-0.28, 0.12, 0.5] }], [1.1, { l: [-0.28, 0.12, 0.5] }], RL(1.5)], hr: [RR(0), RR(0.45), [0.8, { l: [0.28, 0.12, 0.5] }], [1.1, { l: [0.28, 0.12, 0.5] }], RR(1.5)] } }),
    D({ seq: [[0, LOW]], root: [[0, 0.98, 0, -90, -0.2]], feet: DFEET,
      pose: [[0, DLEAN]], ik: { hl: [DR(0)], hr: [DRR(0)] } }),
  ] });

add({ id: 'raid-dubki', name: 'Dubki (duck under the chain)', group: 'raid', dur: 2.6, cam: 'tq', vs: 'game-dubki', lines: [MID(-1.6)],
  real: 'Squat and pass underneath the linked arms of a chain toward the midline. Low and diving; one hand can touch the mat and it can end on hands and knees. Used against a super-tackle setup.',
  actors: [
    R({ seq: [[0, ST], [0.3, 'Jog_Fwd_Loop', { fade: 0.15 }], [0.75, 'Crouch_Fwd_Loop', { speed: 1.9, fade: 0.15 }], [1.55, 'Jog_Fwd_Loop', { fade: 0.2 }]],
      root: [[0, 2.6, 0, -90], [0.3, 2.5, 0, -90], [0.75, 1.75, 0, -90], [1.15, 1.0, 0, -90, -0.18, 'o'], [1.55, 0.25, 0, -90, -0.05], [2.6, -2.2, 0, -90]],
      feet: { ...FEET, to: 0.3 },
      pose: [[0, LEAN], [0.6, {}], [0.85, { spine_01: [22, 0, 0], spine_02: [24, 0, 0], Head: [-30, 0, 0] }], [1.35, { spine_01: [22, 0, 0], spine_02: [24, 0, 0], Head: [-30, 0, 0] }], [1.7, {}]],
      ik: { hl: [RL(0), [0.3, 0], [0.95, 0], [1.1, { g: [0.95, -0.12, 0] }], [1.2, { g: [0.95, -0.12, 0] }], [1.4, 0]], hr: [RR(0), [0.3, 0]] } }),
    D({ name: 'Left cover', seq: [[0, ST], [1.25, 'Jog_Fwd_Loop', { fade: 0.3 }]], root: [[0, 1.05, -0.42, 90, -0.02], [1.1, 1.05, -0.42, 90, -0.02], [1.3, 1.0, -0.42, -90], [2.6, -0.6, -0.2, -90]],
      feet: { ...DFEET, to: 1.25 }, pose: [[0, {}], [1.0, {}], [1.2, { spine_02: [10, 0, 0] }], [1.5, {}]],
      ik: { hr: [[0, { mid: [1, 2], y: 1.15 }], [1.05, { mid: [1, 2], y: 1.0 }], [1.25, 0]], hl: [[0, { l: [-0.3, 0.95, 0.35] }], [1.25, 0]] } }),
    D({ name: 'Right cover', seq: [[0, ST], [1.3, 'Jog_Fwd_Loop', { fade: 0.3 }]], root: [[0, 1.05, 0.42, 90, -0.02], [1.15, 1.05, 0.42, 90, -0.02], [1.35, 1.0, 0.42, -90], [2.6, -0.4, 0.3, -90]],
      feet: { ...DFEET, to: 1.3 }, pose: [[0, {}], [1.0, {}], [1.2, { spine_02: [10, 0, 0] }], [1.5, {}]],
      ik: { hl: [[0, { mid: [1, 2], y: 1.15 }], [1.05, { mid: [1, 2], y: 1.0 }], [1.25, 0]], hr: [[0, { l: [0.3, 0.95, 0.35] }], [1.25, 0]] } }),
  ] });

add({ id: 'raid-frog-jump', name: 'Frog jump', group: 'raid', dur: 2.4, cam: 'side', lines: [MID(-2.2)],
  real: 'Leap over a defender diving in low and push off his back with both hands in mid-air to get over, then keep running home.',
  actors: [
    R({ seq: [[0, 'Jog_Fwd_Loop'], [0.4, 'NinjaJump_Start', { once: true, speed: 1.0, fade: 0.1 }], [1.05, 'Jog_Fwd_Loop', { fade: 0.15 }]],
      root: [[0, 1.9, 0, -90], [0.42, 0.55, 0, -90], [1.05, -0.75, 0, -90], [2.4, -3.6, 0, -90]],
      osc: { jump: [[0.42, 1.05, 0.42]] },
      pose: [[0.4, {}], [0.62, { spine_01: [25, 0, 0], spine_02: [20, 0, 0] }], [0.9, {}]],
      ik: { hl: [[0.45, 0], [0.62, { a: 1, b: 'spine_02', o: [-0.14, 0.12, 0] }], [0.74, { a: 1, b: 'spine_02', o: [-0.14, 0.12, 0] }], [0.9, 0]], hr: [[0.45, 0], [0.62, { a: 1, b: 'spine_02', o: [0.14, 0.12, 0] }], [0.74, { a: 1, b: 'spine_02', o: [0.14, 0.12, 0] }], [0.9, 0]] } }),
    D({ seq: [[0, LOW], [0.2, 'Sword_Dash', { once: true, speed: 1.1, fade: 0.1 }], [1.4, LOW, { fade: 0.4 }]],
      root: [[0, -0.55, 0, 90, -0.03], [0.2, -0.5, 0, 90], [0.68, 0.05, 0, 90, -0.25, 'o'], [1.2, 0.15, 0, 90, -0.12], [2.4, 0.1, 0, 90, -0.03]],
      pose: [[0.2, DLEAN], [0.6, { spine_01: [30, 0, 0], spine_02: [25, 0, 0], Head: [-30, 0, 0] }], [1.1, { spine_01: [30, 0, 0], spine_02: [25, 0, 0], Head: [-30, 0, 0] }], [1.6, DLEAN]],
      ik: { hl: [DR(0), [0.5, { l: [-0.18, 0.25, 0.75] }], [0.8, { l: [-0.18, 0.25, 0.75] }], DR(1.6)], hr: [DRR(0), [0.5, { l: [0.18, 0.28, 0.75] }], [0.8, { l: [0.18, 0.28, 0.75] }], DRR(1.6)] } }),
  ] });

add({ id: 'raid-lion-jump', name: 'Lion jump', group: 'raid', dur: 2.6, cam: 'side', lines: [MID(-1.3)],
  real: 'A big leg-powered leap over a low chain to land on the midline, with no hands on anyone. The counter to a low chain, and it can score 2 or 3 at once.',
  actors: [
    R({ seq: [[0, 'Jog_Fwd_Loop'], [0.5, 'Jump_Start', { once: true, speed: 1.05, fade: 0.1 }], [1.3, LOW, { fade: 0.08 }], [1.75, 'Jog_Fwd_Loop', { fade: 0.3 }]],
      root: [[0, 2.8, 0, -90], [0.52, 1.6, 0, -90], [1.3, -0.95, 0, -90, -0.1], [1.75, -1.15, 0, -90], [2.6, -2.8, 0, -90]],
      osc: { jump: [[0.52, 1.3, 0.95]] },
      pose: [[0.5, {}], [0.8, { spine_01: [10, 0, 0], Head: [-10, 0, 0] }], [1.3, { spine_01: [20, 0, 0], spine_02: [10, 0, 0] }], [1.75, {}]],
      ik: { hl: [[0.5, 0], [0.85, { l: [-0.5, 1.6, 0.2] }], [1.15, { l: [-0.5, 1.4, 0.3] }], [1.4, 0]], hr: [[0.5, 0], [0.85, { l: [0.5, 1.6, 0.2] }], [1.15, { l: [0.5, 1.4, 0.3] }], [1.4, 0]] } }),
    D({ name: 'Left corner', seq: [[0, LOW]], root: [[0, 0.3, -0.45, 90, -0.08], [0.6, 0.45, -0.25, 90, -0.12], [1.2, 0.35, -0.3, 120, -0.05, 's']], feet: DFEET, pose: [[0, DLEAN], [0.6, DLEAN], [0.9, { Head: [-40, 0, 0] }], [1.5, {}]],
      ik: { hr: [[0, { mid: [1, 2], y: 0.75 }], [0.7, { mid: [1, 2], y: 0.9 }], [1.0, { l: [0.2, 1.6, 0.3] }], [1.4, 0]], hl: [DR(0), [1.4, 0]] } }),
    D({ name: 'Cover', seq: [[0, LOW]], root: [[0, 0.3, 0.45, 90, -0.08], [0.6, 0.45, 0.25, 90, -0.12], [1.2, 0.35, 0.3, 60, -0.05, 's']], feet: DFEET, pose: [[0, DLEAN], [0.6, DLEAN], [0.9, { Head: [-40, 0, 0] }], [1.5, {}]],
      ik: { hl: [[0, { mid: [1, 2], y: 0.75 }], [0.7, { mid: [1, 2], y: 0.9 }], [1.0, { l: [-0.2, 1.6, 0.3] }], [1.4, 0]], hr: [DRR(0), [1.4, 0]] } }),
  ] });

add({ id: 'raid-escape-reach', name: 'Escape reach (drag to the midline)', group: 'raid', dur: 3.4, cam: 'side', vs: 'game-struggle', lines: [MID(-1.4)],
  real: 'Once grabbed, he drags the pile toward the midline and throws a hand across it. The arm keeps reaching for the line even while he is held.',
  actors: [
    R({ seq: [[0, 'Push_Loop', { speed: 0.8 }], [2.1, 'Sword_Dash', { once: true, from: 0.25, speed: 0.9, fade: 0.15 }]],
      root: [[0, 0.3, 0, -90], [2.1, -0.45, 0, -90, -0.02], [2.6, -0.75, 0, -90, -0.3, 'o'], [3.4, -0.75, 0, -90, -0.3]],
      feet: { ...FEET, to: 2.1, stride: 0.22 },
      pose: [[0, { spine_01: [12, 0, 0], spine_02: [10, 0, 0] }], [2.1, { spine_01: [12, 0, 0], spine_02: [10, 0, 0] }], [2.6, { spine_01: [25, 0, 0], spine_02: [20, 0, 0], Head: [-25, 0, 0] }]],
      ik: { hr: [[0.6, 0], [1.1, { l: [0.25, 0.75, 0.75] }], [1.5, { l: [0.2, 0.6, 0.8] }], [2.1, { l: [0.2, 0.5, 0.85] }], [2.55, { g: [-1.55, 0.1] }], [3.4, { g: [-1.55, 0.1] }]] } }),
    D({ name: 'Corner', seq: [[0, 'Crouch_Fwd_Loop', { speed: -0.6 }], [2.1, LOW, { fade: 0.3 }]],
      root: [[0, 0.82, 0, -90, -0.05], [2.1, 0.08, 0, -90, -0.08], [2.6, -0.2, 0, -90, -0.25, 'o'], [3.4, -0.2, 0, -90, -0.25]],
      feet: { ...DFEET, stride: 0.22, to: 2.2 },
      pose: [[0, { spine_01: [-10, 0, 0], spine_02: [-6, 0, 0] }], [2.1, { spine_01: [-10, 0, 0] }], [2.6, { spine_01: [30, 0, 0], spine_02: [20, 0, 0] }]],
      ik: { hl: [[0, { a: 0, b: 'pelvis', o: [0.17, 0.05, 0.05] }]], hr: [[0, { a: 0, b: 'pelvis', o: [-0.17, 0.05, 0.05] }]] } }),
  ] });

// ================================================================ defending
add({ id: 'def-ankle-hold', name: 'Ankle hold (pull back)', group: 'def', dur: 3.6, cam: 'side', vs: 'game-ankle-hold', lines: [BAULK(-0.6)],
  real: 'Weight on the leading leg, knee bent, upper body tipped at the raider\'s leg. Both hands lock on the ankle, the inner hand on the joint, and never re-grip ("like sugar cane"). Then pull back toward the end line while the raider hops and falls.',
  actors: [
    R({ seq: [[0, ST], [0.35, LOW, { fade: 0.2 }], [2.15, 'Death01', { once: true, from: 0.35, speed: 1.1, fade: 0.2 }]],
      root: [[0, 0, 0, 90], [0.35, 0, 0, 90], [0.6, 0.12, 0, 90, -0.14, 'o'], [1.1, 0.12, 0, 90, -0.06], [1.5, 0.3, 0, 90, -0.04], [2.1, 0.5, 0, 90, -0.02], [3.6, 0.5, 0, 90]],
      osc: { jump: [[1.15, 1.4, 0.08], [1.55, 1.8, 0.08]] },
      feet: { ...FEET, to: 2.1 },
      pose: [[0, LEAN], [0.35, LEAN], [0.6, { spine_01: [-10, 0, 0], Head: [8, 0, 0] }], [1.2, { spine_01: [-16, 0, 6], spine_02: [-8, 0, 8] }], [1.7, { spine_01: [-20, 0, -8], spine_02: [-8, 0, -6] }], [2.15, {}]],
      ik: {
        fr: [[0.35, 0], [0.6, { g: [0.9, 0.08, 0.02] }], [0.72, { g: [0.9, 0.08, 0.02] }], [1.1, { g: [1.05, 0.12, 0.25] }], [1.8, { g: [1.3, 0.14, 0.3] }], [2.15, { g: [1.3, 0.14, 0.3] }], [2.4, 0]],
        hl: [RL(0), [0.6, { l: [-0.55, 1.0, -0.05] }], [1.2, { l: [-0.7, 1.3, 0.05] }], [1.7, { l: [-0.6, 0.9, 0.3] }], [2.2, 0]],
        hr: [RR(0), [0.6, { l: [0.55, 1.05, 0.1] }], [1.2, { l: [0.65, 1.4, 0.0] }], [1.7, { l: [0.6, 0.85, 0.35] }], [2.2, 0]],
      } }),
    D({ name: 'Corner', seq: [[0, LOW], [1.1, 'Crouch_Fwd_Loop', { speed: -0.8, fade: 0.25 }], [2.3, LOW, { fade: 0.3 }]],
      root: [[0, 1.25, 0, -90, -0.03], [0.55, 1.25, 0, -90, -0.03], [0.75, 1.12, 0.12, -100, -0.24, 'o'], [1.1, 1.18, 0.15, -100, -0.2], [2.1, 1.75, 0.2, -95, -0.12], [3.6, 1.8, 0.2, -95, -0.08]],
      feet: { ...DFEET, stride: 0.24 },
      pose: [[0, DLEAN], [0.55, DLEAN], [0.75, { spine_01: [30, 0, 0], spine_02: [26, 0, 0], Head: [-26, 0, 0] }], [2.1, { spine_01: [16, 0, 0], spine_02: [6, 0, 0], Head: [-10, 0, 0] }], [3.0, DLEAN]],
      ik: {
        hl: [DR(0), DR(0.55), [0.76, { a: 0, b: 'foot_r', o: [0.07, 0.03, 0] }], [2.6, { a: 0, b: 'foot_r', o: [0.07, 0.03, 0] }], DR(3.2)],
        hr: [DRR(0), DRR(0.55), [0.76, { a: 0, b: 'calf_r', o: [-0.04, -0.28, 0] }], [2.6, { a: 0, b: 'calf_r', o: [-0.04, -0.28, 0] }], DRR(3.2)],
      } }),
  ] });

add({ id: 'def-thigh-hold', name: 'Thigh hold', group: 'def', dur: 3.2, cam: 'tq', vs: 'game-thigh-hold', lines: [MID(-2.2)],
  real: 'Bend the upper body level with the raider\'s hip, lead leg between his feet, wrap the thigh with the free arm (elbow grip) and put the inner hand below his knee. Turn him with the elbow while twisting toward the end line.',
  actors: [
    R({ seq: [[0, ST], [0.45, 'Jog_Fwd_Loop', { fade: 0.2 }], [1.0, 'Push_Loop', { fade: 0.2 }], [1.75, 'Hit_Knockback', { once: true, fade: 0.15, speed: 0.9 }]],
      root: [[0, 0.3, 0, 90], [0.35, 0.3, 0, 90], [0.6, 0.15, 0, 270], [1.0, -0.5, 0, 270], [1.75, -0.8, 0.05, 265], [2.4, -0.65, 0.35, 220], [3.2, -0.65, 0.35, 220]],
      feet: { ...FEET, to: 0.5 },
      pose: [[1.0, {}], [1.2, { spine_01: [18, 0, 0], spine_02: [14, 0, 0] }], [1.75, { spine_01: [18, 0, 0] }], [2.0, {}]],
      ik: { hl: [RL(0), [0.45, 0], [1.1, 0], [1.4, { l: [-0.3, 0.6, 0.8] }], [1.8, 0]], hr: [RR(0), [0.45, 0], [1.1, 0], [1.4, { l: [0.3, 0.65, 0.8] }], [1.8, 0]] } }),
    D({ name: 'Cover', seq: [[0, LOW], [0.4, 'Crouch_Fwd_Loop', { speed: 1.6, fade: 0.15 }], [1.0, LOW, { fade: 0.2 }], [2.5, ST, { fade: 0.4 }]],
      root: [[0, 1.4, 0, -90, -0.03], [0.4, 1.4, 0, -90], [1.0, -0.05, 0.1, -95, -0.16], [1.75, -0.35, 0.1, -110, -0.18], [2.4, -0.25, 0.1, -150, -0.12, 's'], [3.2, -0.2, 0.1, -150, -0.04]],
      feet: { ...DFEET, stride: 0.26 },
      pose: [[0, DLEAN], [0.6, DLEAN], [1.0, { spine_01: [32, 0, 0], spine_02: [24, -10, 0], Head: [-14, 0, 0] }], [1.75, { spine_01: [32, 0, 0], spine_02: [24, -20, 0], Head: [-14, 0, 0] }], [2.4, { spine_01: [26, 0, 0], spine_02: [14, -30, 0] }], [3.2, DLEAN]],
      ik: {
        hl: [DR(0), DR(0.7), [1.0, { a: 0, b: 'thigh_r', o: [0.08, -0.22, -0.08] }], [2.3, { a: 0, b: 'thigh_r', o: [0.08, -0.22, -0.08] }], DR(3.0)],
        hr: [DRR(0), DRR(0.7), [1.0, { a: 0, b: 'calf_r', o: [-0.04, -0.06, 0.05] }], [2.3, { a: 0, b: 'calf_r', o: [-0.04, -0.06, 0.05] }], DRR(3.0)],
      } }),
  ] });

add({ id: 'def-thigh-dive', name: 'Thigh dive', group: 'def', dur: 2.6, cam: 'side',
  real: 'Dive from a distance at the thigh and use your body weight to bring him down. A mistimed dive misses, so the timing has to be right.',
  actors: [
    R({ seq: [[0, ST], [0.3, 'Jog_Fwd_Loop', { fade: 0.2 }], [0.72, 'Hit_Knockback', { once: true, speed: 0.8, fade: 0.1 }]],
      root: [[0, 0.3, 0, 90], [0.3, 0.25, 0, 270], [0.72, -0.4, 0, 270], [1.6, -0.75, 0, 270], [2.6, -0.75, 0, 270]], feet: { ...FEET, to: 0.3 } }),
    D({ seq: [[0, LOW], [0.3, 'Sword_Dash', { once: true, speed: 1.2, fade: 0.08 }], [1.4, LOW, { fade: 0.4 }]],
      root: [[0, 1.6, 0, -90, -0.03], [0.3, 1.6, 0, -90], [0.72, 0.35, 0, -90, -0.25, 'o'], [1.3, 0.05, 0, -90, -0.35], [2.6, 0.05, 0, -90, -0.1]],
      pose: [[0.3, DLEAN], [0.72, { spine_01: [32, 0, 0], spine_02: [26, 0, 0], Head: [-30, 0, 0] }], [1.3, { spine_01: [40, 0, 0], spine_02: [26, 0, 0] }], [2.2, DLEAN]],
      ik: { hl: [DR(0), [0.5, { l: [-0.2, 0.7, 0.7] }], [0.72, { a: 0, b: 'thigh_l', o: [0, -0.15, 0] }], [1.5, { a: 0, b: 'thigh_l', o: [0, -0.15, 0] }], DR(2.3)], hr: [DRR(0), [0.5, { l: [0.2, 0.7, 0.7] }], [0.72, { a: 0, b: 'thigh_r', o: [0, -0.15, 0] }], [1.5, { a: 0, b: 'thigh_r', o: [0, -0.15, 0] }], DRR(2.3)] } }),
  ] });

add({ id: 'def-waist-hold', name: 'Waist hold (lift)', group: 'def', dur: 3.2, cam: 'tq', lines: [MID(-2.2)],
  real: 'Grab the waist from behind, lift him off the mat and pin him. Pure strength.',
  actors: [
    R({ seq: [[0, 'Jog_Fwd_Loop'], [0.7, 'Jog_Fwd_Loop', { speed: 1.6, fade: 0.2 }], [1.9, 'Death01', { once: true, from: 0.6, speed: 1.2, fade: 0.25 }]],
      root: [[0, 0.8, 0, -90], [0.7, -0.6, 0, -90], [1.1, -0.65, 0, -90, 0.22, 'o'], [1.7, -0.6, 0, -90, 0.22], [2.1, -0.55, 0, -90, 0], [3.2, -0.55, 0, -90]],
      pose: [[0.7, {}], [1.0, { spine_01: [-12, 0, 8], Head: [10, 0, 0] }], [1.4, { spine_01: [-12, 0, -8] }], [1.9, {}]],
      ik: { hl: [[0.7, 0], [1.0, { l: [-0.5, 1.5, 0.1] }], [1.4, { l: [-0.6, 1.2, 0.3] }], [1.8, 0]], hr: [[0.7, 0], [1.0, { l: [0.6, 1.3, 0.2] }], [1.4, { l: [0.5, 1.5, 0.1] }], [1.8, 0]] } }),
    D({ seq: [[0, 'Jog_Fwd_Loop'], [0.7, 'Push_Loop', { speed: 0.6, fade: 0.2 }], [1.9, LOW, { fade: 0.3 }]],
      root: [[0, 1.6, 0, -90], [0.7, -0.15, 0, -90, -0.05], [1.9, -0.2, 0, -90, -0.1], [2.3, -0.15, 0, -90, -0.25], [3.2, -0.15, 0, -90, -0.25]],
      feet: { ...DFEET, from: 0.7 },
      pose: [[0.6, {}], [0.85, { spine_01: [10, 0, 0] }], [1.1, { spine_01: [-14, 0, 0], spine_02: [-8, 0, 0], Head: [-10, 0, 0] }], [1.8, { spine_01: [-14, 0, 0] }], [2.3, { spine_01: [35, 0, 0], spine_02: [20, 0, 0] }]],
      ik: { hl: [[0.5, 0], [0.75, { a: 0, b: 'pelvis', o: [0.2, 0.06, 0.06] }], [2.8, { a: 0, b: 'pelvis', o: [0.2, 0.06, 0.06] }]], hr: [[0.5, 0], [0.75, { a: 0, b: 'pelvis', o: [-0.2, 0.06, 0.06] }], [2.8, { a: 0, b: 'pelvis', o: [-0.2, 0.06, 0.06] }]] } }),
  ] });

add({ id: 'def-block', name: 'Block', group: 'def', dur: 2.8, cam: 'side',
  real: 'Wait until the raider goes deep, step in front of him, set your body and grip, then push him back. Raiders beat it with a dubki or a frog jump.',
  actors: [
    R({ seq: [[0, ST], [0.9, 'Push_Loop', { fade: 0.2, speed: 0.8 }]], root: [[0, 0.2, 0, 90], [0.9, 0.55, 0, 90], [2.2, 0.0, 0, 90], [2.8, 0.0, 0, 90]], feet: { ...FEET, stride: 0.2 },
      pose: [[0, LEAN], [0.9, LEAN], [1.2, { spine_01: [14, 0, 0], spine_02: [8, 0, 0] }]],
      ik: { hl: [RL(0), RL(0.8), [1.0, { a: 1, b: 'upperarm_r' }], [2.8, { a: 1, b: 'upperarm_r' }]], hr: [RR(0), RR(0.8), [1.0, { a: 1, b: 'upperarm_l' }], [2.8, { a: 1, b: 'upperarm_l' }]] } }),
    D({ name: 'Centre', seq: [[0, LOW], [0.5, 'Crouch_Fwd_Loop', { speed: 1.4, fade: 0.15 }], [0.95, 'Push_Loop', { fade: 0.2 }]],
      root: [[0, 1.9, 0.6, -90, -0.03], [0.5, 1.9, 0.6, -90], [0.95, 1.15, 0, -90], [2.2, 0.6, 0, -90], [2.8, 0.6, 0, -90]], feet: { ...DFEET, stride: 0.22 },
      pose: [[0, DLEAN], [0.95, DLEAN], [1.2, { spine_01: [18, 0, 0], spine_02: [10, 0, 0] }]],
      ik: { hl: [DR(0), DR(0.8), [1.0, { a: 0, b: 'spine_03', o: [0.17, -0.1, 0.02] }], [2.8, { a: 0, b: 'spine_03', o: [0.17, -0.1, 0.02] }]], hr: [DRR(0), DRR(0.8), [1.0, { a: 0, b: 'spine_03', o: [-0.17, -0.1, 0.02] }], [2.8, { a: 0, b: 'spine_03', o: [-0.17, -0.1, 0.02] }]] } }),
  ] });

add({ id: 'def-dash', name: 'Dash (push out of the side line)', group: 'def', dur: 2.6, cam: 'front', vs: 'game-dash', lines: [{ z: 1.45, x0: -1.5, len: 4, label: 'Side line', c: '#ffffff' }],
  real: 'Sprint across and shove the raider out over the side line before he gets back, keeping part of your own body in bounds. A raider\'s kick at the corner often triggers a dash from the cover.',
  actors: [
    R({ seq: [[0, ST], [0.62, 'Hit_Knockback', { once: true, speed: 0.95, fade: 0.08 }]],
      root: [[0, 0.4, 0.65, 90], [0.6, 0.4, 0.75, 90], [1.0, 0.45, 1.7, 40, 0, 'o'], [2.6, 0.45, 1.8, 40]], feet: { ...FEET, to: 0.6 },
      pose: [[0, LEAN]], ik: { hl: [RL(0), [0.62, 0]], hr: [RR(0), [0.62, 0]] } }),
    D({ name: 'Cover', seq: [[0, 'Sprint_Loop', { speed: 0.8 }], [0.45, 'Shield_Dash', { once: true, speed: 1.1, fade: 0.1 }], [1.4, LOW, { fade: 0.4 }]],
      root: [[0, 0.45, -1.8, 0], [0.45, 0.42, -0.25, 0], [0.75, 0.42, 0.55, 0, -0.05, 'o'], [1.2, 0.42, 0.85, 0], [2.6, 0.42, 0.75, -20]],
      pose: [[0.4, {}], [0.6, { spine_01: [18, 0, 0], spine_02: [12, 0, 0] }], [1.2, {}]],
      ik: { hl: [[0.4, 0], [0.62, { a: 0, b: 'spine_03', o: [0, -0.02, 0.15] }], [0.8, { a: 0, b: 'spine_03', o: [0, 0, 0.12] }], [1.0, 0]], hr: [[0.4, 0], [0.62, { a: 0, b: 'spine_01', o: [0, 0, 0.15] }], [0.8, { a: 0, b: 'spine_01', o: [0, 0, 0.12] }], [1.0, 0]] } }),
  ] });

add({ id: 'def-chain-close', name: 'Chain tackle', group: 'def', dur: 3.2, cam: 'tq', vs: 'game-chain',
  real: 'Two defenders lock hands, close in together to squeeze the raider\'s space, then both go for holds. A second pair would join a beat later.',
  actors: [
    R({ seq: [[0, ST], [1.05, 'Push_Loop', { fade: 0.2 }], [1.9, 'Death01', { once: true, from: 0.4, fade: 0.25 }]],
      root: [[0, 0.3, 0, 90], [0.55, 0.45, 0, 90, -0.06], [0.75, 0.38, 0, 90], [1.0, 0.25, 0, 90], [1.9, 0.0, 0, 70], [3.2, 0.0, 0, 70]], feet: { ...FEET, to: 1.0 },
      pose: [[0, LEAN], [0.75, LEAN], [1.1, { spine_01: [-10, 0, 0] }]],
      ik: { hl: [RL(0), [1.0, 0]], hr: [RR(0), [0.55, { a: 1, b: 'lowerarm_r' }], RR(0.7), [1.0, 0]] } }),
    D({ name: 'Left cover', seq: [[0, LOW], [0.6, 'Crouch_Fwd_Loop', { speed: 1.8, fade: 0.1 }], [1.05, 'Push_Loop', { fade: 0.15 }], [2.0, LOW, { fade: 0.3 }]],
      root: [[0, 1.3, -0.45, -90, -0.03], [0.6, 1.3, -0.45, -90], [1.05, 0.35, -0.42, -10, -0.08], [1.9, 0.1, -0.42, -10, -0.15], [3.2, 0.1, -0.42, -10, -0.25]], feet: { ...DFEET, stride: 0.24 },
      pose: [[0, DLEAN], [0.7, DLEAN], [1.05, { spine_01: [24, 0, 0], spine_02: [16, 0, 0] }], [2.1, { spine_01: [34, 0, 0] }]],
      ik: { hr: [[0, { mid: [1, 2], y: 0.82 }], [0.9, { mid: [1, 2], y: 0.9 }], [1.05, { a: 0, b: 'spine_01', o: [0, 0, -0.17] }], [2.4, { a: 0, b: 'spine_01', o: [0, 0, -0.17] }]],
        hl: [DR(0), [0.8, { l: [-0.3, 0.9, 0.5] }], [1.1, { a: 0, b: 'thigh_l', o: [0, -0.1, 0.1] }], [2.4, { a: 0, b: 'thigh_l', o: [0, -0.1, 0.1] }]] } }),
    D({ name: 'Right cover', seq: [[0, LOW], [0.65, 'Crouch_Fwd_Loop', { speed: 1.8, fade: 0.1 }], [1.1, 'Push_Loop', { fade: 0.15 }], [2.0, LOW, { fade: 0.3 }]],
      root: [[0, 1.3, 0.45, -90, -0.03], [0.65, 1.3, 0.45, -90], [1.1, 0.35, 0.42, -170, -0.08], [1.9, 0.1, 0.42, -170, -0.15], [3.2, 0.1, 0.42, -170, -0.25]], feet: { ...DFEET, stride: 0.24 },
      pose: [[0, DLEAN], [0.7, DLEAN], [1.1, { spine_01: [24, 0, 0], spine_02: [16, 0, 0] }], [2.1, { spine_01: [34, 0, 0] }]],
      ik: { hl: [[0, { mid: [1, 2], y: 0.82 }], [0.9, { mid: [1, 2], y: 0.9 }], [1.1, { a: 0, b: 'spine_01', o: [0, 0, -0.17] }], [2.4, { a: 0, b: 'spine_01', o: [0, 0, -0.17] }]],
        hr: [DRR(0), [0.8, { l: [0.3, 0.9, 0.5] }], [1.15, { a: 0, b: 'thigh_r', o: [0, -0.1, 0.1] }], [2.4, { a: 0, b: 'thigh_r', o: [0, -0.1, 0.1] }]] } }),
  ] });

add({ id: 'def-taunt-clap', name: 'Corner dare (clap, then bat crouch)', group: 'def', dur: 2.8, cam: 'tq',
  real: 'The corner claps to dare the raider in, then drops very wide and low with the arms spread, "crouching like a bat".',
  actors: [D({ name: 'Corner',
    seq: [[0, ST], [1.0, LOW, { fade: 0.3 }]],
    root: [[0, 0, 0, -90], [1.0, 0, 0, -90], [1.3, 0, 0, -90, -0.14, 'o'], [2.8, 0, 0, -90, -0.14]],
    feet: { stance: [[-0.32, 0.08], [0.32, -0.06]] },
    pose: [[0, { Head: [-10, 0, 0] }], [1.0, { Head: [-10, 0, 0] }], [1.35, { spine_01: [18, 0, 0], spine_02: [14, 0, 0], Head: [-34, 0, 0] }]],
    ik: {
      hl: [...clapKeys(-1, 4, 0.2, 0, 1.15, 0.36), [1.3, { l: [-0.85, 0.75, 0.25] }], [2.8, { l: [-0.85, 0.75, 0.25] }]],
      hr: [...clapKeys(1, 4, 0.2, 0, 1.15, 0.36), [1.3, { l: [0.85, 0.75, 0.25] }], [2.8, { l: [0.85, 0.75, 0.25] }]],
    },
  })] });

// ================================================================ falls and reactions
add({ id: 'react-tackled', name: 'Tackled down, then get up', group: 'fall', dur: 4.4, cam: 'tq',
  real: 'Taken down onto his back, a beat on the mat, then up again. The two clips join at the lying pose.',
  actors: [R({ seq: [[0, ST], [0.4, 'Death01', { once: true, fade: 0.2 }], [2.6, 'LayToIdle', { once: true, fade: 0.3 }], [4.1, 'Idle_Loop', { fade: 0.2 }]], root: [[0, 0, 0, 90]], feet: { ...FEET, to: 0.4 } })] });
add({ id: 'react-knockback', name: 'Knocked back', group: 'fall', dur: 3.4, cam: 'tq',
  real: 'Hit hard in the chest, flies back and lands, then gets up.',
  actors: [R({ seq: [[0, ST], [0.3, 'Hit_Knockback', { once: true, fade: 0.08 }], [1.5, 'LayToIdle', { once: true, fade: 0.35 }], [3.0, 'Idle_Loop', { fade: 0.2 }]], root: [[0, 0, 0, 90], [0.3, 0, 0, 90], [0.9, -0.7, 0, 90, 0, 'o'], [3.4, -0.7, 0, 90]], feet: { ...FEET, to: 0.3 } })] });
add({ id: 'react-dejected', name: 'Dejected walk back', group: 'fall', dur: 3, cam: 'tq',
  real: 'After being tackled: hands on head, eyes down, a slow walk back to the bench.',
  actors: [R({ seq: [[0, 'Walk_Loop', { speed: 0.8 }]], root: [[0, 1.5, 0, -90], [3, -1.1, 0, -90]],
    pose: [[0, { spine_01: [8, 0, 0], neck_01: [14, 0, 0], Head: [12, 0, 0] }]],
    ik: { hl: [[0, { b: 'Head', o: [-0.09, 0.09, -0.02] }]], hr: [[0, { b: 'Head', o: [0.09, 0.09, -0.02] }]] } })] });
add({ id: 'react-revival', name: 'Revival jog (clapping)', group: 'fall', dur: 2.4, cam: 'tq',
  real: 'An out player is revived and jogs back in from the lobby, clapping.',
  actors: [R({ seq: [[0, 'Jog_Fwd_Loop', { speed: 0.75 }]], root: [[0, -2.4, 0.8, 90], [2.4, 3.6, 0.2, 90]],
    ik: { hl: clapKeys(-1, 12, 0.2), hr: clapKeys(1, 12, 0.2) } })] });

// ================================================================ celebrations
const FACE = 0; // face the camera / crowd
add({ id: 'cel-thigh-slap-roar', name: 'Thigh slap and roar', group: 'cel', dur: 2.8, cam: 'front', vs: 'game-celebrate',
  real: 'Drop into a crouch, slap both thighs hard (the "taal thokna" dare), then rise with the arms up and roar at the defence.',
  actors: [R({ seq: [[0, ST], [0.2, LOW, { fade: 0.25 }], [1.25, 'Idle_Loop', { fade: 0.35 }]],
    root: [[0, 0, 0, FACE], [0.3, 0, 0, FACE, -0.1, 'o'], [1.2, 0, 0, FACE, -0.1], [1.5, 0, 0, FACE, 0, 's'], [2.8, 0, 0, FACE]],
    feet: { stance: [[-0.27, 0.04], [0.27, 0.0]] },
    pose: [[0, LEAN], [1.2, { spine_01: [16, 0, 0], spine_02: [10, 0, 0] }], [1.55, { spine_01: [-8, 0, 0], spine_02: [-12, 0, 0], neck_01: [-10, 0, 0], Head: [-28, 0, 0] }], [2.4, { spine_01: [-8, 0, 0], spine_02: [-12, 0, 0], Head: [-28, 0, 0] }], [2.8, LEAN]],
    ik: {
      hl: [RL(0), [0.35, { l: [-0.3, 1.0, 0.35] }], [0.5, { b: 'thigh_l', o: [0, -0.2, 0.13] }], [0.68, { l: [-0.3, 1.0, 0.35] }], [0.85, { b: 'thigh_l', o: [0, -0.2, 0.13] }], [1.05, { l: [-0.3, 1.0, 0.35] }], [1.5, { l: [-0.6, 1.85, 0.2] }], [2.4, { l: [-0.65, 1.8, 0.15] }], RL(2.8)],
      hr: [RR(0), [0.35, { l: [0.3, 1.0, 0.35] }], [0.5, { b: 'thigh_r', o: [0, -0.2, 0.13] }], [0.68, { l: [0.3, 1.0, 0.35] }], [0.85, { b: 'thigh_r', o: [0, -0.2, 0.13] }], [1.05, { l: [0.3, 1.0, 0.35] }], [1.5, { l: [0.6, 1.85, 0.2] }], [2.4, { l: [0.65, 1.8, 0.15] }], RR(2.8)],
    } })] });

add({ id: 'cel-arms-wide', name: 'Home safe, arms wide', group: 'cel', dur: 3.2, cam: 'tq', lines: [MID(-0.6)],
  real: 'Lands back across the midline, turns to the crowd, arms out wide, and shouts.',
  actors: [R({ seq: [[0, 'Jog_Fwd_Loop'], [0.9, 'Idle_Loop', { fade: 0.35 }]],
    root: [[0, 2.0, 0, -90], [0.85, -0.9, 0, -90], [1.3, -1.15, 0.05, -20, 0, 'o'], [3.2, -1.15, 0.05, -20]],
    feet: { ...FEET, from: 0.85, ramp: 0.25 },
    pose: [[0.9, {}], [1.35, { spine_01: [-8, 0, 0], spine_02: [-10, 0, 0], Head: [-24, 0, 0] }], [2.8, { spine_01: [-8, 0, 0], spine_02: [-10, 0, 0], Head: [-20, 0, 0] }], [3.2, {}]],
    ik: { hl: [[0.8, 0], [1.35, { l: [-0.85, 1.5, 0.05] }], [2.8, { l: [-0.85, 1.55, 0.05] }], [3.2, 0]], hr: [[0.8, 0], [1.35, { l: [0.85, 1.5, 0.05] }], [2.8, { l: [0.85, 1.55, 0.05] }], [3.2, 0]] } })] });

add({ id: 'cel-chest-thump', name: 'Chest thump', group: 'cel', dur: 2.4, cam: 'front',
  real: 'Fist to the chest twice over the team badge, then point to the sky.',
  actors: [R({ seq: [[0, 'Idle_Loop']], root: [[0, 0, 0, FACE]],
    pose: [[0, {}], [0.4, { spine_02: [-6, 0, 0] }], [1.3, { spine_02: [-10, 0, 0], Head: [-20, 0, 0] }], [2.2, { Head: [-20, 0, 0] }], [2.4, {}]],
    ik: { hr: [[0, 0], [0.3, { l: [0.25, 1.35, 0.4] }], [0.45, { b: 'spine_03', o: [-0.1, 0.05, 0.17] }], [0.6, { l: [0.25, 1.35, 0.4] }], [0.75, { b: 'spine_03', o: [-0.1, 0.05, 0.17] }], [1.0, { l: [0.25, 1.35, 0.4] }], [1.3, { l: [0.25, 2.1, 0.3] }], [2.1, { l: [0.25, 2.1, 0.3] }], [2.4, 0]] } })] });

add({ id: 'cel-moustache-twirl', name: 'Moustache twirl', group: 'cel', dur: 2.6, cam: 'close',
  real: 'Face the crowd, chin up, and twist the moustache between thumb and finger three or four times, then hold the look.',
  actors: [R({ seq: [[0, 'Idle_Loop']], root: [[0, 0, 0, FACE]],
    pose: [[0, {}], [0.4, { Head: [-16, 8, 0] }], [2.2, { Head: [-16, 8, 0] }], [2.6, {}]],
    ik: { hr: [[0, 0], [0.4, { b: 'Head', o: [0.03, -0.06, 0.13] }], [0.6, { b: 'Head', o: [0.07, -0.05, 0.12] }], [0.8, { b: 'Head', o: [0.03, -0.06, 0.13] }], [1.0, { b: 'Head', o: [0.07, -0.05, 0.12] }], [1.2, { b: 'Head', o: [0.03, -0.06, 0.13] }], [1.4, { b: 'Head', o: [0.07, -0.05, 0.12] }], [1.6, { b: 'Head', o: [0.03, -0.06, 0.13] }], [2.2, { b: 'Head', o: [0.06, -0.05, 0.13] }], [2.6, 0]],
          hl: [[0, 0], [0.5, { b: 'pelvis', o: [-0.2, 0.08, 0.02] }], [2.2, { b: 'pelvis', o: [-0.2, 0.08, 0.02] }], [2.6, 0]] } })] });

add({ id: 'cel-tear-book', name: 'Tear the book', group: 'cel', dur: 2.6, cam: 'front',
  real: 'Mime holding a book at the chest, rip it apart outward, fling the halves away and roar.',
  actors: [R({ seq: [[0, 'Idle_Loop']], root: [[0, 0, 0, FACE]],
    pose: [[0, {}], [0.5, { spine_01: [6, 0, 0] }], [1.0, { spine_01: [6, 0, 0], Head: [8, 0, 0] }], [1.3, { spine_02: [-10, 0, 0], Head: [-26, 0, 0] }], [2.2, { spine_02: [-10, 0, 0], Head: [-26, 0, 0] }], [2.6, {}]],
    ik: { hl: [[0, 0], [0.4, { l: [-0.05, 1.25, 0.35] }], [0.95, { l: [-0.07, 1.25, 0.36] }], [1.2, { l: [-0.7, 1.45, 0.2] }], [1.45, { l: [-0.75, 1.15, 0.0] }], [2.2, { l: [-0.6, 1.2, 0.1] }], [2.6, 0]],
          hr: [[0, 0], [0.4, { l: [0.05, 1.25, 0.35] }], [0.95, { l: [0.07, 1.25, 0.36] }], [1.2, { l: [0.7, 1.45, 0.2] }], [1.45, { l: [0.75, 1.15, 0.0] }], [2.2, { l: [0.6, 1.2, 0.1] }], [2.6, 0]] } })] });

add({ id: 'cel-touch-mat', name: 'Touch the mat (respect)', group: 'cel', dur: 3, cam: 'tq',
  real: 'Crouch and touch the mat, then the forehead, then the chest. A mark of respect before or after a big moment.',
  actors: [R({ seq: [[0, 'Idle_Loop'], [0.3, LOW, { fade: 0.4 }], [1.7, 'Idle_Loop', { fade: 0.5 }]], root: [[0, 0, 0, 30]],
    feet: { stance: [[-0.17, 0.05], [0.17, -0.05]] },
    pose: [[0, {}], [0.5, { spine_01: [16, 0, 0], spine_02: [10, 0, 0], Head: [10, 0, 0] }], [1.2, { spine_01: [16, 0, 0], spine_02: [10, 0, 0] }], [1.9, {}]],
    ik: { hr: [[0.3, 0], [0.75, { l: [0.12, 0.05, 0.45] }], [1.0, { l: [0.12, 0.05, 0.45] }], [1.45, { b: 'Head', o: [0.0, 0.06, 0.13] }], [1.8, { b: 'Head', o: [0.0, 0.06, 0.13] }], [2.2, { b: 'spine_03', o: [-0.05, 0.05, 0.17] }], [2.6, { b: 'spine_03', o: [-0.05, 0.05, 0.17] }], [3.0, 0]] } })] });

add({ id: 'cel-team-huddle', name: 'Team huddle and jump', group: 'cel', dur: 2.8, cam: 'tq',
  real: 'Defenders after a tackle: arms over each other\'s shoulders, heads in, then jump together.',
  actors: [0, 1, 2, 3].map((i) => {
    const a = (i / 4) * Math.PI * 2, rr = 0.46;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr, yaw = (Math.atan2(-x, -z) * 180) / Math.PI;
    const nb = (i + 1) % 4, pv = (i + 3) % 4;
    return D({ name: ['Left corner', 'Cover', 'Centre', 'Right corner'][i], skinD: [0, 0.2, -0.15, 0.1][i],
      seq: [[0, ST]], root: [[0, x, z, yaw, -0.02]], feet: { stance: [[-0.2, 0.04], [0.2, -0.04]] },
      osc: { jump: [[1.1, 1.45, 0.2], [1.75, 2.1, 0.2]], bob: [0.04, 1.5] },
      pose: [[0, { spine_01: [14, 0, 0], spine_02: [16, 0, 0], Head: [6, 0, 0] }]],
      ik: { hr: [[0, { a: pv, b: 'spine_03', o: [0, 0.12, -0.08] }]], hl: [[0, { a: nb, b: 'spine_03', o: [0, 0.12, -0.08] }]] } });
  }) });

add({ id: 'cel-team-highfive', name: 'Team high-five', group: 'cel', dur: 2, cam: 'side',
  real: 'Two teammates run in and slap hands high.',
  actors: [
    D({ seq: [[0, 'Jog_Fwd_Loop', { speed: 0.8 }], [0.7, 'Idle_Loop', { fade: 0.3 }]], root: [[0, -1.6, 0, 90], [0.75, -0.42, 0, 90, 0, 'o'], [2, -0.42, 0, 90]], feet: { ...FEET, from: 0.7, ramp: 0.2 },
      osc: { jump: [[0.7, 1.05, 0.14]] }, ik: { hr: [[0.45, 0], [0.88, { mid: [0, 1], y: 2.05, o: [0, 0.05] }], [1.1, { mid: [0, 1], y: 2.05, o: [0, 0.05] }], [1.5, 0]] } }),
    D({ seq: [[0, 'Jog_Fwd_Loop', { speed: 0.8 }], [0.7, 'Idle_Loop', { fade: 0.3 }]], root: [[0, 1.6, 0, -90], [0.75, 0.42, 0, -90, 0, 'o'], [2, 0.42, 0, -90]], feet: { ...FEET, from: 0.7, ramp: 0.2 }, skinD: 0.2,
      osc: { jump: [[0.7, 1.05, 0.14]] }, ik: { hr: [[0.45, 0], [0.88, { mid: [0, 1], y: 2.05, o: [0, -0.05] }], [1.1, { mid: [0, 1], y: 2.05, o: [0, -0.05] }], [1.5, 0]] } }),
  ] });

add({ id: 'cel-super-tackle', name: 'Super tackle celebration', group: 'cel', dur: 2.6, cam: 'tq',
  real: 'After a super tackle the defenders burst off in different directions; one slides on the mat with his arms up.',
  actors: [
    D({ seq: [[0, 'Sprint_Loop', { speed: 0.8 }], [0.8, 'Slide_Start', { once: true, fade: 0.15 }], [1.6, 'Slide_Loop', { fade: 0.1 }]], root: [[0, 0, 0, 90], [0.8, 2.0, 0, 90], [1.6, 3.2, 0, 90, 0, 'o'], [2.6, 3.4, 0, 90]],
      ik: { hl: [[0.8, 0], [1.2, { l: [-0.4, 1.3, 0.2] }], [2.6, { l: [-0.45, 1.3, 0.2] }]], hr: [[0.8, 0], [1.2, { l: [0.4, 1.3, 0.2] }], [2.6, { l: [0.45, 1.3, 0.2] }]] } }),
    D({ seq: [[0, 'Sprint_Loop', { speed: 0.8 }]], root: [[0, -0.3, 0.3, -30], [2.6, -2.0, 3.2, -30]], skinD: 0.2,
      ik: { hl: [[0, { l: [-0.5, 1.9, 0.1] }]], hr: [[0, { l: [0.5, 1.9, 0.1] }]] } }),
    D({ seq: [[0, 'Sprint_Loop', { speed: 0.8 }], [1.4, 'Yes', { fade: 0.3 }]], root: [[0, -0.3, -0.3, 210], [1.4, -1.8, -2.4, 210], [2.6, -1.9, -2.5, 210]], skinD: -0.15 }),
  ] });

add({ id: 'cel-title-dance', name: 'Title-win dance', group: 'cel', dur: 2, cam: 'front',
  real: 'A bhangra-style shoulder bounce with the arms up, the kind of spontaneous dance champions break into on the mat.',
  actors: [R({ seq: [[0, ST]], root: [[0, 0, 0, FACE]], feet: { stance: [[-0.22, 0.05], [0.22, -0.05]] }, osc: { bob: [0.07, 2] },
    pose: [[0, { spine_02: [0, 0, 10], Head: [-12, 0, 0] }], [0.5, { spine_02: [0, 0, -10], Head: [-12, 0, 0] }], [1.0, { spine_02: [0, 0, 10], Head: [-12, 0, 0] }], [1.5, { spine_02: [0, 0, -10], Head: [-12, 0, 0] }], [2.0, { spine_02: [0, 0, 10], Head: [-12, 0, 0] }]],
    ik: { hl: [[0, { l: [-0.45, 1.95, 0.15] }], [0.5, { l: [-0.35, 1.7, 0.3] }], [1.0, { l: [-0.45, 1.95, 0.15] }], [1.5, { l: [-0.35, 1.7, 0.3] }], [2.0, { l: [-0.45, 1.95, 0.15] }]],
          hr: [[0, { l: [0.35, 1.7, 0.3] }], [0.5, { l: [0.45, 1.95, 0.15] }], [1.0, { l: [0.35, 1.7, 0.3] }], [1.5, { l: [0.45, 1.95, 0.15] }], [2.0, { l: [0.35, 1.7, 0.3] }]] } })] });

add({ id: 'cel-namaste', name: 'Folded-hands bow', group: 'cel', dur: 2.4, cam: 'front',
  real: 'Palms together at the chest and a slow bow to the crowd.',
  actors: [R({ seq: [[0, 'Idle_Loop']], root: [[0, 0, 0, FACE]],
    pose: [[0, {}], [0.4, {}], [0.9, { spine_01: [14, 0, 0], spine_02: [12, 0, 0], Head: [12, 0, 0] }], [1.6, { spine_01: [14, 0, 0], spine_02: [12, 0, 0], Head: [12, 0, 0] }], [2.1, {}]],
    ik: { hl: [[0, 0], [0.4, { b: 'spine_03', o: [-0.03, 0.12, 0.2] }], [2.0, { b: 'spine_03', o: [-0.03, 0.12, 0.2] }], [2.4, 0]], hr: [[0, 0], [0.4, { b: 'spine_03', o: [0.03, 0.12, 0.2] }], [2.0, { b: 'spine_03', o: [0.03, 0.12, 0.2] }], [2.4, 0]] } })] });

add({ id: 'cel-chest-bump', name: 'Chest bump', group: 'cel', dur: 2.2, cam: 'side',
  real: 'Two teammates run at each other, jump and bump chests.',
  actors: [
    R({ seq: [[0, 'Jog_Fwd_Loop', { speed: 0.8 }], [0.5, 'Jump_Start', { once: true, fade: 0.1, speed: 1.3 }], [1.25, 'Idle_Loop', { fade: 0.3 }]], root: [[0, -1.8, 0, 90], [0.55, -0.5, 0, 90], [0.95, -0.3, 0, 90], [1.3, -0.45, 0, 90], [2.2, -0.45, 0, 90]],
      osc: { jump: [[0.55, 1.2, 0.35]] }, pose: [[0.5, {}], [0.85, { spine_02: [-16, 0, 0], Head: [-16, 0, 0] }], [1.2, {}]],
      ik: { hl: [[0.5, 0], [0.85, { l: [-0.5, 1.4, -0.2] }], [1.2, 0]], hr: [[0.5, 0], [0.85, { l: [0.5, 1.4, -0.2] }], [1.2, 0]] } }),
    R({ name: 'Teammate', skinD: 0.2, seq: [[0, 'Jog_Fwd_Loop', { speed: 0.8 }], [0.5, 'Jump_Start', { once: true, fade: 0.1, speed: 1.3 }], [1.25, 'Idle_Loop', { fade: 0.3 }]], root: [[0, 1.8, 0, -90], [0.55, 0.5, 0, -90], [0.95, 0.3, 0, -90], [1.3, 0.45, 0, -90], [2.2, 0.45, 0, -90]],
      osc: { jump: [[0.55, 1.2, 0.35]] }, pose: [[0.5, {}], [0.85, { spine_02: [-16, 0, 0], Head: [-16, 0, 0] }], [1.2, {}]],
      ik: { hl: [[0.5, 0], [0.85, { l: [-0.5, 1.4, -0.2] }], [1.2, 0]], hr: [[0.5, 0], [0.85, { l: [0.5, 1.4, -0.2] }], [1.2, 0]] } }),
  ] });

add({ id: 'cel-fist-pump', name: 'Fist pump', group: 'cel', dur: 2.5, cam: 'front', real: 'The stock "yes!" fist pump from the clip library, facing the crowd.',
  actors: [R({ seq: [[0, 'Yes']], root: [[0, 0, 0, FACE]] })] });

// ================================================================ as the game plays it today
const G = { group: 'game', src: 'what kabaddi/raid plays now' };
add({ ...G, id: 'game-stance', name: 'Stance (game today)', dur: 3, cam: 'tq', game: 'Crouch_Idle_Loop / Crouch_Fwd_Loop',
  real: 'The game uses the full deep-crouch clip as the ready stance, with no hand pose, and switches to the crouch walk to move, so the feet slide on small moves.',
  actors: [R({ seq: [[0, 'Crouch_Idle_Loop'], [0.4, 'Crouch_Fwd_Loop', { speed: 0.7, fade: 0.18 }], [0.75, 'Crouch_Idle_Loop', { fade: 0.18 }], [1.25, 'Crouch_Fwd_Loop', { speed: 0.7, fade: 0.18 }], [1.55, 'Crouch_Idle_Loop', { fade: 0.18 }], [2.1, 'Crouch_Fwd_Loop', { speed: 0.7, fade: 0.18 }], [2.6, 'Crouch_Idle_Loop', { fade: 0.18 }]],
    root: [[0, 0, 0, 90], [0.4, 0.05, 0.28, 90], [0.75, 0.05, 0.28, 90], [1.25, -0.05, -0.22, 90], [1.55, -0.05, -0.22, 90], [2.1, 0.1, 0.05, 90], [3, 0, 0, 90]] })] });
add({ ...G, id: 'game-hand-touch', name: 'Hand touch (game today)', dur: 2.2, cam: 'side', game: 'Punch_Jab',
  real: 'The game plays a boxing jab for the hand touch and bends the arm toward the defender. The body does not lean or lunge.',
  actors: [R({ seq: [[0, 'Crouch_Idle_Loop'], [0.45, 'Punch_Jab', { once: true, fade: 0.06 }], [1.3, 'Crouch_Idle_Loop', { fade: 0.18 }]], root: [[0, 0, 0, 90]],
    ik: { hr: [[0.45, 0], [0.62, { a: 1, b: 'lowerarm_l' }], [0.9, 0]] } }),
  D({ seq: [[0, 'Crouch_Idle_Loop'], [0.72, 'Hit_Chest', { once: true, speed: 1.3, fade: 0.05 }], [1.1, 'Crouch_Idle_Loop', { fade: 0.18 }]], root: [[0, 1.35, 0, -90]] })] });
add({ ...G, id: 'game-toe-touch', name: 'Toe touch (game today)', dur: 2.2, cam: 'side', game: 'Crouch_Idle_Loop + leg aim',
  real: 'The game keeps the crouch idle and swings the leg toward the defender with no lean back or hip drop.',
  actors: [R({ seq: [[0, 'Crouch_Idle_Loop']], root: [[0, 0, 0, 90]], ik: { fr: [[0.35, 0], [0.62, { a: 1, b: 'foot_l' }], [0.8, { a: 1, b: 'foot_l' }], [1.05, 0]] } }),
  D({ seq: [[0, 'Crouch_Idle_Loop']], root: [[0, 1.12, 0, -90]] })] });
add({ ...G, id: 'game-dubki', name: 'Dubki (game today)', dur: 2.6, cam: 'tq', game: 'Roll',
  real: 'The game plays a forward roll for the dubki. In real kabaddi the dubki is a low duck-and-run under the arms, not a roll.',
  actors: [R({ seq: [[0, 'Jog_Fwd_Loop'], [0.75, 'Roll', { once: true, from: 0.07, fade: 0.08 }], [2.1, 'Jog_Fwd_Loop', { fade: 0.18 }]], root: [[0, 2.6, 0, -90], [0.75, 1.75, 0, -90], [2.1, 0.0, 0, -90], [2.6, -1.4, 0, -90]] }),
    D({ seq: [[0, 'Crouch_Idle_Loop']], root: [[0, 1.05, -0.42, 90]], ik: { hr: [[0, { mid: [1, 2], y: 1.0 }]] } }), D({ seq: [[0, 'Crouch_Idle_Loop']], root: [[0, 1.05, 0.42, 90]], ik: { hl: [[0, { mid: [1, 2], y: 1.0 }]] } })] });
add({ ...G, id: 'game-ankle-hold', name: 'Ankle hold (game today)', dur: 3.6, cam: 'side', game: 'Slide_Start + hands',
  real: 'The game plays a feet-first baseball slide for the ankle hold and puts the hands on the raider\'s legs. The raider falls with the Death01 clip.',
  actors: [R({ seq: [[0, 'Crouch_Idle_Loop'], [1.0, 'Death01', { once: true, speed: 1.6, fade: 0.1 }]], root: [[0, 0, 0, 90]] }),
    D({ seq: [[0, 'Crouch_Idle_Loop'], [0.55, 'Slide_Start', { once: true, speed: 1.4, fade: 0.06 }]], root: [[0, 1.4, 0, -90], [0.55, 1.4, 0, -90], [1.0, 0.7, 0, -90]],
      ik: { hl: [[0.6, 0], [0.9, { a: 0, b: 'calf_r' }], [3.6, { a: 0, b: 'calf_r' }]], hr: [[0.6, 0], [0.9, { a: 0, b: 'calf_l' }], [3.6, { a: 0, b: 'calf_l' }]] } })] });
add({ ...G, id: 'game-thigh-hold', name: 'Thigh hold (game today)', dur: 3.2, cam: 'tq', game: 'Sword_Dash',
  real: 'The game uses the sword lunge for a thigh dive and drops the raider with Death01.',
  actors: [R({ seq: [[0, 'Crouch_Idle_Loop'], [0.45, 'Jog_Fwd_Loop', { fade: 0.18 }], [1.0, 'Death01', { once: true, speed: 1.6, fade: 0.1 }]], root: [[0, 0.3, 0, 90], [0.45, 0.3, 0, 270], [1.0, -0.5, 0, 270]] }),
    D({ seq: [[0, 'Crouch_Idle_Loop'], [0.5, 'Sword_Dash', { once: true, speed: 1.4, fade: 0.06 }], [1.8, 'Crouch_Idle_Loop', { fade: 0.18 }]], root: [[0, 1.4, 0, -90], [0.5, 1.4, 0, -90], [1.0, 0.0, 0, -90]] })] });
add({ ...G, id: 'game-dash', name: 'Dash (game today)', dur: 2.6, cam: 'front', game: 'Shield_Dash',
  real: 'The game plays the shield charge for a dash; the raider only flinches.',
  actors: [R({ seq: [[0, 'Crouch_Idle_Loop'], [0.62, 'Hit_Chest', { once: true, speed: 1.3, fade: 0.05 }], [1.0, 'Crouch_Idle_Loop', { fade: 0.18 }]], root: [[0, 0.4, 0.65, 90], [0.6, 0.4, 0.75, 90], [1.0, 0.45, 1.7, 90]] }),
    D({ seq: [[0, 'Sprint_Loop'], [0.45, 'Shield_Dash', { once: true, speed: 1.3, fade: 0.06 }], [1.4, 'Crouch_Idle_Loop', { fade: 0.18 }]], root: [[0, 0.45, -1.8, 0], [0.45, 0.42, -0.25, 0], [0.75, 0.42, 0.55, 0]] })] });
add({ ...G, id: 'game-struggle', name: 'Struggle (game today)', dur: 3.4, cam: 'side', game: 'Push_Loop',
  real: 'Raider and holder both play the same push loop, with the raider\'s hand pinned toward the line.',
  actors: [R({ seq: [[0, 'Push_Loop']], root: [[0, 0.3, 0, -90], [3.4, -0.6, 0, -90]], ik: { hr: [[0, { l: [0.2, 0.25, 0.9] }]] } }),
    D({ seq: [[0, 'Push_Loop', { speed: 0.9 }]], root: [[0, 0.95, 0, -90], [3.4, 0.05, 0, -90]], ik: { hl: [[0, { a: 0, b: 'pelvis', o: [0.12, 0, 0] }]], hr: [[0, { a: 0, b: 'pelvis', o: [-0.12, 0, 0] }]] } })] });
add({ ...G, id: 'game-chain', name: 'Chain (game today)', dur: 3.2, cam: 'tq', game: 'Crouch clips + hand links',
  real: 'The game moves linked defenders with the deep crouch walk, turning the body to the direction of travel, and pins their hands together.',
  actors: [0, 1, 2].map((i) => { const z0 = [-0.95, 0, 0.95][i]; const d = D({ seq: [[0, 'Crouch_Fwd_Loop', { speed: 0.8 }]], root: [[0, 1.3, z0, 0], [1.6, 1.3, z0 + 0.7, 0], [1.61, 1.3, z0 + 0.7, 180], [3.2, 1.3, z0, 180]], ik: {} });
    if (i < 2) d.ik.hl = [[0, { mid: [i, i + 1], y: 0.75 }]]; if (i > 0) d.ik.hr = [[0, { mid: [i - 1, i], y: 0.75 }]]; return d; }) });
add({ ...G, id: 'game-celebrate', name: 'Celebration (game today)', dur: 2.5, cam: 'front', game: 'Yes',
  real: 'After a point the game plays the stock fist pump for everyone on the scoring side.',
  actors: [R({ seq: [[0, 'Yes']], root: [[0, 0, 0, 0]] })] });

export const MOVES = M;
