// Dust II-inspired tactical arena map for Constant-Strike 2.
// Pure TypeScript — zero React, DOM, or Three.js imports.

import type {
  Dust2MapData,
  MapBlock,
  MapProp,
  MapZone,
  MapZoneId,
  MaterialId,
  NavNode,
  SlopeRamp,
  SpawnGate,
} from "./types.ts";

function wall(
  id: string,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  materialId: MaterialId = "sandstone_wall",
  opts: Partial<MapBlock> = {},
): MapBlock {
  return {
    id,
    aabb: { minX, minY, minZ, maxX, maxY, maxZ },
    materialId,
    castShadow: opts.castShadow ?? true,
    receiveShadow: opts.receiveShadow ?? true,
    isCrate: opts.isCrate,
    isDoor: opts.isDoor,
    isFloor: opts.isFloor,
    collidable: opts.collidable ?? true,
    uvScale: opts.uvScale,
  };
}

function crate(
  id: string,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): MapBlock {
  return wall(id, minX, maxX, minY, maxY, minZ, maxZ, "crate_wood", {
    isCrate: true,
    castShadow: true,
    receiveShadow: true,
  });
}

function door(
  id: string,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): MapBlock {
  return wall(id, minX, maxX, minY, maxY, minZ, maxZ, "metal_door", {
    isDoor: true,
    castShadow: true,
    receiveShadow: true,
  });
}

function floorSlab(
  id: string,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  materialId: MaterialId = "dust_ground",
): MapBlock {
  return wall(id, minX, maxX, minY, maxY, minZ, maxZ, materialId, {
    isFloor: true,
    castShadow: false,
    receiveShadow: true,
  });
}

