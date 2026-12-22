declare module '*/raid/src/courtKit.js' {
  import type { Color, Material, Mesh, Object3D } from 'three';
  export interface OldProfile { name: string; height: number }
  export function dressPlayer(root: Object3D, name: string, slot?: number): OldProfile | null;
  export function courtKit(mesh: Mesh, style: 'prime' | 'spike' | 'neon', colors: { jersey: string; shorts: string; skin: Color }, number: number, name: string, player: OldProfile | null): Material;
}
declare module '*/raid/src/correctives.js' {
  import type { Object3D } from 'three';
  export function correctiveRig(root: Object3D, bones: Record<string, Object3D>): unknown;
  export function driveCorrectives(rig: unknown): void;
}
