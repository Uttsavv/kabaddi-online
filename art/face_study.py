"""Replay the game's sampled facial motion on the posed Blender head studies."""
import bpy
import numpy as np


def animate(block, prop, values, index=-1):
    for frame,value in enumerate(values,1):
        if index==-1:
            setattr(block,prop,float(value))
        else:
            getattr(block,prop)[index] = float(value)
        block.keyframe_insert(data_path=prop,index=index,frame=frame)


def build_study(turn,pivots,players):
    study = bpy.data.scenes.new('Raid and tackle')
    study.world = turn.world
    study.render.engine = 'CYCLES'
    study.cycles.samples = 5
    study.cycles.max_bounces = 2
    study.cycles.use_denoising = True
    study.view_settings.view_transform='AgX'
    study.view_settings.look='AgX - Medium High Contrast'
    study.render.resolution_x,study.render.resolution_y = 1960,728
    study.render.resolution_percentage = 100
    study.render.fps = 30
    study.frame_end = len(players[0]['frames'])
    for name,frame in [('Ready',1),('Raid',16),('Tackle',85),('Hold',94),('Release',135)]:
        study.timeline_markers.new(name,frame=frame)
    for obj in turn.objects:
        if obj.type in ('CAMERA','LIGHT'):
            study.collection.objects.link(obj)
    study.camera=turn.camera
    for pivot,player in zip(pivots,players):
        frames = np.array(player['frames'])
        for src in pivot.children:
            part = next(k for k in player['motion'] if k in src.name)
            obj = src.copy()
            obj.data = src.data.copy()
            obj.parent = None
            obj.location = pivot.location+src.location
            study.collection.objects.link(obj)
            mesh = obj.data
            obj.shape_key_add(name='Basis')
            # Match by bind coordinate on the body, where welding UV seams
            # and clipping the shoulders changed the vertex order.
            if part=='SuperHero_Court':
                points = np.array(player['pos'][part]).reshape(-1,3)
                lookup = {tuple(round(1e6*c) for c in v.co):v.index for v in mesh.vertices}
            for channel,rows in player['motion'][part].items():
                key = obj.shape_key_add(name=channel.title(),from_mix=False)
                for j,x,y,z in rows:
                    if part=='SuperHero_Court':
                        a,b,c = points[j]
                        j = lookup.get((round(a*1e6),round(-c*1e6),round(b*1e6)))
                        if j is None:
                            continue
                    key.data[j].co = (x,-z,y)
                animate(key,'value',frames[:,['blink','focus','strain','relief'].index(channel)])
            if part=='Eyes':
                mat = mesh.materials[0].copy()
                mesh.materials[0] = mat
                tree = mat.node_tree
                uv = tree.nodes.new('ShaderNodeTexCoord')
                mapping = tree.nodes.new('ShaderNodeMapping')
                uv.location=(-1070,200)
                mapping.location=(-810,200)
                tex = next(n for n in tree.nodes if n.type=='TEX_IMAGE')
                tree.links.new(uv.outputs['UV'],mapping.inputs['Vector'])
                tree.links.new(mapping.outputs['Vector'],tex.inputs['Vector'])
                shader = tree.nodes.get('Principled BSDF')
                tint = tree.nodes.new('ShaderNodeMixRGB')
                tint.location = (-270,220)
                tint.blend_type = 'MULTIPLY'
                tint.inputs[2].default_value = (.06,.06,.06,1)
                tree.links.new(tex.outputs['Color'],tint.inputs[1])
                tree.links.new(tint.outputs[0],shader.inputs['Base Color'])
                q = np.clip((frames[:,0]-.5)/.48,0,1)
                shade = q*q*(3-2*q)
                animate(tint.inputs[0],'default_value',shade)
                animate(shader.inputs['Roughness'],'default_value',.22+.46*shade)
                # Blender V points up, unlike the exported glTF sampler.
                animate(mapping.inputs['Location'],'default_value',-frames[:,4]/36,0)
                animate(mapping.inputs['Location'],'default_value',.34*frames[:,0]-frames[:,5]/18,1)
                animate(mapping.inputs['Scale'],'default_value',1-frames[:,0],1)
    study.frame_set(1)
    return study
