import type { WeaponId } from "@/app/cs2/engine/types";

export type DmPhase = "menu" | "playing" | "paused" | "respawning" | "ended";

export type DmGameMode = "public-dm" | "bots";

export type DmDifficulty = "easy" | "normal" | "hard" | "pro";

export type DmBotModelKind = "terrorist" | "idf" | "brute";
export type DmSprintMode = "sprint" | "tactical";

export interface DmScoreboardRow {
  id: string;
  name: string;
  isPlayer: boolean;
  score: number;
  kills: number;
  deaths: number;
  headshots: number;
  weapon: WeaponId;
  alive: boolean;
  model: DmBotModelKind;
  colorIndex?: number;
  avatarUrl?: string | null;
}

export interface DmKillFeedEntry {
  id: number;
  killer: string;
  killerIsPlayer: boolean;
  victim: string;
  victimIsPlayer: boolean;
  weapon: WeaponId;
  headshot: boolean;
  age: number;
}

export interface DmRadarBlip {
  x: number;
  z: number;
  firing: boolean;
  isBrute: boolean;
}

export interface DmHudSnapshot {
  phase: DmPhase;
  pointerLocked: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  stamina: number; // 0..1
  sprintMode: DmSprintMode | null;
  weaponId: WeaponId;
  mag: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  scoped: boolean;
  aimingDownSights: boolean;
  crosshairSpread: number;
  hitMarker: number;
  hitMarkerHeadshot: boolean;
  hitMarkerKill: boolean;
  spawnProtected: boolean;
  damageFlash: number;
  damageDirAngle: number;
  respawnTimer: number;
  killedBy: string | null;
  matchTimeRemaining: number;
  scoreLimit: number;
  playerScore: number;
  relayIndex: number;
  relayTime: number;
  relayProgress: number;
  relayStatus: "contested" | "holding" | "enemy" | "open";
  playerKills: number;
  playerDeaths: number;
  playerHeadshots: number;
  playerRank: number;
  scoreboard: DmScoreboardRow[];
  scoreboardOpen: boolean;
  playerAvatarUrl?: string | null;
  weaponMenuOpen: boolean;
  killFeed: DmKillFeedEntry[];
  playerX: number;
  playerZ: number;
  playerYaw: number;
  radarBlips: DmRadarBlip[];
  fps: number;
  muted: boolean;
  sensitivity: number;
  sfxVolume: number;
  winnerName: string | null;
  streak?: number;
  streakBanner?: string | null;
  leaderName?: string | null;
  leaderScore?: number;
  lastKillerDamageDealt?: number;
  lastKillerHits?: number;
  difficulty?: DmDifficulty;
  dashReady?: number; // 0..1 cooldown fill, 1 = ready
  dashing?: boolean;
  crouching?: boolean;
  speed?: number; // planar m/s
  fov?: number;
  activeRelayName?: string;
  mode?: DmGameMode;
  lobbyConnected?: boolean;
  lobbyPlayerCount?: number;
  lobbyMaxPlayers?: number;
  lobbyError?: string | null;
}

export const DM_WEAPON_ORDER: WeaponId[] = [
  "m4a4",
  "ak47",
  "awp",
  "deagle",
  "nova",
  "p90",
  "usp",
  "knife",
];
