"""Blender studio review. Import the rig, pack posed roster studies and render both squads."""
import bpy, bmesh, sys, json, math
import numpy as np
from mathutils import Vector
from pathlib import Path

work = Path(sys.argv[-1])
data = json.loads((work/'lineup.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=str(Path('studio/athlete/roster-detail.glb').resolve()),
                          merge_vertices=True,guess_original_bind_pose=False,bone_heuristic='BLENDER')
source = bpy.data.collections.new('Editable rig and player keys')
scene.collection.children.link(source)
for obj in list(scene.objects):
    if obj.name == 'Icosphere':
        bpy.data.objects.remove(obj,do_unlink=True)
        continue
    obj.animation_data_clear()
    if obj.type=='ARMATURE':
        for bone in obj.pose.bones:
            bone.matrix_basis.identity()
    for collection in list(obj.users_collection):
        collection.objects.unlink(obj)
    source.objects.link(obj)
source.hide_viewport=True
source.hide_render=True
for action in bpy.data.actions:
    action.use_fake_user=True


def material(name,file):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(str(work/file), check_existing=True)
    tex.location = (-520,220)
    bsdf = tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value=.73
    tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
    tree.nodes.active = tex
    return mat


teams=[]
for name in ('Coastal Cobras','Highland Hawks'):
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    teams.append(collection)
shoes = material('Court rubber and mesh','image2')
eyes = material('Cornea and iris','image3')
eye_shader = eyes.node_tree.nodes.get('Principled BSDF')
eye_shader.inputs['Roughness'].default_value = .22
eye_shader.inputs['Specular IOR Level'].default_value = .16
fibre = bpy.data.materials.new('Hair and beard')
fibre.use_nodes = True
fibre.diffuse_color = (.016,.011,.009,1)
tree = fibre.node_tree
attr = tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Tint'
attr.location = (-540,250)
bsdf = tree.nodes.get('Principled BSDF')
tree.links.new(attr.outputs['Color'],bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = .85
bsdf.inputs['Specular IOR Level'].default_value = .16
height = bpy.data.images.load(str(work/'height.png'))
height.colorspace_settings.name='Non-Color'
players = []
for p in data['players']:
    i = p['id']
    kit = material(p['name'],'kit%d.jpg'%i)
    nodes = kit.node_tree.nodes
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = height
    tex.location = (-520,-100)
    bump = nodes.new('ShaderNodeBump')
    bump.location = (-210,-120)
    bump.inputs['Distance'].default_value = .012
    kit.node_tree.links.new(tex.outputs['Color'],bump.inputs['Height'])
    kit.node_tree.links.new(bump.outputs[0],nodes['Principled BSDF'].inputs['Normal'])
    nodes.active = next(n for n in nodes if n.type=='TEX_IMAGE' and n.image!=height)
    root = bpy.data.objects.new('#%s · %s'%(p['num'],p['name']),None)
    teams[i//7].objects.link(root)
    players.append(root)
    for name,geo in data['meshes'].items():
        is_shoe = name=='Shoes'
        co = np.array(p['pos'][name]).reshape(-1,3)
        co = co[:,[0,2,1]]*[1,-1,1]
        uv = np.array(geo['uv']).reshape(-1,2)
        uv[:,1] = 1-uv[:,1]-(i/64 if is_shoe else 0)
        idx = np.array(geo['idx']).reshape(-1,3)
        # Smooth across UV seams. The shoe panels keep their hard edges.
        if name=='SuperHero_Court':
            co,rev = np.unique(co,axis=0,return_inverse=True)
            faces = rev.ravel()[idx]
        else:
            faces = idx
        mesh = bpy.data.meshes.new(p['name']+' '+name)
        mesh.from_pydata(co.tolist(),[],faces.tolist())
        mesh.update()
        layer = mesh.uv_layers.new()
        layer.data.foreach_set('uv',uv[idx.ravel()].astype(np.float32).ravel())
        mesh.materials.append(shoes if is_shoe else eyes if name=='Eyes' else kit)
        mesh.polygons.foreach_set('use_smooth',np.ones(len(faces),bool))
        obj = bpy.data.objects.new(mesh.name,mesh)
        teams[i//7].objects.link(obj)
        obj.parent = root

    # The same indexed ribbons and linear strand colours used on court.
    hair = p['fibres']
    co = np.array(hair['pos']).reshape(-1,3)[:,[0,2,1]]*[1,-1,1]
    mesh = bpy.data.meshes.new(p['name']+' Groom')
    mesh.from_pydata(co.tolist(),[],np.array(hair['idx']).reshape(-1,3).tolist())
    tint = mesh.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
    rgba = np.ones((len(co),4),np.float32)
    rgba[:,:3] = np.array(hair['color']).reshape(-1,3)
    tint.data.foreach_set('color',rgba.ravel())
    mesh.materials.append(fibre)
    # Match the smooth scalp/cheek normals of the in-game locks. Flat
    # ribbon normals give each segment a separate glint at glancing angles.
    mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),bool))
    normals = np.array(hair['normal']).reshape(-1,3)[:,[0,2,1]]*[1,-1,1]
    mesh.normals_split_custom_set_from_vertices(normals.tolist())
    obj = bpy.data.objects.new(mesh.name,mesh)
    teams[i//7].objects.link(obj)
    obj.parent = root

scene.world = bpy.data.worlds.new('Slate')
scene.world.use_nodes=True
bg=scene.world.node_tree.nodes['Background']
bg.inputs[0].default_value=(.028,.042,.071,1)
bg.inputs[1].default_value=.8
scene.render.engine='CYCLES'
scene.cycles.samples=4
scene.cycles.max_bounces=2
scene.cycles.use_denoising=True
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
bpy.ops.object.camera_add(location=(0,-8,0))
cam=scene.camera=bpy.context.object
cam.data.type='ORTHO'
cam.rotation_euler=(math.pi/2,0,0)
for xyz,power,color in [((-3,-4,5),610,(1,.86,.73)),((4,-3,2.6),270,(.81,.89,1)),((0,2,4.5),840,(.75,.86,1))]:
    bpy.ops.object.light_add(type='AREA',location=xyz)
    light=bpy.context.object
    light.rotation_euler=(Vector((0,0,1))-light.location).to_track_quat('-Z','Y').to_euler()
    light.data.energy=power
    light.data.color=color
    light.data.shape='DISK'
    light.data.size=4.5


def render(name, width, height, spacing, step, focus, zoom, yaw=0):
    # Cut temporary inspection copies at the shoulders or shin. The packed
    # lineup retains its full meshes and all of the editable shape keys.
    copies=[]
    for i,root in enumerate(players):
        p = data['players'][i]
        size = p['height'] if focus==.91 else 1
        root.scale = (size,)*3
        root.location=((i%7-3)*spacing,0,(.5-i//7)*step)
        if name in ('faces','shoes'):
            for obj in root.children:
                if 'Groom' in obj.name or 'Eyes' in obj.name:
                    obj.hide_render = name=='shoes'
                    continue
                original=obj.data
                copies.append((obj,original))
                obj.data=original.copy()
                bm=bmesh.new()
                bm.from_mesh(obj.data)
                planes = [((0,0,1.456),(0,0,1))] if name=='faces' else [((0,0,.225),(0,0,-1))]
                for origin,normal in planes:
                    bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                        plane_co=origin,plane_no=normal,clear_inner=True)
                bm.to_mesh(obj.data)
                bm.free()
        root.rotation_euler.z = yaw if yaw else (.22 if i%3==0 else -.25 if i%3==2 else 0)
    cam.location.z=focus
    cam.data.ortho_scale=zoom
    scene.render.resolution_x=width
    scene.render.resolution_y=height
    scene.render.filepath=str(work/(name+'.png'))
    bpy.ops.render.render(write_still=True)
    for root in players:
        for obj in root.children:
            obj.hide_render=False
    for obj,original in copies:
        temp=obj.data
        obj.data=original
        bpy.data.meshes.remove(temp)


# Check the collar, elastic and shorts together, including a side and rear view.
for i,root in enumerate(players):
    for obj in root.children:
        obj.hide_render = i not in (0,8,3)
for slot,(i,angle) in enumerate([(0,0),(8,-.57),(3,math.pi-.24)]):
    players[i].location=((slot-1)*.795,0,0)
    players[i].rotation_euler.z=angle
cam.location.z=1.104
cam.data.ortho_scale=2.37
scene.render.resolution_x=1920
scene.render.resolution_y=842
scene.render.filepath=str(work/'kit.png')
bpy.ops.render.render(write_still=True)
for root in players:
    for obj in root.children:
        obj.hide_render=False

render('faces',2240,806,.342,.425,1.645,2.414)
render('shoes',2100,306,.6,.275,.115,4.22,.72)
render('side',1750,1200,.87,2.02,.91,6.14,math.pi/2)
render('back',1750,1200,.87,2.02,.91,6.14,math.pi)
render('lineup',2100,1430,.87,2.04,.91,6.14)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        s=area.spaces.active
        s.overlay.show_overlays=False
        s.shading.color_type='TEXTURE'
        s.region_3d.view_perspective='CAMERA'
        s.region_3d.view_camera_zoom=8
# A separate Blender scene has linked head studies and one degree per
# frame. Scrub any azimuth without disturbing the lineup or the game rig.
turn = bpy.data.scenes.new('Head turntables')
turn.world = scene.world
turn.render.engine = 'CYCLES'
turn.cycles.samples = 5
turn.cycles.max_bounces = 2
turn.cycles.use_denoising = True
turn.view_settings.view_transform = 'AgX'
turn.view_settings.look = 'AgX - Medium High Contrast'
turn.render.resolution_x,turn.render.resolution_y = 1540,572
turn.render.resolution_percentage = 100
turn.frame_start,turn.frame_end = 1,360
turn.camera = cam.copy()
turn.camera.data = cam.data.copy()
turn.collection.objects.link(turn.camera)
turn.camera.data.ortho_scale = 2.38
turn.camera.location.z = 1.66
for light in scene.objects:
    if light.type=='LIGHT':
        turn.collection.objects.link(light)
base_mat = bpy.data.materials.new('Study base')
base_mat.diffuse_color = (.023,.035,.059,1)
pivots = []
for i,root in enumerate(players):
    pivot = bpy.data.objects.new('Turn '+root.name,None)
    turn.collection.objects.link(pivot)
    pivot.location = ((i%7-3)*.34,0,1.66+(.5-i//7)*.44)
    # Pivot at the ear canal so the profile and rear stay centred.
    for original in root.children:
        if 'Shoes' in original.name:
            continue
        copy = original.copy()
        if 'SuperHero_Court' in original.name:
            copy.data = original.data.copy()
            bm = bmesh.new()
            bm.from_mesh(copy.data)
            clipped = bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                plane_co=(0,0,1.538),plane_no=(0,0,1),clear_inner=True)
            boundary = [edge for edge in clipped['geom_cut'] if isinstance(edge,bmesh.types.BMEdge)]
            cap = bmesh.ops.holes_fill(bm, edges=boundary)
            copy.data.materials.append(base_mat)
            for face in cap['faces']:
                face.material_index=1
                face.smooth=False
            bm.to_mesh(copy.data)
            bm.free()
        turn.collection.objects.link(copy)
        copy.parent = pivot
        copy.location = (0,.035,-1.66)
        copy.visible_shadow = False
    drive = pivot.driver_add('rotation_euler',2).driver
    drive.expression = '(frame-1)*0.017453292519943295'
    pivots.append(pivot)
turn.frame_set(1)
sys.path.insert(0,str(Path(__file__).resolve().parent))
from face_study import build_study
build_study(turn,pivots,data['players'])
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(Path('art/Roster.blend').resolve()),compress=True)

# After saving, use linked copies of the first player to compare the nose,
# mandible and hairline under identical lighting at three angles.
for obj in scene.objects:
    if obj.type == 'MESH':
        obj.hide_render = True
for i,angle in enumerate([0,-.74,-math.pi/2]):
    for original in players[0].children:
        obj = original.copy()
        obj.parent = None
        scene.collection.objects.link(obj)
        obj.hide_render = False
        obj.rotation_euler.z = angle
        obj.location = ((i-1)*.328-.04*math.sin(angle),.06*i,0)
scene.cycles.samples = 12
cam.location.z = 1.657
cam.data.ortho_scale = .99
scene.render.resolution_x = 1440
scene.render.resolution_y = 454
scene.render.filepath = str(work/'profile.png')
bpy.ops.render.render(write_still=True)
