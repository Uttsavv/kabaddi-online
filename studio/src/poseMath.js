import * as THREE from 'three';

export function elbowPole(fwd, side, out = new THREE.Vector3()) {
  // In the +Z facing rig, anatomical right is -X.
  return out.set(-0.6 * fwd.x - side * 0.7 * fwd.z, -1, -0.6 * fwd.z + side * 0.7 * fwd.x).normalize();
}

const inverse = new THREE.Matrix4();
const axis = new THREE.Vector3(), bend = new THREE.Vector3(), first = new THREE.Vector3(), second = new THREE.Vector3();
const upperGoal = new THREE.Quaternion(), lowerGoal = new THREE.Quaternion(), swing = new THREE.Quaternion();

// Solve in the shoulder/hip parent's frame. A world-space triangle distorts
// the lengths and angles when height and width are scaled independently.
export function twoBone(upper, lower, end, target, pole, w) {
  if (w <= 0.001) return;
  upper.parent.updateWorldMatrix(true, false);
  inverse.copy(upper.parent.matrixWorld).invert();
  first.copy(lower.position).multiply(upper.scale).applyQuaternion(upper.quaternion);
  second.copy(end.position).multiply(lower.scale).applyQuaternion(lower.quaternion).multiply(upper.scale);
  const a = first.length(), b = second.length();
  if (Math.min(a, b) < 1e-7) return;
  axis.copy(target).applyMatrix4(inverse).sub(upper.position);
  const reach = axis.length();
  if (reach < 1e-7) axis.copy(first);
  axis.normalize();
  bend.copy(pole).transformDirection(inverse);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-8) bend.copy(first).addScaledVector(axis, -first.dot(axis));
  if (bend.lengthSq() < 1e-8) {
    if (Math.abs(axis.y) < 0.9) bend.set(0, -1, 0);
    else bend.set(0, 0, 1);
    bend.addScaledVector(axis, -bend.dot(axis));
  }
  bend.normalize();
  // Retain a slight bend at full reach and avoid folding through the joint.
  const maxFlex = end.name.startsWith('hand') ? 145 : 155;
  const minReach = Math.sqrt(a*a + b*b + 2*a*b*Math.cos(THREE.MathUtils.degToRad(maxFlex)));
  const d = THREE.MathUtils.clamp(reach, minReach, (a + b) * 0.999);
  const x = (a*a - b*b + d*d) / (2*d);
  bend.multiplyScalar(Math.sqrt(Math.max(0, a*a - x*x))).addScaledVector(axis, x);
  axis.multiplyScalar(d).sub(bend).normalize();
  upperGoal.setFromUnitVectors(first.normalize(), bend.normalize()).multiply(upper.quaternion);
  axis.applyQuaternion(swing.copy(upperGoal).invert());
  lowerGoal.setFromUnitVectors(second.normalize(), axis).multiply(lower.quaternion);
  upper.quaternion.slerp(upperGoal, w);
  lower.quaternion.slerp(lowerGoal, w);
  upper.updateMatrixWorld(true);
}
