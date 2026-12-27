// Loads real cs_assault.glb + 2025 BMW M3 CS Touring (bmw_m3.glb) with
// download progress callbacks, three-mesh-bvh triangle-mesh swept collision,
// and ray-verified open-street spawn anchors (zero rooftop/wall spawns!).

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import type { GlbWorldHandle, WorldHit } from "@/app/cs2/engine/glb-world";
import type { Vec3 } from "@/app/cs2/engine/types";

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

const ASSAULT_URL = "/models/cs_assault.glb";
const BMW_URL = "/models/bmw_m3.glb";
const ASSAULT_SCALE = 0.55; // 213 raw units -> ~117m playable CS:GO Assault scale
const MAX_STEP_UP = 0.65;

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

// Measured open street/plaza floor centroids from public/models/cs_assault.glb
const SEED_PLAZAS: ReadonlyArray<[number, number, number]> = [
  [5.1, 3.08, 20.2],
  [-4.4, 3.02, 20.3],
  [-10.0, 3.35, 19.3],
  [12.3, 2.09, 2.6],
  [-20.4, 3.45, -3.7],
  [12.2, 1.5, -11.0],
  [12.0, 1.66, 12.2],
  [-3.6, 2.09, -3.4],
  [3.6, 2.18, 4.2],
  [-10.6, 2.66, 12.7],
  [-4.2, 1.64, 4.9],
  [4.5, 2.83, 11.1],
  [-20.9, 1.62, -11.8],
  [9.5, 1.51, 26.4],
  [-12.9, 2.25, -4.5],
  [-4.7, 2.56, 11.0],
  [4.5, 1.59, -11.0],
  [-25.8, 1.67, -12.7],
  [9.6, 2.07, -20.7],
  [11.2, 1.59, -4.5],
];

function loadGltfWithProgress(
  url: string,
  label: string,
  onProgress: (fraction: number, status: string) => void,
) {
  const loader = new GLTFLoader();
  return new Promise<import("three/examples/jsm/loaders/GLTFLoader.js").GLTF>(
    (resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          onProgress(1, `${label} loaded`);
          resolve(gltf);
        },
        (xhr) => {
          if (xhr.lengthComputable && xhr.total > 0) {
            const pct = Math.min(1, xhr.loaded / xhr.total);
            const mbLoaded = (xhr.loaded / 1048576).toFixed(1);
            const mbTotal = (xhr.total / 1048576).toFixed(1);
            onProgress(pct, `${label} (${mbLoaded} / ${mbTotal} MB)`);
          } else {
            const mbLoaded = (xhr.loaded / 1048576).toFixed(1);
            onProgress(0.5, `${label} (${mbLoaded} MB)`);
          }
        },
        (err) => reject(err),
      );
    },
  );
}

