// Pure collision, movement & raycast math for Constant-Strike 2.
// Zero React, DOM, or Three.js imports.

import type { AABB, Dust2MapData, Vec3 } from "./types.ts";

export const PLAYER_HEIGHT = 1.75;
export const PLAYER_EYE_HEIGHT = 1.6;
export const PLAYER_CROUCH_HEIGHT = 1.15;
export const PLAYER_CROUCH_EYE = 1.05;
export const PLAYER_RADIUS = 0.38;
export const STEP_HEIGHT = 0.42;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Returns the highest walkable ground surface at (x, z) reachable from height `y`
 * (allowing steps up to STEP_HEIGHT and smooth SlopeRamp surfaces).
 */
export function getGroundHeightAt(
  map: Dust2MapData,
  x: number,
  y: number,
  z: number,
  radius = 0.2,
): number {
  let groundY = 0;

  // Check collidable blocks (floors, platforms, crates below step height)
  for (let i = 0; i < map.blocks.length; i++) {
    const b = map.blocks[i];
    if (b.collidable === false) continue;
    const a = b.aabb;
    if (a.maxY > y + STEP_HEIGHT) continue;
    if (
      x + radius > a.minX &&
      x - radius < a.maxX &&
      z + radius > a.minZ &&
      z - radius < a.maxZ
    ) {
      if (a.maxY > groundY) groundY = a.maxY;
    }
  }

  // Check walkable slope ramps
  const pad = radius * 0.35;
  for (let i = 0; i < map.ramps.length; i++) {
    const r = map.ramps[i];
    if (
      x >= r.minX - pad &&
      x <= r.maxX + pad &&
      z >= r.minZ - pad &&
      z <= r.maxZ + pad
    ) {
      const t =
        r.axis === "x"
          ? clamp((x - r.minX) / Math.max(0.001, r.maxX - r.minX), 0, 1)
          : clamp((z - r.minZ) / Math.max(0.001, r.maxZ - r.minZ), 0, 1);
      const rampY = r.startY + (r.endY - r.startY) * t;
      if (rampY <= y + STEP_HEIGHT + 0.18 && rampY > groundY) {
        groundY = rampY;
      }
    }
  }

  return groundY;
}

/**
 * Resolves cylinder (circle in XZ, vertical [y, y+height]) against all solid blocks
 * with 3 iterations so wall sliding and corners never snag.
 */
export function resolveHorizontalCollision(
  map: Dust2MapData,
  pos: Vec3,
  radius: number,
  height: number,
): Vec3 {
  let x = pos.x;
  const y = pos.y;
  let z = pos.z;

  const rSq = radius * radius;

  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < map.blocks.length; i++) {
      const b = map.blocks[i];
      if (b.collidable === false) continue;
      const a = b.aabb;

      // Ignore blocks below step height or above head
      if (a.maxY <= y + STEP_HEIGHT) continue;
      if (a.minY >= y + height) continue;

      const closestX = clamp(x, a.minX, a.maxX);
      const closestZ = clamp(z, a.minZ, a.maxZ);
      const dx = x - closestX;
      const dz = z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= rSq) continue;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      } else {
        // Center is inside AABB — push out along shallowest axis
        const penLeft = x - a.minX;
        const penRight = a.maxX - x;
        const penFront = z - a.minZ;
        const penBack = a.maxZ - z;
        const minPen = Math.min(penLeft, penRight, penFront, penBack);
        if (minPen === penLeft) x = a.minX - radius;
        else if (minPen === penRight) x = a.maxX + radius;
        else if (minPen === penFront) z = a.minZ - radius;
        else z = a.maxZ + radius;
      }
    }

    // Clamp to map bounds
    x = clamp(x, map.bounds.minX + radius, map.bounds.maxX - radius);
    z = clamp(z, map.bounds.minZ + radius, map.bounds.maxZ - radius);
  }

  return { x, y, z };
}

/**
 * Sub-stepped entity movement with horizontal sliding, ramp/step climbing,
 * ceiling bump, and grounded check.
 */
