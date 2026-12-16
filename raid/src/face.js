import { Matrix4, Vector3, MathUtils } from 'three';

const { clamp, smoothstep, damp } = MathUtils;
const inverse = new Matrix4(), aim = new Vector3();
const eyeCenter = new Vector3(0,1.674,.111);
const effort = new Set(['dive','ankle','lunge','dash','down']);
const set = (mesh,key,value) => {
  const id = mesh?.morphTargetDictionary?.[key];
  if (id!==undefined) mesh.morphTargetInfluences[id] = value;
};

// Each clock belongs to one player. A local sequence keeps cosmetic events
// independent of match randomness, including when inspecting two versions.
export function createFace(body,eyes,index) {
  if (!eyes || body.morphTargetDictionary?.Focus===undefined) return null;
  const head = body.skeleton.getBoneByName('Head');
  const bind = body.skeleton.boneInverses[body.skeleton.bones.indexOf(head)];
  const groom = head.getObjectByName('Groom');
  const iris = eyes.material.map?.clone();
  if (iris) {
    eyes.material = eyes.material.clone();
    eyes.material.map = iris;
    eyes.material.addEventListener('dispose',()=>iris.dispose());
  }
  let seed = (index+1)*7919;
  const rand = () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  return {
    head,bind,body,eyes,groom,iris,index,rand,blinkKey:'Blink_'+index,
    blinkAt:.5+rand()*3.7, duration:.175+rand()*.055, contact:false,
    intensity:.78+rand()*.22, reaction:16+rand()*13, time:0,
    focus:0,strain:0,relief:0,blink:0,x:0,y:0,world:new Vector3()
  };
}

// The eye patch covers 36 x 18 mm. As the lid closes, compress the sampled
// UV range too so the iris retains its diameter until it is occluded.
export function applyFace(f) {
  const closure = f.blink;
  for (const m of [f.body,f.eyes]) set(m,f.blinkKey,closure);
  for (const m of [f.body,f.groom]) {
    set(m,'Focus',f.focus);
    set(m,'Strain',f.strain);
    set(m,'Relief',f.relief);
  }
  if (f.iris) {
    // The lash line shades the exposed sliver before the lids meet.
    const shade = smoothstep(closure,.5,.98);
    f.eyes.material.color.setScalar(1-.94*shade);
    f.eyes.material.roughness = .1+.58*shade;
    f.iris.offset.set(-f.x/36, f.y/18 + .66*closure);
    f.iris.repeat.y = 1-closure;
  }
}

// Gaze is expressed as an iris displacement in mm in the posed head's
// anatomical axes. This also works after the torso twists or the head rolls.
export function updateFace(f,dt,{target,active=false,pressure=0,contact=false,won=false}={}) {
  if (!f || dt<=0) return;
  f.time += dt;
  if (contact && !f.contact) f.blinkAt = f.time+.025;
  f.contact = contact;
  const phase = (f.time-f.blinkAt)/f.duration;
  const blink = smoothstep(phase,0,.30)*(1-smoothstep(phase,.43,1));
  if (phase>=1) f.blinkAt = f.time+2.1+f.rand()*3.4+(active ? .6 : 0);
  const t = f.time*4.9+f.index;
  f.strain = damp(f.strain,pressure*f.intensity*(.93+.07*Math.sin(t*1.7)),pressure?13:6,dt);
  f.focus = damp(f.focus,active ? (.91-.67*pressure)*f.intensity : 0,9,dt);
  f.relief = damp(f.relief,won ? f.intensity : 0,6,dt);
  const narrow = .115*f.focus+.34*f.strain+.13*f.relief;
  f.blink = narrow+(1-narrow)*blink;

  let x=0,y=0;
  if (target) {
    inverse.multiplyMatrices(f.head.matrixWorld,f.bind).invert();
    aim.copy(target).applyMatrix4(inverse).sub(eyeCenter);
    // Ease back to centre when a target passes behind the head.
    const visible = smoothstep(aim.z,-.25,.14);
    aim.normalize();
    x = clamp(aim.x*11.5,-4.2,4.2)*visible;
    y = clamp(aim.y*11.5,-2.55,2.15)*visible;
  }
  const drift = Math.sin(t*.52)*.12+Math.sin(t*2.1)*.035;
  f.x = damp(f.x,x+drift,f.reaction,dt);
  f.y = damp(f.y,y+.07*Math.cos(t),f.reaction,dt);
  applyFace(f);
}

// Sample opponents only after ALL roots, chains and IK have moved. Never
// let a hidden substitute, or a stale holder from the last raid, win focus.
export function animateFaces(ath,dt,raider,live,struggle,winner) {
  const players = ath.players, list = ath.list;
  const ri = players.indexOf(raider);
  if (!list[ri]?.face) return;
  for (const {face:f} of list) if (f) {
    f.head.updateWorldMatrix(true,false);
    f.world.copy(eyeCenter).applyMatrix4(f.bind).applyMatrix4(f.head.matrixWorld);
  }
  const rf = list[ri].face;
  const named = struggle?.holders?.[0] ?? raider.act?.tgt ?? raider.act?.target;
  let chosen = null, best = Infinity;
  for (let i=0;i<players.length;i++) {
    const p = players[i], f = list[i].face;
    if (!f || p===raider || p.out || p.state==='bench' || (p.team!=null && p.team===raider.team)) continue;
    const d = f.world.distanceToSquared(rf.world)*(p===rf.watching ? .82 : 1);
    if (p===named || d<best) { best=p===named ? -1 : d; chosen=p; }
  }
  rf.watching = chosen;
  const opponent = chosen && list[players.indexOf(chosen)].face;
  for (let i=0;i<list.length;i++) {
    const f = list[i].face, p = players[i];
    if (!f) continue;
    const active = live && !p.out && p.state!=='bench' && (p===raider || p.team==null || p.team!==raider.team);
    const held = !!struggle && (p===raider || struggle.holders?.includes(p));
    const contact = active && (held || p.hitT>0 || p.down>0 || p.state==='down');
    const attack = p===raider ? p.act : effort.has(p.state);
    const target = active ? (p===raider ? opponent?.world : rf.world) : null;
    const pressure = !active ? 0 : contact ? 1 : attack ? .67 : Math.min(.36,Math.hypot(p.vx ?? 0,p.vz ?? 0)*.06);
    updateFace(f,dt,{target,active,pressure,contact,won:!live && !p.out && winner?.(p)});
  }
}

// Repeatable close-up for Workbench and Blender. The target crosses the
// athlete's line of sight, closes for the tackle and releases after the hold.
const studyTarget = new Vector3();
export function studyFace(f,dt) {
  const t = f.time%6;
  const contact = t>=2.8 && t<4.45;
  const active = t>=.45 && t<4.45;
  const target = studyTarget.set(1.5*Math.sin((t-.4)*2.7),1.46+.22*Math.sin(t*4),contact ? .68 : 2.5);
  target.applyMatrix4(f.bind).applyMatrix4(f.head.matrixWorld);
  updateFace(f,dt,{target:active?target:null,active,contact,pressure:contact?1:0,won:t>=4.45 && t<5.67});
}