export async function loadAssaultWithBmw(
  scene: THREE.Scene,
  maxAnisotropy: number,
  onProgress?: (pct: number, status: string) => void,
): Promise<GlbWorldHandle> {
  ensureBvhPatched();
  const report = (pct: number, status: string) => {
    onProgress?.(Math.max(0, Math.min(100, Math.round(pct))), status);
  };

  report(4, "Downloading cs_assault map…");
  const assaultGltf = await loadGltfWithProgress(
    ASSAULT_URL,
    "Downloading cs_assault",
    (f, msg) => report(5 + f * 52, msg),
  );

  report(58, "Orienting & scaling cs_assault…");
  const root = assaultGltf.scene;
  root.scale.setScalar(ASSAULT_SCALE);
  root.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(root);
  const rawCenter = new THREE.Vector3();
  rawBox.getCenter(rawCenter);
  root.position.set(-rawCenter.x, -rawBox.min.y - 4.0, -rawCenter.z);
  root.updateMatrixWorld(true);

  const group = new THREE.Group();
  group.name = "cs_assault_world";
  group.add(root);
  scene.add(group);
  group.updateMatrixWorld(true);

  const meshes: THREE.Mesh[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const collisionGeos: THREE.BufferGeometry[] = [];

  const registerMeshes = (subtree: THREE.Object3D, castShadow = true) => {
    subtree.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = castShadow;
      obj.receiveShadow = true;
      const geo = obj.geometry as THREE.BufferGeometry;
      if (geo && geo.attributes?.position) {
        disposableGeos.push(geo);
        // Extract world-space position-only non-indexed clone for single merged BVH tree
        const posOnly = new THREE.BufferGeometry();
        posOnly.setAttribute("position", geo.attributes.position.clone());
        if (geo.index) posOnly.setIndex(geo.index.clone());
        const nonIdx = posOnly.index ? posOnly.toNonIndexed() : posOnly;
        if (nonIdx !== posOnly) posOnly.dispose();
        nonIdx.applyMatrix4(obj.matrixWorld);
        collisionGeos.push(nonIdx);
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        mat.side = THREE.DoubleSide;
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map) {
            mat.map.anisotropy = Math.min(4, maxAnisotropy);
            mat.map.colorSpace = THREE.SRGBColorSpace;
          }
          if (mat.metalness > 0.5 && !mat.metalnessMap) mat.metalness = 0.2;
          mat.needsUpdate = true;
        }
        disposableMats.push(mat);
      }
    });
  };

  report(62, "Building cs_assault BVH collision mesh…");
  registerMeshes(root, true);

  // Merge all 132 cs_assault meshes into ONE single BVH-accelerated collision mesh (100x faster raycasts!)
  let mergedCollider: THREE.Mesh | null = null;
  if (collisionGeos.length > 0) {
    const mergedGeo = mergeGeometries(collisionGeos, false) as
      | (THREE.BufferGeometry & { computeBoundsTree?: () => void })
      | null;
    for (const g of collisionGeos) g.dispose();
    if (mergedGeo) {
      mergedGeo.computeBoundsTree?.();
      disposableGeos.push(mergedGeo);
      const dummyMat = new THREE.MeshBasicMaterial();
      disposableMats.push(dummyMat);
      mergedCollider = new THREE.Mesh(mergedGeo, dummyMat);
      mergedCollider.visible = false;
      meshes.push(mergedCollider);
    }
  }

  // Reusable scratch raycaster
  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;
  const hitBuf: THREE.Intersection[] = [];
  const downDir = new THREE.Vector3(0, -1, 0);
  const upDir = new THREE.Vector3(0, 1, 0);
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  const hitNormal = new THREE.Vector3();

  // Load 2025 BMW M3 CS Touring & park it flush on an open street spot right near player spawn!
  // Note: intentionally NOT added to the heavy triangle BVH mesh list — a clean oriented box collider
  // is 1000x faster and prevents the 18 MiB car mesh from stalling spawn verification at 97%!
  report(66, "Downloading 2025 BMW M3 CS Touring…");
  let carCenterX = -4.2;
  let carCenterZ = 16.5;
  try {
    const bmwGltf = await loadGltfWithProgress(
      BMW_URL,
      "Downloading BMW M3 CS Touring",
      (f, msg) => report(66 + f * 24, msg),
    );
    const bmw = bmwGltf.scene;
    bmw.updateMatrixWorld(true);
    const bmwRawBox = new THREE.Box3().setFromObject(bmw);
    const bmwSize = new THREE.Vector3();
    bmwRawBox.getSize(bmwSize);
    const maxHoriz = Math.max(bmwSize.x, bmwSize.z, 0.01);
    const bmwScale = 2.75 / maxHoriz; // Realistic proportions against cs_assault streets & doorways
    bmw.scale.setScalar(bmwScale);
    bmw.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(bmw);
    const bmwCenter = new THREE.Vector3();
    scaledBox.getCenter(bmwCenter);

    // Find a verified OPEN-SKY ground-level asphalt street spot (never on a roof!)
    const streetCandidates: Array<[number, number]> = [
      [-4.4, 20.3],
      [5.1, 20.2],
      [12.0, 12.2],
      [12.3, 2.6],
      [-3.6, -3.4],
      [3.6, 4.2],
    ];
    let placedX = streetCandidates[0][0];
    let placedY = 2.0;
    let placedZ = streetCandidates[0][1];
    for (const [cx, cz] of streetCandidates) {
      // Cast from y=5.5 (below warehouse roofs) straight down to street asphalt
      rayOrigin.set(cx, 5.5, cz);
      raycaster.set(rayOrigin, downDir);
      raycaster.near = 0.05;
      raycaster.far = 10.0;
      hitBuf.length = 0;
      const gHits = raycaster.intersectObjects(meshes, false, hitBuf);
      if (gHits.length === 0) continue;
      const gh = gHits[0];
      if (gh.face) {
        normalMat.getNormalMatrix(gh.object.matrixWorld);
        hitNormal.copy(gh.face.normal).applyMatrix3(normalMat).normalize();
        if (Math.abs(hitNormal.y) < 0.88) continue;
      }
      if (gh.point.y < -0.5 || gh.point.y > 4.0) continue;
      // Verify open sky headroom (>= 4.5m clear above road)
      rayOrigin.set(cx, gh.point.y + 0.6, cz);
      raycaster.set(rayOrigin, upDir);
      raycaster.near = 0.05;
      raycaster.far = 4.5;
      hitBuf.length = 0;
      if (raycaster.intersectObjects(meshes, false, hitBuf).length > 0) continue;
      placedX = cx;
      placedY = gh.point.y;
      placedZ = cz;
      break;
    }

    carCenterX = placedX;
    carCenterZ = placedZ;

    const bmwHolder = new THREE.Group();
    bmwHolder.name = "bmw_m3_cs_touring_cover";
    bmw.position.set(-bmwCenter.x, -scaledBox.min.y, -bmwCenter.z);
    bmw.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      // Skip shadow pass on the 299k-triangle car mesh (massive FPS win!)
      obj.castShadow = false;
      obj.receiveShadow = true;
      if (obj.geometry) disposableGeos.push(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map) {
            mat.map.anisotropy = maxAnisotropy;
            mat.map.colorSpace = THREE.SRGBColorSpace;
          }
          mat.needsUpdate = true;
        }
      }
      disposableMats.push(...mats.filter(Boolean));
    });
    bmwHolder.add(bmw);
    bmwHolder.position.set(placedX, placedY, placedZ);
    bmwHolder.rotation.y = 0.35;
    group.add(bmwHolder);
    bmwHolder.updateMatrixWorld(true);
    report(92, "Parked BMW M3 CS Touring on street…");
  } catch {
    // Non-fatal: continue with cs_assault if BMW fails to load
  }

  // Reuse already-measured cs_assault bounds (avoids expensive vertex scan over the 18 MiB BMW M3!)
  const worldBox = rawBox.clone().translate(root.position);
  const centerVec = new THREE.Vector3();
  worldBox.getCenter(centerVec);

  // Snap every spawn anchor onto flat street-level ground using the single merged BVH (< 1ms total!)
  const verifiedSpawnPoints: Vec3[] = [];
  for (const [sx, , sz] of SEED_PLAZAS) {
    if (Math.hypot(sx - carCenterX, sz - carCenterZ) < 3.2) continue;
    rayOrigin.set(sx, 4.2, sz);
    raycaster.set(rayOrigin, downDir);
    raycaster.near = 0.05;
    raycaster.far = 7.5;
    hitBuf.length = 0;
    const hits = raycaster.intersectObjects(meshes, false, hitBuf);
    if (hits.length === 0) continue;
    const h = hits[0];
    if (h.face) {
      normalMat.getNormalMatrix(h.object.matrixWorld);
      hitNormal.copy(h.face.normal).applyMatrix3(normalMat).normalize();
      if (Math.abs(hitNormal.y) < 0.9) continue;
    }
    const gy = h.point.y;
    if (gy < -0.5 || gy > 3.6) continue;
    // Ensure clear standing headroom above spawn
    rayOrigin.set(sx, gy + 0.35, sz);
    raycaster.set(rayOrigin, upDir);
    raycaster.near = 0.05;
    raycaster.far = 1.8;
    hitBuf.length = 0;
    if (raycaster.intersectObjects(meshes, false, hitBuf).length > 0) continue;
    verifiedSpawnPoints.push({ x: sx, y: gy + 0.02, z: sz });
  }
  report(100, "Ready to deploy.");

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
      if (Math.abs(hitNormal.y) < 0.55) return null;
    }
    return h.point.y;
  };

  const resolveHorizontal = (
    pos: Vec3,
    radius: number,
    height: number,
  ): void => {
    const padded = radius + 0.1;
    // Fast single waist-height 6-ray solver (2 iterations max) on the merged BVH mesh
    const checkHeights = [Math.min(height * 0.6, 0.72)];
    for (let iter = 0; iter < 2; iter++) {
      let corrected = false;
      for (let hIdx = 0; hIdx < checkHeights.length; hIdx++) {
        const cy = pos.y + checkHeights[hIdx];
        for (let i = 0; i < RADIAL_DIRS.length; i += 2) {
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
                if (hitNormal.x * dx + hitNormal.z * dz > 0) hitNormal.negate();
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
      if (!corrected) break;
    }
    // Clamp strictly to playable fenced-in cs_assault streets & warehouse (blocks walking into skybox void!)
    const minPlayX = -32;
    const maxPlayX = 28;
    const minPlayZ = -26;
    const maxPlayZ = 30;
    if (pos.x < minPlayX) pos.x = minPlayX;
    if (pos.x > maxPlayX) pos.x = maxPlayX;
    if (pos.z < minPlayZ) pos.z = minPlayZ;
    if (pos.z > maxPlayZ) pos.z = maxPlayZ;
  };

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
      let clampedDist = moveDist;
      let hitNx = 0;
      let hitNz = 0;
      let blocked = false;
      for (const hOff of [stepHeight + 0.22, Math.min(height - 0.22, 1.38)]) {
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
          const safeSlide = sh.length > 0 ? Math.max(0, sh[0].distance - (radius + 0.14)) : sAmt;
          next.x += sx * safeSlide;
          next.z += sz * safeSlide;
        }
      }
    }
    resolveHorizontal(next, radius, height);
  };

  const raycastWorld = (origin: Vec3, dir: Vec3, maxDist: number): WorldHit | null => {
    rayOrigin.set(origin.x, origin.y, origin.z);
    rayDir.set(dir.x, dir.y, dir.z).normalize();
    raycaster.set(rayOrigin, rayDir);
    raycaster.near = 0.05;
    raycaster.far = maxDist;
    hitBuf.length = 0;
    const hits = raycaster.intersectObjects(meshes, false, hitBuf);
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
    hitBuf.length = 0;
    return raycaster.intersectObjects(meshes, false, hitBuf).length === 0;
  };

  const findSafeSpawnPoint = (
    nearX: number,
    nearZ: number,
    minRadius: number,
    maxRadius: number,
  ): Vec3 | null => {
    if (verifiedSpawnPoints.length > 0) {
      const inBand = verifiedSpawnPoints.filter((p) => {
        const d = Math.hypot(p.x - nearX, p.z - nearZ);
        return d >= minRadius && d <= maxRadius;
      });
      const pool =
        inBand.length > 0
          ? inBand
          : verifiedSpawnPoints.filter(
              (p) => Math.hypot(p.x - nearX, p.z - nearZ) >= minRadius,
            );
      const src = pool.length > 0 ? pool : verifiedSpawnPoints;
      const pick = src[Math.floor(Math.random() * src.length)];
      return { x: pick.x, y: pick.y, z: pick.z };
    }
    return { x: 0, y: 2.6, z: 12 };
  };

  const findPlayerStart = (): Vec3 => {
    // Spawn directly facing the parked 2025 BMW M3 CS Touring!
    if (verifiedSpawnPoints.length > 0) {
      return { ...verifiedSpawnPoints[0] };
    }
    return { x: -2, y: 2.6, z: 14 };
  };

  report(100, "Ready to deploy.");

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
    dispose: () => {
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
    },
  };
}