const BLOCKS: MapBlock[] = [
  // =========================================================================
  // MAIN GROUND & PERIMETER ENCLOSURE (110m x 110m, x: -55..55, z: -55..55)
  // =========================================================================
  floorSlab("ground_main", -55, 55, -1.0, 0.0, -55, 55, "dust_ground"),

  // Outer perimeter walls (8m high so player can never leave)
  wall("perim_north", -55, 55, 0, 8, -55, -52, "sandstone_wall", { uvScale: [12, 2] }),
  wall("perim_south", -55, 55, 0, 8, 52, 55, "sandstone_wall", { uvScale: [12, 2] }),
  wall("perim_west", -55, -52, 0, 8, -52, 52, "sandstone_wall", { uvScale: [12, 2] }),
  wall("perim_east", 52, 55, 0, 8, -52, 52, "sandstone_wall", { uvScale: [12, 2] }),

  // Decorative higher skyline parapets behind perimeter
  wall("skyline_n1", -48, -18, 8, 12, -55, -53, "sandstone_plaster", { castShadow: false }),
  wall("skyline_n2", 12, 46, 8, 11.5, -55, -53, "sandstone_plaster", { castShadow: false }),
  wall("skyline_e1", 53, 55, 8, 11, -38, -8, "sandstone_plaster", { castShadow: false }),
  wall("skyline_w1", -55, -53, 8, 12, -26, 12, "sandstone_plaster", { castShadow: false }),
  wall("skyline_s1", -24, 24, 8, 10.5, 53, 55, "sandstone_plaster", { castShadow: false }),

  // =========================================================================
  // T SPAWN (south, z: 28..48, x: -24..24) — open tactical plaza
  // =========================================================================
  // Decorative low ledge/planter walls in back corners (plenty of kiting room)
  wall("t_spawn_trim_w", -26, -18, 0, 1.0, 44, 48, "concrete_trim"),
  wall("t_spawn_trim_e", 18, 26, 0, 1.0, 44, 48, "concrete_trim"),
  // Subtle paving strip across T Spawn
  floorSlab("t_spawn_paving", -16, 16, 0.0, 0.04, 30, 46, "tile_floor"),
  // Cover crates at far south side (player spawns at 0,0.1,32 facing north -Z)
  crate("t_spawn_crate_sw", -14, -11.5, 0, 1.4, 40, 42.5),
  crate("t_spawn_crate_se", 11.5, 14, 0, 1.4, 40, 42.5),

  // =========================================================================
  // TOP MID -> MID (central corridor with double-door chokepoint & Xbox)
  // =========================================================================
  // West divider separating Mid from Upper/Lower Tunnels (leaves Lower Tun opening z: -8..-2)
  wall("mid_wall_w_south", -13, -10, 0, 5.5, 2, 26, "sandstone_wall"),
  wall("mid_wall_w_north", -13, -10, 0, 5.5, -18, -8, "sandstone_wall"),
  // Arch lintel over Lower Tunnels -> Mid entrance
  wall("mid_lower_lintel", -13, -10, 3.8, 5.5, -8, 2, "sandstone_plaster"),

  // East divider separating Mid from Outside Long / Long A (leaves Catwalk opening z: -16..-8)
  wall("mid_wall_e_south", 10, 13, 0, 5.5, 10, 26, "sandstone_wall"),
  wall("mid_wall_e_mid", 10, 13, 0, 5.5, -6, 10, "sandstone_wall"),
  // Arch corner between Top Mid and Outside Long (open path around z: 26..36)

  // Mid Double Doors at z = -18 (iconic central duel spot, 4.4m gap in center!)
  wall("mid_doors_frame_w", -10, -5.2, 0, 5.8, -19.2, -17.0, "sandstone_wall"),
  wall("mid_doors_frame_e", 5.2, 10, 0, 5.8, -19.2, -17.0, "sandstone_wall"),
  wall("mid_doors_lintel", -5.2, 5.2, 4.2, 5.8, -19.2, -17.0, "sandstone_plaster"),
  door("mid_door_left", -5.2, -2.2, 0, 4.0, -18.4, -17.6),
  door("mid_door_right", 2.2, 5.2, 0, 4.0, -18.4, -17.6),

  // Iconic Xbox crate in Mid (jumpable at 0.95m next to Catwalk ramp)
  crate("mid_xbox", 3.5, 6.5, 0, 0.95, -5.5, -2.5),
  // Extra tactical cover crates in Top Mid & Mid
  crate("top_mid_crate", -6.5, -4.0, 0, 1.35, 18, 20.5),
  crate("mid_palm_box", -8.5, -6.5, 0, 1.2, 6, 8),

  // Palm / Mid asphalt road strip
  floorSlab("mid_road", -9.5, 9.5, 0.0, 0.03, -36, 26, "asphalt_dark"),

  // =========================================================================
  // OUTSIDE LONG & LONG DOORS (southeast) -> LONG A (east lane) -> PIT
  // =========================================================================
  // Divider between Outside Long & T Spawn corner (wide open south approach z: 32..46)
  wall("long_south_corner", 13, 21, 0, 5.0, 24, 27, "sandstone_wall"),
  // Long Doors building facade at z = 24..26 (wide 5.2m center gap for smooth kiting)
  wall("long_doors_w", 21, 25.5, 0, 6.0, 23, 26, "sandstone_wall"),
  wall("long_doors_e", 34.5, 52, 0, 6.0, 23, 26, "sandstone_wall"),
  wall("long_doors_lintel", 25.5, 34.5, 4.4, 6.0, 23, 26, "sandstone_plaster"),
  door("long_door_left", 25.5, 27.6, 0, 4.1, 24.1, 24.9),
  door("long_door_right", 32.4, 34.5, 0, 4.1, 24.1, 24.9),

  // Blue/concrete corner cover outside Long Doors
  crate("outside_long_crate", 17.5, 20.0, 0, 1.4, 31, 33.5),

  // Long A West Wall (separates Long A from Catwalk / Mid)
  wall("long_a_wall_w", 24, 27, 0, 5.5, -6, 18, "sandstone_wall"),
  // Decorative overhang trim along Long A east wall
  wall("long_a_e_trim", 50.5, 52, 0, 4.8, -16, 20, "sandstone_plaster"),

  // Long A cover crates (authentic car/long corner feel)
  crate("long_a_crate_1", 30.5, 33.0, 0, 1.45, 4, 6.5),
  crate("long_a_crate_2", 33.0, 35.0, 0, 1.2, 4.5, 6.5),
  crate("long_a_corner_box", 27.2, 29.8, 0, 1.4, -4.5, -2.0),

  // Pit elevated lip in SE Long A (y = 0.85, ramp along z from 10..15)
  floorSlab("pit_platform", 41, 51.5, 0.0, 0.85, 14.5, 22.8, "sandstone_plaster"),
  // Low defensive rim at Pit edge for classic Dust II head-peek feel
  wall("pit_low_wall", 40.5, 41.2, 0, 1.15, 16.5, 22.5, "concrete_trim"),

  // Long A asphalt strip
  floorSlab("long_road", 27.5, 50.5, 0.0, 0.03, -6, 22.8, "asphalt_dark"),

  // =========================================================================
  // A SITE (northeast elevated platform, x: 24..51.5, z: -51.5..-20, y: 1.6)
  // =========================================================================
  floorSlab("a_site_platform", 24, 51.5, 0.0, 1.6, -51.5, -20, "tile_floor"),
  // Goose corner trim & graffiti backing wall
  wall("a_site_goose_wall", 44, 52, 1.6, 6.5, -52, -49.5, "sandstone_plaster"),
  wall("a_site_ramp_rail", 24, 31.8, 1.6, 2.55, -20.6, -19.8, "concrete_trim"),

  // Iconic A Site wooden crate stacks (default, ninja, triple stack)
  crate("a_site_crate_d1", 31.5, 34.0, 1.6, 3.1, -34.0, -31.5),
  crate("a_site_crate_d2", 31.5, 34.0, 1.6, 3.1, -36.6, -34.1),
  crate("a_site_crate_top", 31.5, 34.0, 3.1, 4.5, -35.3, -32.8),
  crate("a_site_crate_goose", 45.5, 48.0, 1.6, 3.1, -46.5, -44.0),
  crate("a_site_crate_front", 38.5, 41.0, 1.6, 3.0, -28.0, -25.5),
  crate("a_site_crate_ct", 27.0, 29.5, 1.6, 3.0, -45.5, -43.0),

  // =========================================================================
  // CATWALK / SHORT A (elevated walkway connecting Mid up to A Site)
  // =========================================================================
  // High Catwalk landing deck (y = 1.6) connecting smoothly to A Site at x=24
  floorSlab("catwalk_deck", 18, 24, 0.0, 1.6, -20, -6.5, "tile_floor"),
  // Side parapet along Catwalk edge overlooking Mid/CT Mid
  wall("catwalk_rail_n", 18, 24, 1.6, 2.5, -20.5, -19.8, "concrete_trim"),
  wall("catwalk_rail_s", 13, 24, 1.6, 2.5, -6.5, -5.8, "concrete_trim"),
  // Cover box on Catwalk turn
  crate("catwalk_box", 21.2, 23.6, 1.6, 3.0, -10.5, -8.0),

  // =========================================================================
  // CT SPAWN & CT MID (north-central, connects Mid Doors, A Site, B Doors)
  // =========================================================================
  floorSlab("ct_spawn_paving", -16, 18, 0.0, 0.04, -50, -32, "tile_floor"),
  // Cover wall / arch pillar between CT Spawn and A Site CT ramp
  wall("ct_a_pillar", 14, 18, 0, 5.5, -46, -42, "sandstone_wall"),
  // CT Mid crate cover
  crate("ct_mid_crate", -4.5, -2.0, 0, 1.4, -34, -31.5),
  crate("ct_spawn_crate", 6.0, 8.5, 0, 1.35, -46.5, -44.0),

  // =========================================================================
  // UPPER TUNNELS (west-south, x: -50..-14, z: -4..26) & LOWER TUNNELS
  // =========================================================================
  // East wall separating Upper Tunnels from Top Mid (already have mid_wall_w_south at x=-13..-10)
  // South wall of Upper Tunnels with wide doorway from T Spawn (opening x: -34..-22)
  wall("utun_south_w", -52, -34, 0, 5.5, 23, 26, "sandstone_wall"),
  wall("utun_south_e", -22, -13, 0, 5.5, 23, 26, "sandstone_wall"),
  wall("utun_south_lintel", -34, -22, 4.0, 5.5, 23, 26, "sandstone_plaster"),

  // North wall of Upper Tunnels opening to B Site (opening x: -40..-30)
  wall("utun_north_w", -52, -40, 0, 5.5, -8, -5, "sandstone_wall"),
  wall("utun_north_e", -30, -21, 0, 5.5, -8, -5, "sandstone_wall"),
  wall("utun_north_lintel", -40, -30, 4.0, 5.5, -8, -5, "sandstone_plaster"),

  // Interior pillar dividing Upper Tunnels into classic twin arches
  wall("utun_pillar", -31, -27, 0, 5.5, 8, 12, "sandstone_wall"),
  // Divider between Upper and Lower Tunnels (open doorway at z: -4..4)
  wall("ltun_wall_s", -24, -21, 0, 5.5, 4, 23, "sandstone_wall"),
  // Cover crate inside Upper Tunnels
  crate("utun_crate", -43, -40.5, 0, 1.4, 4, 6.5),
  crate("ltun_crate", -19, -16.8, 0, 1.25, -4, -1.8),

  // Partial terracotta/plaster roof strip over tunnel entrance (high enough to never clip)
  wall("utun_roof_trim", -52, -24, 5.5, 6.6, 12, 23, "terracotta_roof", { castShadow: true }),

  // =========================================================================
  // B SITE (northwest, x: -51.5..-21, z: -51.5..-8) & B DOORS
  // =========================================================================
  // Back platform (y = 1.2)
  floorSlab("b_back_plat", -51.5, -35, 0.0, 1.2, -51.5, -36, "tile_floor"),
  // East wall separating B Site from CT Mid with wide B Doors gap (z: -34..-24)
  wall("b_wall_e_north", -21, -18, 0, 6.0, -52, -34, "sandstone_wall"),
  wall("b_wall_e_south", -21, -18, 0, 6.0, -24, -5, "sandstone_wall"),
  wall("b_doors_lintel", -21, -18, 4.3, 6.0, -34, -24, "sandstone_plaster"),
  // Iconic B Double Doors leaves (leaving wide 5.2m center passage)
  door("b_door_north", -20.2, -19.2, 0, 4.0, -34.0, -31.6),
  door("b_door_south", -20.2, -19.2, 0, 4.0, -26.4, -24.0),

  // B Site iconic wooden crate cover
  crate("b_site_crate_mid1", -35.5, -33.0, 0, 1.5, -24.5, -22.0),
  crate("b_site_crate_mid2", -35.5, -33.0, 1.5, 2.85, -24.5, -22.0),
  crate("b_site_crate_car", -45.5, -42.5, 0, 1.4, -18.5, -16.0),
  crate("b_site_crate_plat", -42.5, -40.0, 1.2, 2.65, -43.5, -41.0),
  crate("b_site_crate_door", -27.5, -25.0, 0, 1.4, -33.5, -31.0),
];

