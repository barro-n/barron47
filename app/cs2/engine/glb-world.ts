// Real de_dust2.glb loader + three-mesh-bvh triangle-mesh collision/raycasting.
// Scales the Sketchfab Dust II map to playable meter scale (~109m across) and
// provides fast ground height queries, radial wall sliding, bullet raycasting,
// and safe walkable spawn finding for both player and aggressive zombie hordes.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import type { Vec3 } from "./types.ts";

// Patch Three.js prototypes once so every MeshBVH-accelerated mesh raycasts fast.
let bvhPatched = false;
function ensureBvhPatched(): void {
  if (bvhPatched) return;
  bvhPatched = true;
  const proto = THREE.BufferGeometry.prototype as unknown as {
    computeBoundsTree?: typeof computeBoundsTree;
    disposeBoundsTree?: typeof disposeBoundsTree;
  };
  proto.computeBoundsTree = computeBoundsTree;
  proto.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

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

const DUST2_GLB_URL = "/models/de_dust2.glb";
const DUST2_SCALE = 3.0; // 36.3m raw -> ~109m real playable CS:GO Dust II scale
const MAX_STEP_UP = 0.65;

// 12 radial directions for tighter wall sliding against thin Dust II corners/arches/crates
const RADIAL_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [0.866, 0.5],
  [0.5, 0.866],
  [0, 1],
  [-0.5, 0.866],
  [-0.866, 0.5],
  [-1, 0],
  [-0.866, -0.5],
  [-0.5, -0.866],
  [0, -1],
  [0.5, -0.866],
  [0.866, -0.5],
];

