import type { PlayerStats, UpgradeDef, UpgradeId } from "./types.ts";

export const UPGRADES: UpgradeDef[] = [
  {
    id: "hollow_point",
    name: "Hollow Point",
    shortDesc: "+25% bullet & melee damage.",
    category: "offense",
    maxStacks: 5,
    rarity: "common",
    accent: "#f59e0b",
    icon: "DMG",
  },
  {
    id: "deadshot",
    name: "Deadshot Daiquiri",
    shortDesc: "+0.5x headshot multiplier & tighter spread.",
    category: "offense",
    maxStacks: 4,
    rarity: "rare",
    accent: "#ef4444",
    icon: "HS",
  },
  {
    id: "double_tap",
    name: "Double Tap",
    shortDesc: "+22% weapon fire rate.",
    category: "offense",
    maxStacks: 4,
    rarity: "rare",
    accent: "#f97316",
    icon: "ROF",
  },
  {
    id: "extended_mag",
    name: "Extended Mag",
    shortDesc: "+40% magazine capacity & instant refill.",
    category: "offense",
    maxStacks: 3,
    rarity: "common",
    accent: "#eab308",
    icon: "MAG",
  },
  {
    id: "fmj_pierce",
    name: "FMJ Rounds",
    shortDesc: "Shots pierce +1 additional zombie.",
    category: "offense",
    maxStacks: 3,
    rarity: "rare",
    accent: "#fb923c",
    icon: "PRC",
  },
  {
    id: "explosive_crits",
    name: "Explosive Crits",
    shortDesc: "Headshots detonate a fiery blast radius.",
    category: "offense",
    maxStacks: 3,
    rarity: "epic",
    accent: "#dc2626",
    icon: "BOOM",
  },
  {
    id: "incendiary",
    name: "Incendiary Ammo",
    shortDesc: "Hits ignite zombies for burning damage.",
    category: "offense",
    maxStacks: 3,
    rarity: "rare",
    accent: "#f97316",
    icon: "FIRE",
  },
  {
    id: "chain_arc",
    name: "Chain Lightning",
    shortDesc: "Shots arc electricity to nearby zombies.",
    category: "offense",
    maxStacks: 3,
    rarity: "epic",
    accent: "#38bdf8",
    icon: "ARC",
  },
  {
    id: "juggernog",
    name: "Juggernog",
    shortDesc: "+40 max HP and restore 40 health.",
    category: "defense",
    maxStacks: 4,
    rarity: "common",
    accent: "#e11d48",
    icon: "HP+",
  },
  {
    id: "kevlar",
    name: "Kevlar Vest",
    shortDesc: "+50 max armor and full armor refill.",
    category: "defense",
    maxStacks: 3,
    rarity: "common",
    accent: "#60a5fa",
    icon: "ARM",
  },
  {
    id: "stamin_up",
    name: "Stamin-Up",
    shortDesc: "+14% move speed & stamina recovery.",
    category: "defense",
    maxStacks: 3,
    rarity: "common",
    accent: "#facc15",
    icon: "SPD",
  },
  {
    id: "speed_cola",
    name: "Speed Cola",
    shortDesc: "+30% faster reload speed.",
    category: "defense",
    maxStacks: 3,
    rarity: "rare",
    accent: "#22c55e",
    icon: "RLD",
  },
  {
    id: "vampiric",
    name: "Vampiric Siphon",
    shortDesc: "Restore +4 HP on every kill.",
    category: "defense",
    maxStacks: 3,
    rarity: "rare",
    accent: "#be123c",
    icon: "LEECH",
  },
  {
    id: "scavenger",
    name: "Scavenger",
    shortDesc: "+35% cash and XP orb value.",
    category: "utility",
    maxStacks: 3,
    rarity: "common",
    accent: "#34d399",
    icon: "$$",
  },
  {
    id: "magnet_field",
    name: "Magnet Field",
    shortDesc: "+55% XP orb vacuum pickup radius.",
    category: "utility",
    maxStacks: 3,
    rarity: "common",
    accent: "#2dd4bf",
    icon: "XP",
  },
  {
    id: "quick_hands",
    name: "Steady Hands",
    shortDesc: "-28% spread & recoil across all guns.",
    category: "utility",
    maxStacks: 3,
    rarity: "common",
    accent: "#a3e635",
    icon: "AIM",
  },
  {
    id: "shockwave_nova",
    name: "Shockwave Nova",
    shortDesc: "Auto-pulse knocks back & damages nearby hordes.",
    category: "ability",
    maxStacks: 3,
    rarity: "epic",
    accent: "#c084fc",
    icon: "NOVA",
  },
  {
    id: "auto_drone",
    name: "Tactical Drone",
    shortDesc: "Hovering shoulder drone shoots nearby zombies.",
    category: "ability",
    maxStacks: 3,
    rarity: "epic",
    accent: "#06b6d4",
    icon: "DRN",
  },
];

export const UPGRADE_MAP: Record<UpgradeId, UpgradeDef> = Object.fromEntries(
  UPGRADES.map((u) => [u.id, u]),
) as Record<UpgradeId, UpgradeDef>;

export function createBasePlayerStats(): PlayerStats {
  return {
    damageMult: 1,
    headshotBonus: 0,
    fireRateMult: 1,
    magMult: 1,
    extraPierce: 0,
    explosiveCritsLevel: 0,
    incendiaryLevel: 0,
    chainArcLevel: 0,
    maxHp: 100,
    maxArmor: 50,
    moveSpeedMult: 1,
    reloadSpeedMult: 1,
    vampiricHeal: 0,
    economyMult: 1,
    magnetRadius: 5.5,
    spreadMult: 1,
    shockwaveLevel: 0,
    droneLevel: 0,
  };
}

export function applyUpgradeToStats(
  stats: PlayerStats,
  id: UpgradeId,
): PlayerStats {
  const next = { ...stats };
  switch (id) {
    case "hollow_point":
      next.damageMult += 0.25;
      break;
    case "deadshot":
      next.headshotBonus += 0.5;
      next.spreadMult *= 0.85;
      break;
    case "double_tap":
      next.fireRateMult += 0.22;
      break;
    case "extended_mag":
      next.magMult += 0.4;
      break;
    case "fmj_pierce":
      next.extraPierce += 1;
      break;
    case "explosive_crits":
      next.explosiveCritsLevel += 1;
      break;
    case "incendiary":
      next.incendiaryLevel += 1;
      break;
    case "chain_arc":
      next.chainArcLevel += 1;
      break;
    case "juggernog":
      next.maxHp += 40;
      break;
    case "kevlar":
      next.maxArmor += 50;
      break;
    case "stamin_up":
      next.moveSpeedMult += 0.14;
      break;
    case "speed_cola":
      next.reloadSpeedMult += 0.3;
      break;
    case "vampiric":
      next.vampiricHeal += 4;
      break;
    case "scavenger":
      next.economyMult += 0.35;
      break;
    case "magnet_field":
      next.magnetRadius += 3.0;
      break;
    case "quick_hands":
      next.spreadMult *= 0.72;
      break;
    case "shockwave_nova":
      next.shockwaveLevel += 1;
      break;
    case "auto_drone":
      next.droneLevel += 1;
      break;
  }
  return next;
}