const RAMPS: SlopeRamp[] = [
  // A Ramp: Long A (z = -6, y = 0) up to A Site (z = -20, y = 1.6)
  {
    id: "ramp_a_long",
    minX: 32,
    maxX: 48,
    minZ: -20,
    maxZ: -6,
    axis: "z",
    startY: 1.6,
    endY: 0.0,
    materialId: "dust_ground",
  },
  // Catwalk / Short A stairs: Mid (x = 10, y = 0) up to Catwalk deck (x = 18, y = 1.6)
  {
    id: "ramp_catwalk",
    minX: 10,
    maxX: 18,
    minZ: -16.5,
    maxZ: -6.8,
    axis: "x",
    startY: 0.0,
    endY: 1.6,
    materialId: "tile_floor",
  },
  // CT Spawn ramp up to A Site: CT (x = 16, y = 0) up to A Site (x = 24, y = 1.6)
  {
    id: "ramp_ct_a",
    minX: 16,
    maxX: 24,
    minZ: -40,
    maxZ: -28,
    axis: "x",
    startY: 0.0,
    endY: 1.6,
    materialId: "tile_floor",
  },
  // Pit ramp: Long A (z = 9.5, y = 0) up to Pit platform (z = 14.5, y = 0.85)
  {
    id: "ramp_pit",
    minX: 41.5,
    maxX: 50.5,
    minZ: 9.5,
    maxZ: 14.5,
    axis: "z",
    startY: 0.0,
    endY: 0.85,
    materialId: "sandstone_plaster",
  },
  // B Site back platform ramp: B main (x = -29, y = 0) up to back plat (x = -35, y = 1.2)
  {
    id: "ramp_b_plat",
    minX: -35,
    maxX: -29,
    minZ: -45,
    maxZ: -37,
    axis: "x",
    startY: 1.2,
    endY: 0.0,
    materialId: "tile_floor",
  },
];

