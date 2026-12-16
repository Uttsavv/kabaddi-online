import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { courtKit } from '../raid/src/courtKit.js';
import { kitFabric } from '../raid/src/kitFabric.js';

window.prepareKit = async data => {
  const {scene} = await new GLTFLoader().parseAsync(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer,'');
  const body = scene.getObjectByName('SuperHero_Court');
  const atlas = scene.getObjectByName('Shoes').material.map;
  const renderer = new THREE.WebGLRenderer({alpha:true});
  renderer.setSize(2048,2048);
  const camera = new THREE.Camera();
  const mat = new THREE.ShaderMaterial({
    side:THREE.DoubleSide,
    vertexShader:`
      attribute vec4 _pattern;
      varying vec4 vPattern;
      varying vec2 tex;
      void main(){
        tex=uv;
        vPattern=_pattern;
        gl_Position=vec4(uv.x*2.-1.,1.-uv.y*2.,0.,1.);
      }`,
    fragmentShader:kitFabric+`
      uniform sampler2D base;
      uniform bool bump;
      varying vec2 tex;
      void main(){
        float height,cloth;
        vec3 rgb=kitColor(tex,texture2D(base,tex).rgb,height,cloth);
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
        if (bump) gl_FragColor=vec4(vec3(.5+height/.012),1.);
      }`
  });
  const mesh = new THREE.Mesh(body.geometry,mat);
  mesh.frustumCulled = false;
  window.bakePlayer = ({id,name,num,team,shorts,skin}) => {
    const colors = {jersey:team,shorts,skin:new THREE.Color().fromArray(skin)};
    const source = courtKit(body,'standard',colors,num,name,{index:id,atlas});
    const render = bump => {
      Object.assign(mat.uniforms,source.userData.U,{base:{value:source.map},bump:{value:bump}});
      mat.uniformsNeedUpdate = true;
      renderer.render(mesh,camera);
      return renderer.domElement.toDataURL().split(',')[1];
    };
    const maps = {['strip'+id]:render(false)};
    if (id===0) maps.relief = render(true);
    source.dispose();
    return maps;
  };
};
