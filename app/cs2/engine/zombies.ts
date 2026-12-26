// Zombies & Horde AI Director for Constant-Strike 2.
// Manages CS-style insurgent terrorist zombies with shared geometries,
// pooled rigs, staggered A* navigation, local separation, and archetype behaviors.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { GlbWorldHandle } from "./glb-world.ts";
import {
  getGroundHeightAt,
  resolveHorizontalCollision,
} from "./collision.ts";
import {
  findNearestNavNode,
  findPath,
  hasLineOfSight,
} from "./pathfinding.ts";
import { ZOMBIE_ARCHETYPES } from "./simulation.ts";
import type {
  Dust2MapData,
  NavNode,
  SpawnGate,
  Vec3,
  WaveConfig,
  ZombieArchetype,
  ZombieState,
} from "./types.ts";

export interface ZombieUpdateCallbacks {
  onPlayerHit(damage: number, fromPos: Vec3): void;
  onSpit(from: Vec3, target: Vec3, damage: number): void;
  onBomberExplode(pos: Vec3, radius: number, damage: number): void;
  onBomberBeep(): void;
  onBurnKill(zombie: ZombieState): void;
}

interface ZombieRig {
  archetype: ZombieArchetype;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  // Per-rig materials for independent hit-flash, burn tint, and death fade
  vestMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  clothMat: THREE.MeshStandardMaterial;
  // Optional archetype accent materials
  bioTankMat?: THREE.MeshStandardMaterial;
  bombLedMat?: THREE.MeshBasicMaterial;
  // Cached base colors for zero-allocation blending
  baseVestColor: THREE.Color;
  baseSkinColor: THREE.Color;
  baseClothColor: THREE.Color;
  baseEyeColor: THREE.Color;
  // Track state for fast dirty-checking
  lastAlpha: number;
  lastFlashActive: boolean;
  lastBurnActive: boolean;
  glbAttached?: boolean;
  glbRoot?: THREE.Object3D;
  glbBones?: {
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
  };
}

interface ZombieEntry {
  state: ZombieState;
  rig: ZombieRig;
  lungeTimer: number;
  deathTiltDir: number;
  bomberArmed: boolean;
  bomberBeepTimer: number;
  stuckTimer: number;
  flankSign: number;
  flankTimer: number;
  lastProgressX: number;
  lastProgressZ: number;
}

const DYING_DURATION = 1.05;
const MAX_PATH_REFRESHES_PER_FRAME = 4;
const DIRECT_CHASE_DIST = 28;
const DIRECT_CHASE_DIST_SQ = DIRECT_CHASE_DIST * DIRECT_CHASE_DIST;
const MAX_STRAY_DIST_SQ = 36 * 36;
const SPITTER_MIN_DIST = 13.5;
const SPITTER_MAX_DIST = 18.0;
const SPITTER_BACKOFF_DIST = 8.5;
const SPITTER_COOLDOWN = 2.85;
const BOMBER_ARM_DIST = 4.2;
const BOMBER_FUSE_SEC = 1.45;
const BOMBER_EXPLODE_RADIUS = 5.2;

const COLOR_WHITE = new THREE.Color(0xffffff);
const COLOR_FLASH_EMISSIVE = new THREE.Color(0xff4a3a);
const COLOR_BURN_EMISSIVE = new THREE.Color(0xff6b1a);
const COLOR_BURN_TINT = new THREE.Color(0xff8c2b);
const COLOR_BOMB_OFF = new THREE.Color(0x4a0d0d);
const COLOR_BOMB_ON = new THREE.Color(0xff2222);
const COLOR_DARK_ZERO = new THREE.Color(0x000000);

interface SharedAssets {
  // Geometries
  torsoGeo: THREE.BoxGeometry;
  vestGeo: THREE.BoxGeometry;
  pouchGeo: THREE.BoxGeometry;
  shoulderGeo: THREE.BoxGeometry;
  headGeo: THREE.BoxGeometry;
  shemaghGeo: THREE.BoxGeometry;
  shemaghWrapGeo: THREE.CylinderGeometry;
  eyeGeo: THREE.BoxGeometry;
  upperArmGeo: THREE.BoxGeometry;
  handGeo: THREE.BoxGeometry;
  legGeo: THREE.BoxGeometry;
  bootGeo: THREE.BoxGeometry;
  beltGeo: THREE.BoxGeometry;
  helmetDomeGeo: THREE.SphereGeometry;
  helmetRimGeo: THREE.CylinderGeometry;
  bioTankGeo: THREE.CylinderGeometry;
  bioCapGeo: THREE.SphereGeometry;
  c4BrickGeo: THREE.BoxGeometry;
  c4LedGeo: THREE.BoxGeometry;
  // Shared static materials
  pantsMat: THREE.MeshStandardMaterial;
  bootsMat: THREE.MeshStandardMaterial;
  beltMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshStandardMaterial;
  c4Mat: THREE.MeshStandardMaterial;
  tankFrameMat: THREE.MeshStandardMaterial;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

function createSharedAssets(): SharedAssets {
  const torsoGeo = new THREE.BoxGeometry(0.46, 0.54, 0.26);
  const vestGeo = new THREE.BoxGeometry(0.5, 0.44, 0.3);
  const pouchGeo = new THREE.BoxGeometry(0.11, 0.14, 0.08);
  const shoulderGeo = new THREE.BoxGeometry(0.16, 0.12, 0.24);
  const headGeo = new THREE.BoxGeometry(0.28, 0.29, 0.28);
  const shemaghGeo = new THREE.BoxGeometry(0.32, 0.16, 0.32);
  const shemaghWrapGeo = new THREE.CylinderGeometry(0.185, 0.21, 0.12, 8);
  const eyeGeo = new THREE.BoxGeometry(0.055, 0.032, 0.03);
  const upperArmGeo = new THREE.BoxGeometry(0.14, 0.46, 0.14);
  const handGeo = new THREE.BoxGeometry(0.11, 0.12, 0.11);
  const legGeo = new THREE.BoxGeometry(0.18, 0.62, 0.18);
  const bootGeo = new THREE.BoxGeometry(0.19, 0.16, 0.26);
  const beltGeo = new THREE.BoxGeometry(0.48, 0.08, 0.28);
  const helmetDomeGeo = new THREE.SphereGeometry(0.19, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const helmetRimGeo = new THREE.CylinderGeometry(0.205, 0.215, 0.045, 10);
  const bioTankGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.42, 10);
  const bioCapGeo = new THREE.SphereGeometry(0.13, 8, 6);
  const c4BrickGeo = new THREE.BoxGeometry(0.22, 0.11, 0.09);
  const c4LedGeo = new THREE.BoxGeometry(0.05, 0.05, 0.04);

  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x3b352c,
    roughness: 0.92,
    metalness: 0.05,
  });
  const bootsMat = new THREE.MeshStandardMaterial({
    color: 0x1e1b18,
    roughness: 0.85,
    metalness: 0.1,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x26221c,
    roughness: 0.78,
    metalness: 0.18,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: 0x23272e,
    roughness: 0.55,
    metalness: 0.35,
  });
  const c4Mat = new THREE.MeshStandardMaterial({
    color: 0x5c5346,
    roughness: 0.7,
    metalness: 0.15,
  });
  const tankFrameMat = new THREE.MeshStandardMaterial({
    color: 0x263329,
    roughness: 0.6,
    metalness: 0.4,
  });

  return {
    torsoGeo,
    vestGeo,
    pouchGeo,
    shoulderGeo,
    headGeo,
    shemaghGeo,
    shemaghWrapGeo,
    eyeGeo,
    upperArmGeo,
    handGeo,
    legGeo,
    bootGeo,
    beltGeo,
    helmetDomeGeo,
    helmetRimGeo,
    bioTankGeo,
    bioCapGeo,
    c4BrickGeo,
    c4LedGeo,
    pantsMat,
    bootsMat,
    beltMat,
    helmetMat,
    c4Mat,
    tankFrameMat,
    geometries: [
      torsoGeo,
      vestGeo,
      pouchGeo,
      shoulderGeo,
      headGeo,
      shemaghGeo,
      shemaghWrapGeo,
      eyeGeo,
      upperArmGeo,
      handGeo,
      legGeo,
      bootGeo,
      beltGeo,
      helmetDomeGeo,
      helmetRimGeo,
      bioTankGeo,
      bioCapGeo,
      c4BrickGeo,
      c4LedGeo,
    ],
    materials: [pantsMat, bootsMat, beltMat, helmetMat, c4Mat, tankFrameMat],
  };
}