const ZONES: MapZone[] = [
  { id: "t_spawn", label: "T Spawn", aabb: { minX: -24, minY: 0, minZ: 27, maxX: 24, maxY: 6, maxZ: 52 } },
  { id: "outside_long", label: "Outside Long", aabb: { minX: 13, minY: 0, minZ: 26, maxX: 52, maxY: 6, maxZ: 52 } },
  { id: "long_doors", label: "Long Doors", aabb: { minX: 21, minY: 0, minZ: 18, maxX: 40, maxY: 6, maxZ: 26 } },
  { id: "pit", label: "Pit", aabb: { minX: 40, minY: 0, minZ: 9, maxX: 52, maxY: 6, maxZ: 23 } },
  { id: "long_a", label: "Long A", aabb: { minX: 27, minY: 0, minZ: -6, maxX: 52, maxY: 6, maxZ: 18 } },
  { id: "a_ramp", label: "A Ramp", aabb: { minX: 31, minY: 0, minZ: -20, maxX: 52, maxY: 6, maxZ: -6 } },
  { id: "goose", label: "Goose", aabb: { minX: 42, minY: 0, minZ: -52, maxX: 52, maxY: 6, maxZ: -40 } },
  { id: "a_site", label: "A Site", aabb: { minX: 24, minY: 0, minZ: -52, maxX: 52, maxY: 8, maxZ: -20 } },
  { id: "catwalk", label: "Catwalk", aabb: { minX: 10, minY: 0, minZ: -20, maxX: 24, maxY: 6, maxZ: -6 } },
  { id: "top_mid", label: "Top Mid", aabb: { minX: -10, minY: 0, minZ: 12, maxX: 10, maxY: 6, maxZ: 27 } },
  { id: "mid", label: "Mid", aabb: { minX: -10, minY: 0, minZ: -18, maxX: 10, maxY: 6, maxZ: 12 } },
  { id: "lower_tunnels", label: "Lower Tunnels", aabb: { minX: -24, minY: 0, minZ: -8, maxX: -10, maxY: 6, maxZ: 4 } },
  { id: "upper_tunnels", label: "Upper Tunnels", aabb: { minX: -52, minY: 0, minZ: -6, maxX: -21, maxY: 6, maxZ: 26 } },
  { id: "b_doors", label: "B Doors", aabb: { minX: -24, minY: 0, minZ: -36, maxX: -16, maxY: 6, maxZ: -22 } },
  { id: "b_site", label: "B Site", aabb: { minX: -52, minY: 0, minZ: -52, maxX: -21, maxY: 8, maxZ: -6 } },
  { id: "ct_mid", label: "CT Mid", aabb: { minX: -16, minY: 0, minZ: -34, maxX: 16, maxY: 6, maxZ: -18 } },
  { id: "ct_spawn", label: "CT Spawn", aabb: { minX: -18, minY: 0, minZ: -52, maxX: 24, maxY: 6, maxZ: -34 } },
];

