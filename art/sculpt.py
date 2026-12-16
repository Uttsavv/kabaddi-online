"""Regional shape keys for the two fitted athletes. Coordinates in metres, Y up."""
import numpy as np


def fade(x, start, end):
    t = np.clip((x - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x, centre, radius):
    return np.exp(-((x - centre) / radius) ** 2)


def strokes(pos, power):
    x, h, z = pos.T
    a, side = abs(x), np.sign(x)
    front = fade(z, -.055, .035)
    rear = fade(z, -.035, -.110)
    # Give the back a high scapular plane. Keep the lumbar hollow above the
    # iliac crest and carry the lower ribs into the obliques in profile.
    core = fade(h, .94, 1.10) * fade(h, 1.515, 1.445) * fade(a, .224, .146)
    d = np.zeros_like(pos)
    d[:, 2] = core * (
        rear * (.009 * bell(h, 1.18, .095) - .026 * bell(h, 1.403, .105))
        + front * (.012 * bell(h, 1.345, .075) - .012 * bell(h, 1.12, .135))
        - .009 * bell(h, 1.09, .12))
    d[:, 0] = x * core * (.045 * bell(h, 1.155, .09) - .040 * bell(h, 1.34, .10))
    yield 'Rib cage and back', d

    # Build glutes behind the hip sockets. Retain a shallow cleft and avoid
    # pinching the upper adductors when the athlete widens their stance.
    d = np.zeros_like(pos)
    hips = bell(h, .925, .109) * fade(h, .68, .82) * fade(h, 1.15, 1.035)
    d[:, 2] = -hips * (rear * (.031 + .022 * bell(a, .082, .068)) + .006 * front)
    inner = fade(a, .094, .023) * fade(a, 0, .028)
    d[:, 0] = -side * .017 * inner * bell(h, .823, .090)
    # Soften the abrupt shorts-to-knee taper, with the inner quad lower.
    quad = bell(h, .645, .085)
    d[:, 0] += side * ((a-.106) * (.075*quad - .042*bell(h,.766,.062))
                       - .006*inner*bell(h,.604,.050))
    d[:, 2] += .010 * front * quad - .009 * rear * bell(h, .794, .078)
    yield 'Hips and quadriceps', d

    # Narrow the distal calf around each tibia, projecting the ankle bones
    # slightly lower on the outside. Preserve the shoe and the contact plane.
    d = np.zeros_like(pos)
    shin = fade(h, .119, .16) * fade(h, .51, .425)
    outside = fade(a, .095, .135)
    ankle = bell(h, .155 - .014*outside, .022)
    calf = bell(h, .372 + .042*outside, .090)
    d[:, 0] = side*(a-.114)*shin * (
        -.165*bell(h,.207,.078) + .066*ankle + .044*calf)
    d[:, 2] = shin * (.007*rear*bell(h,.191,.071) - .006*rear*calf
                      + .005*fade(z,-.069,-.03)*bell(h,.255,.11))
    yield 'Calves and Achilles', d

    # Round the deltoid into the upper arm. Let the trapezius meet a visible
    # neck below the jaw. Do not disturb the facial features or wrist pivot.
    d = np.zeros_like(pos)
    top = fade(h,1.445,1.50)*fade(h,1.544,1.507)
    d[:, 1] = -top*(.015*bell(a,.092,.065) + .006*bell(a,.245,.045))
    d[:, 0] = -x*.062*bell(h,1.513,.032)*fade(a,.105,.065)*top
    arm = fade(h,1.29,1.36)*fade(h,1.54,1.505)*fade(a,.15,.21)
    fullness = .10*bell(a,.236,.055) + .12*bell(a,.349,.060) - .075*bell(a,.52,.061)
    d[:, 1] += arm*(h-1.441)*fullness
    d[:, 2] = arm*((z+.065)*fullness + .012*bell(a,.293,.119))
    yield 'Neck, shoulders and arms', d


def sculpt(pos, power):
    layers = list(strokes(pos, power))
    for _, delta in layers:
        pos += delta
    return layers


def shape_keys(body, pos, layers):
    """Restore editable strokes on Blender's UV-welded, Z-up rigged mesh."""
    from mathutils.kdtree import KDTree
    points = KDTree(len(pos))
    for i, (x,h,z) in enumerate(pos):
        points.insert((x,-z,h), i)
    points.balance()
    mesh = body.data
    ids = []
    for v in mesh.vertices:
        _, i, distance = points.find(v.co)
        if distance > .0005:
            raise ValueError((distance, v.co, pos[i], body.matrix_world))
        ids.append(i)
    basis = body.shape_key_add(name='Basis', from_mix=False)
    base = pos[ids].copy()
    for _, delta in reversed(layers):
        base -= delta[ids]

    def set_points(key, coords):
        key.data.foreach_set('co', np.column_stack((coords[:,0], -coords[:,2], coords[:,1])).ravel())

    set_points(basis, base)
    for name, delta in layers:
        key = body.shape_key_add(name=name, from_mix=False)
        set_points(key, base + delta[ids])
        key.value = 1.0
    body.active_shape_key_index = 1
    mesh.update()
