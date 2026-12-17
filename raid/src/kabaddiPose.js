// Clip-specific contact cues in the source timeline (seconds). Everything here
// is sampled at absolute time so scrubbing, replays and live play agree.
import { MathUtils, Quaternion, Vector3 } from 'three';
import { hingeAxis, twoBone } from '../../studio/src/poseMath.js';

const { smoothstep, lerp } = MathUtils;
const up = new Vector3(0, 1, 0);
const world = (b) => b.getWorldPosition(new Vector3());
const rotation = (b) => b.getWorldQuaternion(new Quaternion());
const local = (root, b) => root.worldToLocal(world(b));
const unit = (v) => v.normalize();
const cue = (t, a, b, c, d) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));
export const kabaddiClip = (name) => /^(KB|MC)_/.test(name);

// The source is reduced to sparse keys. Sample the neighbours in time, not
// by index, so a long stationary hold doesn't smear into a short reach.
export function easeReversals(clip) {
  const a = new Quaternion(),
    mid = new Quaternion(),
    b = new Quaternion();
  for (const track of clip.tracks) {
    if (!/^(pelvis|spine|clavicle|upperarm|lowerarm|hand|thigh|calf|foot).*\.quaternion$/.test(track.name)) continue;
    const passes = /^(upperarm|lowerarm|hand)/.test(track.name) ? 4 : 2;
    for (let pass = 0; pass < passes; pass++) {
      const { times, values } = track;
      const sample = track.createInterpolant();
      const result = values.slice();
      for (let i = 1; i < times.length - 1; i++) {
        const t = times[i];
        a.fromArray(sample.evaluate(t - 0.05));
        mid.fromArray(values, 4 * i);
        b.fromArray(sample.evaluate(t + 0.05));
        const fast = smoothstep(Math.max(mid.angleTo(a), mid.angleTo(b)), 0.32, 1.15);
        if (fast) {
          // Stay on the source arc even when it covers more than half a turn.
          a.slerp(mid, 0.5);
          b.slerp(mid, 0.5);
          mid
            .slerp(a.slerp(b, 0.5), fast)
            .normalize()
            .toArray(result, 4 * i);
        }
      }
      track.values = result;
    }
  }
}

function shiftHips(bones, rest, dy, dz = 0) {
  const p = bones.pelvis;
  p.position.add(new Vector3(0, dy, dz).applyQuaternion(rest[p.parent.name].clone().invert()));
  p.updateMatrixWorld(true);
}

// Keep the direction of a planted shoe close to the knee's bend plane.
// Fade out on heel lift, during flight and as the player goes to ground.
export function supportFeet(root, bones, rest, w) {
  const height = local(root, bones.pelvis).y;
  for (const s of ['l', 'r']) {
    const foot = bones['foot_' + s],
      ball = bones['ball_' + s];
    const ankle = local(root, foot),
      toe = local(root, ball);
    const floor = Math.min(ankle.y - 0.079, toe.y - 0.037);
    const knee = local(root, bones['calf_' + s]),
      hip = local(root, bones['thigh_' + s]);
    const load =
      w *
      smoothstep(height, 0.38, 0.68) *
      smoothstep(knee.y - ankle.y, 0.16, 0.35) *
      (1 - smoothstep(floor, 0.018, 0.078)) *
      (1 - smoothstep(Math.abs(toe.y - ankle.y + 0.042), 0.018, 0.082));
    if (!load) continue;
    const axis = unit(ankle.sub(hip)),
      bend = knee.sub(hip);
    bend.addScaledVector(axis, -bend.dot(axis));
    const shoe = rotation(root).invert().multiply(rotation(foot)).multiply(rest[foot.name].clone().invert());
    const forward = new Vector3(0, 0, 1).applyQuaternion(shoe);
    const yaw = Math.atan2(forward.x, forward.z);
    const error = Math.atan2(bend.x * forward.z - bend.z * forward.x, bend.x * forward.x + bend.z * forward.z);
    const steer = smoothstep(bend.length(), 0.035, 0.11) * (1 - smoothstep(Math.abs(error), 0.85, 1.55));
    const goal = rotation(foot.parent)
      .invert()
      .multiply(rotation(root))
      .multiply(new Quaternion().setFromAxisAngle(up, yaw + 0.65 * error * steer))
      .multiply(rest[foot.name]);
    foot.quaternion.slerp(goal, 0.85 * load);
    foot.updateMatrixWorld(true);
  }
}

// Measure the actual shoe on each build. Only pull down takes known to
// have continuous support. Jump, fall and run flight stays in the clip.
export function soleCorrection(low, action) {
  if (!Number.isFinite(low)) return 0;
  if (low <= 0) return -low;
  const name = action?.getClip().name;
  return /^(MC_(walk|prowl|shuffle|duck|stance)|KB_(mc_|idle_|react_dejected|def_chain_shuffle|def_taunt_clap))/.test(
    name,
  )
    ? -low * action.getEffectiveWeight()
    : 0;
}