// Connected navigation graph — verified BFS-reachable from every node.
const NAV_NODES: NavNode[] = [
  // T Spawn & South plaza
  { id: 0, pos: { x: 0, y: 0, z: 36 }, neighbors: [1, 2, 3, 24], zone: "t_spawn" },
  { id: 1, pos: { x: -16, y: 0, z: 34 }, neighbors: [0, 17], zone: "t_spawn" },
  { id: 2, pos: { x: 16, y: 0, z: 36 }, neighbors: [0, 3, 4], zone: "outside_long" },
  { id: 3, pos: { x: 0, y: 0, z: 24 }, neighbors: [0, 2, 10], zone: "top_mid" },

  // Outside Long -> Long Doors -> Long A -> Pit -> A Ramp -> A Site
  { id: 4, pos: { x: 30, y: 0, z: 32 }, neighbors: [2, 5], zone: "outside_long" },
  { id: 5, pos: { x: 30, y: 0, z: 20 }, neighbors: [4, 6], zone: "long_doors" },
  { id: 6, pos: { x: 38, y: 0, z: 12 }, neighbors: [5, 7, 8], zone: "long_a" },
  { id: 7, pos: { x: 46, y: 0.85, z: 18 }, neighbors: [6], zone: "pit" },
  { id: 8, pos: { x: 40, y: 0, z: -2 }, neighbors: [6, 9], zone: "long_a" },
  { id: 9, pos: { x: 40, y: 0.8, z: -13 }, neighbors: [8, 13], zone: "a_ramp" },

  // Mid & Mid Doors & Catwalk
  { id: 10, pos: { x: -1, y: 0, z: 8 }, neighbors: [3, 11, 16], zone: "mid" },
  { id: 11, pos: { x: 0, y: 0, z: -8 }, neighbors: [10, 12, 16, 22], zone: "mid" },
  { id: 12, pos: { x: 14, y: 0.8, z: -11.5 }, neighbors: [11, 13], zone: "catwalk" },

  // A Site & Goose
  { id: 13, pos: { x: 34, y: 1.6, z: -26 }, neighbors: [9, 12, 14, 15], zone: "a_site" },
  { id: 14, pos: { x: 44, y: 1.6, z: -42 }, neighbors: [13, 15], zone: "goose" },
  { id: 15, pos: { x: 26, y: 1.6, z: -34 }, neighbors: [13, 14, 23], zone: "a_site" },

  // Lower Tunnels -> Upper Tunnels -> B Site
  { id: 16, pos: { x: -15, y: 0, z: -2 }, neighbors: [10, 11, 18], zone: "lower_tunnels" },
  { id: 17, pos: { x: -28, y: 0, z: 26 }, neighbors: [1, 18], zone: "upper_tunnels" },
  { id: 18, pos: { x: -35, y: 0, z: 12 }, neighbors: [16, 17, 19], zone: "upper_tunnels" },
  { id: 19, pos: { x: -35, y: 0, z: -10 }, neighbors: [18, 20], zone: "b_site" },
  { id: 20, pos: { x: -32, y: 0, z: -30 }, neighbors: [19, 21, 25], zone: "b_site" },
  { id: 21, pos: { x: -19, y: 0, z: -29 }, neighbors: [20, 22, 23], zone: "b_doors" },

  // CT Mid & CT Spawn
  { id: 22, pos: { x: 0, y: 0, z: -24 }, neighbors: [11, 21, 23], zone: "ct_mid" },
  { id: 23, pos: { x: 6, y: 0, z: -40 }, neighbors: [15, 21, 22], zone: "ct_spawn" },

  // Open center T Spawn anchor
  { id: 24, pos: { x: 0, y: 0, z: 32 }, neighbors: [0, 3], zone: "t_spawn" },
  // B Back platform
  { id: 25, pos: { x: -42, y: 1.2, z: -41 }, neighbors: [20], zone: "b_site" },
];

