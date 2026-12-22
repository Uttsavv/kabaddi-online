import * as THREE from 'three';
import { clamp, type StageTextures, type Tier, uniform } from './shared';

const VERT = `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const SHOCKS = 3;
const MASK = 10;

export class Post {
  readonly look = {
    focus: uniform(new THREE.Vector2(0.5, 0.45)),
    speed: uniform(0),
    lines: uniform(0),
    /** 0 off, 1 dark ink on white, 2 light ink on black. */
    ink: uniform(0),
    inkColor: uniform(new THREE.Color(1, 0.4, 0.06)),
    inkCenter: uniform(new THREE.Vector2(0.5, 0.5)),
    phantom: uniform(0),
    danger: uniform(0),
    beat: uniform(0),
    threat: uniform(new THREE.Vector3()),
    threatColor: uniform(new THREE.Color(1, 0.1, 0.04)),
    heat: uniform(0),
    flash: uniform(0),
    flashColor: uniform(new THREE.Color(1, 0.8, 0.5)),
    shock: uniform(Array.from({ length: SHOCKS }, () => new THREE.Vector4(0.5, 0.5, 0, 0))),
    mask: uniform(Array.from({ length: MASK }, () => new THREE.Vector4())),
    maskRadius: uniform(0.05),
    exposure: uniform(1),
    grade: uniform(0),
  };
  scale = 1;
  private readonly scene: THREE.WebGLRenderTarget;
  readonly mirror: THREE.WebGLRenderTarget;
  private readonly far: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[];
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly farPass: THREE.ShaderMaterial;
  private readonly brightPass: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly final: THREE.ShaderMaterial;
  private readonly uv = uniform(new THREE.Vector2(1, 1));
  private readonly texel = uniform(new THREE.Vector2());
  private w = 1;
  private h = 1;

  constructor(private readonly renderer: THREE.WebGLRenderer, tex: StageTextures, tier: Tier, time: THREE.IUniform<number>) {
    const rt = (samples: number, depth: boolean) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: depth, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
    this.scene = rt(tier.samples, true);
    this.mirror = rt(0, true);
    this.far = rt(0, false);
    this.glow = [rt(0, false), rt(0, false), rt(0, false), rt(0, false)];
    const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...extra });
    const src = () => uniform<THREE.Texture | null>(null);
    this.farPass = pass({ tSrc: uniform(this.scene.texture), uUv: this.uv, uTexel: this.texel }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uUv, uTexel; varying vec2 vUv;
      void main() {
        vec4 s = vec4(0.0);
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996, r = sqrt(float(i) + 0.5) * 1.25;
          vec4 c = texture2D(tSrc, min(vUv * uUv + vec2(cos(a), sin(a)) * r * uTexel, uUv - uTexel));
          float w = 1.0 - smoothstep(0.0, 0.5, c.a) * 0.985;
          s += vec4(min(c.rgb, 6.0) * w, w);
        }
        gl_FragColor = vec4(s.rgb / s.a, s.a / 12.0);
      }`);
    this.brightPass = pass({ tSrc: uniform(this.scene.texture), uUv: this.uv, uTexel: this.texel }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uUv, uTexel; varying vec2 vUv;
      vec3 tap(vec2 o) { vec3 c = min(texture2D(tSrc, min(vUv * uUv + o * uTexel, uUv - uTexel)).rgb, 24.0); float l = max(c.r, max(c.g, c.b)); return c * smoothstep(0.75, 1.9, l) / (1.0 + l * 0.12); }
      void main() { gl_FragColor = vec4((tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25, 1.0); }`);
    this.down = pass({ tSrc: src(), uTexel: uniform(new THREE.Vector2()) }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
        c += texture2D(tSrc, vUv + uTexel).rgb + texture2D(tSrc, vUv - uTexel).rgb + texture2D(tSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tSrc, vUv - vec2(uTexel.x, -uTexel.y)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`);
    this.up = pass({ tSrc: src(), uTexel: uniform(new THREE.Vector2()), uGain: uniform(0.8) }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
      void main() {
        vec2 t = uTexel;
        vec3 c = texture2D(tSrc, vUv + vec2(t.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv - vec2(t.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, t.y * 2.0)).rgb + texture2D(tSrc, vUv - vec2(0.0, t.y * 2.0)).rgb;
        c += 2.0 * (texture2D(tSrc, vUv + t).rgb + texture2D(tSrc, vUv - t).rgb + texture2D(tSrc, vUv + vec2(t.x, -t.y)).rgb + texture2D(tSrc, vUv - vec2(t.x, -t.y)).rgb);
        gl_FragColor = vec4(c / 12.0 * uGain, 1.0);
      }`, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    const L = this.look;
    this.final = pass({
      tScene: uniform(this.scene.texture), tFar: uniform(this.far.texture), tGlow: uniform(this.glow[0]!.texture), tNoise: uniform(tex.noise),
      uUv: this.uv, uTexel: this.texel, uTime: time, uAspect: uniform(1), uHeat: L.heat,
      uFocus: L.focus, uSpeed: L.speed, uLines: L.lines, uInk: L.ink, uInkColor: L.inkColor, uInkCenter: L.inkCenter, uPhantom: L.phantom, uDanger: L.danger, uBeat: L.beat,
      uThreat: L.threat, uThreatColor: L.threatColor, uFlash: L.flash, uFlashColor: L.flashColor, uShock: L.shock, uMask: L.mask, uMaskR: L.maskRadius, uExposure: L.exposure,
    }, /* glsl */ `
      uniform sampler2D tScene, tFar, tGlow, tNoise;
      uniform vec2 uUv, uTexel, uFocus, uInkCenter;
      uniform float uTime, uAspect, uHeat, uSpeed, uLines, uInk, uPhantom, uDanger, uBeat, uFlash, uMaskR, uExposure;
      uniform vec3 uInkColor, uThreat, uThreatColor, uFlashColor;
      uniform vec4 uShock[${SHOCKS}], uMask[${MASK}];
      varying vec2 vUv;
      vec4 scene(vec2 uv) { return texture2D(tScene, clamp(uv, 0.001, 0.999) * uUv); }
      vec3 film(vec3 x) {
        x *= 0.82;
        float peak = max(max(x.r, x.g), max(x.b, 1e-4));
        vec3 a = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
        float m = (peak * (2.51 * peak + 0.03)) / (peak * (2.43 * peak + 0.59) + 0.14);
        vec3 hue = mix(x / peak, vec3(1.0), 0.92 * smoothstep(1.6, 9.0, peak));
        return clamp(mix(a, hue * m, 0.72), 0.0, 1.0);
      }
      float rays(vec2 d, float n, float seed) {
        float a = atan(d.y, d.x) / 6.28318 + 0.5;
        float r = texture2D(tNoise, vec2(floor(a * n) * 0.137 + seed, seed * 0.7)).a;
        float tri = 1.0 - abs(fract(a * n) * 2.0 - 1.0);
        return smoothstep(1.0 - r * 0.9, 1.0, tri + 0.1) * r * step(0.42, r);
      }
      void main() {
        vec2 uv = vUv, asp = vec2(uAspect, 1.0);
        float shockGlow = 0.0;
        for (int i = 0; i < ${SHOCKS}; i++) {
          vec4 s = uShock[i];
          if (s.w > 0.001) {
            vec2 d = (vUv - s.xy) * asp; float r = length(d), k = (r - s.z) / 0.055;
            float bump = exp(-k * k) * s.w;
            uv -= d / max(r, 1e-3) / asp * bump * 0.05; shockGlow += bump;
          }
        }
        if (uHeat > 0.001) {
          vec2 d = (vUv - uFocus) * asp;
          float m = exp(-dot(d, d) * 9.0) * uHeat;
          uv += (vec2(texture2D(tNoise, vUv * vec2(1.6, 0.9) + vec2(0.0, -uTime * 0.55)).r, texture2D(tNoise, vUv * vec2(1.3, 0.8) + vec2(0.4, -uTime * 0.7)).r) - 0.5) * m * 0.022;
        }
        vec4 s0 = scene(uv);
        #if SMOOTH > 0
        {
          vec2 px = uTexel / uUv;
          vec3 nw = scene(uv + px * vec2(-1.0, 1.0)).rgb, ne = scene(uv + px).rgb, sw = scene(uv - px).rgb, se = scene(uv + px * vec2(1.0, -1.0)).rgb;
          const vec3 k = vec3(0.3, 0.6, 0.1);
          vec4 l4 = vec4(dot(nw, k), dot(ne, k), dot(sw, k), dot(se, k)); l4 = l4 / (1.0 + l4);
          float lm = dot(s0.rgb, k); lm = lm / (1.0 + lm);
          float lo = min(lm, min(min(l4.x, l4.y), min(l4.z, l4.w))), hi = max(lm, max(max(l4.x, l4.y), max(l4.z, l4.w)));
          if (hi - lo > max(0.02, hi * 0.12)) {
            vec2 g = vec2((l4.z + l4.w) - (l4.x + l4.y), (l4.x + l4.z) - (l4.y + l4.w));
            g = clamp(g / (min(abs(g.x), abs(g.y)) + max((l4.x + l4.y + l4.z + l4.w) * 0.03, 0.008)), -5.0, 5.0) * px;
            s0.rgb = 0.5 * (scene(uv + g * 0.17).rgb + scene(uv - g * 0.17).rgb) * 0.6 + 0.5 * (scene(uv + g * 0.5).rgb + scene(uv - g * 0.5).rgb) * 0.4;
          }
        }
        #endif
        vec3 c = s0.rgb; float mask = clamp(s0.a, 0.0, 1.0);
        #if TAPS > 0
        vec2 dir = (uFocus - vUv); float rad = length(dir * asp);
        float amt = uSpeed * smoothstep(0.18, 0.95, rad) * 0.11 * (1.0 - mask * 0.75);
        if (amt > 0.0015) {
          float j = texture2D(tNoise, vUv * vec2(7.3, 3.9) + fract(uTime * 7.0)).a;
          for (int i = 1; i <= TAPS; i++) c += scene(uv + dir * amt * (float(i) - 0.5 * j) / float(TAPS)).rgb;
          c /= float(TAPS) + 1.0;
        }
        #endif
        vec4 far = texture2D(tFar, uv);
        c = mix(c, far.rgb, (1.0 - smoothstep(0.0, 0.5, mask)) * smoothstep(0.50, 0.66, vUv.y) * 0.6);
        vec3 glow = texture2D(tGlow, uv).rgb;
        c += glow * (0.42 + uFlash * 0.35);
        c *= 1.0 + shockGlow * 0.35;
        c += uFlashColor * uFlash * (0.02 + 0.42 * exp(-3.0 * length((vUv - uInkCenter) * asp)));

        float keep = 0.0;
        if (uPhantom > 0.001) {
          float d = 9.0;
          for (int i = 0; i < ${MASK}; i++) {
            vec2 a = (vUv - uMask[i].xy) * asp, b = (uMask[i].zw - uMask[i].xy) * asp;
            d = min(d, length(a - b * clamp(dot(a, b) / max(1e-6, dot(b, b)), 0.0, 1.0)));
          }
          keep = smoothstep(0.74, 0.92, mask);
          float l = dot(c, vec3(0.25, 0.65, 0.10));
          vec3 cold = mix(vec3(0.30, 0.22, 0.95), vec3(0.70, 0.62, 1.22), smoothstep(0.0, 1.2, l)) * min(l, 1.25) * 1.2 + vec3(0.012, 0.004, 0.045);
          c = mix(c, cold, uPhantom * (1.0 - keep) * 0.93);
          float halo = smoothstep(uMaskR * 2.6, uMaskR * 0.7, d) * (1.0 - keep);
          c += vec3(0.42, 0.16, 1.0) * halo * uPhantom * 0.20;
        }

        vec2 fd = (vUv - uFocus) * asp; float fr = length(fd);
        if (uLines > 0.01) {
          float seed = floor(uTime * 24.0) * 0.173;
          float ln = rays(fd, 210.0, seed) * smoothstep(0.50, 1.15, fr + 0.30 * rays(fd, 60.0, seed + 0.3));
          c = mix(c, c * 0.6 + vec3(0.95, 0.97, 1.0) * 0.85, ln * uLines * 0.5 * (1.0 - mask * 0.8));
        }

        c = film(c * uExposure);
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(c * vec3(0.90, 0.98, 1.12), c * vec3(1.05, 1.0, 0.94), smoothstep(0.05, 0.6, lum));
        c = mix(vec3(lum), c, 1.14);
        c = c * c * (3.0 - 2.0 * c) * 0.42 + c * 0.58;

        vec2 e = (vUv - 0.5) * vec2(1.0, 0.92);
        float edge = dot(e, e) * 2.0;
        c *= 1.0 - smoothstep(0.12, 0.75, edge) * 0.62;
        float fear = uDanger * (0.45 + 0.55 * uBeat);
        float veil = smoothstep(0.62 - 0.34 * fear, 0.95, edge * 1.35 + 0.10 * texture2D(tNoise, vUv * vec2(1.7, 0.8) + uTime * 0.03).r);
        c = mix(c, mix(vec3(lum) * vec3(0.55, 0.10, 0.12), vec3(0.05, 0.0, 0.008), 0.65), veil * clamp(fear * 1.15, 0.0, 0.92));
        if (uThreat.z > 0.01) {
          vec2 q = (vUv - 0.5) * 2.0;
          float side = dot(q, uThreat.xy) - (abs(uThreat.x) * 0.80 + abs(uThreat.y) * 0.74);
          float smoke = texture2D(tNoise, q * vec2(0.35, 0.3) - uThreat.xy * uTime * 0.22).r;
          float g = smoothstep(-0.30, 0.30, side + (smoke - 0.5) * 0.5);
          c = mix(c, uThreatColor * (0.7 + 0.9 * smoothstep(0.15, 0.45, side + smoke * 0.12)), g * uThreat.z * (0.55 + 0.45 * uBeat));
        }

        if (uInk > 0.5) {
          vec2 d = (vUv - uInkCenter) * asp; float r = length(d);
          float ln = rays(d, 46.0, uInk * 0.37) ;
          float burst = smoothstep(0.10, 0.12, r * (0.55 + 0.9 * ln) - 0.02);
          float streak = step(0.32, ln * smoothstep(0.10, 0.55, r) * 1.4);
          float raw = dot(s0.rgb, vec3(0.3, 0.6, 0.1));
          float tone = smoothstep(0.10, 0.16, raw), bright = smoothstep(2.4, 2.8, raw) * (1.0 - mask);
          float hero = smoothstep(0.74, 0.92, mask);
          vec3 paper = vec3(0.97, 0.95, 0.91), ink = vec3(0.012, 0.010, 0.018);
          if (uInk < 1.5) {
            vec3 bg = mix(paper, ink, streak);
            vec3 fig = mix(ink, mix(vec3(0.42, 0.41, 0.44), uInkColor, hero), tone);
            c = mix(bg, fig, step(0.4, mask));
            c = mix(c, uInkColor, bright);
          } else {
            vec3 bg = mix(ink, uInkColor, streak * 0.95);
            bg = mix(vec3(1.0), bg, burst);
            vec3 fig = mix(ink, mix(vec3(0.50, 0.49, 0.52), paper, hero), tone);
            c = mix(bg, fig, step(0.4, mask));
            c = mix(c, paper, bright);
          }
        }
        float g = texture2D(tNoise, gl_FragCoord.xy / 256.0 + vec2(fract(uTime * 13.7), fract(uTime * 9.1)), -4.0).a - 0.5;
        c += g * (0.0025 + 0.07 * c) * (1.0 - lum * 0.6);
        c = max(c, 0.0);
        gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
      }`, { defines: { TAPS: tier.radialTaps, SMOOTH: tier.samples > 0 ? 0 : 1 } });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(tri, this.final);
    this.quad.frustumCulled = false;
  }

  get width(): number {
    return Math.round(this.w * clamp(this.scale, 0.4, 1));
  }
  get height(): number {
    return Math.round(this.h * clamp(this.scale, 0.4, 1));
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.scene.setSize(w, h);
    const q = (d: number): [number, number] => [Math.max(2, Math.round(w / d)), Math.max(2, Math.round(h / d))];
    this.mirror.setSize(...q(3));
    this.far.setSize(...q(4));
    this.glow.forEach((t, i) => t.setSize(...q(4 << i)));
    this.final.uniforms.uAspect!.value = w / h;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, mirror: THREE.Camera | null): void {
    const r = this.renderer;
    const sw = this.width, sh = this.height;
    this.scene.viewport.set(0, 0, sw, sh);
    this.scene.scissor.set(0, 0, sw, sh);
    this.uv.value.set(sw / this.w, sh / this.h);
    this.texel.value.set(1 / this.w, 1 / this.h);
    if (mirror) {
      r.setRenderTarget(this.mirror);
      r.clear();
      r.render(scene, mirror);
      r.shadowMap.autoUpdate = false;
    }
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(scene, camera);
    r.shadowMap.autoUpdate = true;
    this.draw(this.farPass, this.far);
    const g = this.glow;
    this.draw(this.brightPass, g[0]!);
    for (let i = 1; i < g.length; i++) {
      this.down.uniforms.tSrc!.value = g[i - 1]!.texture;
      (this.down.uniforms.uTexel!.value as THREE.Vector2).set(1 / g[i - 1]!.width, 1 / g[i - 1]!.height);
      this.draw(this.down, g[i]!);
    }
    for (let i = g.length - 1; i > 0; i--) {
      this.up.uniforms.tSrc!.value = g[i]!.texture;
      (this.up.uniforms.uTexel!.value as THREE.Vector2).set(0.5 / g[i]!.width, 0.5 / g[i]!.height);
      this.draw(this.up, g[i - 1]!);
    }
    this.draw(this.final, null);
  }
}
