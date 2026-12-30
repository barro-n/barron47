import * as THREE from "three";
import { Cs2Audio } from "@/app/cs2/engine/audio";
import {
  PLAYER_RADIUS,
  getGroundHeightAt,
  raycastWorld,
  raycastZombieHit,
  resolveHorizontalCollision,
} from "@/app/cs2/engine/collision";
import { EffectsPool } from "@/app/cs2/engine/effects";
import { CsSoundBank } from "./sound-bank";
import { createOperatorModels, type OperatorRig } from "./operator-models";
import {
  DASH_COOLDOWN_SEC,
  DASH_DURATION_SEC,
  DASH_SPEED,
  FIRE_BUFFER_SEC,
  SLIDE_DURATION_SEC,
  SLIDE_SPEED,
  SPRAY_RESET_SEC,
  shotSpread,
  sprayYaw,
  updatePlanarVelocity,
} from "./gunplay";
import {
  MATCH_DURATION, RELAYS, RELAY_DURATION, RELAY_TICK, SCORE_LIMIT,
  SWITCHYARD, YARD_SPAWNS, createRelayNavigation, isOnRelay,
} from "./switchyard";
import { buildSwitchyardScene } from "./switchyard-scene";
import type { OwnedWeaponState, Vec3, WeaponId } from "@/app/cs2/engine/types";
import { WeaponViewModelSystem } from "@/app/cs2/engine/viewmodels";
import { WEAPONS, createOwnedWeapon } from "@/app/cs2/engine/weapons";
import {
  DM_WEAPON_ORDER,
  type DmBotModelKind,
  type DmDifficulty,
  type DmGameMode,
  type DmHudSnapshot,
  type DmKillFeedEntry,
  type DmPhase,
  type DmRadarBlip,
  type DmScoreboardRow,
  type DmSprintMode,
} from "./types";

import {
  LOBBY_BATCH_LIMIT,
  LOBBY_RESPAWN_MS,
  type DmLobbyAction,
  type DmLobbyEvent,
  type DmLobbyJoinResult,
  type DmLobbyPose,
  type DmLobbySelf,
  type DmLobbySyncInput,
  type DmLobbySyncResult,
} from "./lobby-store";

const LOBBY_SYNC_MS = 80;
const LOBBY_IDLE_SYNC_MS = 500;
const LOBBY_RETRY_MS = 1000;
const LOBBY_TIMEOUT_MS = 3000;
const LOBBY_MAX_PLAYERS_DEFAULT = 12;

interface RemotePlayerEntity {
  id: string;
  name: string;
  avatarUrl?: string | null;
  model: DmBotModelKind;
  weaponId: WeaponId;
  score: number;
  colorIndex: number;
  kills: number;
  deaths: number;
  alive: boolean;
  life: number;
  crouch: boolean;
  pos: Vec3;
  targetPos: Vec3;
  yaw: number;
  targetYaw: number;
  poseSpeed: number;
  animPhase: number;
  firingFlashTimer: number;
  hitFlash: number;
  lastFlashOn: boolean;
  deathTiltDir: number;
  deathTimer: number;
  root: THREE.Group;
  rig: BotRig;
  gunMuzzle: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  muzzleMat: THREE.MeshBasicMaterial;
  nameSprite: THREE.Sprite;
  nameTex: THREE.CanvasTexture;
  nameMat: THREE.SpriteMaterial;
}

const RESPAWN_DELAY_SEC = 1.35;
const FIXED_DT = 1 / 60;
const GRAVITY = 22.5;
const JUMP_SPEED = 7.45;
const COYOTE_TIME = 0.14;
const JUMP_BUFFER_TIME = 0.14;
const DEFAULT_FOV = 76;
const MAX_KILL_FEED = 6;
const KILL_FEED_TTL = 6.5;
const STREAK_BANNER_TTL = 2.2;
const STREAK_BANNERS = ["DOUBLE KILL", "TRIPLE KILL", "QUAD KILL", "RAMPAGE", "GODLIKE"];
const KILL_HEAL = 25;
const SPAWN_MIN_DISTANCE = 10;
const SPAWN_PROTECTION_SEC = 1.1;
const STANDING_HEIGHT = 1.08;
const CROUCH_HEIGHT = 0.73;
const STANDING_EYE = 0.98;
const CROUCH_EYE = 0.62;
const BOT_RADIUS = 0.27;
const BOT_HEAD_Y = 0.96;
const BOT_HEAD_RADIUS = 0.12;
const BOT_BODY_HEIGHT = BOT_HEAD_Y - BOT_HEAD_RADIUS + 0.025;
const BOT_EYE_Y = STANDING_EYE;
const AIM_RADIANS_PER_PIXEL = 0.0022;
const ADS_CROSSHAIR_THRESHOLD = 0.65;
const SPRINT_SPEED = { sprint: 8, tactical: 10.4 };
const SPRINT_DRAIN = { sprint: 0.19, tactical: 0.43 };
const MIN_SPRINT_STAMINA = 0.08;
const MAX_RENDER_PIXELS = 1920 * 1080;
const HUD_EMIT_INTERVAL = 0.066; // ~15Hz
const HUD_DIRTY_MIN_INTERVAL = 0.04; // max 25Hz for dirty emits
const MENU_RENDER_INTERVAL = 0.033; // ~30Hz idle menu orbit
const MAX_SIM_STEPS = 4;
const BOT_DETECT_RANGE = 38;
const BOT_MOVE_SPEED = 4.65;
const BOT_STRAFE_SPEED = 3.2;
const BOT_FIRE_ALIGNMENT = THREE.MathUtils.degToRad(8);
const BOT_DIFFICULTY = {
  easy: { reactionScale: 1.45, spreadScale: 1.35, cooldownScale: 1.25, fov: 130 },
  normal: { reactionScale: 1, spreadScale: 1, cooldownScale: 1, fov: 160 },
  hard: { reactionScale: 0.76, spreadScale: 0.78, cooldownScale: 0.87, fov: 190 },
  pro: { reactionScale: 0.55, spreadScale: 0.58, cooldownScale: 0.75, fov: 220 },
};

interface BotProfile {
  id: string;
  name: string;
  model: DmBotModelKind;
  weapon: WeaponId;
  skill: number; // 0.35..0.75
}

const BOT_PROFILES: ReadonlyArray<BotProfile> = [
  { id: "bot_gabe", name: "BOT Gabe", model: "terrorist", weapon: "ak47", skill: 0.48 },
  { id: "bot_pasha", name: "BOT Pasha", model: "idf", weapon: "m4a4", skill: 0.54 },
  { id: "bot_s1mple", name: "BOT S1mple", model: "terrorist", weapon: "awp", skill: 0.62 },
  { id: "bot_olof", name: "BOT Olof", model: "brute", weapon: "p90", skill: 0.5 },
  { id: "bot_cold", name: "BOT Cold", model: "idf", weapon: "m4a4", skill: 0.58 },
  { id: "bot_device", name: "BOT Device", model: "terrorist", weapon: "deagle", skill: 0.55 },
  { id: "bot_niko", name: "BOT NiKo", model: "brute", weapon: "ak47", skill: 0.6 },
  { id: "bot_karrigan", name: "BOT Karrigan", model: "idf", weapon: "nova", skill: 0.45 },
];

interface BotRig extends OperatorRig {
  weaponRig: THREE.Group;
  flashMeshes: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material }>;
}

