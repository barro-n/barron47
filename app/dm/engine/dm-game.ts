import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { Cs2Audio } from "@/app/cs2/engine/audio";
import {
  PLAYER_RADIUS,
  getGroundHeightAt as procGroundHeight,
  raycastWorld as procRaycastWorld,
  raycastZombieHit,
  resolveHorizontalCollision as procResolveHorizontal,
} from "@/app/cs2/engine/collision";
import { EffectsPool } from "@/app/cs2/engine/effects";
import { type GlbWorldHandle } from "@/app/cs2/engine/glb-world";
import { loadAssaultWithBmw } from "./assault-world";
import { CsSoundBank } from "./sound-bank";
import { FIRE_BUFFER_SEC, SPRAY_RESET_SEC, shotSpread, sprayYaw, updatePlanarVelocity } from "./gunplay";
import { disposeModel, disposeSkeletons } from "./scene-resources";
import { DUST2_MAP } from "@/app/cs2/engine/map-dust2";
import { buildDust2Scene, type Dust2SceneHandle } from "@/app/cs2/engine/scene-builder";
import type { OwnedWeaponState, Vec3, WeaponId } from "@/app/cs2/engine/types";
import { WeaponViewModelSystem } from "@/app/cs2/engine/viewmodels";
import { WEAPONS, createOwnedWeapon } from "@/app/cs2/engine/weapons";
import {
  DM_WEAPON_ORDER,
  type DmBotModelKind,
  type DmDifficulty,
  type DmHudSnapshot,
  type DmKillFeedEntry,
  type DmPhase,
  type DmRadarBlip,
  type DmScoreboardRow,
} from "./types";

const KILL_LIMIT = 30;
const MATCH_DURATION_SEC = 300;
const RESPAWN_DELAY_SEC = 2.0;
const FIXED_DT = 1 / 60;
const GRAVITY = 22.5;
const JUMP_SPEED = 7.4;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER_TIME = 0.12;
const BASE_FOV = 74;
const MAX_KILL_FEED = 6;
const KILL_FEED_TTL = 6.5;
const STREAK_BANNER_TTL = 2.2;
const STREAK_BANNERS = ["DOUBLE KILL", "TRIPLE KILL", "MEGA KILL", "GODLIKE"];
const KILL_HEAL = 25;
const SPAWN_MIN_DISTANCE = 10;
const SPAWN_PROTECTION_SEC = 1.2;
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
const MAX_RENDER_PIXELS = 2560 * 1440;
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

interface BotBoneSet {
  kind: "terrorist" | "bip01";
  lArm?: THREE.Object3D;
  rArm?: THREE.Object3D;
  lLeg?: THREE.Object3D;
  rLeg?: THREE.Object3D;
  spine?: THREE.Object3D;
  restLArm?: THREE.Quaternion;
  restRArm?: THREE.Quaternion;
  restLLeg?: THREE.Quaternion;
  restRLeg?: THREE.Quaternion;
  restSpine?: THREE.Quaternion;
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
  // 3D visuals
  root: THREE.Group;
  fallbackGroup: THREE.Group;
  glbWrapper: THREE.Group | null;
  bones: BotBoneSet | null;
  gunMuzzle: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  muzzleMat: THREE.MeshBasicMaterial;
  clonedMats: THREE.MeshStandardMaterial[];
  lastAlpha: number;
  lastFlashOn: boolean;
}

