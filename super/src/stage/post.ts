import * as THREE from 'three';
import { FILM } from './tone';
import { ALPHA, clamp, type StageTextures, type Tier, uniform } from './shared';

const VERT = `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const SHOCKS = 3;
const MASK = 10;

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

/** Pixels of bare paper left round the man an ink picture is about where he lies over another. */
const RIM = 2.5;
/** The same for the line between two men of a pile. */
const SEAM = 2.6;
export class Post {
  readonly look = {
    focus: uniform(new THREE.Vector2(0.5, 0.45)),
    speed: uniform(0),
    lines: uniform(0), linesColor: uniform(new THREE.Color(1, 1, 1)),
    /** 0 off, 1 dark ink on white, 2 light ink on black, 3 the background drops away. */
    ink: uniform(0),
    /** One of LAID. */
    inkLaid: uniform(0),
    inkColor: uniform(new THREE.Color(1, 0.4, 0.06)),
    /** The colour of the one man the ink is about. */
    inkMan: uniform(new THREE.Color(1, 0.4, 0.06)),
    inkPrey: uniform(new THREE.Color(1, 0.4, 0.06)),
    inkPack: uniform(0),
    inkCenter: uniform(new THREE.Vector2(0.5, 0.5)),
    phantom: uniform(0),
    zone: uniform(0),
    /** The dark before the Zone: how far the colour has drained, how black it is, and how far the line of light has run. */
    drain: uniform(0),
    dark: uniform(0),
    line: uniform(0),
    lineAt: uniform(new THREE.Vector2(0.5, 0.6)),
    lineColor: uniform(new THREE.Color(1, 0.4, 0.06)),
    /** Everything but the raider falls into the dark. */
    still: uniform(0),
    danger: uniform(0),
    beat: uniform(0),
    heat: uniform(0),
    /** How far the background is out of focus. */
    dof: uniform(0),
    flash: uniform(0),
    flashColor: uniform(new THREE.Color(1, 0.8, 0.5)),
    shock: uniform(Array.from({ length: SHOCKS }, () => new THREE.Vector4(0.5, 0.5, 0, 0))),
    mask: uniform(Array.from({ length: MASK }, () => new THREE.Vector4())),
    maskRadius: uniform(0.05),
    exposure: uniform(1),
  };
  scale = 1;
  readonly format: { wide: boolean; samples: number };
  /** Draw calls and triangles of the last frame by pass, filled when `counting`. */
  readonly tally: Record<string, [calls: number, triangles: number]> = {};
  counting = false;
  private readonly scene: THREE.WebGLRenderTarget;
  readonly mirror: THREE.WebGLRenderTarget;
  private readonly soft: THREE.WebGLRenderTarget;
  private readonly far: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget[];
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly softPass: THREE.ShaderMaterial;
  private readonly farPass: THREE.ShaderMaterial;
  private readonly brightPass: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly final: THREE.ShaderMaterial;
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
    this.mirror = rt(0, true);
    this.soft = rt(0, false);
    this.far = rt(0, false);
    this.glow = [rt(0, false), rt(0, false), rt(0, false), rt(0, false)];
    const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...extra });
    const src = () => uniform<THREE.Texture | null>(null);
    // The figures are weighed out before the blur, so their colour does not bleed into the stands.
    this.softPass = pass({ tSrc: uniform(this.scene.texture), uUv: this.uv, uTexel: this.texel }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uUv, uTexel; varying vec2 vUv;
      vec4 tap(vec2 o) { vec4 c = texture2D(tSrc, min(vUv * uUv + o * uTexel, uUv - uTexel)); float w = 1.0 - smoothstep(${ALPHA.stands.toFixed(2)}, ${ALPHA.body.toFixed(2)}, c.a) * 0.985; return vec4(min(c.rgb, 6.0) * w, w); }
      void main() { gl_FragColor = (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25; }`);
    this.farPass = pass({ tSrc: uniform(this.soft.texture), uTexel: this.texel, uUv: this.uv, uSpread: this.spread }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uUv, uTexel; uniform float uSpread; varying vec2 vUv;
      void main() {
        vec4 s = vec4(0.0);
        for (int i = 0; i < 16; i++) {
          float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) * 0.75) * uSpread;
          s += texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel / uUv);
        }
        gl_FragColor = vec4(s.rgb / s.a, s.a / 16.0);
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
    const L = this.look;
    this.final = pass({
      tScene: uniform(this.scene.texture), tFar: uniform(this.far.texture), tGlow: uniform(this.glow[0]!.texture), tNoise: uniform(tex.noise),
      uUv: this.uv, uTexel: this.texel, uTime: time, uAspect: uniform(1), uHeat: L.heat,
      uFocus: L.focus, uSpeed: L.speed, uLines: L.lines, uLinesColor: L.linesColor, uInk: L.ink, uInkLaid: L.inkLaid, uInkColor: L.inkColor, uInkMan: L.inkMan, uInkPrey: L.inkPrey, uInkPack: L.inkPack, uInkCenter: L.inkCenter, uPhantom: L.phantom, uZone: L.zone, uDrain: L.drain, uDark: L.dark, uLine: L.line, uLineAt: L.lineAt, uLineColor: L.lineColor, uStill: L.still, uDanger: L.danger, uBeat: L.beat,
      uDof: L.dof, uFlash: L.flash, uFlashColor: L.flashColor, uShock: L.shock, uMask: L.mask, uMaskR: L.maskRadius, uExposure: L.exposure,
    }, /* glsl */ `
      uniform sampler2D tScene, tFar, tGlow, tNoise;
      uniform vec2 uUv, uTexel, uFocus, uInkCenter, uLineAt;
      uniform float uTime, uAspect, uHeat, uSpeed, uLines, uInk, uPhantom, uZone, uDrain, uDark, uLine, uStill, uDanger, uBeat, uFlash, uMaskR, uExposure, uDof;
      uniform float uInkLaid, uInkPack;
      uniform vec3 uInkPrey;
      uniform vec3 uInkColor, uInkMan, uFlashColor, uLineColor, uLinesColor;
      uniform vec4 uShock[${SHOCKS}], uMask[${MASK}];
      varying vec2 vUv;
      vec4 scene(vec2 uv) { return texture2D(tScene, clamp(uv, 0.001, 0.999) * uUv); }
      ${FILM}
      float rays(vec2 d, float n, float seed) {
        float a = atan(d.y, d.x) / 6.28318 + 0.5;
        float r = texture2D(tNoise, vec2(floor(a * n) * 0.137 + seed, seed * 0.7)).a;
        float tri = 1.0 - abs(fract(a * n) * 2.0 - 1.0);
        return smoothstep(1.0 - r * 0.9, 1.0, tri + 0.1) * r * step(0.42, r);
      }
      float lanes(float across, float along, float seed) {
        float k = across * 22.0, r = texture2D(tNoise, vec2(floor(k) * 0.137 + seed, seed * 0.7)).a;
        float tri = 1.0 - abs(fract(k) * 2.0 - 1.0);
        return smoothstep(1.0 - r * 0.9 * clamp(abs(along) * 2.2 - r * 0.5, 0.0, 1.0), 1.0, tri + 0.04) * r * step(0.38, r);
      }
      // The lines of an ink frame, and how far a point is from its bare middle.
      vec2 laid(vec2 d, float n, float seed) {
        if (uInkLaid < 0.5) return vec2(rays(d, n, seed), length(d));
        if (uInkLaid > 1.5 && uInkLaid < 2.5) return vec2(d.y > -0.06 ? lanes(d.x, d.y, seed) : rays(d * vec2(1.0, 2.6), n, seed), length((d + vec2(0.0, 0.03)) * vec2(0.42, 0.95)));
        vec2 way = uInkLaid < 1.5 ? vec2(0.84, 0.54) : vec2(1.0, 0.0), t = vec2(dot(d, way), dot(d, vec2(-way.y, way.x)));
        float torn = texture2D(tNoise, vec2(floor(t.y * 44.0) * 0.137 + seed, seed * 0.7)).a;
        return vec2(lanes(t.y, t.x, seed), length(t * vec2(0.95 - 0.7 * torn, 1.35)));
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
        float fig = smoothstep(${(ALPHA.stands + 0.06).toFixed(2)}, ${(ALPHA.body - 0.08).toFixed(2)}, mask);
        #if TAPS > 0
        if (uSpeed > 0.01 && fig < 0.5) {
          vec2 dir = uFocus - vUv;
          float amt = uSpeed * smoothstep(0.30, 1.0, length(dir * asp)) * 0.06;
          if (amt > 0.002) {
            float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 1.0;
            for (int i = 1; i <= TAPS; i++) {
              vec4 q = scene(uv + dir * amt * (float(i) - j) / float(TAPS));
              float w = step(q.a, ${((ALPHA.stands + ALPHA.body) / 2).toFixed(2)});
              c += min(q.rgb, vec3(1.2)) * w; sum += w;
            }
            c /= sum;
          }
        }
        #endif
        c = mix(c, texture2D(tFar, uv).rgb, (1.0 - fig) * smoothstep(0.02, ${ALPHA.stands.toFixed(2)}, mask) * uDof);
        c += texture2D(tGlow, uv).rgb * (0.42 + uFlash * 0.25) * (1.0 - 0.62 * fig);
        c *= 1.0 + shockGlow * 0.30 * (1.0 - fig);
        if (uFlash > 0.01) c += uFlashColor * uFlash * (0.02 + 0.40 * exp(-3.6 * length((vUv - uInkCenter) * asp))) * (1.0 - 0.85 * fig);

        float keep = 0.0;
        if (uPhantom > 0.001) {
          float d = 9.0;
          for (int i = 0; i < ${MASK}; i++) {
            vec2 a = (vUv - uMask[i].xy) * asp, b = (uMask[i].zw - uMask[i].xy) * asp;
            d = min(d, length(a - b * clamp(dot(a, b) / max(1e-6, dot(b, b)), 0.0, 1.0)));
          }
          keep = max(smoothstep(0.74, 0.92, mask), fig * 0.35);
          float l = dot(c, vec3(0.25, 0.65, 0.10));
          vec3 cold = mix(vec3(0.30, 0.22, 0.95), vec3(0.70, 0.62, 1.22), smoothstep(0.0, 1.2, l)) * min(l, 1.25) * 1.2 + vec3(0.012, 0.004, 0.045);
          float paint = smoothstep(0.55, 1.1, l) * (1.0 - fig);
          cold *= mix(1.0, 0.5 + 0.8 * paint + 0.55 * fig, uZone);
          // In the Zone the men stay in full light and the hall goes black, all but the lines and the lamps.
          vec3 hall = mix(vec3(0.045, 0.055, 0.11) * min(l, 1.6), c * 0.9, paint);
          cold = mix(cold, mix(hall, c * 0.92, fig), uZone);
          c = mix(c, cold, uPhantom * (1.0 - keep) * mix(mix(0.5, 0.15, fig), 1.0, uZone));
          float halo = smoothstep(uMaskR * 2.6, uMaskR * 0.7, d) * (1.0 - keep);
          c += vec3(0.42, 0.16, 1.0) * halo * uPhantom * mix(0.20, 0.05, uZone);
        }

        if (uStill > 0.001) {
          float own = smoothstep(0.74, 0.92, mask), l = dot(c, vec3(0.25, 0.65, 0.10));
          vec3 dark = mix(mix(vec3(l), c, 0.92), c, fig) * mix(mix(0.46, 0.14, smoothstep(0.02, ${ALPHA.stands.toFixed(2)}, mask)), 0.9, fig);
          dark = mix(dark, c, smoothstep(0.9, 2.0, l) * (1.0 - fig));
          c = mix(c, dark, uStill * (1.0 - own) * (1.0 - uPhantom));
        }

        vec2 fd = (vUv - uFocus) * asp; float fr = length(fd);
        if (uLines > 0.01) {
          float seed = floor(uTime * 15.0) * 0.173, turn = (atan(fd.y, fd.x) / 6.28318 + 0.5) * 72.0;
          vec4 pick = texture2D(tNoise, vec2(floor(turn) * 0.137 + seed, seed * 0.7));
          float from = 0.55 + 0.5 * pick.r, crowd = step(0.5, texture2D(tNoise, vec2(floor(turn / 6.0) * 0.311 + seed, 0.37)).a);
          float wedge = min(fr - from, 0.4) * (0.25 + 0.7 * pick.a) * (0.35 + 0.65 * crowd) - abs(fract(turn) * 2.0 - 1.0), fine = fwidth(turn) * 2.0 + 0.02;
          c = mix(c, uLinesColor, smoothstep(0.0, fine, wedge) * smoothstep(0.5, 0.95, fr) * min(0.45, uLines) * (1.0 - smoothstep(0.1, 0.5, abs(uFocus.x - 0.5)) * 0.6) * (1.0 - fig));
        }

        c = film(c * uExposure);
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(c * vec3(0.90, 0.94, 1.22), c * vec3(1.06, 1.0, 0.94), smoothstep(0.03, 0.5, lum));
        c = mix(vec3(lum), c, 1.26);
        c = c * c * (3.0 - 2.0 * c) * 0.42 + c * 0.58;

        vec2 e = (vUv - 0.5) * vec2(1.0, 0.92);
        float edge = dot(e, e) * 2.0;
        c *= 1.0 - smoothstep(0.12, 0.75, edge) * 0.62;
        if (uDanger > 0.02) {
          float r = length((vUv - mix(vec2(0.5), uFocus, 0.35)) * vec2(1.0, 0.86)) * 2.0;
          float open = 1.42 - 0.62 * uDanger - 0.07 * uBeat * uDanger;
          float shut = smoothstep(open - 0.42, open + 0.34, r + 0.05 * (texture2D(tNoise, vUv * vec2(1.7, 0.8) + uTime * 0.02).r - 0.5));
          c = mix(c, vec3(lum * 0.10) * vec3(0.8, 0.85, 1.1), shut * smoothstep(0.02, 0.5, uDanger) * 0.92);
        }
        if (uInk > 2.5) {
          vec2 d = (vUv - uInkCenter) * asp; float r = length(d);
          float ln = smoothstep(0.42, 1.0, laid(d, 96.0, 0.61).x * smoothstep(0.30, 0.95, r) * 1.4);
          vec3 dark = c * 0.20 + mix(uInkColor, vec3(1.0), 0.15 * ln * ln) * ln * 0.6;
          float burns = smoothstep(0.35, 0.65, max(c.r, c.b)) * (1.0 - smoothstep(0.02, 0.10, mask));
          c = mix(dark, clamp(c * 1.12 + 0.015, 0.0, 1.0), max(fig, burns));
        } else if (uInk > 0.5) {
          vec2 d = (vUv - uInkCenter) * asp; float r = length(d);
          vec2 lay = laid(d, 46.0, uInk * 0.37);
          float ln = lay.x, bare = lay.y;
          float streak = step(0.32, ln * smoothstep(0.10, 0.55, r) * 1.4);
          float raw = dot(s0.rgb, vec3(0.3, 0.6, 0.1));
          float tone = smoothstep(0.10, 0.16, raw), bright = smoothstep(2.4, 2.8, raw) * (1.0 - fig);
          float hero = smoothstep(0.74, 0.92, mask), heap = step(1.5, uInkLaid) * step(uInkLaid, 2.5);
          float prey = 0.0;
          if (hero < 0.5) for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708, at = scene(uv + vec2(cos(a), sin(a)) * 1.5 * uTexel / uUv).a; prey += 0.34 * step(${ALPHA.prey.toFixed(2)} - 0.03, at) * step(at, ${ALPHA.prey.toFixed(2)} + 0.03); }
          prey = step(0.99, prey) * step(${ALPHA.prey.toFixed(2)} - 0.03, mask);
          tone = mix(tone, mix(mix(tone * 0.22, tone, prey), mix(step(1.5, uInk) * 0.16, 0.72 + 0.28 * tone, smoothstep(0.055, 0.075, raw)), hero), heap);
          vec3 paper = vec3(0.97, 0.95, 0.91), ink = vec3(0.012, 0.010, 0.018);
          float shade = fract(floor((1.0 - mask) * 100.0 + 0.5) * 0.382) * uInkPack * hero;
          vec3 packed = uInkMan * vec3(1.0, mix(1.0, uInkMan.r > uInkMan.b ? 1.55 : 0.5, shade), 1.0);
          float rim = 0.0;
          if (uInk < 2.5 && fig > 0.5 && hero < 0.5) for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; rim = max(rim, step(0.83, scene(uv + vec2(cos(a), sin(a)) * ${RIM.toFixed(1)} * (1.0 - 0.5 * heap) * uTexel / uUv).a)); }
          float seam = 0.0;
          if (hero > 0.5) for (int i = 0; i < 8; i++) { vec2 to = vec2(cos(float(i) * 0.7854), sin(float(i) * 0.7854)) * ${SEAM.toFixed(1)} * uTexel / uUv; float by = scene(uv + to).a, on = scene(uv + to * 2.0).a; seam = max(seam, step(0.93, min(by, on)) * step(0.006, mask - max(by, on))); }
          if (uInk < 1.5) {
            vec3 bg = mix(paper, ink, streak);
            vec3 man = mix(mix(vec3(0.40, 0.39, 0.42), ink, max(hero, prey)), mix(mix(vec3(0.74, 0.73, 0.75), uInkPrey, prey), packed, hero), tone);
            c = mix(bg, man, step(0.5, fig) * (1.0 - rim));
            c = mix(c, paper, rim);
            c = mix(c, uInkColor, bright);
          } else {
            vec3 bg = mix(ink, uInkColor, step(0.44, ln * smoothstep(0.10, 0.55, r) * 1.4) * 0.95);
            float a = atan(d.y, d.x) * 5.09, tooth = abs(fract(a) - 0.5) * 2.0, spike = fract(sin(floor(a) * 12.9898) * 43758.5453);
            bg = mix(paper, bg, step(0.13 + 0.07 * tooth * tooth * (0.4 + spike), bare) * step(0.10, bare * (0.55 + 0.9 * ln)));
            vec3 man = mix(mix(vec3(0.045, 0.042, 0.06), ink, hero), mix(mix(vec3(0.20, 0.195, 0.23), uInkPrey, prey), mix(packed, paper, 0.12), hero), tone);
            c = mix(bg, man, step(0.5, fig));
            c = mix(c, paper, bright);
          }
          c = mix(c, ink, seam);
        }
        if (uDrain + uDark > 0.001) {
          float own = smoothstep(0.74, 0.92, mask);
          c = mix(c, vec3(lum) * mix(0.16, 0.85, own), uDrain) * (1.0 - uDark);
          float run = (vUv.x - uLineAt.x) * uAspect, far = abs(run) / max(1e-3, uLine * uAspect);
          float wave = (texture2D(tNoise, vec2(vUv.x * 0.55, 0.37)).r - 0.5) * 0.035 * smoothstep(0.0, 0.25, abs(run));
          float off = abs(vUv.y - uLineAt.y - wave), thin = mix(0.0045, 0.0008, clamp(far, 0.0, 1.0)), on = step(0.001, uLine) * smoothstep(1.0, 0.75, far);
          c += (vec3(1.0, 0.96, 0.9) * smoothstep(thin, 0.0, off) + uLineColor * (0.9 * exp(-off / (thin * 3.0)) + 0.10 * exp(-off * 26.0) * exp(-abs(run) * 2.5))) * on;
        }
        float g = texture2D(tNoise, gl_FragCoord.xy / 256.0 + vec2(fract(uTime * 13.7), fract(uTime * 9.1)), -4.0).a - 0.5;
        c += g * (0.0025 + 0.07 * c) * (1.0 - lum * 0.6);
        c = max(c, 0.0);
        gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
      }`, { defines: { TAPS: tier.blurTaps, SMOOTH: samples > 0 ? 0 : 1 } });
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
    this.soft.setSize(...q(4));
    this.far.setSize(...q(4));
    this.glow.forEach((t, i) => t.setSize(...q(4 << i)));
    this.final.uniforms.uAspect!.value = w / h;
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

  render(scene: THREE.Scene, camera: THREE.Camera, mirror: THREE.Camera | null, shadows: boolean): void {
    const r = this.renderer;
    const sw = this.width, sh = this.height;
    this.scene.viewport.set(0, 0, sw, sh);
    this.scene.scissor.set(0, 0, sw, sh);
    this.uv.value.set(sw / this.w, sh / this.h);
    this.texel.value.set(1 / this.w, 1 / this.h);
    this.spread.value = (1.1 + 2.6 * Math.max(0, this.look.dof.value - 0.5)) * (sh / 683);
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = false;
    if (mirror) {
      r.setRenderTarget(this.mirror);
      r.clear();
      this.count('mirror', () => r.render(scene, mirror));
    }
    // The mirror sees only some bodies, so the shadow map waits for the main view.
    r.shadowMap.needsUpdate = shadows;
    r.setRenderTarget(this.scene);
    r.clear();
    this.count('scene', () => r.render(scene, camera));
    this.count('post', () => this.finish());
  }

  private finish(): void {
    this.draw(this.softPass, this.soft);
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
