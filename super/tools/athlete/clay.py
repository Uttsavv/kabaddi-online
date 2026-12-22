import bpy,sys,mathutils,math,numpy as np
# clay.py out.png W H views(front,back,..) files.glb...
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def scene(W,H,s=16):
    sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=s; sc.cycles.use_denoising=True
    sc.render.resolution_x=W; sc.render.resolution_y=H; sc.render.threads_mode='FIXED'; sc.render.threads=3
    w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.25,.27,.32,1); w.node_tree.nodes['Background'].inputs[1].default_value=.6
    sc.view_settings.view_transform='Standard'
    return sc
def sun(d,e,c=(1,1,1),a=.1):
    l=bpy.data.lights.new('s','SUN'); l.energy=e; l.color=c; l.angle=a; o=bpy.data.objects.new('s',l); bpy.context.collection.objects.link(o)
    o.rotation_euler=mathutils.Vector(d).to_track_quat('-Z','Y').to_euler(); return o
def cam(loc,tgt,ortho=None,fov=30):
    c=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o); o.location=loc
    o.rotation_euler=(mathutils.Vector(tgt)-mathutils.Vector(loc)).to_track_quat('-Z','Y').to_euler()
    if ortho: c.type='ORTHO'; c.ortho_scale=ortho
    else: c.angle=math.radians(fov)
    bpy.context.scene.camera=o; return o
if __name__=='__main__':
    out,W,H=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); fs=sys.argv[4:]
    reset(); sc=scene(W,H)
    m=bpy.data.materials.new('clay'); m.use_nodes=True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.55,.42,.36,1); m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.45
    x=0
    for f in fs:
        bpy.ops.import_scene.gltf(filepath=f)
        obs=[o for o in bpy.context.selected_objects if o.type=='MESH']; bpy.context.view_layer.update()
        V=np.concatenate([np.array([o.matrix_world@v.co for v in o.data.vertices]) for o in obs])
        lo,hi=np.percentile(V,.05,0),np.percentile(V,99.95,0); s=1.8/(hi[2]-lo[2]); c=(lo+hi)/2
        print(f,len(V),(hi-lo)*s,[ (o.name,len(o.data.vertices),len(o.data.uv_layers),len(o.data.materials)) for o in obs][:6])
        for o in obs:
            o.data.materials.clear(); o.data.materials.append(m)
            mw=o.matrix_world.copy()
            for k,rot in enumerate((0,math.pi)):
                q=o.copy(); bpy.context.collection.objects.link(q); q.parent=None
                q.matrix_world=mathutils.Matrix.Translation((x+k*1.3,0,0))@mathutils.Matrix.Rotation(rot,4,'Z')@mathutils.Matrix.Scale(s,4)@mathutils.Matrix.Translation((-c[0],-c[1],-lo[2]))@mw
        for o in obs: o.hide_render=True
        x+=2.6
    sun((.6,.7,-.8),4,(1,.95,.9)); sun((-1,.3,-.2),1.5,(.7,.8,1)); sun((.3,-1,-.3),2)
    cam((x/2-.65,-20,.95),(x/2-.65,0,.93),ortho=x+.1)
    sc.render.filepath=out; bpy.ops.render.render(write_still=True)
