import { soleCorrection } from '../../raid/src/kabaddiPose.js';
import { Vector3 } from 'three';
import { lowestPoint } from '../../raid/src/selfcontact.js';

const soles = new WeakMap();
const v = new Vector3();

// Only inspect vertices dominated by foot bones. Bone origins are inside
// the shoe and differ between bodies. The cached indices are pose-independent.
function footVertices(mesh) {
  const { geometry, skeleton } = mesh;
  if (soles.has(geometry)) return soles.get(geometry);
  const { skinIndex, skinWeight } = geometry.attributes;
  const foot = skeleton.bones.map(b => /^(foot|ball|ball_leaf)_[lr]$/.test(b.name));
  const ids = [];
  for (let i = 0; i < skinIndex.count; i++) {
    let weight = 0;
    for (let j = 0; j < 4; j++) {
      if (foot[skinIndex.getComponent(i, j)]) weight += skinWeight.getComponent(i, j);
    }
    if (weight > 0.5) ids.push(i);
  }
  soles.set(geometry, ids);
  return ids;
}

export function groundOffset({ root, body }, action = null) {
  if (!body || root.scale.y <= 0) return 0;
  root.updateMatrixWorld(true);
  let low = Infinity;
  for (const i of footVertices(body)) {
    body.getVertexPosition(i, v).applyMatrix4(body.matrixWorld);
    low = Math.min(low, v.y);
  }
  // Ignore the previous correction and authored placement. Keep jump height.
  const sole = soleCorrection((low - root.position.y) / root.scale.y, action);
  // A body lying on the mat rests on it, whatever part is lowest.
  return Math.max(sole, (root.position.y - lowestPoint(root)) / root.scale.y);
}