const SPAWN_GATES: SpawnGate[] = [
  { id: "gate_t_west", pos: { x: -18, y: 0, z: 42 }, zone: "t_spawn", navNodeId: 1, facingYaw: -0.35 },
  { id: "gate_t_east", pos: { x: 18, y: 0, z: 42 }, zone: "outside_long", navNodeId: 2, facingYaw: 0.35 },
  { id: "gate_upper_tun", pos: { x: -45, y: 0, z: 16 }, zone: "upper_tunnels", navNodeId: 18, facingYaw: Math.PI * 0.5 },
  { id: "gate_b_site", pos: { x: -46, y: 0, z: -28 }, zone: "b_site", navNodeId: 20, facingYaw: Math.PI * 0.45 },
  { id: "gate_ct_spawn", pos: { x: 2, y: 0, z: -48 }, zone: "ct_spawn", navNodeId: 23, facingYaw: Math.PI },
  { id: "gate_mid_alcove", pos: { x: -7.5, y: 0, z: -23 }, zone: "ct_mid", navNodeId: 22, facingYaw: Math.PI * 0.85 },
  { id: "gate_long_pit", pos: { x: 46, y: 0.85, z: 20 }, zone: "pit", navNodeId: 7, facingYaw: -0.3 },
  { id: "gate_a_site", pos: { x: 46, y: 1.6, z: -34 }, zone: "a_site", navNodeId: 14, facingYaw: -Math.PI * 0.5 },
];