export function moveEntityWithCollision(
  map: Dust2MapData,
  pos: Vec3,
  vel: Vec3,
  radius: number,
  height: number,
  dt: number,
): { pos: Vec3; grounded: boolean } {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  const totalHoriz = Math.hypot(vel.x, vel.z) * safeDt;
  const steps = Math.max(1, Math.min(6, Math.ceil(totalHoriz / 0.25)));
  const subDt = safeDt / steps;

  let cur: Vec3 = { x: pos.x, y: pos.y, z: pos.z };
  let grounded = false;

  for (let s = 0; s < steps; s++) {
    // Horizontal move + slide
    const nextH = resolveHorizontalCollision(
      map,
      {
        x: cur.x + vel.x * subDt,
        y: cur.y,
        z: cur.z + vel.z * subDt,
      },
      radius,
      height,
    );

    let nextY = cur.y + vel.y * subDt;

    // Ceiling check when moving upward
    if (vel.y > 0) {
      for (let i = 0; i < map.blocks.length; i++) {
        const b = map.blocks[i];
        if (b.collidable === false || b.isFloor) continue;
        const a = b.aabb;
        if (
          nextH.x + radius > a.minX &&
          nextH.x - radius < a.maxX &&
          nextH.z + radius > a.minZ &&
          nextH.z - radius < a.maxZ
        ) {
          if (cur.y + height <= a.minY + 0.05 && nextY + height > a.minY) {
            nextY = a.minY - height;
            vel.y = 0;
          }
        }
      }
    }

    // Ground & ramp snap
    const groundY = getGroundHeightAt(map, nextH.x, cur.y, nextH.z, radius);
    if (nextY <= groundY) {
      nextY = groundY;
      grounded = true;
    } else if (vel.y <= 0 && nextY - groundY <= 0.08) {
      // Smoothly stick to downward ramps
      nextY = groundY;
      grounded = true;
    } else {
      grounded = false;
    }

    cur = { x: nextH.x, y: nextY, z: nextH.z };
  }

  return { pos: cur, grounded };
}

/**
 * Fast slab-method ray vs AABB intersection test.
 * Assumes `dir` is normalized (or returns parametric distance along `dir`).
 */
export function raycastAABB(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  box: AABB,
): { dist: number; normal: Vec3 } | null {
  let tMin = 0;
  let tMax = maxDist;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (box.minX - origin.x) * inv;
    let t2 = (box.maxX - origin.x) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = sign;
      ny = 0;
      nz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (box.minY - origin.y) * inv;
    let t2 = (box.maxY - origin.y) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0;
      ny = sign;
      nz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * inv;
    let t2 = (box.maxZ - origin.z) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0;
      ny = 0;
      nz = sign;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (tMin < 0 || tMin > maxDist) return null;
  return { dist: tMin, normal: { x: nx, y: ny, z: nz } };
}

/**
 * Raycast against all collidable world blocks (ignores collidable === false).
 */
export function raycastWorld(
  map: Dust2MapData,
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
): { dist: number; point: Vec3; normal: Vec3; blockId: string } | null {
  let closestDist = maxDist;
  let closestNormal: Vec3 | null = null;
  let closestId = "";

  for (let i = 0; i < map.blocks.length; i++) {
    const b = map.blocks[i];
    if (b.collidable === false) continue;
    const hit = raycastAABB(origin, dir, closestDist, b.aabb);
    if (hit && hit.dist < closestDist) {
      closestDist = hit.dist;
      closestNormal = hit.normal;
      closestId = b.id;
    }
  }

  if (!closestNormal) return null;
  return {
    dist: closestDist,
    point: {
      x: origin.x + dir.x * closestDist,
      y: origin.y + dir.y * closestDist,
      z: origin.z + dir.z * closestDist,
    },
    normal: closestNormal,
    blockId: closestId,
  };
}

/**
 * Crisp CS-style zombie hit detection: checks head sphere FIRST, then body AABB.
 */
export function raycastZombieHit(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  zPos: Vec3,
  radius: number,
  height: number,
  headY: number,
  headRadius: number,
): { dist: number; headshot: boolean; point: Vec3 } | null {
  // 1. Head sphere check (slightly generous CS-feel hit detection)
  const hcx = zPos.x;
  const hcy = zPos.y + headY;
  const hcz = zPos.z;
  const ocx = origin.x - hcx;
  const ocy = origin.y - hcy;
  const ocz = origin.z - hcz;
  const b = ocx * dir.x + ocy * dir.y + ocz * dir.z;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - headRadius * headRadius;
  const disc = b * b - c;

  if (disc >= 0) {
    const sqrtDisc = Math.sqrt(disc);
    const t = -b - sqrtDisc >= 0 ? -b - sqrtDisc : -b + sqrtDisc;
    if (t >= 0 && t <= maxDist) {
      return {
        dist: t,
        headshot: true,
        point: {
          x: origin.x + dir.x * t,
          y: origin.y + dir.y * t,
          z: origin.z + dir.z * t,
        },
      };
    }
  }

  // 2. Body box check
  const bodyBox: AABB = {
    minX: zPos.x - radius,
    minY: zPos.y,
    minZ: zPos.z - radius,
    maxX: zPos.x + radius,
    maxY: zPos.y + height,
    maxZ: zPos.z + radius,
  };
  const bodyHit = raycastAABB(origin, dir, maxDist, bodyBox);
  if (bodyHit) {
    return {
      dist: bodyHit.dist,
      headshot: false,
      point: {
        x: origin.x + dir.x * bodyHit.dist,
        y: origin.y + dir.y * bodyHit.dist,
        z: origin.z + dir.z * bodyHit.dist,
      },
    };
  }

  return null;
}
