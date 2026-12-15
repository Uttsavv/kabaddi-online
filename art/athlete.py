"""Run with Blender 4.5 from the repo root. Preserve the exact glTF animation data."""
import bpy, os, json, struct, math
from math import sin, exp
from pathlib import Path
import numpy as np

src=Path('studio/athlete/athlete_mh.glb').resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.import_scene.gltf(filepath=str(src),merge_vertices=True,bone_heuristic='BLENDER')
scene=bpy.context.scene
rig=scene.objects['Armature']
rig.data.pose_position='REST'
body=scene.objects['SuperHero_Body']
bpy.context.view_layer.objects.active=body
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
# Join UV islands before shaping to keep the spine and sleeve seams closed.
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=.00005)
bpy.ops.object.mode_set(mode='OBJECT')
normals=[v.normal.copy() for v in body.data.vertices]
# Smooth the suit over anatomical features and reinforce sleeve and short hems.
def bell(v,w):return exp(-(v/w)**2)
suit=body.vertex_groups.new(name='Fabric')
for v in body.data.vertices:
 x,y,h=v.co
 a=abs(x)
 if .615<h<1.39 and a<.35:
  suit.add([v.index],1,'REPLACE')
  v.co+=normals[v.index]*(.009+.008*bell(h-.675,.025)+.005*bell(a-.34,.025)+.005*bell(h-.91,.015))
  if 1.14<h<1.4:
   v.co.x*=1+.035*bell(a-.22,.13)
  if .91<h<1.14:v.co.y+=.003*sin(158*h+18*x)*bell(h-.98,.09)
 if .2<h<.81:
  v.co.x=(x-math.copysign(.108,x))*.94+math.copysign(.108,x)
 if h<.114:
  # Reshape foot into a low court shoe, including a flat outsole and toe box.
  center=math.copysign(.108,x)
  v.co.x=center+(x-center)*(1.20+.1*bell(h-.02,.015))
  v.co.y=y*1.09
  v.co.z=max(0,h+.018*bell(h-.037,.024)-.005)
 if .7<a<.75:v.co+=normals[v.index]*.004
for kind,values in [('SMOOTH',dict(vertex_group='Fabric',factor=.56,iterations=5)),('DECIMATE',dict(ratio=.47,use_collapse_triangulate=True))]:
 mod=body.modifiers.new(kind,kind)
 for k,val in values.items():setattr(mod,k,val)
 bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.mesh.customdata_custom_splitnormals_clear()
bpy.ops.object.shade_smooth()
# Repack evaluated mesh in the source bind space. Blender's animation resampling
# can change joint axes, so leave original nodes, inverse binds and clips intact.
raw=src.read_bytes()
n=struct.unpack_from('<I',raw,12)[0]
doc=json.loads(raw[20:20+n])
data=raw[28+n:]
views=doc['bufferViews']
chunks=[data[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']] for v in views]
bones=[doc['nodes'][i]['name'] for i in doc['skins'][0]['joints']]
mesh=body.data
verts=[]; indices=[]; lookup={}
for tri in mesh.loop_triangles:
 for l in tri.loops:
  i=mesh.loops[l].vertex_index
  u,v=mesh.uv_layers.active.data[l].uv
  key=(i,round(u,6),round(v,6))
  if key not in lookup:
   p=mesh.vertices[i]
   weights=sorted([(g.weight,bones.index(body.vertex_groups[g.group].name)) for g in p.groups if body.vertex_groups[g.group].name in bones], reverse=True)[:4]
   weights+= [(0,0)]*(4-len(weights))
   total=sum(w for w,j in weights)
   x,y,z=p.co; nx,ny,nz=p.normal
   lookup[key]=len(verts)
   verts.append(((x,z,-y),(u,1-v),[j for w,j in weights],[w/total for w,j in weights],0,(nx,nz,-ny)))
  indices.append(lookup[key])
for i,values in enumerate([*zip(*verts),indices]):
 a=doc['accessors'][i]; view=a['bufferView']
 arr=np.array(values,dtype='<H' if i in (2,6) else '<f')
 a['componentType']=5123 if i in (2,6) else 5126
 a['count']=len(values)
 for k in ('min','max'):a.pop(k,None)
 if i==0:
  a.update(min=arr.min(0).tolist(),max=arr.max(0).tolist())
 chunks[view]=arr.tobytes()
doc['nodes'][67]['name']='SuperHero_League'
doc['materials'][0].pop('occlusionTexture',None)
doc['asset']['generator']='Kabaddi Online / Blender 4.5'
blob=bytearray()
for v,c in zip(views,chunks):
 v.update(byteOffset=len(blob),byteLength=len(c))
 blob.extend(c);blob.extend(bytes(-len(blob)%4))
doc['buffers'][0]['byteLength']=len(blob)
j=json.dumps(doc,separators=(',',':')).encode()
j+=b' '*(-len(j)%4)
Path('raid/assets/league.glb').write_bytes(struct.pack('<4s4I',b'glTF',2,len(j)+len(blob)+28,len(j),0x4e4f534a)+j+struct.pack('<II',len(blob),0x004e4942)+blob)
print('Body triangles',len(indices)//3)
# Editable preview materials. Runtime kit uses bind-space coordinates for clean seams.
for name,rgb in [('Home jersey',(.96,.18,.018)),('Shorts',(.015,.025,.065)),('Compression',(.007,.008,.014)),('Wrist and ankle tape',(.86,.86,.81)),('Court shoes',(.95,.51,.02))]:
 m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1);mesh.materials.append(m)
for f in mesh.polygons:
 x,y,h=f.center;a=abs(x)
 f.material_index=5 if h<.1 else 4 if h<.16 or .69<a<.74 else 3 if .60<h<.674 else 2 if .674<=h<.91 else 1 if .91<=h<1.397 and a<.35 else 0
for o in list(scene.objects):
 if o.name=='Icosphere':bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/League.blend'),compress=True)
