import * as THREE from 'three';
import { ALPHA, clamp, type StageTextures, type Tier, uniform } from './shared';

const VERT = `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Half-float colour is optional on phones and its antialiased form fails on some, so each is tried on a real framebuffer before it is used. */
export function pickFormat(gl: WebGL2RenderingContext, samples: number): { wide: boolean; samples: number } {
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  const works = (format: number, count: number): boolean => {
    if (count > 0 && Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null ?? [])) < count) return false;
    const from = gl.createFramebuffer(), to = gl.createFramebuffer(), buffer = gl.createRenderbuffer(), texture = gl.createTexture();
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, 4, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    let good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (good && count > 0) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, count, format, 4, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, from);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer);
      good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (good) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
        gl.blitFramebuffer(0, 0, 4, 4, 0, 0, 4, 4, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        good = gl.getError() === gl.NO_ERROR;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteFramebuffer(from); gl.deleteFramebuffer(to); gl.deleteRenderbuffer(buffer); gl.deleteTexture(texture);
    return good;
  };
  for (const [wide, format] of [[true, gl.RGBA16F], [false, gl.SRGB8_ALPHA8]] as const)
    for (const count of samples > 0 ? [samples, 0] : [0]) if (works(format, count)) return { wide, samples: count };
  return { wide: false, samples: 0 };
}

export class Post {
  readonly look = {
    /** How far the background is out of focus. Above 0 the picture takes the longer road through blur and glow. */
    focus: uniform(0),
    /** Lets the hall sink a little behind the bodies, without touching its colours. */
    hush: uniform(0),
    exposure: uniform(1),
  };
  scale = 1;
  readonly format: { wide: boolean; samples: number };
  /** Draw calls and triangles of the last frame by pass, filled when `counting`. */
  readonly tally: Record<string, [calls: number, triangles: number]> = {};
  counting = false;
  private readonly scene: THREE.WebGLRenderTarget;
  private readonly far: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[];
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly farPass: THREE.ShaderMaterial;
  private readonly brightPass: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly play: THREE.ShaderMaterial;
  private readonly portrait: THREE.ShaderMaterial;
  private readonly spread = uniform(1.25);
  private readonly uv = uniform(new THREE.Vector2(1, 1));
  private readonly texel = uniform(new THREE.Vector2());
  private w = 1;
  private h = 1;

  constructor(private readonly renderer: THREE.WebGLRenderer, tex: StageTextures, tier: Tier, time: THREE.IUniform<number>) {
    this.format = pickFormat(renderer.getContext() as WebGL2RenderingContext, tier.samples);
    renderer.resetState();
    const { wide, samples } = this.format;
    const rt = (samples: number, depth: boolean) => new THREE.WebGLRenderTarget(4, 4, {
      type: wide ? THREE.HalfFloatType : THREE.UnsignedByteType, colorSpace: wide ? THREE.NoColorSpace : THREE.SRGBColorSpace,
      samples, depthBuffer: depth, resolveDepthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.scene = rt(samples, true);
    this.far = rt(0, false);
    this.glow = [rt(0, false), rt(0, false), rt(0, false)];
    const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...extra });
    const src = () => uniform<THREE.Texture | null>(null);
    this.farPass = pass({ tSrc: uniform(this.scene.texture), uUv: this.uv, uTexel: this.texel, uSpread: this.spread }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uUv, uTexel; uniform float uSpread; varying vec2 vUv;
      void main() {
        vec4 s = vec4(0.0);
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996, r = sqrt(float(i) + 0.5) * uSpread;
          vec4 c = texture2D(tSrc, min(vUv * uUv + vec2(cos(a), sin(a)) * r * uTexel, uUv - uTexel));
          float w = 1.0 - smoothstep(${ALPHA.stands.toFixed(2)}, ${ALPHA.body.toFixed(2)}, c.a) * 0.985;
          s += vec4(min(c.rgb, 0.5) * w, w);
        }
        gl_FragColor = vec4(s.rgb / s.a, s.a / 12.0);
      }`);
    this.brightPass = pass({ tSrc: uniform(this.scene.texture), uUv: this.uv, uTexel: this.texel }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uUv, uTexel; varying vec2 vUv;
      vec3 tap(vec2 o) { vec3 c = min(texture2D(tSrc, min(vUv * uUv + o * uTexel, uUv - uTexel)).rgb, 24.0); float l = max(c.r, max(c.g, c.b)); return c * smoothstep(${wide ? '0.75, 1.9' : '0.55, 0.98'}, l) / (1.0 + l * 0.12); }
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
    const uniforms = {
      tScene: uniform(this.scene.texture), tFar: uniform(this.far.texture), tGlow: uniform(this.glow[0]!.texture), tNoise: uniform(tex.noise),
      uUv: this.uv, uTexel: this.texel, uTime: time, uFocus: this.look.focus, uHush: this.look.hush, uExposure: this.look.exposure,
    };
    const last = (staged: number) => pass(uniforms, /* glsl */ `
      uniform sampler2D tScene, tFar, tGlow, tNoise;
      uniform vec2 uUv, uTexel;
      uniform float uTime, uFocus, uHush, uExposure;
      varying vec2 vUv;
      vec4 scene(vec2 uv) { return texture2D(tScene, clamp(uv, 0.001, 0.999) * uUv); }
      vec3 film(vec3 x) {
        float peak = max(max(x.r, x.g), max(x.b, 1e-4));
        vec3 a = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
        float m = (peak * (2.51 * peak + 0.03)) / (peak * (2.43 * peak + 0.59) + 0.14);
        vec3 hue = mix(x / peak, vec3(1.0), 0.92 * smoothstep(1.6, 9.0, peak));
        return clamp(mix(a, hue * m, 0.5), 0.0, 1.0);
      }
      void main() {
        vec4 s0 = scene(vUv);
        #if SMOOTH > 0
        {
          vec2 px = uTexel / uUv;
          vec3 nw = scene(vUv + px * vec2(-1.0, 1.0)).rgb, ne = scene(vUv + px).rgb, sw = scene(vUv - px).rgb, se = scene(vUv + px * vec2(1.0, -1.0)).rgb;
          const vec3 k = vec3(0.3, 0.6, 0.1);
          vec4 l4 = vec4(dot(nw, k), dot(ne, k), dot(sw, k), dot(se, k)); l4 = l4 / (1.0 + l4);
          float lm = dot(s0.rgb, k); lm = lm / (1.0 + lm);
          float lo = min(lm, min(min(l4.x, l4.y), min(l4.z, l4.w))), hi = max(lm, max(max(l4.x, l4.y), max(l4.z, l4.w)));
          if (hi - lo > max(0.02, hi * 0.12)) {
            vec2 g = vec2((l4.z + l4.w) - (l4.x + l4.y), (l4.x + l4.z) - (l4.y + l4.w));
            g = clamp(g / (min(abs(g.x), abs(g.y)) + max((l4.x + l4.y + l4.z + l4.w) * 0.03, 0.008)), -5.0, 5.0) * px;
            s0.rgb = 0.5 * (scene(vUv + g * 0.17).rgb + scene(vUv - g * 0.17).rgb) * 0.6 + 0.5 * (scene(vUv + g * 0.5).rgb + scene(vUv - g * 0.5).rgb) * 0.4;
          }
        }
        #endif
        float mask = clamp(s0.a, 0.0, 1.0), figure = smoothstep(${(ALPHA.stands + 0.06).toFixed(2)}, ${(ALPHA.body - 0.08).toFixed(2)}, mask);
        vec3 c = s0.rgb;
        #if STAGED > 0
        c = mix(c, texture2D(tFar, vUv).rgb, (1.0 - figure) * smoothstep(0.02, ${ALPHA.stands.toFixed(2)}, mask) * uFocus);
        c += texture2D(tGlow, vUv).rgb * 0.22 * uFocus * (1.0 - 0.6 * figure);
        #endif
        c *= 1.0 - 0.34 * uHush * (1.0 - figure);
        c = film(c * uExposure);
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = max(mix(vec3(lum), c, 1.06), 0.0);
        vec2 e = (vUv - 0.5) * vec2(1.0, 0.92);
        c *= 1.0 - smoothstep(0.2, 0.9, dot(e, e) * 2.0) * 0.28;
        c += (texture2D(tNoise, gl_FragCoord.xy / 256.0 + vec2(fract(uTime * 13.7), fract(uTime * 9.1)), -4.0).a - 0.5) * (0.004 + 0.016 * c);
        c = max(c, 0.0);
        gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
      }`, { defines: { SMOOTH: samples > 0 ? 0 : 1, STAGED: staged } });
    this.play = last(0);
    this.portrait = last(1);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(tri, this.play);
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
    this.far.setSize(...q(4));
    this.glow.forEach((t, i) => t.setSize(...q(4 << i)));
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.cam);
  }

  private count(name: string, run: () => void): void {
    if (!this.counting) { run(); return; }
    const i = this.renderer.info.render, calls = i.calls, triangles = i.triangles;
    run();
    this.tally[name] = [i.calls - calls, i.triangles - triangles];
  }

  render(scene: THREE.Scene, camera: THREE.Camera, shadows: boolean): void {
    const r = this.renderer;
    const sw = this.width, sh = this.height;
    this.scene.viewport.set(0, 0, sw, sh);
    this.scene.scissor.set(0, 0, sw, sh);
    this.uv.value.set(sw / this.w, sh / this.h);
    this.texel.value.set(1 / this.w, 1 / this.h);
    this.spread.value = (1.1 + 1.6 * this.look.focus.value) * (sh / 683);
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = shadows;
    r.setRenderTarget(this.scene);
    r.clear();
    this.count('scene', () => r.render(scene, camera));
    this.count('post', () => this.finish());
  }

  private finish(): void {
    if (this.look.focus.value <= 0.01) {
      this.draw(this.play, null);
      return;
    }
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
    this.draw(this.portrait, null);
  }
}
