import { getGroundHeightAt, resolveHorizontalCollision } from "../../cs2/engine/collision.ts";
import type { Dust2MapData, MapBlock, Vec3 } from "../../cs2/engine/types.ts";

export const SCORE_LIMIT = 20;
export const MATCH_DURATION = 180;
export const RELAY_DURATION = 18;
export const RELAY_TICK = 1.6;
export const RELAY_RADIUS = 3.5;

export const RELAYS = [
  { name: "North Freight", x: -12, y: 0, z: -11 },
  { name: "Transfer Deck", x: 0, y: 1.8, z: 0 },
  { name: "South Loading", x: 12, y: 0, z: 11 },
] as const;

export function isOnRelay(pos: Vec3, relay: Vec3): boolean {
  return Math.abs(pos.y - relay.y) <= 0.65 &&
    Math.hypot(pos.x - relay.x, pos.z - relay.z) <= RELAY_RADIUS;
}

export type YardSurface = "asphalt" | "concrete" | "teal" | "rust" | "steel" | "grating";
type YardBlock = MapBlock & { surface: YardSurface };

const blocks: YardBlock[] = [];
function block(id: string, surface: YardSurface, x: number, z: number, width: number, depth: number, top: number, base = 0) {
  blocks.push({
    id, surface, materialId: "concrete_trim",
    aabb: {
      minX: x - width / 2, maxX: x + width / 2,
      minY: base, maxY: top,
      minZ: z - depth / 2, maxZ: z + depth / 2,
    },
  });
}

block("yard", "asphalt", 0, 0, 48, 40, 0, -0.6);
block("north-parapet", "concrete", 0, -19.7, 48, 0.6, 2.2);
block("south-parapet", "concrete", 0, 19.7, 48, 0.6, 2.2);
block("west-parapet", "concrete", -23.7, 0, 0.6, 40, 2.2);
block("east-parapet", "concrete", 23.7, 0, 0.6, 40, 2.2);

block("transfer-deck", "grating", 0, 0, 10, 8, 1.8);
block("north-rail", "steel", 0, -3.9, 7, 0.2, 2.7, 1.8);
block("south-rail", "steel", 0, 3.9, 7, 0.2, 2.7, 1.8);
for (const side of [-1, 1]) {
  for (let step = 0; step < 6; step++) {
    block(`stair-${side}-${step}`, "grating", side * (5.4 + step * 0.8), 0, 0.8, 3.4, (6 - step) * 0.3);
  }
}

// Break up long shots while leaving a loop around every large obstacle.
block("freight-west", "teal", -16, -3.7, 7.6, 2.7, 2.7);
block("freight-east", "rust", 16, 3.7, 7.6, 2.7, 2.7);
block("freight-north", "rust", 7, -9.4, 3, 8.4, 2.8);
block("freight-south", "teal", -7, 9.4, 3, 8.4, 2.8);
block("north-stacks", "steel", 16, -14, 5.4, 3, 2.4);
block("south-stacks", "steel", -16, 14, 5.4, 3, 2.4);
block("north-baffle", "concrete", -13.5, -15.5, 5, 0.75, 1.25);
block("south-baffle", "concrete", 13.5, 15.5, 5, 0.75, 1.25);
block("west-baffle", "concrete", -20.7, 6.8, 0.8, 4.4, 1.15);
block("east-baffle", "concrete", 20.7, -6.8, 0.8, 4.4, 1.15);
block("north-generator", "teal", -2.4, -12.8, 2.8, 2.9, 1.6);
block("south-generator", "rust", 2.4, 12.8, 2.8, 2.9, 1.6);

export const YARD_SPAWNS: readonly Vec3[] = [
  { x: -21, y: 0, z: -16 }, { x: 21, y: 0, z: 16 },
  { x: -21, y: 0, z: 12 }, { x: 21, y: 0, z: -12 },
  { x: -4, y: 0, z: -17 }, { x: 4, y: 0, z: 17 },
  { x: 12, y: 0, z: -17 }, { x: -12, y: 0, z: 17 },
  { x: -12, y: 0, z: 7 }, { x: 12, y: 0, z: -7 },
  { x: -20, y: 0, z: -0.5 }, { x: 20, y: 0, z: 0.5 },
];

export const SWITCHYARD = {
  name: "Switchyard",
  bounds: { minX: -23.4, minY: 0, minZ: -19.4, maxX: 23.4, maxY: 4, maxZ: 19.4 },
  playerSpawn: YARD_SPAWNS[0],
  playerSpawnYaw: 0,
  blocks,
  ramps: [],
  zones: [],
  navNodes: [],
  spawnGates: [],
  props: [],
} satisfies Dust2MapData;

// Navigation shares the movement collision rules, including the stair height.
function walkable(from: Vec3, to: Vec3): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.22));
  let y = from.y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const resolved = resolveHorizontalCollision(SWITCHYARD, { x, y, z }, 0.38, 1.08);
    if (Math.hypot(resolved.x - x, resolved.z - z) > 0.01) return false;
    y = getGroundHeightAt(SWITCHYARD, x, y, z, 0.28);
  }
  return Math.abs(y - to.y) < 0.25;
}

const waypoints: readonly Vec3[] = [
  ...RELAYS, ...YARD_SPAWNS,
  ...[-1, 1].flatMap((side) => [
    { x: side * 11, y: 0, z: 0 },
    { x: side * 7.4, y: 1.2, z: 0 },
    { x: side * 4, y: 1.8, z: 0 },
    { x: side * 11, y: 0, z: -side * 6 },
    { x: side * 10.8, y: 0, z: side * 6 },
    { x: side * 17, y: 0, z: -side * 8 },
    { x: side * 16, y: 0, z: side * 8 },
    { x: side * 3.5, y: 0, z: -side * 8 },
    { x: side * 2, y: 0, z: side * 8 },
    { x: side * 1.5, y: 0, z: -side * 16 },
    { x: side * 21, y: 0, z: side * 7 },
  ]),
];

export function createRelayNavigation() {
  const distances = waypoints.map((from, i) => waypoints.map((to, j) => {
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    return i === j || (dist <= 13 && walkable(from, to)) ? dist : Infinity;
  }));

  // Shortest paths between the authored waypoints.
  for (let via = 0; via < waypoints.length; via++) {
    for (let from = 0; from < waypoints.length; from++) {
      for (let to = 0; to < waypoints.length; to++) {
        distances[from][to] = Math.min(distances[from][to], distances[from][via] + distances[via][to]);
      }
    }
  }

  return (from: Vec3, relayIndex: number): Vec3 => {
    const goal = RELAYS[relayIndex];
    if (walkable(from, goal)) return goal;
    let best = goal as Vec3;
    let bestDist = Infinity;
    for (const [index, candidate] of waypoints.entries()) {
      const approach = Math.hypot(candidate.x - from.x, candidate.z - from.z);
      const total = approach + distances[index][relayIndex];
      if (approach < 0.45 || total >= bestDist || !walkable(from, candidate)) continue;
      bestDist = total;
      best = candidate;
    }
    return best;
  };
}
