// Pure TypeScript shared contracts for Constant-Strike 2.
// Zero React, DOM, or Three.js imports so Node tests can import directly.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export type MaterialId =
  | "sandstone_wall"
  | "sandstone_plaster"
  | "dust_ground"
  | "crate_wood"
  | "metal_door"
  | "tile_floor"
  | "terracotta_roof"
  | "concrete_trim"
  | "asphalt_dark"
  | "spawn_gate";

export interface MapBlock {
  id: string;
  aabb: AABB;
  materialId: MaterialId;
  uvScale?: [number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  isCrate?: boolean;
  isDoor?: boolean;
  isFloor?: boolean;
  collidable?: boolean;
}

export interface SlopeRamp {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Axis along which height changes ("x" or "z"). */
  axis: "x" | "z";
  /** Height at min side of axis. */
  startY: number;
  /** Height at max side of axis. */
  endY: number;
  materialId: MaterialId;
}

export type MapZoneId =
  | "t_spawn"
  | "outside_long"
  | "long_doors"
  | "long_a"
  | "pit"
  | "a_site"
  | "a_ramp"
  | "goose"
  | "catwalk"
  | "mid"
  | "top_mid"
  | "lower_tunnels"
  | "upper_tunnels"
  | "b_site"
  | "b_doors"
  | "ct_mid"
  | "ct_spawn";

export interface MapZone {
  id: MapZoneId;
  label: string;
  aabb: AABB;
}

export interface NavNode {
  id: number;
  pos: Vec3;
  neighbors: number[];
  zone: MapZoneId;
}

export interface SpawnGate {
  id: string;
  pos: Vec3;
  zone: MapZoneId;
  navNodeId: number;
  facingYaw: number;
}

export interface MapProp {
  id: string;
  kind: "barrel" | "pallet" | "palm" | "arch_marker" | "site_a" | "site_b" | "lamp" | "bollard";
  pos: Vec3;
  rotationY?: number;
  scale?: number;
}

export interface Dust2MapData {
  name: string;
  bounds: AABB;
  playerSpawn: Vec3;
  playerSpawnYaw: number;
  blocks: MapBlock[];
  ramps: SlopeRamp[];
  zones: MapZone[];
  navNodes: NavNode[];
  spawnGates: SpawnGate[];
  props: MapProp[];
}

export type WeaponId =
  | "usp"
  | "deagle"
  | "p90"
  | "nova"
  | "m4a4"
  | "ak47"
  | "awp"
  | "knife";

export type WeaponSlot = 0 | 1 | 2 | 3;

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  slot: "primary" | "secondary" | "melee";
  automatic: boolean;
  damage: number;
  headshotMult: number;
  fireRateRpm: number;
  magSize: number;
  reserveMax: number;
  reloadSec: number;
  spreadBase: number;
  spreadMove: number;
  spreadPerShot: number;
  recoilPitch: number;
  recoilYaw: number;
  pellets: number;
  pierce: number;
  range: number;
  moveSpeedMult: number;
  cost: number;
  ammoCost: number;
  papCost: number;
  zoomFov?: number;
  isMelee?: boolean;
  cashPerKill: number;
  color: string;
}

export interface OwnedWeaponState {
  id: WeaponId;
  mag: number;
  reserve: number;
  papTier: number; // 0 = base, 1 = Tier II, 2 = Tier III
}

export type ZombieArchetype =
  | "shambler"
  | "sprinter"
  | "brute"
  | "spitter"
  | "bomber";

export interface ZombieArchetypeDef {
  id: ZombieArchetype;
  name: string;
  baseHp: number;
  hpPerWave: number;
  speed: number;
  radius: number;
  height: number;
  headY: number;
  headRadius: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  xpValue: number;
  cashValue: number;
  scoreValue: number;
  colorVest: string;
  colorSkin: string;
  colorEyes: string;
}

