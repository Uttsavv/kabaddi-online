"""Open the cooked GLB in Blender, pack the maps and leave the rig editable."""
import bpy, sys
from pathlib import Path
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.import_scene.gltf(filepath=str(Path(sys.argv[-1]).resolve()),merge_vertices=True,
                          guess_original_bind_pose=False,bone_heuristic='BLENDER')
scene = bpy.context.scene
# Remove the template rig's helper and select base colour for solid texture mode.
for obj in list(scene.objects):
    if obj.name == 'Icosphere':
        bpy.data.objects.remove(obj, do_unlink=True)
        continue
    if obj.animation_data:
        obj.animation_data_clear()
    if obj.type=='ARMATURE':
        obj.show_in_front=False
        obj.data.display_type='STICK'
        for b in obj.pose.bones:
            b.matrix_basis.identity()
    if obj.type=='MESH':
        for m in obj.data.materials:
            shader = m.node_tree.nodes.get('Principled BSDF')
            shader.inputs['Roughness'].default_value=.73
            m.node_tree.nodes.active = shader.inputs['Base Color'].links[0].from_node
for action in bpy.data.actions:
    action.use_fake_user=True
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active
        s.overlay.show_overlays=False
        s.shading.color_type='TEXTURE'
        s.region_3d.view_location=(0,0,.91)
        s.region_3d.view_distance=2.6
        s.region_3d.view_rotation=(.7071,.7071,0,0)
        s.region_3d.view_perspective='ORTHO'
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(Path('art/Court.blend').resolve()),compress=True)
