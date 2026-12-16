import { Matrix3, Mesh, MeshStandardMaterial, Vector3, BufferGeometry, Float32BufferAttribute } from 'three';

// The body carries the dense base of each cut. Layer tapered locks along
// the surface of that identity, using one head-local draw for all fibres.
const cuts = {
  // lateral sweep, fore/aft flow, length and lift in mm
  quiff: [-.7,-1,24,6], fringe: [.5,1,20,3],
  ridge: [.1,-1,18,5], part: [1,-.36,24,4], curls: [.4,.6,17,6],
  brush: [.15,-1,14,3], sweep: [-1,-.5,27,5], crop: [.15,1,9,2],
  spikes: [.4,-.5,15,7], wave: [1,.1,22,6], flat: [0,-.3,8,3], fade: [.6,-.4,12,3],
};
const lengths = { full:8, boxed:4, round:10, short:5, taper:6, circle:5, anchor:6, goatee:7, chinstrap:2.6 };
const cache = new WeakMap();
const fibre = new MeshStandardMaterial({vertexColors:true, roughness:.85});
const V = () => new Vector3();

// Classification uses the unsculpted surface, so features stay registered
// with the texture when a temple, chin or jaw moves.
function region(p, profile) {
  const a = Math.abs(p.x), z = p.z, y = p.y-.012;
  if (y>1.68 && cuts[profile.cut]) {
    const hairline = z>.06 ? 1.695+.035*Math.min(1,(z-.06)/.05) : 1.683+.009*Math.cos(42*p.x+19*z);
    if (y>hairline) return 'hair';
  }
  if (['clean','shadow'].includes(profile.beard) || z<.050 || y>1.634 || y<1.55) return;
  if (a<.029 && z>.112 && y>1.609-.011*(a/.029)**2 && y<1.615-.012*(a/.029)**2) return 'moustache';
  if (!lengths[profile.beard]) return;
  if (['circle','goatee','anchor'].includes(profile.beard) && a>.023) return;
  if (z<.115-.056*Math.min(1,a/.066)) return;
  if (a>.069 || y<1.556 || (y>1.575 && a<.019)) return;
  if (y<1.578+.042*Math.min(1,(a/.069)**3)) return 'beard';
}

