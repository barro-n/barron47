// Pure simulation helpers for Constant-Strike 2.
// ZERO React, DOM, or Three.js imports so Node can test directly.

import type {
  MapZoneId,
  PlayerStats,
  UpgradeDef,
  UpgradeId,
  WaveConfig,
  WeaponDef,
  ZombieArchetype,
  ZombieArchetypeDef,
} from "./types.ts";
import { UPGRADES } from "./upgrades.ts";

export const ZOMBIE_ARCHETYPES: Record<ZombieArchetype, ZombieArchetypeDef> = {
  shambler: {
    id: "shambler",
    name: "Insurgent",
    baseHp: 68,
    hpPerWave: 14,
    speed: 3.15,
    radius: 0.48,
    height: 1.85,
    headY: 1.62,
    headRadius: 0.25,
    damage: 14,
    attackRange: 1.45,
    attackCooldown: 1.05,
    xpValue: 18,
    cashValue: 45,
    scoreValue: 100,
    colorVest: "#4e4637",
    colorSkin: "#8c9a7c",
    colorEyes: "#ff5b36",
  },
  sprinter: {
    id: "sprinter",
    name: "Rusher",
    baseHp: 46,
    hpPerWave: 10,
    speed: 5.55,
    radius: 0.42,
    height: 1.78,
    headY: 1.56,
    headRadius: 0.23,
    damage: 11,
    attackRange: 1.38,
    attackCooldown: 0.72,
    xpValue: 22,
    cashValue: 55,
    scoreValue: 130,
    colorVest: "#6d1a2c",
    colorSkin: "#9ca886",
    colorEyes: "#ffea00",
  },
  brute: {
    id: "brute",
    name: "Juggernaut",
    baseHp: 215,
    hpPerWave: 46,
    speed: 2.35,
    radius: 0.68,
    height: 2.2,
    headY: 1.92,
    headRadius: 0.3,
    damage: 28,
    attackRange: 1.75,
    attackCooldown: 1.35,
    xpValue: 48,
    cashValue: 130,
    scoreValue: 280,
    colorVest: "#2d3138",
    colorSkin: "#718067",
    colorEyes: "#ff2a2a",
  },
  spitter: {
    id: "spitter",
    name: "Bio-Spitter",
    baseHp: 62,
    hpPerWave: 12,
    speed: 3.4,
    radius: 0.46,
    height: 1.82,
    headY: 1.58,
    headRadius: 0.24,
    damage: 12,
    attackRange: 1.4,
    attackCooldown: 1.2,
    xpValue: 30,
    cashValue: 80,
    scoreValue: 180,
    colorVest: "#334d3a",
    colorSkin: "#7bd158",
    colorEyes: "#b8ff3c",
  },
  bomber: {
    id: "bomber",
    name: "C4 Bomber",
    baseHp: 58,
    hpPerWave: 11,
    speed: 4.55,
    radius: 0.5,
    height: 1.82,
    headY: 1.58,
    headRadius: 0.25,
    damage: 42,
    attackRange: 2.4,
    attackCooldown: 1.0,
    xpValue: 36,
    cashValue: 95,
    scoreValue: 220,
    colorVest: "#7c3b1b",
    colorSkin: "#8f8e76",
    colorEyes: "#ff9b19",
  },
};

const ZONE_LABELS: Record<MapZoneId, string> = {
  t_spawn: "T Spawn",
  outside_long: "Outside Long",
  long_doors: "Long Doors",
  long_a: "Long A",
  pit: "Pit",
  a_site: "A Site",
  a_ramp: "A Ramp",
  goose: "Goose",
  catwalk: "Catwalk",
  mid: "Mid",
  top_mid: "Top Mid",
  lower_tunnels: "Lower Tunnels",
  upper_tunnels: "Upper Tunnels",
  b_site: "B Site",
  b_doors: "B Doors",
  ct_mid: "CT Mid",
  ct_spawn: "CT Spawn",
};

export function computeWaveConfig(wave: number): WaveConfig {
  const w = Math.max(1, Math.floor(wave));

  // Smooth CoD Zombies + Vampire Survivors density scaling.
  const totalZombies = Math.round(10 + (w - 1) * 5.5 + Math.pow(w - 1, 1.28) * 1.4);
  const maxConcurrent = Math.min(48, 8 + Math.floor(w * 2.6));
  const spawnIntervalSec = Math.max(0.32, 1.55 * Math.pow(0.9, w - 1));

  let shambler = 1;
  let sprinter = 0;
  let spitter = 0;
  let brute = 0;
  let bomber = 0;

  if (w >= 2) {
    sprinter = Math.min(0.34, 0.18 + (w - 2) * 0.035);
  }
  if (w >= 3) {
    spitter = Math.min(0.18, 0.1 + (w - 3) * 0.018);
  }
  if (w >= 4) {
    brute = Math.min(0.18, 0.08 + (w - 4) * 0.02);
  }
  if (w >= 5) {
    bomber = Math.min(0.16, 0.08 + (w - 5) * 0.018);
  }

  shambler = Math.max(0.22, 1 - (sprinter + spitter + brute + bomber));
  const weightSum = shambler + sprinter + spitter + brute + bomber;

  return {
    wave: w,
    totalZombies,
    maxConcurrent,
    spawnIntervalSec,
    archetypeWeights: {
      shambler: shambler / weightSum,
      sprinter: sprinter / weightSum,
      brute: brute / weightSum,
      spitter: spitter / weightSum,
      bomber: bomber / weightSum,
    },
    hpScale: 1 + (w - 1) * 0.16 + Math.max(0, w - 5) * 0.08,
    speedScale: Math.min(1.55, 1 + (w - 1) * 0.045),
    clearCashBonus: 250 + (w - 1) * 125,
  };
}

