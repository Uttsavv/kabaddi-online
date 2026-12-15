import * as THREE from 'three';

// Printed in bind space so the name and bib bend with the back, even in a dubki.
export function leagueKit(mesh, style, colors, number = 7, name = 'KABADDI') {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = 'white'; g.textAlign = 'center';
  g.font = '900 38px Arial'; g.fillText(name.split(' ').pop().toUpperCase(), 128, 37, 222);
  g.font = '900 214px Arial'; g.fillText(String(number), 128, 215, 204);
  const print = new THREE.CanvasTexture(canvas);
  const m = new THREE.MeshStandardMaterial({map: mesh.material.map, roughness: .71});
  m.addEventListener('dispose', () => print.dispose());
  const U = m.userData.U = {
    uJersey: {value: new THREE.Color(colors.jersey)}, uShorts: {value: new THREE.Color(colors.shorts)},
    uSkin: {value: new THREE.Color(colors.skin)}, uFlash: {value: 0}, uPrint: {value: print},
    uVariant: {value: Number(number) || 0}, uGlow: {value: style === 'neon' ? .48 : 0}
  };
  const fitted = !!mesh.geometry.attributes._patternx;
  m.customProgramCacheKey = () => fitted ? 'league-fit' : 'league';
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms,U);
    s.vertexShader = (fitted ? 'attribute float _patternx,_patterny,_patternz; ' : '') + 'varying vec3 vBind;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBind = ' + (fitted ? 'vec3(_patternx,_patterny,_patternz);' : 'position;'));
    s.fragmentShader = `varying vec3 vBind;
    uniform vec3 uJersey,uShorts,uSkin;
    uniform float uFlash,uVariant,uGlow;
    uniform sampler2D uPrint;
    ` + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float h=vBind.y, x=abs(vBind.x), z=vBind.z;
      vec3 ink=vec3(.009,.012,.022), tape=vec3(.93,.90,.81);
      vec3 trim=mix(uShorts,tape,.28);
      float collar=1.397-.049*smoothstep(.03,.115,z)*(1.-smoothstep(.0,.082,x));
      vec3 skin=diffuseColor.rgb*uSkin*vec3(.88,.68,.56);
      vec2 bib=vec2(.5-vBind.x/.275,(h-1.003)/.276);
      float lettering=texture2D(uPrint,clamp(bib,0.,1.)).a;
      if(h<.105){
        skin=h<.021 ? ink : vec3(.98,.59,.055);
        if(h>.022 && h<.038) skin=tape;
        if(z>.01 && z<.114 && fract(44.*(z+h*.62))<.28) skin=ink;
      } else if(h<.164 || (x>.689 && x<.74)){
        skin=h<.164 && h>.139 && h<.15 ? ink : tape;
      } else if(h<.6){
        if(h>.37 && h<.548 && mod(uVariant,3.)<1. && vBind.x>0.) skin=ink*(1.+.25*sin(h*290.));
      } else if(h<.669) skin=ink;
      else if(h<.91){
        skin=uShorts;
        if(h<.68 || h>.887) skin=trim;
        if(x>.17 && abs(z)<.044 && fract(z*32.)<.44) skin=uJersey;
      } else if(h<collar && x<.354){
        float seam=x+.20*(1.25-h)+.22*abs(z);
        skin=uJersey*(.58+.63*smoothstep(.92,1.29,h));
        float slash=h-.64*x;
        if(slash<.94) skin=mix(skin,ink,.37);
        if(abs(slash-.955)<.006) skin=trim;
        if(seam>.194 && x<.226 && h<1.24) skin=mix(skin,uShorts,.55);
        if(abs(seam-.194)<.003 && h<1.24) skin=trim;
        if(x>.2 && h>1.317 && abs(z)<.065 && abs(z+.18*x-.05)<.022) skin=trim;
        if(x>.318 || h>collar-.012 || h<.922) skin=uShorts;
        if((x>.326 && x<.335) || abs(h-collar+.013)<.003) skin=tape;
        if(z<-.025 && x<.128) skin=mix(skin,tape,lettering);
        if(z>.09 && abs(vBind.x-.081)<.021 && abs(h-1.226)<.022-.45*abs(vBind.x-.081)) skin=trim;
        if(z>.105 && x<.155 && abs(h-1.12-.3*x)<.006) skin=trim;
      } else if(h>1.39 && h<1.494 && z>.065 && mod(uVariant,2.)>0.){
        float jaw=1.451+.32*x+.015*smoothstep(.032,.05,x);
        float beard=1.-smoothstep(jaw-.006,jaw+.004,h);
        if(abs(h-1.448)<.009 && x<.024) beard=0.;
        skin=mix(skin,ink*.4,beard*.87);
      }
      if(h>1.531 && z>.103 && x>.01 && x<.052 && abs(h-1.533-.21*x)<.004) skin=ink;
      if(h>1.556 && h<1.574 && z>.091 && mod(uVariant,4.)<1.) skin=uJersey;
      diffuseColor.rgb=skin;`).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      totalEmissiveRadiance+=diffuseColor.rgb*uGlow+vec3(1.,.25,.25)*uFlash;`)
      .replace('#include <opaque_fragment>', `
        float key=dot(normal,normalize(vec3(-.5,.78,.43)));
        float band=.48+.34*smoothstep(-.13,-.075,key)+.28*smoothstep(.52,.57,key);
        float rim=smoothstep(.37,.91,1.-abs(dot(normal,normalize(vViewPosition))));
        outgoingLight=mix(outgoingLight,diffuseColor.rgb*band+totalEmissiveRadiance,.59);
        outgoingLight+=rim*mix(vec3(.09,.07,.18),vec3(.56,.35,.19),smoothstep(.0,.65,key));
        #include <opaque_fragment>`);

  };
  return m;
}

// Rest-space hair shapes share skin weights with the head. No extra draw calls.
export function styleHair(o,number) {
  const variant = number%5;
  const m=o.material.clone();
  m.color.setHex(0x393448);
  m.roughness=.74;
  m.onBeforeCompile=s=>{
    s.uniforms.uCut={value:variant};
    s.vertexShader='uniform float uCut;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      float crown=smoothstep(1.54,1.625,position.y);
      float crest=smoothstep(.025,.115,position.z);
      float lock=.5+.5*sin(213.*position.x+50.*position.z);
      transformed.y+=crown*(uCut==0.?.004:.019+.012*lock+.025*crest);
      transformed.x+=crown*(uCut==2.?-.038:uCut==3.?.024:0.);
      transformed.z+=crown*(uCut==1.?.026:-.012);
      if(uCut==4. && position.y>1.553 && position.y<1.576) transformed.x*=1.07;`);
  };
  o.material=m;
  return m;
}