interface CharacterTemplate {
  scene: THREE.Object3D;
  height: number;
  minY: number;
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

export class Dust2DmEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: DmHudSnapshot) => void;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly resizeObserver: ResizeObserver;
  private readonly sceneHandle: Dust2SceneHandle;
  private readonly viewModels: WeaponViewModelSystem;
  private readonly effects: EffectsPool;
  private readonly audio: Cs2Audio;
  private readonly soundBank: CsSoundBank;
  private glbWorld: GlbWorldHandle | null = null;
  private mapLoaded = false;
  private loadingProgress = 0;
  private loadingStatus = "Initializing engine…";
  private swayX = 0;
  private swayY = 0;
  private spawnProtectTimer = 0;
  private readonly prevMoveScratch: Vec3 = { x: 0, y: 0, z: 0 };

  // Shared fallback/weapon meshes for bots
  private readonly botSharedGeos: THREE.BufferGeometry[] = [];
  private readonly botSharedMats: THREE.Material[] = [];
  private readonly botGunBodyGeo: THREE.BoxGeometry;
  private readonly botGunBarrelGeo: THREE.BoxGeometry;
  private readonly botGunMat: THREE.MeshStandardMaterial;
  private readonly botMuzzleGeo: THREE.PlaneGeometry;
  private readonly fallbackBodyGeo: THREE.BoxGeometry;
  private readonly fallbackHeadGeo: THREE.BoxGeometry;
  private readonly fallbackLegGeo: THREE.BoxGeometry;
  private readonly fallbackSkinMat: THREE.MeshStandardMaterial;
  private readonly fallbackPantMat: THREE.MeshStandardMaterial;

  private readonly charTemplates: Partial<Record<DmBotModelKind, CharacterTemplate>> = {};
  private readonly bots: BotEntity[] = [];
  private readonly botById: Map<string, BotEntity> = new Map();

  // Match & phase state
  private phase: DmPhase = "menu";
  private matchTimeRemaining = MATCH_DURATION_SEC;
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
  private hp = 100;
  private maxHp = 100;
  private armor = 100;
  private maxArmor = 100;
  private stamina = 1;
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
  private recoilPitch = 0;
  private recoilYaw = 0;
  private dynamicSpread = 0;
  private fireHeld = false;
  private fireBuffer = 0;
  private shotIndex = 0;
  private timeSinceShot = Infinity;

  // Settings
  private sensitivity = 1;
  private sfxVolume = 0.85;
  private muted = false;
  private difficulty: DmDifficulty = "normal";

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
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fps = 60;
  private menuOrbitAngle = 0;

  // Reusable scratch objects
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpVecD = new THREE.Vector3();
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
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, width / height, 0.08, 420);
    this.scene.add(this.camera);
    this.handleResize();

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.sceneHandle = buildDust2Scene(this.scene, DUST2_MAP, maxAniso);
    // Keep legacy procedural Dust II hidden while cs_assault.glb streams in (no wrong-map flash!)
    this.sceneHandle.setProceduralVisible(false);
    this.viewModels = new WeaponViewModelSystem(this.camera);
    this.viewModels.setDepthClearMode(true);
    this.effects = new EffectsPool(this.scene);
    this.audio = new Cs2Audio();
    this.soundBank = new CsSoundBank(this.audio);

    // Shared geometries/materials for bots
    this.botGunBodyGeo = new THREE.BoxGeometry(0.06, 0.09, 0.42);
    this.botGunBarrelGeo = new THREE.BoxGeometry(0.03, 0.035, 0.34);
    this.botGunMat = new THREE.MeshStandardMaterial({
      color: 0x1e2228,
      roughness: 0.45,
      metalness: 0.72,
    });
    this.botMuzzleGeo = new THREE.PlaneGeometry(0.28, 0.28);
    this.fallbackBodyGeo = new THREE.BoxGeometry(0.42, 0.39, 0.24);
    this.fallbackHeadGeo = new THREE.BoxGeometry(0.19, 0.22, 0.19);
    this.fallbackLegGeo = new THREE.BoxGeometry(0.16, 0.48, 0.16);
    this.fallbackSkinMat = new THREE.MeshStandardMaterial({ color: 0xc89d7c, roughness: 0.85 });
    this.fallbackPantMat = new THREE.MeshStandardMaterial({ color: 0x2f343c, roughness: 0.9 });

    this.botSharedGeos.push(
      this.botGunBodyGeo,
      this.botGunBarrelGeo,
      this.botMuzzleGeo,
      this.fallbackBodyGeo,
      this.fallbackHeadGeo,
      this.fallbackLegGeo,
    );
    this.botSharedMats.push(this.botGunMat, this.fallbackSkinMat, this.fallbackPantMat);

    this.resetInventory();
    this.viewModels.setWeapon(this.activeWeaponId, 0);
    this.createBots();
    this.resetMatchState(false);

    // ResizeObserver for clean container sizing
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.bindEvents();

    // Kick off async GLB loading
    void this.loadWorldGlb(maxAniso);
    void this.loadBotGlb("terrorist", "/models/terrorist.glb");
    void this.loadBotGlb("idf", "/models/idf.glb");
    void this.loadBotGlb("brute", "/models/brute.glb");

    this.emitHud();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  startMatch(): void {
    if (this.disposed || !this.mapLoaded) return;
    this.unlockAudio();
    this.resetMatchState(true);
    this.phase = "playing";
    this.weaponMenuOpen = false;
    this.scoreboardOpen = false;
    this.requestPointerLock();
    this.emitHud();
  }

  resumeMatch(): void {
    if (this.disposed) return;
    if (this.phase !== "paused") return;
    this.unlockAudio();
    this.phase = this.respawnTimer > 0 ? "respawning" : "playing";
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
    if (this.disposed || !this.mapLoaded) return;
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

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.onInputLost();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
    this.resizeObserver.disconnect();
    this.exitPointerLock();

    for (const bot of this.bots) {
      this.scene.remove(bot.root);
      if (bot.glbWrapper) disposeSkeletons(bot.glbWrapper);
      bot.muzzleMat.dispose();
      for (const m of bot.clonedMats) m.dispose();
    }
    this.bots.length = 0;
    this.botById.clear();
    for (const template of Object.values(this.charTemplates)) disposeModel(template.scene);

    for (const g of this.botSharedGeos) g.dispose();
    for (const m of this.botSharedMats) m.dispose();

    this.viewModels.dispose();
    this.effects.dispose();
    this.glbWorld?.dispose();
    this.glbWorld = null;
    this.sceneHandle.dispose();
    this.soundBank.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // ---------------------------------------------------------------------------
  // Async Asset Loading
  // ---------------------------------------------------------------------------

  private async loadWorldGlb(maxAniso: number): Promise<void> {
    try {
      // Download real CS:GO sound bank in parallel (never blocks map ready!)
      let mapPct = 0;
      let sfxPct = 0;
      let mapLabel = "Downloading cs_assault map…";
      let sfxLabel = "Loading CS sound effects…";
      const pushLoad = () => {
        if (this.disposed || this.mapLoaded) return;
        this.loadingProgress = Math.min(99, Math.round(mapPct * 0.85 + sfxPct * 15));
        this.loadingStatus = mapPct < 100 ? mapLabel : sfxLabel;
        this.emitHud();
      };

      void this.soundBank.preload((frac, label) => {
        sfxPct = frac;
        sfxLabel = label;
        pushLoad();
      });

      const world = await loadAssaultWithBmw(this.scene, maxAniso, (pct, label) => {
        mapPct = pct;
        mapLabel = label;
        pushLoad();
      });
      if (this.disposed) {
        world.dispose();
        return;
      }
      this.glbWorld = world;
      this.mapLoaded = true;
      this.loadingProgress = 100;
      this.loadingStatus = "Ready to deploy.";
      this.sceneHandle.setProceduralVisible(false);
      // Bake the heavy static cs_assault shadow map once for huge FPS gains
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;

      // Re-seat player and bots cleanly on real cs_assault floor
      const start = world.findPlayerStart();
      this.playerPos = { x: start.x, y: start.y, z: start.z };
      this.playerVel = { x: 0, y: 0, z: 0 };
      const occupied = this.hp > 0 ? [this.playerPos] : [];
      for (const bot of this.bots) {
        if (bot.alive) {
          const sp = this.pickRespawnPoint(occupied);
          bot.pos = { x: sp.x, y: sp.y, z: sp.z };
          occupied.push(bot.pos);
          bot.root.position.set(bot.pos.x, bot.pos.y, bot.pos.z);
          bot.waypoint = null;
        }
      }
      this.emitHud();
    } catch {
      if (this.disposed) return;
      // Only show fallback arena if cs_assault.glb truly fails to load
      this.sceneHandle.setProceduralVisible(true);
      this.mapLoaded = true;
      this.loadingProgress = 100;
      this.loadingStatus = "Loaded fallback arena.";
      this.emitHud();
    }
  }

  private async loadBotGlb(kind: DmBotModelKind, url: string): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      const root = gltf.scene;
      if (this.disposed) {
        disposeModel(root);
        return;
      }
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      box.getSize(size);
      this.charTemplates[kind] = {
        scene: root,
        height: Math.max(0.01, size.y),
        minY: box.min.y,
      };

      for (const bot of this.bots) {
        if (bot.model === kind && !bot.glbWrapper) {
          this.attachGlbToBot(bot);
        }
      }
    } catch {
      // Keep clean procedural fallback mesh
    }
  }

  private attachGlbToBot(bot: BotEntity): void {
    const tpl = this.charTemplates[bot.model];
    if (!tpl || bot.glbWrapper) return;

    const cloned = SkeletonUtils.clone(tpl.scene);
    const scale = STANDING_HEIGHT / tpl.height;
    cloned.scale.setScalar(scale);
    cloned.position.set(0, -tpl.minY * scale, 0);

    const tint =
      bot.model === "idf"
        ? 0xcbd5e1
        : bot.model === "brute"
          ? 0x9fa8b0
          : 0xd9c2a6;

    cloned.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((mat) => {
        if (mat instanceof THREE.MeshStandardMaterial) {
          const m = mat.clone();
          if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
          m.color.multiply(new THREE.Color(tint));
          m.needsUpdate = true;
          bot.clonedMats.push(m);
          return m;
        }
        return mat;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });

    const wrapper = new THREE.Group();
    wrapper.add(cloned);
    bot.fallbackGroup.visible = false;
    bot.root.add(wrapper);
    bot.glbWrapper = wrapper;

    const findBone = (sub: string): THREE.Object3D | undefined => {
      let found: THREE.Object3D | undefined;
      const needle = sub.toLowerCase();
      cloned.traverse((o) => {
        if (!found && o.name.toLowerCase().includes(needle)) {
          found = o;
        }
      });
      return found;
    };

    if (bot.model === "terrorist") {
      const lArm = findBone("arm left shoulder 1");
      const rArm = findBone("arm right shoulder 1");
      const lLeg = findBone("leg left thigh");
      const rLeg = findBone("leg right thigh");
      const spine = findBone("spine lower");
      bot.bones = {
        kind: "terrorist",
        lArm,
        rArm,
        lLeg,
        rLeg,
        spine,
        restLArm: lArm?.quaternion.clone(),
        restRArm: rArm?.quaternion.clone(),
        restLLeg: lLeg?.quaternion.clone(),
        restRLeg: rLeg?.quaternion.clone(),
        restSpine: spine?.quaternion.clone(),
      };
    } else {
      const lArm = findBone("Bip01_L_UpperArm");
      const rArm = findBone("Bip01_R_UpperArm");
      const lLeg = findBone("Bip01_L_Thigh");
      const rLeg = findBone("Bip01_R_Thigh");
      const spine = findBone("Bip01_Spine1");
      bot.bones = {
        kind: "bip01",
        lArm,
        rArm,
        lLeg,
        rLeg,
        spine,
        restLArm: lArm?.quaternion.clone(),
        restRArm: rArm?.quaternion.clone(),
        restLLeg: lLeg?.quaternion.clone(),
        restRLeg: rLeg?.quaternion.clone(),
        restSpine: spine?.quaternion.clone(),
      };
    }

    this.applyBotBonePose(bot, 0, false);
  }

  // ---------------------------------------------------------------------------
  // Bot Setup & Reset
  // ---------------------------------------------------------------------------

  private createBots(): void {
    for (const profile of BOT_PROFILES) {
      const root = new THREE.Group();
      root.name = `dm_bot_${profile.id}`;

      // Fallback tactical silhouette until GLB arrives
      const fallbackGroup = new THREE.Group();
      const torsoColor =
        profile.model === "idf" ? 0x3b4d3e : profile.model === "brute" ? 0x2c3038 : 0x6b5340;
      const torsoMat = new THREE.MeshStandardMaterial({ color: torsoColor, roughness: 0.8 });
      this.botSharedMats.push(torsoMat);

      const torso = new THREE.Mesh(this.fallbackBodyGeo, torsoMat);
      torso.position.y = 0.64;
      fallbackGroup.add(torso);

      const head = new THREE.Mesh(this.fallbackHeadGeo, this.fallbackSkinMat);
      head.position.y = BOT_HEAD_Y;
      fallbackGroup.add(head);

      const lLeg = new THREE.Mesh(this.fallbackLegGeo, this.fallbackPantMat);
      lLeg.position.set(-0.11, 0.24, 0);
      fallbackGroup.add(lLeg);

      const rLeg = new THREE.Mesh(this.fallbackLegGeo, this.fallbackPantMat);
      rLeg.position.set(0.11, 0.24, 0);
      fallbackGroup.add(rLeg);

      root.add(fallbackGroup);

      // Held rifle prop + muzzle flash mounted forward along +Z
      const gunGroup = new THREE.Group();
      gunGroup.position.set(0.18, 0.78, 0.19);
      const gunBody = new THREE.Mesh(this.botGunBodyGeo, this.botGunMat);
      gunGroup.add(gunBody);
      const barrel = new THREE.Mesh(this.botGunBarrelGeo, this.botGunMat);
      barrel.position.set(0, 0.025, 0.32);
      gunGroup.add(barrel);

      const gunMuzzle = new THREE.Object3D();
      gunMuzzle.position.set(0, 0.025, 0.5);
      gunGroup.add(gunMuzzle);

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
      gunGroup.add(muzzleFlash);
      root.add(gunGroup);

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
        fallbackGroup,
        glbWrapper: null,
        bones: null,
        gunMuzzle,
        muzzleFlash,
        muzzleMat,
        clonedMats: [],
        lastAlpha: 1,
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
    this.matchTimeRemaining = MATCH_DURATION_SEC;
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
      this.respawnBot(bot);
    }
  }

  private respawnPlayer(playSound = true): void {
    const sp = this.pickRespawnPoint(this.bots.filter((bot) => bot.alive).map((bot) => bot.pos));
    const groundY = this.glbWorld?.getGroundHeightAt(sp.x, sp.y, sp.z, 1.2) ?? sp.y;
    this.playerPos = { x: sp.x, y: groundY + 0.02, z: sp.z };
    this.playerVel = { x: 0, y: 0, z: 0 };
    this.playerYaw = Math.random() * Math.PI * 2;
    this.playerPitch = 0;
    this.playerGrounded = true;
    this.playerCrouching = false;
    this.eyeHeightCurrent = STANDING_EYE;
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
    const occupied = this.bots.filter((other) => other !== bot && other.alive).map((other) => other.pos);
    if (this.hp > 0) occupied.push(this.playerPos);
    const sp = this.pickRespawnPoint(occupied);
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
    bot.muzzleFlash.visible = false;
    bot.muzzleMat.opacity = 0;

    if (bot.lastAlpha !== 1) {
      for (const m of bot.clonedMats) {
        m.transparent = false;
        m.opacity = 1;
      }
      bot.lastAlpha = 1;
    }
    if (bot.lastFlashOn) {
      for (const m of bot.clonedMats) {
        m.emissive.copy(this.tmpBlack);
        m.emissiveIntensity = 0;
      }
      bot.lastFlashOn = false;
    }
  }

  private pickRespawnPoint(occupied: readonly Vec3[]): Vec3 {
    const world = this.glbWorld;
    const anchors = world?.verifiedSpawnPoints.length
      ? world.verifiedSpawnPoints
      : world
        ? [world.findPlayerStart()]
        : DUST2_MAP.navNodes.map(({ pos }) => ({ ...pos, y: pos.y + 0.05 }));
    const start = Math.floor(Math.random() * anchors.length);
    let best = world?.findPlayerStart() ?? DUST2_MAP.playerSpawn;
    let bestScore = -Infinity;
    for (let i = 0; i < anchors.length; i++) {
      const candidate = anchors[(start + i) % anchors.length];
      let nearest = Infinity;
      let exposure = 0;
      const eye = { x: candidate.x, y: candidate.y + STANDING_EYE, z: candidate.z };
      for (const pos of occupied) {
        const dist = Math.hypot(candidate.x - pos.x, candidate.y - pos.y, candidate.z - pos.z);
        nearest = Math.min(nearest, dist);
        if (dist < BOT_DETECT_RANGE && this.worldHasLos(
          { x: pos.x, y: pos.y + STANDING_EYE, z: pos.z }, eye,
        )) {
          exposure += 1 - dist / (BOT_DETECT_RANGE * 1.5);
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

  private pickSpawnPoint(avoidPos: Vec3 | null, minDist: number, maxDist: number): Vec3 {
    if (this.glbWorld) {
      for (let i = 0; i < 6; i++) {
        const ref = avoidPos ?? { x: 0, y: 0, z: 0 };
        const sp = this.glbWorld.findSafeSpawnPoint(ref.x, ref.z, minDist, maxDist, ref.y);
        if (sp) return sp;
      }
      const fallback = this.glbWorld.findSafeSpawnPoint(0, 0, 0, 44);
      if (fallback) return fallback;
      return this.glbWorld.findPlayerStart();
    }
    return this.pickProceduralSpawn(avoidPos, minDist, maxDist);
  }

  private pickProceduralSpawn(avoidPos: Vec3 | null, minDist: number, maxDist: number): Vec3 {
    const nodes = DUST2_MAP.navNodes;
    if (nodes.length > 0) {
      for (let i = 0; i < 16; i++) {
        const n = nodes[Math.floor(Math.random() * nodes.length)];
        if (!avoidPos) return { x: n.pos.x, y: n.pos.y + 0.05, z: n.pos.z };
        const d = Math.hypot(n.pos.x - avoidPos.x, n.pos.z - avoidPos.z);
        if (d >= minDist && d <= maxDist) {
          return { x: n.pos.x, y: n.pos.y + 0.05, z: n.pos.z };
        }
      }
      const pick = nodes[Math.floor(Math.random() * nodes.length)];
      return { x: pick.pos.x, y: pick.pos.y + 0.05, z: pick.pos.z };
    }
    return { x: DUST2_MAP.playerSpawn.x, y: DUST2_MAP.playerSpawn.y, z: DUST2_MAP.playerSpawn.z };
  }

  // ---------------------------------------------------------------------------
  // World Collision & LOS Helpers
  // ---------------------------------------------------------------------------

  private worldGroundY(x: number, y: number, z: number): number {
    if (this.glbWorld) {
      const gy = this.glbWorld.getGroundHeightAt(x, y, z, 0.72);
      return gy ?? y;
    }
    return procGroundHeight(DUST2_MAP, x, y, z, 0.28);
  }

  private worldResolveHorizontal(
    pos: Vec3,
    radius: number,
    height: number,
    prev?: Vec3,
  ): void {
    if (this.glbWorld) {
      if (prev) {
        this.glbWorld.sweepHorizontal(prev, pos, radius, height, 0.72);
      } else {
        this.glbWorld.resolveHorizontal(pos, radius, height, 0.72);
      }
      return;
    }
    const next = procResolveHorizontal(DUST2_MAP, pos, radius, height);
    pos.x = next.x;
    pos.z = next.z;
  }

  private worldHasLos(from: Vec3, to: Vec3): boolean {
    if (this.glbWorld) {
      return this.glbWorld.hasLineOfSight(from, to);
    }
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.2) return true;
    const hit = procRaycastWorld(
      DUST2_MAP,
      from,
      { x: dx / dist, y: dy / dist, z: dz / dist },
      dist - 0.15,
    );
    return hit === null;
  }

  private worldRaycast(origin: Vec3, dir: Vec3, maxDist: number): { dist: number; point: Vec3; normal: Vec3 } | null {
    if (this.glbWorld) {
      return this.glbWorld.raycastWorld(origin, dir, maxDist);
    }
    const hit = procRaycastWorld(DUST2_MAP, origin, dir, maxDist);
    if (!hit) return null;
    return { dist: hit.dist, point: hit.point, normal: hit.normal };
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
      const cx = this.glbWorld ? this.glbWorld.center.x : 0;
      const cz = this.glbWorld ? this.glbWorld.center.z : 0;
      const cy = this.glbWorld ? this.glbWorld.center.y + 11 : 12;
      const radius = 34;
      this.camera.position.set(
        cx + Math.cos(this.menuOrbitAngle) * radius,
        cy,
        cz + Math.sin(this.menuOrbitAngle) * radius,
      );
      this.camera.lookAt(cx, cy - 8, cz);
      if (this.mapLoaded) {
        this.updateVisibleBots();
        this.renderer.render(this.scene, this.camera);
      }
      return;
    }

    const simulating = this.pointerLocked && !this.weaponMenuOpen &&
      (this.phase === "playing" || this.phase === "respawning");
    if (simulating) {
      this.accumulator += frameDt;
      while (this.accumulator >= FIXED_DT) {
        this.stepSimulation(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.effects.update(frameDt);
    } else {
      this.accumulator = 0;
    }

    this.syncCameraAndViewModel(simulating ? frameDt : 0);
    this.updateVisibleBots();
    this.renderer.render(this.scene, this.camera);
    if (this.phase === "playing" && !this.scoped) {
      this.viewModels.renderOverlay(this.renderer, this.camera);
    }

    this.hudEmitAccum += frameDt;
    if (this.hudDirty || (simulating && this.hudEmitAccum >= 0.05)) {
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
    this.matchTimeRemaining = Math.max(0, this.matchTimeRemaining - dt);
    if (this.matchTimeRemaining <= 0) {
      this.endMatch();
      return;
    }

    // Transient feedback decay
    this.hitMarker = Math.max(0, this.hitMarker - dt * 4.5);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    this.streakBannerTimer = Math.max(0, this.streakBannerTimer - dt);
    this.timeSinceShot += dt;
    if (this.timeSinceShot >= SPRAY_RESET_SEC) this.shotIndex = 0;
    const recovery = Math.exp(-(this.timeSinceShot < 0.12 ? 5 : 15) * dt);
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

    // Bots always battle each other & player
    this.stepBots(dt);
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
    const ceiling = this.playerCrouching && !crouchWanted && this.worldRaycast(
      { x: this.playerPos.x, y: this.playerPos.y + CROUCH_HEIGHT - 0.08, z: this.playerPos.z },
      { x: 0, y: 1, z: 0 },
      STANDING_HEIGHT - CROUCH_HEIGHT + 0.08,
    );
    this.playerCrouching = crouchWanted || !!ceiling;

    const moving = inFwd !== 0 || inRight !== 0;
    const sprintWanted =
      (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) &&
      moving &&
      !this.playerCrouching &&
      !this.scoped &&
      this.stamina > 0.08;

    if (sprintWanted) {
      this.stamina = Math.max(0, this.stamina - dt * 0.28);
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.22);
    }

    const def = WEAPONS[this.activeWeaponId];
    const baseSpeed = this.playerCrouching
      ? 3.1
      : sprintWanted
        ? 7.8
        : this.scoped
          ? 3.2
          : 5.7;
    const maxSpeed = baseSpeed * def.moveSpeedMult;

    let wishX = fwdX * inFwd + rightX * inRight;
    let wishZ = fwdZ * inFwd + rightZ * inRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.001) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    updatePlanarVelocity(this.playerVel, wishX, wishZ, maxSpeed, this.playerGrounded, dt);

    // Coyote time & jump buffer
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
    }

    this.playerVel.y -= GRAVITY * dt;
    const height = this.playerCrouching ? CROUCH_HEIGHT : STANDING_HEIGHT;

    this.prevMoveScratch.x = this.playerPos.x;
    this.prevMoveScratch.y = this.playerPos.y;
    this.prevMoveScratch.z = this.playerPos.z;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;
    this.worldResolveHorizontal(this.playerPos, PLAYER_RADIUS, height, this.prevMoveScratch);
    // Remove velocity lost to the wall without treating collision correction as player input.
    const movedX = (this.playerPos.x - this.prevMoveScratch.x) / dt;
    const movedZ = (this.playerPos.z - this.prevMoveScratch.z) / dt;
    this.playerVel.x = clamp(movedX, Math.min(0, this.playerVel.x), Math.max(0, this.playerVel.x));
    this.playerVel.z = clamp(movedZ, Math.min(0, this.playerVel.z), Math.max(0, this.playerVel.z));

    const gy = this.worldGroundY(this.playerPos.x, this.playerPos.y, this.playerPos.z);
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

    // Safety floor clamp so player never falls out of the world
    const minWorldY = this.glbWorld ? this.glbWorld.worldBox.min.y - 6 : -6;
    if (this.playerPos.y < minWorldY) {
      this.respawnPlayer();
    }

    const targetEye = this.playerCrouching ? CROUCH_EYE : STANDING_EYE;
    this.eyeHeightCurrent += (targetEye - this.eyeHeightCurrent) * Math.min(1, dt * 14);

    // Footstep cadence
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.playerGrounded && horizSpeed > 1.2) {
      this.stepAccum += horizSpeed * dt;
      if (this.stepAccum >= 2.25) {
        this.stepAccum = 0;
        this.audio.playFootstep("sand", sprintWanted);
      }
    }

    // Keep shadow frustum centered near player
    this.sceneHandle.updateSunTarget(this.playerPos.x, this.playerPos.z);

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
    this.spawnProtectTimer = 0; // Firing cancels spawn protection immediately
    this.viewModels.triggerFire();
    if (!this.soundBank.playWeaponShot(def.id, 0.78)) {
      this.audio.playShot(def.id, 0);
    }

    const origin: Vec3 = {
      x: this.playerPos.x,
      y: this.playerPos.y + this.eyeHeightCurrent,
      z: this.playerPos.z,
    };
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
      const dir: Vec3 = { x: dirVec.x, y: dirVec.y, z: dirVec.z };

      const wallHit = this.worldRaycast(origin, dir, def.range);
      const maxHitDist = wallHit ? wallHit.dist : def.range;

      // Closest alive bot hit
      let bestBot: BotEntity | null = null;
      let bestDist = maxHitDist;
      let bestHeadshot = false;
      let bestPoint: Vec3 | null = null;

      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const hit = raycastZombieHit(
          origin,
          dir,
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

      if (bestBot && bestPoint) {
        anyHit = true;
        if (bestHeadshot) anyHeadshot = true;
        const dmg = Math.round(def.damage * (bestHeadshot ? def.headshotMult : 1));
        this.applyDamageToBot(bestBot, dmg, "player", "YOU", def.id, bestHeadshot);
        const endPt = new THREE.Vector3(bestPoint.x, bestPoint.y, bestPoint.z);
        if (!def.isMelee) {
          this.effects.spawnTracer(muzzleVec, endPt, bestHeadshot ? 0xfacc15 : 0xffe49e, 0.022);
        }
        this.effects.spawnImpact(
          endPt,
          new THREE.Vector3(-dir.x, -dir.y + 0.3, -dir.z).normalize(),
          true,
          bestHeadshot,
        );
      } else if (wallHit) {
        const endPt = new THREE.Vector3(wallHit.point.x, wallHit.point.y, wallHit.point.z);
        const norm = new THREE.Vector3(wallHit.normal.x, wallHit.normal.y, wallHit.normal.z);
        if (!def.isMelee) {
          this.effects.spawnTracer(muzzleVec, endPt, 0xffe49e, 0.02);
          this.effects.spawnBulletDecal(endPt, norm);
        }
        this.effects.spawnImpact(endPt, norm, false, false);
      } else if (!def.isMelee) {
        const endPt = this.tmpVecA.set(origin.x, origin.y, origin.z).addScaledVector(dirVec, maxHitDist);
        this.effects.spawnTracer(muzzleVec, endPt, 0xffe49e, 0.018);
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
    if (!bot.alive) return;
    const killerIsPlayer = attackerId === "player";
    if (killerIsPlayer) {
      const stats = this.damageByBot.get(bot.id) ?? { damage: 0, hits: 0 };
      stats.damage += Math.min(dmg, bot.hp);
      stats.hits++;
      this.damageByBot.set(bot.id, stats);
    }
    bot.hp -= dmg;
    bot.hitFlash = 1.0;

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
        if (headshot) this.playerHeadshots++;
        // Classic CS:GO DM regen on kill
        this.hp = Math.min(this.maxHp, this.hp + KILL_HEAL);
        this.armor = Math.min(this.maxArmor, this.armor + 15);
      } else {
        const killerBot = this.botById.get(attackerId);
        if (killerBot) {
          killerBot.kills++;
          if (headshot) killerBot.headshots++;
          killerBot.hp = Math.min(killerBot.maxHp, killerBot.hp + KILL_HEAL);
        }
      }

      this.pushKillFeed(attackerName, killerIsPlayer, bot.name, false, weapon, headshot);

      if (killerIsPlayer && this.playerKills >= KILL_LIMIT) {
        this.endMatch();
      } else if (!killerIsPlayer) {
        const kb = this.botById.get(attackerId);
        if (kb && kb.kills >= KILL_LIMIT) {
          this.endMatch();
        }
      }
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

      if (attacker.kills >= KILL_LIMIT) {
        this.endMatch();
      }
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
        const fallT = Math.min(1, progress * 2.2);
        const eased = 1 - (1 - fallT) * (1 - fallT);
        bot.root.rotation.set(bot.deathTiltDir * eased * (Math.PI * 0.48), bot.yaw, 0);
        bot.root.position.y = bot.pos.y - Math.max(0, progress - 0.45) * 2.1;

        const alpha = progress > 0.55 ? Math.max(0, 1 - (progress - 0.55) / 0.45) : 1;
        if (alpha < 1 && bot.lastAlpha === 1) {
          for (const m of bot.clonedMats) m.transparent = true;
        }
        if (alpha !== bot.lastAlpha) {
          for (const m of bot.clonedMats) m.opacity = alpha;
          bot.lastAlpha = alpha;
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
        const eye = { x: bot.pos.x, y: bot.pos.y + BOT_EYE_Y, z: bot.pos.z };
        const current = bot.targetId ? this.getTargetInfo(bot.targetId) : null;
        if (!current || Math.hypot(current.pos.x - eye.x, current.pos.z - eye.z) > BOT_DETECT_RANGE + 3 ||
          !this.worldHasLos(eye, { ...current.pos, y: current.pos.y + current.eyeY })) {
          bot.targetId = this.findNearestVisibleEnemy(bot);
          bot.reactionTimer = 0.32 + Math.random() * 0.16;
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
      } else {
        // Active Dust II roaming
        bot.waypointTimer -= dt;
        if (!bot.waypoint || bot.waypointTimer <= 0) {
          bot.waypoint = this.pickSpawnPoint(bot.pos, 8, 36);
          bot.waypointTimer = 5.5 + Math.random() * 4.5;
        }
        const dx = bot.waypoint.x - bot.pos.x;
        const dz = bot.waypoint.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.1) {
          bot.waypoint = this.pickSpawnPoint(bot.pos, 8, 36);
          bot.waypointTimer = 5.5 + Math.random() * 4.5;
        } else {
          const dirX = dx / dist;
          const dirZ = dz / dist;
          wishX = dirX * BOT_MOVE_SPEED;
          wishZ = dirZ * BOT_MOVE_SPEED;
          bot.targetYaw = Math.atan2(dirX, dirZ);
          bot.yaw = dampAngle(bot.yaw, bot.targetYaw, 6.2, dt);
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
      this.prevMoveScratch.y = bot.pos.y;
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

      this.worldResolveHorizontal(bot.pos, BOT_RADIUS, STANDING_HEIGHT, this.prevMoveScratch);
      const gy = this.worldGroundY(bot.pos.x, bot.pos.y, bot.pos.z);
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
          bot.waypoint = this.pickSpawnPoint(bot.pos, 8, 34);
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

      // Hit flash visual feedback
      if (bot.hitFlash > 0.02) {
        this.tmpFlashColor.setHex(0xd94828).lerp(this.tmpWhite, bot.hitFlash * 0.15);
        for (const m of bot.clonedMats) {
          m.emissive.copy(this.tmpFlashColor);
          m.emissiveIntensity = bot.hitFlash * 0.28;
        }
        bot.lastFlashOn = true;
      } else if (bot.lastFlashOn) {
        for (const m of bot.clonedMats) {
          m.emissive.copy(this.tmpBlack);
          m.emissiveIntensity = 0;
        }
        bot.lastFlashOn = false;
      }
    }
  }

  private updateVisibleBots(): void {
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
    for (const bot of this.bots) {
      this.botPoseBounds.center.copy(bot.root.position);
      this.botPoseBounds.center.y += 0.5;
      bot.root.visible = this.frustum.intersectsSphere(this.botPoseBounds);
      if (bot.root.visible && bot.alive && bot.bones) this.applyBotBonePose(bot, bot.poseSpeed, true);
    }
  }

  private applyBotBonePose(bot: BotEntity, moveSpeed: number, animate: boolean): void {
    const bones = bot.bones;
    if (!bones || !bot.glbWrapper) return;

    const stride = animate ? clamp(moveSpeed / BOT_MOVE_SPEED, 0, 1) : 0;
    const swing = Math.sin(bot.animPhase) * 0.68 * stride;
    const lean = 0.08 + stride * 0.09;
    const recoil = bot.firingFlashTimer > 0 ? 0.14 : 0;

    bot.glbWrapper.position.y = Math.abs(Math.sin(bot.animPhase)) * 0.045 * stride;
    const q = this.tmpQuat;
    const e = this.tmpEuler;

    if (bones.kind === "terrorist") {
      // Tactical rifle-holding pose (lowered arms forward, NO T-pose!)
      if (bones.lArm && bones.restLArm) {
        e.set(-1.12 - recoil, 0.38, 0.72);
        q.setFromEuler(e);
        bones.lArm.quaternion.copy(bones.restLArm).multiply(q);
      }
      if (bones.rArm && bones.restRArm) {
        e.set(-1.08 - recoil, -0.28, -0.78);
        q.setFromEuler(e);
        bones.rArm.quaternion.copy(bones.restRArm).multiply(q);
      }
      if (bones.lLeg && bones.restLLeg) {
        e.set(swing, 0, 0);
        q.setFromEuler(e);
        bones.lLeg.quaternion.copy(bones.restLLeg).multiply(q);
      }
      if (bones.rLeg && bones.restRLeg) {
        e.set(-swing, 0, 0);
        q.setFromEuler(e);
        bones.rLeg.quaternion.copy(bones.restRLeg).multiply(q);
      }
      if (bones.spine && bones.restSpine) {
        e.set(lean, 0, 0);
        q.setFromEuler(e);
        bones.spine.quaternion.copy(bones.restSpine).multiply(q);
      }
    } else {
      // ValveBiped.Bip01 rifle-holding stance
      if (bones.lArm && bones.restLArm) {
        e.set(0.32, -0.92 - recoil, -0.58);
        q.setFromEuler(e);
        bones.lArm.quaternion.copy(bones.restLArm).multiply(q);
      }
      if (bones.rArm && bones.restRArm) {
        e.set(-0.32, -0.95 - recoil, 0.62);
        q.setFromEuler(e);
        bones.rArm.quaternion.copy(bones.restRArm).multiply(q);
      }
      if (bones.lLeg && bones.restLLeg) {
        e.set(0, 0, swing * 0.72);
        q.setFromEuler(e);
        bones.lLeg.quaternion.copy(bones.restLLeg).multiply(q);
      }
      if (bones.rLeg && bones.restRLeg) {
        e.set(0, 0, -swing * 0.72);
        q.setFromEuler(e);
        bones.rLeg.quaternion.copy(bones.restRLeg).multiply(q);
      }
      if (bones.spine && bones.restSpine) {
        e.set(0, 0, lean * 0.85);
        q.setFromEuler(e);
        bones.spine.quaternion.copy(bones.restSpine).multiply(q);
      }
    }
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
    const origin: Vec3 = { x: muzzleWorld.x, y: muzzleWorld.y, z: muzzleWorld.z };
    const aimPoint: Vec3 = { x: targetPos.x, y: targetPos.y + targetEyeY, z: targetPos.z };
    const def = WEAPONS[bot.weapon];
    const eye = { x: bot.pos.x, y: bot.pos.y + BOT_EYE_Y, z: bot.pos.z };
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
      const endPt = new THREE.Vector3(hitPoint.x, hitPoint.y, hitPoint.z);
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffaa66, 0.02);
    } else if (hitBot && hitPoint) {
      const botDmg = Math.round(
        (bot.weapon === "awp" ? 78 : bot.weapon === "nova" ? 36 : bot.weapon === "deagle" ? 38 : 22) *
          (hitHeadshot ? 1.65 : 1),
      );
      this.applyDamageToBot(hitBot, botDmg, bot.id, bot.name, bot.weapon, hitHeadshot);
      const endPt = new THREE.Vector3(hitPoint.x, hitPoint.y, hitPoint.z);
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffd27a, 0.018);
      this.effects.spawnImpact(
        endPt,
        new THREE.Vector3(-dir.x, 0.25, -dir.z).normalize(),
        true,
        hitHeadshot,
      );
    } else if (wallHit) {
      const endPt = new THREE.Vector3(wallHit.point.x, wallHit.point.y, wallHit.point.z);
      this.effects.spawnTracer(muzzleWorld, endPt, 0xffd27a, 0.018);
      this.effects.spawnImpact(
        endPt,
        new THREE.Vector3(wallHit.normal.x, wallHit.normal.y, wallHit.normal.z),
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

  private setScoped(scoped: boolean): void {
    const canScope = scoped && this.activeWeaponId === "awp" && !this.reloading;
    this.scoped = canScope;
    this.viewModels.setScoped(canScope);
    const targetFov = canScope ? WEAPONS.awp.zoomFov ?? 26 : BASE_FOV;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private setPlayerAimRotation(rotation: THREE.Euler): void {
    const pitch = clamp(this.playerPitch + this.recoilPitch * 0.55, -1.48, 1.48);
    const yaw = this.playerYaw + this.recoilYaw * 0.5;
    rotation.set(pitch, yaw, 0, "YXZ");
  }

  private syncCameraAndViewModel(dt: number): void {
    this.camera.position.set(
      this.playerPos.x,
      this.playerPos.y + this.eyeHeightCurrent,
      this.playerPos.z,
    );
    this.setPlayerAimRotation(this.camera.rotation);

    const moveSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const sprinting =
      (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) &&
      moveSpeed > 5.8 &&
      !this.playerCrouching &&
      !this.scoped;

    this.viewModels.update(dt, {
      moveSpeed: this.phase === "playing" ? moveSpeed : 0,
      sprinting,
      grounded: this.playerGrounded,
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
        kills: this.playerKills,
        deaths: this.playerDeaths,
        headshots: this.playerHeadshots,
        weapon: this.activeWeaponId,
        alive: this.phase !== "respawning",
        model: "idf",
      },
    ];
    for (const bot of this.bots) {
      rows.push({
        id: bot.id,
        name: bot.name,
        isPlayer: false,
        kills: bot.kills,
        deaths: bot.deaths,
        headshots: bot.headshots,
        weapon: bot.weapon,
        alive: bot.alive,
        model: bot.model,
      });
    }
    rows.sort((a, b) => {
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
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      radarBlips.push({
        x: bot.pos.x,
        z: bot.pos.z,
        firing: bot.firingFlashTimer > 0,
        isBrute: bot.model === "brute",
      });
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
      weaponId: this.activeWeaponId,
      mag: owned?.mag ?? 0,
      reserve: owned?.reserve ?? 0,
      reloading: this.reloading,
      reloadProgress: this.reloading && this.reloadDuration > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0,
      scoped: this.scoped,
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
      killLimit: KILL_LIMIT,
      playerKills: this.playerKills,
      playerDeaths: this.playerDeaths,
      playerHeadshots: this.playerHeadshots,
      playerRank,
      scoreboard,
      scoreboardOpen: this.scoreboardOpen,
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
      botCount: this.bots.length,
      mapLoaded: this.mapLoaded,
      loadingProgress: this.loadingProgress,
      loadingStatus: this.loadingStatus,
      winnerName: this.winnerName,
      streak: this.streak,
      streakBanner: this.streakBannerTimer > 0
        ? STREAK_BANNERS[Math.min(this.streak - 2, STREAK_BANNERS.length - 1)]
        : null,
      leaderName: leader.kills > 0 ? leader.name : null,
      leaderKills: leader.kills,
      lastKillerDamageDealt: this.lastKillerDamageDealt,
      lastKillerHits: this.lastKillerHits,
      difficulty: this.difficulty,
    });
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
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_RENDER_PIXELS / (w * h)));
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
    const mult = AIM_RADIANS_PER_PIXEL * (this.scoped ? 0.42 : 1);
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
      this.fireHeld = true;
      this.fireBuffer = FIRE_BUFFER_SEC;
    } else if (e.button === 2) {
      if (this.activeWeaponId === "awp") {
        this.setScoped(!this.scoped);
        this.emitHud();
      }
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.fireHeld = false;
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
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }
}