function groom(body, profile) {
  const geometry = body.geometry;
  const key = body.morphTargetDictionary['Player_'+profile.index];
  const pos = geometry.attributes.position, idx = geometry.index.array;
  const detail = pos.count>8000;
  const parts = [], indices = [], colors = [], normals = [];
  // Bind the beard and moustache to the same expression deltas as their
  // roots. The hairstyle stays rigidly attached to the skull.
  const keys = ['Focus','Strain','Relief'].filter(name=>body.morphTargetDictionary[name]!==undefined)
    .map(name=>({name,source:geometry.morphAttributes.position[body.morphTargetDictionary[name]],values:[]}));
  const offset=V(), sample=V();
  const headBind = body.skeleton.boneInverses[body.skeleton.bones.findIndex(b=>b.name==='Head')];
  const toHead = new Matrix3().setFromMatrix4(headBind);
  let state = 4357 + profile.index;
  const rand = () => ((state = Math.imul(state,1664525)+1013904223 >>> 0) / 4294967296);
  const nodes = [];
  for (let i=0;i<pos.count;i++) {
    if (pos.getY(i)<1.538) continue;
    const p = V().fromBufferAttribute(pos,i);
    nodes[i] = {
      p, root:p.clone().add(V().fromBufferAttribute(geometry.morphAttributes.position[key],i)),
      n:V().fromBufferAttribute(geometry.attributes.normal,i).add(V().fromBufferAttribute(geometry.morphAttributes.normal[key],i)).normalize()
    };
  }
  const edge=V(), cross=V(), normal=V(), point=V(), root=V(), axis=V(), across=V(), center=V();
  const cut = profile.cut;
  const steps = detail ? 4 : 2;
  const maxLocks = detail ? 5600 : 800;
  function lock(area) {
    const hair = area==='hair', lip = area==='moustache', side = Math.sign(point.x);
    let dx,dz,len,raise;
    if (hair) {
      [dx,dz,len,raise] = cuts[cut];
      if (cut==='part' && point.x<-.033-.11*point.z) dx=-.65;
      if (cut==='ridge') dx=-point.x*14;
      if (cut==='spikes' || cut==='curls') dx+=1.9*(rand()-.5);
      axis.set(dx+.52*(rand()-.5),-Math.max(0,1.755-point.y)*16,dz+.5*(rand()-.5));
    } else {
      len = lip ? (profile.beard==='walrus'?7:4) : lengths[profile.beard];
      raise = .39*len;
      axis.set(side*(lip ? 1.3 : -.16)+.36*(rand()-.5),-1,lip ? 0 : .15);
    }
    axis.projectOnPlane(normal).normalize();
    across.crossVectors(normal,axis).normalize();
    // Soften tips near the cheek line and nape, with very few flyaways.
    const falloff = hair ? Math.min(1,Math.max(.1,(point.y-1.691)/.056 + .34*(rand()-.5))) : 1;
    const length = len*(.61+.38*rand())*.001*falloff;
    const lift = raise*(.37+.61*rand())*.001*falloff;
    const width = (hair ? .00069 : .0003)*(.6+rand())*(detail ? 1 : 1.6)*Math.sqrt(falloff);
    const bend = length*(rand()-.5)*(cut==='curls' && hair ? .72 : .33);
    const stubble = ['boxed','short','chinstrap'].includes(profile.beard);
    const shade = (hair ? .011 : lip ? .021 : stubble ? .045 : .024)*(.66+rand()**3*1.32);
    for (let j=0;j<=steps;j++) {
      const t = j/steps;
      const radius = width*(1-t*t);
      const arc = lift*Math.sin(t*2.22)-.00048*(1-t)-t*t*length*length/.17;
      center.copy(root).addScaledVector(axis,length*t).addScaledVector(normal,arc)
        .addScaledVector(across,bend*Math.sin(t*2.8));
      const i = parts.length/3;
      const value = shade*(.9+.22*t);
      for (const sign of [-1,1]) {
        parts.push(center.x+sign*across.x*radius,center.y+sign*across.y*radius,center.z+sign*across.z*radius);
        colors.push(value,value*(hair ? .79 : .66),value*(hair ? .72 : .5));
        normals.push(normal.x,normal.y,normal.z);
        if (j===steps) break;
      }
      if (j) {
        indices.push(i-2,i,i-1);
        if (j<steps) indices.push(i-1,i,i+1);
      }
    }
  }

  triangles: for (let i=0;i<idx.length;i+=3) {
    const a=nodes[idx[i]], b=nodes[idx[i+1]], c=nodes[idx[i+2]];
    if (!a || !b || !c) continue;
    const size = cross.subVectors(b.p,a.p).cross(edge.subVectors(c.p,a.p)).length()*.5;
    const density = a.p.y>1.67 ? 93000 : 217000;
    const samples = Math.floor(size*density*(detail ? 1 : .123)+rand());
    for (let n=0;n<samples;n++) {
      const t=Math.sqrt(rand()), u=t*rand(), v=t-u, w=1-t;
      point.copy(a.p).multiplyScalar(w).addScaledVector(b.p,u).addScaledVector(c.p,v);
      const area = region(point,profile);
      if (!area) continue;
      root.copy(a.root).multiplyScalar(w).addScaledVector(b.root,u).addScaledVector(c.root,v);
      normal.copy(a.n).multiplyScalar(w).addScaledVector(b.n,u).addScaledVector(c.n,v).normalize();
      if (indices.length >= 3*maxLocks*(steps*2-1)) break triangles;
      for (const key of keys) {
        offset.set(0,0,0);
        if (area!=='hair') {
          offset.addScaledVector(sample.fromBufferAttribute(key.source,idx[i]),w)
            .addScaledVector(sample.fromBufferAttribute(key.source,idx[i+1]),u)
            .addScaledVector(sample.fromBufferAttribute(key.source,idx[i+2]),v).applyMatrix3(toHead);
        }
        for (let j=0;j<2*steps+1;j++) key.values.push(offset.x,offset.y,offset.z);
      }
      lock(area);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(parts,3));
  geo.setAttribute('normal',new Float32BufferAttribute(normals,3));
  geo.setAttribute('color',new Float32BufferAttribute(colors,3));
  geo.setIndex(indices);
  geo.applyMatrix4(headBind);
  geo.morphTargetsRelative = true;
  if (keys.length) geo.morphAttributes.position = keys.map(key=>{
    const attr = new Float32BufferAttribute(key.values,3);
    attr.name = key.name;
    return attr;
  });
  return geo;
}

export function addGroom(body, profile) {
  const head = body.skeleton.getBoneByName('Head');
  head.getObjectByName('Groom')?.removeFromParent();
  if (!cache.has(body.geometry)) cache.set(body.geometry,new Map());
  const bank = cache.get(body.geometry);
  if (!bank.has(profile.index)) bank.set(profile.index,groom(body,profile));
  const mesh = new Mesh(bank.get(profile.index),fibre);
  mesh.name = 'Groom';
  head.add(mesh);
}
