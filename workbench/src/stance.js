import { fixHinge, restFrames } from '../../raid/src/anatomy.js';
import { Quaternion, Vector3 } from 'three';
import { twoBone } from '../../studio/src/poseMath.js';

const X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1);
const point = b => b.getWorldPosition(new Vector3());
const ARM = .495; // shoulder to wrist on the clip-authoring rig
const rotation = b => b.getWorldQuaternion(new Quaternion());
function orient(b, q) {
  b.quaternion.copy(rotation(b.parent).invert().multiply(q));
}
function turn(b, axis, radians) {
  orient(b, new Quaternion().setFromAxisAngle(axis, radians).multiply(rotation(b)));
}

// Aim the joint and also orient its hinge. A point target alone leaves the
// upper limb free to roll, turning an elbow bend into a sideways fold.
function limb(a,b,c,target,pole) {
  twoBone(a,b,c,target,pole,1);
  const distal = rotation(b);
  const first = point(b).sub(point(a)).normalize();
  const last = point(c).sub(point(b)).normalize();
  const hinge = first.clone().cross(last).normalize();
  // Both local X axes should be perpendicular to the solved limb plane.
  for (const [joint,axis] of [[a,first],[b,last]]) {
    if (joint === b) orient(b,distal);
    const before = X.clone().applyQuaternion(rotation(joint));
    turn(joint,axis,Math.atan2(before.clone().cross(hinge).dot(axis),before.dot(hinge)));
  }
}

// Inspect each silhouette independently of the shared animation library.
// All offsets are in metres on the clip-authoring rig. +X is the player's left.
export function stance(bones, kind) {
  const upright = kind === 'relaxed', raid = kind === 'raider';
  const root = bones.root.parent;
  const rest = restFrames(root,bones);
  const hips = bones.pelvis;
  const origin = point(hips);
  const limbs = ['l','r'].map(s => {
    const foot = bones['foot_'+s];
    return {s, foot, flat:rotation(foot), ankle:point(foot)};
  });
  const drop = upright ? .005 : raid ? .135 : .128;
  hips.position.copy(hips.parent.worldToLocal(origin.add(new Vector3(
    upright ? 0 : raid ? -.045 : .04, -drop, upright ? -.005 : -.142
  ))));
  const lean = upright ? 0 : raid ? .49 : .43;
  const yaw = upright ? 0 : raid ? .26 : -.12;
  for (const [b, pitch, twist] of [
    [hips,.77,.4],[bones.spine_01,.13,.24],[bones.spine_02,.07,.21],[bones.spine_03,.03,.15],
    [bones.neck_01,-.51,-.6],[bones.Head,-.33,-.4]
  ]) {
    turn(b,X,lean*pitch);
    turn(b,Y,yaw*twist);
  }

  for (const {s,foot,flat,ankle} of limbs) {
    const side = s === 'l' ? 1 : -1;
    const spread = upright ? .027 : raid ? .10 : .14;
    const stagger = upright ? .012 : raid ? -.15 : .065;
    const toe = side * (upright ? .135 : raid ? (side>0 ? .38 : .08) : .28);
    const goal = ankle.add(new Vector3(side*spread,0,side*stagger));
    // The leg under the trailing hip needs more lateral knee clearance.
    const out = upright ? .1 : raid ? (side>0 ? .34 : .15) : (side>0 ? .22 : .38);
    const knee = new Vector3(Math.sin(toe)+side*out,0,Math.cos(toe));
    limb(bones['thigh_'+s],bones['calf_'+s],foot,goal,knee);
    orient(foot,new Quaternion().setFromAxisAngle(Y,toe).multiply(flat));

    const shoulder = bones['upperarm_'+s], elbow = bones['lowerarm_'+s], hand = bones['hand_'+s];
    turn(bones['clavicle_'+s], Z,-side*(upright ? .08 : .055));
    let offset;
    if (upright) offset = new Vector3(side*.095,-.477,.04);
    else if (raid) offset = side>0 ? new Vector3(.215,-.36,-.08) : new Vector3(-.035,-.235,.375);
    else offset = side>0 ? new Vector3(.24,-.29,.245) : new Vector3(-.155,-.305,.282);
    offset.multiplyScalar((point(elbow).distanceTo(point(shoulder))+point(hand).distanceTo(point(elbow)))/ARM); // a longer arm reaches further
    const pole = upright ? new Vector3(side*.16,0,-1) : new Vector3(side*.36,-.65,-1);
    limb(shoulder,elbow,hand,point(shoulder).add(offset),pole);
    // Account for the bind angle between the humerus and forearm on each rig.
    fixHinge(root,bones,rest,elbow.name);
    // Flex each digit toward its palm. The little finger curls more at rest.
    const curlAxis = Z.clone().applyQuaternion(rotation(hand));
    for (const [i,name] of ['index','middle','ring','pinky'].entries()) {
      const curl = (upright ? .24 : .13) + i*.035;
      for (const j of [1,2,3]) {
        const b = bones[name+'_0'+j+'_'+s];
        if (b) turn(b,curlAxis,-side*curl*(j===3 ? .5 : 1));
      }
    }
  }
  // The workbench may scrub these poses or compare two bodies. Cache local
  // transforms once, so repeated sampling never accumulates offsets.
  const pose = Object.values(bones).map(b=>[b,b.position.clone(),b.quaternion.clone()]);
  return () => {
    for (const [bone,p,q] of pose) { bone.position.copy(p); bone.quaternion.copy(q); }
  };
}
