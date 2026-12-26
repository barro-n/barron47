// Core Game Loop & Engine Integration for Constant-Strike 2.
// Connects Three.js rendering, Dust II scene, player movement, combat,
// all 18 roguelike upgrades, XP orbs, projectiles, waves, audio, and HUD snapshots.

import * as THREE from "three";
import { Cs2Audio } from "./audio.ts";
import {
  getGroundHeightAt,
  moveEntityWithCollision,
  PLAYER_CROUCH_EYE,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  raycastWorld,
  raycastZombieHit,
} from "./collision.ts";
import { EffectsPool } from "./effects.ts";
import { loadDust2Glb, type GlbWorldHandle } from "./glb-world.ts";
import { DUST2_MAP, getMapZoneAt } from "./map-dust2.ts";
import { AdaptiveMusic, type MusicState } from "./music.ts";
import { hasLineOfSight } from "./pathfinding.ts";
import { buildDust2Scene, type Dust2SceneHandle } from "./scene-builder.ts";
import {
  applyPlayerDamage,
  computeShotDamage,
  computeShotSpread,
  computeWaveConfig,
  computeXpForLevel,
  formatZoneName,
  getComboMultiplier,
  pickZombieArchetype,
  rollUpgradeChoices,
  ZOMBIE_ARCHETYPES,
} from "./simulation.ts";
import type {
  GamePhase,
  HudSnapshot,
  KillFeedEntry,
  OwnedWeaponState,
  PlayerStats,
  ProjectileState,
  RadarBlip,
  SpawnGate,
  UpgradeDef,
  UpgradeId,
  Vec3,
  WaveConfig,
  WeaponId,
  XpOrbState,
  ZombieState,
} from "./types.ts";
import { applyUpgradeToStats, createBasePlayerStats } from "./upgrades.ts";
import { WeaponViewModelSystem } from "./viewmodels.ts";
import {
  createOwnedWeapon,
  getEffectiveWeaponStats,
  getPapCost,
  MAX_PAP_TIER,
  WEAPONS,
} from "./weapons.ts";
import { ZombieSystem } from "./zombies.ts";

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const HUD_INTERVAL = 1 / 15;
const GRAVITY = 22.0;
const JUMP_SPEED = 7.9;
const COYOTE_TIME = 0.11;
const JUMP_BUFFER_TIME = 0.11;
const BASE_FOV = 78;
const SPRINT_FOV_KICK = 5;
const MAX_WEAPONS = 4;
const WAVE_BREAK_SEC = 10.0;
const COMBO_TIMEOUT_SEC = 4.0;
const MAX_XP_ORBS = 64;
const MAX_PROJECTILES = 40;
const MAX_KILL_FEED = 6;
const KILL_FEED_TTL = 4.8;
const BASE_MOVE_SPEED = 5.4;
const SPRINT_SPEED_MULT = 1.48;
const CROUCH_SPEED_MULT = 0.56;

interface OrbMeshSlot {
  active: boolean;
  orb: XpOrbState;
  mesh: THREE.Mesh;
}

interface ProjMeshSlot {
  active: boolean;
  proj: ProjectileState;
  mesh: THREE.Mesh;
}

interface ZombieRayHit {
  zombie: ZombieState;
  dist: number;
  headshot: boolean;
  point: Vec3;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class Cs2GameEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;

  // Three.js core
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly resizeObserver: ResizeObserver;

  // Subsystems
  private readonly sceneHandle: Dust2SceneHandle;
  private glbWorld: GlbWorldHandle | null = null;
  private readonly viewModels: WeaponViewModelSystem;
  private readonly effects: EffectsPool;
  private readonly zombies: ZombieSystem;
  private readonly audio: Cs2Audio;
  private readonly music: AdaptiveMusic;

  // Pooled world meshes
  private readonly orbGeo: THREE.OctahedronGeometry;
  private readonly orbMats: Record<XpOrbState["tier"], THREE.MeshBasicMaterial>;
  private readonly orbPool: OrbMeshSlot[] = [];

  private readonly projGeo: THREE.SphereGeometry;
  private readonly acidMat: THREE.MeshBasicMaterial;
  private readonly droneBoltMat: THREE.MeshBasicMaterial;
  private readonly projPool: ProjMeshSlot[] = [];

  // Tactical Drone companion mesh
  private readonly droneGroup: THREE.Group;
  private readonly droneGeos: THREE.BufferGeometry[] = [];
  private readonly droneMats: THREE.Material[] = [];

  // Loop & lifecycle
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private elapsedTime = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private fps = 60;
  private visible = true;
  private disposed = false;
  private pointerLocked = false;

  // Phase & settings
  private phase: GamePhase = "menu";
  private muted = false;
  private musicVolume = 0.45;
  private sfxVolume = 0.85;
  private sensitivity = 1.0;

  // Player state
  private playerPos: Vec3 = { ...DUST2_MAP.playerSpawn };
  private playerVel: Vec3 = { x: 0, y: 0, z: 0 };
  private playerYaw = DUST2_MAP.playerSpawnYaw;
  private playerPitch = 0;
  private currentEyeHeight = PLAYER_EYE_HEIGHT;
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private crouching = false;
  private sprinting = false;
  private footstepAccum = 0;
  private screenShake = 0;

  // Vitals & stats
  private stats: PlayerStats = createBasePlayerStats();
  private hp = 100;
  private armor = 50;
  private stamina = 100;
  private money = 600;
  private xp = 0;
  private xpNext = computeXpForLevel(1);
  private level = 1;
  private score = 0;
  private kills = 0;
  private headshots = 0;
  private combo = 0;
  private comboTimer = 0;
  private survivalTimeSec = 0;
  private currentZone = "T Spawn";

  // Weapons & combat
  private weapons: OwnedWeaponState[] = [];
  private activeSlot = 0;
  private lastSlot = 1;
  private fireCooldown = 0;
  private semiFireLock = false;
  private reloading = false;
  private reloadTimer = 0;
  private reloadDuration = 1;
  private scoped = false;
  private recoilAccum = 0;
  private recoilPitchOffset = 0;
  private recoilYawOffset = 0;
  private hitMarker = 0;
  private hitMarkerHeadshot = false;
  private damageFlash = 0;
  private damageDirAngle = 0;
  private currentFov = BASE_FOV;

  // Upgrades & abilities
  private activeUpgrades: Partial<Record<UpgradeId, number>> = {};
  private draftChoices: UpgradeDef[] = [];
  private shockwaveTimer = 6.0;
  private droneFireTimer = 1.0;
  private droneAngle = 0;

  // Waves & feed
  private wave = 1;
  private waveConfig: WaveConfig = computeWaveConfig(1);
  private zombiesToSpawn = 0;
  private spawnTimer = 0;
  private waveBreakTimer = 0;
  private inWaveBreak = false;
  private waveBanner: string | null = null;
  private waveBannerTimer = 0;
  private killFeed: KillFeedEntry[] = [];
  private nextOrbId = 1;
  private nextProjId = 1;
  private nextFeedId = 1;
  private currentMusicState: MusicState = "menu";

  // Menu orbit
  private menuOrbitAngle = 0.6;

  // Input state
  private readonly keys = new Set<string>();
  private mouseDownLeft = false;

  // Pre-allocated scratch objects (zero GC in hot loop)
  private readonly tmpVec3A = new THREE.Vector3();
  private readonly tmpVec3B = new THREE.Vector3();
  private readonly tmpVec3C = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly rayOrigin: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly rayDir: Vec3 = { x: 0, y: 0, z: -1 };
  private readonly knockDir: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly losTarget: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly droneWorldPos: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly hitBuffer: ZombieRayHit[] = [];
  private readonly radarBlips: RadarBlip[] = [];