export function pickZombieArchetype(
  config: WaveConfig,
  rng: () => number = Math.random,
): ZombieArchetype {
  const weights = config.archetypeWeights;
  const order: ZombieArchetype[] = [
    "shambler",
    "sprinter",
    "brute",
    "spitter",
    "bomber",
  ];
  let total = 0;
  for (const key of order) {
    total += Math.max(0, weights[key] ?? 0);
  }
  if (total <= 0) return "shambler";

  let roll = Math.min(0.999999, Math.max(0, rng())) * total;
  for (const key of order) {
    const w = Math.max(0, weights[key] ?? 0);
    if (w <= 0) continue;
    roll -= w;
    if (roll <= 0) return key;
  }
  return "shambler";
}

export function computeShotSpread(
  weapon: WeaponDef,
  moveSpeed: number,
  recoilAccum: number,
  scoped: boolean,
  stats: PlayerStats,
): number {
  if (weapon.isMelee) return 0;
  const speedFactor = Math.min(1.5, Math.max(0, moveSpeed) / 6.5);
  let spread =
    weapon.spreadBase +
    weapon.spreadMove * speedFactor +
    weapon.spreadPerShot * Math.max(0, recoilAccum);

  if (scoped && weapon.zoomFov) {
    // Scoped snipers are laser-accurate while nearly stationary.
    spread =
      weapon.spreadBase * 0.15 +
      weapon.spreadMove * speedFactor * 0.4 +
      weapon.spreadPerShot * Math.max(0, recoilAccum) * 0.35;
  }

  return Math.max(0, spread * Math.max(0.15, stats.spreadMult));
}

export function computeShotDamage(
  baseDamage: number,
  headshotMult: number,
  isHeadshot: boolean,
  stats: PlayerStats,
): number {
  let dmg = baseDamage * stats.damageMult;
  if (isHeadshot) {
    dmg *= headshotMult + stats.headshotBonus;
  }
  return Math.max(1, Math.round(dmg));
}

export function applyPlayerDamage(
  hp: number,
  armor: number,
  incoming: number,
): { hp: number; armor: number; absorbed: number } {
  const safeIncoming = Math.max(0, incoming);
  const safeHp = Math.max(0, hp);
  const safeArmor = Math.max(0, armor);

  if (safeIncoming === 0) {
    return { hp: safeHp, armor: safeArmor, absorbed: 0 };
  }

  // Kevlar absorbs up to 55% of incoming damage until depleted.
  const desiredAbsorb = safeIncoming * 0.55;
  const absorbed = Math.min(safeArmor, desiredAbsorb);
  const remaining = safeIncoming - absorbed;

  return {
    hp: Math.max(0, safeHp - remaining),
    armor: Math.max(0, safeArmor - absorbed),
    absorbed,
  };
}

export function computeXpForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(80 + (lv - 1) * 45 + Math.pow(lv - 1, 1.35) * 18);
}

const RARITY_WEIGHTS: Record<UpgradeDef["rarity"], number> = {
  common: 3.0,
  rare: 1.8,
  epic: 0.95,
};

export function rollUpgradeChoices(
  currentUpgrades: Partial<Record<UpgradeId, number>>,
  count = 3,
  rng: () => number = Math.random,
): UpgradeDef[] {
  const pool = UPGRADES.filter((u) => {
    const owned = currentUpgrades[u.id] ?? 0;
    return owned < u.maxStacks;
  });

  const targetCount = Math.min(Math.max(0, count), pool.length);
  const chosen: UpgradeDef[] = [];

  while (chosen.length < targetCount && pool.length > 0) {
    let totalWeight = 0;
    for (const def of pool) {
      totalWeight += RARITY_WEIGHTS[def.rarity];
    }
    let roll = Math.min(0.999999, Math.max(0, rng())) * totalWeight;
    let pickIndex = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= RARITY_WEIGHTS[pool[i].rarity];
      if (roll <= 0) {
        pickIndex = i;
        break;
      }
    }
    chosen.push(pool[pickIndex]);
    pool.splice(pickIndex, 1);
  }

  return chosen;
}

export function getComboMultiplier(combo: number): number {
  const c = Math.max(0, Math.floor(combo));
  if (c <= 1) return 1;
  return Math.min(4, 1 + Math.floor(c / 3) * 0.25);
}

export function formatZoneName(id: MapZoneId): string {
  return ZONE_LABELS[id] ?? id;
}
