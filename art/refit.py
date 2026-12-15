"""Fit League geometry to the clip-authoring armature. Run with Blender 4.5."""
import bpy, struct, json
import numpy as np
from pathlib import Path
from mathutils import Matrix, Quaternion, Vector

def read(file):
    b=Path(file).read_bytes()
    n=struct.unpack_from('<I',b,12)[0]
    doc=json.loads(b[20:20+n])
    return doc,bytearray(b[28+n:])

def transforms(doc):
    result={}
    def visit(i,parent):
        d=doc['nodes'][i]
        x,y,z,w=d.get('rotation',[0,0,0,1])
        world=parent @ Matrix.LocRotScale(Vector(d.get('translation',[0,0,0])), Quaternion((w,x,y,z)), None)
        result[d['name']]=world
        for j in d.get('children',[]):visit(j,world)
    for i in doc['scenes'][0]['nodes']:visit(i,Matrix.Identity(4))
    return result

doc,data=read('raid/assets/league.glb')
base,_=read('raid/assets/athlete.glb')
src=transforms(doc)
target=transforms(base)
nodes={v['name']:v for v in base['nodes']}
for i in doc['skins'][0]['joints']:
    d=doc['nodes'][i]
    for k,default in [('rotation',[0,0,0,1]),('translation',[0,0,0])]:
        d[k]=nodes[d['name']].get(k,default)

def arr(i,width):
    a=doc['accessors'][i]
    offset=doc['bufferViews'][a['bufferView']].get('byteOffset',0)+a.get('byteOffset',0)
    return np.frombuffer(data,dtype='<f',count=a['count']*width,offset=offset).reshape((-1,width))

for skin in doc['skins']:
    bind=arr(skin['inverseBindMatrices'],16)
    for k,i in enumerate(skin['joints']):
        bind[k]=np.array(target[doc['nodes'][i]['name']].inverted()).T.flatten()
# Continuous warping keeps the clothing seams together. Narrow through the
# ribs and thighs while retaining the volume of the face and hands.
for mesh in doc['meshes']:
    p=mesh['primitives'][0];attrs=p['attributes']
    index=attrs['POSITION']
    pos=arr(index,3)
    x,h,z=pos.copy().T
    if index==0:
        pattern=pos.tobytes()
        a=np.abs(x)
        pos[:,1]=np.interp(h,[0,.069,.468,.859,1.317,1.48,1.625],[0,.086,.542,.971,1.455,1.6,1.745])
        head=np.clip((h-1.36)/.055,0,1)*(a<.108)
        torso=np.clip((h-.77)/.13,0,1)*np.clip((1.42-h)/.05,0,1)
        leg=np.clip((.86-h)/.17,0,1)*np.clip((h-.115)/.13,0,1)
        arm=np.clip((a-.20)/.09,0,1)*np.clip((h-1.14)/.07,0,1)
        px=x*(1-.105*torso)
        px+=np.sign(x)*leg*(.1-a)*.17
        pos[:,0]=px*(1-arm)+np.sign(x)*np.interp(a,[.20,.224,.488,.75,.942],[.19,.212,.463,.706,.894])*arm
        pos[:,1]+=(1.455-pos[:,1])*.145*arm
        pos[:,2]=z*(1-.26*torso-.13*leg)+np.interp(h,[0,.069,.468,.859,1.317,1.48],[-.072,-.08,-.028,-.034,-.036,-.064])
        pos[:,2]+=-.041*arm
        pos[:,2]=pos[:,2]*(1-head)+(z-.064)*head
        pos[:,0]=pos[:,0]*(1-head)+x*head
    else:
        pos+=np.array(target['Head'].translation-src['Head'].translation)
    doc['accessors'][index].update(min=pos.min(0).tolist(),max=pos.max(0).tolist())
# Decouple the jersey print coordinates from skeleton measurements.
for component,values in zip('XYZ',np.frombuffer(pattern,dtype='<f').reshape((-1,3)).T):
    doc['meshes'][0]['primitives'][0]['attributes']['_PATTERN'+component]=len(doc['accessors'])
    doc['accessors'].append(dict(bufferView=len(doc['bufferViews']),componentType=5126,type='SCALAR',count=len(values)))
    doc['bufferViews'].append(dict(buffer=0,byteOffset=len(data),byteLength=values.nbytes,target=34962))
    data=data+values.tobytes()
doc['buffers'][0]['byteLength']=len(data)
doc['nodes'][67]['name']='SuperHero_LeagueFit'
j=json.dumps(doc,separators=(',',':')).encode()
j+=b' '*(-len(j)%4)
out=Path('studio/athlete/fit.glb').resolve()
out.write_bytes(struct.pack('<4s4I',b'glTF',2,len(j)+len(data)+28,len(j),0x4e4f534a)+j+struct.pack('<II',len(data),0x004e4942)+data)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.import_scene.gltf(filepath=str(out),merge_vertices=True,bone_heuristic='BLENDER')
body=bpy.context.scene.objects['SuperHero_LeagueFit']
for name,rgb in [('Home jersey',(.96,.18,.018)),('Shorts',(.015,.025,.065)),('Compression',(.007,.008,.014)),('Wrist and ankle tape',(.86,.86,.81)),('Court shoes',(.95,.51,.02))]:
    m=bpy.data.materials.new(name);m.diffuse_color=(*rgb,1);body.data.materials.append(m)
for f in body.data.polygons:
    x,y,h=f.center;a=abs(x)
    f.material_index=5 if h<.12 else 4 if h<.19 or .65<a<.70 else 3 if .68<h<.76 else 2 if .76<=h<1.02 else 1 if 1.02<=h<1.53 and a<.33 else 0
for o in list(bpy.context.scene.objects):
    if o.name=='Icosphere':bpy.data.objects.remove(o,do_unlink=True)
    elif o.type=='ARMATURE':o.data.pose_position='REST'
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(Path('art/Fit.blend').resolve()),compress=True)
