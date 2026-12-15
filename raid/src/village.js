import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import village from '../assets/village.glb';

// Geometry and tree anchors authored in art/village.py. Repeatable patina and
// foliage are made at load so the village costs only a few hundred KB on disk.
function texture(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

function limewash(rand) {
  return texture(512, (ctx, size) => {
    ctx.fillStyle = '#c4b09d'; ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      for (let x = y % 32 ? -24 : 0; x < size; x += 48) {
        ctx.fillStyle = 'hsl(26 34% ' + (72 + rand() * 24) + '%)';
        ctx.fillRect(x, y, 46 + rand(), 14 + rand());
      }
    }
    // Overlapping limewash patches and fine grit over an uneven brick course.
    for (let i = 0; i < 640; i++) {
      ctx.fillStyle = 'rgba(255,255,252,.34)';
      const x = rand()*size, y = rand()*size, r = 6 + rand()*35;
      for (const u of [x, x < 45 ? x + size : x - size]) {
        for (const v of [y, y < 45 ? y + size : y - size]) {
          ctx.beginPath(); ctx.ellipse(u, v, r, r*.65, rand(), 0, Math.PI*2); ctx.fill();
        }
      }
    }
    const pixels = ctx.getImageData(0, 0, size, size);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const d = (rand() - .75) * 52;
      for (let j = i; j < i + 3; j++) pixels.data[j] += d;
    }
    ctx.putImageData(pixels, 0, 0);
  });
}

function leafSpray(rand) {
  return texture(512, (ctx, size) => {
    // Branchlets in overlapping layers. More golden tips face the afternoon sun.
    for (let i = 0; i < 115; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * .41;
      const x = size * (.5 + Math.cos(a)*r), y = size * (.5 + Math.sin(a)*r);
      const l = 12 + (1 - y/size)*32 + rand()*20;
      for (let j = 0; j < 39; j++) {
        const t = rand()*Math.PI*2, d = rand()*44;
        ctx.fillStyle = 'hsl(' + (59 + rand()*35) + ' 46% ' + (l + rand()*15 - 9) + '%)';
        ctx.beginPath(); ctx.ellipse(x + Math.sin(t)*d, y + Math.cos(t)*d, 2 + rand()*3, 5 + rand()*7, Math.sin(a) + rand(), 0, Math.PI*2); ctx.fill();
      }
    }
  });
}

function district(mesh, material) {
  const old = mesh.geometry;
  const geometry = old.toNonIndexed();
  old.dispose();
  geometry.computeVertexNormals();
  const { position: p, normal: n } = geometry.attributes;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[2*i] = (Math.abs(n.getX(i)) > .7 ? p.getZ(i) : p.getX(i)) / 2.9;
    uv[2*i+1] = (Math.abs(n.getY(i)) > .7 ? p.getZ(i) : p.getY(i)) / 2.9;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.castShadow = mesh.receiveShadow = true;
}

// Tiny seed heads and fans of field grass soften the foot of the bamboo rail.
// One geometry for the whole perimeter, with dark roots providing self-shadow.
function grasses(rand) {
  const verts = [], colors = [];
  for (let side = 0; side < 4; side++) {
    const xSide = side % 2, sign = side > 1 ? 1 : -1;
    for (let i = 0; i < 98; i++) {
      const t = (2.3 + rand()*7.7) * (i%2 ? 1 : -1);
      const d = sign*((xSide ? 10.6 : 9.65) + rand()*.87);
      const x = xSide ? d : t, z = xSide ? t : d;
      const scale = .04 + rand()*.31;
      for (let n = 0; n < 9; n++) {
        const a = 2*Math.PI*rand(), u = Math.cos(a), v = Math.sin(a);
        const h = (.22 + rand()*.89)*scale;
        const s = .03 + rand()*.16;
        const dx = x + u*s, dz = z + v*s;
        const w = .005 + rand()*.014;
        verts.push(dx+v*w,0,dz-u*w, dx-v*w,0,dz+u*w, dx+u*scale*.59,h,dz+v*scale*.59);
        const lum = rand()*.3;
        colors.push(.14,.09,.02,.22,.12,.015,.4+lum,.36+lum,.07+lum*.42);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts,3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  return new THREE.Mesh(geo,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
}

export function addVillage(group) {
  let seed = 9321;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const parent = group.parent;
  return new GLTFLoader().parseAsync(village.buffer, '').then(({scene}) => {
    if (parent && !group.parent) return;
    const walls = new THREE.MeshLambertMaterial({
      vertexColors: true, map: limewash(rand), side: THREE.DoubleSide
    });
    const anchors = [];
    scene.traverse(node => {
      if (node.isMesh) district(node, walls);
      if (node.userData.crowns) anchors.push(...node.userData.crowns);
    });
    // The distant field boundary and the hedgerows frame the alley openings.
    for (let i = 0; i < 72; i++) {
      const a = i*Math.PI/36, r = 27+rand()*4;
      anchors.push(Math.sin(a)*r, 1.4, Math.cos(a)*r, 2.7+rand()*2);
      // Keep shrubs behind wall faces and leave openings for the lanes.
      if (i%9 > 1 && i%9 < 8) {
        const d = (Math.abs(Math.sin(a)) > .7 ? 14.3 : 13.5) /
          Math.max(Math.abs(Math.sin(a)),Math.abs(Math.cos(a)));
        anchors.push(Math.sin(a)*d,.66,Math.cos(a)*d,.66+rand()*.77);
      }
    }
    const mat = new THREE.MeshBasicMaterial({
      map: leafSpray(rand), side: THREE.DoubleSide, alphaTest: .51,
    });
    const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(), mat, anchors.length);
    const o = new THREE.Object3D(), color = new THREE.Color();
    for (let i = 0; i < anchors.length; i += 4) {
      const [x,y,z,r] = anchors.slice(i, i + 4);
      for (let j = 0; j < 4; j++) {
        const a = i + j;
        o.position.set(x + (rand()-.5)*r, y+(rand()-.5)*r*.73, z+(rand()-.5)*r);
        // Fan sprays toward the playable area. Edge-on cards look like slivers.
        o.rotation.set((rand()-.5)*.74, Math.atan2(-x,-z) + (rand()-.5)*1.68, rand()-.5, 'YXZ');
        o.scale.set(r*(1.62+rand()*.64), r*(1.15+rand()*.52), 1);
        o.updateMatrix();
        leaves.setMatrixAt(a, o.matrix);
        leaves.setColorAt(a, color.setRGB(1,.94,.73).multiplyScalar((y<2 ? .21 : .41) + rand()*.52));
      }
    }
    leaves.castShadow = true;
    const wind = {value: 0};
    mat.onBeforeCompile = shader => {
      shader.uniforms.uBreeze = wind;
      shader.vertexShader = 'uniform float uBreeze;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>
        float wave = sin(uBreeze + float(gl_InstanceID) * 2.73);
        transformed.x += (position.y + .5) * (.012*wave + .007*sin(uBreeze*1.6 + wave));
        `);
    };
    leaves.onBeforeRender = () => { wind.value = performance.now()*.0019; };
    group.add(scene, leaves, grasses(rand));
  });
}