export class ZombieSystem {
  private readonly scene: THREE.Scene;
  private readonly map: Dust2MapData;
  private worldCollider: GlbWorldHandle | null = null;
  private readonly navById: Map<number, NavNode>;
  private readonly assets: SharedAssets;

  private readonly entries: ZombieEntry[] = [];
  private readonly entryById: Map<number, ZombieEntry> = new Map();
  private readonly rigPools: Record<ZombieArchetype, ZombieRig[]> = {
    shambler: [],
    sprinter: [],
    brute: [],
    spitter: [],
    bomber: [],
  };
  private readonly allRigs: ZombieRig[] = [];
  private readonly aliveCache: ZombieState[] = [];

  private nextId = 1;
  private disposed = false;
  private readonly charTemplates: Partial<Record<"terrorist" | "idf" | "brute", { scene: THREE.Object3D; height: number; minY: number }>> = {};

  // Reusable scratch vectors for zero-allocation update loops
  private readonly scratchProbePos: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly scratchPlayerEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly scratchZombieEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly scratchTempColor = new THREE.Color();
  private readonly scratchBoneQuat = new THREE.Quaternion();
  private readonly scratchBoneEuler = new THREE.Euler();

  constructor(scene: THREE.Scene, map: Dust2MapData) {
    this.scene = scene;
    this.map = map;
    this.assets = createSharedAssets();
    this.navById = new Map<number, NavNode>();
    for (let i = 0; i < map.navNodes.length; i++) {
      const node = map.navNodes[i];
      this.navById.set(node.id, node);
    }

    // Load real rigged CS/BF4 character models asynchronously
    void this.loadCharacterGlb("terrorist", "/models/terrorist.glb");
    void this.loadCharacterGlb("idf", "/models/idf.glb");
    void this.loadCharacterGlb("brute", "/models/brute.glb");
  }

  private templateKeyForArchetype(archetype: ZombieArchetype): "terrorist" | "idf" | "brute" {
    if (archetype === "brute") return "brute";
    if (archetype === "sprinter" || archetype === "spitter") return "idf";
    return "terrorist";
  }

  private async loadCharacterGlb(
    key: "terrorist" | "idf" | "brute",
    url: string,
  ): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      if (this.disposed) return;