const PROPS: MapProp[] = [
  // Bombsite painted decals
  { id: "decal_site_a", kind: "site_a", pos: { x: 37, y: 1.62, z: -35 }, scale: 3.4 },
  { id: "decal_site_b", kind: "site_b", pos: { x: -34, y: 0.03, z: -29 }, scale: 3.2 },

  // Explosive-looking oil barrels / dust barrels
  { id: "barrel_t1", kind: "barrel", pos: { x: -20, y: 0, z: 36 }, rotationY: 0.4 },
  { id: "barrel_t2", kind: "barrel", pos: { x: 21, y: 0, z: 39 }, rotationY: 1.2 },
  { id: "barrel_long1", kind: "barrel", pos: { x: 48, y: 0, z: 2 }, rotationY: 0.2 },
  { id: "barrel_long2", kind: "barrel", pos: { x: 48, y: 0, z: 0.7 }, rotationY: 1.8 },
  { id: "barrel_mid1", kind: "barrel", pos: { x: -8.2, y: 0, z: 16 }, rotationY: 0.7 },
  { id: "barrel_b1", kind: "barrel", pos: { x: -49, y: 0, z: -12 }, rotationY: 2.1 },
  { id: "barrel_a1", kind: "barrel", pos: { x: 49, y: 1.6, z: -42 }, rotationY: 0.3 },
  { id: "barrel_ct1", kind: "barrel", pos: { x: -12, y: 0, z: -46 }, rotationY: 1.0 },

  // Wooden pallets
  { id: "pallet_a", kind: "pallet", pos: { x: 36, y: 1.6, z: -44 }, rotationY: 0.25 },
  { id: "pallet_b", kind: "pallet", pos: { x: -30, y: 0, z: -16 }, rotationY: -0.4 },
  { id: "pallet_utun", kind: "pallet", pos: { x: -46, y: 0, z: 0 }, rotationY: 0.1 },

  // Street lamps / lanterns
  { id: "lamp_t_mid", kind: "lamp", pos: { x: -9, y: 0, z: 28 }, rotationY: 0 },
  { id: "lamp_mid_n", kind: "lamp", pos: { x: 8.5, y: 0, z: -15 }, rotationY: Math.PI },
  { id: "lamp_long", kind: "lamp", pos: { x: 28.5, y: 0, z: 14 }, rotationY: 0 },
  { id: "lamp_a_site", kind: "lamp", pos: { x: 26, y: 1.6, z: -22 }, rotationY: 0 },
  { id: "lamp_b_site", kind: "lamp", pos: { x: -23, y: 0, z: -18 }, rotationY: 0 },
  { id: "lamp_ct", kind: "lamp", pos: { x: 0, y: 0, z: -46 }, rotationY: 0 },

  // Bollards near door approaches
  { id: "bollard_ld1", kind: "bollard", pos: { x: 24.5, y: 0, z: 27.5 } },
  { id: "bollard_ld2", kind: "bollard", pos: { x: 35.5, y: 0, z: 27.5 } },
  { id: "bollard_md1", kind: "bollard", pos: { x: -6.2, y: 0, z: -15.5 } },
  { id: "bollard_md2", kind: "bollard", pos: { x: 6.2, y: 0, z: -15.5 } },

  // Palm trees framing the Dust II skyline outside perimeter walls
  { id: "palm_ne1", kind: "palm", pos: { x: 58, y: 0, z: -42 }, scale: 1.2 },
  { id: "palm_ne2", kind: "palm", pos: { x: 57, y: 0, z: -14 }, scale: 1.05 },
  { id: "palm_e1", kind: "palm", pos: { x: 59, y: 0, z: 20 }, scale: 1.15 },
  { id: "palm_n1", kind: "palm", pos: { x: -12, y: 0, z: -59 }, scale: 1.25 },
  { id: "palm_n2", kind: "palm", pos: { x: 26, y: 0, z: -60 }, scale: 1.1 },
  { id: "palm_nw1", kind: "palm", pos: { x: -58, y: 0, z: -32 }, scale: 1.15 },
  { id: "palm_w1", kind: "palm", pos: { x: -59, y: 0, z: 10 }, scale: 1.0 },
  { id: "palm_s1", kind: "palm", pos: { x: -20, y: 0, z: 59 }, scale: 1.1 },
  { id: "palm_s2", kind: "palm", pos: { x: 22, y: 0, z: 58 }, scale: 1.2 },

  // Archway markers above major choke entrances
  { id: "arch_mid", kind: "arch_marker", pos: { x: 0, y: 4.3, z: -18 } },
  { id: "arch_long", kind: "arch_marker", pos: { x: 30, y: 4.5, z: 24.5 } },
  { id: "arch_b", kind: "arch_marker", pos: { x: -19.5, y: 4.4, z: -29 }, rotationY: Math.PI / 2 },
];

