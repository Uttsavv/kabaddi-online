// Roster motion in metres and radians. +X is the player's left, +Z forward.
// All curves are functions of absolute time, including foot placement. Seeking
// backwards, changing kit or skipping a frame cannot change the next pole.
import { AnimationClip, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { restFrames } from './anatomy.js';

const v = (x, y, z) => new Vector3(x, y, z);
const q = () => new Quaternion();
const X = v(1, 0, 0),
  Y = v(0, 1, 0),
  Z = v(0, 0, 1),
  down = v(0, -1, 0);
const rx = (a) => q().setFromAxisAngle(X, a);
const ry = (a) => q().setFromAxisAngle(Y, a);
const rz = (a) => q().setFromAxisAngle(Z, a);
const { sin, cos, PI } = Math,
  tau = 2 * PI;
const { lerp, smootherstep: ease } = MathUtils;
const pulse = (t, a, b, c, d) => ease(t, a, b) - ease(t, c, d);
const sides = [
  ['l', 1],
  ['r', -1],
];
const walk = { period: 1.08, stride: 1.26, support: 0.62, landing: 0.264 };
const run = { period: 0.68, stride: 2.21, support: 0.36, landing: 0.152, running: true };
export const movements = {
  idle: { label: 'Standing · weight shift', duration: 5.6 },
  stage: { label: 'Step into position · raider', duration: 3.6, role: 'raider' },
  set: { label: 'Step into position · defender', duration: 3.6, role: 'defender' },
  raidReady: { label: 'Raider ready', duration: 3.2, role: 'raider', ready: true },
  coverReady: { label: 'Defender ready', duration: 3.2, role: 'defender', ready: true },
  walk: { label: 'Walk · stride', duration: walk.period, gait: walk },
  run: { label: 'Run · stride', duration: run.period, gait: run },
  walkStop: { label: 'Walk · start and stop', duration: 5 * walk.period, gait: walk, bout: true },
  runStop: { label: 'Run · start and stop', duration: 6 * run.period, gait: run, bout: true },
  wave: { label: 'Friendly wave', duration: 3.2 },
};

// Integral of a smooth speed ramp over one stride. Use it for BOTH the
// travelling root and the fixed position of every upcoming support foot.
function distance(c, bout) {
  if (!bout) return c;
  if (c <= 0) return 0;
  if (c >= bout) return bout - 1;
  if (c > bout - 1) return bout - 1 - distance(bout - c, bout);
  return c < 1 ? c * c * c * (1 - 0.5 * c) : c - 0.5;
}
const effort = (c, bout) => (bout ? MathUtils.smoothstep(c, 0, 1) * MathUtils.smoothstep(bout - c, 0, 1) : 1);

function strideFoot(g, c, phase, bout, side) {
  const { stride, support, landing, running } = g;
  const start = c - phase;
  const u = MathUtils.clamp((phase - support) / (1 - support), 0, 1);
  const pass = MathUtils.smoothstep(u, 0, 1) - 0.58 * u * u * (1 - u) ** 2;
  // The very first stance predates acceleration. Both feet start at rest.
  const midstance = (strike) => (bout && strike < 0.001 ? 0 : strike + landing);
  const anchor = (strike) => {
    const mid = midstance(strike);
    const w = effort(mid, bout);
    return v(side * lerp(0.112, running ? 0.061 : 0.079, w), 0, stride * distance(mid, bout) - 0.045);
  };
  const foot = anchor(start).lerp(anchor(start + 1), pass);
  foot.z -= stride * distance(c, bout);
  const drive = effort(start + (1 + support) * 0.5, bout);
  const heel =
    (running ? 0.055 : 0.18) *
    (effort(start, bout) * (1 - ease(phase, 0, 0.105)) + effort(start + 1, bout) * ease(u, 0.79, 1));
  const push =
    (running ? 0.96 : 0.69) *
    Math.max(drive, effort(start + support, bout)) *
    ease(phase, support * (running ? 0.305 : 0.6), support + (running ? 0.082 : 0.043)) *
    (1 - ease(u, 0.2, 0.79));
  // Roll about the MTP joint. At heel strike roll about the rear outsole.
  // Fold the toe back during support, release it as the foot leaves the mat.
  const toe = push * (1 - ease(u, 0, 0.34));
  const pitch = push - heel;
  const rise = sin(PI * u) ** 2 * drive;
  const yaw =
    side *
    lerp(0.12, running ? 0.04 : 0.075, lerp(effort(midstance(start), bout), effort(midstance(start + 1), bout), pass));
  const pivot = pitch > 0 ? v(0, -0.0423, 0.1562) : v(0, -0.079, -0.052);
  foot.add(
    pivot
      .clone()
      .sub(pivot.applyQuaternion(rx(pitch)))
      .applyQuaternion(ry(yaw)),
  );
  foot.y += 0.0792 + rise * (running ? 0.228 + 0.2 * (u - 0.4) : 0.075) + 0.064 * (push - toe);
  return { foot, yaw, pitch, toe, recovery: ease(u, 0, 0.14) * ease(drive, 0, 0.2) };
}

function setFoot(side, raider, step, lift) {
  const width = raider ? 0.203 : 0.299;
  const yaw = side * lerp(0.12, raider ? (side > 0 ? 0.31 : 0.13) : 0.255, step);
  return {
    foot: v(side * lerp(0.112, width, step), 0.0792 + 0.06 * lift, -0.045 + side * (raider ? -0.145 : 0.052) * step),
    yaw,
    pitch: 0.14 * lift,
    toe: 0,
  };
}

// A known pole even at extension. Remove the bind direction from each link
// separately. In this rig the shin already points back by about six degrees.
function leg(a, b, hip, target) {
  const { foot, yaw, pitch, toe } = target;
  const d = foot.clone().sub(hip).applyQuaternion(ry(-yaw));
  const length = Math.min(a + b - 0.0001, d.length());
  const plane = ry(yaw).multiply(rz(Math.atan2(d.x, -d.y)));
  const angle = -Math.asin(d.z / d.length());
  const bend = (x, y) => Math.acos(MathUtils.clamp((x * x + length * length - y * y) / (2 * x * length), -1, 1));
  // In recovery let the instep trail the tibia as the knee folds.
  const shin = angle + bend(b, a);
  const follow = shin - 0.56;
  const shoe = pitch + (target.recovery || 0) * 0.5 * (follow - pitch + Math.hypot(follow - pitch, 0.014));
  return [
    plane.clone().multiply(rx(angle - bend(a, b))),
    plane.multiply(rx(shin)),
    ry(yaw).multiply(rx(shoe)),
    rx(-toe),
  ];
}

function arm(joint, s, side, pose) {
  const { swing, open, inward, bend, roll, twist, wrist, curl, fan } = pose;
  // Lower the T-pose first. Rotate the entire bend plane at the shoulder,
  // then flex toward +Z. Palm faces -Y and thumb points +Z in the bind pose.
  joint(
    'upperarm_' + s,
    ry(-side * inward)
      .multiply(rx(-swing))
      .multiply(rz(side * (open - PI / 2)))
      .multiply(rx(roll)),
  );
  joint('lowerarm_' + s, ry(-side * bend).multiply(rx(twist)));
  joint('hand_' + s, ry(-side * wrist).multiply(rz(-side * 0.035 * curl)));
  for (const [i, name] of ['index', 'middle', 'ring', 'pinky'].entries()) {
    const flex = (0.21 + i * 0.047) * curl;
    const digit = (j) => name + '_0' + j + '_' + s;
    joint(digit(1), ry(side * (i - 1.35) * fan).multiply(rz(-side * flex)));
    joint(digit(2), rz(-side * flex * 1.28));
    joint(digit(3), rz(-side * flex * 0.58));
  }
  joint('thumb_01_' + s, ry(side * (0.24 * curl - 2 * fan)).multiply(rx(0.15 * curl)));
  joint('thumb_02_' + s, ry(side * 0.13 * curl));
  joint('thumb_03_' + s, ry(side * 0.17 * curl));
}

export function movementRig(root, bones) {
  const rest = restFrames(root, bones);
  const initial = Object.values(bones).map((b) => [b, b.position.clone(), b.quaternion.clone()]);
  const reset = () => {
    for (const [b, p, r] of initial) {
      b.position.copy(p);
      b.quaternion.copy(r);
    }
  };
  const joint = (n, r) => {
    const b = bones[n];
    b.quaternion.copy(rest[b.parent.name]).invert().multiply(r).multiply(rest[n]);
  };
  const bindVector = (n) => bones[n].position.clone().applyQuaternion(rest[bones[n].parent.name]);
  const origin = bindVector('pelvis');
  const links = sides.map(([s]) => {
    const a = bindVector('calf_' + s),
      b = bindVector('foot_' + s);
    return {
      hip: bindVector('thigh_' + s),
      a: a.length(),
      b: b.length(),
      thigh: q().setFromUnitVectors(a.normalize(), down),
      shin: q().setFromUnitVectors(b.normalize(), down),
    };
  });

  function sample(name, time, lead = 'r') {
    const { duration, gait, role, ready, bout } = movements[name];
    const t = MathUtils.clamp(time, 0, duration),
      phase = (tau * t) / duration;
    const mirror = lead === 'r' ? 1 : -1;
    const cycles = bout ? duration / gait.period - 1 : 0,
      c = gait ? t / gait.period - (bout ? 0.5 : 0) : 0;
    const speed = gait ? effort(c, cycles) : 0,
      running = gait?.running;
    const angle = c * tau,
      swing = cos(angle - 0.17) * speed;
    const wave = name === 'wave' ? pulse(t, 0.24, 1.02, 2.23, 3.04) : 0;
    const hello = wave * sin((t - 1.04) * tau * 1.68) * pulse(t, 0.67, 1.18, 2.13, 2.58);
    const raider = role === 'raider';
    const stage = role && !ready ? Math.min(t, duration - t) : 0;
    const load = ready ? 1 : ease(stage, 0.12, 1.43);
    const breath = gait ? 0 : sin(phase * 2);
    const sway = name === 'idle' || ready ? sin(phase) + 0.19 * sin(phase * 2 - 0.3) : 0;
    const transfer = pulse(stage, 0, 0.41, 0.45, 0.99) - pulse(stage, 0.54, 0.97, 1.06, 1.54);
    const dx =
      mirror *
      ((ready ? 0.022 : 0.042) * sway +
        0.091 * transfer +
        0.036 * wave +
        (running ? 0.022 : 0.038) * speed * sin(angle + 0.18) +
        (raider ? -0.029 : 0) * load);
    const lean = load * (raider ? 0.51 : 0.54) + speed * (running ? 0.24 : 0.063) + 0.013 * breath + 0.016 * wave;
    const yaw = mirror * ((raider ? 0.19 : -0.05) * load + 0.036 * sway - 0.093 * swing - 0.06 * wave);
    const tilt = -0.34 * dx + mirror * 0.044 * speed * sin(angle);
    const pelvis = ry(yaw)
      .multiply(rx(0.72 * lean))
      .multiply(rz(tilt));
    const center = origin
      .clone()
      .add(
        v(
          dx,
          -0.001 -
            0.001 * breath -
            0.004 * sway * sway -
            load * (raider ? 0.147 : 0.16) -
            speed * (running ? 0.079 + 0.027 * cos(2 * (angle - 1.13)) : 0.024 + 0.019 * cos(2 * (angle - 0.48))),
          -0.008 - 0.132 * load - 0.008 * speed,
        ),
      );
    const targets = sides.map(([s, sg], i) => {
      const side = sg * mirror;
      const step = side < 0 ? ease(stage, 0.27, 0.78) : ease(stage, 0.8, 1.32);
      const target = gait
        ? strideFoot(gait, c, (c + 1 + (side < 0 ? 0.5 : 0)) % 1, cycles, sg)
        : setFoot(side, raider, ready ? 1 : step, sin(PI * step) ** 2);
      if (!gait) {
        target.foot.x *= mirror;
        target.yaw *= mirror;
      }
      const link = links[i],
        hip = link.hip.clone().applyQuaternion(pelvis);
      const delta = center.clone().add(hip).sub(target.foot);
      const ceiling = target.foot.y - hip.y + Math.sqrt((link.a + link.b - 0.002) ** 2 - delta.x ** 2 - delta.z ** 2);
      // Ease into the reach limit so neither knee snaps straight.
      center.y -= 0.5 * (center.y - ceiling + Math.hypot(center.y - ceiling, 0.0025 + 0.014 * speed));
      return { target, link, hip };
    });
    bones.pelvis.position.copy(center).applyQuaternion(rest[bones.pelvis.parent.name].clone().invert());
    joint('pelvis', pelvis);
    const turn = mirror * (0.19 * swing + 0.145 * wave + 0.024 * sway);
    for (const [i, w] of [0.25, 0.36, 0.39].entries()) {
      joint(
        'spine_0' + (i + 1),
        ry(turn * w)
          .multiply(rx(0.28 * lean * w))
          .multiply(rz(-1.46 * tilt * w)),
      );
    }
    for (const [n, w] of [
      ['neck_01', 0.56],
      ['Head', 0.44],
    ]) {
      joint(
        n,
        ry(-(turn + yaw) * w)
          .multiply(rx((-0.92 * lean + 0.045 * wave) * w))
          .multiply(rz((0.38 * tilt + 0.061 * wave * mirror) * w)),
      );
    }
    for (const [i, [s, sg]] of sides.entries()) {
      const { target, hip, link } = targets[i];
      const [upper, lower, flat, ball] = leg(link.a, link.b, hip.add(center), target);
      upper.multiply(link.thigh);
      lower.multiply(link.shin);
      joint('thigh_' + s, pelvis.clone().invert().multiply(upper));
      joint('calf_' + s, upper.invert().multiply(lower));
      joint('foot_' + s, lower.invert().multiply(flat));
      joint('ball_' + s, ball);
      const side = sg * mirror,
        reach = side < 0,
        raise = reach ? wave : 0;
      const pump = -side * swing,
        lag = -side * speed * cos(angle - 0.54);
      joint(
        'clavicle_' + s,
        rz(sg * (-0.078 + 0.025 * load + 0.217 * raise + 0.009 * breath)).multiply(
          ry(-sg * (0.058 * pump + 0.08 * load + 0.12 * raise)),
        ),
      );
      const guard = raider ? (reach ? 0.34 : -0.39) : 0.12;
      // Clear the raised thigh as the hips move under the opposite shoulder.
      const clearance = 0.66 * (Math.hypot(dx, 0.008) - sg * dx) * (1 - load);
      arm(joint, s, sg, {
        swing: lerp(
          -0.14 +
            0.022 * breath -
            0.021 * side * sway +
            (guard + 0.14) * load +
            lean +
            speed * (running ? -0.24 : -0.055) +
            (running ? 0.58 : 0.31) * pump,
          0.22,
          raise,
        ),
        open: lerp(
          0.263 +
            clearance +
            0.17 * load * (1 - load) +
            load * (raider ? (reach ? 0.05 : 0.27) : 0.215) +
            (running ? 0.095 : 0.037) * speed,
          1.26 + 0.055 * hello,
          raise,
        ),
        inward: lerp(0.085 + 0.07 * load + 0.018 * speed, -0.085, raise),
        bend: lerp(
          0.225 +
            0.018 * breath +
            0.012 * side +
            load * (raider ? 0.72 : 0.79) +
            speed * (running ? 1.21 : 0.19) +
            0.12 * lag,
          1.84 + 0.158 * hello,
          raise,
        ),
        roll: lerp(0.015 - 0.105 * load - (running ? 0.14 : 0.035) * speed, -1.34, raise),
        twist: lerp(0.005 + 0.32 * load + 0.057 * lag, -0.07, raise),
        wrist: lerp(-0.035 - 0.04 * lag, 0.167 * hello, raise),
        curl: lerp(1 + 0.12 * breath - 0.46 * load + (running ? 0.72 : 0.17) * speed, 0.14, raise),
        fan: 0.021 + 0.026 * load + 0.084 * raise,
      });
    }
    return gait ? gait.stride * distance(c, cycles) : 0;
  }
  return { sample, reset };
}

// Sample once per loaded roster, before cloning the squad. Keep root travel
// in the game simulation. These tracks already fit this rig's pelvis height.
export function movementClips(root) {
  const bones = {};
  root.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
  });
  const rig = movementRig(root, bones);
  const joints = Object.values(bones).filter((b) => b.name !== 'root' && !b.name.includes('leaf'));
  const clips = {};
  for (const name of ['idle', 'raidReady', 'coverReady', 'walk', 'run']) {
    const { duration, gait } = movements[name];
    const count = Math.ceil(duration * (gait ? 60 : 15));
    const times = [],
      positions = [],
      rotations = joints.map(() => []);
    for (let i = 0; i <= count; i++) {
      const t = (duration * i) / count;
      rig.sample(name, t);
      times.push(t);
      positions.push(...bones.pelvis.position);
      joints.forEach((b, k) => rotations[k].push(...b.quaternion));
    }
    const tracks = joints.map((b, k) => new QuaternionKeyframeTrack(b.name + '.quaternion', times, rotations[k]));
    tracks.push(new VectorKeyframeTrack('pelvis.position', times, positions));
    clips[name] = new AnimationClip(name, duration, tracks).optimize();
  }
  rig.reset();
  root.updateMatrixWorld(true);
  return clips;
}

// Match cadence to distance travelled, including the player's uniform height.
// Preserve the support side across the walk/run boundary.
export function strideAction(action, previous, speed, height) {
  const gait = movements[action.getClip().name]?.gait;
  if (!gait) return speed;
  if (previous && previous !== action && movements[previous.getClip().name]?.gait) {
    action.time = (previous.time / previous.getClip().duration) * gait.period;
  }
  return (speed * gait.period) / (gait.stride * height);
}