export interface ZombieState {
  id: number;
  archetype: ZombieArchetype;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  radius: number;
  height: number;
  headY: number;
  headRadius: number;
  speed: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  attackTimer: number;
  hitFlash: number;
  burnTimer: number;
  burnDps: number;
  slowTimer: number;
  path: number[];
  pathRefreshTimer: number;
  animPhase: number;
  alive: boolean;
  dyingTimer: number;
  spitCooldown: number;
  fuseTimer: number;
}

export interface XpOrbState {
  id: number;
  pos: Vec3;
  value: number;
  age: number;
  magnetized: boolean;
  tier: "common" | "rare" | "gold";
}

export interface ProjectileState {
  id: number;
  kind: "acid" | "drone_bolt";
  pos: Vec3;
  vel: Vec3;
  damage: number;
  radius: number;
  age: number;
  maxAge: number;
}

export type UpgradeId =
  | "hollow_point"
  | "deadshot"
  | "double_tap"
  | "extended_mag"
  | "fmj_pierce"
  | "explosive_crits"
  | "incendiary"
  | "chain_arc"
  | "juggernog"
  | "kevlar"
  | "stamin_up"
  | "speed_cola"
  | "vampiric"
  | "scavenger"
  | "magnet_field"
  | "quick_hands"
  | "shockwave_nova"
  | "auto_drone";

export type UpgradeCategory = "offense" | "defense" | "utility" | "ability";

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  shortDesc: string;
  category: UpgradeCategory;
  maxStacks: number;
  rarity: "common" | "rare" | "epic";
  accent: string;
  icon: string;
}

export interface PlayerStats {
  damageMult: number;
  headshotBonus: number;
  fireRateMult: number;
  magMult: number;
  extraPierce: number;
  explosiveCritsLevel: number;
  incendiaryLevel: number;
  chainArcLevel: number;
  maxHp: number;
  maxArmor: number;
  moveSpeedMult: number;
  reloadSpeedMult: number;
  vampiricHeal: number;
  economyMult: number;
  magnetRadius: number;
  spreadMult: number;
  shockwaveLevel: number;
  droneLevel: number;
}

export interface WaveConfig {
  wave: number;
  totalZombies: number;
  maxConcurrent: number;
  spawnIntervalSec: number;
  archetypeWeights: Record<ZombieArchetype, number>;
  hpScale: number;
  speedScale: number;
  clearCashBonus: number;
}

export type GamePhase =
  | "menu"
  | "playing"
  | "draft"
  | "armory"
  | "paused"
  | "gameover";

export interface KillFeedEntry {
  id: number;
  text: string;
  weapon: WeaponId | "ability" | "explosion";
  headshot: boolean;
  age: number;
}

export interface RadarBlip {
  x: number;
  z: number;
  archetype: ZombieArchetype;
}

export interface HudSnapshot {
  phase: GamePhase;
  pointerLocked: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  stamina: number;
  money: number;
  xp: number;
  xpNext: number;
  level: number;
  wave: number;
  waveBreakTimer: number;
  zombiesRemaining: number;
  zombiesAlive: number;
  score: number;
  kills: number;
  headshots: number;
  combo: number;
  comboTimer: number;
  currentZone: string;
  activeSlot: number;
  weapons: OwnedWeaponState[];
  reloading: boolean;
  reloadProgress: number;
  scoped: boolean;
  crosshairSpread: number;
  hitMarker: number; // 0..1 fade
  hitMarkerHeadshot: boolean;
  damageFlash: number; // 0..1 fade
  damageDirAngle: number; // radians relative to player forward
  waveBanner: string | null;
  activeUpgrades: Partial<Record<UpgradeId, number>>;
  draftChoices: UpgradeDef[];
  killFeed: KillFeedEntry[];
  fps: number;
  muted: boolean;
  musicVolume: number;
  sfxVolume: number;
  sensitivity: number;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  radarBlips: RadarBlip[];
  survivalTimeSec: number;
}