export async function loadDust2Glb(
  scene: THREE.Scene,
  maxAnisotropy = 4,
): Promise<GlbWorldHandle> {
  ensureBvhPatched();

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(DUST2_GLB_URL);
  const root = gltf.scene;
  root.scale.setScalar(DUST2_SCALE);
  root.updateMatrixWorld(true);

  // Measure bounds after scale & Sketchfab orientation matrix
  const rawBox = new THREE.Box3().setFromObject(root);
  const rawCenter = new THREE.Vector3();
  rawBox.getCenter(rawCenter);

  // Center horizontally on (0, 0) and put approximate mid-ground near y = 0
  root.position.set(-rawCenter.x, -rawBox.min.y - 6.0, -rawCenter.z);
  root.updateMatrixWorld(true);

  const group = new THREE.Group();
  group.name = "de_dust2_glb_world";
  group.add(root);
  scene.add(group);
  group.updateMatrixWorld(true);

  const meshes: THREE.Mesh[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mesh = obj;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const geo = mesh.geometry as THREE.BufferGeometry & {
      computeBoundsTree?: () => void;
      disposeBoundsTree?: () => void;
    };
    if (geo && geo.attributes?.position) {
      geo.computeBoundsTree?.();
      disposableGeos.push(geo);
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.side = THREE.DoubleSide;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.map) {
          mat.map.anisotropy = maxAnisotropy;
          mat.map.colorSpace = THREE.SRGBColorSpace;
        }
        // Keep sandstone natural and not overly plastic/shiny
        if (mat.metalness > 0.45 && !mat.metalnessMap) {
          mat.metalness = 0.15;
        }
        if (mat.roughness < 0.35 && !mat.roughnessMap) {
          mat.roughness = 0.85;
        }
        mat.needsUpdate = true;
      }
      disposableMats.push(mat);
    }

    meshes.push(mesh);
  });

  const worldBox = new THREE.Box3().setFromObject(group);
  const centerVec = new THREE.Vector3();
  worldBox.getCenter(centerVec);

  // Reusable scratch objects so collision/raycast stays GC-quiet
  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;
  const hitBuf: THREE.Intersection[] = [];
  const downDir = new THREE.Vector3(0, -1, 0);
  const upDir = new THREE.Vector3(0, 1, 0);
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  const hitNormal = new THREE.Vector3();

  const getGroundHeightAt = (
    x: number,
    y: number,
    z: number,
    stepHeight = MAX_STEP_UP,
  ): number | null => {
    rayOrigin.set(x, y + stepHeight, z);
    raycaster.set(rayOrigin, downDir);
    raycaster.near = 0.01;
    raycaster.far = 36;
    hitBuf.length = 0;
    const hits = raycaster.intersectObjects(meshes, false, hitBuf);
    if (hits.length === 0) return null;
    const h = hits[0];
    if (h.face) {
      normalMat.getNormalMatrix(h.object.matrixWorld);
      hitNormal.copy(h.face.normal).applyMatrix3(normalMat).normalize();
      // Reject near-vertical faces so wall edges never count as walkable floor
      if (Math.abs(hitNormal.y) < 0.55) return null;
    }
    return h.point.y;
  };

  const raycastWorld = (origin: Vec3, dir: Vec3, maxDist: number): WorldHit | null => {
    rayOrigin.set(origin.x, origin.y, origin.z);
    rayDir.set(dir.x, dir.y, dir.z).normalize();
    raycaster.set(rayOrigin, rayDir);
    raycaster.near = 0.05;
    raycaster.far = maxDist;
    const hits = raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;
    const h = hits[0];
    if (h.face) {
      normalMat.getNormalMatrix(h.object.matrixWorld);
      hitNormal.copy(h.face.normal).applyMatrix3(normalMat).normalize();
      if (hitNormal.dot(rayDir) > 0) hitNormal.negate();
    } else {
      hitNormal.copy(rayDir).negate();
    }
    return {
      dist: h.distance,
      point: { x: h.point.x, y: h.point.y, z: h.point.z },
      normal: { x: hitNormal.x, y: hitNormal.y, z: hitNormal.z },
    };
  };

  const hasLineOfSight = (from: Vec3, to: Vec3): boolean => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.2) return true;
    rayOrigin.set(from.x, from.y, from.z);
    rayDir.set(dx / dist, dy / dist, dz / dist);
    raycaster.set(rayOrigin, rayDir);
    raycaster.near = 0.1;
    raycaster.far = dist - 0.15;
    const hits = raycaster.intersectObjects(meshes, false);
    return hits.length === 0;
  };

  const resolveHorizontal = (
    pos: Vec3,
    radius: number,
    height: number,
    stepHeight = MAX_STEP_UP,
  ): void => {
    const padded = radius + 0.14;
    const checkHeights = [
      stepHeight + 0.14,
      Math.min(height * 0.58, 1.02),
      Math.min(height - 0.2, 1.48),
    ];
    for (let iter = 0; iter < 4; iter++) {
      let corrected = false;
      for (let hIdx = 0; hIdx < checkHeights.length; hIdx++) {
        const cy = pos.y + checkHeights[hIdx];
        for (let i = 0; i < RADIAL_DIRS.length; i++) {
          const [dx, dz] = RADIAL_DIRS[i];
          rayOrigin.set(pos.x, cy, pos.z);
          rayDir.set(dx, 0, dz);
          raycaster.set(rayOrigin, rayDir);
          raycaster.near = 0.01;
          raycaster.far = padded;
          hitBuf.length = 0;
          const hits = raycaster.intersectObjects(meshes, false, hitBuf);
          if (hits.length > 0) {
            const hit = hits[0];
            let isWall = true;
            let nx = -dx;
            let nz = -dz;
            if (hit.face) {
              normalMat.getNormalMatrix(hit.object.matrixWorld);
              hitNormal.copy(hit.face.normal).applyMatrix3(normalMat).normalize();
              if (Math.abs(hitNormal.y) > 0.6) {
                isWall = false;
              } else {
                // Ensure push normal points back toward ray origin
                if (hitNormal.x * dx + hitNormal.z * dz > 0) {
                  hitNormal.negate();
                }
                const nLen = Math.hypot(hitNormal.x, hitNormal.z);
                if (nLen > 0.1) {
                  nx = hitNormal.x / nLen;
                  nz = hitNormal.z / nLen;
                }
              }
            }
            if (isWall) {
              const push = padded - hit.distance + 0.015;
              if (push > 0) {
                pos.x += nx * push;
                pos.z += nz * push;
                corrected = true;
              }
            }
          }
        }
      }
      // Early-exit as soon as an entire pass has zero contact (huge FPS win in open lanes!)
      if (!corrected) break;
    }
    // Keep strictly inside outer bounding box
    const pad = padded + 0.5;
    if (pos.x < worldBox.min.x + pad) pos.x = worldBox.min.x + pad;
    if (pos.x > worldBox.max.x - pad) pos.x = worldBox.max.x - pad;
    if (pos.z < worldBox.min.z + pad) pos.z = worldBox.min.z + pad;
    if (pos.z > worldBox.max.z - pad) pos.z = worldBox.max.z - pad;
  };

  const hasHeadroom = (x: number, groundY: number, z: number): boolean => {
    rayOrigin.set(x, groundY + 0.5, z);
    raycaster.set(rayOrigin, upDir);
    raycaster.near = 0.05;
    raycaster.far = 2.0;
    const hits = raycaster.intersectObjects(meshes, false);
    return hits.length === 0;
  };

  const maxPlayableFloorY = worldBox.min.y + (worldBox.max.y - worldBox.min.y) * 0.44;
  let referenceStreetY = 0.0;

  // Measured open-plaza floor centroids from public/models/de_dust2.glb (verified by raycast below)
  const SEED_PLAZAS: ReadonlyArray<[number, number, number]> = [
    [3.8, 2.7, 28.1],
    [19.5, -0.39, -19.7],
    [12.4, -0.94, -19.8],
    [-4.2, -1.41, -3.5],
    [27.6, 0.86, 12.5],
    [27.5, 1.73, 19.3],
    [4.9, 1.32, 21.0],
    [12.0, 0.66, 28.5],
    [-19.7, 0.16, -27.8],
    [12.4, 1.99, 44.5],
    [12.0, 0.45, 20.7],
    [26.7, 1.58, -26.9],
    [4.1, 0.82, 36.0],
    [11.3, 0.96, 35.5],
    [36.4, -1.21, 20.1],
    [35.7, 1.9, -3.2],
    [-20.5, 1.21, 2.4],
    [20.4, 0.1, 20.0],
    [-20.2, 0.94, 27.7],
    [4.9, -1.89, -19.3],
    [-29.1, 1.72, -4.0],
    [3.9, -1.04, 3.8],
    [20.1, 0.68, 35.8],
    [-27.7, -0.25, -20.3],
    [35.9, 1.46, -27.3],
    [-27.8, -0.34, 20.2],
    [-28.8, 1.64, -36.8],
    [-27.9, 0.13, -28.4],
  ];

  const isSpawnClear = (x: number, gy: number, z: number, minWallDist = 1.65): boolean => {
    if (!hasHeadroom(x, gy, z)) return false;
    rayOrigin.set(x, gy + 1.05, z);
    for (let i = 0; i < RADIAL_DIRS.length; i++) {
      const [dx, dz] = RADIAL_DIRS[i];
      rayDir.set(dx, 0, dz);
      raycaster.set(rayOrigin, rayDir);
      raycaster.near = 0.05;
      raycaster.far = minWallDist;
      hitBuf.length = 0;
      if (raycaster.intersectObjects(meshes, false, hitBuf).length > 0) {
        return false;
      }
    }
    return true;
  };

  // Build verified open-street spawn anchors on load (eliminates rooftop & inside-wall spawns!)
  const verifiedSpawnPoints: Vec3[] = [];
  for (const [sx, sy, sz] of SEED_PLAZAS) {
    rayOrigin.set(sx, sy + 2.2, sz);
    raycaster.set(rayOrigin, downDir);
    raycaster.near = 0.05;
    raycaster.far = 8.0;
    hitBuf.length = 0;
    const hits = raycaster.intersectObjects(meshes, false, hitBuf);
    if (hits.length === 0) continue;
    const h = hits[0];
    if (h.face) {
      normalMat.getNormalMatrix(h.object.matrixWorld);
      hitNormal.copy(h.face.normal).applyMatrix3(normalMat).normalize();
      if (Math.abs(hitNormal.y) < 0.85) continue;
    }
    const gy = h.point.y;
    if (gy < -4.5 || gy > 4.5) continue;
    if (!isSpawnClear(sx, gy, sz, 1.55)) {
      // Try 4 slight offsets around the plaza centroid
      let found = false;
      for (const [ox, oz] of [[2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]]) {
        const tx = sx + ox;
        const tz = sz + oz;
        rayOrigin.set(tx, gy + 2.0, tz);
        raycaster.set(rayOrigin, downDir);
        raycaster.near = 0.05;
        raycaster.far = 5.0;
        hitBuf.length = 0;
        const oh = raycaster.intersectObjects(meshes, false, hitBuf);
        if (oh.length === 0) continue;
        const ogy = oh[0].point.y;
        if (Math.abs(ogy - gy) > 1.2) continue;
        if (isSpawnClear(tx, ogy, tz, 1.55)) {
          verifiedSpawnPoints.push({ x: tx, y: ogy + 0.06, z: tz });
          found = true;
          break;
        }
      }
      if (found) continue;
      continue;
    }
    verifiedSpawnPoints.push({ x: sx, y: gy + 0.06, z: sz });
  }
  if (verifiedSpawnPoints.length > 0) {
    referenceStreetY = verifiedSpawnPoints[0].y;
  }

  // Swept horizontal movement: blocks crossing through thin double-sided GLB walls!
  const sweepHorizontal = (
    prev: Vec3,
    next: Vec3,
    radius: number,
    height: number,
    stepHeight = MAX_STEP_UP,
  ): void => {
    const moveX = next.x - prev.x;
    const moveZ = next.z - prev.z;
    const moveDist = Math.hypot(moveX, moveZ);
    if (moveDist > 0.002) {
      const dirX = moveX / moveDist;
      const dirZ = moveZ / moveDist;
      const probeDist = moveDist + radius + 0.14;
      const heights = [stepHeight + 0.22, Math.min(height - 0.22, 1.38)];
      let clampedDist = moveDist;
      let hitNx = 0;
      let hitNz = 0;
      let blocked = false;
      for (const hOff of heights) {
        rayOrigin.set(prev.x, prev.y + hOff, prev.z);
        rayDir.set(dirX, 0, dirZ);
        raycaster.set(rayOrigin, rayDir);
        raycaster.near = 0.01;
        raycaster.far = probeDist;
        hitBuf.length = 0;
        const hits = raycaster.intersectObjects(meshes, false, hitBuf);
        if (hits.length > 0) {
          const hit = hits[0];
          let isWall = true;
          let nx = -dirX;
          let nz = -dirZ;
          if (hit.face) {
            normalMat.getNormalMatrix(hit.object.matrixWorld);
            hitNormal.copy(hit.face.normal).applyMatrix3(normalMat).normalize();
            if (Math.abs(hitNormal.y) > 0.6) {
              isWall = false;
            } else {
              if (hitNormal.x * dirX + hitNormal.z * dirZ > 0) hitNormal.negate();
              const nLen = Math.hypot(hitNormal.x, hitNormal.z);
              if (nLen > 0.1) {
                nx = hitNormal.x / nLen;
                nz = hitNormal.z / nLen;
              }
            }
          }
          if (isWall) {
            const safe = Math.max(0, hit.distance - (radius + 0.14));
            if (safe < clampedDist) {
              clampedDist = safe;
              hitNx = nx;
              hitNz = nz;
              blocked = true;
            }
          }
        }
      }
      if (blocked) {
        const rem = moveDist - clampedDist;
        const dot = moveX * hitNx + moveZ * hitNz;
        const slideX = moveX - hitNx * dot;
        const slideZ = moveZ - hitNz * dot;
        const sLen = Math.hypot(slideX, slideZ);
        next.x = prev.x + dirX * clampedDist;
        next.z = prev.z + dirZ * clampedDist;
        if (sLen > 0.001 && rem > 0.001) {
          const sx = slideX / sLen;
          const sz = slideZ / sLen;
          const sAmt = Math.min(rem, sLen) * 0.85;
          rayOrigin.set(next.x, prev.y + 1.0, next.z);
          rayDir.set(sx, 0, sz);
          raycaster.set(rayOrigin, rayDir);
          raycaster.near = 0.01;
          raycaster.far = sAmt + radius + 0.14;
          hitBuf.length = 0;
          const sh = raycaster.intersectObjects(meshes, false, hitBuf);
          const safeSlide =
            sh.length > 0 ? Math.max(0, sh[0].distance - (radius + 0.14)) : sAmt;
          next.x += sx * safeSlide;
          next.z += sz * safeSlide;
        }
      }
    }
    resolveHorizontal(next, radius, height, stepHeight);
  };

  const findSafeSpawnPoint = (
    nearX: number,
    nearZ: number,
    minRadius: number,
    maxRadius: number,
    refY?: number,
  ): Vec3 | null => {
    // Prefer verified real Dust II street/plaza anchors (never rooftops or hollow walls!)
    if (verifiedSpawnPoints.length > 0) {
      const inBand: Vec3[] = [];
      for (const p of verifiedSpawnPoints) {
        const d = Math.hypot(p.x - nearX, p.z - nearZ);
        if (d >= minRadius && d <= maxRadius) {
          inBand.push(p);
        }
      }
      if (inBand.length > 0) {
        const pick = inBand[Math.floor(Math.random() * inBand.length)];
        return { x: pick.x, y: pick.y, z: pick.z };
      }
      // Otherwise pick any verified anchor at least minRadius away
      const far: Vec3[] = [];
      for (const p of verifiedSpawnPoints) {
        const d = Math.hypot(p.x - nearX, p.z - nearZ);
        if (d >= minRadius) far.push(p);
      }
      if (far.length > 0) {
        const pick = far[Math.floor(Math.random() * far.length)];
        return { x: pick.x, y: pick.y, z: pick.z };
      }
    }

    const targetRefY = refY ?? referenceStreetY;
    const startY = Math.min(maxPlayableFloorY + 1.2, targetRefY + 2.4);
    for (let attempt = 0; attempt < 28; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = minRadius + Math.random() * Math.max(0.5, maxRadius - minRadius);
      const x = nearX + Math.cos(angle) * dist;
      const z = nearZ + Math.sin(angle) * dist;
      if (
        x < worldBox.min.x + 4 ||
        x > worldBox.max.x - 4 ||
        z < worldBox.min.z + 4 ||
        z > worldBox.max.z - 4
      ) {
        continue;
      }
      rayOrigin.set(x, startY, z);
      raycaster.set(rayOrigin, downDir);
      raycaster.near = 0.05;
      raycaster.far = 14;
      hitBuf.length = 0;
      const hits = raycaster.intersectObjects(meshes, false, hitBuf);
      if (hits.length === 0) continue;
      const hit = hits[0];
      if (hit.face) {
        normalMat.getNormalMatrix(hit.object.matrixWorld);
        hitNormal.copy(hit.face.normal).applyMatrix3(normalMat).normalize();
        if (Math.abs(hitNormal.y) < 0.85) continue;
      }
      const gy = hit.point.y;
      if (gy > maxPlayableFloorY) continue;
      if (Math.abs(gy - targetRefY) > 3.2) continue;
      if (!isSpawnClear(x, gy, z, 1.55)) continue;
      return { x, y: gy + 0.06, z };
    }
    return null;
  };

  const findPlayerStart = (): Vec3 => {
    if (verifiedSpawnPoints.length > 0) {
      const p = verifiedSpawnPoints[0];
      return { x: p.x, y: p.y, z: p.z };
    }
    // Probe central open Dust II lanes first (Mid / T Spawn / Site plazas)
    const probes: Array<[number, number]> = [
      [0, 0],
      [0, 8],
      [-6, 6],
      [6, -6],
      [0, -10],
      [10, 10],
      [-10, -10],
      [0, 18],
      [18, 0],
    ];
    for (const [px, pz] of probes) {
      // Cast from reasonably high down, prefer open sky (no low ceiling) and mid-elevation floor
      rayOrigin.set(px, worldBox.max.y + 4, pz);
      raycaster.set(rayOrigin, downDir);
      raycaster.near = 0.1;
      raycaster.far = worldBox.max.y - worldBox.min.y + 10;
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length === 0) continue;
      const h = hits[0];
      if (h.face) {
        normalMat.getNormalMatrix(h.object.matrixWorld);
        hitNormal.copy(h.face.normal).applyMatrix3(normalMat).normalize();
        if (Math.abs(hitNormal.y) < 0.8) continue;
      }
      // Avoid tiny high rooftops (stay in lower/middle playable floor band)
      const relH = (h.point.y - worldBox.min.y) / Math.max(1, worldBox.max.y - worldBox.min.y);
      if (relH > 0.44) continue;
      if (!hasHeadroom(px, h.point.y, pz)) continue;
      referenceStreetY = h.point.y;
      return { x: px, y: h.point.y + 0.08, z: pz };
    }
    const fallback = findSafeSpawnPoint(0, 0, 0, 22);
    return fallback ?? { x: 0, y: 2, z: 0 };
  };

  const dispose = (): void => {
    scene.remove(group);
    for (const g of disposableGeos) {
      (g as { disposeBoundsTree?: () => void }).disposeBoundsTree?.();
      g.dispose();
    }
    for (const m of disposableMats) {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.map?.dispose();
        m.normalMap?.dispose();
        m.roughnessMap?.dispose();
        m.metalnessMap?.dispose();
      }
      m.dispose();
    }
  };

  return {
    group,
    meshes,
    worldBox,
    center: { x: centerVec.x, y: centerVec.y, z: centerVec.z },
    verifiedSpawnPoints,
    getGroundHeightAt,
    resolveHorizontal,
    sweepHorizontal,
    raycastWorld,
    hasLineOfSight,
    findSafeSpawnPoint,
    findPlayerStart,
    dispose,
  };
}
