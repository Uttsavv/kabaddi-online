"""dump.py out.bin take:start:end:step ... writes canonical poses for view/takes.ts."""
import json
import sys
import numpy as np
import retarget as rt

out, specs = sys.argv[1], sys.argv[2:]
head, blobs = [], []
for spec in specs:
    take, *r = spec.split(':')
    rot, root, con = rt.cached(take)
    a = int(r[0]) if r and r[0] else 0
    b = int(r[1]) if len(r) > 1 and r[1] else len(rot)
    k = int(r[2]) if len(r) > 2 and r[2] else max(1, (b - a) // 14)
    ix = np.arange(a, min(b, len(rot)), k)
    head.append({'take': take, 'frames': ix.tolist(), 'total': len(rot), 'contacts': con[ix].astype(int).tolist()})
    blobs.append(np.concatenate([rot[ix].reshape(len(ix), -1), root[ix]], 1).astype(np.float32).tobytes())
h = json.dumps({'rest': rt.REST.tolist(), 'names': rt.NAMES, 'parents': rt.PARENT, 'takes': head}).encode()
h += b' ' * (-len(h) % 4)
with open(out, 'wb') as f:
    f.write(len(h).to_bytes(4, 'little') + h + b''.join(blobs))
