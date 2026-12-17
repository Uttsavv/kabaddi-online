import { MathUtils, Vector3 } from 'three';
import { constrainReach } from '../../raid/src/anatomy.js';
import { driveCorrectives } from '../../raid/src/correctives.js';
import { twoBone, hingeAxis } from '../../studio/src/poseMath.js';

// Clip time in seconds, including approach and release, from studio/src/moves.js.
// Target points follow the moving limb rather than a fixed spot on the court.
const contacts = {
  KB_raid_hand_touch__raider: [0.35, 0.6, 0.78, 1.05, { r: ['lowerarm_l', 'upperarm_l', 0.12] }],
  KB_raid_running_hand_touch__raider: [0.4, 0.62, 0.72, 0.95, { l: ['upperarm_l', 'lowerarm_l', 0.16] }],
  KB_def_ankle_hold__corner: [0.55, 0.76, 2.6, 3.2, { l: ['foot_r', 'calf_r', 0.09], r: ['foot_r', 'calf_r', 0.38] }],
  KB_def_thigh_hold__cover: [0.7, 1, 2.3, 3, { l: ['thigh_r', 'calf_r', 0.48], r: ['calf_r', 'foot_r', 0.12] }],
  KB_def_thigh_dive__defender: [0.5, 0.72, 1.5, 2.3, { l: ['thigh_l', 'calf_l', 0.4], r: ['thigh_r', 'calf_r', 0.4] }],
  KB_def_waist_hold__defender: [
    0.5,
    0.75,
    2.8,
    3.3,
    { l: ['pelvis', 'spine_01', 0.45], r: ['pelvis', 'spine_01', 0.45] },
  ],
};
const point = (b) => b.getWorldPosition(new Vector3());
export function partnerContact(lanes, time, edits) {
  if (lanes.length !== 2) return;
  const lane = lanes.find((l) => contacts[l.seq[0].clip]);
  if (!lane) return;
  const { clip, speed = 1 } = lane.seq[0];
  if (Object.keys(edits?.[clip] ?? {}).length) return;
  const [start, on, off, end, targets] = contacts[clip],
    t = time * speed;
  const w = MathUtils.smoothstep(t, start, on) * (1 - MathUtils.smoothstep(t, off, end));
  if (!w) return;
  const { actor } = lane,
    { root, bones, rest } = actor;
  const other = lanes.find((l) => l !== lane).actor.bones;
  for (const [s, [from, to, fraction]] of Object.entries(targets)) {
    const upper = bones['upperarm_' + s],
      lower = bones['lowerarm_' + s],
      hand = bones['hand_' + s];
    const shoulder = point(upper);
    const goal = point(other[from]).lerp(point(other[to]), fraction);
    const reach = goal.distanceTo(shoulder);
    // Keep the wrist on the near surface of the arm, leg or waist.
    const radius = from === 'pelvis' ? 0.19 : from.startsWith('thigh') ? 0.105 : 0.08;
    goal.lerp(shoulder, Math.min(0.5, radius / Math.max(0.001, reach)));
    const pole = new Vector3(s === 'l' ? 0.8 : -0.8, -1, -0.55).transformDirection(root.matrixWorld);
    // Leave a deliberate miss alone if the user moves the partners apart.
    const blend = w * (1 - MathUtils.smoothstep(reach - radius, 0.68, 0.96));
    if (!blend) continue;
    twoBone(upper, lower, hand, goal, pole, blend, hingeAxis(rest, upper.name));
    constrainReach(actor, s);
  }
  driveCorrectives(actor.correctives);
}
