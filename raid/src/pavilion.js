import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import kit from '../assets/pavilion.glb';

// Blender kit uses vertex colours to keep the roof and terraces to two draws.
// Fans share three silhouettes. Each instance has its own shirt, phase and lean.
export async function seatFans(arena, spots, stadium = false) {
  const { scene } = await new GLTFLoader().parseAsync(kit.buffer, '');
  if (!arena.group.parent) return;
  if (stadium) {
    for (const name of ['Pavilion','Lighting']) {
      const piece = scene.getObjectByName(name);
      piece.material = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
      arena.group.add(piece);
      arena.reg?.(piece.material);
    }
  }
  const uniforms = arena.crowdUni = { uT:{value:0}, uAmp:{value:.04} };
  const palette = [0xff793e,0x5b74ee,0xffaf56,0x603487,0xff4961,0x5967bb,0x36b4c4,0xaab3e7];
  const mat = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  arena.reg?.(mat);
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms,uniforms);
    s.vertexShader = 'uniform float uT,uAmp;\n'+s.vertexShader.replace('#include <color_vertex>',`
      float phase=float(gl_InstanceID)*3.883;
      float wave=sin(uT*(4.+fract(phase)*2.)+phase);
      vec3 paint=color.rgb;
      if(paint.r>.95 && paint.g<.01) paint=instanceColor;
      float shadow=.64+.29*normal.y+.13*normal.z;
      float layer=instanceMatrix[3].y;
      float wash=1.-smoothstep(.0,5.5,layer);
      vColor.rgb=paint*shadow*(.17+.48*wash)+vec3(.009,.008,.041);
      vColor.rgb+=max(0.,normal.y)*vec3(.052,.048,.18)*wash;
      #ifdef USE_COLOR_ALPHA
        vColor.a=1.;
      #endif
    `)
    .replace('#include <begin_vertex>',`#include <begin_vertex>
      transformed.x+=wave*.042*max(0.,position.y);
      transformed.y+=max(0.,position.y)*uAmp*max(0.,wave);
    `);
  };
  const o=new THREE.Object3D(), col=new THREE.Color();
  for(let variant=0;variant<3;variant++){
    const people=spots.filter((_,i)=>[0,2,0,1,0,0,2][i%7]===variant);
    if(!people.length) continue;
    const batch=new THREE.InstancedMesh(scene.getObjectByName('Supporter'+variant).geometry,mat,people.length);
    people.forEach(([x,y,z,yaw],i)=>{
      const k=Math.sin(x*331+z*74+i*83);
      o.position.set(x,y+.32,z);
      o.rotation.y=yaw+k*.21;
      o.scale.set(.96,.99+k*.12,1);
      o.updateMatrix(); batch.setMatrixAt(i,o.matrix);
      batch.setColorAt(i,col.setHex(palette[Math.floor((k+1)*3.99)]).multiplyScalar(.72+k*.25));
    });
    arena.group.add(batch);
  }
}