interface BotEntity {
  id: string;
  name: string;
  model: DmBotModelKind;
  weapon: WeaponId;
  skill: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  headshots: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  targetYaw: number;
  respawnTimer: number;
  deathTiltDir: number;
  animPhase: number;
  poseSpeed: number;
  // AI state
  waypoint: Vec3 | null;
  waypointTimer: number;
  targetId: string | null; // "player" or another bot id
  losTimer: number;
  reactionTimer: number;
  spawnGrace: number;
  fireCooldown: number;
  burstRemaining: number;
  burstPauseTimer: number;
  strafeDir: number;
  strafeTimer: number;
  firingFlashTimer: number;
  hitFlash: number;
  stuckTimer: number;
  flankSign: number;
  flankTimer: number;
  lastProgressX: number;
  lastProgressZ: number;
  // 3D procedural visuals
  root: THREE.Group;
  rig: BotRig;
  gunMuzzle: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  muzzleMat: THREE.MeshBasicMaterial;
  lastFlashOn: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function dampAngle(current: number, target: number, rate: number, dt: number): number {
  const diff = normalizeAngle(target - current);
  const step = Math.min(1, rate * dt);
  return current + diff * step;
}

export class DmEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: DmHudSnapshot) => void;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly resizeObserver: ResizeObserver;
  private readonly sceneHandle: ReturnType<typeof buildSwitchyardScene>;
  private readonly viewModels: WeaponViewModelSystem;
  private readonly effects: EffectsPool;
  private readonly audio: Cs2Audio;
  private readonly soundBank: CsSoundBank;
  private readonly relayNavigation = createRelayNavigation();
  private readonly relayPoints = new Map<string, number>();
  private relayIndex = 0;
  private relayTime = RELAY_DURATION;
  private relayOwner: string | null = null;
  private relayHold = 0;
  private relayContested = false;
  private swayX = 0;
  private swayY = 0;
  private spawnProtectTimer = 0;
  private readonly prevMoveScratch = { x: 0, z: 0 };

  private readonly operatorModels = createOperatorModels();
  private readonly botUnitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly botMuzzleGeo = new THREE.PlaneGeometry(0.24, 0.24);
  private readonly botGunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x20252c, roughness: 0.42, metalness: 0.78,
  });
  private readonly botGunWoodMat = new THREE.MeshStandardMaterial({
    color: 0x6b4528, roughness: 0.78, metalness: 0.08,
  });
  private readonly botHitFlashMat = new THREE.MeshBasicMaterial({ color: 0xffd6b0 });

  private readonly bots: BotEntity[] = [];
  private readonly botById: Map<string, BotEntity> = new Map();

  // Match & phase state
  private phase: DmPhase = "menu";
  private matchTimeRemaining = MATCH_DURATION;
  private winnerName: string | null = null;
  private visible = true;
  private disposed = false;
  private pointerLocked = false;
  private weaponMenuOpen = false;
  private scoreboardOpen = false;

  // Player state
  private playerPos: Vec3 = { x: 0, y: 0.1, z: 18 };
  private playerVel: Vec3 = { x: 0, y: 0, z: 0 };
  private playerYaw = 0;
  private playerPitch = 0;
  private playerGrounded = true;
  private playerCrouching = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private eyeHeightCurrent = STANDING_EYE;
  private landingDip = 0;
  private landingDipVel = 0;
  private cameraRoll = 0;
  private fovPunch = 0;
  private hitstopTimer = 0;
  private dashCooldown = 0;
  private dashTimer = 0;
  private dashDirX = 0;
  private dashDirZ = 0;
  private slideTimer = 0;
  private hp = 100;
  private maxHp = 100;
  private armor = 100;
  private maxArmor = 100;
  private stamina = 1;
  private sprintMode: DmSprintMode | null = null;
  private activeSprint: DmSprintMode | null = null;
  private playerKills = 0;
  private playerDeaths = 0;
  private playerHeadshots = 0;
  private streak = 0;
  private streakBannerTimer = 0;
  private readonly damageByBot = new Map<string, { damage: number; hits: number }>();
  private lastKillerDamageDealt = 0;
  private lastKillerHits = 0;
  private respawnTimer = 0;
  private killedBy: string | null = null;
  private damageFlash = 0;
  private damageDirAngle = 0;
  private hitMarker = 0;
  private hitMarkerHeadshot = false;
  private hitMarkerKill = false;
  private hudDirty = false;
  private stepAccum = 0;

  // Weapons
  private readonly inventory: Map<WeaponId, OwnedWeaponState> = new Map();
  private activeWeaponId: WeaponId = "ak47";
  private fireCooldown = 0;
  private reloading = false;
  private reloadTimer = 0;
  private reloadDuration = 1.5;
  private scoped = false;
  private aimHeld = false;
  private aimBlend = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private dynamicSpread = 0;
  private fireHeld = false;
  private fireBuffer = 0;
  private shotIndex = 0;
  private timeSinceShot = Infinity;

  // Settings
  private mode: DmGameMode = "bots";
  private sensitivity = 1;
  private sfxVolume = 0.85;
  private muted = false;
  private difficulty: DmDifficulty = "normal";
  private baseFov = DEFAULT_FOV;
  private currentFov = DEFAULT_FOV;

  // Public Deathmatch Lobby state
  private readonly remotePlayers = new Map<string, RemotePlayerEntity>();
  private lobbyConnected = false;
  private playerAvatarUrl: string | null = null;
  private lobbyPlayerId: string | null = null;
  private lobbyToken: string | null = null;
  private lobbyLastEventId = 0;
  private lobbyPlayerCount = 0;
  private lobbyMaxPlayers = LOBBY_MAX_PLAYERS_DEFAULT;
  private lobbyError: string | null = null;
  private lobbyAbort: AbortController | null = null;
  private lobbyTimer: number | null = null;
  private lobbyLife = 0;
  private lobbyAlive = true;
  private lobbySpawn: DmLobbyPose | null = null;
  private lobbyActions: DmLobbyAction[] = [];
  private lobbyBatch: DmLobbySyncInput["batch"];
  private lobbyBatchId = 0;

  // Kill feed
  private killFeed: DmKillFeedEntry[] = [];
  private nextKillFeedId = 1;

  // Input state
  private readonly keys: Set<string> = new Set();

  // Loop & timing
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private accumulator = 0;
  private hudEmitAccum = 0;
  private menuRenderAccum = MENU_RENDER_INTERVAL;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fps = 60;
  private menuOrbitAngle = 0;

  // Reusable scratch objects (zero per-frame/per-shot allocations in hot loops)
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpVecD = new THREE.Vector3();
  private readonly tmpVecE = new THREE.Vector3();
  private readonly tmpVecF = new THREE.Vector3();
  private readonly tmpOrigin: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpDir: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpAim: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpBotEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpCandidateEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpOtherEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly occupiedScratch: Vec3[] = [];
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpFlashColor = new THREE.Color(0xff4a3a);
  private readonly tmpWhite = new THREE.Color(0xffffff);
  private readonly tmpBlack = new THREE.Color(0x000000);
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly botPoseBounds = new THREE.Sphere(new THREE.Vector3(), 1.2);

  constructor(container: HTMLElement, onHudUpdate: (snapshot: DmHudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.baseFov, width / height, 0.08, 420);
    this.scene.add(this.camera);
    this.handleResize();

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.sceneHandle = buildSwitchyardScene(this.scene, maxAniso);
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.viewModels = new WeaponViewModelSystem(this.camera);
    this.viewModels.setDepthClearMode(true);
    this.effects = new EffectsPool(this.scene);
    this.audio = new Cs2Audio();
    this.soundBank = new CsSoundBank(this.audio);

    this.resetInventory();
    this.viewModels.setWeapon(this.activeWeaponId, 0);
    this.createBots();
    this.resetMatchState(false);

    // ResizeObserver for clean container sizing
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.bindEvents();

    void this.soundBank.preload();

    this.emitHud();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  setMode(mode: DmGameMode): void {
    this.mode = mode;
    this.emitHud();
  }

  playWithBots(): void {
    if (this.disposed) return;
    this.leaveLobby(true);
    this.mode = "bots";
    this.lobbyError = null;
    for (const bot of this.bots) bot.root.visible = true;
    this.unlockAudio();
    this.resetMatchState(true);
    this.phase = "playing";
    this.weaponMenuOpen = false;
    this.scoreboardOpen = false;
    this.requestPointerLock();
    this.emitHud();
  }

  async playPublicLobby(startingWeapon?: WeaponId): Promise<void> {
    if (this.disposed) return;
    this.leaveLobby(true);
    this.mode = "public-dm";
    this.lobbyError = null;
    this.lobbyConnected = false;
    for (const bot of this.bots) {
      bot.alive = false;
      bot.root.visible = false;
    }
    this.unlockAudio();
    this.resetMatchState(true);
    if (startingWeapon) this.selectWeapon(startingWeapon);
    this.phase = "playing";
    this.weaponMenuOpen = false;
    this.scoreboardOpen = false;
    this.requestPointerLock();
    this.emitHud();

    const controller = new AbortController();
    this.lobbyAbort = controller;
    await this.pollPublicLobby(controller);
  }

  startMatch(mode?: DmGameMode): void {
    const targetMode = mode ?? this.mode;
    if (targetMode === "public-dm") {
      void this.playPublicLobby();
    } else {
      this.playWithBots();
    }
  }

  resumeMatch(): void {
    if (this.disposed) return;
    if (this.phase !== "paused") return;
    this.unlockAudio();
    const dead = this.mode === "public-dm" ? !this.lobbyAlive : this.respawnTimer > 0;
    this.phase = dead ? "respawning" : "playing";
    this.weaponMenuOpen = false;
    this.requestPointerLock();
    this.emitHud();
  }

  pauseMatch(): void {
    if (this.disposed) return;
    if (this.phase !== "playing" && this.phase !== "respawning") return;
    this.phase = "paused";
    this.clearInput();
    this.weaponMenuOpen = false;
    this.scoreboardOpen = false;
    this.exitPointerLock();
    this.emitHud();
  }

  restartMatch(): void {
    if (this.disposed) return;
    if (this.mode === "public-dm") {
      this.resumeMatch();
      return;
    }
    this.unlockAudio();
    this.resetMatchState(true);
    this.phase = "playing";
    this.weaponMenuOpen = false;
    this.scoreboardOpen = false;
    this.requestPointerLock();
    this.emitHud();
  }

  returnToMenu(): void {
    if (this.disposed) return;
    this.leaveLobby(true);
    this.phase = "menu";
    this.clearInput();
    this.weaponMenuOpen = false;
    this.scoreboardOpen = false;
    this.setScoped(false);
    this.exitPointerLock();
    this.emitHud();
  }

  selectWeapon(id: WeaponId): void {
    if (this.disposed) return;
    if (!WEAPONS[id]) return;
    if (this.activeWeaponId === id && !this.reloading) {
      this.closeWeaponMenu();
      return;
    }
    this.activeWeaponId = id;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0.14;
    this.resetGunAccuracy();
    this.fireBuffer = 0;
    this.viewModels.cancelReload();
    this.aimHeld = false;
    this.aimBlend = 0;
    this.setScoped(false);
    this.viewModels.setWeapon(id, 0);
    this.audio.playWeaponSwitch();
    if (this.weaponMenuOpen) {
      this.weaponMenuOpen = false;
      if (this.phase === "playing" || this.phase === "respawning") {
        this.requestPointerLock();
      }
    }
    this.emitHud();
  }

  toggleWeaponMenu(): void {
    if (this.disposed) return;
    if (this.phase !== "playing" && this.phase !== "respawning") return;
    this.weaponMenuOpen = !this.weaponMenuOpen;
    if (this.weaponMenuOpen) {
      this.clearInput();
      this.exitPointerLock();
    } else if (this.phase === "playing" || this.phase === "respawning") {
      this.requestPointerLock();
    }
    this.emitHud();
  }

  closeWeaponMenu(): void {
    if (this.disposed || !this.weaponMenuOpen) return;
    this.weaponMenuOpen = false;
    if (this.phase === "playing" || this.phase === "respawning") {
      this.requestPointerLock();
    }
    this.emitHud();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.setMuted(muted);
    this.emitHud();
  }

  setSfxVolume(v: number): void {
    this.sfxVolume = clamp(v, 0, 1);
    this.audio.setSfxVolume(this.sfxVolume);
    this.emitHud();
  }

  setSensitivity(v: number): void {
    this.sensitivity = clamp(v, 0.2, 2.5);
    this.emitHud();
  }

  setDifficulty(d: DmDifficulty): void {
    this.difficulty = d;
    this.emitHud();
  }

  setFov(deg: number): void {
    this.baseFov = clamp(Math.round(deg), 60, 105);
    this.updateCameraFov(0);
    this.emitHud();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.onInputLost();
  }

  dispose(): void {
    if (this.disposed) return;
    this.leaveLobby(true);
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
    this.resizeObserver.disconnect();
    this.exitPointerLock();

    this.clearRemotePlayers();
    for (const bot of this.bots) {
      this.scene.remove(bot.root);
      bot.muzzleMat.dispose();
    }
    this.bots.length = 0;
    this.botById.clear();

    this.operatorModels.dispose();
    this.botUnitBoxGeo.dispose();
    this.botMuzzleGeo.dispose();
    this.botGunMetalMat.dispose();
    this.botGunWoodMat.dispose();
    this.botHitFlashMat.dispose();

    this.viewModels.dispose();
    this.effects.dispose();
    this.sceneHandle.dispose();
    this.soundBank.dispose();
    this.audio.dispose();
    this.scene.clear();
    this.renderer.renderLists?.dispose?.();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // ---------------------------------------------------------------------------
  // Procedural Tactical Operator Builder (1:1 matched to collision & hitbox)
  // ---------------------------------------------------------------------------

  private makeBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ): void {
    const mesh = new THREE.Mesh(this.botUnitBoxGeo, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  private createBots(): void {
    for (const profile of BOT_PROFILES) {
      const { root, rig } = this.operatorModels.create(profile.model);
      root.name = `dm_bot_${profile.id}`;
      const flashMeshes: BotRig["flashMeshes"] = [];
      root.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof THREE.Material) {
          flashMeshes.push({ mesh: object, baseMat: object.material });
        }
      });

      const weaponRig = new THREE.Group();
      weaponRig.position.set(profile.model === "brute" ? 0.129 : 0.115, 0.2, 0.095);
      rig.torsoPivot.add(weaponRig);

      // Properly scaled weapon prop based on bot's weapon
      const isAwp = profile.weapon === "awp";
      const isPistol = profile.weapon === "deagle" || profile.weapon === "usp";
      const isAk = profile.weapon === "ak47";
      const isShotgun = profile.weapon === "nova";

      const gunLength = isAwp ? 0.68 : isPistol ? 0.24 : isShotgun ? 0.56 : 0.44;
      const muzzleZ = isAwp ? 0.66 : isPistol ? 0.26 : isShotgun ? 0.54 : 0.46;

      this.makeBox(weaponRig, 0.046, 0.068, isPistol ? 0.18 : 0.28, 0, 0.012, isPistol ? 0.10 : 0.14, this.botGunMetalMat);
      this.makeBox(weaponRig, 0.024, 0.026, gunLength * 0.55, 0, 0.028, muzzleZ - gunLength * 0.27, this.botGunMetalMat);
      if (!isPistol) {
        // Stock & furniture
        this.makeBox(weaponRig, 0.036, 0.058, 0.16, 0, 0.004, -0.05, isAk ? this.botGunWoodMat : this.botGunMetalMat);
        this.makeBox(weaponRig, 0.032, 0.095, 0.046, 0, -0.052, 0.16, isAk ? this.botGunWoodMat : this.botGunMetalMat);
      }
      if (isAwp) {
        // Elevated sniper scope
        this.makeBox(weaponRig, 0.034, 0.036, 0.22, 0, 0.068, 0.16, this.botGunMetalMat);
      }

      const gunMuzzle = new THREE.Object3D();
      gunMuzzle.position.set(0, 0.028, muzzleZ);
      weaponRig.add(gunMuzzle);

      const muzzleMat = new THREE.MeshBasicMaterial({
        color: 0xffdc85,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const muzzleFlash = new THREE.Mesh(this.botMuzzleGeo, muzzleMat);
      muzzleFlash.position.copy(gunMuzzle.position);
      muzzleFlash.visible = false;
      weaponRig.add(muzzleFlash);

      this.scene.add(root);

      const bot: BotEntity = {
        id: profile.id,
        name: profile.name,
        model: profile.model,
        weapon: profile.weapon,
        skill: profile.skill,
        alive: true,
        hp: 100,
        maxHp: 100,
        kills: 0,
        deaths: 0,
        headshots: 0,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        yaw: 0,
        targetYaw: 0,
        respawnTimer: 0,
        deathTiltDir: 1,
        animPhase: Math.random() * Math.PI * 2,
        poseSpeed: 0,
        waypoint: null,
        waypointTimer: 0,
        targetId: null,
        losTimer: Math.random() * 0.18,
        reactionTimer: 0.35,
        spawnGrace: 0,
        fireCooldown: 0.4 + Math.random() * 0.4,
        burstRemaining: 0,
        burstPauseTimer: 0,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeTimer: 1.0 + Math.random() * 1.4,
        firingFlashTimer: 0,
        hitFlash: 0,
        stuckTimer: 0,
        flankSign: Math.random() < 0.5 ? -1 : 1,
        flankTimer: 0,
        lastProgressX: 0,
        lastProgressZ: 0,
        root,
        rig: { ...rig, weaponRig, flashMeshes },
        gunMuzzle,
        muzzleFlash,
        muzzleMat,
        lastFlashOn: false,
      };
      this.bots.push(bot);
      this.botById.set(bot.id, bot);
    }
  }

  private resetInventory(): void {
    this.inventory.clear();
    for (const id of DM_WEAPON_ORDER) {
      this.inventory.set(id, createOwnedWeapon(id, 0));
    }
  }

  private resetMatchState(resetScores: boolean): void {
    this.accumulator = 0;
    this.soundBank.stop();
    this.matchTimeRemaining = MATCH_DURATION;
    this.relayPoints.clear();
    this.relayIndex = 0;
    this.relayTime = RELAY_DURATION;
    this.relayOwner = null;
    this.relayHold = 0;
    this.relayContested = false;
    this.winnerName = null;
    this.killFeed = [];
    this.damageFlash = 0;
    this.hitMarker = 0;
    this.hitMarkerHeadshot = false;
    this.hitMarkerKill = false;
    this.killedBy = null;
    this.respawnTimer = 0;
    this.clearInput();
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.resetGunAccuracy();
    this.setScoped(false);

    if (resetScores) {
      this.playerKills = 0;
      this.playerDeaths = 0;
      this.playerHeadshots = 0;
    }
    this.resetInventory();
    for (const bot of this.bots) bot.alive = false;
    this.respawnPlayer(false);

    for (const bot of this.bots) {
      if (resetScores) {
        bot.kills = 0;
        bot.deaths = 0;
        bot.headshots = 0;
      }
      if (this.mode === "bots") this.respawnBot(bot);
    }
  }

  private choosePlayerSpawn(): Vec3 & { yaw: number } {
    this.occupiedScratch.length = 0;
    if (this.mode === "public-dm") {
      for (const player of this.remotePlayers.values()) {
        if (player.alive) this.occupiedScratch.push(player.targetPos);
      }
    } else {
      for (const bot of this.bots) {
        if (bot.alive) this.occupiedScratch.push(bot.pos);
      }
    }
    const spawn = this.pickRespawnPoint(this.occupiedScratch);
    const approach = this.relayNavigation(spawn, this.relayIndex);
    return { ...spawn, yaw: Math.atan2(spawn.x - approach.x, spawn.z - approach.z) };
  }

  private respawnPlayer(playSound = true, sp = this.choosePlayerSpawn()): void {
    this.playerPos.x = sp.x;
    this.playerPos.y = sp.y;
    this.playerPos.z = sp.z;
    this.playerVel.x = 0;
    this.playerVel.y = 0;
    this.playerVel.z = 0;
    this.playerYaw = sp.yaw;
    this.playerPitch = 0;
    this.playerGrounded = true;
    this.playerCrouching = false;
    this.eyeHeightCurrent = STANDING_EYE;
    this.landingDip = 0;
    this.landingDipVel = 0;
    this.cameraRoll = 0;
    this.fovPunch = 0;
    this.hitstopTimer = 0;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.slideTimer = 0;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.stamina = 1;
    this.killedBy = null;
    this.streak = 0;
    this.streakBannerTimer = 0;
    this.damageByBot.clear();
    this.lastKillerDamageDealt = 0;
    this.lastKillerHits = 0;
    this.respawnTimer = 0;
    this.spawnProtectTimer = SPAWN_PROTECTION_SEC;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.fireBuffer = 0;
    this.stepAccum = 0;
    this.fireCooldown = 0;
    this.resetGunAccuracy();
    this.viewModels.cancelReload();
    this.reloading = false;
    this.reloadTimer = 0;
    this.setScoped(false);
    // Refill active gun mag on respawn
    const owned = this.inventory.get(this.activeWeaponId);
    if (owned) {
      const def = WEAPONS[owned.id];
      owned.mag = def.magSize;
      owned.reserve = def.reserveMax;
    }
    if (playSound) this.audio.playRespawn();
  }

  private respawnBot(bot: BotEntity): void {
    this.occupiedScratch.length = 0;
    for (const other of this.bots) {
      if (other !== bot && other.alive) this.occupiedScratch.push(other.pos);
    }
    if (this.hp > 0) this.occupiedScratch.push(this.playerPos);
    const sp = this.pickRespawnPoint(this.occupiedScratch);
    bot.alive = true;
    bot.hp = bot.maxHp;
    bot.pos = { x: sp.x, y: sp.y, z: sp.z };
    bot.vel = { x: 0, y: 0, z: 0 };
    bot.yaw = Math.random() * Math.PI * 2;
    bot.targetYaw = bot.yaw;
    bot.respawnTimer = 0;
    bot.spawnGrace = 0.75;
    bot.poseSpeed = 0;
    bot.targetId = null;
    bot.losTimer = Math.random() * 0.18;
    bot.waypoint = null;
    bot.waypointTimer = 0;
    bot.reactionTimer = 0.28 + Math.random() * 0.16;
    bot.burstRemaining = 0;
    bot.burstPauseTimer = 0;
    bot.fireCooldown = 0.35 + Math.random() * 0.3;
    bot.firingFlashTimer = 0;
    bot.hitFlash = 0;
    bot.stuckTimer = 0;
    bot.flankTimer = 0;
    bot.lastProgressX = sp.x;
    bot.lastProgressZ = sp.z;

    bot.root.visible = true;
    bot.root.position.set(bot.pos.x, bot.pos.y, bot.pos.z);
    bot.root.rotation.set(0, bot.yaw, 0);
    bot.root.scale.setScalar(1);
    bot.muzzleFlash.visible = false;
    bot.muzzleMat.opacity = 0;

    if (bot.lastFlashOn) {
      for (const entry of bot.rig.flashMeshes) {
        entry.mesh.material = entry.baseMat;
      }
      bot.lastFlashOn = false;
    }
  }

  private pickRespawnPoint(occupied: readonly Vec3[]): Vec3 {
    const anchors = YARD_SPAWNS;
    const start = Math.floor(Math.random() * anchors.length);
    let best = SWITCHYARD.playerSpawn;
    let bestScore = -Infinity;
    for (let i = 0; i < anchors.length; i++) {
      const candidate = anchors[(start + i) % anchors.length];
      let nearest = Infinity;
      let exposure = 0;
      const eye = this.tmpCandidateEye;
      eye.x = candidate.x;
      eye.y = candidate.y + STANDING_EYE;
      eye.z = candidate.z;
      for (const pos of occupied) {
        const dist = Math.hypot(candidate.x - pos.x, candidate.y - pos.y, candidate.z - pos.z);
        nearest = Math.min(nearest, dist);
        if (dist < BOT_DETECT_RANGE) {
          this.tmpOtherEye.x = pos.x;
          this.tmpOtherEye.y = pos.y + STANDING_EYE;
          this.tmpOtherEye.z = pos.z;
          if (this.worldHasLos(this.tmpOtherEye, eye)) {
            exposure += 1 - dist / (BOT_DETECT_RANGE * 1.5);
          }
        }
      }
      const score = nearest < 2
        ? nearest - 100 // Keep actors from stacking even if the point has cover.
        : Math.min(nearest, 24) - Math.max(0, SPAWN_MIN_DISTANCE - nearest) - exposure * 12;
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return { ...best };
  }

  private worldHasLos(from: Vec3, to: Vec3): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.2) return true;
    const inv = 1 / dist;
    this.tmpDir.x = dx * inv;
    this.tmpDir.y = dy * inv;
    this.tmpDir.z = dz * inv;
    return !this.worldRaycast(from, this.tmpDir, dist - 0.15);
  }

  private worldRaycast(origin: Vec3, dir: Vec3, maxDist: number) {
    return raycastWorld(SWITCHYARD, origin, dir, maxDist);
  }

  // ---------------------------------------------------------------------------
  // Main Loop & Fixed Step
  // ---------------------------------------------------------------------------

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const elapsed = Math.max(0, (nowMs - this.lastFrameMs) * 0.001);
    const frameDt = Math.min(0.05, elapsed);
    this.lastFrameMs = nowMs;
    if (!this.visible || document.hidden) return;

    this.fpsAccum += elapsed;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.phase === "menu") {
      this.menuOrbitAngle += frameDt * 0.11;
      this.menuRenderAccum += frameDt;
      if (this.menuRenderAccum < MENU_RENDER_INTERVAL) return;
      this.menuRenderAccum = 0;
      this.camera.position.set(
        Math.cos(this.menuOrbitAngle) * 26,
        11,
        Math.sin(this.menuOrbitAngle) * 22,
      );
      this.camera.lookAt(0, 0.5, 0);
      this.sceneHandle.updateRelay(this.relayIndex, false, nowMs * 0.001);
      this.updateVisibleBots();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const simulating = this.pointerLocked && !this.weaponMenuOpen &&
      (this.phase === "playing" || this.phase === "respawning") &&
      (this.mode !== "public-dm" || this.lobbyConnected);
    if (simulating) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
      } else {
        this.accumulator = Math.min(this.accumulator + frameDt, FIXED_DT * MAX_SIM_STEPS);
        let steps = 0;
        while (this.accumulator >= FIXED_DT && steps < MAX_SIM_STEPS) {
          this.stepSimulation(FIXED_DT);
          this.accumulator -= FIXED_DT;
          steps++;
        }
      }
    } else {
      this.accumulator = 0;
    }

    if (this.mode === "public-dm") this.stepRemotePlayers(frameDt);
    if (simulating || this.mode === "public-dm") this.effects.update(frameDt);
    this.sceneHandle.updateRelay(this.relayIndex, this.relayContested, nowMs * 0.001);
    this.syncCameraAndViewModel(simulating ? frameDt : 0);
    this.updateVisibleBots();
    this.renderer.render(this.scene, this.camera);
    if (this.phase === "playing" && !this.scoped) {
      this.viewModels.renderOverlay(this.renderer, this.camera);
    }

    this.hudEmitAccum += frameDt;
    if ((this.hudDirty && this.hudEmitAccum >= HUD_DIRTY_MIN_INTERVAL) ||
      (simulating && this.hudEmitAccum >= HUD_EMIT_INTERVAL)) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  };

  private stepSimulation(dt: number): void {
    if (this.phase !== "playing" && this.phase !== "respawning") return;
    // Match timer & spawn protection
    if (this.spawnProtectTimer > 0) {
      this.spawnProtectTimer = Math.max(0, this.spawnProtectTimer - dt);
    }
    if (this.mode === "bots") {
      this.matchTimeRemaining = Math.max(0, this.matchTimeRemaining - dt);
      if (this.matchTimeRemaining <= 0) {
        this.endMatch();
        return;
      }
    }

    // Transient feedback decay
    this.hitMarker = Math.max(0, this.hitMarker - dt * 4.8);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    this.streakBannerTimer = Math.max(0, this.streakBannerTimer - dt);
    this.fovPunch = Math.max(0, this.fovPunch - dt * 22);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.timeSinceShot += dt;
    if (this.timeSinceShot >= SPRAY_RESET_SEC) this.shotIndex = 0;
    const recovery = Math.exp(-(this.timeSinceShot < 0.1 ? 6 : 18) * dt);
    this.recoilPitch *= recovery;
    this.recoilYaw *= recovery;
    this.dynamicSpread *= recovery;

    // Age kill feed
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].age += dt;
      if (this.killFeed[i].age >= KILL_FEED_TTL) {
        this.killFeed.splice(i, 1);
      }
    }

    if (this.mode === "public-dm") {
      if (this.phase === "playing") this.stepPlayer(dt);
      return;
    }

    // Player respawn countdown
    if (this.phase === "respawning") {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawnPlayer();
        this.phase = "playing";
        this.emitHud();
      }
    } else if (this.phase === "playing") {
      this.stepPlayer(dt);
    }

    if (this.isMatchEnded()) return;
    this.relayTime -= dt;
    if (this.relayTime <= 0) {
      this.relayIndex = (this.relayIndex + 1) % RELAYS.length;
      this.relayTime += RELAY_DURATION;
      this.relayOwner = null;
      this.relayHold = 0;
      for (const bot of this.bots) bot.waypoint = null;
    }
    this.stepBots(dt);
    if (!this.isMatchEnded()) this.stepRelay(dt);
  }

  private isMatchEnded(): boolean {
    return this.phase === "ended";
  }

  private stepRelay(dt: number): void {
    const relay = RELAYS[this.relayIndex];
    let owner = this.phase === "playing" && isOnRelay(this.playerPos, relay) ? "player" : null;
    this.relayContested = false;
    for (const bot of this.bots) {
      if (!bot.alive || !isOnRelay(bot.pos, relay)) continue;
      if (owner) {
        this.relayContested = true;
        owner = null;
        break;
      }
      owner = bot.id;
    }

    if (owner !== this.relayOwner) {
      this.relayHold = 0;
      this.relayOwner = owner;
    }
    if (!owner) return;
    this.relayHold += dt;
    if (this.relayHold < RELAY_TICK) return;
    this.relayHold -= RELAY_TICK;
    this.relayPoints.set(owner, (this.relayPoints.get(owner) ?? 0) + 1);
    this.checkScoreLimit(owner);
    this.hudDirty = true;
  }

  private scoreOf(id: string): number {
    if (this.mode === "public-dm") {
      if (id === "player") return this.playerKills * 10 + this.playerHeadshots * 2;
      const remote = this.remotePlayers.get(id);
      return remote ? (remote.score ?? remote.kills * 10) : 0;
    }
    const kills = id === "player" ? this.playerKills : (this.botById.get(id)?.kills ?? 0);
    return kills + (this.relayPoints.get(id) ?? 0);
  }

  private checkScoreLimit(id: string): void {
    if (this.mode === "public-dm") return;
    if (this.scoreOf(id) >= SCORE_LIMIT) this.endMatch();
  }

  private stepPlayer(dt: number): void {
    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);

    let inFwd = 0;
    let inRight = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) inFwd += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) inFwd -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) inRight += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) inRight -= 1;

    const crouchWanted =
      this.keys.has("ControlLeft") || this.keys.has("ControlRight") || this.keys.has("KeyC");
    const wasCrouching = this.playerCrouching;
    const ceiling = this.playerCrouching && !crouchWanted && this.worldRaycast(
      { x: this.playerPos.x, y: this.playerPos.y + CROUCH_HEIGHT - 0.08, z: this.playerPos.z },
      { x: 0, y: 1, z: 0 },
      STANDING_HEIGHT - CROUCH_HEIGHT + 0.08,
    );
    this.playerCrouching = crouchWanted || !!ceiling || this.slideTimer > 0;

    // Momentum slide when pressing crouch while sprinting/moving fast on ground
    const preHorizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (!wasCrouching && crouchWanted && this.playerGrounded && preHorizSpeed > 6.0 && this.dashCooldown <= 0) {
      this.triggerDash(true);
    }

    const aiming = this.isAiming();
    if (this.playerCrouching || aiming || this.dashTimer > 0 || this.stamina <= MIN_SPRINT_STAMINA) {
      this.stopSprint();
    }
    const moving = inFwd !== 0 || inRight !== 0;
    this.activeSprint = moving && this.playerGrounded ? this.sprintMode : null;
    if (this.activeSprint) {
      this.stamina = Math.max(0, this.stamina - dt * SPRINT_DRAIN[this.activeSprint]);
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.28);
    }

    const def = WEAPONS[this.activeWeaponId];
    const baseSpeed = this.playerCrouching
      ? 3.15
      : this.activeSprint
        ? SPRINT_SPEED[this.activeSprint]
        : aiming
          ? 3.3
          : 5.9;
    const maxSpeed = baseSpeed * def.moveSpeedMult;

    let wishX = fwdX * inFwd + rightX * inRight;
    let wishZ = fwdZ * inFwd + rightZ * inRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.001) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      const speed = this.slideTimer > 0 ? SLIDE_SPEED : DASH_SPEED;
      const t = this.slideTimer > 0 ? 0.65 + 0.35 * (this.slideTimer / SLIDE_DURATION_SEC) : 1;
      this.playerVel.x = this.dashDirX * speed * t;
      this.playerVel.z = this.dashDirZ * speed * t;
    } else {
      updatePlanarVelocity(this.playerVel, wishX, wishZ, maxSpeed, this.playerGrounded, dt);
    }
    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
    }

    // Coyote time & jump buffer
    const wasGrounded = this.playerGrounded;
    const preLandingVelY = this.playerVel.y;
    if (this.playerGrounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.playerVel.y = JUMP_SPEED;
      this.playerGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.slideTimer = 0;
    }

    this.playerVel.y -= GRAVITY * dt;
    const height = this.playerCrouching ? CROUCH_HEIGHT : STANDING_HEIGHT;

    this.prevMoveScratch.x = this.playerPos.x;
    this.prevMoveScratch.z = this.playerPos.z;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;
    this.playerPos = resolveHorizontalCollision(SWITCHYARD, this.playerPos, PLAYER_RADIUS, height);
    // Remove velocity lost to the wall without treating collision correction as player input.
    const movedX = (this.playerPos.x - this.prevMoveScratch.x) / dt;
    const movedZ = (this.playerPos.z - this.prevMoveScratch.z) / dt;
    this.playerVel.x = clamp(movedX, Math.min(0, this.playerVel.x), Math.max(0, this.playerVel.x));
    this.playerVel.z = clamp(movedZ, Math.min(0, this.playerVel.z), Math.max(0, this.playerVel.z));

    const gy = getGroundHeightAt(SWITCHYARD, this.playerPos.x, this.playerPos.y, this.playerPos.z, 0.28);
    this.playerPos.y += this.playerVel.y * dt;
    if (this.playerPos.y <= gy) {
      this.playerPos.y = gy;
      this.playerVel.y = 0;
      this.playerGrounded = true;
    } else if (this.playerVel.y <= 0 && this.playerPos.y - gy <= 0.14) {
      this.playerPos.y = gy;
      this.playerVel.y = 0;
      this.playerGrounded = true;
    } else {
      this.playerGrounded = false;
    }

    // Crisp landing dip spring
    if (!wasGrounded && this.playerGrounded && preLandingVelY < -2.2) {
      const impact = clamp((-preLandingVelY - 2.2) / 10, 0, 1);
      this.landingDipVel -= 1.35 * (0.45 + impact * 0.85);
      this.audio.playFootstep(gy > 0.15 ? "metal" : "stone", true);
    }
    this.landingDipVel += (-this.landingDip * 85 - this.landingDipVel * 14) * dt;
    this.landingDip = clamp(this.landingDip + this.landingDipVel * dt, -0.18, 0.06);

    // Subtle camera roll when strafing / dashing
    const targetRoll = clamp(-inRight * 0.022 * (this.dashTimer > 0 ? 1.8 : 1), -0.045, 0.045);
    this.cameraRoll += (targetRoll - this.cameraRoll) * Math.min(1, dt * 12);

    const targetEye = this.playerCrouching ? CROUCH_EYE : STANDING_EYE;
    this.eyeHeightCurrent += (targetEye - this.eyeHeightCurrent) * Math.min(1, dt * 16);

    // Footstep cadence (suppressed while sliding/dashing)
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.playerGrounded && horizSpeed > 1.2 && this.slideTimer <= 0 && this.dashTimer <= 0) {
      this.stepAccum += horizSpeed * dt;
      if (this.stepAccum >= 2.25) {
        this.stepAccum = 0;
        this.audio.playFootstep(gy > 0.15 ? "metal" : "stone", this.activeSprint !== null);
      }
    }

    // Reloading
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.finishReload();
      }
    }

    // Firing
    const wantsShot = this.fireBuffer > 0 || (def.automatic && this.fireHeld);
    const wasCoolingDown = this.fireCooldown > 0;
    this.fireCooldown -= dt;
    if (wantsShot && !this.reloading && this.fireCooldown <= 1e-9) {
      // Carry at most one tick of overshoot during a continuous firing sequence.
      const carry = wasCoolingDown && def.automatic && this.fireHeld ? Math.min(0, this.fireCooldown) : 0;
      this.fireBuffer = 0;
      this.firePlayerWeapon();
      this.fireCooldown += carry;
    } else {
      this.fireCooldown = Math.max(0, this.fireCooldown);
      this.fireBuffer = Math.max(0, this.fireBuffer - dt);
    }
  }

  private triggerDash(isSlide = false): void {
    if (this.dashCooldown > 0 || this.phase !== "playing") return;
    this.stopSprint();
    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);
    let inFwd = 0;
    let inRight = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) inFwd += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) inFwd -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) inRight += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) inRight -= 1;
    let dx = fwdX * inFwd + rightX * inRight;
    let dz = fwdZ * inFwd + rightZ * inRight;
    const len = Math.hypot(dx, dz);
    if (len < 0.001) {
      dx = fwdX;
      dz = fwdZ;
    } else {
      dx /= len;
      dz /= len;
    }
    this.dashDirX = dx;
    this.dashDirZ = dz;
    const slide = isSlide || (this.playerCrouching && this.playerGrounded);
    this.dashTimer = slide ? SLIDE_DURATION_SEC : DASH_DURATION_SEC;
    this.slideTimer = slide ? SLIDE_DURATION_SEC : 0;
    this.dashCooldown = DASH_COOLDOWN_SEC;
    this.setScoped(false);
    this.fovPunch = Math.min(9, this.fovPunch + (slide ? 6.5 : 8));
    this.audio.playFootstep("metal", true);
    this.hudDirty = true;
  }

  private unlockAudio(): void {
    this.audio.unlock();
    this.soundBank.useContext(this.audio.getContext());
  }

  private resetGunAccuracy(): void {
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.dynamicSpread = 0;
    this.shotIndex = 0;
    this.timeSinceShot = Infinity;
  }

  private getShotSpread(): number {
    return shotSpread(
      WEAPONS[this.activeWeaponId],
      Math.hypot(this.playerVel.x, this.playerVel.z),
      this.playerGrounded,
      this.playerCrouching,
      this.scoped,
      this.dynamicSpread,
      this.isAiming() ? this.aimBlend : 0,
    );
  }

  private startReload(): void {
    if (this.reloading || this.phase !== "playing") return;
    const def = WEAPONS[this.activeWeaponId];
    if (def.isMelee) return;
    const owned = this.inventory.get(this.activeWeaponId);
    if (!owned || owned.mag >= def.magSize || owned.reserve <= 0) return;

    this.reloading = true;
    this.reloadDuration = def.reloadSec;
    this.reloadTimer = def.reloadSec;
    this.stopSprint();
    this.setScoped(false);
    this.viewModels.triggerReload(def.reloadSec);
    if (!this.soundBank.playReload(def.id, "out")) this.audio.playReloadStart();
    this.emitHud();
  }

  private finishReload(): void {
    this.reloading = false;
    this.reloadTimer = 0;
    const def = WEAPONS[this.activeWeaponId];
    const owned = this.inventory.get(this.activeWeaponId);
    if (!owned) return;
    const needed = def.magSize - owned.mag;
    const take = Math.min(needed, owned.reserve);
    owned.mag += take;
    owned.reserve -= take;
    if (!this.soundBank.playReload(def.id, "in")) this.audio.playReloadFinish();
    this.emitHud();
  }

  private firePlayerWeapon(): void {
    const def = WEAPONS[this.activeWeaponId];
    const owned = this.inventory.get(this.activeWeaponId);
    if (!owned) return;

    if (!def.isMelee && owned.mag <= 0) {
      this.audio.playEmptyClick();
      this.fireCooldown = 0.25;
      this.startReload();
      return;
    }

    if (!def.isMelee) {
      owned.mag--;
      if (owned.mag === 0 && owned.reserve <= 0) {
        owned.reserve = def.reserveMax; // DM infinite reserve feel
      }
    }

    this.fireCooldown = 60 / def.fireRateRpm;
    this.stopSprint();
    this.spawnProtectTimer = 0; // Firing cancels spawn protection immediately
    this.viewModels.triggerFire();
    if (!this.soundBank.playWeaponShot(def.id, 0.78)) {
      this.audio.playShot(def.id, 0);
    }

    const origin = this.tmpOrigin;
    origin.x = this.playerPos.x;
    origin.y = this.playerPos.y + this.eyeHeightCurrent + this.landingDip;
    origin.z = this.playerPos.z;
    this.camera.position.set(origin.x, origin.y, origin.z);
    this.setPlayerAimRotation(this.camera.rotation);
    const muzzleVec = this.viewModels.getMuzzleWorldPos(this.tmpVecB);
    if (!this.worldHasLos(origin, muzzleVec)) muzzleVec.set(origin.x, origin.y, origin.z);
    this.tmpEuler.copy(this.camera.rotation);
    const aim = this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpVecC.set(0, 0, -1).applyQuaternion(aim);
    this.tmpRight.set(1, 0, 0).applyQuaternion(aim);
    this.tmpUp.set(0, 1, 0).applyQuaternion(aim);

    if (!def.isMelee) {
      this.effects.spawnMuzzleFlash(muzzleVec, this.tmpVecC);
      if (def.id !== "awp") {
        this.effects.spawnShellCasing(muzzleVec, this.tmpRight, this.tmpUp);
      }
    }

    const baseSpread = this.getShotSpread();
    const killsBefore = this.playerKills;
    let anyHit = false;
    let anyHeadshot = false;
    const tracerWidth = def.id === "awp" ? 0.032 : def.id === "deagle" ? 0.025 : 0.021;
    for (let p = 0; p < def.pellets; p++) {
      const radius = Math.sqrt(Math.random()) * baseSpread;
      const angle = Math.random() * Math.PI * 2;
      const rx = Math.cos(angle) * radius;
      const ry = Math.sin(angle) * radius;
      const dirVec = this.tmpVecD
        .copy(this.tmpVecC)
        .addScaledVector(this.tmpRight, rx)
        .addScaledVector(this.tmpUp, ry)
        .normalize();
      this.tmpDir.x = dirVec.x;
      this.tmpDir.y = dirVec.y;
      this.tmpDir.z = dirVec.z;

      const wallHit = this.worldRaycast(origin, this.tmpDir, def.range);
      const maxHitDist = wallHit ? wallHit.dist : def.range;

      // Closest alive target hit (bots in bots mode, remote players in public-dm)
      let bestBot: BotEntity | null = null;
      let bestRemote: RemotePlayerEntity | null = null;
      let bestDist = maxHitDist;
      let bestHeadshot = false;
      let bestPoint: Vec3 | null = null;

      if (this.mode === "public-dm") {
        for (const remote of this.remotePlayers.values()) {
          if (!remote.alive) continue;
          const hit = raycastZombieHit(
            origin,
            this.tmpDir,
            bestDist,
            remote.pos,
            BOT_RADIUS,
            BOT_BODY_HEIGHT,
            BOT_HEAD_Y,
            BOT_HEAD_RADIUS,
          );
          if (hit && hit.dist < bestDist) {
            bestDist = hit.dist;
            bestRemote = remote;
            bestHeadshot = hit.headshot;
            bestPoint = hit.point;
          }
        }
      } else {
        for (const bot of this.bots) {
          if (!bot.alive) continue;
          const hit = raycastZombieHit(
            origin,
            this.tmpDir,
            bestDist,
            bot.pos,
            BOT_RADIUS,
            BOT_BODY_HEIGHT,
            BOT_HEAD_Y,
            BOT_HEAD_RADIUS,
          );
          if (hit && hit.dist < bestDist) {
            bestDist = hit.dist;
            bestBot = bot;
            bestHeadshot = hit.headshot;
            bestPoint = hit.point;
          }
        }
      }

      if (this.mode === "public-dm" && p === 0) {
        const end = bestPoint ?? wallHit?.point ?? this.tmpVecE.set(origin.x, origin.y, origin.z).addScaledVector(dirVec, maxHitDist);
        this.queueLobbyAction({
          type: "shot",
          origin: { ...origin },
          dir: { ...this.tmpDir },
          end: def.isMelee ? undefined : { x: end.x, y: end.y, z: end.z },
          weaponId: def.id,
        });
      }
      if (bestRemote && bestPoint) {
        this.queueLobbyAction({
          type: "hit",
          targetId: bestRemote.id,
          targetLife: bestRemote.life,
          headshot: bestHeadshot,
          weaponId: def.id,
        });
        const endPt = this.tmpVecE.set(bestPoint.x, bestPoint.y, bestPoint.z);
        if (!def.isMelee) {
          this.effects.spawnTracer(muzzleVec, endPt, 0xffe49e, tracerWidth);
        }
      } else if (bestBot && bestPoint) {
        anyHit = true;
        if (bestHeadshot) anyHeadshot = true;
        const dmg = Math.round(def.damage * (bestHeadshot ? def.headshotMult : 1));
        const wasAlive = bestBot.alive;
        this.applyDamageToBot(bestBot, dmg, "player", "YOU", def.id, bestHeadshot);
        const killedThis = wasAlive && !bestBot.alive;
        const endPt = this.tmpVecE.set(bestPoint.x, bestPoint.y, bestPoint.z);
        if (!def.isMelee) {
          const color = bestHeadshot ? 0xfacc15 : killedThis ? 0xff6b6b : 0xffe49e;
          this.effects.spawnTracer(muzzleVec, endPt, color, tracerWidth);
        }
        const norm = this.tmpVecF.set(-this.tmpDir.x, -this.tmpDir.y + 0.3, -this.tmpDir.z).normalize();
        this.effects.spawnImpact(endPt, norm, true, bestHeadshot);
        if (killedThis && bestHeadshot) {
          this.effects.spawnImpact(endPt, norm, false, true);
        }
      } else if (wallHit) {
        const endPt = this.tmpVecE.set(wallHit.point.x, wallHit.point.y, wallHit.point.z);
        const norm = this.tmpVecF.set(wallHit.normal.x, wallHit.normal.y, wallHit.normal.z);
        if (!def.isMelee) {
          this.effects.spawnTracer(muzzleVec, endPt, 0xffe49e, tracerWidth * 0.9);
          this.effects.spawnBulletDecal(endPt, norm);
        }
        this.effects.spawnImpact(endPt, norm, false, false);
      } else if (!def.isMelee) {
        const endPt = this.tmpVecA.set(origin.x, origin.y, origin.z).addScaledVector(dirVec, maxHitDist);
        this.effects.spawnTracer(muzzleVec, endPt, 0xffe49e, tracerWidth * 0.85);
      }
      if (this.phase !== "playing") break;
    }

    if (anyHit) {
      const killed = this.playerKills > killsBefore;
      if (!this.hitMarkerKill || this.hitMarker <= 0.35 || killed) {
        this.hitMarker = 1;
        this.hitMarkerHeadshot = anyHeadshot;
        this.hitMarkerKill = killed;
      }
      if (!killed) this.audio.playHitMarker(anyHeadshot);
    }

    const index = this.shotIndex++;
    this.timeSinceShot = 0;
    this.recoilPitch = Math.min(0.14, this.recoilPitch + def.recoilPitch * (index > 4 ? 0.72 : 1));
    this.recoilYaw = clamp(this.recoilYaw + sprayYaw(index) * def.recoilYaw, -0.05, 0.05);
    this.dynamicSpread = Math.min(0.08, this.dynamicSpread + def.spreadPerShot);
    this.hudDirty = true;

    if (def.id === "awp" && this.scoped) {
      this.setScoped(false);
    }
    if (!def.isMelee && owned.mag <= 0) {
      this.startReload();
    }
  }

  private applyDamageToBot(
    bot: BotEntity,
    dmg: number,
    attackerId: string,
    attackerName: string,
    weapon: WeaponId,
    headshot: boolean,
  ): void {
    if (!bot.alive || this.isMatchEnded()) return;
    const killerIsPlayer = attackerId === "player";
    if (killerIsPlayer) {
      const stats = this.damageByBot.get(bot.id) ?? { damage: 0, hits: 0 };
      stats.damage += Math.min(dmg, bot.hp);
      stats.hits++;
      this.damageByBot.set(bot.id, stats);
    }
    bot.hp -= dmg;
    bot.hitFlash = 1.0;

    // Reactive bot AI: flip strafe & acquire attacker if hit while alive
    if (bot.hp > 0 && attackerId !== bot.targetId) {
      const attackerPos = attackerId === "player" ? this.playerPos : this.botById.get(attackerId)?.pos;
      if (attackerPos && Math.hypot(attackerPos.x - bot.pos.x, attackerPos.z - bot.pos.z) < BOT_DETECT_RANGE) {
        bot.targetId = attackerId;
        bot.reactionTimer = Math.min(bot.reactionTimer, 0.16);
        bot.strafeDir = bot.strafeDir === 0 ? (Math.random() < 0.5 ? -1 : 1) : -bot.strafeDir;
      }
    }

    if (bot.hp <= 0) {
      bot.alive = false;
      bot.hp = 0;
      bot.deaths++;
      bot.respawnTimer = RESPAWN_DELAY_SEC;
      bot.deathTiltDir = Math.random() < 0.5 ? 1 : -1;
      bot.muzzleFlash.visible = false;
      bot.muzzleMat.opacity = 0;

      if (killerIsPlayer) {
        this.playerKills++;
        this.streak++;
        this.audio.playKillConfirm(this.streak);
        if (this.streak >= 2) {
          this.streakBannerTimer = STREAK_BANNER_TTL;
          this.audio.playKillStreak(this.streak);
        }
        if (headshot) {
          this.playerHeadshots++;
          this.hitstopTimer = 0.024; // Crisp headshot kill hitstop
          this.fovPunch = Math.min(8, this.fovPunch + 3.6);
        } else {
          this.fovPunch = Math.min(6, this.fovPunch + 2.0);
        }
        // DM kill reward: heal + armor + ammo top-off for seamless streaks
        this.hp = Math.min(this.maxHp, this.hp + KILL_HEAL);
        this.armor = Math.min(this.maxArmor, this.armor + 15);
        const owned = this.inventory.get(this.activeWeaponId);
        const def = WEAPONS[this.activeWeaponId];
        if (owned && !def.isMelee) {
          const refund = def.id === "awp" ? 2 : 6;
          owned.mag = Math.min(def.magSize, owned.mag + refund);
        }
      } else {
        const killerBot = this.botById.get(attackerId);
        if (killerBot) {
          killerBot.kills++;
          if (headshot) killerBot.headshots++;
          killerBot.hp = Math.min(killerBot.maxHp, killerBot.hp + KILL_HEAL);
        }
      }

      this.pushKillFeed(attackerName, killerIsPlayer, bot.name, false, weapon, headshot);

      this.checkScoreLimit(attackerId);
      this.emitHud();
    }
  }

  private applyDamageToPlayer(dmg: number, attacker: BotEntity, headshot: boolean): void {
    if (this.phase !== "playing") return;

    // Armor absorbs ~45% of incoming damage
    const armorAbsorb = Math.min(this.armor, Math.round(dmg * 0.45));
    this.armor -= armorAbsorb;
    const hpDmg = Math.max(1, dmg - Math.round(armorAbsorb * 0.65));
    this.hp = Math.max(0, this.hp - hpDmg);
    this.damageFlash = Math.min(1, this.damageFlash + 0.72);
    this.hudDirty = true;

    const dx = attacker.pos.x - this.playerPos.x;
    const dz = attacker.pos.z - this.playerPos.z;
    const worldAngle = Math.atan2(dx, -dz);
    this.damageDirAngle = normalizeAngle(worldAngle + this.playerYaw);

    if (this.hp <= 0) {
      if (!this.soundBank.playDeath()) this.audio.playPlayerDeath();
      this.playerDeaths++;
      attacker.kills++;
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + KILL_HEAL);
      if (headshot) attacker.headshots++;
      this.killedBy = attacker.name;
      const stats = this.damageByBot.get(attacker.id);
      this.lastKillerDamageDealt = stats?.damage ?? 0;
      this.lastKillerHits = stats?.hits ?? 0;
      this.streak = 0;
      this.streakBannerTimer = 0;
      this.respawnTimer = RESPAWN_DELAY_SEC;
      this.phase = "respawning";
      this.clearInput();
      this.setScoped(false);
      this.pushKillFeed(attacker.name, false, "YOU", true, attacker.weapon, headshot);

      this.checkScoreLimit(attacker.id);
      this.emitHud();
    } else if (!this.soundBank.playDamage()) {
      this.audio.playPlayerHurt();
    }
  }

  private pushKillFeed(
    killer: string,
    killerIsPlayer: boolean,
    victim: string,
    victimIsPlayer: boolean,
    weapon: WeaponId,
    headshot: boolean,
  ): void {
    this.killFeed.unshift({
      id: this.nextKillFeedId++,
      killer,
      killerIsPlayer,
      victim,
      victimIsPlayer,
      weapon,
      headshot,
      age: 0,
    });
    if (this.killFeed.length > MAX_KILL_FEED) {
      this.killFeed.length = MAX_KILL_FEED;
    }
  }

  private endMatch(): void {
    if (this.phase === "ended") return;
    const board = this.buildScoreboard();
    this.winnerName = board.length > 0 ? board[0].name : "YOU";
    this.phase = "ended";
    this.clearInput();
    this.weaponMenuOpen = false;
    this.scoreboardOpen = true;
    this.setScoped(false);
    this.exitPointerLock();
    this.emitHud();
  }

  // ---------------------------------------------------------------------------
  // Shooting Bot AI (TRUE Free-For-All!)
  // ---------------------------------------------------------------------------

  private stepBots(dt: number): void {
    const { cooldownScale, reactionScale } = BOT_DIFFICULTY[this.difficulty];
    for (const bot of this.bots) {
      if (this.phase === "ended") break;
      if (bot.hitFlash > 0) {
        bot.hitFlash = Math.max(0, bot.hitFlash - dt * 6.5);
      }

      if (bot.firingFlashTimer > 0) {
        bot.firingFlashTimer -= dt;
        if (bot.firingFlashTimer <= 0) {
          bot.muzzleFlash.visible = false;
          bot.muzzleMat.opacity = 0;
        } else {
          bot.muzzleMat.opacity = (bot.firingFlashTimer / 0.055) * 0.95;
        }
      }

      if (!bot.alive) {
        bot.respawnTimer -= dt;
        const progress = 1 - Math.max(0, bot.respawnTimer / RESPAWN_DELAY_SEC);
        const fallT = Math.min(1, progress * 2.5);
        const eased = 1 - (1 - fallT) * (1 - fallT);
        bot.root.rotation.set(bot.deathTiltDir * eased * (Math.PI * 0.49), bot.yaw, 0);
        bot.root.position.y = bot.pos.y - Math.max(0, progress - 0.5) * 1.1;
        const sinkScale = progress > 0.7 ? Math.max(0.01, 1 - (progress - 0.7) / 0.3) : 1;
        bot.root.scale.setScalar(sinkScale);
        if (bot.lastFlashOn) {
          for (const entry of bot.rig.flashMeshes) entry.mesh.material = entry.baseMat;
          bot.lastFlashOn = false;
        }

        if (bot.respawnTimer <= 0) {
          this.respawnBot(bot);
        }
        continue;
      }

      bot.spawnGrace = Math.max(0, bot.spawnGrace - dt);
      // Keep a visible target through a burst. Run the wider scan only on loss.
      bot.losTimer -= dt;
      if (bot.losTimer <= 0) {
        bot.losTimer = 0.16 + Math.random() * 0.08;
        this.tmpBotEye.x = bot.pos.x;
        this.tmpBotEye.y = bot.pos.y + BOT_EYE_Y;
        this.tmpBotEye.z = bot.pos.z;
        const current = bot.targetId ? this.getTargetInfo(bot.targetId) : null;
        let keepTarget = false;
        if (current && Math.hypot(current.pos.x - this.tmpBotEye.x, current.pos.z - this.tmpBotEye.z) <= BOT_DETECT_RANGE + 3) {
          this.tmpAim.x = current.pos.x;
          this.tmpAim.y = current.pos.y + current.eyeY;
          this.tmpAim.z = current.pos.z;
          keepTarget = this.worldHasLos(this.tmpBotEye, this.tmpAim);
        }
        if (!keepTarget) {
          bot.targetId = this.findNearestVisibleEnemy(bot);
          bot.reactionTimer = 0.3 + Math.random() * 0.15;
          bot.burstRemaining = 0;
          bot.burstPauseTimer = 0;
        }
      }

      const targetInfo = bot.targetId ? this.getTargetInfo(bot.targetId) : null;
      let wishX = 0;
      let wishZ = 0;

      if (targetInfo) {
        const dx = targetInfo.pos.x - bot.pos.x;
        const dz = targetInfo.pos.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        bot.targetYaw = Math.atan2(dx, dz);
        bot.yaw = dampAngle(bot.yaw, bot.targetYaw, 8.2, dt);

        // Dynamic gunfight strafing
        bot.strafeTimer -= dt;
        if (bot.strafeTimer <= 0) {
          bot.strafeTimer = 0.75 + Math.random() * 1.15;
          bot.strafeDir = Math.random() < 0.18 ? 0 : Math.random() < 0.5 ? -1 : 1;
        }

        const dirX = dist > 0.01 ? dx / dist : 0;
        const dirZ = dist > 0.01 ? dz / dist : 1;
        const rightX = -dirZ;
        const rightZ = dirX;

        wishX += rightX * bot.strafeDir * BOT_STRAFE_SPEED;
        wishZ += rightZ * bot.strafeDir * BOT_STRAFE_SPEED;

        const idealMin = bot.weapon === "nova" ? 5 : bot.weapon === "awp" ? 16 : 9;
        const idealMax = bot.weapon === "nova" ? 11 : bot.weapon === "awp" ? 28 : 19;
        if (dist > idealMax) {
          wishX += dirX * BOT_MOVE_SPEED * 0.78;
          wishZ += dirZ * BOT_MOVE_SPEED * 0.78;
        } else if (dist < idealMin) {
          wishX -= dirX * BOT_MOVE_SPEED * 0.55;
          wishZ -= dirZ * BOT_MOVE_SPEED * 0.55;
        }

        // A brief slowdown telegraphs a firing window between strafes.
        if (bot.reactionTimer <= 0.1 && bot.burstPauseTimer <= 0.1 &&
          Math.abs(normalizeAngle(bot.targetYaw - bot.yaw)) <= BOT_FIRE_ALIGNMENT * 2) {
          wishX *= 0.35;
          wishZ *= 0.35;
        }
        if (bot.reactionTimer > 0) {
          bot.reactionTimer -= dt / reactionScale;
        } else {
          const cooldownStep = dt / cooldownScale;
          bot.fireCooldown = Math.max(0, bot.fireCooldown - cooldownStep);
          if (bot.burstPauseTimer > 0) {
            bot.burstPauseTimer -= cooldownStep;
          } else if (
            bot.spawnGrace <= 0 && bot.fireCooldown <= 0 &&
            Math.abs(normalizeAngle(bot.targetYaw - bot.yaw)) <= BOT_FIRE_ALIGNMENT &&
            this.fireBotWeapon(bot, targetInfo.pos, targetInfo.eyeY)
          ) {
            if (bot.burstRemaining <= 0) {
              bot.burstRemaining =
                bot.weapon === "awp" || bot.weapon === "nova" || bot.weapon === "deagle"
                  ? 1
                  : 2 + Math.floor(Math.random() * 3);
            }
            bot.burstRemaining--;
            if (bot.burstRemaining <= 0) {
              bot.burstPauseTimer = 0.38 + Math.random() * 0.42;
            }
          }
        }
      }

      const relay = RELAYS[this.relayIndex];
      const onRelay = isOnRelay(bot.pos, relay);
      const opponentDistance = targetInfo
        ? Math.hypot(targetInfo.pos.x - bot.pos.x, targetInfo.pos.z - bot.pos.z)
        : Infinity;
      if (!onRelay && opponentDistance > 8) {
        bot.waypointTimer -= dt;
        if (!bot.waypoint || bot.waypointTimer <= 0 ||
          Math.hypot(bot.waypoint.x - bot.pos.x, bot.waypoint.z - bot.pos.z) < 0.55) {
          bot.waypoint = this.relayNavigation(bot.pos, this.relayIndex);
          bot.waypointTimer = 0.48 + Math.random() * 0.2;
        }
        const dx = bot.waypoint.x - bot.pos.x;
        const dz = bot.waypoint.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.1) {
          wishX = dx / dist * BOT_MOVE_SPEED;
          wishZ = dz / dist * BOT_MOVE_SPEED;
          if (!targetInfo) {
            bot.targetYaw = Math.atan2(dx, dz);
            bot.yaw = dampAngle(bot.yaw, bot.targetYaw, 6.2, dt);
          }
        }
      }

      // Flank sideways if stuck on a wall/crate for > 0.55s
      if (bot.flankTimer > 0) {
        bot.flankTimer -= dt;
        const rightX = Math.cos(bot.yaw);
        const rightZ = -Math.sin(bot.yaw);
        wishX = rightX * bot.flankSign * BOT_MOVE_SPEED;
        wishZ = rightZ * bot.flankSign * BOT_MOVE_SPEED;
      }

      bot.vel.x += (wishX - bot.vel.x) * Math.min(1, dt * 10);
      bot.vel.z += (wishZ - bot.vel.z) * Math.min(1, dt * 10);

      this.prevMoveScratch.x = bot.pos.x;
      this.prevMoveScratch.z = bot.pos.z;
      bot.pos.x += bot.vel.x * dt;
      bot.pos.z += bot.vel.z * dt;
      // Apply separation before the sweep so it cannot push bots through cover.
      for (const other of this.bots) {
        if (other === bot || !other.alive || Math.abs(bot.pos.y - other.pos.y) > STANDING_HEIGHT) continue;
        const sx = bot.pos.x - other.pos.x;
        const sz = bot.pos.z - other.pos.z;
        const sDist = Math.hypot(sx, sz);
        if (sDist > 0.001 && sDist < 1.15) {
          const push = (1.15 - sDist) * 0.45;
          bot.pos.x += (sx / sDist) * push;
          bot.pos.z += (sz / sDist) * push;
        }
      }

      bot.pos = resolveHorizontalCollision(SWITCHYARD, bot.pos, BOT_RADIUS, STANDING_HEIGHT);
      const gy = getGroundHeightAt(SWITCHYARD, bot.pos.x, bot.pos.y, bot.pos.z, 0.28);
      bot.pos.y += (gy - bot.pos.y) * Math.min(1, dt * 16);

      // Stuck detection
      const moved = Math.hypot(bot.pos.x - bot.lastProgressX, bot.pos.z - bot.lastProgressZ);
      if (moved > 0.35) {
        bot.lastProgressX = bot.pos.x;
        bot.lastProgressZ = bot.pos.z;
        bot.stuckTimer = 0;
      } else if (Math.hypot(wishX, wishZ) > 1.0) {
        bot.stuckTimer += dt;
        if (bot.stuckTimer > 0.55) {
          bot.stuckTimer = 0;
          bot.flankSign = Math.random() < 0.5 ? -1 : 1;
          bot.flankTimer = 0.7;
          bot.waypoint = null;
        }
      }

      // Sync visual root & procedural bone animation
      bot.root.position.set(bot.pos.x, bot.pos.y, bot.pos.z);
      bot.root.rotation.set(0, bot.yaw, 0);

      const moveSpeed = Math.min(BOT_MOVE_SPEED, Math.hypot(
        bot.pos.x - this.prevMoveScratch.x, bot.pos.z - this.prevMoveScratch.z,
      ) / dt);
      bot.poseSpeed = moveSpeed;
      bot.animPhase += dt * (moveSpeed > 0.25 ? 1.8 + moveSpeed * 1.65 : 1.5);

      // Shared-material hit flash swap (zero per-bot cloning)
      const flashOn = bot.hitFlash > 0.28;
      if (flashOn !== bot.lastFlashOn) {
        for (const entry of bot.rig.flashMeshes) {
          entry.mesh.material = flashOn ? this.botHitFlashMat : entry.baseMat;
        }
        bot.lastFlashOn = flashOn;
      }
    }
  }

  private updateVisibleBots(): void {
    if (this.mode === "public-dm") {
      for (const bot of this.bots) {
        bot.root.visible = false;
      }
      return;
    }
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
    for (const bot of this.bots) {
      this.botPoseBounds.center.copy(bot.root.position);
      this.botPoseBounds.center.y += 0.5;
      bot.root.visible = this.frustum.intersectsSphere(this.botPoseBounds);
      if (bot.root.visible && bot.alive) this.applyBotBonePose(bot, bot.poseSpeed, true);
    }
  }

  private applyBotBonePose(bot: BotEntity, moveSpeed: number, animate: boolean): void {
    const { hipPivot, torsoPivot, headPivot, lLegPivot, rLegPivot, lKnee, rKnee, lAnkle, rAnkle, weaponRig } = bot.rig;
    const stride = animate ? clamp(moveSpeed / BOT_MOVE_SPEED, 0, 1) : 0;
    const breath = animate ? Math.sin(bot.animPhase * 0.6) : 0;
    const swing = Math.sin(bot.animPhase) * 0.64 * stride;
    const lift = Math.cos(bot.animPhase) * stride;
    const bounce = Math.abs(lift) * 0.021;
    const recoil = bot.firingFlashTimer > 0 ? 1 : 0;

    // Slight combat crouch/bounce on hip
    hipPivot.position.y = 0.5 + bounce - stride * 0.015 + breath * 0.005;
    lLegPivot.rotation.x = swing;
    rLegPivot.rotation.x = -swing;
    lKnee.rotation.x = 0.08 + Math.max(0, lift) * 0.66;
    rKnee.rotation.x = 0.08 + Math.max(0, -lift) * 0.66;
    lAnkle.rotation.x = -0.08 - swing * 0.28 - lKnee.rotation.x * 0.24;
    rAnkle.rotation.x = -0.08 + swing * 0.28 - rKnee.rotation.x * 0.24;

    // Forward combat lean + idle breathing
    torsoPivot.rotation.x = 0.07 + stride * 0.09 + breath * 0.015 - recoil * 0.04;
    torsoPivot.rotation.y = Math.sin(bot.animPhase) * 0.06 * stride;
    headPivot.rotation.x = -0.05 - stride * 0.05 + recoil * 0.04;

    // Crisp weapon recoil kickback
    weaponRig.position.z = 0.095 - recoil * 0.045;
    weaponRig.rotation.x = -recoil * 0.14;
  }

  private findNearestVisibleEnemy(bot: BotEntity): string | null {
    const botEye: Vec3 = { x: bot.pos.x, y: bot.pos.y + BOT_EYE_Y, z: bot.pos.z };
    // Bot models and gun props face local +Z.
    const forwardX = Math.sin(bot.yaw);
    const forwardZ = Math.cos(bot.yaw);
    const minDot = Math.cos(THREE.MathUtils.degToRad(BOT_DIFFICULTY[this.difficulty].fov * 0.5));
    let bestId: string | null = null;
    let bestDistSq = BOT_DETECT_RANGE * BOT_DETECT_RANGE;

    const consider = (id: string, pos: Vec3, eyeY: number) => {
      const dx = pos.x - bot.pos.x;
      const dz = pos.z - bot.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= bestDistSq || dx * forwardX + dz * forwardZ < Math.sqrt(dSq) * minDot) return;
      if (!this.worldHasLos(botEye, { x: pos.x, y: pos.y + eyeY, z: pos.z })) return;
      bestDistSq = dSq;
      bestId = id;
    };

    if (this.phase === "playing" && this.spawnProtectTimer <= 0) {
      consider("player", this.playerPos, (this.playerCrouching ? CROUCH_EYE : STANDING_EYE) - 0.18);
    }

    for (const other of this.bots) {
      if (other !== bot && other.alive) consider(other.id, other.pos, BOT_BODY_HEIGHT - 0.1);
    }

    return bestId;
  }

  private getTargetInfo(targetId: string): { pos: Vec3; eyeY: number } | null {
    if (targetId === "player") {
      if (this.phase !== "playing" || this.spawnProtectTimer > 0) return null;
      return { pos: this.playerPos, eyeY: (this.playerCrouching ? CROUCH_EYE : STANDING_EYE) - 0.18 };
    }
    const other = this.botById.get(targetId);
    if (!other || !other.alive) return null;
    return { pos: other.pos, eyeY: BOT_BODY_HEIGHT - 0.1 };
  }

  private fireBotWeapon(bot: BotEntity, targetPos: Vec3, targetEyeY: number): boolean {
    bot.root.rotation.y = bot.yaw;
    const muzzleWorld = bot.gunMuzzle.getWorldPosition(this.tmpVecA);
    const origin = this.tmpOrigin;
    origin.x = muzzleWorld.x;
    origin.y = muzzleWorld.y;
    origin.z = muzzleWorld.z;
    const aimPoint = this.tmpAim;
    aimPoint.x = targetPos.x;
    aimPoint.y = targetPos.y + targetEyeY;
    aimPoint.z = targetPos.z;
    const def = WEAPONS[bot.weapon];
    const eye = this.tmpBotEye;
    eye.x = bot.pos.x;
    eye.y = bot.pos.y + BOT_EYE_Y;
    eye.z = bot.pos.z;
    if (Math.hypot(aimPoint.x - origin.x, aimPoint.y - origin.y, aimPoint.z - origin.z) > Math.min(48, def.range) ||
      !this.worldHasLos(eye, origin) || !this.worldHasLos(origin, aimPoint)) {
      bot.fireCooldown = 0.1;
      return false;
    }
    const baseCd = 60 / Math.max(45, def.fireRateRpm);
    bot.fireCooldown = baseCd * (1.28 + Math.random() * 0.45);

    // Muzzle flash
    bot.firingFlashTimer = 0.055;
    bot.muzzleFlash.visible = true;
    bot.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    bot.muzzleMat.opacity = 0.95;

    if (!this.muted && this.sfxVolume > 0) {
      const listener = { ...this.playerPos, y: this.playerPos.y + this.eyeHeightCurrent };
      const dx = muzzleWorld.x - listener.x;
      const dy = muzzleWorld.y - listener.y;
      const dz = muzzleWorld.z - listener.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 84) {
        const pan = (dx * Math.cos(this.playerYaw) - dz * Math.sin(this.playerYaw)) / Math.max(distance, 1);
        const occluded = !this.worldHasLos(listener, origin);
        if (!this.soundBank.playDistantWeapon(bot.weapon, distance, pan, occluded)) {
          this.audio.playDistanceShot(bot.weapon, distance, pan, occluded);
        }
      }
    }

    const aimX = aimPoint.x - origin.x;
    const aimY = aimPoint.y - origin.y;
    const aimZ = aimPoint.z - origin.z;
    const aimLen = Math.max(0.01, Math.hypot(aimX, aimY, aimZ));

    // Accuracy spread scales with distance and bot skill
    const spread = ((1 - bot.skill) * 0.095 + Math.min(0.04, aimLen * 0.0012)) *
      BOT_DIFFICULTY[this.difficulty].spreadScale;
    const dx = aimX / aimLen + (Math.random() - 0.5) * 2 * spread;
    const dy = aimY / aimLen + (Math.random() - 0.5) * 1.4 * spread;
    const dz = aimZ / aimLen + (Math.random() - 0.5) * 2 * spread;
    const dLen = Math.hypot(dx, dy, dz);
    const dir: Vec3 = { x: dx / dLen, y: dy / dLen, z: dz / dLen };

    const maxRange = Math.min(48, def.range);
    const wallHit = this.worldRaycast(origin, dir, maxRange);
    const maxDist = wallHit ? wallHit.dist : maxRange;

    let hitPlayer = false;
    let hitBot: BotEntity | null = null;
    let hitDist = maxDist;
    let hitHeadshot = false;
    let hitPoint: Vec3 | null = null;

    if (this.phase === "playing" && this.spawnProtectTimer <= 0) {
      const headY = this.playerCrouching ? CROUCH_EYE : STANDING_EYE;
      const pHit = raycastZombieHit(
        origin,
        dir,
        hitDist,
        this.playerPos,
        BOT_RADIUS,
        headY - BOT_HEAD_RADIUS + 0.025,
        headY,
        BOT_HEAD_RADIUS,
      );
      if (pHit && pHit.dist < hitDist) {
        hitDist = pHit.dist;
        hitPlayer = true;
        hitHeadshot = pHit.headshot;
        hitPoint = pHit.point;
      }
    }

    for (const other of this.bots) {
      if (other === bot || !other.alive) continue;
      const bHit = raycastZombieHit(
        origin,
        dir,
        hitDist,
        other.pos,
        BOT_RADIUS,
        BOT_BODY_HEIGHT,
        BOT_HEAD_Y,
        BOT_HEAD_RADIUS,
      );
      if (bHit && bHit.dist < hitDist) {
        hitDist = bHit.dist;
        hitPlayer = false;
        hitBot = other;
        hitHeadshot = bHit.headshot;
        hitPoint = bHit.point;
      }
    }

    if (!hitPlayer && this.phase === "playing") {
      const px = this.playerPos.x - origin.x;
      const py = this.playerPos.y + this.eyeHeightCurrent * 0.7 - origin.y;
      const pz = this.playerPos.z - origin.z;
      const along = px * dir.x + py * dir.y + pz * dir.z;
      if (along > 0) {
        const closest = Math.min(along, hitDist);
        const distance = Math.hypot(px - dir.x * closest, py - dir.y * closest, pz - dir.z * closest);
        if (distance <= 5) this.audio.playBulletWhiz(distance);
      }
    }

    if (hitPlayer && hitPoint) {
      const botDmg = Math.round(
        (bot.weapon === "awp" ? 42 : bot.weapon === "nova" ? 20 : bot.weapon === "deagle" ? 24 : 13) *
          (hitHeadshot ? 1.45 : 1),
      );
      this.applyDamageToPlayer(botDmg, bot, hitHeadshot);
      const endPt = this.tmpVecE.set(hitPoint.x, hitPoint.y, hitPoint.z);
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffaa66, 0.02);
    } else if (hitBot && hitPoint) {
      const botDmg = Math.round(
        (bot.weapon === "awp" ? 78 : bot.weapon === "nova" ? 36 : bot.weapon === "deagle" ? 38 : 22) *
          (hitHeadshot ? 1.65 : 1),
      );
      this.applyDamageToBot(hitBot, botDmg, bot.id, bot.name, bot.weapon, hitHeadshot);
      const endPt = this.tmpVecE.set(hitPoint.x, hitPoint.y, hitPoint.z);
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffd27a, 0.018);
      this.effects.spawnImpact(
        endPt,
        this.tmpVecF.set(-dir.x, 0.25, -dir.z).normalize(),
        true,
        hitHeadshot,
      );
    } else if (wallHit) {
      const endPt = this.tmpVecE.set(wallHit.point.x, wallHit.point.y, wallHit.point.z);
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffd27a, 0.018);
      this.effects.spawnImpact(
        endPt,
        this.tmpVecF.set(wallHit.normal.x, wallHit.normal.y, wallHit.normal.z),
        false,
        false,
      );
    } else {
      const endPt = this.tmpVecB.set(
        origin.x + dir.x * maxRange,
        origin.y + dir.y * maxRange,
        origin.z + dir.z * maxRange,
      );
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffd27a, 0.016);
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Camera, Scope & ViewModel Sync
  // ---------------------------------------------------------------------------

  private isAiming(): boolean {
    return this.scoped || (this.aimHeld && !this.reloading && this.dashTimer <= 0);
  }

  private stopSprint(): void {
    this.activeSprint = null;
    if (!this.sprintMode) return;
    this.sprintMode = null;
    this.hudDirty = true;
  }

  private toggleSprint(mode: DmSprintMode): void {
    if (this.sprintMode === mode) {
      this.stopSprint();
    } else if (!this.playerCrouching && !this.isAiming() && !this.reloading &&
      this.dashTimer <= 0 && this.stamina > MIN_SPRINT_STAMINA) {
      this.sprintMode = mode;
      this.hudDirty = true;
    }
  }

  private setScoped(scoped: boolean): void {
    const canScope = scoped && this.activeWeaponId === "awp" && !this.reloading && this.dashTimer <= 0;
    if (this.scoped === canScope) return;
    this.scoped = canScope;
    this.viewModels.setScoped(canScope);
    this.updateCameraFov(0);
  }

  private updateCameraFov(dt: number): void {
    const sprintFov = this.activeSprint === "tactical" ? 4 : this.activeSprint ? 2 : 0;
    const targetFov = this.scoped
      ? (WEAPONS.awp.zoomFov ?? 26)
      : this.baseFov * (1 - this.aimBlend * 0.22) + (this.fovPunch + sprintFov) * (1 - this.aimBlend);
    if (dt > 0) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 16);
    } else {
      this.currentFov = targetFov;
    }
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private setPlayerAimRotation(rotation: THREE.Euler): void {
    const pitch = clamp(this.playerPitch + this.recoilPitch * 0.55, -1.48, 1.48);
    const yaw = this.playerYaw + this.recoilYaw * 0.5;
    rotation.set(pitch, yaw, this.cameraRoll, "YXZ");
  }

  private syncCameraAndViewModel(dt: number): void {
    const aimTarget = this.isAiming() && !this.scoped ? 1 : 0;
    const step = dt / (aimTarget > this.aimBlend ? 0.16 : 0.12);
    const nextBlend = dt > 0 ? this.aimBlend + clamp(aimTarget - this.aimBlend, -step, step) : aimTarget;
    if ((nextBlend >= ADS_CROSSHAIR_THRESHOLD) !== (this.aimBlend >= ADS_CROSSHAIR_THRESHOLD)) {
      this.hudDirty = true;
    }
    this.aimBlend = nextBlend;
    this.updateCameraFov(dt);
    this.camera.position.set(
      this.playerPos.x,
      this.playerPos.y + this.eyeHeightCurrent + this.landingDip,
      this.playerPos.z,
    );
    this.setPlayerAimRotation(this.camera.rotation);

    const moveSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    this.viewModels.update(dt, {
      moveSpeed: this.phase === "playing" ? moveSpeed : 0,
      sprinting: this.activeSprint !== null,
      tacticalSprint: this.activeSprint === "tactical",
      grounded: this.playerGrounded,
      aimBlend: this.aimBlend,
      recoilPitch: this.recoilPitch,
      recoilYaw: this.recoilYaw,
      swayX: this.swayX,
      swayY: this.swayY,
      papTier: 0,
    });
    this.swayX *= Math.max(0, 1 - dt * 12);
    this.swayY *= Math.max(0, 1 - dt * 12);
  }

  // ---------------------------------------------------------------------------
  // HUD Snapshot
  // ---------------------------------------------------------------------------

  private buildScoreboard(): DmScoreboardRow[] {
    const rows: DmScoreboardRow[] = [
      {
        id: "player",
        name: "YOU",
        isPlayer: true,
        score: this.scoreOf("player"),
        kills: this.playerKills,
        deaths: this.playerDeaths,
        headshots: this.playerHeadshots,
        weapon: this.activeWeaponId,
        alive: this.phase !== "respawning",
        model: "idf",
        avatarUrl: this.playerAvatarUrl,
      },
    ];
    if (this.mode === "public-dm") {
      for (const remote of this.remotePlayers.values()) {
        rows.push({
          id: remote.id,
          name: remote.name,
          isPlayer: false,
          score: remote.score ?? remote.kills * 10,
          kills: remote.kills,
          deaths: remote.deaths,
          headshots: 0,
          weapon: remote.weaponId,
          alive: remote.alive,
          model: remote.model,
          colorIndex: remote.colorIndex,
          avatarUrl: remote.avatarUrl ?? null,
        });
      }
    } else {
      for (const bot of this.bots) {
        rows.push({
          id: bot.id,
          name: bot.name,
          isPlayer: false,
          score: this.scoreOf(bot.id),
          kills: bot.kills,
          deaths: bot.deaths,
          headshots: bot.headshots,
          weapon: bot.weapon,
          alive: bot.alive,
          model: bot.model,
        });
      }
    }
    rows.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return b.headshots - a.headshots;
    });
    return rows;
  }

  private emitHud(): void {
    const scoreboard = this.buildScoreboard();
    const leader = scoreboard[0];
    const playerRank = Math.max(1, scoreboard.findIndex((r) => r.isPlayer) + 1);
    const owned = this.inventory.get(this.activeWeaponId);
    const radarBlips: DmRadarBlip[] = [];
    if (this.mode === "public-dm") {
      for (const remote of this.remotePlayers.values()) {
        if (!remote.alive) continue;
        radarBlips.push({
          x: remote.pos.x,
          z: remote.pos.z,
          firing: remote.firingFlashTimer > 0,
          isBrute: false,
        });
      }
    } else {
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        radarBlips.push({
          x: bot.pos.x,
          z: bot.pos.z,
          firing: bot.firingFlashTimer > 0,
          isBrute: bot.model === "brute",
        });
      }
    }

    this.hudDirty = false;

    this.onHudUpdate({
      phase: this.phase,
      pointerLocked: this.pointerLocked,
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      armor: Math.round(this.armor),
      maxArmor: this.maxArmor,
      stamina: this.stamina,
      sprintMode: this.sprintMode,
      weaponId: this.activeWeaponId,
      mag: owned?.mag ?? 0,
      reserve: owned?.reserve ?? 0,
      reloading: this.reloading,
      reloadProgress: this.reloading && this.reloadDuration > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0,
      scoped: this.scoped,
      aimingDownSights: this.aimBlend >= ADS_CROSSHAIR_THRESHOLD,
      crosshairSpread: this.getShotSpread(),
      spawnProtected: this.spawnProtectTimer > 0,
      hitMarkerKill: this.hitMarkerKill,
      hitMarker: this.hitMarker,
      hitMarkerHeadshot: this.hitMarkerHeadshot,
      damageFlash: this.damageFlash,
      damageDirAngle: this.damageDirAngle,
      respawnTimer: Math.max(0, this.respawnTimer),
      killedBy: this.killedBy,
      matchTimeRemaining: this.matchTimeRemaining,
      scoreLimit: SCORE_LIMIT,
      playerScore: this.scoreOf("player"),
      relayIndex: this.relayIndex,
      relayTime: this.relayTime,
      relayProgress: this.relayHold / RELAY_TICK,
      relayStatus: this.relayContested ? "contested" : this.relayOwner === "player" ? "holding" :
        this.relayOwner ? "enemy" : "open",
      playerKills: this.playerKills,
      playerDeaths: this.playerDeaths,
      playerHeadshots: this.playerHeadshots,
      playerRank,
      scoreboard,
      scoreboardOpen: this.scoreboardOpen,
      playerAvatarUrl: this.playerAvatarUrl,
      weaponMenuOpen: this.weaponMenuOpen,
      killFeed: [...this.killFeed],
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerYaw: this.playerYaw,
      radarBlips,
      fps: this.fps,
      muted: this.muted,
      sensitivity: this.sensitivity,
      sfxVolume: this.sfxVolume,
      winnerName: this.winnerName,
      streak: this.streak,
      streakBanner: this.streakBannerTimer > 0
        ? STREAK_BANNERS[Math.min(this.streak - 2, STREAK_BANNERS.length - 1)]
        : null,
      leaderName: leader.score > 0 ? leader.name : null,
      leaderScore: leader.score,
      lastKillerDamageDealt: this.lastKillerDamageDealt,
      lastKillerHits: this.lastKillerHits,
      difficulty: this.difficulty,
      dashReady: clamp(1 - this.dashCooldown / DASH_COOLDOWN_SEC, 0, 1),
      dashing: this.dashTimer > 0,
      crouching: this.playerCrouching,
      speed: Math.round(Math.hypot(this.playerVel.x, this.playerVel.z) * 10) / 10,
      fov: this.baseFov,
      activeRelayName: RELAYS[this.relayIndex]?.name,
      mode: this.mode,
      lobbyConnected: this.lobbyConnected,
      lobbyPlayerCount: this.mode === "public-dm" ? Math.max(this.lobbyPlayerCount, this.remotePlayers.size + (this.lobbyConnected ? 1 : 0)) : this.lobbyPlayerCount,
      lobbyMaxPlayers: this.lobbyMaxPlayers,
      lobbyError: this.lobbyError,
    });
  }

  // ---------------------------------------------------------------------------
  // Public Deathmatch Lobby (HTTP JSON sync, zero WebSockets)
  // ---------------------------------------------------------------------------

  private readonly onPageHide = (event: PageTransitionEvent): void => {
    if (!event.persisted) this.leaveLobby(true);
  };

  private leaveLobby(keepalive: boolean): void {
    if (this.lobbyAbort) {
      this.lobbyAbort.abort();
      this.lobbyAbort = null;
    }
    const playerId = this.lobbyPlayerId;
    const token = this.lobbyToken;
    this.lobbyConnected = false;
    this.lobbyPlayerId = null;
    this.lobbyToken = null;
    if (this.lobbyTimer !== null) window.clearTimeout(this.lobbyTimer);
    this.lobbyTimer = null;
    this.lobbyActions = [];
    this.lobbyBatch = undefined;
    this.lobbyAlive = true;
    this.lobbyLife = 0;
    this.lobbySpawn = null;
    this.lobbyPlayerCount = 0;
    this.clearRemotePlayers();
    if (playerId && token) this.sendLobbyLeave(playerId, token, keepalive);
  }

  private sendLobbyLeave(playerId: string, token: string, keepalive: boolean): void {
    void fetch("/api/dm/lobby/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, token }),
      keepalive,
    }).catch(() => {});
  }

  private queueLobbyAction(action: DmLobbyAction): void {
    if (this.lobbyConnected && this.lobbyActions.length < LOBBY_BATCH_LIMIT * 2) {
      this.lobbyActions.push(action);
    }
  }

  private lobbyPose(): DmLobbyPose {
    return {
      ...this.playerPos,
      yaw: this.playerYaw,
      pitch: this.playerPitch,
      weaponId: this.activeWeaponId,
      crouch: this.playerCrouching,
    };
  }

  private async pollPublicLobby(controller: AbortController): Promise<void> {
    if (this.lobbyAbort !== controller || controller.signal.aborted) return;
    const started = performance.now();
    let interval = this.visible && !document.hidden && this.phase !== "paused" ? LOBBY_SYNC_MS : LOBBY_IDLE_SYNC_MS;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LOBBY_TIMEOUT_MS)]);
    try {
      if (!this.lobbyPlayerId || !this.lobbyToken) {
        await this.connectPublicLobby(controller, signal);
      } else {
        await this.syncPublicLobby(controller, signal);
      }
    } catch (error) {
      if (this.lobbyAbort !== controller || controller.signal.aborted) return;
      this.lobbyConnected = false;
      this.lobbyError = error instanceof Error && error.name === "Error" ? error.message : "Reconnecting to public lobby…";
      this.emitHud();
      interval = LOBBY_RETRY_MS;
    } finally {
      if (this.lobbyAbort === controller && !controller.signal.aborted) {
        this.lobbyTimer = window.setTimeout(() => void this.pollPublicLobby(controller), Math.max(0, interval - (performance.now() - started)));
      }
    }
  }

  private async connectPublicLobby(controller: AbortController, signal: AbortSignal): Promise<void> {
    const spawn = this.lobbyLife ? this.choosePlayerSpawn() : undefined;
    const res = await fetch("/api/dm/lobby/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pose: spawn ? { ...this.lobbyPose(), ...spawn, pitch: 0, crouch: false } : this.lobbyPose() }),
      signal,
    });
    const data = await res.json().catch(() => null) as DmLobbyJoinResult | { ok: false; error: string } | null;
    if (this.lobbyAbort !== controller || controller.signal.aborted) {
      if (data?.ok) this.sendLobbyLeave(data.playerId, data.token, true);
      return;
    }
    if (!res.ok || !data?.ok) throw new Error(data && !data.ok ? data.error : "Unable to join public lobby.");
    this.lobbyPlayerId = data.playerId;
    this.playerAvatarUrl = data.me.avatarUrl ?? null;
    this.lobbyToken = data.token;
    this.lobbyLastEventId = data.lastEventId;
    this.lobbyPlayerCount = data.status.playerCount;
    this.lobbyMaxPlayers = data.status.maxPlayers;
    if (spawn) {
      this.respawnPlayer(false, data.me);
      this.playerHeadshots = 0;
      if (this.phase !== "paused") this.phase = "playing";
    }
    this.lobbyActions = [];
    this.lobbyBatch = undefined;
    this.lobbyBatchId = 0;
    this.lobbySpawn = null;
    this.lobbyLife = data.me.life;
    this.lobbyAlive = data.me.alive;
    this.lobbyConnected = true;
    this.lobbyError = null;
    this.applyLobbySelf(data.me);
    this.emitHud();
  }

  private async syncPublicLobby(controller: AbortController, signal: AbortSignal): Promise<void> {
    if (!this.lobbyBatch && this.lobbyActions.length) {
      this.lobbyBatch = { id: ++this.lobbyBatchId, actions: this.lobbyActions.splice(0, LOBBY_BATCH_LIMIT) };
    }
    if (!this.lobbyAlive && !this.lobbySpawn) {
      this.lobbySpawn = { ...this.lobbyPose(), ...this.choosePlayerSpawn(), pitch: 0, crouch: false };
    }
    const body: DmLobbySyncInput = {
      playerId: this.lobbyPlayerId ?? undefined,
      token: this.lobbyToken ?? undefined,
      lastEventId: this.lobbyLastEventId,
      life: this.lobbyLife,
      pose: this.lobbyPose(),
      spawn: this.lobbySpawn ? { ...this.lobbySpawn, weaponId: this.activeWeaponId } : undefined,
      batch: this.lobbyBatch,
    };
    const res = await fetch("/api/dm/lobby/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (this.lobbyAbort !== controller || controller.signal.aborted) return;
    if (res.status === 401) {
      this.lobbyPlayerId = null;
      this.lobbyToken = null;
      throw new Error("Rejoining public lobby…");
    }
    if (!res.ok) throw new Error("Reconnecting to public lobby…");
    const data = await res.json().catch(() => null) as DmLobbySyncResult | null;
    if (this.lobbyAbort !== controller || controller.signal.aborted) return;
    if (!data?.ok) throw new Error("Reconnecting to public lobby…");

    this.lobbyBatch = undefined;
    this.lobbyConnected = true;
    this.lobbyError = null;
    this.lobbyPlayerCount = data.playerCount;
    this.lobbyMaxPlayers = data.maxPlayers;
    this.applyLobbySelf(data.me);

    const activeIds = new Set<string>();
    for (const p of data.players) {
      activeIds.add(p.id);
      const model: DmBotModelKind = p.colorIndex % 3 === 0 ? "terrorist" : p.colorIndex % 3 === 1 ? "idf" : "brute";
      const weaponId = this.lobbyWeapon(p.weaponId);
      const remote = this.remotePlayers.get(p.id) ?? this.createRemotePlayer(p.id, p.name, model, weaponId);
      remote.name = p.name;
      remote.avatarUrl = p.avatarUrl ?? null;
      remote.score = p.score ?? p.kills * 10;
      remote.colorIndex = p.colorIndex ?? 0;
      remote.kills = p.kills;
      remote.deaths = p.deaths;
      remote.weaponId = weaponId;
      remote.crouch = p.crouch;
      remote.targetPos.x = p.x;
      remote.targetPos.y = p.y;
      remote.targetPos.z = p.z;
      remote.targetYaw = p.yaw + Math.PI;

      if (remote.life !== p.life) {
        remote.life = p.life;
        Object.assign(remote.pos, remote.targetPos);
        remote.yaw = remote.targetYaw;
        remote.hitFlash = 0;
        remote.root.position.set(p.x, p.y, p.z);
        remote.root.rotation.set(0, remote.yaw, 0);
      }
      if (remote.alive && !p.alive) {
        remote.deathTimer = p.respawnMs / 1000;
        remote.deathTiltDir = Math.random() < 0.5 ? 1 : -1;
      }
      remote.alive = p.alive;
    }
    for (const [id, remote] of this.remotePlayers) {
      if (!activeIds.has(id)) {
        this.disposeRemotePlayer(remote);
        this.remotePlayers.delete(id);
      }
    }

    for (const event of data.events) this.applyLobbyEvent(event);
    this.lobbyLastEventId = data.lastEventId;
    this.hudDirty = true;
  }

  private applyLobbySelf(me: DmLobbySelf): void {
    if (!me.alive && this.lobbyAlive) {
      if (!this.soundBank.playDeath()) this.audio.playPlayerDeath();
      this.killedBy = me.lastDeath?.killerName ?? "Enemy";
      this.streak = 0;
      this.streakBannerTimer = 0;
      this.clearInput();
      this.weaponMenuOpen = false;
      if (this.phase !== "paused") this.phase = "respawning";
    } else if (me.alive && me.life !== this.lobbyLife) {
      this.respawnPlayer(true, me);
      this.lobbySpawn = null;
      if (this.phase !== "paused") this.phase = "playing";
    }
    this.lobbyAlive = me.alive;
    this.lobbyLife = me.life;
    this.hp = me.hp;
    this.armor = me.armor;
    this.playerKills = me.kills;
    this.playerDeaths = me.deaths;
    this.respawnTimer = me.respawnMs / 1000;
    this.spawnProtectTimer = me.protectedMs / 1000;
  }

  private lobbyWeapon(id: string): WeaponId {
    return Object.hasOwn(WEAPONS, id) ? id as WeaponId : "ak47";
  }

  private applyLobbyEvent(event: DmLobbyEvent): void {
    const { payload } = event;
    const isMine = event.actorId === this.lobbyPlayerId;
    const attacker = this.remotePlayers.get(event.actorId);
    if (payload.type === "shot") {
      if (!payload.end || !attacker?.alive) return;
      const from = this.tmpVecA.set(payload.origin.x, payload.origin.y, payload.origin.z);
      const to = this.tmpVecB.set(payload.end.x, payload.end.y, payload.end.z);
      this.effects.spawnTracer(from, to, 0xffd27a, 0.018);
      attacker.firingFlashTimer = 0.06;
      attacker.muzzleFlash.visible = true;
      attacker.muzzleMat.opacity = 0.95;
    } else if (payload.type === "hit") {
      if (payload.targetId === this.lobbyPlayerId && payload.targetLife === this.lobbyLife) {
        this.damageFlash = Math.min(1, this.damageFlash + 0.72);
        if (attacker) {
          const dx = attacker.pos.x - this.playerPos.x;
          const dz = attacker.pos.z - this.playerPos.z;
          this.damageDirAngle = normalizeAngle(Math.atan2(dx, -dz) + this.playerYaw);
        }
        if (this.lobbyAlive && !this.soundBank.playDamage()) this.audio.playPlayerHurt();
      }
      const target = this.remotePlayers.get(payload.targetId);
      if (target?.life === payload.targetLife) {
        target.hitFlash = 1;
        if (isMine && (!this.hitMarkerKill || this.hitMarker <= 0.35)) {
          this.hitMarker = 1;
          this.hitMarkerKill = false;
          this.hitMarkerHeadshot = payload.headshot;
          this.audio.playHitMarker(payload.headshot);
        }
      }
    } else {
      const isVictim = payload.victimId === this.lobbyPlayerId;
      this.pushKillFeed(isMine ? "YOU" : event.actorName, isMine, isVictim ? "YOU" : payload.victimName,
        isVictim, this.lobbyWeapon(payload.weaponId), payload.headshot);
      if (!isMine) return;
      if (payload.headshot) this.playerHeadshots++;
      this.hitMarker = 1;
      this.hitMarkerKill = true;
      this.hitMarkerHeadshot = payload.headshot;
      if (!this.lobbyAlive) return;
      this.streak++;
      this.fovPunch = Math.min(8, this.fovPunch + (payload.headshot ? 3.6 : 2));
      this.audio.playKillConfirm(this.streak);
      if (this.streak >= 2) {
        this.streakBannerTimer = STREAK_BANNER_TTL;
        this.audio.playKillStreak(this.streak);
      }
    }
  }

  private createRemotePlayer(id: string, name: string, model: DmBotModelKind, weaponId: WeaponId): RemotePlayerEntity {
    const { root, rig } = this.operatorModels.create(model);
    root.name = `dm_remote_${id}`;
    const flashMeshes: BotRig["flashMeshes"] = [];
    root.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.Material) {
        flashMeshes.push({ mesh: object, baseMat: object.material });
      }
    });

    const weaponRig = new THREE.Group();
    weaponRig.position.set(0.115, 0.2, 0.095);
    rig.torsoPivot.add(weaponRig);
    this.makeBox(weaponRig, 0.046, 0.068, 0.28, 0, 0.012, 0.14, this.botGunMetalMat);
    this.makeBox(weaponRig, 0.024, 0.026, 0.24, 0, 0.028, 0.34, this.botGunMetalMat);

    const gunMuzzle = new THREE.Object3D();
    gunMuzzle.position.set(0, 0.028, 0.46);
    weaponRig.add(gunMuzzle);
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: 0xffdc85,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const muzzleFlash = new THREE.Mesh(this.botMuzzleGeo, muzzleMat);
    muzzleFlash.position.copy(gunMuzzle.position);
    muzzleFlash.visible = false;
    weaponRig.add(muzzleFlash);

    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "rgba(18, 22, 27, 0.82)";
      ctx.fillRect(16, 12, 224, 40);
      ctx.strokeStyle = "rgba(229, 169, 60, 0.85)";
      ctx.lineWidth = 3;
      ctx.strokeRect(16, 12, 224, 40);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name.slice(0, 14), 128, 33);
    }
    const nameTex = new THREE.CanvasTexture(canvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    const nameMat = new THREE.SpriteMaterial({ map: nameTex, depthTest: false, transparent: true });
    const nameSprite = new THREE.Sprite(nameMat);
    nameSprite.position.set(0, 1.32, 0);
    nameSprite.scale.set(0.95, 0.24, 1);
    root.add(nameSprite);

    this.scene.add(root);

    const entity: RemotePlayerEntity = {
      id,
      name,
      model,
      weaponId,
      score: 0,
      colorIndex: 0,
      kills: 0,
      deaths: 0,
      alive: true,
      life: 0,
      crouch: false,
      pos: { x: 0, y: 0, z: 0 },
      targetPos: { x: 0, y: 0, z: 0 },
      yaw: 0,
      targetYaw: 0,
      poseSpeed: 0,
      animPhase: Math.random() * Math.PI * 2,
      firingFlashTimer: 0,
      hitFlash: 0,
      lastFlashOn: false,
      deathTiltDir: 1,
      deathTimer: 0,
      root,
      rig: { ...rig, weaponRig, flashMeshes },
      gunMuzzle,
      muzzleFlash,
      muzzleMat,
      nameSprite,
      nameTex,
      nameMat,
    };
    this.remotePlayers.set(id, entity);
    return entity;
  }

  private disposeRemotePlayer(remote: RemotePlayerEntity): void {
    this.scene.remove(remote.root);
    remote.muzzleMat.dispose();
    remote.nameMat.dispose();
    remote.nameTex.dispose();
  }

  private clearRemotePlayers(): void {
    for (const remote of this.remotePlayers.values()) {
      this.disposeRemotePlayer(remote);
    }
    this.remotePlayers.clear();
  }

  private stepRemotePlayers(dt: number): void {
    const lerp = Math.min(1, dt * 12);
    for (const remote of this.remotePlayers.values()) {
      if (remote.firingFlashTimer > 0) {
        remote.firingFlashTimer -= dt;
        if (remote.firingFlashTimer <= 0) {
          remote.muzzleFlash.visible = false;
          remote.muzzleMat.opacity = 0;
        }
      }
      if (remote.hitFlash > 0) remote.hitFlash = Math.max(0, remote.hitFlash - dt * 6);
      const flashOn = remote.hitFlash > 0.25;
      if (flashOn !== remote.lastFlashOn) {
        for (const entry of remote.rig.flashMeshes) {
          entry.mesh.material = flashOn ? this.botHitFlashMat : entry.baseMat;
        }
        remote.lastFlashOn = flashOn;
      }

      if (!remote.alive) {
        remote.deathTimer = Math.max(0, remote.deathTimer - dt);
        remote.nameSprite.visible = false;
        const progress = 1 - Math.max(0, remote.deathTimer / (LOBBY_RESPAWN_MS / 1000));
        const fallT = Math.min(1, progress * 2.5);
        remote.root.rotation.set(remote.deathTiltDir * (1 - (1 - fallT) ** 2) * Math.PI * 0.48, remote.yaw, 0);
        continue;
      }

      remote.nameSprite.visible = true;
      const prevX = remote.pos.x;
      const prevZ = remote.pos.z;
      remote.pos.x += (remote.targetPos.x - remote.pos.x) * lerp;
      remote.pos.y += (remote.targetPos.y - remote.pos.y) * lerp;
      remote.pos.z += (remote.targetPos.z - remote.pos.z) * lerp;
      remote.yaw = dampAngle(remote.yaw, remote.targetYaw, 14, dt);
      remote.poseSpeed = Math.min(BOT_MOVE_SPEED, Math.hypot(remote.pos.x - prevX, remote.pos.z - prevZ) / Math.max(0.001, dt));
      remote.animPhase += dt * (remote.poseSpeed > 0.25 ? 1.8 + remote.poseSpeed * 1.65 : 1.5);
      remote.root.position.set(remote.pos.x, remote.pos.y, remote.pos.z);
      remote.root.rotation.set(0, remote.yaw, 0);

      const stride = clamp(remote.poseSpeed / BOT_MOVE_SPEED, 0, 1);
      const swing = Math.sin(remote.animPhase) * 0.62 * stride;
      const crouchOffset = remote.crouch ? -0.14 : 0;
      remote.rig.hipPivot.position.y = 0.5 + crouchOffset + Math.abs(Math.sin(remote.animPhase)) * 0.032 * stride;
      remote.rig.lLegPivot.rotation.x = swing;
      remote.rig.rLegPivot.rotation.x = -swing;
      remote.rig.torsoPivot.rotation.x = 0.07 + stride * 0.08 + (remote.crouch ? 0.14 : 0);
    }
  }

  // ---------------------------------------------------------------------------
  // Events & Pointer Lock
  // ---------------------------------------------------------------------------

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(MAX_RENDER_PIXELS / (w * h)));
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
  }

  private requestPointerLock(): void {
    const el = this.renderer.domElement;
    if (!this.visible || document.hidden || document.pointerLockElement === el) return;
    if (typeof el.requestPointerLock === "function") {
      try {
        void Promise.resolve(el.requestPointerLock()).catch(() => {});
      } catch {
        // Ignore pointer lock rejection
      }
    }
  }

  private exitPointerLock(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
  }

  private clearInput(): void {
    this.stopSprint();
    this.aimHeld = false;
    this.aimBlend = 0;
    this.setScoped(false);
    this.fireHeld = false;
    this.fireBuffer = 0;
    this.keys.clear();
    this.jumpBufferTimer = 0;
    this.scoreboardOpen = false;
  }

  private readonly onInputLost = (): void => {
    this.clearInput();
    this.soundBank.stop();
    this.exitPointerLock();
    if (this.phase === "ended") this.scoreboardOpen = true;
    if (!this.disposed) this.emitHud();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.onInputLost();
  };

  private readonly onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (!this.pointerLocked) {
      this.clearInput();
      this.soundBank.stop();
      if (this.phase === "ended") this.scoreboardOpen = true;
    } else if (!this.visible || document.hidden || this.weaponMenuOpen ||
      (this.phase !== "playing" && this.phase !== "respawning")) {
      this.exitPointerLock();
    }
    this.emitHud();
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked || this.phase !== "playing" || this.weaponMenuOpen) return;
    const mult = AIM_RADIANS_PER_PIXEL * (this.scoped ? 0.42 : 1 - this.aimBlend * 0.3);
    this.playerYaw = normalizeAngle(this.playerYaw - e.movementX * this.sensitivity * mult);
    this.playerPitch = clamp(
      this.playerPitch - e.movementY * this.sensitivity * mult,
      -1.45,
      1.45,
    );
    this.swayX = clamp(this.swayX - e.movementX * 0.0022, -1, 1);
    this.swayY = clamp(this.swayY + e.movementY * 0.0022, -1, 1);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this.visible || this.weaponMenuOpen || (this.phase !== "playing" && this.phase !== "respawning")) return;
    this.unlockAudio();
    if (!this.pointerLocked) {
      this.requestPointerLock();
      return;
    }
    if (this.phase !== "playing") return;
    if (e.button === 0) {
      this.stopSprint();
      this.fireHeld = true;
      this.fireBuffer = FIRE_BUFFER_SEC;
    } else if (e.button === 2) {
      if (this.activeWeaponId === "awp") {
        this.setScoped(!this.scoped);
        if (this.scoped) this.stopSprint();
        this.emitHud();
      } else if (!WEAPONS[this.activeWeaponId].isMelee) {
        this.stopSprint();
        this.aimHeld = true;
      }
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.fireHeld = false;
    } else if (e.button === 2) {
      this.aimHeld = false;
    }
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    if (this.phase === "playing") {
      e.preventDefault();
    }
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.visible || e.defaultPrevented || e.metaKey || e.altKey) return;
    if (!this.pointerLocked && e.target instanceof HTMLElement &&
      (e.target.isContentEditable || e.target.closest("input, select, textarea"))) return;
    if (e.code === "Tab" && this.pointerLocked && !this.weaponMenuOpen &&
      (this.phase === "playing" || this.phase === "respawning")) {
      e.preventDefault();
      this.scoreboardOpen = true;
      this.emitHud();
      return;
    }

    if (this.pointerLocked && this.phase === "playing" && !this.weaponMenuOpen) {
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) this.jumpBufferTimer = JUMP_BUFFER_TIME;
      } else if (e.code === "KeyE" && !e.repeat) {
        this.triggerDash(false);
      } else if (!e.repeat && (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "KeyX")) {
        this.toggleSprint(e.code === "KeyX" ? "tactical" : "sprint");
      }
      this.keys.add(e.code);
    }

    if (e.code === "KeyM" && !e.repeat) {
      this.setMuted(!this.muted);
      return;
    }

    if ((e.code === "Escape" || e.code === "KeyP") && !e.repeat) {
      if (this.weaponMenuOpen) {
        this.closeWeaponMenu();
      } else if (this.phase === "playing" || this.phase === "respawning") {
        this.pauseMatch();
      } else if (this.phase === "paused") {
        this.resumeMatch();
      }
      return;
    }

    if (e.code === "KeyB" && !e.repeat) {
      this.toggleWeaponMenu();
      return;
    }

    if (e.code === "KeyR" && !e.repeat && this.pointerLocked && this.phase === "playing") {
      this.startReload();
      return;
    }

    if (this.phase === "playing" || this.phase === "respawning") {
      if (e.code.startsWith("Digit") && !e.repeat) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx < DM_WEAPON_ORDER.length) {
          this.selectWeapon(DM_WEAPON_ORDER[idx]);
        }
      }
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === "Tab" && this.scoreboardOpen && this.phase !== "ended") {
      this.scoreboardOpen = false;
      this.emitHud();
    }
  };

  private bindEvents(): void {
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("mousemove", this.onMouseMove);
    this.renderer.domElement.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    this.renderer.domElement.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onInputLost);
    window.addEventListener("pagehide", this.onPageHide);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  private unbindEvents(): void {
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    document.removeEventListener("mousemove", this.onMouseMove);
    this.renderer.domElement.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.renderer.domElement.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onInputLost);
    window.removeEventListener("pagehide", this.onPageHide);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }
}
