"""Render both squads at eight azimuths and two elevations from the saved Blender scene."""
from pathlib import Path
import bpy, math, sys

work = Path(sys.argv[-1])
turn = bpy.data.scenes['Head turntables']
bpy.context.window.scene = turn
pivots = [o for o in turn.objects if o.type=='EMPTY']
assert len(pivots)==14 and all(len(o.children)==3 for o in pivots)
assert all(i.packed_file for i in bpy.data.images if i.source=='FILE')
assert len(bpy.data.objects['SuperHero_Court'].data.shape_keys.key_blocks)==64
assert len(bpy.data.objects['Eyes'].data.shape_keys.key_blocks)==29
for angle in range(360):
    turn.frame_set(angle+1)
    deps = bpy.context.evaluated_depsgraph_get()
    assert all(abs(o.evaluated_get(deps).rotation_euler.z-math.radians(angle))<1.e-5 for o in pivots), angle
print('Verified all 360 orientations on',len(pivots),'players')
views = [(a,0) for a in range(0,360,45)]+[(0,53),(0,-34)]
for angle,tilt in views:
    turn.frame_set(angle+1)
    for pivot in pivots:
        pivot.rotation_euler.x = math.radians(tilt)
    turn.render.filepath = str(work/('angle-%03d-%d.png'%(angle,tilt)))
    bpy.ops.render.render(write_still=True,scene=turn.name)

# Two proof sheets keep each player in the same column across all angles.
import numpy as np
w,h = turn.render.resolution_x,turn.render.resolution_y//2
for row,name in enumerate(('Hawks','Cobras')):
    proof = bpy.data.images.new(name,width=w,height=h*len(views))
    pixels = np.empty((h*len(views),w,4),np.float32)
    for j,(angle,tilt) in enumerate(reversed(views)):
        f = bpy.data.images.load(str(work/('angle-%03d-%d.png'%(angle,tilt))))
        frame = np.empty((h*2,w,4),np.float32)
        f.pixels.foreach_get(frame.ravel())
        pixels[j*h:(j+1)*h] = frame[row*h:(row+1)*h]
        bpy.data.images.remove(f)
    proof.pixels.foreach_set(pixels.ravel())
    proof.filepath_raw = str(Path('art/Roster-'+name+'.png').resolve())
    proof.file_format = 'PNG'
    proof.save()
