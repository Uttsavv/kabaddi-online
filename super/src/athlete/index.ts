import * as THREE from 'three';
import type { PlayerView, Pose, Side, Skeleton } from '../contract.ts';
import { Life } from './life.ts';
import type { AthleteKit, Build } from './kit.ts';
import { solvePalette, HEAD } from './palette.ts';
import { athleteDepthMaterial, athleteMaterial, athleteUniforms } from './shader.ts';
import type { AthleteUniforms } from './shader.ts';

export { loadAthletes } from './kit.ts';
export type { AthleteKit } from './kit.ts';
export { athleteGlobals } from './shader.ts';

export interface AthleteSpec {
  build: number;
  team: Side;
  number: number;
  name: string;
}

const LABEL = { width: 768, height: 512 };

/** Name over number for the back on the left two thirds, chest number on the right: red is the print, green its outline. */
function drawLabel(kit: AthleteKit, spec: AthleteSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = LABEL.width;
  canvas.height = LABEL.height;
  const g = canvas.getContext('2d')!;
  const { chars, advance, columns, cell: [cw, ch] } = kit.manifest.glyphs;
  const tinted = document.createElement('canvas');
  tinted.width = kit.glyphs.width;
  tinted.height = kit.glyphs.height;
  const t = tinted.getContext('2d', { willReadFrequently: true })!;
  t.drawImage(kit.glyphs, 0, 0);
  const px = t.getImageData(0, 0, tinted.width, tinted.height);
  const sheet = (r: number, gr: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = tinted.width;
    c.height = tinted.height;
    const out = new ImageData(tinted.width, tinted.height);
    for (let i = 0; i < px.data.length; i += 4) {
      out.data[i] = r;
      out.data[i + 1] = gr;
      out.data[i + 3] = px.data[i];
    }
    c.getContext('2d')!.putImageData(out, 0, 0);
    return c;
  };
  const line = (text: string, cx: number, base: number, size: number, most: number, stroke: number): void => {
    const list = [...text.toUpperCase()].map((c) => Math.max(0, chars.indexOf(c)));
    const space = 0.04;
    const total = list.reduce((s, i) => s + advance[i] + space, -space);
    const h = size, w = Math.min((size * cw) / ch, most / total);
    for (const pass of stroke > 0 ? [0, 1] : [1]) {
      let x = cx - (total * w) / 2;
      for (const i of list) {
        const sx = (i % columns) * cw, sy = Math.floor(i / columns) * ch, dx = x + (advance[i] * w) / 2 - w / 2, dy = base - h * 0.88;
        if (pass === 1) g.drawImage(print, sx, sy, cw, ch, dx, dy, w, h);
        else for (let a = 0; a < 16; a++) g.drawImage(outline, sx, sy, cw, ch, dx + Math.cos(a * 0.3927) * stroke, dy + Math.sin(a * 0.3927) * stroke, w, h);
        x += (advance[i] + space) * w;
      }
    }
  };
  const print = sheet(255, 0), outline = sheet(0, 255);
  g.fillStyle = '#000';
  g.fillRect(0, 0, LABEL.width, LABEL.height);
  line(spec.name, 256, 112, 96, 380, 0);
  line(String(spec.number), 256, 440, 400, 400, 13);
  line(String(spec.number), 640, 400, 380, 200, 13);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const RANGE = { low: [0, 3.2], medium: [3, 5], high: [5, 7.5] } as const;

export class Athlete {
  readonly object: THREE.Mesh;
  readonly skeleton: Skeleton;
  readonly uniforms: AthleteUniforms;
  readonly life: Life;
  private readonly build: Build;
  private readonly label: THREE.CanvasTexture;
  private readonly reach: readonly [number, number];
  private level = -1;

  constructor(kit: AthleteKit, spec: AthleteSpec) {
    this.build = kit.builds[spec.build % kit.builds.length];
    const { info } = this.build;
    this.skeleton = { rest: this.build.rest, height: info.height };
    this.label = drawLabel(kit, spec);
    this.uniforms = athleteUniforms(kit.color, kit.surface, this.label, spec.build % kit.builds.length, spec.team, info.tint, info.hair, info.label);
    this.object = new THREE.Mesh(this.build.lods[1].geometry, athleteMaterial(this.uniforms, kit.quality !== 'low'));
    this.object.customDepthMaterial = athleteDepthMaterial(this.uniforms);
    this.object.name = spec.name;
    this.object.castShadow = this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.life = new Life(spec.number * 131 + spec.build * 17 + spec.team * 7 + 1, info.lids);
    this.uniforms.uLife.value.w = spec.number * 0.37;
    this.uniforms.uFace.value = this.life.face;
    this.uniforms.uGaze.value = this.life.gaze;
    this.uniforms.uHairSway.value = this.life.hair.at;
    this.uniforms.uHemSway.value = this.life.hem.at;
    this.uniforms.uTailSway.value = this.life.tail;
    this.reach = RANGE[kit.quality];
    this.detail(1);
  }

  /** Turns the eyes to a world point, or back to where the act is aimed when null. */
  lookAt(point: Readonly<THREE.Vector3> | null): void {
    this.life.gazing = point !== null;
    if (point) this.life.target.copy(point);
  }

  /** `dt` is the time that passed for this athlete, so slow motion slows cloth and blinking too. */
  apply(pose: Pose, view: PlayerView, dt: number, camera: THREE.Camera): void {
    const u = this.uniforms, l = this.life;
    solvePalette(pose, this.build.rest, u.uBones.value);
    l.step(pose, view, dt);
    u.uLife.value.x = l.speed;
    u.uLife.value.y = l.clock;
    u.uLife.value.z = l.sweat;
    const pulse = 0.5 + 0.5 * Math.sin(l.clock * 12);
    u.uEnergy.value.set(view.aura, view.awake ? 0.82 + 0.18 * pulse : 0, view.act === 'charge' ? view.charge : 0, pulse);
    const e = camera.matrixWorld.elements, w = pose.world, h = HEAD * 3;
    const away = Math.hypot(e[12] - w[h], e[13] - w[h + 1], e[14] - w[h + 2]) * (camera instanceof THREE.PerspectiveCamera ? Math.tan((camera.fov * Math.PI) / 360) / 0.45 : 1);
    const near = (view.raider ? this.reach[1] : this.reach[0]) * (this.level === 0 ? 1.12 : 1);
    this.detail(away < near ? 0 : 1);
  }

  private detail(level: 0 | 1): void {
    if (level === this.level) return;
    this.level = level;
    const lod = this.build.lods[level];
    this.object.geometry = lod.geometry;
    this.uniforms.uMorphs.value = lod.morphs;
    this.uniforms.uMorphCount.value = lod.morphCount;
  }

  dispose(): void {
    (this.object.material as THREE.Material).dispose();
    this.object.customDepthMaterial?.dispose();
    this.label.dispose();
  }
}