// The respect gesture needs a squat as well as a bow. Keep both ankles in
// place while the pelvis drops, before solving the hand down to the mat.
export function squat(root, bones, rest, w) {
  const feet = ['l', 'r'].map((s) => [s, world(bones['foot_' + s]), rotation(bones['foot_' + s])]);
  shiftHips(bones, rest, -0.25 * w, -0.115 * w);
  for (const [s, goal, q] of feet) {
    const thigh = bones['thigh_' + s],
      foot = bones['foot_' + s];
    const pole = new Vector3(s === 'l' ? 0.38 : -0.38, 0, 1).applyQuaternion(rotation(root));
    twoBone(thigh, bones['calf_' + s], foot, goal, pole, 1, hingeAxis(rest, thigh.name));
    foot.quaternion.copy(rotation(foot.parent).invert()).multiply(q);
  }
  root.updateMatrixWorld(true);
}

export function handShape(name, t, s) {
  const right = s === 'r';
  if (name === 'KB_cel_fist_pump' && !right) return [3.1, 0.006, cue(t, 0, 0.35, 2.1, 2.5)];
  if (name === 'KB_cel_chest_thump' && right) return [3.05, 0.007, cue(t, 0, 0.27, 1.86, 2.35)];
  if (name === 'KB_cel_namaste') return [0.1, 0.006, cue(t, 0, 0.38, 2, 2.4)];
  if (name === 'KB_def_taunt_clap') return [0.15, 0.015, 1 - smoothstep(t, 0.8, 1.3)];
  if (name === 'KB_react_revival') return [0.19, 0.025, 1];
  if (name.startsWith('KB_cel_team_highfive') && right) return [0.13, 0.07, cue(t, 0.45, 0.83, 1.1, 1.5)];
  if (name === 'KB_cel_touch_mat' && right) return [0.16, 0.042, cue(t, 0.3, 0.72, 1, 1.4)];
  if (name.startsWith('KB_def_chain_shuffle__') && !name.endsWith('raider')) {
    if (name.endsWith('__cover') || (right ? name.endsWith('right_corner') : name.endsWith('left_corner')))
      return [1.95, 0.015, 1];
  }
  if (/^KB_def_(ankle_hold|thigh_hold|thigh_dive|waist_hold|chain_close)__/.test(name) && !name.endsWith('raider')) {
    const hit = name.includes('thigh_hold') ? 1 : 0.75;
    return [lerp(0.24, 2.35, smoothstep(t, hit - 0.08, hit + 0.18)), 0.028, smoothstep(t, 0.16, hit - 0.1)];
  }
  if (/^KB_raid_.*hand_touch__raider/.test(name) && right !== name.includes('running'))
    return [0.12, 0.075, cue(t, 0.22, 0.53, 0.84, 1.16)];
  return null;
}

// Wrist targets are in the player's facing frame. Mirror elbow poles so the
// forearms can meet in front of the chest without crossing the upper arms.
export function gesture(root, bones, rest, name, t, s, weight) {
  const sign = s === 'l' ? 1 : -1;
  const upper = bones['upperarm_' + s],
    lower = bones['lowerarm_' + s],
    hand = bones['hand_' + s];
  let target, w, palm;
  const pole = new Vector3(0.75 * sign, -1, -0.5);
  if (name === 'KB_cel_namaste' || name === 'KB_def_taunt_clap' || name === 'KB_react_revival') {
    const bow = name === 'KB_cel_namaste';
    w = bow ? cue(t, 0, 0.4, 2, 2.4) : name === 'KB_react_revival' ? 1 : 1 - smoothstep(t, 0.8, 1.3);
    const width = bow ? 0.034 : 0.034 + 0.19 * (0.5 + 0.5 * Math.cos(t * Math.PI * 5));
    target = local(root, bones.spine_03).add(new Vector3(sign * width, bow ? 0.055 : 0, bow ? 0.235 : 0.34));
    // Bind fingers point outwards and the palm faces down.
    palm = new Quaternion()
      .setFromAxisAngle(new Vector3(0, 0, 1), (sign * Math.PI) / 2)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI));
  } else if (name.startsWith('KB_cel_team_huddle__')) {
    // Reach over one neighbour and under the next so elbows can interlock.
    w = 1;
    target = new Vector3(sign * .422, local(root,upper).y + .055 + sign * .06, .425);
    pole.set(sign, sign * .3, -.62);
  } else if (name.startsWith('KB_cel_team_highfive') && s === 'r') {
    w = cue(t, 0.69, 0.87, 1.1, 1.5);
    target = new Vector3(0, 1.89, 0.393);
    pole.set(-0.38, -0.65, 0.52);
    palm = new Quaternion()
      .setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
      .multiply(new Quaternion().setFromAxisAngle(up, Math.PI / 2));
  } else if (name === 'KB_cel_touch_mat' && s === 'r') {
    w = cue(t, 0.3, 0.75, 1, 1.45);
    target = new Vector3(-0.21, 0.12, 0.415);
  } else return;
  w *= weight;
  if (!w) return;
  twoBone(
    upper,
    lower,
    hand,
    root.localToWorld(target),
    pole.applyQuaternion(rotation(root)),
    w,
    hingeAxis(rest, upper.name),
  );
  if (palm)
    hand.quaternion.slerp(
      rotation(lower).invert().multiply(rotation(root)).multiply(palm).multiply(rest[hand.name]),
      w,
    );
}
