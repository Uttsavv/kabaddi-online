"""League pavilion and crowd kit. Blender XYZ = game X,-Z,Y."""
import bpy, math, os
from math import sin, cos, pi
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
def start():
 global V,F,C
 V=[];F=[];C=[]
def vertex(p):
 x,y,z=p
 V.append((x,-z,y));return len(V)-1
def face(ids,c):
 F.append(ids);C.append(c)
def finish(name):
 m=bpy.data.meshes.new(name)
 m.from_pydata(V,[],F)
 cols=m.color_attributes.new(name='Color',type='BYTE_COLOR',domain='CORNER')
 for f,c in zip(m.polygons,C):
  for i in f.loop_indices:cols.data[i].color_srgb=(*(int(c[k:k+2],16)/255 for k in (0,2,4)),1)
 obj=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(obj)
 mat=bpy.data.materials.new(name);mat.use_nodes=True
 n=mat.node_tree.nodes.new('ShaderNodeVertexColor');n.layer_name='Color'
 mat.node_tree.links.new(n.outputs[0],mat.node_tree.nodes['Principled BSDF'].inputs[0])
 mat.use_backface_culling=False;m.materials.append(mat)
 return obj
def tube(a,b,w,d,c):
 a,b=Vector(a),Vector(b)
 ax=(b-a).normalized()
 q=ax.orthogonal().normalized()
 if abs(ax.y)<.99:q=ax.cross(Vector((0,1,0))).normalized()
 r=ax.cross(q).normalized()
 points=[vertex(v+q*i*w*.5+r*j*d*.5) for v in [a,b] for i,j in [(1,1),(-1,1),(-1,-1),(1,-1)]]
 for i in range(4):
  j=(i+1)%4;face([points[k] for k in [i,j,j+4,i+4]],c)
 face(points[:4][::-1],c);face(points[4:],c)
def oval(a,r,h):return Vector(((r+2)*sin(a),h,r*cos(a)))
def rail(r,h,w,d,c,n=40):
 for i in range(n):tube(oval(i*2*pi/n,r,h),oval((i+1)*2*pi/n,r,h),w,d,c)
start()
for i in range(40):
 a=i*pi/20;b=a+pi/20
 for j in range(10):
  r=10.4+j*.79;h=.45+j*.49
  face([vertex(oval(t,s,y)) for t,s,y in [(a,r,h),(b,r,h),(b,r+.8,h),(a,r+.8,h)]],'192145')
  face([vertex(oval(t,r,y)) for t,y in [(a,h),(b,h),(b,h-.52),(a,h-.52)]],'0b1026')
 tube(oval(a,18,0),oval(a,18,11),.45,.5,'17183b')
 tube(oval(a,18,10.8),oval(a,6.8,8.3),.21,.2,'36395d')
 tube(oval(a,18,10.2),oval(a,6.8,7.7),.12,.1,'151d38')
 for j in range(7):
  def tr(k):return oval(a,6.8+1.6*k,7.7+.357*k+.6*(k%2))
  tube(tr(j),tr(j+1),.065,.065,'444974')
 for r,y0,y1,c in [(18.6,0,11.4,'090f28'),(17.6,5.6,6.55,'292256'),(10,0,.87,'060a20')]:
  face([vertex(oval(t,r,y)) for t,y in [(a,y0),(a,y1),(b,y1),(b,y0)]],c)
rail(6.8,8,.36,.74,'202344')
rail(17.7,6.65,.85,.3,'161a33')
finish('Pavilion')
start()
for r,h,w,d,c in [(17.3,5.68,.14,.052,'5a60ff'),(17.3,6.5,.14,.09,'e95569'),(10,.9,.08,.03,'79baff'),(6.55,7.7,.08,.066,'9fcdff')]:rail(r,h,w,d,c)
for i in range(40):
 a=i*pi/20
 for h in range(2):
  for j in range(4):
   t=a+.026*j
   tube(oval(t,6.54,7.95+h*.21),oval(t+.017,6.54,7.95+h*.21),.09,.135,'e9faff')
 tube(oval(a,17.55,6.9),oval(a,17.55,9.8),.09,.09,'457bfe')
finish('Lighting')
# Faceted spectators. Red is a mask for team shirts in the runtime shader.
for variant in range(3):
 start()
 def shape(rows,n=6):
  prev=[]
  for x,y,z,w,d,c in rows:
   row=[vertex((x+w*sin(2*pi*i/n),y,z+d*cos(2*pi*i/n))) for i in range(n)]
   if prev:
    for i in range(n):face([prev[i-1],prev[i],row[i],row[i-1]],c)
   prev=row
  face(row,'17152a')
 skin=['ba7052','dd965f','8f4f40'][variant]
 shape([(0,.04,0,.17,.125,''),(0,.43,.04,.235,.14,'ff0000'),(0,.52,.035,.096,.09,'ff0000'),(0,.57,.06,.075,.07,skin)],5)
 shape([(0,.55,.081,.074,.07,''),(0,.705,.066,.119,.11,skin),(0,.805,.04,.124,.132,'151429'),(0,.85,.04,.06,.066,'151429')],6)
 for s in [-1,1]:
  x=s*.212
  high=variant==1 or (variant==2 and s==1)
  shape([(x,.38,.04,.073,.08,''),(s*.29,.65 if high else .22,.18,.067,.064,'ff0000'),(s*.23 if high else s*.09,.97 if high else .29,.25,.045,.055,skin)],4)
  tube((s*.098,.065,.035),(s*.12,.075,.36),.162,.16,'222040')
  tube((s*.12,.075,.36),(s*.12,-.31,.32),.117,.115,'20203a')
 finish('Supporter'+str(variant))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/Pavilion.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath('raid/assets/pavilion.glb'),export_vertex_color='ACTIVE',export_all_vertex_colors=False)
