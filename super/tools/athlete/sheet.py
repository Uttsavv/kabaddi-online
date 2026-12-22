import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from clay import *; import bpy
def mat_clay(col=(.5,.33,.25,1),r=.42):
    m=bpy.data.materials.new('clay'); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=col; b.inputs['Roughness'].default_value=r; return m
def add(v,f,mat,off=(0,0,0),rot=0,sc=1):
    me=bpy.data.meshes.new('m'); me.from_pydata((np.asarray(v)[:,[0,2,1]]*[1,-1,1]).tolist(),[],np.asarray(f).tolist()); me.polygons.foreach_set('use_smooth',[True]*len(f)); me.materials.append(mat); o=bpy.data.objects.new('m',me); bpy.context.collection.objects.link(o); o.location=off; o.rotation_euler=(0,0,rot); o.scale=(sc,)*3; return o
def lights():
    sun((.6,.7,-.8),4,(1,.95,.9)); sun((-1,.3,-.2),1.5,(.7,.8,1)); sun((.3,-1,-.3),2)
def render(out,W,H,center,ortho,s=16):
    sc=scene(W,H,s); cam((center[0],-20,center[1]),(center[0],0,center[1]),ortho=ortho); sc.render.filepath=out; bpy.ops.render.render(write_still=True)
