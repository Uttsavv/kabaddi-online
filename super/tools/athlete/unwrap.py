import bpy, numpy as np
def unwrap(X,F,lab,method='ANGLE_BASED'):
    """per-corner uv with seams where the face label changes, islands average-scaled and packed"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me=bpy.data.meshes.new('u'); me.from_pydata(np.asarray(X)[:,[0,2,1]].tolist(),[],np.asarray(F).tolist()); o=bpy.data.objects.new('u',me); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active=o; o.select_set(True)
    from collections import defaultdict
    d=defaultdict(set)
    for i,t in enumerate(F):
        for a,b in((0,1),(1,2),(2,0)): d[tuple(sorted((int(t[a]),int(t[b]))))].add(int(lab[i]))
    for e in me.edges: e.use_seam=len(d[tuple(sorted(e.vertices))])>1
    me.uv_layers.new(name='uv'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method=method,margin=.01,iterations=50) if method=='MINIMUM_STRETCH' else bpy.ops.uv.unwrap(method=method,margin=.01)
    bpy.ops.object.mode_set(mode='OBJECT'); uv=np.empty(len(me.loops)*2); me.uv_layers[0].data.foreach_get('uv',uv); return uv.reshape(-1,3,2)
