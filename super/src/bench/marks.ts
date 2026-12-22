import * as THREE from 'three';
import { BONES } from '../contract.ts';
import type { Pose } from '../contract.ts';
import { OVERLAY } from '../stage/shared.ts';

const MOST = 4096;
const INDEX = new Map<string, number>(BONES.map(([n], i) => [n, i]));
const LINKS = BONES.flatMap(([n, p]) => (p === null ? [] : [[INDEX.get(p)!, INDEX.get(n)!] as const]));
const A = new THREE.Vector3(), B = new THREE.Vector3(), W = new THREE.Vector3();

export type Rgb = readonly [number, number, number];
export const TINT = { bone: [1.6, 1.5, 1.3], threat: [2, 0.12, 0.1], danger: [1.8, 0.3, 0.12], target: [1.7, 1.2, 0.2], line: [0.5, 1.1, 1.6], gate: [1.5, 0.75, 0.1], chain: [1.5, 1.5, 1.4] } as const satisfies Record<string, Rgb>;

/** Flat strokes drawn over everything, rebuilt each frame. */
export class Marks {
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.BufferAttribute(new Float32Array(MOST * 9), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly tint = new THREE.BufferAttribute(new Float32Array(MOST * 9), 3).setUsage(THREE.DynamicDrawUsage);
  private count = 0;
  private readonly eye = new THREE.Vector3();

  constructor() {
    const g = new THREE.BufferGeometry().setAttribute('position', this.at).setAttribute('color', this.tint);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...OVERLAY, vertexColors: true, depthTest: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 50;
  }

  begin(camera: THREE.Camera): void {
    this.count = 0;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
  }

  private corner(v: THREE.Vector3, k: number, c: Rgb): void {
    const i = this.count++;
    this.at.setXYZ(i, v.x + W.x * k, v.y + W.y * k, v.z + W.z * k);
    this.tint.setXYZ(i, c[0], c[1], c[2]);
  }

  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wide: number, c: Rgb, taper = 1): void {
    if (this.count + 6 > MOST * 3) return;
    A.set(ax, ay, az);
    B.set(bx, by, bz);
    W.subVectors(B, A).cross(this.eye.clone().sub(A)).normalize().multiplyScalar(wide / 2);
    this.corner(A, 1, c); this.corner(A, -1, c); this.corner(B, taper, c);
    this.corner(B, taper, c); this.corner(A, -1, c); this.corner(B, -taper, c);
  }

  ring(x: number, z: number, r: number, wide: number, c: Rgb): void {
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, b = ((i + 1) / 48) * Math.PI * 2;
      this.line(x + Math.cos(a) * r, 0.03, z + Math.sin(a) * r, x + Math.cos(b) * r, 0.03, z + Math.sin(b) * r, wide, c);
    }
  }

  skeleton(pose: Pose): void {
    const w = pose.world;
    for (const [a, b] of LINKS) this.line(w[a * 3], w[a * 3 + 1], w[a * 3 + 2], w[b * 3], w[b * 3 + 1], w[b * 3 + 2], 0.022, TINT.bone, 0.35);
  }

  clear(): void {
    this.count = 0;
    this.end();
  }

  end(): void {
    this.mesh.geometry.setDrawRange(0, this.count);
    this.mesh.visible = this.count > 0;
    this.at.needsUpdate = this.tint.needsUpdate = true;
  }
}