export const DUST2_MAP: Dust2MapData = {
  name: "de_dust2_z",
  bounds: {
    minX: -52,
    minY: 0,
    minZ: -52,
    maxX: 52,
    maxY: 16,
    maxZ: 52,
  },
  // Open T Spawn plaza facing straight North (-Z) toward Mid
  playerSpawn: { x: 0, y: 0.1, z: 32 },
  playerSpawnYaw: 0,
  blocks: BLOCKS,
  ramps: RAMPS,
  zones: ZONES,
  navNodes: NAV_NODES,
  spawnGates: SPAWN_GATES,
  props: PROPS,
};

/**
 * Returns the MapZone containing (x, y, z), or null if outside all defined zones.
 */
export function getMapZoneAt(
  map: Dust2MapData,
  x: number,
  y: number,
  z: number,
): MapZone | null {
  for (const zone of map.zones) {
    const b = zone.aabb;
    if (
      x >= b.minX &&
      x <= b.maxX &&
      y >= b.minY - 0.5 &&
      y <= b.maxY &&
      z >= b.minZ &&
      z <= b.maxZ
    ) {
      return zone;
    }
  }
  return null;
}

export function getZoneLabel(map: Dust2MapData, zoneId: MapZoneId): string {
  const found = map.zones.find((z) => z.id === zoneId);
  return found ? found.label : zoneId;
}
