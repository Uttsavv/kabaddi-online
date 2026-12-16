"""Validate the saved animation and render a progression from ready to release."""
from pathlib import Path
import bpy
import numpy as np
import sys

work = Path(sys.argv[-1])
scene = bpy.data.scenes['Raid and tackle']
bpy.context.window.scene = scene
assert scene.frame_end == 180 and scene.render.fps == 30
bodies = [o for o in scene.objects if 'SuperHero_Court' in o.name]
eyes = [o for o in scene.objects if 'Eyes' in o.name]
assert len(bodies)==len(eyes)==14
for frame in range(1,181):
    scene.frame_set(frame)
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in bodies:
        keys = obj.evaluated_get(deps).data.shape_keys.key_blocks
        assert all(0 <= keys[k].value <= 1 for k in ('Blink','Focus','Strain','Relief'))
        if frame==104:
            assert keys['Strain'].value > .55
        if frame==157:
            assert keys['Relief'].value > .55
    for obj in eyes:
        mapping = next(n for n in obj.evaluated_get(deps).data.materials[0].node_tree.nodes if n.type=='MAPPING')
        closure = obj.evaluated_get(deps).data.shape_keys.key_blocks['Blink'].value
        assert abs(mapping.inputs['Scale'].default_value.y + closure - 1) < 1e-5

def render(frame,name):
    scene.frame_set(frame)
    scene.render.filepath = str(work/(name+str(frame)+'.png'))
    bpy.ops.render.render(write_still=True,scene=scene.name)
    return scene.render.filepath

for frame in (20,88,104,157):
    render(frame,'study')
scene.camera.location.x = -1.02
scene.camera.location.z = 1.88
scene.camera.data.ortho_scale = .306
scene.cycles.samples = 12
w,h = 360,408
scene.render.resolution_x,scene.render.resolution_y = w,h
frames = [1,31,88,104,157]
pixels = np.empty((h,w*len(frames),4),np.float32)
for j,frame in enumerate(frames):
    image = bpy.data.images.load(render(frame,'detail'))
    column = np.empty((h,w,4),np.float32)
    image.pixels.foreach_get(column.ravel())
    pixels[:,j*w:(j+1)*w] = column
    bpy.data.images.remove(image)
proof = bpy.data.images.new('Expressions',width=w*len(frames),height=h)
proof.pixels.foreach_set(pixels.ravel())
proof.filepath_raw = str(work/'expressions.png')
proof.file_format = 'PNG'
proof.save()
