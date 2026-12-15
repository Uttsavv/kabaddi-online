"""Weight corrections for the Fit bind mesh. Input coordinates are metres, Y-up."""
import numpy as np


def _ramp(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def refine(pos, joints, weights, names):
    """Reassign Fit skin influences in place, before changing body shape.

    Apply masks in bind space so duplicated UV seam vertices agree. Preserve
    the existing hinge and finger weights. Use the skin's joint order, which
    differs from the order of nodes in the glTF file.
    """
    index = {name: i for i, name in enumerate(names)}
    row = np.arange(len(pos))[:, None]
    influence = np.zeros((len(pos), len(names)), dtype=np.float64)
    np.add.at(influence, (row, joints), weights)
    x, height, _ = pos.T

    # The hip socket is at .971 m, the first spine joint at 1.072 m.
    # Let the pelvis carry the shorts when the trunk turns over planted legs.
    fix = 1.0 - _ramp(height, .972, 1.117)
    for name in ('spine_01', 'spine_02'):
        spill = influence[:, index[name]] * fix
        influence[:, index[name]] -= spill
        influence[:, index['pelvis']] += spill

    # Each shoulder pivot sits .212 m from the midline. Distribute medial
    # deltoid motion to the clavicle. Keep the lower armpit with the ribs.
    collar = _ramp(height, 1.365, 1.50)
    for side, sign in (('l', 1), ('r', -1)):
        arm = index['upperarm_' + side]
        free = _ramp(sign * x, .104, .255) * _ramp(height, 1.245, 1.38)
        spill = influence[:, arm] * (1.0 - free)
        influence[:, arm] -= spill
        influence[:, index['clavicle_' + side]] += spill * collar
        influence[:, index['spine_03']] += spill * (1.0 - collar)

    # Stable sorting makes tied influences reproducible across Blender runs.
    keep = np.argsort(-influence, axis=1, kind='stable')[:, :4]
    selected = influence[row, keep]
    total = selected.sum(axis=1, keepdims=True)
    if not np.all(total > 0):
        raise ValueError('Fit skin contains an unweighted vertex')
    joints[:] = keep
    weights[:] = selected / total
