"""Build the four sides of the akhada. Run Blender 4.5 -b -P art/village.py at the repo root."""
import bpy
import os
import random
from math import sin, cos, pi
from mathutils import Vector
from random import choice, uniform as U

random.seed(231)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
V,F,C = [],[],[]
stone=0xe4c997
brick=0xad5739
wood=0x805237
char=0x302124
indigo=0x28485a
brass=0xe6a047
flags=[0xf35523,0xffbd37,0xf7e5b7,0xc73025,0x047c82]

def emit(vs,fs,col):
    n=len(V)
    rgb=[((col>>i & 255)/255)**2.2 for i in (16,8,0)]
    for x,y,z in vs:
        # A little ambient occlusion where walls meet the ground.
        shade=min(.98,.57+.35*z)*U(.94,1.04)
        V.append((cos(angle)*x-sin(angle)*y, sin(angle)*x+cos(angle)*y,z))
        C.append([k*shade for k in rgb]+[1])
    F.extend([[n+i for i in f] for f in fs])

def box(x,y,z,w,d,h,c):
    emit([(x+i*w/2,y+j*d/2,z+k*h/2) for k in (-1,1) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))],
        [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],c)

def rod(a,b,r,c,q=None,n=5):
    a,b=Vector(a),Vector(b)
    axis=(b-a).normalized()
    side=axis.orthogonal().normalized()
    up=axis.cross(side)
    vs=[p+s*(side*cos(i*2*pi/n)+up*sin(i*2*pi/n)) for p,s in ((a,r),(b,q or r)) for i in range(n)]
    emit(vs,[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[list(range(n,2*n))],c)

def finish(name, extra=None):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(V,[],F)
    colors=mesh.color_attributes.new(name='Limewash',type='BYTE_COLOR',domain='POINT')
    for v,c in zip(colors.data,C):v.color=c
    mesh.color_attributes.active_color=colors
    ob=bpy.data.objects.new(name,mesh)
    if extra:ob['crowns']=extra
    bpy.context.collection.objects.link(ob)
    V.clear();F.clear();C.clear()

def house(x,y,w,h,col):
    # Limewash, exposed brick, raised parapets and rooftop utility rooms.
    box(x,y+2,h/2,w,4,h,col)
    box(x,y+2,h-.24,w+.27,4.3,.16,stone)
    box(x,y+2,h+.06,w+.04,4.1,.14,col)
    box(x,y-.06,.29,w,.18,.58,choice([brick,indigo,wood]))
    for i in range(13):
        xx=x-w*.48+w*i*.08
        box(xx,y-.03,h+.2,.21,.14,.28,stone)
    box(x,y-.04,h+.36,w+.13,.24,.12,stone)
    if U(0,1)<.72:
        xx=x+U(-1,1)
        box(xx,y+2.1,h+.76,w*.5,2.4,1.52,choice([brick,col]))
        box(xx,y+2.1,h+1.54,w*.5+.3,2.8,.14,stone)
        box(xx,y+.88,h+.75,.73,.08,1.4,wood)
        rod((xx,y+2,h+1.61),(xx,y+2,h+2.53),.43,0x353334,n=10)
        for z in [1.73,2.25,2.48]:rod((xx,y+2,h+z),(xx,y+2,h+z+.05),.45,0x555454,n=10)
    for i in [-1,0,1]:
        xx=x+i*w*.31
        b=.84 if i else .13
        box(xx,y-.1,1.15+b/2,1.32,.17,2.36-b,stone)
        box(xx,y-.21,1.13+b/2,1.07,.09,2.24-b,0x241f20)
        for j in [-1,1]:
            box(xx+j*.46,y-.28,1.13+b/2,.18,.08,2.24-b,indigo)
        for j in range(-2,3):
            box(xx+.14*j,y-.27,1.16+b/2,.035,.05,2.19-b,char if i else wood)
        box(xx,y-.32,2.4,1.56,.77,.1,stone)
        if h>4:
            for j in [-1,1]:
                box(xx+j*.29,y-.05,h-1.18,.43,.13,1.06,indigo)
            box(xx,y-.19,h-.64,1.33,.55,.11,stone)
            box(xx,y-.27,h-1.76,1.25,.61,.11,stone)
    box(x,y-.5,.09,1.88,1.03,.18,stone)

def gateway(y):
    # Recessed arched opening to the lane, with two pavilions.
    for j in [-1,1]:
        x=j*2.3
        box(x,y,2.25,1.42,1.32,4.5,brick)
        for h in [.28,2.7,4.35]:box(x,y,h,1.59,1.5,.19,stone)
        for a in [-.45,.45]:
            for b in [-.4,.4]:box(x+a,y+b,4.94,.14,.14,1,stone)
        box(x,y,5.45,1.74,1.68,.19,brick)
        rod((x,y,5.54),(x,y,6.09),.67,stone,.13,12)
        rod((x,y,6.07),(x,y,6.62),.07,brass,.01)
    for i in range(16):
        a,b=pi*i/16,pi*(i+1)/16
        for r,s,off,c in [(1.57,1.77,.7,stone),(1.77,1.94,.68,brick)]:
            emit([(k*cos(t),y-off,2.7+k*sin(t)) for t,k in [(a,r),(a,s),(b,s),(b,r)]],[(0,1,2,3)],c)
    box(0,y,4.68,3.7,1.29,.41,stone)

def tree(x,y,H):
    # Each anchor drives a cluster of depth-tested leaf sprays in Three.js.
    root=(x,y,0)
    elbow=(x+.31,y-.15,H*.39)
    rod(root,elbow,.34,wood,.21,8)
    for i in range(7):
        a=i*2.4
        r=U(.14,.46)*H
        e=(x+r*cos(a),y+r*sin(a),H*U(.68,1.12))
        mid=((e[0]+x)*.5,(e[1]+y)*.5,e[2]*.63)
        rod(elbow,mid,.14,wood,.082)
        rod(mid,e,.084,wood,.024)
        xx,yy,h=e
        crowns.extend([cos(angle)*xx-sin(angle)*yy,h,-sin(angle)*xx-cos(angle)*yy,H*U(.24,.39)])

def tower(x,y):
    for i in range(6):
        a=i*pi/3
        xx,yy=x+1.46*cos(a),y+1.46*sin(a)
        rod((xx,yy,0),(xx,yy,8),.15,stone,n=6)
        for z in [2,4.8,7.6]:
            rod((xx,yy,z),(x+1.46*cos(a+pi/3),y+1.46*sin(a+pi/3),z),.14,stone)
    for z,h,r,c in [(7.71,.31,2.24,stone),(8,1.78,2,0x95bbb4),(9.78,.15,2.2,stone),(9.93,.14,1.87,brick)]:
        rod((x,y,z),(x,y,z+h),r,c,n=20)

def pennants(y,w,h):
    for j in [-1,1]:rod((j*w,y,0),(j*w,y,h+.34),.064,wood,.041)
    def point(t):return (w*t,y,h-1.25*(1-t*t))
    for i in range(16):rod(point(i/8-1),point((i+1)/8-1),.012,char,n=3)
    for i in range(44):
        t=i/22-1
        a,b=point(t),point(t+.037)
        mid=(a[0]+.2,y+U(-.22,.2),a[2]-U(.38,.6))
        emit([a,b,mid],[(0,2,1)],flags[i%5])

def arch_detail(y):
    for x in [-2.3,2.3]:
        # Marigold rosettes set in white recessed border panels.
        box(x,y-.676,1.54,1.04,.06,1.91,stone)
        box(x,y-.71,1.54,.92,.06,1.79,brick)
        box(x,y-.676,3.48,1.04,.06,1.22,stone)
        box(x,y-.71,3.48,.92,.06,1.11,brick)
        for z in [1.52,3.48]:
            for i in range(8):
                a=i*pi/4
                u,v=.33*cos(a),.33*sin(a)
                emit([(x,y-.747,z),(x+u*.51-v*.23,y-.747,z+v*.51+u*.23),(x+u,y-.747,z+v),
                      (x+u*.51+v*.23,y-.747,z+v*.51-u*.23)],[(0,1,2,3)],stone)
            rod((x,y-.749,z),(x,y-.77,z),.09,brass,n=10)
        rod((x,y,6.48),(x,y,7.41),.016,brass)
        emit([(x,y,7.41),(x,y,6.86),(x+.92,y+.2,7.11)],[(0,1,2)],0xf96c19)

def awning(x,y,c):
    for j in [-1,1]:
        rod((x+j*2,y,0),(x+j*2,y,2.77),.048,wood)
        rod((x+j*2,y+2,0),(x+j*2,y+2,3.05),.048,wood)
        for z in [.68,2.59]:rod((x+j*2,y,z),(x+j*2,y+.52,z+.07),.064,wood)
    for i in range(12):
        xx=x+(i-6)*.36
        color=c if i%2 else stone
        emit([(xx,y,2.7),(xx+.36,y,2.7),(xx+.36,y+2,3),(xx,y+2,3),
              (xx,y-.05,2.47),(xx+.36,y-.05,2.47),(xx+.18,y-.05,2.39)],
             [(0,1,2,3),(0,4,6,5,1)],color)
    box(x,y+.75,.39,3.83,.78,.78,wood)
    box(x,y+.75,.81,4,.84,.095,stone)
    for j in range(5):pot(x+j*.55-.75,y+.54,.86,.17)

def pot(x,y,h,r):
    pairs=[(0,.55),(.8,1),(1.3,.82),(1.54,.42),(1.62,.61)]
    for (z,u),(zz,v) in zip(pairs,pairs[1:]):
        rod((x,y,h+z*r),(x,y,h+zz*r),r*u,0xb9552c,r*v,9)
    rod((x,y,h+r*1.62),(x,y,h+r*1.64),r*.45,char,n=9)

def charpai(x,y):
    for j in [-1,1]:
        for i in [-1,1]:rod((x+j*.98,y+i*.47,0),(x+j*.98,y+i*.47,.54),.062,wood)
        rod((x+j*.98,y-.47,.43),(x+j*.98,y+.47,.43),.049,wood)
        rod((x-.98,y+j*.47,.43),(x+.98,y+j*.47,.43),.049,wood)
    for i in range(23):
        box(x+(i-11)*.082,y,.44,.081,.99,.06,[indigo,0xcc532d,stone,stone,stone,brass][i%6])
    pot(x+1.45,y,0,.28)
    pot(x+1.86,y-.27,0,.17)

def wagon(x,y):
    for xx in [-1,1]:
        x0=x+xx*.6
        for i in range(14):
            a,b=i*pi/7,(i+1)*pi/7
            p=(x0,y+.59*cos(a),.61+.59*sin(a))
            rod(p,(x0,y+.59*cos(b),.61+.59*sin(b)),.046,wood)
            rod((x0,y,.61),p,.018,wood)
        rod((x+xx*.41,y,.72),(x+xx*.45,y-2.52,.12),.05,wood)
    for j in range(6):box(x+(j-2.5)*.17,y,.73,.161,1.83,.1,wood)
    for j in range(4):
        for i in [-1,1]:box(x+i*.47,y,.85+.127*j,.068,1.8,.097,indigo)
    for i in range(5):
        rod((x-.41,y+.34*(i-2),.98),(x+.41,y+.34*(i-2),.98),.185,brass,n=7)


for side in range(4):
    angle=side*pi/2
    d=10.6 if side%2 else 9.65
    crowns=[]
    if side==3:gateway(d+3.8)
    if side==1:tower(-7,22)
    for i in [-1,1]:
        house(i*7.2,d+U(5,9),U(6,8),choice([3.22,5.42]),choice([0xf0d799,0x7fbcaf,0xe29a68,0xc9bc89,0xd38d6c]))
        tree(i*U(8,12),d+U(2,4),U(5,8))
        tree(i*U(1,6),d+U(9,15),U(7,11))
        # Mud boundary, red brick caps and bamboo rail.
        box(i*8,d+1.7,.55,10,.4,1.1,0xba734e)
        box(i*8,d+1.7,1.13,10,.49,.1,stone)
        for j in range(6):
            rod((i*(j*1.6+2),d,0),(i*(j*1.6+2),d,.97),.047,wood)
        for z in [.36,.81]:rod((i*2,d,z),(i*10,d,z),.035,0xbe945d)
    if side!=3:house(0,d+12,7,U(3.7,6.5),0xcd9368)
    pennants(d+1,10,5.2 if side!=3 else 6.5)
    for j in [-1,1]:
        x=j*10
        rod((x,d+4,0),(x,d+4,7.4),.11,0x967d65,.075)
        box(x,d+4,7.1,1.08,.1,.1,char)
    for j in range(2):
        def cable(t):return(t,d+4,7.2-.42*j-1.32*(1-t*t/100))
        for i in range(-10,10):rod(cable(i),cable(i+1),.013,char,n=3)
    if side==3:
        arch_detail(d+3.8)
        house(-1,d+16,6,4.8,0xe5b97e)
        charpai(-5.8,d+.74)
    if side==0:
        awning(-4.4,d+1.96,0xb03020)
        wagon(1.34,d+4)
    if side==1:
        awning(5.1,d+1.97,0x0a7277)
        charpai(-6.82,d+.71)
    if side==2:
        wagon(-3.31,d+5)
        awning(-7.2,d+2,brass)
    # Break up the skyline with distant terraces and roof tanks.
    for i in [-1,1]:
        x=i*17
        h=U(3.4,6.2)
        box(x,22,h/2,11,5,h,choice([stone,brick,0xba8d66]))
        box(x,22,h,11.4,5.2,.27,stone)
        for j in range(6):
            box(x+j*1.7-4.25,19.49,h-1.3,.89,.12,1.4,char)
        rod((x,21,h),(x,21,h+1.26),.56,char,n=10)
    finish(['North lane','West tank','South lane','East gate'][side],crowns)

# Open on the coloured shell, framed for editing. Leaf sprays, weathering and
# field grasses are added by raid/src/village.js when loading the game.
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type != 'VIEW_3D':continue
        space=area.spaces.active
        space.shading.color_type='VERTEX'
        space.shading.show_cavity=True
        space.shading.cavity_type='BOTH'
        space.region_3d.view_distance=44
        space.region_3d.view_location=(0,0,2)
        space.overlay.show_floor=False
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/Village.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath('raid/assets/village.glb'),export_format='GLB',
    export_extras=True,export_normals=False,export_materials='NONE',export_vertex_color='ACTIVE')
