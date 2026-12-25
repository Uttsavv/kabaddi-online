import {MeshoptSimplifier as S} from 'meshoptimizer'; import fs from 'fs'
await S.ready; S.useExperimentalFeatures=true
const [,,dir]=process.argv; const jobs=JSON.parse(fs.readFileSync(dir+'/jobs.json'))
const f32=p=>new Float32Array(new Uint8Array(fs.readFileSync(p)).buffer), u32=p=>new Uint32Array(new Uint8Array(fs.readFileSync(p)).buffer)
for(const j of jobs){const pos=f32(`${dir}/${j.n}.pos`),at=f32(`${dir}/${j.n}.att`),idx=u32(`${dir}/${j.n}.idx`),lock=new Uint8Array(fs.readFileSync(`${dir}/${j.n}.lock`));const K=j.w.length
 for(let k=0;k<j.targets.length;k++){const [r,e]=!j.targets[k]?[new Uint32Array(0),0]:S.simplifyWithAttributes(idx,pos,3,at,K,j.w,lock,Math.min(j.targets[k]*3,idx.length),1,j.flags||[]);fs.writeFileSync(`${dir}/${j.n}.out${k}`,Buffer.from(r.buffer,r.byteOffset,r.byteLength));console.log(j.n,idx.length/3,'->',r.length/3,'err',e.toFixed(4))}}
