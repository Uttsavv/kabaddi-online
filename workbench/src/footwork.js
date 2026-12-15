import { Vector3, Quaternion, MathUtils } from 'three';
import { twoBone } from '../../studio/src/poseMath.js';

const point = b => b.getWorldPosition(new Vector3());
const rotation = b => b.getWorldQuaternion(new Quaternion());
function orient(b, world) {
  b.quaternion.copy(rotation(b.parent).invert().multiply(world));
}

// Original drill, in metres. Sample from rest, including on a backwards seek.
// The left hand is offered to the chain. The right covers the raider.
export const cycle = 2.4;
export function shuffle(bones) {
  const rest = Object.values(bones).map(b => [b, b.position.clone(), b.quaternion.clone()]);
  const hips = bones.pelvis, center = point(hips);
  const legs = ['l','r'].map(side => {
    const foot = bones['foot_'+side];
    return { side, foot, start: point(foot), flat: rotation(foot) };
  });
  return time => {
    for (const [b,p,q] of rest) { b.position.copy(p); b.quaternion.copy(q); }
    const half = cycle / 2;
    const direction = time % cycle < half ? 1 : -1;
    const t = (time % half) / half;
    const shift = (a,b) => MathUtils.smootherstep(t,a,b);
    const stride = .28;
    const load = shift(0,.21) - shift(.25,.56);
    const transfer = shift(.32,.65) - shift(.78,1);
    const travel = direction * stride * (shift(.19,.83) - .5);
    hips.position.copy(hips.parent.worldToLocal(center.clone().add(new Vector3(
      travel + direction * (.065*transfer - .065*load), -.135 - .034*load + .022*transfer, -.055
    ))));
    for (const [b,lean] of [[bones.spine_01,.17],[bones.spine_02,.12],[bones.spine_03,.08],[bones.neck_01,-.21]]) {
      orient(b, new Quaternion().setFromAxisAngle(new Vector3(1,0,0), lean).multiply(rotation(b)));
    }
    for (const {side,foot,start,flat} of legs) {
      const sign = side === 'l' ? 1 : -1;
      const step = direction === sign ? shift(.19,.49) : shift(.56,.86);
      const goal = start.clone().add(new Vector3(sign*.13 + direction*stride*(step-.5), .046*Math.sin(Math.PI*step), -sign*.065));
      twoBone(bones['thigh_'+side], bones['calf_'+side], foot, goal, new Vector3(sign*.55,0,1), 1);
      // Hold the planted shoe in a slight turnout. Let the heel release
      // during swing, returning to the same sole plane before contact.
      const release = Math.sin(Math.PI*step) * (1-step);
      const toe = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),sign*.23);
      const pitch = new Quaternion().setFromAxisAngle(new Vector3(1,0,0),.19*release);
      orient(foot, toe.multiply(pitch).multiply(flat));
      const arm = bones['upperarm_'+side];
      const hand = point(arm).add(sign === 1 ? new Vector3(.37,-.29,.13) : new Vector3(-.085,-.415,.235+.05*load));
      twoBone(arm, bones['lowerarm_'+side], bones['hand_'+side], hand, new Vector3(sign*.36,-.72,-.72), 1);
    }
  };
}
