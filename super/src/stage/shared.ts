import * as THREE from 'three';
import type { Quality, Side } from '../contract';

export const TEAM = [
  { deep: new THREE.Color(0.9, 0.09, 0.008), main: new THREE.Color(1.0, 0.31, 0.03), hot: new THREE.Color(1.0, 0.66, 0.2) },
  { deep: new THREE.Color(0.01, 0.2, 1.0), main: new THREE.Color(0.07, 0.68, 1.0), hot: new THREE.Color(0.6, 0.97, 1.0) },
] as const;
export const PHANTOM = { deep: new THREE.Color(0.2, 0.03, 0.85), main: new THREE.Color(0.52, 0.2, 1.0), hot: new THREE.Color(0.86, 0.72, 1.0) } as const;
export type Ramp = { readonly deep: THREE.Color; readonly main: THREE.Color; readonly hot: THREE.Color };
export const ramp = (side: Side): Ramp => TEAM[side];

export interface Tier {
  dpr: number;
  minScale: number;
  samples: number;
  shadow: number;
  /** Share of the seats that are filled. */
  crowd: number;
  particles: number;
  ghosts: number;
  blurTaps: number;
  mirror: boolean;
  /** Bodies reflected in the mat, nearest first. */
  reflected: number;
  /** Longest side of the effects and signs pictures. */
  fx: number;
  signs: number;
  surface: number;
  anisotropy: number;
}

export const TIERS: Record<Quality, Tier> = {
  low: { dpr: 1.5, minScale: 0.65, samples: 0, shadow: 768, crowd: 0.7, particles: 420, ghosts: 3, blurTaps: 3, mirror: false, reflected: 0, fx: 1024, signs: 1024, surface: 256, anisotropy: 2 },
  medium: { dpr: 1.75, minScale: 0.6, samples: 2, shadow: 1024, crowd: 0.9, particles: 700, ghosts: 5, blurTaps: 4, mirror: true, reflected: 4, fx: 1024, signs: 2048, surface: 512, anisotropy: 4 },
  high: { dpr: 2.25, minScale: 0.55, samples: 4, shadow: 2048, crowd: 1, particles: 1200, ghosts: 7, blurTaps: 6, mirror: true, reflected: 8, fx: 2048, signs: 2048, surface: 512, anisotropy: 8 },
};

/** What the scene's alpha channel says about a pixel: how far the lens may blur it, or whose body it is. */
export const ALPHA = { floor: 0, boards: 0.15, stands: 0.3, body: 0.6, prey: 0.68, raider: 1 } as const;

export const uniform = <T>(value: T): THREE.IUniform<T> => ({ value });

export const WAVES = 4;

export function makeShared() {
  return {
    /** Real seconds. */
    time: uniform(0),
    /** Dilated seconds, frozen with the world. */
    worldTime: uniform(0),
    /** 1 on contact, gone in about 0.12 s. */
    hitFlash: uniform(0),
    hitColor: uniform(new THREE.Color(1, 0.9, 0.7)),
    hitPoint: uniform(new THREE.Vector3()),
    /** 1 during the ink impact frames. */
    impact: uniform(0),
    phantom: uniform(0),
    danger: uniform(0),
    excitement: uniform(0.25),
    /** 0 while a raid is live and the players own the light, 1 once the arena may light up again. */
    show: uniform(1),
    /** 1 while a defender can reach the raider: the boards drop their words for plain slashes. */
    wordless: uniform(0),
    /** Direction towards the key light. */
    keyLight: uniform(new THREE.Vector3(-0.42, 1, 0.5).normalize()),
    keyColor: uniform(new THREE.Color(1, 0.94, 0.86)),
    /** Charge or aura light carried by the raider. */
    energy: uniform(0),
    energyColor: uniform(new THREE.Color(1, 0.4, 0.06)),
    energyPoint: uniform(new THREE.Vector3()),
    /** The follow spot on the raider: where it lands on the mat, and how bright it is. */
    spot: uniform(new THREE.Vector3()),
    spotColor: uniform(new THREE.Color(1, 0.9, 0.75)),
    /** Rings of light running out through the seams of the mat: x, z, radius and strength. */
    waves: uniform(Array.from({ length: WAVES }, () => new THREE.Vector4())),
    waveColors: uniform(Array.from({ length: WAVES }, () => new THREE.Color())),
  };
}
export type Shared = ReturnType<typeof makeShared>;

export interface StageTextures {
  crowd: THREE.Texture;
  fx: THREE.Texture;
  mat: THREE.Texture;
  noise: THREE.Texture;
  signs: THREE.Texture;
  /** Scanned concrete, plastic, metal and rubber. */
  surface: THREE.Texture;
  wear: THREE.Texture;
}
export const TEXTURE_FILES = ['crowd', 'fx', 'mat', 'noise', 'signs', 'surface', 'wear'] as const satisfies readonly (keyof StageTextures)[];

/** Colour blends as premultiplied; destination alpha is left alone because the post pass reads it as the athlete mask. */
export const OVERLAY = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendEquationAlpha: THREE.AddEquation,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
} as const;

export function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export const damp = (from: number, to: number, rate: number, dt: number): number => to + (from - to) * Math.exp(-rate * dt);
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
