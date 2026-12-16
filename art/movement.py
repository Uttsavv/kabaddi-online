"""Create an independent, scrubbable Blender study from Roster.blend and the match GLB."""
import bpy
import json
from math import pi
from mathutils import Quaternion, Vector
from pathlib import Path
import sys

work = Path(sys.argv[-1])
data = json.loads((work/'movement.json').read_text())
scene = bpy.data.scenes.new('Basic movement')
bpy.context.window.scene = scene
source = bpy.data.collections['Editable rig and player keys']
for old in list(bpy.data.scenes):
    if old != scene:
        bpy.data.scenes.remove(old)
scene.render.fps = data['fps']
scene.frame_end = len(data['tracks'][0]['frames'])
for frame,label in data['tracks'][0]['markers'].items():
    scene.timeline_markers.new(label,frame=int(frame))

def animate(obj, path, values):
    # Write full curves in bulk, linear between the measured samples.
    if not obj.animation_data:
        obj.animation_data_create()
    if not obj.animation_data.action:
        obj.animation_data.action = bpy.data.actions.new(obj.name+' · movement')
    action = obj.animation_data.action
    for i,column in enumerate(zip(*values)):
        curve = action.fcurves.new(data_path=path,index=i)
        curve.keyframe_points.add(len(column))
        curve.keyframe_points.foreach_set('co',[a for j,x in enumerate(column,1) for a in (j,x)])
        for pt in curve.keyframe_points:
            pt.interpolation='LINEAR'
        curve.update()
    obj.animation_data.action_slot=action.slots[0]

for i,track in enumerate(data['tracks']):
    if i:
        before=set(scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(Path('studio/athlete/roster.glb').resolve()),
                                  merge_vertices=True,guess_original_bind_pose=False,
                                  bone_heuristic='BLENDER')
        group = bpy.data.collections.new('v11 · left lead')
        for obj in set(scene.objects)-before:
            obj.animation_data_clear()
            for old in list(obj.users_collection):
                old.objects.unlink(obj)
            if obj.name.startswith('Icosphere'):
                continue
            group.objects.link(obj)
    else:
        group = source
        group.name='v12 · right lead'
        group.hide_viewport=group.hide_render=False
    rig = next(obj for obj in group.objects if obj.type=='ARMATURE')
    rig.data.pose_position='POSE'
    for bone in rig.pose.bones:
        bone.matrix_basis.identity()
    frames=track['frames']
    for j,name in enumerate(track['names']):
        bone=rig.pose.bones[name]
        basis=bone.bone.matrix_local.to_quaternion()
        inverse=basis.inverted()
        rotations=[]
        for frame in frames:
            rot=inverse @ Quaternion(frame['rotations'][j]) @ basis
            if rotations and rot.dot(rotations[-1]) < 0:
                rot.negate()
            rotations.append(rot)
        bone.rotation_mode='QUATERNION'
        animate(rig,bone.path_from_id('rotation_quaternion'),rotations)
        if name=='pelvis':
            animate(rig,bone.path_from_id('location'),[inverse @ Vector(frame['offset']) for frame in frames])
    for obj in group.objects:
        if obj.type!='MESH' or not obj.data.shape_keys:
            continue
        keys=obj.data.shape_keys
        keys.key_blocks['Player_'+str(track['index'])].value=1
        for key in frames[0]['keys']:
            if key in keys.key_blocks:
                animate(keys,keys.key_blocks[key].path_from_id('value'),[(f['keys'][key],) for f in frames])
    for x,angle in ([(-1.16,0),(0,pi/2)] if not i else [(1.16,pi*.88)]):
        inst=bpy.data.objects.new(group.name,None)
        inst.instance_type='COLLECTION'
        inst.instance_collection=group
        inst.location.x=x
        inst.rotation_euler.z=angle
        scene.collection.objects.link(inst)

cam=bpy.data.objects.new('Front, profile and rear',bpy.data.cameras.new('Review'))
scene.collection.objects.link(cam)
cam.data.type='ORTHO'
cam.data.ortho_scale=3.62
cam.location=(0,-6,.94)
cam.rotation_euler.x=pi/2
scene.camera=cam
scene.render.engine='BLENDER_WORKBENCH'
scene.display.shading.light='STUDIO'
scene.display.shading.color_type='SINGLE'
scene.display.shading.single_color=(.64,.67,.7)
scene.display.render_aa='5'
scene.render.resolution_x,scene.render.resolution_y=960,540
scene.render.resolution_percentage=100
scene.frame_set(1)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_perspective='CAMERA'
        area.spaces.active.overlay.show_overlays=False
        area.spaces.active.shading.color_type='SINGLE'
for action in list(bpy.data.actions):
    if not action.users or action.use_fake_user:
        bpy.data.actions.remove(action)
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.context.preferences.filepaths.save_version=0
scene.render.filepath='//out/movement/'
bpy.ops.wm.save_as_mainfile(filepath=str(work/'Movement.blend'),compress=True)
