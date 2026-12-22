// Everything painted on the court or thrown off it: soft shadows, rings, lit lines, dust and sparks. Two draw calls.
import * as THREE from 'three';
import S from '../engine/engine.js';

const HOT = new THREE.Color('#FF7A1A'), SKY = new THREE.Color('#38C8F5'), GOLD = new THREE.Color('#FFC53D'), BAD = new THREE.Color('#FF5A68'), GOOD = new THREE.Color('#3CCF7A'), INK = new THREE.Color('#05060a'), WHITE = new THREE.Color('#ffffff');
export const TEAM = [HOT, SKY];
const BLOB = 0, RING = 1, DASH = 2, BAR = 3, RUSH = 4;
const MAX = 64, BITS = 420;

class Decals {
  constructor(scene) {
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); // x, z, turn, kind
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); // width, depth, phase, alpha
    this.c = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.setAttribute('iC', this.c);
    this.g = g;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: `attribute vec4 iA, iB; attribute vec3 iC; varying vec2 u; varying vec4 vA, vB; varying vec3 vC;
        void main(){ u = position.xz * 2.; vA = iA; vB = iB; vC = iC; float c = cos(iA.z), s = sin(iA.z);
          vec2 p = position.xz * iB.xy; p = vec2(c*p.x - s*p.y, s*p.x + c*p.y) + iA.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, .012, p.y, 1.); }`,
      fragmentShader: `varying vec2 u; varying vec4 vA, vB; varying vec3 vC;
        void main(){ float r = length(u), a = 0., k = vA.w, w = fwidth(r) + .004;
          if (k < .5) a = pow(max(0., 1. - r), 1.6);
          else if (k < 1.5) a = smoothstep(1., 1. - w*2., r) * smoothstep(.8 - w, .8 + w, r) + .16 * step(r, .8);
          else if (k < 2.5) { float t = atan(u.y, u.x) / 6.2832 * 10. + vB.z; a = smoothstep(1., 1. - w*2., r) * smoothstep(.84 - w, .84 + w, r) * smoothstep(.36, .30, abs(fract(t) - .5)); }
          else if (k < 3.5) a = (1. - abs(u.y)) * (.55 + .45 * smoothstep(.4, 0., abs(fract(u.x * .5 - vB.z) - .5))) * smoothstep(1., .92, abs(u.x));
          else { float f = fract(u.x * 1.5 - vB.z); a = smoothstep(1., .3, abs(u.y) + .3 * f) * smoothstep(0., .5, f) * smoothstep(1., .7, abs(u.x)); }
          gl_FragColor = vec4(vC, a * vB.w);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.n = 0;
  }
  add(kind, x, z, w, d, color, alpha, turn = 0, phase = 0) {
    if (this.n >= MAX || alpha <= 0.01) return;
    const i = this.n++;
    this.a.setXYZW(i, x, z, turn, kind); this.b.setXYZW(i, w, d, phase, alpha); this.c.setXYZ(i, color.r, color.g, color.b);
  }
  flush() { this.g.instanceCount = this.n; this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true; this.n = 0; }
}

class Bits {
  constructor(scene) {
    this.live = []; this.next = 0;
    const g = this.g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(BITS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(BITS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(BITS), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('tint', this.col); g.setAttribute('size', this.size);
    this.view = { value: 400 };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uH: this.view },
      vertexShader: 'attribute vec4 tint; attribute float size; uniform float uH; varying vec4 v; void main(){ v = tint; vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_PointSize = min(120., size * uH / max(.4, -p.z)); }',
      fragmentShader: 'varying vec4 v; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(v.rgb, v.a * pow(max(0., 1. - r), 1.4));\n#include <colorspace_fragment>\n}',
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false; this.points.renderOrder = 2;
    scene.add(this.points);
  }
  spray(n, o) {
    for (let i = 0; i < n && this.live.length < BITS; i++) {
      const a = Math.random() * 6.28, s = o.speed * (0.4 + Math.random() * 0.8);
      this.live.push({ x: o.x + (Math.random() - 0.5) * o.wide, y: o.y + Math.random() * 0.1, z: o.z + (Math.random() - 0.5) * o.wide, vx: Math.cos(a) * s + (o.vx ?? 0), vy: o.up * (0.4 + Math.random()), vz: Math.sin(a) * s + (o.vz ?? 0), t: 0, life: o.life * (0.6 + Math.random() * 0.8), size: o.size * (0.7 + Math.random() * 0.6), grow: o.grow ?? 1, fall: o.fall ?? 1, c: o.color, a: o.alpha });
    }
  }
  update(dt) {
    let n = 0;
    this.live = this.live.filter((b) => (b.t += dt) < b.life);
    for (const b of this.live) {
      const k = b.t / b.life;
      b.vy -= 9.8 * b.fall * dt;
      const drag = Math.exp(-2.6 * dt * (2 - b.fall));
      b.vx *= drag; b.vz *= drag;
      b.x += b.vx * dt; b.y = Math.max(0.02, b.y + b.vy * dt); b.z += b.vz * dt;
      this.pos.setXYZ(n, b.x, b.y, b.z); this.col.setXYZW(n, b.c.r, b.c.g, b.c.b, b.a * (1 - k)); this.size.setX(n++, b.size * (1 + (b.grow - 1) * k));
    }
    this.g.setDrawRange(0, n);
    this.pos.needsUpdate = this.col.needsUpdate = this.size.needsUpdate = true;
  }
}

export class Fx {
  constructor(scene, venue) {
    this.decals = new Decals(scene); this.bits = new Bits(scene);
    this.dust = new THREE.Color(venue.v.open ? '#d9a878' : '#dfe6f2');
    this.dusty = venue.v.open ? 1 : 0.35;
    this.time = 0; this.pops = [];
  }
  dispose() { for (const m of [this.decals.mesh, this.bits.points]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } }
  puff(x, z, power, vx = 0, vz = 0) {
    this.bits.spray(Math.round(9 * power * this.dusty) + 1, { x, y: 0.03, z, wide: 0.3, speed: 0.8 * power, up: 0.7, life: 0.7, size: 0.32, grow: 2.6, fall: 0.06, color: this.dust, alpha: 0.34 * this.dusty + 0.05, vx: vx * 0.25, vz: vz * 0.25 });
  }
  spark(x, y, z, color, n = 16) { this.bits.spray(n, { x, y, z, wide: 0.1, speed: 3.4, up: 2.6, life: 0.42, size: 0.085, grow: 0.3, fall: 0.8, color, alpha: 1 }); }
  pop(x, z, color, size = 2.4, life = 0.5) { this.pops.push({ x, z, color, size, life, t: 0 }); }

  react(e, players) {
    const p = players[e.p];
    switch (e.type) {
      case 'touch': this.spark(e.x, 1.15, e.z, GOLD, 22); this.pop(e.x, e.z, GOLD, 2.6); this.puff(e.x, e.z, 1); break;
      case 'grab': this.spark(e.x, 0.7, e.z, WHITE, 10); this.puff(e.x, e.z, 2.6); this.pop(e.x, e.z, TEAM[p.team], 2.8); break;
      case 'shove': this.puff(e.x, e.z, 1.8); this.pop(e.x, e.z, WHITE, 2.2); break;
      case 'break': this.puff(e.x, e.z, 3.4); this.pop(e.x, e.z, GOOD, 4, 0.6); break;
      case 'evade': this.puff(e.x, e.z, 1.6); if (e.n) this.pop(e.x, e.z, GOOD, 3, 0.5); break;
      case 'dodge': this.puff(p.x, p.z, 1.1, -p.vx, -p.vz); break;
      case 'tackle': this.puff(p.x, p.z, e.k === 'dive' ? 1.5 : 0.8); break;
      case 'bonus': this.spark(e.x, 0.1, e.z, GOLD, 26); break;
    }
  }

  /** `me` is the player this screen plays. `target` is the man a press would reach for. */
  update(dt, match, view, actors, me, target, guides) {
    this.time += dt;
    const { h, players } = match, D = this.decals, t = this.time, live = h.phase === 'raid', att = me && me.id === h.raider;
    const { halfW, lobby, baulk, bonus } = S.C, e = h.att ? -1 : 1, wide = 2 * (halfW + (h.lobby ? lobby : 0));
    for (const p of players) {
      const b = actors.list[p.id].body, high = b.rig.p.pelvis.y, v = view[p.id];
      if (!actors.list[p.id].root.visible) continue;
      const flat = high < 0.45 ? 1.5 : 1;
      D.add(BLOB, v.x, v.z, 1.0 * flat, 1.0 * flat, INK, 0.5);
      for (const f of b.feet) if (b.pose.ff < 0.5) D.add(BLOB, f.x, f.z, 0.44, 0.44, INK, 0.5 * (1 - Math.min(1, f.y * 4)));
      if (b.air !== b.feet[0].air || b.airB !== b.feet[1].air) { // a foot has just landed or left
        if (Math.hypot(b.vx, b.vz) > 2.8 && this.dusty > 0.5) this.puff(v.x, v.z, 0.35, -b.vx, -b.vz);
        b.air = b.feet[0].air; b.airB = b.feet[1].air;
      }
    }
    if (me?.id >= 0 && guides && !me.out && h.phase !== 'over') D.add(RING, view[me.id].x, view[me.id].z, 1.15, 1.15, att ? GOLD : TEAM[me.team], live ? 0.75 : 0.5);
    if (live && guides) {
      if (target) D.add(DASH, view[target.id].x, view[target.id].z, 1.35, 1.35, att ? WHITE : GOLD, 0.95, 0, t * 0.8);
      for (const p of players) {
        if (p.st === 'tackle' && p.hit === 0) { // where the leap is going
          const reach = p.k === 'dive' ? 2.5 : 1.5, v = view[p.id];
          D.add(RUSH, v.x + p.dx * reach * 0.5, v.z + p.dz * reach * 0.5, reach, 0.85, BAD, 0.9, Math.atan2(p.dz, p.dx), t * 3);
        }
        if (p.link >= 0 && p.st === 'move') { // joined hands: go under or go round
          const a = view[p.id], b = view[p.link], r = view[h.raider], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
          const near = r ? Math.max(0, 1 - Math.hypot(r.x - mx, r.z - mz) / 2.6) : 0;
          D.add(BAR, mx, mz, Math.hypot(b.x - a.x, b.z - a.z), 0.3, att ? BAD : TEAM[p.team], near * 0.9, Math.atan2(b.z - a.z, b.x - a.x), t * 1.5);
        }
      }
      const pulse = 0.5 + 0.35 * Math.sin(t * 5);
      if (!h.baulk && !h.touches) D.add(BAR, e * baulk, 0, wide, 0.24, WHITE, pulse, Math.PI / 2, t);
      else if (!h.bonus && !h.touches && h.startDef >= 6) D.add(BAR, e * bonus, 0, wide, 0.24, GOLD, pulse, Math.PI / 2, t);
      if (h.touches || h.bonus || h.left < 6) D.add(BAR, 0, 0, wide, 0.42, h.touches || h.bonus ? GOOD : BAD, 0.6 + 0.4 * pulse, Math.PI / 2, t * 1.6);
    }
    this.pops = this.pops.filter((p) => (p.t += dt) < p.life);
    for (const p of this.pops) { const k = p.t / p.life, s = p.size * (0.25 + 0.75 * (1 - (1 - k) ** 3)); D.add(RING, p.x, p.z, s, s, p.color, (1 - k) * 0.9); }
    D.flush();
    this.bits.update(dt * h.slow);
  }
}
