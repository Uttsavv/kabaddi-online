"""Build the two athlete bodies. Run from repo root with Blender 4.5 -b -P art/squad.py.
A Python installation with numpy also supports a GLB-only build for testing.
"""
from pathlib import Path
import sys, json, struct
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from weights import refine
from sculpt import sculpt
from shoes import shoes

def ramp(x,a,b):
    t=np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)

def bake(label,power):
    b=Path('studio/athlete/fit.glb').read_bytes()
    n=int.from_bytes(b[12:16],'little')
    doc=json.loads(b[20:20+n]);data=bytearray(b[28+n:])
    def acc(i):
        a=doc['accessors'][i];v=doc['bufferViews'][a['bufferView']]
        width={'VEC3':3,'VEC4':4,'VEC2':2,'SCALAR':1,'MAT4':16}[a['type']]
        return np.frombuffer(data,offset=v.get('byteOffset',0)+a.get('byteOffset',0),count=a['count']*width,dtype={5123:'<H',5126:'<f',5121:'u1'}[a['componentType']]).reshape(a['count'],width)
    p=doc['meshes'][0]['primitives'][0]
    at=p['attributes'];pos=acc(at['POSITION']);x,h,z=pos.copy().T
    tri=acc(p['indices']).reshape(-1,3).astype(int)
    joints=acc(at['JOINTS_0']);weights=acc(at['WEIGHTS_0'])
    pattern=np.column_stack([acc(at['_PATTERN'+k]) for k in 'XYZ'])
    skin=doc['skins'][0]
    bones=[doc['nodes'][i] for i in skin['joints']]
    names=[b['name'] for b in bones]
    refine(pos,joints,weights,names)
    shoes(pos,pattern,joints,weights,names,tri)
    for k,v in zip('XYZ',pattern.T):acc(at['_PATTERN'+k])[:,0]=v
    a=np.abs(x)
    # Expand around each limb, keeping the patella, ankle and hip centre lines.
    leg=(h>=.16)&(h<.97)
    levels=[.16,.205,.25,.30,.37,.44,.50,.54,.60,.67,.75,.84,.9,.97]
    widths=[1.44,1.40,1.33,1.26,1.20,1.22,1.25,1.26,1.31,1.29,1.20,1.14,1.05,1.]
    depth=[1.08,1.16,1.16,1.13,1.1,1.08,1.07,1.08,1.12,1.14,1.12,1.11,1.1,1.]
    center=np.interp(h,levels,[.115,.115,.114,.114,.112,.111,.110,.108,.105,.101,.103,.105,.107,.11])
    extra=power*.075*ramp(h,.16,.36)*(1-ramp(h,.8,.97))
    shape=center+(a-center)*(np.interp(h,levels,widths)+extra)
    # Keep the inner thigh clear of the opposite leg at the crotch.
    pos[leg,0]=(np.sign(x)*np.maximum(shape,a*.52))[leg]
    axis=np.interp(h,[.16,.37,.54,.72,.97],[-.086,-.074,-.036,-.034,-.03])
    pos[leg,2]=(axis+(z-axis)*(np.interp(h,levels,depth)+extra))[leg]
    # Replace the pinched waist and oversized V with a continuous rib/hip profile.
    torso=ramp(h,.86,1.0)*(1-ramp(h,1.47,1.55))
    trunk=np.interp(h,[.86,.96,1.07,1.15,1.24,1.31,1.45],[1,1.08,1.105,1.045,.93,.858,.865])
    arm=ramp(a,.145,.258)*ramp(h,1.245,1.385)
    narrow=.024-.008*power
    pos[:,0]+=(x*(trunk+.043*power-1)*torso*(1-arm)-np.sign(x)*narrow*arm)
    pos[:,2]+=(z+.025)*torso*(1-arm)*np.interp(h,[.87,1.06,1.19,1.34,1.47],[.02,.17,.055,-.065,-.04]+np.array([.066*power]*5))
    # Seat deltoids slightly lower, retain muscle around elbow and forearm.
    muscle=np.interp(a,[.15,.23,.33,.415,.465,.525,.65,.706,.79],[1,1.01,1.14,1.22,1.15,1.09,1.15,1.12,1])
    muscle+=power*.08*(1-ramp(a,.57,.75))
    pos[:,1]+=arm*((h-1.455)*(muscle-1)-.014)
    pos[:,2]+=arm*(z+.065)*(muscle-1)
    # Ease the transition from the thigh into the groin and the boxy sleeve
    # corners. Smooth coincident UV seam positions as a single vertex.
    verts,rev=np.unique(pos,axis=0,return_inverse=True)
    rev=rev.ravel()
    edges=rev[tri[:,[0,1,1,2,2,0]]].reshape(-1,2)
    i,k=np.unique(np.vstack([edges,edges[:,::-1]]),axis=0).T
    count=np.bincount(i,minlength=len(verts))[:,None].clip(1)
    for _ in range(3):
        x0,y0,z0=verts.T
        shoulder=ramp(y0,1.21,1.37)*(1-ramp(y0,1.48,1.535))*ramp(abs(x0),.07,.14)*(1-ramp(abs(x0),.31,.41))
        hip=ramp(y0,.70,.80)*(1-ramp(y0,.94,1.06))
        avg=np.zeros_like(verts)
        np.add.at(avg,i,verts[k])
        verts+=(avg/count-verts)*(.32*shoulder+.23*hip)[:,None]
    pos[:]=verts[rev]
    # Fit garments to the finished Blender body, including the posterior chain.
    layers=sculpt(pos,power)
    # Shoulder pivot must move with the new deltoid. Move descendants' inverse
    # binds too. All clip rotations stay local and hand lengths stay constant.
    bind=acc(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    lookup={j:i for i,j in enumerate(skin['joints'])}
    for side,sign in [('l',1),('r',-1)]:
        delta=np.array([-sign*narrow,-.014,0])
        top=names.index('upperarm_'+side)
        parent=names.index('clavicle_'+side)
        bones[top]['translation']=(bones[top]['translation']+bind[parent,:3,:3]@delta).tolist()
        stack=[top]
        while stack:
            i=stack.pop()
            bind[i,:3,3]-=bind[i,:3,:3]@delta
            stack.extend(lookup[j] for j in bones[i].get('children',[]) if j in lookup)
    # Rebuild area-weighted normals across UV splits after sculpting.
    verts,rev=np.unique(pos,axis=0,return_inverse=True)
    rev=rev.ravel()
    u,v,w=pos[tri].transpose(1,0,2)
    face=np.cross(v-u,w-u)
    normal=np.zeros_like(verts)
    for ids in tri.T:np.add.at(normal,rev[ids],face)
    norm=np.linalg.norm(normal,axis=1,keepdims=True)
    normal/=np.maximum(norm,1.e-10)
    valid=norm[rev,0]>1.e-10
    acc(at['NORMAL'])[valid]=normal[rev][valid]
    doc['accessors'][at['POSITION']].update(min=pos.min(0).tolist(),max=pos.max(0).tolist())
    bodyname='SuperHero_League'+label
    next(o for o in doc['nodes'] if o.get('mesh')==0)['name']=bodyname
    j=json.dumps(doc,separators=(',',':')).encode()
    j+=b' '*(-len(j)%4)
    out=Path('studio/athlete/'+label.lower()+'.glb').resolve()
    out.write_bytes(struct.pack('<4s4I',b'glTF',2,len(j)+len(data)+28,len(j),0x4e4f534a)+j+struct.pack('<II',len(data),0x004e4942)+data)
    if 'bpy' in sys.modules:
        editable(out,label,bodyname,pos,layers)

def editable(out,label,bodyname,pos,layers):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.import_scene.gltf(filepath=str(out),merge_vertices=True,guess_original_bind_pose=False,bone_heuristic='BLENDER')
    body=bpy.context.scene.objects[bodyname]
    from sculpt import shape_keys
    shape_keys(body,pos,layers)
    for name,rgb in [('Home jersey',(.96,.18,.018)),('Shorts',(.015,.025,.065)),('Compression',(.007,.008,.014)),('Wrist and ankle tape',(.86,.86,.81)),('Court shoes',(.95,.51,.02))]:
        m=bpy.data.materials.new(name);m.diffuse_color=(*rgb,1);body.data.materials.append(m)
    for f in body.data.polygons:
        x,y,h=f.center;a=abs(x)
        f.material_index=5 if h<.12 else 4 if h<.19 or .65<a<.70 else 3 if .68<h<.76 else 2 if .76<=h<1.02 else 1 if 1.02<=h<1.53 and a<.33 else 0
    for o in list(bpy.context.scene.objects):
        if o.name=='Icosphere':bpy.data.objects.remove(o,do_unlink=True)
        elif o.type=='ARMATURE':o.data.pose_position='REST'
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(Path('art/'+label+'.blend').resolve()),compress=True)

bake('Raider',0)
bake('Cover',1)
