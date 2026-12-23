import * as THREE from 'three';
import { clamp, smooth, uniform } from './shared';

const WIDE = 2048, FACE = '800 100px Sofia', CAP = 0.66, LEAVE = 0.12, MIDDLE = 0.54;

export interface Word {
  text: string;
  /** Seconds before it leaves by itself. Stays until replaced when left out. */
  span?: number;
  /** Middle of the letters and their most height, as shares of the screen from the top. */
  at?: number;
  tall?: number;
  color?: THREE.ColorRepresentation;
  /** Opens this share of the width between the words for whoever stands in the middle. */
  gap?: number;
}

/** One huge word at a time, painted into the picture behind the players. */
export class Banner {
  readonly map = uniform<THREE.Texture | null>(null);
  /** Scale, opacity, and the height the word grows from. */
  readonly pose = uniform(new THREE.Vector3(1, 0, 0.5));
  readonly color = uniform(new THREE.Color(1, 1, 1));
  private readonly canvas = document.createElement('canvas');
  private word: Word | null = null;
  private age = 0;
  private aspect = 2;

  resize(aspect: number): void {
    if (Math.abs(aspect - this.aspect) < 0.001) return;
    this.aspect = aspect;
    if (this.word) this.paint(this.word);
  }

  show(word: Word | null): void {
    if (!word) {
      if (this.word) this.word = { ...this.word, span: Math.min(this.age, this.word.span ?? Infinity) };
      return;
    }
    this.word = word;
    this.age = 0;
    this.pose.value.z = 1 - (word.at ?? MIDDLE);
    this.color.value.set(word.color ?? '#ffffff');
    this.paint(word);
  }

  update(dt: number): void {
    const w = this.word, p = this.pose.value;
    if (!w) return;
    this.age += dt;
    const left = w.span === undefined ? 1 : 1 - smooth(w.span, w.span + LEAVE, this.age);
    p.y = Math.min(clamp(this.age / 0.07, 0, 1), left);
    p.x = 1 + 0.35 * Math.exp(-this.age * 16) + 0.03 * Math.min(1, this.age / 3) + 0.5 * (1 - left);
    if (left <= 0) { this.word = null; p.y = 0; }
  }

  private paint(word: Word): void {
    const { canvas } = this, high = Math.round(WIDE / this.aspect), pen = canvas.getContext('2d')!;
    canvas.width = WIDE;
    canvas.height = high;
    pen.fillStyle = '#fff';
    pen.font = FACE;
    const { text, tall = 0.6, at = MIDDLE, gap = 0 } = word;
    const parts = gap ? text.split(' ') : [text], widths = parts.map((s) => pen.measureText(s).width), natural = widths.reduce((a, b) => a + b, 0);
    const room = WIDE * (0.94 - gap), across = room / natural;
    let down = (tall * high) / (100 * CAP);
    down = Math.min(down, across * (gap ? 1.75 : 1.35));
    const wide = Math.min(across, down * 1.4), foot = at * high + (down * 100 * CAP) / 2;
    let x = (WIDE - natural * wide - WIDE * gap) / 2;
    parts.forEach((s, i) => {
      pen.setTransform(wide, 0, 0, down, x, foot);
      pen.fillText(s, 0, 0);
      x += widths[i]! * wide + WIDE * gap;
    });
    this.map.value?.dispose();
    const map = new THREE.CanvasTexture(canvas);
    map.format = THREE.RedFormat;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    this.map.value = map;
  }
}
