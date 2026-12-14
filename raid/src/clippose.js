// three's PropertyMixer only writes a bone when its mixed value changed since its own
// last write. On a still track (an idle hold, a clamped one-shot, a paused scrub) the bone
// keeps whatever was layered on it last frame, so twist, lean, IK and pose edits pile up
// and fold the body. Every mixer.update in the repo goes through here: it puts back last
// frame's clean clip pose, runs the mixer, then remembers the new clean pose so procedural
// layers can be added on top and thrown away next frame.
const SNAP = new WeakMap();

export function mixClean(mixer, dt) {
  let snap = SNAP.get(mixer);
  if (!snap) {
    snap = [];
    mixer.getRoot().traverse((o) => { if (o.isBone) snap.push([o, o.quaternion.clone(), o.position.clone(), o.scale.clone()]); });
    SNAP.set(mixer, snap);
  } else for (const [b, q, p, s] of snap) { b.quaternion.copy(q); b.position.copy(p); b.scale.copy(s); }
  mixer.update(dt);
  for (const [b, q, p, s] of snap) { q.copy(b.quaternion); p.copy(b.position); s.copy(b.scale); }
}
