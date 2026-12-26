// Pure A* nav-graph pathfinding and line-of-sight checks for Constant-Strike 2.
// Zero React, DOM, or Three.js imports.

import { raycastWorld } from "./collision.ts";
import type { Dust2MapData, NavNode, Vec3 } from "./types.ts";

function dist3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Returns the ID of the nearest NavNode to `pos` by Euclidean distance.
 */
export function findNearestNavNode(map: Dust2MapData, pos: Vec3): number {
  const nodes = map.navNodes;
  if (nodes.length === 0) return -1;

  let bestId = nodes[0].id;
  let bestDistSq = Infinity;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const dx = n.pos.x - pos.x;
    const dy = (n.pos.y - pos.y) * 1.5; // slight vertical preference for same-floor nodes
    const dz = n.pos.z - pos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = n.id;
    }
  }

  return bestId;
}

/**
 * A* pathfinding across `map.navNodes` using Euclidean heuristic.
 * Returns an ordered array of node IDs from `startNodeId` to `goalNodeId` (inclusive),
 * or an empty array if unreachable.
 */
export function findPath(
  map: Dust2MapData,
  startNodeId: number,
  goalNodeId: number,
): number[] {
  if (startNodeId === goalNodeId) return [startNodeId];

  const byId = new Map<number, NavNode>();
  for (let i = 0; i < map.navNodes.length; i++) {
    const n = map.navNodes[i];
    byId.set(n.id, n);
  }

  const start = byId.get(startNodeId);
  const goal = byId.get(goalNodeId);
  if (!start || !goal) return [];

  const openSet = new Set<number>([startNodeId]);
  const cameFrom = new Map<number, number>();
  const gScore = new Map<number, number>([[startNodeId, 0]]);
  const fScore = new Map<number, number>([[startNodeId, dist3(start.pos, goal.pos)]]);

  while (openSet.size > 0) {
    let currentId = -1;
    let lowestF = Infinity;
    for (const id of openSet) {
      const f = fScore.get(id) ?? Infinity;
      if (f < lowestF) {
        lowestF = f;
        currentId = id;
      }
    }

    if (currentId === -1) break;
    if (currentId === goalNodeId) {
      const path: number[] = [currentId];
      let cur = currentId;
      while (cameFrom.has(cur)) {
        cur = cameFrom.get(cur)!;
        path.push(cur);
      }
      path.reverse();
      return path;
    }

    openSet.delete(currentId);
    const current = byId.get(currentId);
    if (!current) continue;
    const currentG = gScore.get(currentId) ?? Infinity;

    for (let i = 0; i < current.neighbors.length; i++) {
      const neighborId = current.neighbors[i];
      const neighbor = byId.get(neighborId);
      if (!neighbor) continue;

      const tentativeG = currentG + dist3(current.pos, neighbor.pos);
      if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
        cameFrom.set(neighborId, currentId);
        gScore.set(neighborId, tentativeG);
        fScore.set(neighborId, tentativeG + dist3(neighbor.pos, goal.pos));
        openSet.add(neighborId);
      }
    }
  }

  return [];
}

/**
 * Returns true if no solid world block occludes the line segment from `from` to `to`.
 */
export function hasLineOfSight(
  map: Dust2MapData,
  from: Vec3,
  to: Vec3,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 1e-4) return true;

  const dir: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
  const hit = raycastWorld(map, from, dir, dist - 0.05);
  return hit === null;
}
