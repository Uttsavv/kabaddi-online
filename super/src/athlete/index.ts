import * as THREE from 'three';
import type { PlayerView, Pose, Side, Skeleton, Temper } from '../contract.ts';
import { Life } from './life.ts';
import type { AthleteKit, Build } from './kit.ts';
import { solvePalette, HEAD, JOINTS } from './palette.ts';
import type { Muscles } from './palette.ts';
import { athleteDepthMaterial, athleteMaterial, athleteUniforms } from './shader.ts';
import type { AthleteUniforms } from './shader.ts';
import { Steam } from './steam.ts';

export { loadAthletes } from './kit.ts';
export type { AthleteKit } from './kit.ts';
export { athleteGlobals, athleteMaterial } from './shader.ts';

export interface AthleteSpec {
  /** Whose face and body, by place in the roster. */
  man: number;
  team: Side;
  number: number;
  name: string;
  temper: Temper;
}

const LABEL = { width: 576, height: 384 };

const BACKERS = ['Vayuka', 'Dhruva'] as const;

/** Backer, number and name for the back on the left two thirds, chest number on the right: red is the print, green its outline. */
function drawLabel(kit: AthleteKit, spec: AthleteSpec): THREE.DataTexture {
  const { width, height } = LABEL, canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const { chars, advance, columns, cell: [cw, ch] } = kit.manifest.glyphs;
  const sheets = [0, 1].map(() => {
    const c = document.createElement('canvas');
    c.width = kit.glyphs.width;
    c.height = kit.glyphs.height;
    return c;
  });
  const first = sheets[0].getContext('2d', { willReadFrequently: true })!;
  first.drawImage(kit.glyphs, 0, 0);
  const px = first.getImageData(0, 0, kit.glyphs.width, kit.glyphs.height).data;
  const [print, outline] = sheets.map((c, k) => {
    const out = new ImageData(c.width, c.height);
    for (let i = 0; i < px.length; i += 4) {
      out.data[i] = k ? 0 : 255;
      out.data[i + 1] = k ? 255 : 0;
      out.data[i + 3] = px[i];
    }
    c.getContext('2d')!.putImageData(out, 0, 0);
    return c;
  });
  const line = (text: string, cx: number, base: number, size: number, most: number, stroke: number): void => {
    const list = [...text.toUpperCase()].map((c) => Math.max(0, chars.indexOf(c)));
    const space = 0.04, total = list.reduce((s, i) => s + advance[i] + space, -space);
    const h = size, w = Math.min((size * cw) / ch, most / total);
    for (const pass of stroke > 0 ? [0, 1] : [1]) {
      let x = cx - (total * w) / 2;
      for (const i of list) {
        const sx = (i % columns) * cw, sy = Math.floor(i / columns) * ch, dx = x + (advance[i] * w) / 2 - w / 2, dy = base - h * 0.88;
        if (pass) g.drawImage(print, sx, sy, cw, ch, dx, dy, w, h);
        else for (let a = 0; a < 16; a++) g.drawImage(outline, sx, sy, cw, ch, dx + Math.cos(a * 0.3927) * stroke, dy + Math.sin(a * 0.3927) * stroke, w, h);
        x += (advance[i] + space) * w;
      }
    }
  };
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  line(BACKERS[spec.team], 192, 58, 50, 250, 0);
  line(String(spec.number), 192, 292, 245, 300, 7);
  line(spec.name, 192, 362, 54, 250, 0);
  line(String(spec.number), 480, 330, 300, 184, 0);
  const from = g.getImageData(0, 0, width, height).data, data = new Uint8Array(width * height * 2);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, o = ((height - 1 - y) * width + x) * 2;
    data[o] = from[i];
    data[o + 1] = from[i + 1];
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Distance in metres at which defenders and the raider switch to the near mesh and shader. */
const RANGE = { low: [0, 3.2], medium: [3, 5], high: [5, 7.5] } as const;

export class Athlete {
  readonly object: THREE.Mesh;
  readonly skeleton: Skeleton;
  readonly uniforms: AthleteUniforms;
  readonly life: Life;
  private readonly build: Build;
  private readonly label: THREE.DataTexture;
  private readonly steam: Steam;
  private readonly material: THREE.MeshStandardMaterial;
  private frames = 0;
  private readonly reach: readonly [number, number];
  private level = -1;
  private readonly muscles: Muscles;
  private readonly size: number;

  constructor(kit: AthleteKit, spec: AthleteSpec) {
    this.build = kit.builds[spec.man];
    const { info } = this.build;
    this.muscles = kit.muscles;
    this.size = info.height / kit.manifest.muscles.size;
    this.skeleton = { rest: this.build.rest, height: info.height, temper: spec.temper, girth: this.build.girth };
    this.label = drawLabel(kit, spec);
    this.uniforms = athleteUniforms(kit.maps, this.label, spec.man, spec.team, info);
    this.material = athleteMaterial(this.uniforms, true, kit.quality === 'low');
    this.object = new THREE.Mesh(this.build.lods[1].geometry, this.material);
    this.steam = new Steam(this.uniforms);
    this.object.add(this.steam.object);
    this.object.customDepthMaterial = athleteDepthMaterial(this.uniforms);
    this.object.name = spec.name;
    this.object.castShadow = this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.life = new Life(spec.number * 131 + spec.man * 17 + spec.team * 7 + 1, info.lids, spec.temper, info.blink);
    this.uniforms.uLife.value.w = spec.number * 0.37;
    this.uniforms.uFace.value = this.life.face;
    this.uniforms.uGaze.value = this.life.gaze;
    this.uniforms.uSlit.value = this.life.slit;
    this.uniforms.uHairSway.value = this.life.hair.at;
    this.uniforms.uHemSway.value = this.life.hem.at;
    this.uniforms.uFolds.value = this.life.folds;
    [this.uniforms.uArms.value.x, this.uniforms.uArms.value.y] = JOINTS.arms[0].map((j) => this.build.rest[j * 3]);
    this.reach = RANGE[kit.quality];
    this.shape(1);
  }

  /** Turns the eyes to a world point, or back to where the act is aimed when null. */
  lookAt(point: Readonly<THREE.Vector3> | null): void {
    this.life.gazing = point !== null;
    if (point) this.life.target.copy(point);
  }

  /** `dt` is the time that passed for this athlete, so slow motion slows cloth and blinking too. */
  apply(pose: Pose, view: PlayerView, dt: number, camera: THREE.Camera): void {
    const u = this.uniforms, l = this.life;
    solvePalette(pose, this.build.rest, this.muscles, this.size, u.uBones.value.image.data as Float32Array);
    u.uBones.value.needsUpdate = true;
    l.step(pose, view, dt);
    u.uLife.value.x = l.speed;
    u.uLife.value.y = l.clock;
    u.uLife.value.z = l.sweat;
    u.uFlush.value = l.flush;
    u.uArms.value.z = l.arms.x;
    u.uArms.value.w = l.arms.y;
    const lead = view.raider ? view.act === 'struggle' ? 1 : 0.5 : 0;
    u.uLead.value += (lead - u.uLead.value) * (1 - Math.exp(-8 * dt));
    const pulse = 0.5 + 0.5 * Math.sin(l.clock * 12);
    u.uEnergy.value.set(view.aura * (view.awake ? 1 : 0.25), view.awake ? 0.42 + 0.12 * pulse : 0, 0, pulse);
    const e = camera.matrixWorld.elements, w = pose.world, h = HEAD * 3;
    const away = Math.hypot(e[12] - w[h], e[13] - w[h + 1], e[14] - w[h + 2]) * (camera instanceof THREE.PerspectiveCamera ? Math.tan((camera.fov * Math.PI) / 360) / 0.45 : 1);
    const near = (view.raider ? this.reach[1] : this.reach[0]) * (this.level === 0 ? 1.12 : 1);
    const warm = this.frames < 2;
    this.detail(warm ? ((1 - this.frames) as 0 | 1) : away < near ? 0 : 1);
    this.steam.update(w, Math.max(view.awake ? 1 : 0, view.raider ? 0 : view.aura * 0.6), warm);
    if (warm) this.frames++;
  }

  /** Both programs live on one material, so the stage can wrap it once. The first two frames visit each so neither is built mid-raid. */
  private detail(level: 0 | 1): void {
    if (level === this.level) return;
    this.level = level;
    this.shape(level);
    const fine = level === 0;
    if ('NEAR' in this.material.defines! !== fine) {
      if (fine) this.material.defines!.NEAR = '';
      else delete this.material.defines!.NEAR;
      this.material.needsUpdate = true;
    }
  }

  private shape(level: 0 | 1): void {
    const lod = this.build.lods[level];
    this.object.geometry = lod.geometry;
    this.uniforms.uMorphs.value = lod.morphs;
    this.uniforms.uMorphCount.value = lod.morphCount;
    this.uniforms.uMorphDrape.value = lod.drape;
  }

  /** Points at freshly loaded pictures after the graphics context was lost. */
  restore({ maps }: AthleteKit): void {
    const u = this.uniforms;
    u.uHeadMap.value = maps.head;
    u.uHeadSurfaceMap.value = maps.headSurface;
    u.uColorMap.value = maps.color;
    u.uSmallMap.value = maps.small;
    u.uSurfaceMap.value = maps.surface;
    u.uHairMap.value = maps.hair;
    u.uEyeMap.value = maps.eye;
  }

  dispose(): void {
    this.material.dispose();
    this.steam.dispose();
    this.object.customDepthMaterial?.dispose();
    this.label.dispose();
    this.uniforms.uBones.value.dispose();
  }
}