      const scene = gltf.scene;
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene);
      const size = new THREE.Vector3();
      box.getSize(size);
      const height = Math.max(0.01, size.y);

      this.charTemplates[key] = { scene, height, minY: box.min.y };

      // Upgrade any already-created rigs (active or pooled) matching this template
      for (let i = 0; i < this.allRigs.length; i++) {
        const rig = this.allRigs[i];
        if (!rig.glbAttached && this.templateKeyForArchetype(rig.archetype) === key) {
          this.attachGlbToRig(rig);
        }
      }
    } catch {
      // Keep procedural fallback rig if GLB fails to load
    }
  }

  private attachGlbToRig(rig: ZombieRig): void {
    const key = this.templateKeyForArchetype(rig.archetype);
    const tpl = this.charTemplates[key];
    if (!tpl || rig.glbAttached) return;

    const def = ZOMBIE_ARCHETYPES[rig.archetype];
    const cloned = SkeletonUtils.clone(tpl.scene);
    const scale = def.height / tpl.height;
    cloned.scale.setScalar(scale);
    cloned.position.set(0, -tpl.minY * scale, 0);

    // Subtle zombie color/emissive tint by archetype so every enemy reads distinctly
    const tint =
      rig.archetype === "spitter"
        ? 0x72d46a
        : rig.archetype === "bomber"
          ? 0xff9b8a
          : rig.archetype === "sprinter"
            ? 0xd6b0a6
            : rig.archetype === "brute"
              ? 0xa2b0b8
              : 0xb7c4a8;

    cloned.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((mat) => {
        if (mat instanceof THREE.MeshStandardMaterial) {
          const m = mat.clone();
          if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
          m.color.multiply(new THREE.Color(tint));
          if (rig.archetype === "spitter") {
            m.emissive.setHex(0x1f5f1a);
            m.emissiveIntensity = 0.45;
          } else if (rig.archetype === "bomber") {
            m.emissive.setHex(0x55120c);
            m.emissiveIntensity = 0.45;
          }
          m.needsUpdate = true;
          return m;
        }
        return mat;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });

    // Hide blocky procedural body meshes & attach GLB inside root (scale compensation)
    for (const child of rig.root.children) {
      child.visible = false;
    }
    const wrapper = new THREE.Group();
    wrapper.add(cloned);
    // Cancel out procedural rig root scaling so GLB hits exact world height
    wrapper.scale.set(
      1 / Math.max(0.01, rig.root.scale.x),
      1 / Math.max(0.01, rig.root.scale.y),
      1 / Math.max(0.01, rig.root.scale.z),
    );
    rig.root.add(wrapper);
    rig.glbRoot = wrapper;
    rig.glbAttached = true;

    // Bind actual skeleton bones for procedural zombie animation (eliminates T-pose!)
    const findBone = (sub: string): THREE.Object3D | undefined => {
      let found: THREE.Object3D | undefined;
      cloned.traverse((o) => {
        if (!found && o.name.toLowerCase().includes(sub.toLowerCase())) {
          found = o;
        }
      });
      return found;
    };

    if (key === "terrorist") {
      const lArm = findBone("arm left shoulder 1");
      const rArm = findBone("arm right shoulder 1");
      const lLeg = findBone("leg left thigh");
      const rLeg = findBone("leg right thigh");
      const spine = findBone("spine lower");
      rig.glbBones = {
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
      rig.glbBones = {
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
  }

  private buildRig(archetype: ZombieArchetype): ZombieRig {
    const def = ZOMBIE_ARCHETYPES[archetype];
    const a = this.assets;

    const baseVestColor = new THREE.Color(def.colorVest);
    const baseSkinColor = new THREE.Color(def.colorSkin);
    const baseEyeColor = new THREE.Color(def.colorEyes);
    // Shemagh / insurgent cloth tinted off vest color for distinct silhouette
    const baseClothColor = new THREE.Color(def.colorVest).multiplyScalar(0.82);
    if (archetype === "shambler") baseClothColor.setHex(0x8c7b61);
    else if (archetype === "sprinter") baseClothColor.setHex(0x4f1722);
    else if (archetype === "brute") baseClothColor.setHex(0x25282e);
    else if (archetype === "spitter") baseClothColor.setHex(0x2a452e);
    else if (archetype === "bomber") baseClothColor.setHex(0x63311b);

    const vestMat = new THREE.MeshStandardMaterial({
      color: baseVestColor.clone(),
      roughness: 0.78,
      metalness: 0.14,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: baseSkinColor.clone(),
      roughness: 0.86,
      metalness: 0.05,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: baseClothColor.clone(),
      roughness: 0.92,
      metalness: 0.04,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    const eyeMat = new THREE.MeshBasicMaterial({
      color: baseEyeColor.clone(),
    });

    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    bodyPivot.position.y = 0.78;
    root.add(bodyPivot);

    // Legs (pivoted at hip)
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.13, 0.76, 0);
    const lLegMesh = new THREE.Mesh(a.legGeo, a.pantsMat);
    lLegMesh.position.y = -0.31;
    lLegMesh.castShadow = true;
    leftLeg.add(lLegMesh);
    const lBoot = new THREE.Mesh(a.bootGeo, a.bootsMat);
    lBoot.position.set(0, -0.68, 0.04);
    lBoot.castShadow = true;
    leftLeg.add(lBoot);
    root.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.13, 0.76, 0);
    const rLegMesh = new THREE.Mesh(a.legGeo, a.pantsMat);
    rLegMesh.position.y = -0.31;
    rLegMesh.castShadow = true;
    rightLeg.add(rLegMesh);
    const rBoot = new THREE.Mesh(a.bootGeo, a.bootsMat);
    rBoot.position.set(0, -0.68, 0.04);
    rBoot.castShadow = true;
    rightLeg.add(rBoot);
    root.add(rightLeg);

    // Torso & tactical vest
    const torso = new THREE.Mesh(a.torsoGeo, clothMat);
    torso.position.y = 0.28;
    torso.castShadow = true;
    torso.receiveShadow = true;
    bodyPivot.add(torso);

    const belt = new THREE.Mesh(a.beltGeo, a.beltMat);
    belt.position.y = 0.03;
    bodyPivot.add(belt);

    const vest = new THREE.Mesh(a.vestGeo, vestMat);
    vest.position.y = 0.31;
    vest.castShadow = true;
    bodyPivot.add(vest);

    // Tactical chest pouches
    const pouchL = new THREE.Mesh(a.pouchGeo, a.beltMat);
    pouchL.position.set(-0.14, 0.22, 0.16);
    bodyPivot.add(pouchL);
    const pouchR = new THREE.Mesh(a.pouchGeo, a.beltMat);
    pouchR.position.set(0.14, 0.22, 0.16);
    bodyPivot.add(pouchR);

    // Shoulder pads
    const shL = new THREE.Mesh(a.shoulderGeo, vestMat);
    shL.position.set(-0.31, 0.51, 0);
    bodyPivot.add(shL);
    const shR = new THREE.Mesh(a.shoulderGeo, vestMat);
    shR.position.set(0.31, 0.51, 0);
    bodyPivot.add(shR);

    // Arms (pivoted at shoulder)
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.32, 0.49, 0);
    const lArmMesh = new THREE.Mesh(a.upperArmGeo, clothMat);
    lArmMesh.position.y = -0.22;
    lArmMesh.castShadow = true;
    leftArm.add(lArmMesh);
    const lHand = new THREE.Mesh(a.handGeo, skinMat);
    lHand.position.y = -0.49;
    leftArm.add(lHand);
    bodyPivot.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.32, 0.49, 0);
    const rArmMesh = new THREE.Mesh(a.upperArmGeo, clothMat);
    rArmMesh.position.y = -0.22;
    rArmMesh.castShadow = true;
    rightArm.add(rArmMesh);
    const rHand = new THREE.Mesh(a.handGeo, skinMat);
    rHand.position.y = -0.49;
    rightArm.add(rHand);
    bodyPivot.add(rightArm);

    // Head with shemagh/headwrap & glowing emissive eyes
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.6, 0.02);
    const headMesh = new THREE.Mesh(a.headGeo, skinMat);
    headMesh.position.y = 0.15;
    headMesh.castShadow = true;
    headPivot.add(headMesh);

    // Shemagh wrap around lower jaw / neck
    const wrapNeck = new THREE.Mesh(a.shemaghWrapGeo, clothMat);
    wrapNeck.position.set(0, 0.02, 0);
    headPivot.add(wrapNeck);

    // Headscarf / shemagh crown
    const scarfTop = new THREE.Mesh(a.shemaghGeo, clothMat);
    scarfTop.position.set(0, 0.27, -0.01);
    headPivot.add(scarfTop);

    // Glowing eyes facing +Z (zombie forward axis)
    const eyeL = new THREE.Mesh(a.eyeGeo, eyeMat);
    eyeL.position.set(-0.065, 0.17, 0.145);
    headPivot.add(eyeL);
    const eyeR = new THREE.Mesh(a.eyeGeo, eyeMat);
    eyeR.position.set(0.065, 0.17, 0.145);
    headPivot.add(eyeR);

    bodyPivot.add(headPivot);

    let bioTankMat: THREE.MeshStandardMaterial | undefined;
    let bombLedMat: THREE.MeshBasicMaterial | undefined;

    // Archetype silhouettes
    if (archetype === "brute") {
      // Heavy helmet & broader shoulders
      const helmet = new THREE.Mesh(a.helmetDomeGeo, a.helmetMat);
      helmet.position.set(0, 0.23, 0);
      helmet.castShadow = true;
      headPivot.add(helmet);
      const rim = new THREE.Mesh(a.helmetRimGeo, a.helmetMat);
      rim.position.set(0, 0.23, 0);
      headPivot.add(rim);

      shL.scale.set(1.35, 1.4, 1.25);
      shR.scale.set(1.35, 1.4, 1.25);
      vest.scale.set(1.18, 1.08, 1.2);
    } else if (archetype === "spitter") {
      // Bio-glowing tank mounted on back
      bioTankMat = new THREE.MeshStandardMaterial({
        color: 0x6dff47,
        emissive: 0x45d629,
        emissiveIntensity: 1.4,
        roughness: 0.25,
        metalness: 0.1,
      });
      const tank = new THREE.Mesh(a.bioTankGeo, bioTankMat);
      tank.position.set(0, 0.34, -0.25);
      bodyPivot.add(tank);
      const capTop = new THREE.Mesh(a.bioCapGeo, a.tankFrameMat);
      capTop.position.set(0, 0.55, -0.25);
      bodyPivot.add(capTop);
      const capBot = new THREE.Mesh(a.bioCapGeo, a.tankFrameMat);
      capBot.position.set(0, 0.13, -0.25);
      bodyPivot.add(capBot);
    } else if (archetype === "bomber") {
      // C4 brick + flashing red chest LED
      bombLedMat = new THREE.MeshBasicMaterial({
        color: COLOR_BOMB_OFF.clone(),
      });
      const c4 = new THREE.Mesh(a.c4BrickGeo, a.c4Mat);
      c4.position.set(0, 0.34, 0.18);
      bodyPivot.add(c4);
      const led = new THREE.Mesh(a.c4LedGeo, bombLedMat);
      led.position.set(0.05, 0.35, 0.235);
      bodyPivot.add(led);
      const c4Back = new THREE.Mesh(a.c4BrickGeo, a.c4Mat);
      c4Back.position.set(0, 0.33, -0.18);
      bodyPivot.add(c4Back);
    } else if (archetype === "sprinter") {
      // Leaner runner silhouette
      torso.scale.set(0.88, 1.0, 0.9);
      vest.scale.set(0.88, 0.95, 0.9);
    }

    // Uniform scale so mesh height closely matches archetype hitbox height
    const baseModelHeight = 1.72;
    const heightScale = def.height / baseModelHeight;
    const widthScale =
      archetype === "brute"
        ? 1.24
        : archetype === "sprinter"
          ? 0.92
          : 1.0;
    root.scale.set(widthScale, heightScale, widthScale);

    const rig: ZombieRig = {
      archetype,
      root,
      bodyPivot,
      headPivot,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      vestMat,
      skinMat,
      eyeMat,
      clothMat,
      bioTankMat,
      bombLedMat,
      baseVestColor,
      baseSkinColor,
      baseClothColor,
      baseEyeColor,
      lastAlpha: 1,
      lastFlashActive: false,
      lastBurnActive: false,
    };

    this.allRigs.push(rig);
    this.attachGlbToRig(rig);
    return rig;
  }

  private acquireRig(archetype: ZombieArchetype): ZombieRig {
    const pool = this.rigPools[archetype];
    const rig = pool.length > 0 ? pool.pop()! : this.buildRig(archetype);

    // Reset transforms & materials
    rig.root.visible = true;
    rig.root.rotation.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.headPivot.rotation.set(0, 0, 0);
    rig.leftArm.rotation.set(0, 0, 0);
    rig.rightArm.rotation.set(0, 0, 0);
    rig.leftLeg.rotation.set(0, 0, 0);
    rig.rightLeg.rotation.set(0, 0, 0);

    rig.vestMat.color.copy(rig.baseVestColor);
    rig.skinMat.color.copy(rig.baseSkinColor);
    rig.clothMat.color.copy(rig.baseClothColor);
    rig.eyeMat.color.copy(rig.baseEyeColor);
    rig.vestMat.emissive.copy(COLOR_DARK_ZERO);
    rig.skinMat.emissive.copy(COLOR_DARK_ZERO);
    rig.clothMat.emissive.copy(COLOR_DARK_ZERO);
    rig.vestMat.emissiveIntensity = 0;
    rig.skinMat.emissiveIntensity = 0;
    rig.clothMat.emissiveIntensity = 0;

    if (rig.lastAlpha < 1) {
      rig.vestMat.transparent = false;
      rig.skinMat.transparent = false;
      rig.clothMat.transparent = false;
      rig.vestMat.opacity = 1;
      rig.skinMat.opacity = 1;
      rig.clothMat.opacity = 1;
      rig.lastAlpha = 1;
    }

    if (rig.bombLedMat) {
      rig.bombLedMat.color.copy(COLOR_BOMB_OFF);
    }

    rig.lastFlashActive = false;
    rig.lastBurnActive = false;

    if (rig.root.parent !== this.scene) {
      this.scene.add(rig.root);
    }
    return rig;
  }

  setWorldCollider(collider: GlbWorldHandle | null): void {
    this.worldCollider = collider;
  }

  private releaseRig(rig: ZombieRig): void {
    rig.root.visible = false;
    this.rigPools[rig.archetype].push(rig);
  }

  spawn(
    archetype: ZombieArchetype,
    gate: SpawnGate,
    waveConfig: WaveConfig,
  ): ZombieState {
    const def = ZOMBIE_ARCHETYPES[archetype];
    const id = this.nextId++;

    const maxHp = Math.max(
      1,
      Math.round((def.baseHp + (waveConfig.wave - 1) * def.hpPerWave) * waveConfig.hpScale),
    );
    const speed = def.speed * waveConfig.speedScale * (0.94 + Math.random() * 0.12);

    // Small spawn jitter so simultaneous spawns don't stack on identical coordinates
    const jitterAngle = Math.random() * Math.PI * 2;
    const jitterDist = 0.25 + Math.random() * 0.65;
    let startX = gate.pos.x + Math.cos(jitterAngle) * jitterDist;
    let startZ = gate.pos.z + Math.sin(jitterAngle) * jitterDist;
    let startY = gate.pos.y;
    if (this.worldCollider) {
      this.scratchProbePos.x = startX;
      this.scratchProbePos.y = startY;
      this.scratchProbePos.z = startZ;
      this.worldCollider.resolveHorizontal(this.scratchProbePos, def.radius, def.height);
      startX = this.scratchProbePos.x;
      startZ = this.scratchProbePos.z;
      const g = this.worldCollider.getGroundHeightAt(startX, startY, startZ, 1.5);
      if (g !== null) startY = g;
    } else {
      const resolved = resolveHorizontalCollision(
        this.map,
        { x: startX, y: gate.pos.y, z: startZ },
        def.radius,
        def.height,
      );
      startX = resolved.x;
      startZ = resolved.z;
      startY = getGroundHeightAt(this.map, resolved.x, gate.pos.y, resolved.z, def.radius);
    }

    const state: ZombieState = {
      id,
      archetype,
      pos: { x: startX, y: startY, z: startZ },
      vel: { x: 0, y: 0, z: 0 },
      yaw: gate.facingYaw,
      hp: maxHp,
      maxHp,
      radius: def.radius,
      height: def.height,
      headY: def.headY,
      headRadius: def.headRadius,
      speed,
      damage: def.damage,
      attackRange: def.attackRange,
      attackCooldown: def.attackCooldown,
      attackTimer: 0.25,
      hitFlash: 0,
      burnTimer: 0,
      burnDps: 0,
      slowTimer: 0,
      path: [],
      // Stagger initial path refreshes evenly across frames
      pathRefreshTimer: Math.random() * 0.45,
      animPhase: Math.random() * Math.PI * 2,
      alive: true,
      dyingTimer: 0,
      spitCooldown: 1.4 + Math.random() * 1.1,
      fuseTimer: BOMBER_FUSE_SEC,
    };

    const rig = this.acquireRig(archetype);
    rig.root.position.set(state.pos.x, state.pos.y, state.pos.z);
    rig.root.rotation.y = state.yaw;

    const entry: ZombieEntry = {
      state,
      rig,
      lungeTimer: 0,
      deathTiltDir: Math.random() < 0.5 ? 1 : -1,
      bomberArmed: false,
      bomberBeepTimer: 0,
      stuckTimer: 0,
      flankSign: Math.random() < 0.5 ? 1 : -1,
      flankTimer: 0,
      lastProgressX: startX,
      lastProgressZ: startZ,
    };

    this.entries.push(entry);
    this.entryById.set(id, entry);
    return state;
  }

  damageZombie(
    id: number,
    amount: number,
    knockbackDir?: Vec3,
    isHeadshot = false,
  ): { killed: boolean; zombie: ZombieState | null } {
    const entry = this.entryById.get(id);
    if (!entry || !entry.state.alive) {
      return { killed: false, zombie: null };
    }

    const z = entry.state;
    const dmg = Math.max(0, amount);
    z.hp -= dmg;
    z.hitFlash = isHeadshot ? 1.0 : 0.72;

    if (knockbackDir) {
      const baseForce = z.archetype === "brute" ? 1.8 : 4.2;
      this.applyKnockback(id, knockbackDir, isHeadshot ? baseForce * 1.25 : baseForce);
    }

    if (z.hp <= 0) {
      z.hp = 0;
      z.alive = false;
      z.dyingTimer = DYING_DURATION;
      entry.bomberArmed = false;
      return { killed: true, zombie: z };
    }

    return { killed: false, zombie: z };
  }

  applyBurn(id: number, dps: number, duration: number): void {
    const entry = this.entryById.get(id);
    if (!entry || !entry.state.alive) return;
    entry.state.burnDps = Math.max(entry.state.burnDps, dps);
    entry.state.burnTimer = Math.max(entry.state.burnTimer, duration);
  }

  applyKnockback(id: number, dir: Vec3, force: number): void {
    const entry = this.entryById.get(id);
    if (!entry || !entry.state.alive) return;
    const z = entry.state;
    const resist = z.archetype === "brute" ? 0.35 : 1.0;
    const mag = Math.hypot(dir.x, dir.z);
    if (mag < 1e-4) return;
    const nx = dir.x / mag;
    const nz = dir.z / mag;
    z.vel.x += nx * force * resist;
    z.vel.z += nz * force * resist;
  }

  getAliveZombies(): ZombieState[] {
    this.aliveCache.length = 0;
    for (let i = 0; i < this.entries.length; i++) {
      const z = this.entries[i].state;
      if (z.alive) this.aliveCache.push(z);
    }
    return this.aliveCache;
  }

  getZombieById(id: number): ZombieState | null {
    const entry = this.entryById.get(id);
    return entry ? entry.state : null;
  }

  update(
    dt: number,
    playerPos: Vec3,
    callbacks: ZombieUpdateCallbacks,
  ): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(dt, 0.08));
    if (safeDt === 0) return;

    this.scratchPlayerEye.x = playerPos.x;
    this.scratchPlayerEye.y = playerPos.y + 1.45;
    this.scratchPlayerEye.z = playerPos.z;

    let pathRefreshesRemaining = MAX_PATH_REFRESHES_PER_FRAME;
    const playerNavNode = findNearestNavNode(this.map, playerPos);
    const count = this.entries.length;

    let writeIdx = 0;
    for (let i = 0; i < count; i++) {
      const entry = this.entries[i];
      const z = entry.state;
      const rig = entry.rig;

      // Dying zombies collapse, sink slightly, fade out, then recycle
      if (!z.alive) {
        z.dyingTimer -= safeDt;
        if (z.dyingTimer <= 0) {
          this.entryById.delete(z.id);
          this.releaseRig(rig);
          continue;
        }
        this.animateDeath(entry);
        this.entries[writeIdx++] = entry;
        continue;
      }

      // Tick status timers
      if (z.hitFlash > 0) z.hitFlash = Math.max(0, z.hitFlash - safeDt * 5.2);
      if (z.slowTimer > 0) z.slowTimer = Math.max(0, z.slowTimer - safeDt);
      if (z.attackTimer > 0) z.attackTimer = Math.max(0, z.attackTimer - safeDt);
      if (entry.lungeTimer > 0) entry.lungeTimer = Math.max(0, entry.lungeTimer - safeDt);

      // Burn DoT
      if (z.burnTimer > 0) {
        z.burnTimer = Math.max(0, z.burnTimer - safeDt);
        z.hp -= z.burnDps * safeDt;
        if (z.hp <= 0) {
          z.hp = 0;
          z.alive = false;
          z.dyingTimer = DYING_DURATION;
          entry.bomberArmed = false;
          callbacks.onBurnKill(z);
          this.animateDeath(entry);
          this.entries[writeIdx++] = entry;
          continue;
        }
      } else {
        z.burnDps = 0;
      }

      const toPlayerX = playerPos.x - z.pos.x;
      const toPlayerZ = playerPos.z - z.pos.z;
      const distSq = toPlayerX * toPlayerX + toPlayerZ * toPlayerZ;
      const dist = Math.sqrt(distSq);

      // Anti-straggler tether: never make the player hunt across Dust II for lost zombies!
      if (this.worldCollider && (distSq > MAX_STRAY_DIST_SQ || z.pos.y < this.worldCollider.worldBox.min.y - 4)) {
        const relocated = this.worldCollider.findSafeSpawnPoint(
          playerPos.x,
          playerPos.z,
          12,
          24,
          playerPos.y,
        );
        if (relocated) {
          z.pos.x = relocated.x;
          z.pos.y = relocated.y;
          z.pos.z = relocated.z;
          z.path = [];
          entry.stuckTimer = 0;
          entry.flankTimer = 0;
          entry.lastProgressX = relocated.x;
          entry.lastProgressZ = relocated.z;
        }
      }

      // Line of sight check only when reasonably close or spitter needs it
      let hasLos = false;
      const checkLos =
        distSq <= DIRECT_CHASE_DIST_SQ ||
        (z.archetype === "spitter" && dist <= SPITTER_MAX_DIST + 4);
      if (checkLos) {
        this.scratchZombieEye.x = z.pos.x;
        this.scratchZombieEye.y = z.pos.y + z.headY;
        this.scratchZombieEye.z = z.pos.z;
        hasLos = this.worldCollider
          ? this.worldCollider.hasLineOfSight(this.scratchZombieEye, this.scratchPlayerEye)
          : hasLineOfSight(this.map, this.scratchZombieEye, this.scratchPlayerEye);
      }

      // Bomber arming / fuse countdown
      if (z.archetype === "bomber") {
        if (dist <= BOMBER_ARM_DIST && hasLos) {
          entry.bomberArmed = true;
        }
        if (entry.bomberArmed) {
          z.fuseTimer -= safeDt;
          const urgency = Math.max(0.15, z.fuseTimer / BOMBER_FUSE_SEC);
          entry.bomberBeepTimer -= safeDt;
          if (entry.bomberBeepTimer <= 0) {
            entry.bomberBeepTimer = 0.08 + urgency * 0.24;
            callbacks.onBomberBeep();
          }
          if (z.fuseTimer <= 0) {
            z.hp = 0;
            z.alive = false;
            z.dyingTimer = 0.35;
            entry.bomberArmed = false;
            callbacks.onBomberExplode(
              { x: z.pos.x, y: z.pos.y + 0.9, z: z.pos.z },
              BOMBER_EXPLODE_RADIUS,
              z.damage,
            );
            this.animateDeath(entry);
            this.entries[writeIdx++] = entry;
            continue;
          }
        }
      }

      // Determine desired steering target
      let moveX = 0;
      let moveZ = 0;
      let desiredSpeedMult = z.slowTimer > 0 ? 0.55 : 1.0;

      // Spitter ranged behavior
      if (z.archetype === "spitter") {
        z.spitCooldown -= safeDt;
        if (hasLos && dist <= SPITTER_MAX_DIST) {
          if (dist < SPITTER_BACKOFF_DIST) {
            // Back off slightly
            const inv = dist > 0.01 ? 1 / dist : 0;
            moveX = -toPlayerX * inv;
            moveZ = -toPlayerZ * inv;
            desiredSpeedMult *= 0.6;
          } else if (dist >= SPITTER_MIN_DIST) {
            // Hold position and spit
            moveX = 0;
            moveZ = 0;
          } else {
            // Comfortable shooting band — strafe slowly or stand
            moveX = 0;
            moveZ = 0;
          }

          if (z.spitCooldown <= 0) {
            z.spitCooldown = SPITTER_COOLDOWN + Math.random() * 0.55;
            entry.lungeTimer = 0.35;
            callbacks.onSpit(
              { x: z.pos.x, y: z.pos.y + z.headY - 0.12, z: z.pos.z },
              { x: playerPos.x, y: playerPos.y + 1.25, z: playerPos.z },
              z.damage,
            );
          }
        } else {
          // Move toward player via LOS or A*
          const dir = this.computeChaseDir(
            z,
            playerPos,
            playerNavNode,
            distSq,
            hasLos,
            safeDt,
            pathRefreshesRemaining > 0,
          );
          if (dir.refreshed) pathRefreshesRemaining--;
          moveX = dir.x;
          moveZ = dir.z;
        }
      } else {
        // Melee / bomber chase
        const dir = this.computeChaseDir(
          z,
          playerPos,
          playerNavNode,
          distSq,
          hasLos,
          safeDt,
          pathRefreshesRemaining > 0,
        );
        if (dir.refreshed) pathRefreshesRemaining--;
        moveX = dir.x;
        moveZ = dir.z;

        // Melee attack check (bomber explodes via fuse rather than melee)
        if (
          z.archetype !== "bomber" &&
          dist <= z.attackRange &&
          Math.abs(playerPos.y - z.pos.y) < 1.8
        ) {
          if (z.attackTimer <= 0) {
            z.attackTimer = z.attackCooldown;
            entry.lungeTimer = 0.32;
            callbacks.onPlayerHit(z.damage, {
              x: z.pos.x,
              y: z.pos.y + 1.1,
              z: z.pos.z,
            });
          }
          // Slow forward push when already in melee reach
          moveX *= 0.25;
          moveZ *= 0.25;
        }
      }

      // Local separation steering so hordes fan out around corners
      let sepX = 0;
      let sepZ = 0;
      const minSep = z.radius * 2.15 + 0.18;
      const minSepSq = minSep * minSep;
      for (let j = 0; j < count; j++) {
        if (i === j) continue;
        const other = this.entries[j].state;
        if (!other.alive) continue;
        const dx = z.pos.x - other.pos.x;
        const dz = z.pos.z - other.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 1e-5 && dSq < minSepSq) {
          const d = Math.sqrt(dSq);
          const weight = (minSep - d) / minSep;
          sepX += (dx / d) * weight;
          sepZ += (dz / d) * weight;
        }
      }

      // Track if stuck against a wall/crate and apply perpendicular flank steering
      if (entry.flankTimer > 0) {
        entry.flankTimer -= safeDt;
        const flx = -moveZ * entry.flankSign;
        const flz = moveX * entry.flankSign;
        moveX = moveX * 0.25 + flx * 0.95;
        moveZ = moveZ * 0.25 + flz * 0.95;
        const mLen = Math.hypot(moveX, moveZ);
        if (mLen > 0.01) {
          moveX /= mLen;
          moveZ /= mLen;
        }
      } else if (moveX * moveX + moveZ * moveZ > 0.2 && dist > z.attackRange + 0.4) {
        const moved = Math.hypot(z.pos.x - entry.lastProgressX, z.pos.z - entry.lastProgressZ);
        entry.stuckTimer += safeDt;
        if (entry.stuckTimer >= 0.55) {
          if (moved < 0.35) {
            entry.flankSign *= -1;
            entry.flankTimer = 0.85;
          }
          entry.stuckTimer = 0;
          entry.lastProgressX = z.pos.x;
          entry.lastProgressZ = z.pos.z;
        }
      }

      const targetVx = (moveX * z.speed * desiredSpeedMult) + sepX * 2.85;
      const targetVz = (moveZ * z.speed * desiredSpeedMult) + sepZ * 2.85;

      // Smooth velocity blend preserves knockback impulse cleanly
      const blend = Math.min(1, safeDt * 7.5);
      z.vel.x += (targetVx - z.vel.x) * blend;
      z.vel.z += (targetVz - z.vel.z) * blend;

      this.scratchProbePos.x = z.pos.x + z.vel.x * safeDt;
      this.scratchProbePos.y = z.pos.y;
      this.scratchProbePos.z = z.pos.z + z.vel.z * safeDt;

      if (this.worldCollider) {
        this.worldCollider.resolveHorizontal(this.scratchProbePos, z.radius, z.height, 0.72);
        z.pos.x = this.scratchProbePos.x;
        z.pos.z = this.scratchProbePos.z;
        const g = this.worldCollider.getGroundHeightAt(z.pos.x, z.pos.y, z.pos.z, 0.9);
        if (g !== null) {
          z.pos.y += (g - z.pos.y) * Math.min(1, safeDt * 12);
        }
      } else {
        const resolved = resolveHorizontalCollision(
          this.map,
          this.scratchProbePos,
          z.radius,
          z.height,
        );
        z.pos.x = resolved.x;
        z.pos.z = resolved.z;

        const groundY = getGroundHeightAt(this.map, z.pos.x, z.pos.y, z.pos.z, z.radius);
        z.pos.y += (groundY - z.pos.y) * Math.min(1, safeDt * 12);
      }

      // Rotate smoothly toward movement or player (when spitter is aiming)
      let faceX = z.vel.x;
      let faceZ = z.vel.z;
      if (
        (z.archetype === "spitter" && hasLos && dist <= SPITTER_MAX_DIST) ||
        dist <= z.attackRange + 0.6
      ) {
        faceX = toPlayerX;
        faceZ = toPlayerZ;
      }
      if (faceX * faceX + faceZ * faceZ > 0.04) {
        const targetYaw = Math.atan2(faceX, faceZ);
        let diff = targetYaw - z.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        z.yaw += diff * Math.min(1, safeDt * 9.5);
      }

      // Animate & sync rig
      this.animateAlive(entry, safeDt);
      rig.root.position.set(z.pos.x, z.pos.y, z.pos.z);
      rig.root.rotation.y = z.yaw;

      this.entries[writeIdx++] = entry;
    }

    this.entries.length = writeIdx;
  }

  private computeChaseDir(
    z: ZombieState,
    playerPos: Vec3,
    playerNavNode: number,
    distSq: number,
    hasLos: boolean,
    dt: number,
    canRefreshPath: boolean,
  ): { x: number; z: number; refreshed: boolean } {
    // Direct aggressive chase shortcut when on real GLB map or when close with LOS
    if (this.worldCollider || (hasLos && distSq <= DIRECT_CHASE_DIST_SQ)) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.01) {
        return {
          x: (playerPos.x - z.pos.x) / dist,
          z: (playerPos.z - z.pos.z) / dist,
          refreshed: false,
        };
      }
    }

    let refreshed = false;
    z.pathRefreshTimer -= dt;
    if (z.pathRefreshTimer <= 0 && canRefreshPath && playerNavNode !== -1) {
      z.pathRefreshTimer = 0.55 + Math.random() * 0.45;
      const startNode = findNearestNavNode(this.map, z.pos);
      if (startNode !== -1) {
        z.path = findPath(this.map, startNode, playerNavNode);
        refreshed = true;
      }
    }

    // Advance along A* waypoint list
    while (z.path.length > 0) {
      const node = this.navById.get(z.path[0]);
      if (!node) {
        z.path.shift();
        continue;
      }
      const dx = node.pos.x - z.pos.x;
      const dz = node.pos.z - z.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < 1.35 * 1.35 && z.path.length > 1) {
        z.path.shift();
        continue;
      }
      const d = Math.sqrt(dSq);
      if (d > 0.01) {
        return { x: dx / d, z: dz / d, refreshed };
      }
      break;
    }

    // Fallback: steer directly toward player
    const dx = playerPos.x - z.pos.x;
    const dz = playerPos.z - z.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01) {
      return { x: dx / d, z: dz / d, refreshed };
    }
    return { x: 0, z: 0, refreshed };
  }

  private animateAlive(entry: ZombieEntry, dt: number): void {
    const z = entry.state;
    const rig = entry.rig;
    const moveSpeed = Math.hypot(z.vel.x, z.vel.z);
    const freq = z.archetype === "sprinter" || z.archetype === "bomber" ? 2.45 : 1.7;
    z.animPhase += dt * (1.2 + moveSpeed * freq);

    const stride = Math.min(1, moveSpeed / Math.max(1, z.speed * 0.75));
    const swing = Math.sin(z.animPhase) * 0.72 * stride;

    // Legs
    rig.leftLeg.rotation.x = swing;
    rig.rightLeg.rotation.x = -swing;

    // Arms: classic zombie reach forward + lunge during attack
    const lungeFactor = entry.lungeTimer > 0 ? Math.sin((entry.lungeTimer / 0.35) * Math.PI) : 0;
    const baseRaise =
      z.archetype === "sprinter" || z.archetype === "bomber"
        ? -1.25
        : z.archetype === "brute"
          ? -0.95
          : -1.1;

    rig.leftArm.rotation.x = baseRaise + Math.cos(z.animPhase) * 0.24 * stride - lungeFactor * 0.55;
    rig.rightArm.rotation.x = baseRaise - Math.cos(z.animPhase) * 0.24 * stride - lungeFactor * 0.55;

    // Torso hunch & sway
    const hunch =
      z.archetype === "sprinter"
        ? 0.24
        : z.archetype === "shambler"
          ? 0.14
          : 0.08;
    rig.bodyPivot.rotation.x = hunch + lungeFactor * 0.28;
    rig.bodyPivot.rotation.z = Math.sin(z.animPhase * 0.5) * 0.075 * stride;
    rig.bodyPivot.position.y = 0.78 + Math.abs(Math.sin(z.animPhase)) * 0.045 * stride;

    // Head bob
    rig.headPivot.rotation.x = -hunch * 0.5 + Math.sin(z.animPhase * 0.5) * 0.06;
    rig.headPivot.rotation.z = Math.cos(z.animPhase * 0.5) * 0.08;

    // Procedurally animate real GLB skeleton bones so enemies never T-pose!
    const bones = rig.glbBones;
    if (bones && rig.glbRoot) {
      const qDelta = this.scratchBoneQuat;
      const eDelta = this.scratchBoneEuler;
      const armReach = Math.cos(z.animPhase) * 0.16 * stride + lungeFactor * 0.35;

      // Subtle vertical walk bob on whole character
      rig.glbRoot.position.y = Math.abs(Math.sin(z.animPhase)) * 0.055 * stride;
      rig.glbRoot.rotation.z = Math.sin(z.animPhase * 0.5) * 0.04 * stride;

      if (bones.kind === "terrorist") {
        if (bones.lArm && bones.restLArm) {
          eDelta.set(-1.15 + armReach, 0.25, 0.95);
          qDelta.setFromEuler(eDelta);
          bones.lArm.quaternion.copy(bones.restLArm).multiply(qDelta);
        }
        if (bones.rArm && bones.restRArm) {
          eDelta.set(-1.15 - armReach, -0.25, -0.95);
          qDelta.setFromEuler(eDelta);
          bones.rArm.quaternion.copy(bones.restRArm).multiply(qDelta);
        }
        if (bones.lLeg && bones.restLLeg) {
          eDelta.set(swing * 0.8, 0, 0);
          qDelta.setFromEuler(eDelta);
          bones.lLeg.quaternion.copy(bones.restLLeg).multiply(qDelta);
        }
        if (bones.rLeg && bones.restRLeg) {
          eDelta.set(-swing * 0.8, 0, 0);
          qDelta.setFromEuler(eDelta);
          bones.rLeg.quaternion.copy(bones.restRLeg).multiply(qDelta);
        }
        if (bones.spine && bones.restSpine) {
          eDelta.set(hunch + lungeFactor * 0.2, 0, 0);
          qDelta.setFromEuler(eDelta);
          bones.spine.quaternion.copy(bones.restSpine).multiply(qDelta);
        }
      } else {
        // ValveBiped.Bip01 orientation
        if (bones.lArm && bones.restLArm) {
          eDelta.set(0.35, -0.95 - armReach, -0.65);
          qDelta.setFromEuler(eDelta);
          bones.lArm.quaternion.copy(bones.restLArm).multiply(qDelta);
        }
        if (bones.rArm && bones.restRArm) {
          eDelta.set(-0.35, -0.95 + armReach, 0.65);
          qDelta.setFromEuler(eDelta);
          bones.rArm.quaternion.copy(bones.restRArm).multiply(qDelta);
        }
        if (bones.lLeg && bones.restLLeg) {
          eDelta.set(0, 0, swing * 0.72);
          qDelta.setFromEuler(eDelta);
          bones.lLeg.quaternion.copy(bones.restLLeg).multiply(qDelta);
        }
        if (bones.rLeg && bones.restRLeg) {
          eDelta.set(0, 0, -swing * 0.72);
          qDelta.setFromEuler(eDelta);
          bones.rLeg.quaternion.copy(bones.restRLeg).multiply(qDelta);
        }
        if (bones.spine && bones.restSpine) {
          eDelta.set(0, 0, hunch * 0.85 + lungeFactor * 0.18);
          qDelta.setFromEuler(eDelta);
          bones.spine.quaternion.copy(bones.restSpine).multiply(qDelta);
        }
      }
    }

    // Bomber chest LED flash
    if (rig.bombLedMat) {
      if (entry.bomberArmed) {
        const rate = 14 + (1 - Math.max(0, z.fuseTimer / BOMBER_FUSE_SEC)) * 30;
        const on = Math.sin(z.animPhase * 0.5 + performance.now() * 0.001 * rate) > 0;
        rig.bombLedMat.color.copy(on ? COLOR_BOMB_ON : COLOR_BOMB_OFF);
      } else {
        const idlePulse = Math.sin(z.animPhase * 0.8) > 0.6;
        rig.bombLedMat.color.copy(idlePulse ? COLOR_BOMB_ON : COLOR_BOMB_OFF);
      }
    }

    // Spitter bio tank gentle pulse
    if (rig.bioTankMat) {
      rig.bioTankMat.emissiveIntensity = 1.15 + Math.sin(z.animPhase * 0.75) * 0.45;
    }

    // Hit-flash / burning emissive pulse
    const flash = z.hitFlash;
    const burning = z.burnTimer > 0;
    if (flash > 0.01) {
      this.scratchTempColor.copy(COLOR_FLASH_EMISSIVE).lerp(COLOR_WHITE, flash * 0.55);
      rig.vestMat.emissive.copy(this.scratchTempColor);
      rig.skinMat.emissive.copy(this.scratchTempColor);
      rig.clothMat.emissive.copy(this.scratchTempColor);
      const intensity = flash * 1.45;
      rig.vestMat.emissiveIntensity = intensity;
      rig.skinMat.emissiveIntensity = intensity;
      rig.clothMat.emissiveIntensity = intensity;
      rig.lastFlashActive = true;
    } else if (burning) {
      const flicker = 0.75 + Math.sin(z.animPhase * 3.1) * 0.25;
      rig.vestMat.color.copy(rig.baseVestColor).lerp(COLOR_BURN_TINT, 0.55);
      rig.skinMat.color.copy(rig.baseSkinColor).lerp(COLOR_BURN_TINT, 0.5);
      rig.clothMat.color.copy(rig.baseClothColor).lerp(COLOR_BURN_TINT, 0.55);
      rig.vestMat.emissive.copy(COLOR_BURN_EMISSIVE);
      rig.skinMat.emissive.copy(COLOR_BURN_EMISSIVE);
      rig.clothMat.emissive.copy(COLOR_BURN_EMISSIVE);
      const intensity = 0.65 * flicker;
      rig.vestMat.emissiveIntensity = intensity;
      rig.skinMat.emissiveIntensity = intensity;
      rig.clothMat.emissiveIntensity = intensity;
      rig.lastBurnActive = true;
      rig.lastFlashActive = false;
    } else if (rig.lastFlashActive || rig.lastBurnActive) {
      rig.vestMat.color.copy(rig.baseVestColor);
      rig.skinMat.color.copy(rig.baseSkinColor);
      rig.clothMat.color.copy(rig.baseClothColor);
      rig.vestMat.emissive.copy(COLOR_DARK_ZERO);
      rig.skinMat.emissive.copy(COLOR_DARK_ZERO);
      rig.clothMat.emissive.copy(COLOR_DARK_ZERO);
      rig.vestMat.emissiveIntensity = 0;
      rig.skinMat.emissiveIntensity = 0;
      rig.clothMat.emissiveIntensity = 0;
      rig.lastFlashActive = false;
      rig.lastBurnActive = false;
    }
  }

  private animateDeath(entry: ZombieEntry): void {
    const z = entry.state;
    const rig = entry.rig;
    const progress = 1 - Math.max(0, Math.min(1, z.dyingTimer / DYING_DURATION));

    // Tip over backward/forward and sink cleanly into the ground
    const fallT = Math.min(1, progress * 2.1);
    const eased = 1 - (1 - fallT) * (1 - fallT);
    rig.root.rotation.x = entry.deathTiltDir * eased * (Math.PI * 0.48);
    rig.root.position.y = z.pos.y - Math.max(0, progress - 0.5) * 2.2;

    // Fade out during last 40% of dyingTimer
    const alpha = progress > 0.6 ? Math.max(0, 1 - (progress - 0.6) / 0.4) : 1;
    if (alpha < 1 && rig.lastAlpha === 1) {
      rig.vestMat.transparent = true;
      rig.skinMat.transparent = true;
      rig.clothMat.transparent = true;
    }
    if (alpha !== rig.lastAlpha) {
      rig.vestMat.opacity = alpha;
      rig.skinMat.opacity = alpha;
      rig.clothMat.opacity = alpha;
      rig.lastAlpha = alpha;
    }

    if (rig.lastFlashActive) {
      rig.vestMat.emissiveIntensity *= 0.85;
      rig.skinMat.emissiveIntensity *= 0.85;
      rig.clothMat.emissiveIntensity *= 0.85;
    }
  }

  clear(): void {
    for (let i = 0; i < this.entries.length; i++) {
      this.releaseRig(this.entries[i].rig);
    }
    this.entries.length = 0;
    this.entryById.clear();
    this.aliveCache.length = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();

    for (let i = 0; i < this.allRigs.length; i++) {
      const rig = this.allRigs[i];
      if (rig.root.parent) {
        rig.root.parent.remove(rig.root);
      }
      rig.vestMat.dispose();
      rig.skinMat.dispose();
      rig.clothMat.dispose();
      rig.eyeMat.dispose();
      rig.bioTankMat?.dispose();
      rig.bombLedMat?.dispose();
    }
    this.allRigs.length = 0;

    for (let i = 0; i < this.assets.geometries.length; i++) {
      this.assets.geometries[i].dispose();
    }
    for (let i = 0; i < this.assets.materials.length; i++) {
      this.assets.materials[i].dispose();
    }
  }
}