function ribbon(text) {
  const canvas=document.createElement('canvas'); canvas.width=2048;canvas.height=96;
  const g=canvas.getContext('2d');
  g.fillStyle='#141335';g.fillRect(0,0,2048,96);
  for(let i=0;i<4;i++){
    const x=i*512;
    g.fillStyle=i%2?'#7c4aff':'#fd4931';
    for(let j=0;j<3;j++){
      const dx=x+j*20;
      g.beginPath();g.moveTo(dx,83);g.lineTo(dx+32,13);g.lineTo(dx+46,13);g.lineTo(dx+14,83);g.fill();
    }
    g.fillStyle='#ecebff';g.font='italic 1000 54px Arial Black, Arial';
    g.fillText(i%2?'KABADDI':text,x+100,68,375);
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=THREE.RepeatWrapping;map.repeat.x=4;map.anisotropy=4;
  return map;
}

export function pavilion(arena, density=.92, tiers=10, slogan='RAID LEAGUE') {
  const spots=[];
  let seed=91;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let j=0;j<Math.min(10,tiers);j++){
    const r=10.85+j*.79;
    const count=Math.floor(2*Math.PI*(r+1)/.625);
    if(matchMedia("(pointer:coarse)").matches && j%2) continue;
    for(let i=0;i<count;i++){
      const a=(i+random()*.16)*Math.PI*2/count;
      if(random()>density || Math.abs(Math.sin(a*5))<.13) continue;
      spots.push([(r+2)*Math.sin(a),.45+j*.49,r*Math.cos(a),a+Math.PI]);
    }
  }
  seatFans(arena,spots,true);
  const map=arena.ledTex=ribbon(slogan);
  const panel=new THREE.Mesh(new THREE.CylinderGeometry(9.96,9.96,.76,80,1,true),
    new THREE.MeshBasicMaterial({map,side:THREE.BackSide}));
  panel.scale.x=1.2;panel.position.y=.44;map.repeat.x=-4;arena.group.add(panel);
  arena.reg?.(panel.material);
  // Backlit gradient discs around the overhead lamp array.
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const g=canvas.getContext('2d'), grad=g.createRadialGradient(64,64,1,64,64,64);
  grad.addColorStop(0,'#c4f5ff');grad.addColorStop(.19,'#729bff88');grad.addColorStop(1,'#584fff00');
  g.fillStyle=grad;g.fillRect(0,0,128,128);
  const lights=new THREE.InstancedMesh(new THREE.PlaneGeometry(3.6,3.6),new THREE.MeshBasicMaterial({
    map:new THREE.CanvasTexture(canvas),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}),40);
  const o=new THREE.Object3D();
  for(let i=0;i<40;i++){
    const a=i*Math.PI/20+.04;
    o.position.set(8.35*Math.sin(a),7.89,6.35*Math.cos(a));o.lookAt(0,0,0);o.updateMatrix();lights.setMatrixAt(i,o.matrix);
  }
  arena.group.add(lights);
}

export function grain(g,earth){
  let seed=9;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const {width:w,height:h}=g.canvas;
  const grad=g.createRadialGradient(w*.5,h*.5,0,w*.5,h*.5,w*.55);
  grad.addColorStop(0,earth?'#ffbe6e44':'#e6a9ff33');grad.addColorStop(1,earth?'#a5472044':'#15063868');
  g.fillStyle=grad;g.fillRect(0,0,w,h);
  for(let i=0;i<23000;i++){
    g.fillStyle=i%2?'#ffe3ac18':'#1a14321b';
    g.fillRect(rnd()*w,rnd()*h,earth?rnd()*7:1.6,1.4);
  }
  if(earth) for(let i=0;i<330;i++){
    g.strokeStyle='#853c1f22';g.lineWidth=1+rnd()*3;
    g.beginPath();g.ellipse(rnd()*w,rnd()*h,9+rnd()*27,3+rnd()*5,rnd()*Math.PI,0,3.8);g.stroke();
  }
}

export function courtside(arena, density=1) {
  const spots=[];
  const stands=new THREE.InstancedMesh(new THREE.BoxGeometry(6,.35,.52),
    new THREE.MeshLambertMaterial({color:0x874429}),8);
  const o=new THREE.Object3D();
  let i=0;
  for(const axis of [0,1]) for(const sign of [-1,1]) for(const half of [-1,1]){
    const x=axis ? sign*9.95 : half*5, z=axis ? half*5 : sign*8.91;
    const yaw=axis ? -sign*Math.PI/2 : sign>0 ? Math.PI : 0;
    o.position.set(x,.175,z);o.rotation.y=yaw;o.updateMatrix();stands.setMatrixAt(i++,o.matrix);
    for(let k=-4;k<=4;k++){
      if(Math.abs(Math.sin(79*k+i))>density)continue;
      spots.push([x+(axis?0:k*.65),.035,z+(axis?k*.65:0),yaw]);
    }
  }
  arena.group.add(stands);
  seatFans(arena,spots);
}
