import { tailoredKit } from './kitFabric.js';
import { createFace } from './face.js';
import { addGroom } from './groom.js';
import * as THREE from 'three';

// Identity keys are additive to the joint correctives. Keep the bank shared
// across the squad and change only the weights on each player's instance.
export function dressPlayer(root, name, slot = 0) {
  const body = root.getObjectByName('SuperHero_Court');
  const list = body?.userData.roster;
  if (!list) return null;
  const eyes = root.getObjectByName('Eyes');
  const match = list.findIndex(p => p.name === name);
  const index = match < 0 ? slot % list.length : match;
  for (let i = 0; i < list.length; i++) {
    const key = 'Player_' + i;
    body.morphTargetInfluences[body.morphTargetDictionary[key]] = Number(i === index);
    if (eyes) eyes.morphTargetInfluences[eyes.morphTargetDictionary[key]] = Number(i === index);
  }
  const shoes = root.getObjectByName('Shoes');
  const atlas = shoes.material.map;
  // A row of eight swatches under the head tiles colours both shoes.
  if (atlas) {
    shoes.material = shoes.material.clone();
    shoes.material.roughness = .76;
    shoes.material.onBeforeCompile = shader => {
      shader.uniforms.uRow = { value: index / 64 };
      shader.vertexShader = 'uniform float uRow;\n' + shader.vertexShader.replace(
        '#include <uv_vertex>', '#include <uv_vertex>\n vMapUv.y += uRow;');
    };
  }
  const profile = { ...list[index], index, atlas, shoes };
  addGroom(body,profile);
  profile.face = createFace(body,eyes,index);
  return profile;
}

// Dye channels travel with the UVs. Print the name and number in rest space
// so the lettering bends with the shirt without stretching across UV seams.
export function courtKit(mesh, style, colors, number = 7, name = 'Kabaddi', player = null) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.font = '900 38px Arial';
  g.fillText(name.split(' ').pop().toUpperCase(), 128, 42, 218);
  g.font = '900 205px Arial';
  g.fillText(String(number), 128, 212, 208);
  const print = new THREE.CanvasTexture(canvas);
  const { map, aoMap } = mesh.material;
  const m = style === 'spike' ? new THREE.MeshToonMaterial({ map }) :
    new THREE.MeshStandardMaterial({ map, roughness: .74 });
  m.addEventListener('dispose', () => print.dispose());
  const U = m.userData.U = {
    uJersey: { value: new THREE.Color(colors.jersey) }, uShorts: { value: new THREE.Color(colors.shorts) },
    uSkin: { value: new THREE.Color(colors.skin) }, uPrint: { value: print }, uDye: { value: aoMap },
    uFlash: { value: 0 }, uGlow: { value: style === 'neon' ? .55 : 0 }, uCut: { value: Number(number) || 0 }
  };
  if (player) {
    U.uPortrait = { value: player.atlas };
    U.uTile = { value: new THREE.Vector2(player.index % 4, Math.floor(player.index / 4)) };
    m.defines = { ...m.defines, ROSTER: 1 };
  }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    if (player && mesh.geometry.attributes._pattern) return tailoredKit(s);
    s.vertexShader = 'varying vec3 vRest; uniform float uCut;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vRest = position;
      #ifndef ROSTER
      float crest = smoothstep(1.715, 1.793, position.y);
      transformed.y -= crest * mod(uCut, 3.) * .011;
      transformed.x += crest * (mod(uCut, 4.) - 1.) * .011;
      #endif`);
    s.fragmentShader = `varying vec3 vRest;
      uniform sampler2D uPrint, uDye;
      #ifdef ROSTER
        uniform sampler2D uPortrait;
        uniform vec2 uTile;
      #endif
      uniform vec3 uJersey, uShorts, uSkin;
      uniform float uFlash, uGlow, uCut;
    ` + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 dye = texture2D(uDye, vMapUv).rgb;
      vec3 home = diffuseColor.rgb;
      vec3 fabric = uJersey * clamp(home.r / .855, .65, 1.18);
      vec2 bib = vec2(.5 - vRest.x / .25, (vRest.y - 1.15) / .275);
      float textAlpha = texture2D(uPrint, clamp(bib, 0., 1.)).a;
      if (vRest.z < -.03 && abs(vRest.x) < .13) fabric = mix(fabric, vec3(.96), textAlpha);
      float skin = smoothstep(.02,.15,home.r-home.b);
      vec3 base = home * mix(vec3(1.), uSkin, skin);
      #ifdef ROSTER
        // Guard the polar seam and stop at the neck, above the shirt trim.
        vec2 faceUV = (uTile + clamp(vMapUv * 2., vec2(.007,.018), vec2(.993))) * .25;
        vec3 head = texture2D(uPortrait, faceUV).rgb;
        if (vRest.y > 1.55 && vMapUv.x < .5 && vMapUv.y < .5) {
          base = head * mix(vec3(1.), uSkin, smoothstep(.02,.13,head.r-head.b));
        }
        // Shaded insert panels, stitched cuff and fine knit on dyed cloth.
        float y = vRest.y;
        float side = abs(vRest.x);
        float fold = sin(118.*y + 23.*side + 12.*vRest.z);
        fabric *= .96 + .045*fold*(1.-smoothstep(1.07,1.23,y));
        float weave = sin(680.*y)*sin(645.*vRest.x);
        fabric *= 1. + .047*weave*(1.-smoothstep(.001,.004,fwidth(y)));
        vec3 secondary = uShorts * clamp(home.b / .056, .68, 1.03);
      #else
      float shave = mod(uCut, 3.);
      base = mix(base, vec3(.53,.29,.185)*uSkin, dye.b*(shave < .5 ? .94 : shave > 1.5 ? .43 : 0.));
      vec3 secondary = uShorts;
      #endif
      diffuseColor.rgb = base * max(0., 1.-dye.r-dye.g) + fabric*dye.r + secondary*dye.g;
    `).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += uGlow * dye.r * fabric + vec3(1.,.25,.25) * uFlash;`);
  };
  return m;
}
