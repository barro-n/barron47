// Shared world handle contracts for Constant-Strike 2.
// Legacy GLB map loading has been removed in favor of the procedural Switchyard arena.

import type * as THREE from "three";
import type { Vec3 } from "./types.ts";

export interface WorldHit {
  dist: number;
  point: Vec3;
  normal: Vec3;
}

export interface GlbWorldHandle {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  worldBox: THREE.Box3;
  center: Vec3;
  verifiedSpawnPoints: Vec3[];
  getGroundHeightAt(x: number, y: number, z: number, stepHeight?: number): number | null;
  resolveHorizontal(pos: Vec3, radius: number, height: number, stepHeight?: number): void;
  sweepHorizontal(prev: Vec3, next: Vec3, radius: number, height: number, stepHeight?: number): void;
  raycastWorld(origin: Vec3, dir: Vec3, maxDist: number): WorldHit | null;
  hasLineOfSight(from: Vec3, to: Vec3): boolean;
  findSafeSpawnPoint(nearX: number, nearZ: number, minRadius: number, maxRadius: number, refY?: number): Vec3 | null;
  findPlayerStart(): Vec3;
  dispose(): void;
}

export async function loadDust2Glb(): Promise<GlbWorldHandle> {
  throw new Error("Legacy GLB map loading has been removed. Use procedural Switchyard.");
}