  // Cached zombie callbacks (avoid allocating closures every frame)
  private readonly zombieCallbacks = {
    onPlayerHit: (damage: number, fromPos: Vec3) =>
      this.handlePlayerHit(damage, fromPos),
    onSpit: (from: Vec3, target: Vec3, damage: number) =>
      this.spawnAcidProjectile(from, target, damage),
    onBomberExplode: (pos: Vec3, radius: number, damage: number) =>
      this.handleBomberExplosion(pos, radius, damage),
    onBomberBeep: () => this.audio.playBomberBeep(),
    onBurnKill: (zombie: ZombieState) =>
      this.handleZombieKilled(zombie, "ability", false, false),
  };

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.tabIndex = 0;
    container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, width / height, 0.08, 260);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);

    // Subsystems
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.sceneHandle = buildDust2Scene(this.scene, DUST2_MAP, maxAniso);
    this.viewModels = new WeaponViewModelSystem(this.camera);
    this.effects = new EffectsPool(this.scene);
    this.zombies = new ZombieSystem(this.scene, DUST2_MAP);
    this.audio = new Cs2Audio();
    this.music = new AdaptiveMusic(this.audio);

    // Load real CS:GO Dust II GLB map asynchronously with BVH collision
    void loadDust2Glb(this.scene, maxAniso)
      .then((handle) => {
        if (this.disposed) {
          handle.dispose();
          return;
        }
        this.glbWorld = handle;
        this.sceneHandle.setProceduralVisible(false);
        this.zombies.setWorldCollider(handle);
        const start = handle.findPlayerStart();
        this.playerPos = { x: start.x, y: start.y, z: start.z };
        this.playerVel = { x: 0, y: 0, z: 0 };
        this.grounded = true;
      })
      .catch(() => {
        // Keep procedural fallback if GLB fails to load
      });

    // XP Orb pool
    this.orbGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.orbMats = {
      common: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      rare: new THREE.MeshBasicMaterial({ color: 0xa855f7 }),
      gold: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    };
    for (let i = 0; i < MAX_XP_ORBS; i++) {
      const mesh = new THREE.Mesh(this.orbGeo, this.orbMats.common);
      mesh.visible = false;
      this.scene.add(mesh);
      this.orbPool.push({
        active: false,
        orb: {
          id: 0,
          pos: { x: 0, y: 0, z: 0 },
          value: 0,
          age: 0,
          magnetized: false,
          tier: "common",
        },
        mesh,
      });
    }

    // Projectile pool (acid + drone bolts)
    this.projGeo = new THREE.SphereGeometry(0.15, 8, 6);
    this.acidMat = new THREE.MeshBasicMaterial({ color: 0x84ff2e });
    this.droneBoltMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 });
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const mesh = new THREE.Mesh(this.projGeo, this.acidMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.projPool.push({
        active: false,
        proj: {
          id: 0,
          kind: "acid",
          pos: { x: 0, y: 0, z: 0 },
          vel: { x: 0, y: 0, z: 0 },
          damage: 0,
          radius: 0.25,
          age: 0,
          maxAge: 3,
        },
        mesh,
      });
    }

    // Hovering Tactical Drone mesh
    this.droneGroup = new THREE.Group();
    this.droneGroup.visible = false;
    const bodyGeo = new THREE.BoxGeometry(0.28, 0.14, 0.34);
    const wingGeo = new THREE.BoxGeometry(0.56, 0.04, 0.14);
    const eyeGeo = new THREE.SphereGeometry(0.065, 8, 6);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.72,
      roughness: 0.28,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    const wingMesh = new THREE.Mesh(wingGeo, bodyMat);
    wingMesh.position.y = 0.05;
    const eyeMesh = new THREE.Mesh(eyeGeo, eyeMat);
    eyeMesh.position.set(0, 0, -0.18);
    this.droneGroup.add(bodyMesh, wingMesh, eyeMesh);
    this.droneGeos.push(bodyGeo, wingGeo, eyeGeo);
    this.droneMats.push(bodyMat, eyeMat);
    this.scene.add(this.droneGroup);

    // ResizeObserver
    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, entry.contentRect.width);
        const h = Math.max(1, entry.contentRect.height);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
      }
    });
    this.resizeObserver.observe(container);

    // Initialize default weapon state
    this.resetRunState();
    this.bindEvents();

    // Start loop
    this.lastFrameMs = performance.now();
    this.pushHudSnapshot();
    this.rafId = requestAnimationFrame(this.loop);
  }

  // =========================================================================
  // Public API
  // =========================================================================

  startGame(): void {
    this.audio.unlock();
    this.music.start();
    this.resetRunState();
    this.phase = "playing";
    this.setMusicState("combat");
    this.audio.playWaveStart(1);
    this.showWaveBanner("WAVE 1", 2.6);
    this.requestPointerLock();
    this.pushHudSnapshot();
  }

  resumeGame(): void {
    if (this.phase === "paused" || this.phase === "armory") {
      this.audio.unlock();
      this.phase = "playing";
      this.syncMusicState();
      this.requestPointerLock();
      this.pushHudSnapshot();
    }
  }

  pauseGame(): void {
    if (this.phase === "playing") {
      this.phase = "paused";
      this.mouseDownLeft = false;
      this.keys.clear();
      this.exitPointerLock();
      this.pushHudSnapshot();
    }
  }

  restartGame(): void {
    this.startGame();
  }

  returnToMenu(): void {
    this.phase = "menu";
    this.mouseDownLeft = false;
    this.keys.clear();
    this.exitPointerLock();
    this.zombies.clear();
    this.clearOrbs();
    this.clearProjectiles();
    this.droneGroup.visible = false;
    this.setMusicState("menu");
    this.pushHudSnapshot();
  }

  selectUpgrade(id: UpgradeId): void {
    if (this.phase !== "draft") return;
    this.audio.unlock();

    const prevCount = this.activeUpgrades[id] ?? 0;
    this.activeUpgrades[id] = prevCount + 1;
    this.stats = applyUpgradeToStats(this.stats, id);

    // Immediate upgrade side effects
    if (id === "juggernog") {
      this.hp = Math.min(this.stats.maxHp, this.hp + 40);
    } else if (id === "kevlar") {
      this.armor = this.stats.maxArmor;
    } else if (id === "extended_mag") {
      for (const w of this.weapons) {
        const def = WEAPONS[w.id];
        if (def.isMelee) continue;
        const maxMag = this.getScaledMagSize(w);
        w.mag = maxMag;
      }
    } else if (id === "shockwave_nova") {
      this.shockwaveTimer = Math.min(this.shockwaveTimer, 2.0);
    } else if (id === "auto_drone") {
      this.droneGroup.visible = true;
      this.droneFireTimer = 0.25;
    }

    this.audio.playPurchase();
    this.draftChoices = [];
    this.phase = "playing";
    this.syncMusicState();
    this.requestPointerLock();
    this.pushHudSnapshot();
  }

  buyWeapon(id: WeaponId): boolean {
    const def = WEAPONS[id];
    if (!def || def.cost <= 0) return false;
    if (this.weapons.some((w) => w.id === id)) return false;
    if (this.money < def.cost) return false;

    this.audio.unlock();
    this.money -= def.cost;
    const owned = createOwnedWeapon(id, 0);
    owned.mag = this.getScaledMagSize(owned);

    if (this.weapons.length < MAX_WEAPONS) {
      this.weapons.push(owned);
      this.equipSlot(this.weapons.length - 1, false);
    } else {
      // Replace active slot if not knife; otherwise replace first non-knife slot
      let replaceIdx = this.activeSlot;
      if (WEAPONS[this.weapons[replaceIdx].id].isMelee) {
        replaceIdx = this.weapons.findIndex((w) => !WEAPONS[w.id].isMelee);
        if (replaceIdx < 0) replaceIdx = 0;
      }
      this.weapons[replaceIdx] = owned;
      this.equipSlot(replaceIdx, false);
    }

    this.audio.playPurchase();
    this.pushHudSnapshot();
    return true;
  }

  refillAmmo(): boolean {
    const owned = this.getActiveWeapon();
    if (!owned) return false;
    const base = WEAPONS[owned.id];
    if (base.isMelee) return false;
    const eff = getEffectiveWeaponStats(owned);
    const maxMag = this.getScaledMagSize(owned);
    if (owned.mag >= maxMag && owned.reserve >= eff.reserveMax) return false;
    if (this.money < base.ammoCost) return false;

    this.audio.unlock();
    this.money -= base.ammoCost;
    owned.mag = maxMag;
    owned.reserve = eff.reserveMax;
    this.reloading = false;
    this.reloadTimer = 0;
    this.audio.playPurchase();
    this.pushHudSnapshot();
    return true;
  }

  packAPunchActive(): boolean {
    const owned = this.getActiveWeapon();
    if (!owned) return false;
    const cost = getPapCost(owned);
    if (cost === null || owned.papTier >= MAX_PAP_TIER) return false;
    if (this.money < cost) return false;

    this.audio.unlock();
    this.money -= cost;
    owned.papTier += 1;
    const eff = getEffectiveWeaponStats(owned);
    owned.mag = this.getScaledMagSize(owned);
    owned.reserve = eff.reserveMax;
    this.reloading = false;
    this.reloadTimer = 0;
    this.viewModels.setWeapon(owned.id, owned.papTier);
    this.audio.playPackAPunch();
    this.pushHudSnapshot();
    return true;
  }

  openArmory(): void {
    if (this.phase === "playing") {
      this.phase = "armory";
      this.mouseDownLeft = false;
      this.keys.clear();
      this.scoped = false;
      this.viewModels.setScoped(false);
      this.exitPointerLock();
      this.setMusicState("armory");
      this.pushHudSnapshot();
    }
  }

  closeArmory(): void {
    if (this.phase === "armory") {
      this.phase = "playing";
      this.syncMusicState();
      this.requestPointerLock();
      this.pushHudSnapshot();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.setMuted(muted);
    this.pushHudSnapshot();
  }

  setMusicVolume(v: number): void {
    this.musicVolume = clamp(v, 0, 1);
    this.audio.setMusicVolume(this.musicVolume);
    this.pushHudSnapshot();
  }

  setSfxVolume(v: number): void {
    this.sfxVolume = clamp(v, 0, 1);
    this.audio.setSfxVolume(this.sfxVolume);
    this.pushHudSnapshot();
  }

  setSensitivity(v: number): void {
    this.sensitivity = clamp(v, 0.2, 3.0);
    this.pushHudSnapshot();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible && this.phase === "playing") {
      this.pauseGame();
    }
    if (visible) {
      this.lastFrameMs = performance.now();
    }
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

    this.sceneHandle.dispose();
    this.glbWorld?.dispose();
    this.glbWorld = null;
    this.viewModels.dispose();
    this.effects.dispose();
    this.zombies.dispose();
    this.music.dispose();
    this.audio.dispose();

    // Dispose pooled geometries & materials
    this.orbGeo.dispose();
    this.orbMats.common.dispose();
    this.orbMats.rare.dispose();
    this.orbMats.gold.dispose();
    this.projGeo.dispose();
    this.acidMat.dispose();
    this.droneBoltMat.dispose();
    for (const g of this.droneGeos) g.dispose();
    for (const m of this.droneMats) m.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // =========================================================================
  // Initialization & Reset
  // =========================================================================

  private resetRunState(): void {
    this.zombies.clear();
    this.clearOrbs();
    this.clearProjectiles();

    this.stats = createBasePlayerStats();
    this.activeUpgrades = {};
    this.draftChoices = [];

    this.playerPos = this.glbWorld
      ? { ...this.glbWorld.findPlayerStart() }
      : { ...DUST2_MAP.playerSpawn };
    this.playerVel = { x: 0, y: 0, z: 0 };
    this.playerYaw = DUST2_MAP.playerSpawnYaw;
    this.playerPitch = 0;
    this.currentEyeHeight = PLAYER_EYE_HEIGHT;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.crouching = false;
    this.sprinting = false;
    this.footstepAccum = 0;
    this.screenShake = 0;

    this.hp = this.stats.maxHp;
    this.armor = this.stats.maxArmor;
    this.stamina = 100;
    this.money = 600;
    this.xp = 0;
    this.level = 1;
    this.xpNext = computeXpForLevel(1);
    this.score = 0;
    this.kills = 0;
    this.headshots = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.survivalTimeSec = 0;

    this.weapons = [
      createOwnedWeapon("m4a4", 0),
      createOwnedWeapon("usp", 0),
      createOwnedWeapon("knife", 0),
    ];
    this.activeSlot = 0;
    this.lastSlot = 1;
    this.fireCooldown = 0;
    this.semiFireLock = false;
    this.reloading = false;
    this.reloadTimer = 0;
    this.scoped = false;
    this.recoilAccum = 0;
    this.recoilPitchOffset = 0;
    this.recoilYawOffset = 0;
    this.hitMarker = 0;
    this.hitMarkerHeadshot = false;
    this.damageFlash = 0;
    this.damageDirAngle = 0;
    this.currentFov = BASE_FOV;
    this.camera.fov = BASE_FOV;
    this.camera.updateProjectionMatrix();

    this.viewModels.setWeapon("m4a4", 0);
    this.viewModels.setScoped(false);

    this.shockwaveTimer = 8.0;
    this.droneFireTimer = 1.0;
    this.droneGroup.visible = false;

    this.wave = 1;
    this.waveConfig = computeWaveConfig(1);
    this.zombiesToSpawn = this.waveConfig.totalZombies;
    this.spawnTimer = 0.8;
    this.waveBreakTimer = 0;
    this.inWaveBreak = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.killFeed = [];

    const zone = getMapZoneAt(
      DUST2_MAP,
      this.playerPos.x,
      this.playerPos.y,
      this.playerPos.z,
    );
    this.currentZone = zone ? formatZoneName(zone.id) : "Dust II";
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (
      e.code === "Space" ||
      e.code === "ArrowUp" ||
      e.code === "ArrowDown" ||
      e.code === "ArrowLeft" ||
      e.code === "ArrowRight"
    ) {
      if (this.phase === "playing") e.preventDefault();
    }

    this.keys.add(e.code);

    if (e.repeat) return;

    if (e.code === "KeyM") {
      this.setMuted(!this.muted);
      return;
    }

    if (e.code === "Escape" || e.code === "KeyP") {
      if (this.phase === "playing") {
        this.pauseGame();
      } else if (this.phase === "paused") {
        this.resumeGame();
      } else if (this.phase === "armory") {
        this.closeArmory();
      }
      return;
    }

    if (e.code === "KeyB") {
      if (this.phase === "armory") {
        this.closeArmory();
      } else if (this.phase === "playing" && this.inWaveBreak) {
        this.openArmory();
      }
      return;
    }

    if (this.phase !== "playing") return;

    if (e.code === "Space") {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else if (e.code === "KeyR") {
      this.startReload();
    } else if (e.code === "KeyF") {
      this.viewModels.triggerInspect();
    } else if (e.code === "KeyQ") {
      if (this.lastSlot !== this.activeSlot && this.weapons[this.lastSlot]) {
        this.equipSlot(this.lastSlot, true);
      }
    } else if (e.code === "Digit1") {
      this.equipSlot(0, true);
    } else if (e.code === "Digit2") {
      this.equipSlot(1, true);
    } else if (e.code === "Digit3") {
      this.equipSlot(2, true);
    } else if (e.code === "Digit4") {
      this.equipSlot(3, true);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== "playing" || !this.pointerLocked) return;
    const scopeScale = this.scoped ? 0.36 : 1.0;
    const sens = 0.0022 * this.sensitivity * scopeScale;
    this.playerYaw -= e.movementX * sens;
    this.playerPitch = clamp(this.playerPitch - e.movementY * sens, -1.48, 1.48);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== "playing") return;
    this.audio.unlock();

    if (e.button === 0) {
      if (!this.pointerLocked) {
        this.requestPointerLock();
      }
      this.mouseDownLeft = true;
      this.semiFireLock = false;
    } else if (e.button === 2) {
      const owned = this.getActiveWeapon();
      if (owned && WEAPONS[owned.id].zoomFov) {
        this.scoped = !this.scoped;
        this.viewModels.setScoped(this.scoped);
        this.audio.playWeaponSwitch();
        this.pushHudSnapshot();
      }
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseDownLeft = false;
      this.semiFireLock = false;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.phase !== "playing" || this.weapons.length <= 1) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const next =
      (this.activeSlot + dir + this.weapons.length) % this.weapons.length;
    this.equipSlot(next, true);
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    if (this.phase === "playing") e.preventDefault();
  };

  private readonly onCanvasClick = (): void => {
    if (this.phase === "playing" && !this.pointerLocked) {
      this.audio.unlock();
      this.requestPointerLock();
    }
  };

  private readonly onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    this.pointerLocked = locked;
    if (!locked && this.phase === "playing") {
      this.pauseGame();
    } else {
      this.pushHudSnapshot();
    }
  };

  private bindEvents(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("wheel", this.onWheel, { passive: true });
    this.renderer.domElement.addEventListener("mousedown", this.onMouseDown);
    this.renderer.domElement.addEventListener("click", this.onCanvasClick);
    this.renderer.domElement.addEventListener("contextmenu", this.onContextMenu);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
  }

  private unbindEvents(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("wheel", this.onWheel);
    this.renderer.domElement.removeEventListener("mousedown", this.onMouseDown);
    this.renderer.domElement.removeEventListener("click", this.onCanvasClick);
    this.renderer.domElement.removeEventListener(
      "contextmenu",
      this.onContextMenu,
    );
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
  }

  private requestPointerLock(): void {
    try {
      const el = this.renderer.domElement;
      if (document.pointerLockElement !== el && el.requestPointerLock) {
        const res = el.requestPointerLock() as unknown as Promise<void> | void;
        if (res && typeof res.catch === "function") {
          res.catch(() => {
            // Pointer lock may be declined outside a direct user gesture.
          });
        }
      }
    } catch {
      // Ignore pointer lock errors in restricted sandboxes.
    }
  }

  private exitPointerLock(): void {
    try {
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      // Ignore exit errors.
    }
  }

  // =========================================================================
  // Main Loop
  // =========================================================================

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const frameDt = Math.min(MAX_FRAME_DT, Math.max(0, rawDt));

    if (!this.visible) return;

    // Smooth FPS counter averaged over 0.5s
    this.fpsFrames++;
    this.fpsAccum += frameDt;
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    this.elapsedTime += frameDt;

    // Pulse spawn gate accent strips gently
    const gatePulse = 0.55 + Math.sin(this.elapsedTime * 3.8) * 0.25;
    for (let i = 0; i < this.sceneHandle.spawnGateMaterials.length; i++) {
      this.sceneHandle.spawnGateMaterials[i].opacity = gatePulse;
    }

    if (this.phase === "menu") {
      this.updateMenuCamera(frameDt);
      this.effects.update(frameDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.phase === "playing") {
      this.accumulator += frameDt;
      while (this.accumulator >= FIXED_DT) {
        this.fixedUpdate(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.updateCameraAndViewModel(frameDt);
      this.effects.update(frameDt);
    } else {
      // Keep transient FX settling gently in pause/draft/armory/gameover
      this.effects.update(frameDt * 0.25);
    }

    this.renderer.render(this.scene, this.camera);

    this.hudTimer += frameDt;
    if (this.hudTimer >= HUD_INTERVAL) {
      this.hudTimer = 0;
      this.pushHudSnapshot();
    }
  };

  private updateMenuCamera(dt: number): void {
    this.menuOrbitAngle += dt * 0.14;
    const cx = 18;
    const cz = -14;
    const rx = 30;
    const rz = 28;
    const camX = cx + Math.cos(this.menuOrbitAngle) * rx;
    const camZ = cz + Math.sin(this.menuOrbitAngle) * rz;
    const camY = 16.5 + Math.sin(this.menuOrbitAngle * 2) * 2.2;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(14, 1.5, -18);
    if (this.camera.fov !== 62) {
      this.camera.fov = 62;
      this.camera.updateProjectionMatrix();
    }
    this.sceneHandle.updateSunTarget(14, -18);
  }

  private fixedUpdate(dt: number): void {
    this.survivalTimeSec += dt;

    // Decay transient feedback timers
    if (this.hitMarker > 0) this.hitMarker = Math.max(0, this.hitMarker - dt * 4.5);
    if (this.damageFlash > 0)
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.6);
    if (this.screenShake > 0)
      this.screenShake = Math.max(0, this.screenShake - dt * 6.0);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }
    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= dt;
      if (this.waveBannerTimer <= 0) this.waveBanner = null;
    }

    // Age kill feed
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].age += dt;
      if (this.killFeed[i].age >= KILL_FEED_TTL) {
        this.killFeed.splice(i, 1);
      }
    }

    this.updatePlayerMovement(dt);
    this.updateWeapons(dt);
    this.updateWaves(dt);
    this.zombies.update(dt, this.playerPos, this.zombieCallbacks);
    this.updateAbilities(dt);
    this.updateXpOrbs(dt);
    this.updateProjectiles(dt);
    this.syncMusicState();

    // Update current zone label
    const zone = getMapZoneAt(
      DUST2_MAP,
      this.playerPos.x,
      this.playerPos.y,
      this.playerPos.z,
    );
    if (zone) this.currentZone = formatZoneName(zone.id);
  }

  // =========================================================================
  // Player Movement
  // =========================================================================

  private updatePlayerMovement(dt: number): void {
    const owned = this.getActiveWeapon();
    const wepDef = owned ? WEAPONS[owned.id] : WEAPONS.usp;

    const fwdInput =
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const sideInput =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);

    const wantsCrouch =
      this.keys.has("ControlLeft") ||
      this.keys.has("ControlRight") ||
      this.keys.has("KeyC");
    this.crouching = wantsCrouch;

    const hasMove = fwdInput !== 0 || sideInput !== 0;
    const wantsSprint =
      (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) &&
      !this.crouching &&
      !this.scoped &&
      hasMove &&
      fwdInput >= 0;

    if (wantsSprint && this.stamina > 2) {
      this.sprinting = true;
      this.stamina = Math.max(0, this.stamina - 22 * dt);
    } else {
      this.sprinting = false;
      const regenRate = 18 * (0.8 + this.stats.moveSpeedMult * 0.45);
      this.stamina = Math.min(100, this.stamina + regenRate * dt);
    }

    // Desired speed
    let speed = BASE_MOVE_SPEED * wepDef.moveSpeedMult * this.stats.moveSpeedMult;
    if (this.sprinting) speed *= SPRINT_SPEED_MULT;
    else if (this.crouching) speed *= CROUCH_SPEED_MULT;
    else if (this.scoped) speed *= 0.58;

    // Direction vectors (yaw=0 faces -Z)
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    let wishX = -sinY * fwdInput + cosY * sideInput;
    let wishZ = -cosY * fwdInput - sinY * sideInput;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-4) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    // Crisp CS-style ground accel / friction
    const accel = this.grounded ? 14.0 : 4.2;
    const blend = Math.min(1, accel * dt);
    this.playerVel.x += (wishX * speed - this.playerVel.x) * blend;
    this.playerVel.z += (wishZ * speed - this.playerVel.z) * blend;

    // Coyote time & jump buffer
    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.playerVel.y = JUMP_SPEED;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
    }

    // Gravity
    if (!this.grounded) {
      this.playerVel.y -= GRAVITY * dt;
    }

    const height = this.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
    if (this.glbWorld) {
      this.playerPos.x += this.playerVel.x * dt;
      this.playerPos.z += this.playerVel.z * dt;
      this.glbWorld.resolveHorizontal(this.playerPos, PLAYER_RADIUS, height, 0.7);
      const nextY = this.playerPos.y + this.playerVel.y * dt;
      const gY = this.glbWorld.getGroundHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z, 0.85);
      if (gY !== null && nextY <= gY + 0.08 && this.playerVel.y <= 0.1) {
        this.playerPos.y = gY;
        this.playerVel.y = 0;
        this.grounded = true;
      } else {
        this.playerPos.y = nextY;
        this.grounded = false;
      }
      // Safety rescue if ever dropping below map bounds
      if (this.playerPos.y < this.glbWorld.worldBox.min.y - 6) {
        const rescue = this.glbWorld.findPlayerStart();
        this.playerPos = { x: rescue.x, y: rescue.y, z: rescue.z };
        this.playerVel.y = 0;
      }
    } else {
      const moveRes = moveEntityWithCollision(
        DUST2_MAP,
        this.playerPos,
        this.playerVel,
        PLAYER_RADIUS,
        height,
        dt,
      );
      this.playerPos = moveRes.pos;
      this.grounded = moveRes.grounded;
      if (this.grounded && this.playerVel.y < 0) {
        this.playerVel.y = 0;
      }
    }

    // Smooth eye height lerp
    const targetEye = this.crouching ? PLAYER_CROUCH_EYE : PLAYER_EYE_HEIGHT;
    this.currentEyeHeight += (targetEye - this.currentEyeHeight) * Math.min(1, dt * 14);

    // Footstep SFX
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.grounded && horizSpeed > 1.3) {
      this.footstepAccum += horizSpeed * dt;
      const stepDist = this.sprinting ? 2.15 : 2.55;
      if (this.footstepAccum >= stepDist) {
        this.footstepAccum = 0;
        const zone = getMapZoneAt(
          DUST2_MAP,
          this.playerPos.x,
          this.playerPos.y,
          this.playerPos.z,
        );
        const surface =
          zone && (zone.id === "a_site" || zone.id === "ct_spawn" || zone.id === "catwalk")
            ? "stone"
            : "sand";
        this.audio.playFootstep(surface, this.sprinting);
      }
    }

    // Keep shadow frustum centered on player
    this.sceneHandle.updateSunTarget(this.playerPos.x, this.playerPos.z);
  }

  private updateCameraAndViewModel(dt: number): void {
    // Recoil spring decay
    this.recoilAccum = Math.max(0, this.recoilAccum - dt * 5.2);
    this.recoilPitchOffset *= Math.pow(0.002, dt);
    this.recoilYawOffset *= Math.pow(0.002, dt);

    const shakeMag = this.screenShake * 0.035;
    const shakeX = shakeMag > 0 ? (Math.random() - 0.5) * shakeMag : 0;
    const shakeY = shakeMag > 0 ? (Math.random() - 0.5) * shakeMag : 0;

    this.camera.position.set(
      this.playerPos.x + shakeX,
      this.playerPos.y + this.currentEyeHeight + shakeY,
      this.playerPos.z,
    );
    this.camera.rotation.set(
      clamp(this.playerPitch + this.recoilPitchOffset, -1.5, 1.5),
      this.playerYaw + this.recoilYawOffset,
      0,
    );

    // FOV lerp (AWP scope + subtle sprint kick)
    const owned = this.getActiveWeapon();
    const wepDef = owned ? WEAPONS[owned.id] : WEAPONS.usp;
    const targetFov =
      this.scoped && wepDef.zoomFov
        ? wepDef.zoomFov
        : BASE_FOV + (this.sprinting ? SPRINT_FOV_KICK : 0);
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 14);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    this.viewModels.update(dt, {
      moveSpeed: horizSpeed,
      sprinting: this.sprinting,
      grounded: this.grounded,
      recoilPitch: this.recoilPitchOffset,
      recoilYaw: this.recoilYawOffset,
      papTier: owned?.papTier ?? 0,
    });
  }

  // =========================================================================
  // Weapons & Combat
  // =========================================================================

  private getActiveWeapon(): OwnedWeaponState | undefined {
    return this.weapons[this.activeSlot];
  }

  private getScaledMagSize(owned: OwnedWeaponState): number {
    const eff = getEffectiveWeaponStats(owned);
    return Math.max(1, Math.round(eff.magSize * this.stats.magMult));
  }

  private equipSlot(slot: number, playSound: boolean): void {
    if (slot < 0 || slot >= this.weapons.length) return;
    if (slot === this.activeSlot && playSound) return;

    this.lastSlot = this.activeSlot;
    this.activeSlot = slot;
    this.reloading = false;
    this.reloadTimer = 0;
    this.scoped = false;
    this.semiFireLock = false;
    const owned = this.weapons[slot];
    this.viewModels.setWeapon(owned.id, owned.papTier);
    this.viewModels.setScoped(false);
    if (playSound) this.audio.playWeaponSwitch();
    this.pushHudSnapshot();
  }

  private startReload(): void {
    const owned = this.getActiveWeapon();
    if (!owned || this.reloading) return;
    const base = WEAPONS[owned.id];
    if (base.isMelee) return;
    const maxMag = this.getScaledMagSize(owned);
    if (owned.mag >= maxMag || owned.reserve <= 0) return;

    const eff = getEffectiveWeaponStats(owned);
    this.reloadDuration = Math.max(0.35, eff.reloadSec / this.stats.reloadSpeedMult);
    this.reloadTimer = this.reloadDuration;
    this.reloading = true;
    this.scoped = false;
    this.viewModels.setScoped(false);
    this.viewModels.triggerReload(this.reloadDuration);
    this.audio.playReloadStart();
    this.pushHudSnapshot();
  }

  private updateWeapons(dt: number): void {
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.reloadTimer = 0;
        const owned = this.getActiveWeapon();
        if (owned) {
          const maxMag = this.getScaledMagSize(owned);
          const needed = maxMag - owned.mag;
          const take = Math.min(needed, owned.reserve);
          owned.mag += take;
          owned.reserve -= take;
        }
        this.audio.playReloadFinish();
        this.pushHudSnapshot();
      }
      return;
    }

    if (this.mouseDownLeft && this.fireCooldown <= 0) {
      const owned = this.getActiveWeapon();
      if (!owned) return;
      const base = WEAPONS[owned.id];
      if (!base.automatic && this.semiFireLock) return;
      this.fireWeapon(owned);
    }
  }

  private fireWeapon(owned: OwnedWeaponState): void {
    const eff = getEffectiveWeaponStats(owned);
    if (!eff.isMelee && owned.mag <= 0) {
      this.audio.playEmptyClick();
      this.semiFireLock = true;
      this.fireCooldown = 0.25;
      if (owned.reserve > 0) this.startReload();
      return;
    }

    const rpm = eff.fireRateRpm * this.stats.fireRateMult;
    this.fireCooldown = 60 / Math.max(10, rpm);
    if (!eff.automatic) this.semiFireLock = true;

    if (!eff.isMelee) {
      owned.mag -= 1;
    }

    this.viewModels.triggerFire();
    this.audio.playShot(owned.id, owned.papTier);

    // Camera forward, right, up basis
    this.camera.getWorldDirection(this.tmpDir).normalize();
    this.tmpRight.crossVectors(this.tmpDir, THREE.Object3D.DEFAULT_UP).normalize();
    this.tmpUp.crossVectors(this.tmpRight, this.tmpDir).normalize();

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const spread = computeShotSpread(
      eff,
      horizSpeed,
      this.recoilAccum,
      this.scoped,
      this.stats,
    );

    this.rayOrigin.x = this.camera.position.x;
    this.rayOrigin.y = this.camera.position.y;
    this.rayOrigin.z = this.camera.position.z;

    if (!eff.isMelee) {
      this.viewModels.getMuzzleWorldPos(this.tmpVec3A);
      this.effects.spawnMuzzleFlash(this.tmpVec3A, this.tmpDir);
      if (owned.id !== "awp" || !this.scoped) {
        this.effects.spawnShellCasing(this.tmpVec3A, this.tmpRight, this.tmpUp);
      }
    }

    const maxPierce = eff.pierce + this.stats.extraPierce;
    const alive = this.zombies.getAliveZombies();

    for (let p = 0; p < eff.pellets; p++) {
      // Apply spread cone jitter
      const sx = (Math.random() - 0.5) * 2 * spread;
      const sy = (Math.random() - 0.5) * 2 * spread;
      this.tmpVec3B
        .copy(this.tmpDir)
        .addScaledVector(this.tmpRight, sx)
        .addScaledVector(this.tmpUp, sy)
        .normalize();

      this.rayDir.x = this.tmpVec3B.x;
      this.rayDir.y = this.tmpVec3B.y;
      this.rayDir.z = this.tmpVec3B.z;

      const worldHit = this.glbWorld
        ? this.glbWorld.raycastWorld(this.rayOrigin, this.rayDir, eff.range)
        : raycastWorld(DUST2_MAP, this.rayOrigin, this.rayDir, eff.range);
      const maxDist = worldHit ? worldHit.dist : eff.range;

      // Collect zombie hits closer than world geometry
      this.hitBuffer.length = 0;
      for (let i = 0; i < alive.length; i++) {
        const z = alive[i];
        if (!z.alive) continue;
        const zHit = raycastZombieHit(
          this.rayOrigin,
          this.rayDir,
          maxDist,
          z.pos,
          z.radius,
          z.height,
          z.headY,
          z.headRadius,
        );
        if (zHit) {
          this.hitBuffer.push({
            zombie: z,
            dist: zHit.dist,
            headshot: zHit.headshot,
            point: zHit.point,
          });
        }
      }

      if (this.hitBuffer.length > 1) {
        this.hitBuffer.sort((a, b) => a.dist - b.dist);
      }

      const hitLimit = Math.min(this.hitBuffer.length, 1 + maxPierce);
      let tracerEndX = this.rayOrigin.x + this.rayDir.x * maxDist;
      let tracerEndY = this.rayOrigin.y + this.rayDir.y * maxDist;
      let tracerEndZ = this.rayOrigin.z + this.rayDir.z * maxDist;

      for (let h = 0; h < hitLimit; h++) {
        const hit = this.hitBuffer[h];
        const z = hit.zombie;
        if (!z.alive) continue;

        const shotDmg = computeShotDamage(
          eff.damage,
          eff.headshotMult,
          hit.headshot,
          this.stats,
        );

        this.knockDir.x = this.rayDir.x;
        this.knockDir.y = 0;
        this.knockDir.z = this.rayDir.z;

        const res = this.zombies.damageZombie(
          z.id,
          shotDmg,
          this.knockDir,
          hit.headshot,
        );

        // Hit feedback
        this.hitMarker = 1.0;
        this.hitMarkerHeadshot = hit.headshot;
        this.audio.playHitMarker(hit.headshot);

        this.tmpVec3C.set(hit.point.x, hit.point.y, hit.point.z);
        this.tmpVec3B.set(-this.rayDir.x, -this.rayDir.y, -this.rayDir.z);
        this.effects.spawnImpact(this.tmpVec3C, this.tmpVec3B, true, hit.headshot);
        if (eff.pellets <= 1 || p === 0 || hit.headshot) {
          this.effects.spawnFloatingText(
            this.tmpVec3C,
            hit.headshot ? `HEADSHOT ${shotDmg}` : `${shotDmg}`,
            hit.headshot ? "#facc15" : "#ffffff",
          );
        }

        // Incendiary upgrade
        if (this.stats.incendiaryLevel > 0 && z.alive) {
          this.zombies.applyBurn(
            z.id,
            8 + this.stats.incendiaryLevel * 8,
            2.5 + this.stats.incendiaryLevel * 0.8,
          );
        }

        // Chain Lightning upgrade (jumps to nearest 2 zombies)
        if (this.stats.chainArcLevel > 0 && !eff.isMelee) {
          this.triggerChainArc(z, hit.point, shotDmg);
        }

        // Explosive Crits upgrade on headshot
        if (this.stats.explosiveCritsLevel > 0 && hit.headshot) {
          this.triggerExplosiveCrit(z.id, hit.point, shotDmg);
        }

        if (res.killed && res.zombie) {
          this.handleZombieKilled(res.zombie, owned.id, hit.headshot, true);
        }

        if (h === hitLimit - 1 && hitLimit < maxPierce + 1) {
          tracerEndX = hit.point.x;
          tracerEndY = hit.point.y;
          tracerEndZ = hit.point.z;
        }
      }

      // World impact spark & decal if ray reached wall
      if (worldHit && this.hitBuffer.length <= maxPierce) {
        this.tmpVec3C.set(worldHit.point.x, worldHit.point.y, worldHit.point.z);
        this.tmpVec3B.set(
          worldHit.normal.x,
          worldHit.normal.y,
          worldHit.normal.z,
        );
        if (!eff.isMelee) {
          this.effects.spawnImpact(this.tmpVec3C, this.tmpVec3B, false, false);
          this.effects.spawnBulletDecal(this.tmpVec3C, this.tmpVec3B);
        }
      }

      // Tracer
      if (!eff.isMelee) {
        this.tmpVec3B.set(tracerEndX, tracerEndY, tracerEndZ);
        const tracerColor =
          owned.papTier >= 2
            ? 0xff2ec4
            : owned.papTier === 1
              ? 0x00e5ff
              : 0xffe49e;
        this.effects.spawnTracer(
          this.tmpVec3A,
          this.tmpVec3B,
          tracerColor,
          owned.id === "awp" ? 0.036 : 0.02,
        );
      }
    }

    // Apply recoil kick
    if (!eff.isMelee) {
      const recoilScale = Math.max(0.25, this.stats.spreadMult);
      this.recoilAccum = Math.min(8, this.recoilAccum + 1.0);
      this.recoilPitchOffset += eff.recoilPitch * recoilScale;
      this.recoilYawOffset += (Math.random() - 0.5) * 2 * eff.recoilYaw * recoilScale;
      this.screenShake = Math.min(1, this.screenShake + (owned.id === "awp" ? 0.5 : 0.14));

      // Auto-reload when magazine hits 0
      if (owned.mag === 0 && owned.reserve > 0) {
        this.startReload();
      }
    }

    this.pushHudSnapshot();
  }

  private triggerExplosiveCrit(
    sourceId: number,
    center: Vec3,
    baseShotDamage: number,
  ): void {
    const lvl = this.stats.explosiveCritsLevel;
    const radius = 2.8 + lvl * 0.9;
    const dmg = Math.round(baseShotDamage * (0.4 + lvl * 0.15));
    const radiusSq = radius * radius;

    this.tmpVec3C.set(center.x, center.y, center.z);
    this.effects.spawnExplosion(this.tmpVec3C, radius, 0xff5a1f);
    this.audio.playExplosion();

    const alive = this.zombies.getAliveZombies();
    for (let i = 0; i < alive.length; i++) {
      const other = alive[i];
      if (!other.alive || other.id === sourceId) continue;
      const dx = other.pos.x - center.x;
      const dz = other.pos.z - center.z;
      if (dx * dx + dz * dz <= radiusSq) {
        this.knockDir.x = dx;
        this.knockDir.y = 0;
        this.knockDir.z = dz;
        const res = this.zombies.damageZombie(other.id, dmg, this.knockDir, false);
        if (res.killed && res.zombie) {
          this.handleZombieKilled(res.zombie, "explosion", false, false);
        }
      }
    }
  }

  private triggerChainArc(
    source: ZombieState,
    origin: Vec3,
    baseShotDamage: number,
  ): void {
    const lvl = this.stats.chainArcLevel;
    const maxRangeSq = 8.5 * 8.5;
    const arcDmg = Math.round(baseShotDamage * (0.35 + lvl * 0.12));
    const alive = this.zombies.getAliveZombies();

    let first: ZombieState | null = null;
    let firstDistSq = maxRangeSq;
    let second: ZombieState | null = null;
    let secondDistSq = maxRangeSq;

    for (let i = 0; i < alive.length; i++) {
      const other = alive[i];
      if (!other.alive || other.id === source.id) continue;
      const dx = other.pos.x - source.pos.x;
      const dz = other.pos.z - source.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < firstDistSq) {
        second = first;
        secondDistSq = firstDistSq;
        first = other;
        firstDistSq = dSq;
      } else if (dSq < secondDistSq) {
        second = other;
        secondDistSq = dSq;
      }
    }

    const targets = [first, second];
    let firedAny = false;
    this.tmpVec3B.set(origin.x, origin.y, origin.z);

    for (let i = 0; i < targets.length; i++) {
      const tgt = targets[i];
      if (!tgt || !tgt.alive) continue;
      firedAny = true;
      this.tmpVec3C.set(tgt.pos.x, tgt.pos.y + 1.15, tgt.pos.z);
      this.effects.spawnLightningArc(this.tmpVec3B, this.tmpVec3C);
      const res = this.zombies.damageZombie(tgt.id, arcDmg, undefined, false);
      if (res.killed && res.zombie) {
        this.handleZombieKilled(res.zombie, "ability", false, false);
      }
    }

    if (firedAny) this.audio.playChainArc();
  }

  private handleZombieKilled(
    zombie: ZombieState,
    weapon: KillFeedEntry["weapon"],
    headshot: boolean,
    grantWeaponCash: boolean,
  ): void {
    const def = ZOMBIE_ARCHETYPES[zombie.archetype];
    this.kills += 1;
    if (headshot) this.headshots += 1;

    this.combo += 1;
    this.comboTimer = COMBO_TIMEOUT_SEC;
    const comboMult = getComboMultiplier(this.combo);

    const wepCash =
      grantWeaponCash && weapon !== "ability" && weapon !== "explosion"
        ? WEAPONS[weapon].cashPerKill
        : 0;
    const cashGain = Math.round(
      (def.cashValue + wepCash * 0.45) * this.stats.economyMult * (headshot ? 1.3 : 1),
    );
    this.money += cashGain;
    this.score += Math.round(
      def.scoreValue * comboMult * (headshot ? 1.5 : 1),
    );

    // Vampiric upgrade heals on kill
    if (this.stats.vampiricHeal > 0) {
      this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.vampiricHeal);
    }

    this.audio.playZombieDeath();

    // Spawn XP orb
    const tier: XpOrbState["tier"] =
      zombie.archetype === "brute"
        ? "gold"
        : zombie.archetype === "spitter" || zombie.archetype === "bomber"
          ? "rare"
          : "common";
    const xpVal = Math.round(def.xpValue * this.stats.economyMult);
    this.spawnXpOrb(zombie.pos, xpVal, tier);

    // Kill feed entry
    this.killFeed.unshift({
      id: this.nextFeedId++,
      text: `${def.name}${headshot ? " [HS]" : ""} +$${cashGain}`,
      weapon,
      headshot,
      age: 0,
    });
    if (this.killFeed.length > MAX_KILL_FEED) {
      this.killFeed.length = MAX_KILL_FEED;
    }
  }

  private handlePlayerHit(damage: number, fromPos: Vec3): void {
    if (this.phase !== "playing") return;
    const res = applyPlayerDamage(this.hp, this.armor, damage);
    this.hp = res.hp;
    this.armor = res.armor;
    this.damageFlash = 1.0;
    this.screenShake = Math.min(1, this.screenShake + 0.45);

    // Relative directional angle for HUD hit indicator
    const ax = fromPos.x - this.playerPos.x;
    const az = fromPos.z - this.playerPos.z;
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const fwdDot = ax * -sinY + az * -cosY;
    const rightDot = ax * cosY + az * -sinY;
    this.damageDirAngle = Math.atan2(rightDot, fwdDot);

    this.audio.playPlayerHurt();

    if (this.hp <= 0) {
      this.phase = "gameover";
      this.mouseDownLeft = false;
      this.keys.clear();
      this.scoped = false;
      this.viewModels.setScoped(false);
      this.exitPointerLock();
      this.setMusicState("gameover");
      this.pushHudSnapshot();
    }
  }

  private handleBomberExplosion(pos: Vec3, radius: number, damage: number): void {
    this.tmpVec3C.set(pos.x, pos.y + 0.9, pos.z);
    this.effects.spawnExplosion(this.tmpVec3C, radius, 0xff7a1a);
    this.audio.playExplosion();

    // Damage player if inside radius
    const pdx = this.playerPos.x - pos.x;
    const pdz = this.playerPos.z - pos.z;
    const pDist = Math.hypot(pdx, pdz);
    if (pDist < radius) {
      const falloff = 1 - pDist / radius;
      this.handlePlayerHit(Math.round(damage * (0.4 + 0.6 * falloff)), pos);
    }

    // Friendly fire onto nearby zombies
    const alive = this.zombies.getAliveZombies();
    const radiusSq = radius * radius;
    for (let i = 0; i < alive.length; i++) {
      const z = alive[i];
      if (!z.alive) continue;
      const dx = z.pos.x - pos.x;
      const dz = z.pos.z - pos.z;
      if (dx * dx + dz * dz <= radiusSq) {
        this.knockDir.x = dx;
        this.knockDir.y = 0;
        this.knockDir.z = dz;
        const res = this.zombies.damageZombie(
          z.id,
          Math.round(damage * 2.1),
          this.knockDir,
          false,
        );
        if (res.killed && res.zombie) {
          this.handleZombieKilled(res.zombie, "explosion", false, false);
        }
      }
    }
  }

  // =========================================================================
  // Roguelike Abilities (Shockwave Nova & Tactical Drone)
  // =========================================================================

  private updateAbilities(dt: number): void {
    // 1. Shockwave Nova
    if (this.stats.shockwaveLevel > 0) {
      this.shockwaveTimer -= dt;
      if (this.shockwaveTimer <= 0) {
        const lvl = this.stats.shockwaveLevel;
        this.shockwaveTimer = Math.max(5, 11 - lvl * 2);
        const radius = 7.5 + lvl * 1.5;
        const dmg = 35 + lvl * 28;
        const radiusSq = radius * radius;

        this.tmpVec3C.set(
          this.playerPos.x,
          this.playerPos.y + 0.5,
          this.playerPos.z,
        );
        this.effects.spawnExplosion(this.tmpVec3C, radius, 0xc084fc);
        this.audio.playShockwave();

        const alive = this.zombies.getAliveZombies();
        for (let i = 0; i < alive.length; i++) {
          const z = alive[i];
          if (!z.alive) continue;
          const dx = z.pos.x - this.playerPos.x;
          const dz = z.pos.z - this.playerPos.z;
          const dSq = dx * dx + dz * dz;
          if (dSq <= radiusSq) {
            this.knockDir.x = dx;
            this.knockDir.y = 0;
            this.knockDir.z = dz;
            this.zombies.applyKnockback(z.id, this.knockDir, 10.5);
            const res = this.zombies.damageZombie(z.id, dmg, this.knockDir, false);
            if (res.killed && res.zombie) {
              this.handleZombieKilled(res.zombie, "ability", false, false);
            }
          }
        }
      }
    }

    // 2. Tactical Auto Drone
    if (this.stats.droneLevel > 0) {
      this.droneGroup.visible = true;
      this.droneAngle += dt * 1.4;
      const sinY = Math.sin(this.playerYaw);
      const cosY = Math.cos(this.playerYaw);
      const hoverX =
        this.playerPos.x + cosY * 0.85 - sinY * 0.25 + Math.cos(this.droneAngle) * 0.14;
      const hoverZ =
        this.playerPos.z - sinY * 0.85 - cosY * 0.25 + Math.sin(this.droneAngle) * 0.14;
      const hoverY =
        this.playerPos.y +
        this.currentEyeHeight +
        0.38 +
        Math.sin(this.elapsedTime * 3.5) * 0.08;

      this.droneGroup.position.set(hoverX, hoverY, hoverZ);
      this.droneGroup.rotation.y = this.playerYaw;
      this.droneWorldPos.x = hoverX;
      this.droneWorldPos.y = hoverY;
      this.droneWorldPos.z = hoverZ;

      this.droneFireTimer -= dt;
      if (this.droneFireTimer <= 0) {
        const lvl = this.stats.droneLevel;
        const alive = this.zombies.getAliveZombies();
        let best: ZombieState | null = null;
        let bestDistSq = 24 * 24;

        for (let i = 0; i < alive.length; i++) {
          const z = alive[i];
          if (!z.alive) continue;
          const dx = z.pos.x - hoverX;
          const dz = z.pos.z - hoverZ;
          const dSq = dx * dx + dz * dz;
          if (dSq >= bestDistSq) continue;
          this.losTarget.x = z.pos.x;
          this.losTarget.y = z.pos.y + z.headY;
          this.losTarget.z = z.pos.z;
          const visible = this.glbWorld
            ? this.glbWorld.hasLineOfSight(this.droneWorldPos, this.losTarget)
            : hasLineOfSight(DUST2_MAP, this.droneWorldPos, this.losTarget);
          if (visible) {
            best = z;
            bestDistSq = dSq;
          }
        }

        if (best) {
          this.droneFireTimer = Math.max(0.45, 1.35 - lvl * 0.25);
          this.droneGroup.lookAt(best.pos.x, best.pos.y + 1.2, best.pos.z);
          this.spawnDroneBolt(best, 22 + lvl * 14);
        } else {
          this.droneFireTimer = 0.2;
        }
      }
    }
  }

  // =========================================================================
  // XP Orbs & Projectiles
  // =========================================================================

  private spawnXpOrb(
    pos: Vec3,
    value: number,
    tier: XpOrbState["tier"],
  ): void {
    let slot: OrbMeshSlot | undefined;
    for (let i = 0; i < this.orbPool.length; i++) {
      if (!this.orbPool[i].active) {
        slot = this.orbPool[i];
        break;
      }
    }
    if (!slot) slot = this.orbPool[0];

    slot.active = true;
    slot.orb.id = this.nextOrbId++;
    slot.orb.pos.x = pos.x + (Math.random() - 0.5) * 0.5;
    slot.orb.pos.y = pos.y + 0.55;
    slot.orb.pos.z = pos.z + (Math.random() - 0.5) * 0.5;
    slot.orb.value = value;
    slot.orb.age = 0;
    slot.orb.magnetized = false;
    slot.orb.tier = tier;

    slot.mesh.material = this.orbMats[tier];
    slot.mesh.position.set(slot.orb.pos.x, slot.orb.pos.y, slot.orb.pos.z);
    slot.mesh.scale.setScalar(tier === "gold" ? 1.35 : tier === "rare" ? 1.15 : 0.9);
    slot.mesh.visible = true;
  }

  private updateXpOrbs(dt: number): void {
    const magnetSq = this.stats.magnetRadius * this.stats.magnetRadius;
    const pickupSq = 1.25 * 1.25;

    for (let i = 0; i < this.orbPool.length; i++) {
      const slot = this.orbPool[i];
      if (!slot.active) continue;
      const orb = slot.orb;
      orb.age += dt;
      if (orb.age > 35) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }

      const dx = this.playerPos.x - orb.pos.x;
      const dy = this.playerPos.y + 1.0 - orb.pos.y;
      const dz = this.playerPos.z - orb.pos.z;
      const dSq = dx * dx + dy * dy + dz * dz;

      if (dSq <= magnetSq) orb.magnetized = true;

      if (orb.magnetized && dSq > 1e-4) {
        const dist = Math.sqrt(dSq);
        const pull = 12 + Math.min(18, orb.age * 2.5);
        orb.pos.x += (dx / dist) * pull * dt;
        orb.pos.y += (dy / dist) * pull * dt;
        orb.pos.z += (dz / dist) * pull * dt;
      } else {
        orb.pos.y += Math.sin(this.elapsedTime * 4 + orb.id) * 0.25 * dt;
      }

      if (dSq <= pickupSq) {
        slot.active = false;
        slot.mesh.visible = false;
        this.xp += orb.value;
        this.audio.playXpPickup(
          orb.tier === "gold" ? 1.45 : orb.tier === "rare" ? 1.2 : 1.0,
        );
        if (this.xp >= this.xpNext && this.phase === "playing") {
          this.triggerLevelUp();
        }
        continue;
      }

      slot.mesh.position.set(orb.pos.x, orb.pos.y, orb.pos.z);
      slot.mesh.rotation.y += dt * 3.0;
    }
  }

  private triggerLevelUp(): void {
    this.xp -= this.xpNext;
    this.level += 1;
    this.xpNext = computeXpForLevel(this.level);

    const choices = rollUpgradeChoices(this.activeUpgrades, 3);
    this.audio.playLevelUp();

    if (choices.length > 0) {
      this.draftChoices = choices;
      this.phase = "draft";
      this.mouseDownLeft = false;
      this.keys.clear();
      this.scoped = false;
      this.viewModels.setScoped(false);
      this.exitPointerLock();
      this.pushHudSnapshot();
    } else {
      // All upgrades maxed — grant cash bonus instead
      this.money += 500;
      this.showWaveBanner("MAX LEVEL +$500", 2.0);
    }
  }

  private spawnAcidProjectile(from: Vec3, target: Vec3, damage: number): void {
    let slot: ProjMeshSlot | undefined;
    for (let i = 0; i < this.projPool.length; i++) {
      if (!this.projPool[i].active) {
        slot = this.projPool[i];
        break;
      }
    }
    if (!slot) slot = this.projPool[0];

    const dx = target.x - from.x;
    const dy = target.y - from.y;
    const dz = target.z - from.z;
    const len = Math.max(0.01, Math.hypot(dx, dy, dz));
    const speed = 15.5;

    slot.active = true;
    slot.proj.id = this.nextProjId++;
    slot.proj.kind = "acid";
    slot.proj.pos.x = from.x;
    slot.proj.pos.y = from.y;
    slot.proj.pos.z = from.z;
    slot.proj.vel.x = (dx / len) * speed;
    slot.proj.vel.y = (dy / len) * speed + 1.2;
    slot.proj.vel.z = (dz / len) * speed;
    slot.proj.damage = damage;
    slot.proj.radius = 0.28;
    slot.proj.age = 0;
    slot.proj.maxAge = 3.2;

    slot.mesh.material = this.acidMat;
    slot.mesh.scale.setScalar(1.0);
    slot.mesh.position.set(from.x, from.y, from.z);
    slot.mesh.visible = true;
  }

  private spawnDroneBolt(target: ZombieState, damage: number): void {
    let slot: ProjMeshSlot | undefined;
    for (let i = 0; i < this.projPool.length; i++) {
      if (!this.projPool[i].active) {
        slot = this.projPool[i];
        break;
      }
    }
    if (!slot) slot = this.projPool[0];

    const tx = target.pos.x;
    const ty = target.pos.y + 1.15;
    const tz = target.pos.z;
    const dx = tx - this.droneWorldPos.x;
    const dy = ty - this.droneWorldPos.y;
    const dz = tz - this.droneWorldPos.z;
    const len = Math.max(0.01, Math.hypot(dx, dy, dz));
    const speed = 28.0;

    slot.active = true;
    slot.proj.id = this.nextProjId++;
    slot.proj.kind = "drone_bolt";
    slot.proj.pos.x = this.droneWorldPos.x;
    slot.proj.pos.y = this.droneWorldPos.y;
    slot.proj.pos.z = this.droneWorldPos.z;
    slot.proj.vel.x = (dx / len) * speed;
    slot.proj.vel.y = (dy / len) * speed;
    slot.proj.vel.z = (dz / len) * speed;
    slot.proj.damage = damage;
    slot.proj.radius = 0.22;
    slot.proj.age = 0;
    slot.proj.maxAge = 1.6;

    slot.mesh.material = this.droneBoltMat;
    slot.mesh.scale.setScalar(0.75);
    slot.mesh.position.set(
      this.droneWorldPos.x,
      this.droneWorldPos.y,
      this.droneWorldPos.z,
    );
    slot.mesh.visible = true;
  }

  private updateProjectiles(dt: number): void {
    const alive = this.zombies.getAliveZombies();

    for (let i = 0; i < this.projPool.length; i++) {
      const slot = this.projPool[i];
      if (!slot.active) continue;
      const p = slot.proj;
      p.age += dt;
      if (p.age >= p.maxAge) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }

      if (p.kind === "acid") {
        p.vel.y -= 5.2 * dt;
      }

      const nextX = p.pos.x + p.vel.x * dt;
      const nextY = p.pos.y + p.vel.y * dt;
      const nextZ = p.pos.z + p.vel.z * dt;

      // Ground collision
      const gY = this.glbWorld
        ? this.glbWorld.getGroundHeightAt(nextX, p.pos.y, nextZ, 0.25)
        : getGroundHeightAt(DUST2_MAP, nextX, p.pos.y, nextZ, 0.1);
      if (gY !== null && nextY <= gY) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }

      // World wall check
      const segLen = Math.hypot(nextX - p.pos.x, nextY - p.pos.y, nextZ - p.pos.z);
      if (segLen > 1e-4) {
        this.rayDir.x = (nextX - p.pos.x) / segLen;
        this.rayDir.y = (nextY - p.pos.y) / segLen;
        this.rayDir.z = (nextZ - p.pos.z) / segLen;
        const hitWall = this.glbWorld
          ? this.glbWorld.raycastWorld(p.pos, this.rayDir, segLen)
          : raycastWorld(DUST2_MAP, p.pos, this.rayDir, segLen);
        if (hitWall) {
          slot.active = false;
          slot.mesh.visible = false;
          continue;
        }
      }

      p.pos.x = nextX;
      p.pos.y = nextY;
      p.pos.z = nextZ;
      slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);

      if (p.kind === "acid") {
        const dx = p.pos.x - this.playerPos.x;
        const dy = p.pos.y - (this.playerPos.y + 1.05);
        const dz = p.pos.z - this.playerPos.z;
        if (dx * dx + dz * dz < 0.72 * 0.72 && Math.abs(dy) < 1.0) {
          slot.active = false;
          slot.mesh.visible = false;
          this.handlePlayerHit(p.damage, p.pos);
        }
      } else {
        for (let zIdx = 0; zIdx < alive.length; zIdx++) {
          const z = alive[zIdx];
          if (!z.alive) continue;
          const dx = p.pos.x - z.pos.x;
          const dz = p.pos.z - z.pos.z;
          const r = z.radius + p.radius;
          if (dx * dx + dz * dz <= r * r && p.pos.y >= z.pos.y && p.pos.y <= z.pos.y + z.height) {
            slot.active = false;
            slot.mesh.visible = false;
            const res = this.zombies.damageZombie(z.id, p.damage, undefined, false);
            if (res.killed && res.zombie) {
              this.handleZombieKilled(res.zombie, "ability", false, false);
            }
            break;
          }
        }
      }
    }
  }

  private clearOrbs(): void {
    for (let i = 0; i < this.orbPool.length; i++) {
      this.orbPool[i].active = false;
      this.orbPool[i].mesh.visible = false;
    }
  }

  private clearProjectiles(): void {
    for (let i = 0; i < this.projPool.length; i++) {
      this.projPool[i].active = false;
      this.projPool[i].mesh.visible = false;
    }
  }

  // =========================================================================
  // Wave Progression & Music
  // =========================================================================

  private updateWaves(dt: number): void {
    if (this.inWaveBreak) {
      this.waveBreakTimer -= dt;
      if (this.waveBreakTimer <= 0) {
        this.inWaveBreak = false;
        this.waveBreakTimer = 0;
        this.wave += 1;
        this.waveConfig = computeWaveConfig(this.wave);
        this.zombiesToSpawn = this.waveConfig.totalZombies;
        this.spawnTimer = 0.6;
        this.audio.playWaveStart(this.wave);
        this.showWaveBanner(`WAVE ${this.wave}`, 2.6);
        this.pushHudSnapshot();
      }
      return;
    }

    const aliveCount = this.zombies.getAliveZombies().length;

    if (this.zombiesToSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && aliveCount < this.waveConfig.maxConcurrent) {
        this.spawnTimer = this.waveConfig.spawnIntervalSec;
        const gate = this.pickSpawnGate();
        const arch = pickZombieArchetype(this.waveConfig);
        this.zombies.spawn(arch, gate, this.waveConfig);
        this.zombiesToSpawn -= 1;
      }
    } else if (aliveCount === 0) {
      // Wave cleared!
      const bonus = Math.round(
        this.waveConfig.clearCashBonus * this.stats.economyMult,
      );
      this.money += bonus;
      this.inWaveBreak = true;
      this.waveBreakTimer = WAVE_BREAK_SEC;
      this.audio.playWaveClear();
      this.showWaveBanner(
        `WAVE ${this.wave} CLEARED  +$${bonus}  •  [B] ARMORY`,
        4.5,
      );
      this.pushHudSnapshot();
    }
  }

  private pickSpawnGate(): SpawnGate {
    // On the real de_dust2.glb map, spawn zombies nearby around the player so they come straight to you!
    if (this.glbWorld) {
      const pt = this.glbWorld.findSafeSpawnPoint(
        this.playerPos.x,
        this.playerPos.z,
        11,
        23,
        this.playerPos.y,
      );
      if (pt) {
        return {
          id: "dynamic_glb",
          pos: pt,
          zone: "mid",
          navNodeId: 0,
          facingYaw: Math.atan2(this.playerPos.x - pt.x, this.playerPos.z - pt.z),
        };
      }
    }
    const gates = DUST2_MAP.spawnGates;
    const candidates: SpawnGate[] = [];
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      const dx = g.pos.x - this.playerPos.x;
      const dz = g.pos.z - this.playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= 11 * 11 && dSq <= 32 * 32) candidates.push(g);
    }
    const pool = candidates.length > 0 ? candidates : gates;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private showWaveBanner(text: string, duration = 2.6): void {
    this.waveBanner = text;
    this.waveBannerTimer = duration;
  }

  private syncMusicState(): void {
    if (this.phase === "menu") {
      this.setMusicState("menu");
    } else if (this.phase === "gameover") {
      this.setMusicState("gameover");
    } else if (this.phase === "armory" || this.inWaveBreak) {
      this.setMusicState("armory");
    } else {
      const aliveCount = this.zombies.getAliveZombies().length;
      const intense = this.wave >= 5 || aliveCount >= 14 || this.hp < 35;
      this.setMusicState(intense ? "intense" : "combat");
    }
  }

  private setMusicState(state: MusicState): void {
    if (this.currentMusicState === state) return;
    this.currentMusicState = state;
    this.music.setState(state);
  }

  // =========================================================================
  // HUD Snapshot
  // =========================================================================

  private pushHudSnapshot(): void {
    const alive = this.zombies.getAliveZombies();
    this.radarBlips.length = 0;
    for (let i = 0; i < alive.length; i++) {
      this.radarBlips.push({
        x: alive[i].pos.x,
        z: alive[i].pos.z,
        archetype: alive[i].archetype,
      });
    }

    const owned = this.getActiveWeapon();
    const wepDef = owned ? WEAPONS[owned.id] : WEAPONS.usp;
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const crosshairSpread = computeShotSpread(
      wepDef,
      horizSpeed,
      this.recoilAccum,
      this.scoped,
      this.stats,
    );

    const reloadProgress =
      this.reloading && this.reloadDuration > 0
        ? clamp(1 - this.reloadTimer / this.reloadDuration, 0, 1)
        : 0;

    this.onHudUpdate({
      phase: this.phase,
      pointerLocked: this.pointerLocked,
      hp: Math.round(this.hp),
      maxHp: this.stats.maxHp,
      armor: Math.round(this.armor),
      maxArmor: this.stats.maxArmor,
      stamina: clamp(this.stamina / 100, 0, 1),
      money: this.money,
      xp: this.xp,
      xpNext: this.xpNext,
      level: this.level,
      wave: this.wave,
      waveBreakTimer: this.inWaveBreak ? Math.max(0, this.waveBreakTimer) : 0,
      zombiesRemaining: this.zombiesToSpawn + alive.length,
      zombiesAlive: alive.length,
      score: this.score,
      kills: this.kills,
      headshots: this.headshots,
      combo: this.combo,
      comboTimer: this.comboTimer,
      currentZone: this.currentZone,
      activeSlot: this.activeSlot,
      weapons: this.weapons.map((w) => ({ ...w })),
      reloading: this.reloading,
      reloadProgress,
      scoped: this.scoped,
      crosshairSpread,
      hitMarker: this.hitMarker,
      hitMarkerHeadshot: this.hitMarkerHeadshot,
      damageFlash: this.damageFlash,
      damageDirAngle: this.damageDirAngle,
      waveBanner: this.waveBanner,
      activeUpgrades: { ...this.activeUpgrades },
      draftChoices: this.draftChoices,
      killFeed: this.killFeed.map((k) => ({ ...k })),
      fps: this.fps,
      muted: this.muted,
      musicVolume: this.musicVolume,
      sfxVolume: this.sfxVolume,
      sensitivity: this.sensitivity,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerYaw: this.playerYaw,
      radarBlips: this.radarBlips.slice(),
      survivalTimeSec: this.survivalTimeSec,
    });
  }
}
