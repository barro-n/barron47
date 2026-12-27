import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { WeaponId } from "./types.ts";

export interface ViewModelState {
  moveSpeed: number;
  sprinting: boolean;
  grounded: boolean;
  recoilPitch?: number;
  recoilYaw?: number;
  papTier?: number;
  swayX?: number;
  swayY?: number;
}

const TEXTURE_KEYS = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "bumpMap",
  "alphaMap",
  "envMap",
  "specularMap",
  "lightMap",
] as const;

interface ResourceBag {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
}

function collectResources(root: THREE.Object3D, bag: ResourceBag): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    bag.geometries.add(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      bag.materials.add(mat);
      const record = mat as unknown as Record<string, unknown>;
      for (const key of TEXTURE_KEYS) {
        const val = record[key];
        if (val instanceof THREE.Texture) {
          bag.textures.add(val);
        }
      }
    }
  });
}

function disposeResourceBag(bag: ResourceBag, keep?: ResourceBag): void {
  bag.geometries.forEach((g) => {
    if (!keep?.geometries.has(g)) g.dispose();
  });
  bag.materials.forEach((m) => {
    if (!keep?.materials.has(m)) m.dispose();
  });
  bag.textures.forEach((t) => {
    if (!keep?.textures.has(t)) t.dispose();
  });
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  const bag: ResourceBag = {
    geometries: new Set(),
    materials: new Set(),
    textures: new Set(),
  };
  collectResources(root, bag);
  disposeResourceBag(bag);
}

function computeBarrelTipLocal(
  container: THREE.Object3D,
  axis: "x" | "z",
  positiveEnd: boolean,
): THREE.Vector3 {
  container.updateMatrixWorld(true);
  const invContainer = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const toContainer = new THREE.Matrix4();
  const v = new THREE.Vector3();

  let minA = Infinity;
  let maxA = -Infinity;

  container.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const posAttr = obj.geometry.getAttribute("position");
    if (!posAttr) return;
    toContainer.multiplyMatrices(invContainer, obj.matrixWorld);
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(toContainer);
      const a = axis === "x" ? v.x : v.z;
      if (a < minA) minA = a;
      if (a > maxA) maxA = a;
    }
  });

  if (!Number.isFinite(minA) || !Number.isFinite(maxA)) {
    return new THREE.Vector3(0, 0, -0.5);
  }

  const len = Math.max(maxA - minA, 0.001);
  const threshold = len * 0.035;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;

  container.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const posAttr = obj.geometry.getAttribute("position");
    if (!posAttr) return;
    toContainer.multiplyMatrices(invContainer, obj.matrixWorld);
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(toContainer);
      const a = axis === "x" ? v.x : v.z;
      const inTip = positiveEnd ? a >= maxA - threshold : a <= minA + threshold;
      if (inTip) {
        sumX += v.x;
        sumY += v.y;
        sumZ += v.z;
        count++;
      }
    }
  });

  if (count === 0) {
    return new THREE.Vector3(
      axis === "x" ? (positiveEnd ? maxA : minA) : 0,
      0,
      axis === "z" ? (positiveEnd ? maxA : minA) : 0,
    );
  }

  const pad = 0.015;
  return new THREE.Vector3(
    sumX / count + (axis === "x" ? (positiveEnd ? pad : -pad) : 0),
    sumY / count,
    sumZ / count + (axis === "z" ? (positiveEnd ? pad : -pad) : 0),
  );
}

interface WeaponRig {
  root: THREE.Group;
  muzzle: THREE.Object3D;
  papTrimMeshes: THREE.Mesh[];
  papMaterials: THREE.MeshStandardMaterial[];
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
}

function makeMat(
  color: number,
  roughness = 0.5,
  metalness = 0.35,
  emissive = 0x000000,
  emissiveIntensity = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Group,
  rTop: number,
  rBot: number,
  len: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  rx = Math.PI / 2,
  ry = 0,
  rz = 0,
  seg = 12,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(rTop, rBot, len, seg),
    mat,
  );
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function addPapRail(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  papTrimMeshes: THREE.Mesh[],
  papMaterials: THREE.MeshStandardMaterial[],
): void {
  const mat = makeMat(0x0ea5e9, 0.25, 0.7, 0x00e5ff, 0.0);
  const mesh = addBox(parent, w, h, d, x, y, z, mat);
  mesh.visible = false;
  papTrimMeshes.push(mesh);
  papMaterials.push(mat);
}

function addGlovedHand(parent: THREE.Group, x: number, y: number, z: number): void {
  const glove = makeMat(0x272a30, 0.75, 0.1);
  const sleeve = makeMat(0x3a4038, 0.85, 0.05);
  addBox(parent, 0.068, 0.068, 0.095, x, y, z, glove);
  addBox(parent, 0.072, 0.072, 0.14, x + 0.015, y - 0.02, z + 0.11, sleeve, 0.12, -0.08, 0);
}

function buildWeaponRig(id: WeaponId): WeaponRig {
  const root = new THREE.Group();
  const muzzle = new THREE.Object3D();
  const papTrimMeshes: THREE.Mesh[] = [];
  const papMaterials: THREE.MeshStandardMaterial[] = [];

  const gunmetal = makeMat(0x2f343b, 0.42, 0.72);
  const darkMetal = makeMat(0x1a1d22, 0.48, 0.68);
  const silver = makeMat(0xd5dbe3, 0.22, 0.88);
  const wood = makeMat(0x8d5730, 0.68, 0.08);
  const darkWood = makeMat(0x633b1e, 0.74, 0.06);
  const olive = makeMat(0x4f6142, 0.58, 0.22);
  const tactGrey = makeMat(0x4a515a, 0.46, 0.45);
  const polymer = makeMat(0x24272c, 0.65, 0.15);

  const basePos = new THREE.Vector3(0.27, -0.24, -0.44);
  const baseRot = new THREE.Euler(0, 0, 0);

  if (id === "usp") {
    basePos.set(0.24, -0.21, -0.42);
    // Slide + frame
    addBox(root, 0.044, 0.042, 0.24, 0, 0.02, -0.02, darkMetal);
    addBox(root, 0.04, 0.028, 0.21, 0, -0.008, -0.005, gunmetal);
    // Grip
    addBox(root, 0.036, 0.12, 0.056, 0, -0.065, 0.07, polymer, -0.24, 0, 0);
    // Silencer
    addCyl(root, 0.017, 0.017, 0.2, 0, 0.022, -0.23, darkMetal);
    // Sights
    addBox(root, 0.012, 0.014, 0.014, 0, 0.046, -0.125, silver);
    addBox(root, 0.024, 0.014, 0.014, 0, 0.046, 0.085, darkMetal);
    addPapRail(root, 0.048, 0.008, 0.18, 0, 0.043, -0.02, papTrimMeshes, papMaterials);
    addPapRail(root, 0.038, 0.006, 0.16, 0, 0.022, -0.23, papTrimMeshes, papMaterials);
    addGlovedHand(root, 0.0, -0.095, 0.1);
    muzzle.position.set(0, 0.022, -0.35);
  } else if (id === "deagle") {
    basePos.set(0.24, -0.22, -0.43);
    // Heavy chrome slide
    addBox(root, 0.056, 0.056, 0.28, 0, 0.024, -0.05, silver);
    // Barrel ridge & underlug
    addBox(root, 0.042, 0.024, 0.14, 0, 0.052, -0.11, silver);
    addBox(root, 0.044, 0.024, 0.21, 0, -0.01, -0.02, gunmetal);
    // Grip
    addBox(root, 0.042, 0.135, 0.068, 0, -0.072, 0.082, darkMetal, -0.26, 0, 0);
    // Sights
    addBox(root, 0.014, 0.016, 0.018, 0, 0.064, -0.17, darkMetal);
    addPapRail(root, 0.06, 0.009, 0.22, 0, 0.056, -0.05, papTrimMeshes, papMaterials);
    addGlovedHand(root, 0.0, -0.1, 0.12);
    muzzle.position.set(0, 0.026, -0.21);
  } else if (id === "p90") {
    basePos.set(0.24, -0.23, -0.42);
    // Bullpup body
    addBox(root, 0.068, 0.115, 0.42, 0, -0.015, 0.02, tactGrey);
    // Top transparent/dark horizontal mag
    addBox(root, 0.056, 0.032, 0.26, 0, 0.054, -0.02, darkMetal);
    // Barrel tip
    addCyl(root, 0.016, 0.016, 0.08, 0, 0.008, -0.22, darkMetal);
    // Sight arch
    addBox(root, 0.044, 0.048, 0.1, 0, 0.088, -0.08, polymer);
    addPapRail(root, 0.074, 0.009, 0.34, 0, 0.042, -0.01, papTrimMeshes, papMaterials);
    addGlovedHand(root, -0.02, -0.085, -0.06);
    addGlovedHand(root, 0.01, -0.09, 0.14);
    muzzle.position.set(0, 0.008, -0.28);
  } else if (id === "nova") {
    basePos.set(0.25, -0.24, -0.46);
    // Receiver
    addBox(root, 0.062, 0.082, 0.26, 0, 0.0, 0.02, darkMetal);
    // Wood stock
    addBox(root, 0.054, 0.085, 0.26, 0, -0.04, 0.25, wood, 0.14, 0, 0);
    // Long barrel + under-tube
    addCyl(root, 0.018, 0.018, 0.56, 0, 0.026, -0.34, gunmetal);
    addCyl(root, 0.015, 0.015, 0.42, 0, -0.012, -0.27, darkMetal);
    // Wood pump forend
    addBox(root, 0.058, 0.052, 0.18, 0, -0.016, -0.2, wood);
    addPapRail(root, 0.066, 0.008, 0.24, 0, 0.045, 0.02, papTrimMeshes, papMaterials);
    addGlovedHand(root, 0.0, -0.072, -0.2);
    muzzle.position.set(0, 0.026, -0.64);
  } else if (id === "m4a4") {
    basePos.set(0.26, -0.24, -0.46);
    // Receiver
    addBox(root, 0.058, 0.086, 0.28, 0, 0.0, 0.02, tactGrey);
    // Top picatinny rail
    addBox(root, 0.036, 0.016, 0.44, 0, 0.05, -0.08, darkMetal);
    // Shrouded quad-rail handguard
    addBox(root, 0.054, 0.064, 0.24, 0, 0.006, -0.22, darkMetal);
    // Barrel & flash hider
    addCyl(root, 0.012, 0.012, 0.24, 0, 0.012, -0.44, gunmetal);
    addCyl(root, 0.016, 0.014, 0.05, 0, 0.012, -0.56, darkMetal);
    // Front sight triangle
    addBox(root, 0.014, 0.048, 0.022, 0, 0.048, -0.39, darkMetal);
    // Curved-ish tactical mag
    addBox(root, 0.036, 0.17, 0.068, 0, -0.11, -0.04, gunmetal, 0.14, 0, 0);
    // Grip & stock
    addBox(root, 0.038, 0.115, 0.052, 0, -0.085, 0.12, polymer, -0.26, 0, 0);
    addBox(root, 0.05, 0.095, 0.22, 0, -0.015, 0.26, polymer);
    addPapRail(root, 0.062, 0.009, 0.42, 0, 0.058, -0.08, papTrimMeshes, papMaterials);
    addGlovedHand(root, -0.01, -0.055, -0.21);
    muzzle.position.set(0, 0.012, -0.6);
  } else if (id === "ak47") {
    basePos.set(0.26, -0.24, -0.47);
    // Steel receiver
    addBox(root, 0.058, 0.082, 0.3, 0, 0.0, 0.0, gunmetal);
    // Wood stock
    addBox(root, 0.05, 0.09, 0.26, 0, -0.024, 0.27, wood, 0.1, 0, 0);
    // Wood handguard
    addBox(root, 0.052, 0.068, 0.22, 0, 0.002, -0.24, wood);
    addBox(root, 0.044, 0.028, 0.18, 0, 0.042, -0.24, darkWood);
    // Gas tube & barrel
    addCyl(root, 0.012, 0.012, 0.32, 0, 0.012, -0.48, darkMetal);
    addCyl(root, 0.01, 0.01, 0.24, 0, 0.036, -0.4, darkMetal);
    // Slant muzzle brake
    addCyl(root, 0.016, 0.016, 0.048, 0, 0.012, -0.64, darkMetal);
    // Signature curved steel banana mag (2 segments)
    addBox(root, 0.038, 0.12, 0.072, 0, -0.09, -0.05, darkMetal, 0.18, 0, 0);
    addBox(root, 0.036, 0.11, 0.068, 0, -0.175, -0.085, darkMetal, 0.42, 0, 0);
    // Grip
    addBox(root, 0.038, 0.11, 0.052, 0, -0.08, 0.12, darkWood, -0.28, 0, 0);
    addPapRail(root, 0.064, 0.009, 0.28, 0, 0.048, 0.0, papTrimMeshes, papMaterials);
    addGlovedHand(root, -0.01, -0.055, -0.22);
    muzzle.position.set(0, 0.012, -0.67);
  } else if (id === "awp") {
    basePos.set(0.28, -0.25, -0.49);
    // Olive-green chassis
    addBox(root, 0.062, 0.095, 0.56, 0, -0.015, 0.04, olive);
    // Stock cutout rear
    addBox(root, 0.056, 0.092, 0.22, 0, -0.02, 0.34, olive);
    // Heavy black receiver + long barrel
    addBox(root, 0.048, 0.048, 0.26, 0, 0.044, -0.02, darkMetal);
    addCyl(root, 0.015, 0.018, 0.62, 0, 0.044, -0.45, darkMetal);
    // Muzzle brake
    addBox(root, 0.042, 0.032, 0.065, 0, 0.044, -0.78, darkMetal);
    // Big black sniper scope
    addBox(root, 0.022, 0.032, 0.022, 0, 0.078, -0.08, darkMetal);
    addBox(root, 0.022, 0.032, 0.022, 0, 0.078, 0.06, darkMetal);
    addCyl(root, 0.028, 0.024, 0.34, 0, 0.104, -0.02, darkMetal);
    addCyl(root, 0.036, 0.028, 0.07, 0, 0.104, -0.21, darkMetal);
    // Scope lens tint
    addCyl(root, 0.026, 0.026, 0.01, 0, 0.104, 0.15, makeMat(0x1f4b6e, 0.1, 0.9), Math.PI / 2);
    // Mag
    addBox(root, 0.038, 0.095, 0.082, 0, -0.08, -0.02, darkMetal);
    addPapRail(root, 0.068, 0.009, 0.48, 0, 0.034, -0.02, papTrimMeshes, papMaterials);
    addGlovedHand(root, -0.01, -0.06, -0.18);
    muzzle.position.set(0, 0.044, -0.82);
  } else {
    // Karambit knife
    basePos.set(0.24, -0.24, -0.4);
    baseRot.set(0.22, -0.45, 0.18);
    // Handle
    addBox(root, 0.028, 0.042, 0.14, 0, -0.02, 0.02, polymer, 0.2, 0, 0);
    // Finger ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.022, 0.006, 8, 16),
      darkMetal,
    );
    ring.position.set(0, -0.04, 0.095);
    ring.rotation.y = Math.PI / 2;
    ring.renderOrder = 20;
    ring.frustumCulled = false;
    root.add(ring);
    // Curved talon blade (3 angled segments)
    addBox(root, 0.008, 0.034, 0.085, 0, 0.008, -0.075, darkMetal, -0.28, 0, 0);
    addBox(root, 0.007, 0.026, 0.08, 0, -0.018, -0.142, darkMetal, -0.68, 0, 0);
    addBox(root, 0.005, 0.014, 0.052, 0, -0.062, -0.182, silver, -1.05, 0, 0);
    addGlovedHand(root, 0.0, -0.035, 0.035);
    muzzle.position.set(0, -0.04, -0.22);
  }

  root.add(muzzle);
  root.scale.setScalar(0.88);
  root.position.copy(basePos);
  root.rotation.copy(baseRot);

  return { root, muzzle, papTrimMeshes, papMaterials, basePos, baseRot };
}

export class WeaponViewModelSystem {
  public readonly viewScene: THREE.Scene;
  private readonly viewCamera: THREE.PerspectiveCamera;
  private readonly camera: THREE.Camera;
  private readonly pivot: THREE.Group;
  private readonly rimLight: THREE.PointLight;
  private readonly viewLights: THREE.Light[] = [];
  private readonly rigs: Map<WeaponId, WeaponRig> = new Map();
  private activeId: WeaponId = "usp";
  private papTier = 0;
  private scoped = false;
  private depthClearMode = false;
  private disposed = false;

  private bobPhase = 0;
  private idleTime = 0;
  private fireKick = 0;
  private firePitch = 0;
  private swayPosX = 0;
  private swayPosY = 0;
  private knifeSlashTimer = 0;
  private reloadTimer = 0;
  private reloadDuration = 1.5;
  private inspectTimer = 0;
  private equipTimer = 0;
  private readonly tmpWorld = new THREE.Vector3();

  constructor(camera: THREE.Camera) {
    this.camera = camera;
    this.pivot = new THREE.Group();
    this.pivot.renderOrder = 20;

    // Tight cool-silver rim light scoped strictly to the viewmodel so dark
    // gunmetal (M4A1-S / AK-47 / AWP) reads crisply even in shaded tunnels
    // without illuminating surrounding walls.
    this.rimLight = new THREE.PointLight(0xdce8ff, 1.35, 1.45, 2);
    this.rimLight.position.set(-0.22, 0.24, -0.32);
    this.pivot.add(this.rimLight);

    // Dedicated overlay scene + studio lighting for optional depth-cleared
    // second pass (zero wall clipping, full internal self-occlusion).
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(70, 16 / 9, 0.01, 10);
    const hemi = new THREE.HemisphereLight(0xf1f5ff, 0x625444, 1.2);
    const key = new THREE.DirectionalLight(0xfff5e4, 1.85);
    key.position.set(1.8, 2.8, 2.0);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.15);
    rim.position.set(-2.2, 1.4, -2.5);
    this.viewScene.add(hemi, key, rim);
    this.viewLights.push(hemi, key, rim);

    // Default mounting stays on camera so existing callers render identically.
    this.camera.add(this.pivot);

    const ids: WeaponId[] = [
      "usp",
      "deagle",
      "p90",
      "nova",
      "m4a4",
      "ak47",
      "awp",
      "knife",
    ];
    for (const id of ids) {
      const rig = buildWeaponRig(id);
      rig.root.visible = id === this.activeId;
      this.rigs.set(id, rig);
      this.pivot.add(rig.root);
    }

    // Asynchronously replace procedural M4 mesh with real CS2 M4A1-S GLB model
    void this.loadM4A1SGlb();
    // Asynchronously replace remaining procedural guns with real models from weapons_pack.glb
    void this.loadWeaponsPackGlb();
  }

  public getPivot(): THREE.Group {
    return this.pivot;
  }

  public setDepthClearMode(enabled: boolean): void {
    if (this.disposed || this.depthClearMode === enabled) return;
    this.depthClearMode = enabled;
    if (enabled) {
      this.camera.remove(this.pivot);
      this.viewScene.add(this.pivot);
    } else {
      this.viewScene.remove(this.pivot);
      this.camera.add(this.pivot);
    }
  }

  public renderOverlay(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (this.disposed) return;
    if (!this.depthClearMode) {
      this.setDepthClearMode(true);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      let dirty = false;
      if (this.viewCamera.aspect !== camera.aspect) {
        this.viewCamera.aspect = camera.aspect;
        dirty = true;
      }
      if (this.viewCamera.fov !== camera.fov) {
        this.viewCamera.fov = camera.fov;
        dirty = true;
      }
      if (dirty) {
        this.viewCamera.updateProjectionMatrix();
      }
    }
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.viewScene, this.viewCamera);
    renderer.autoClear = prevAutoClear;
  }

  private replaceRigWithGlbHolder(
    rig: WeaponRig,
    holder: THREE.Group,
    muzzleLocal: THREE.Vector3,
    basePos: [number, number, number],
    baseRot: [number, number, number],
  ): void {
    const keepNodes = new Set<THREE.Object3D>([rig.muzzle, ...rig.papTrimMeshes]);
    const keepBag: ResourceBag = {
      geometries: new Set(),
      materials: new Set(),
      textures: new Set(),
    };
    for (const node of keepNodes) {
      collectResources(node, keepBag);
    }

    const removedBag: ResourceBag = {
      geometries: new Set(),
      materials: new Set(),
      textures: new Set(),
    };
    const toRemove = rig.root.children.filter((c) => !keepNodes.has(c));
    for (const child of toRemove) {
      collectResources(child, removedBag);
      rig.root.remove(child);
    }
    disposeResourceBag(removedBag, keepBag);

    // Reset rig root cleanly so GLB framing never double-offsets or double-scales.
    rig.root.scale.setScalar(1);
    rig.basePos.set(basePos[0], basePos[1], basePos[2]);
    rig.baseRot.set(baseRot[0], baseRot[1], baseRot[2]);
    rig.root.position.copy(rig.basePos);
    rig.root.rotation.copy(rig.baseRot);

    // Attach muzzle inside the oriented GLB holder so flashes/tracers inherit
    // exact barrel alignment across recoil, sway, reload, and inspect animations.
    rig.muzzle.position.copy(muzzleLocal);
    holder.add(rig.muzzle);
    rig.root.add(holder);
  }

  private async loadWeaponsPackGlb(): Promise<void> {
    // Verified against weapons_pack.glb vertex silhouettes: every ThirdPerson*
    // node runs horizontally along X with its barrel/tip at -X (rotY = -PI/2 maps -X -> -Z).
    const mapping: Array<{
      weaponId: WeaponId;
      nodeName: string;
      targetLength: number;
      pos: [number, number, number];
      rot: [number, number, number];
      metalness: number;
      roughnessCap: number;
      rotYOffset?: number;
      rotZOffset?: number;
    }> = [
      {
        weaponId: "ak47",
        nodeName: "ThirdPersonAK47",
        targetLength: 0.92,
        pos: [0.22, -0.19, -0.45],
        rot: [0.02, 0.04, 0],
        metalness: 0.36,
        roughnessCap: 0.52,
      },
      {
        weaponId: "awp",
        nodeName: "ThirdPersonAWP",
        targetLength: 1.08,
        pos: [0.22, -0.19, -0.48],
        rot: [0.015, 0.035, 0],
        metalness: 0.36,
        roughnessCap: 0.5,
      },
      {
        weaponId: "deagle",
        nodeName: "ThirdPersonDesertEagle",
        targetLength: 0.36,
        pos: [0.2, -0.19, -0.4],
        rot: [0.02, 0.05, 0],
        metalness: 0.62,
        roughnessCap: 0.42,
      },
      {
        weaponId: "nova",
        nodeName: "ThirdPersonM1014",
        targetLength: 0.94,
        pos: [0.22, -0.19, -0.45],
        rot: [0.02, 0.04, 0],
        metalness: 0.36,
        roughnessCap: 0.52,
      },
      {
        weaponId: "p90",
        nodeName: "ThirdPersonMiniUzi",
        targetLength: 0.44,
        pos: [0.21, -0.2, -0.4],
        rot: [0.02, 0.05, 0],
        metalness: 0.56,
        roughnessCap: 0.46,
      },
      {
        weaponId: "usp",
        nodeName: "ThirdPersonM9",
        targetLength: 0.32,
        pos: [0.2, -0.19, -0.39],
        rot: [0.02, 0.05, 0],
        metalness: 0.58,
        roughnessCap: 0.44,
      },
      {
        weaponId: "knife",
        nodeName: "ThirdPersonKnife_01",
        targetLength: 0.34,
        pos: [0.21, -0.19, -0.36],
        rot: [0.08, 0.32, -0.32],
        metalness: 0.62,
        roughnessCap: 0.38,
      },
    ];

    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync("/models/weapons_pack.glb");
      if (this.disposed) {
        disposeObjectSubtree(gltf.scene);
        return;
      }
      gltf.scene.updateMatrixWorld(true);

      const usedBag: ResourceBag = {
        geometries: new Set(),
        materials: new Set(),
        textures: new Set(),
      };

      for (const spec of mapping) {
        const rig = this.rigs.get(spec.weaponId);
        if (!rig) continue;
        const srcNode = gltf.scene.getObjectByName(spec.nodeName);
        if (!srcNode) continue;

        const cloned = srcNode.clone(true);
        // Reset local transform so each weapon centers cleanly regardless of pack layout position.
        cloned.position.set(0, 0, 0);
        cloned.rotation.set(0, 0, 0);
        cloned.scale.set(1, 1, 1);
        cloned.updateMatrixWorld(true);

        const rawBox = new THREE.Box3().setFromObject(cloned);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        // Scale by barrel axis (X) so tall mags like MiniUzi don't shrink the gun.
        const barrelLen = rawSize.x > 0.001 ? rawSize.x : Math.max(rawSize.z, 0.001);
        const scale = spec.targetLength / barrelLen;
        cloned.scale.setScalar(scale);
        cloned.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3().setFromObject(cloned);
        const scaledCenter = new THREE.Vector3();
        const scaledSize = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        scaledBox.getSize(scaledSize);
        cloned.position.set(-scaledCenter.x, -scaledCenter.y, -scaledCenter.z);

        const holder = new THREE.Group();
        holder.add(cloned);
        // Compute muzzle socket in unrotated holder space before orienting barrel to -Z.
        const isXAxis = scaledSize.x >= scaledSize.z;
        const muzzleLocal = computeBarrelTipLocal(holder, isXAxis ? "x" : "z", false);

        const baseRotY = isXAxis ? -Math.PI / 2 : Math.PI;
        holder.rotation.set(
          0,
          baseRotY + (spec.rotYOffset ?? 0),
          spec.rotZOffset ?? 0,
        );
        holder.position.set(0, 0, 0);
        holder.renderOrder = 20;

        cloned.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.renderOrder = 20;
          obj.frustumCulled = false;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
              mat.metalness = Math.max(mat.metalness, spec.metalness);
              mat.roughness = Math.min(mat.roughness, spec.roughnessCap);
              mat.envMapIntensity = 1.35;
              if (mat.emissiveIntensity === 0) {
                mat.emissive.setHex(0x141921);
                mat.emissiveIntensity = 0.12;
              }
              mat.side = THREE.DoubleSide;
              mat.needsUpdate = true;
            }
          }
        });

        collectResources(holder, usedBag);
        this.replaceRigWithGlbHolder(rig, holder, muzzleLocal, spec.pos, spec.rot);
      }

      // Free the ~23 unused weapons/textures inside weapons_pack.glb immediately.
      const packBag: ResourceBag = {
        geometries: new Set(),
        materials: new Set(),
        textures: new Set(),
      };
      collectResources(gltf.scene, packBag);
      disposeResourceBag(packBag, usedBag);
    } catch {
      // Keep procedural fallbacks if GLB fails to load
    }
  }

  private async loadM4A1SGlb(): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync("/models/m4a1s.glb");
      if (this.disposed) {
        disposeObjectSubtree(gltf.scene);
        return;
      }
      const rig = this.rigs.get("m4a4");
      if (!rig) {
        disposeObjectSubtree(gltf.scene);
        return;
      }

      const model = gltf.scene;
      model.scale.setScalar(1);
      model.updateMatrixWorld(true);

      const rawBox = new THREE.Box3().setFromObject(model);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);
      const targetLength = 0.96;
      const barrelLen = rawSize.z > 0.001 ? rawSize.z : Math.max(rawSize.x, 0.001);
      model.scale.setScalar(targetLength / barrelLen);
      model.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      box.getCenter(center);

      // Center pivot in holder; M4A1S_CS2 silencer tip is at local +Z, so rotY = PI aims down -Z.
      model.position.set(-center.x, -center.y, -center.z);
      const holder = new THREE.Group();
      holder.add(model);
      const muzzleLocal = computeBarrelTipLocal(holder, "z", true);
      holder.rotation.set(0, Math.PI, 0);
      holder.position.set(0, 0, 0);
      holder.renderOrder = 20;

      model.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.renderOrder = 20;
        obj.frustumCulled = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
            // Authoring exports metallicFactor: 0 — restore gunmetal specular response.
            mat.metalness = Math.max(mat.metalness, 0.62);
            mat.envMapIntensity = 1.55;
            if (mat.emissiveIntensity === 0) {
              mat.emissive.setHex(0x131820);
              mat.emissiveIntensity = 0.16;
            }
            mat.needsUpdate = true;
          }
        }
      });

      this.replaceRigWithGlbHolder(
        rig,
        holder,
        muzzleLocal,
        [0.22, -0.19, -0.44],
        [0.025, 0.04, 0],
      );
    } catch {
      // Keep procedural fallback rig if GLB fails to load
    }
  }

  public setWeapon(id: WeaponId, papTier = 0): void {
    if (this.activeId !== id) {
      this.activeId = id;
      this.equipTimer = 0.24;
      this.reloadTimer = 0;
      this.inspectTimer = 0;
      this.knifeSlashTimer = 0;
      this.scoped = false;
    }
    this.papTier = papTier;
    for (const [wid, rig] of this.rigs.entries()) {
      rig.root.visible = wid === id && !(this.scoped && id === "awp");
      if (wid === id) {
        this.applyPapVisuals(rig, papTier);
      }
    }
  }

  private applyPapVisuals(rig: WeaponRig, tier: number): void {
    const show = tier >= 1;
    const color = tier >= 2 ? 0xff2ec4 : 0x00e5ff;
    const emissive = tier >= 2 ? 0xf59e0b : 0x00e5ff;
    const intensity = tier >= 2 ? 2.1 : 1.45;
    for (const mesh of rig.papTrimMeshes) {
      mesh.visible = show;
    }
    for (const mat of rig.papMaterials) {
      mat.color.setHex(color);
      mat.emissive.setHex(emissive);
      mat.emissiveIntensity = show ? intensity : 0;
    }
  }

  public setScoped(scoped: boolean): void {
    this.scoped = scoped;
    const active = this.rigs.get(this.activeId);
    if (active) {
      active.root.visible = !(this.scoped && this.activeId === "awp");
    }
  }

  public triggerFire(): void {
    if (this.activeId === "knife") {
      this.knifeSlashTimer = 0.34;
    } else {
      this.fireKick = Math.min(1, this.fireKick + 0.85);
      this.firePitch = Math.min(1, this.firePitch + 0.9);
      this.inspectTimer = 0;
    }
  }

  public triggerReload(duration: number): void {
    if (this.activeId === "knife") return;
    this.reloadDuration = Math.max(0.25, duration);
    this.reloadTimer = this.reloadDuration;
    this.inspectTimer = 0;
  }

  public cancelReload(): void {
    this.reloadTimer = 0;
  }

  public triggerInspect(): void {
    if (this.reloadTimer > 0) return;
    this.inspectTimer = this.activeId === "knife" ? 1.1 : 1.35;
  }

  public update(dt: number, state: ViewModelState): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.idleTime += safeDt;

    if (state.papTier !== undefined && state.papTier !== this.papTier) {
      this.papTier = state.papTier;
      const rig = this.rigs.get(this.activeId);
      if (rig) this.applyPapVisuals(rig, this.papTier);
    }

    const activeRig = this.rigs.get(this.activeId);
    if (!activeRig) return;

    activeRig.root.visible = !(this.scoped && this.activeId === "awp");

    // Decay transient springs.
    this.fireKick = Math.max(0, this.fireKick - safeDt * 9.5);
    this.firePitch = Math.max(0, this.firePitch - safeDt * 8.0);
    if (this.equipTimer > 0) this.equipTimer = Math.max(0, this.equipTimer - safeDt);
    if (this.reloadTimer > 0) this.reloadTimer = Math.max(0, this.reloadTimer - safeDt);
    if (this.knifeSlashTimer > 0) {
      this.knifeSlashTimer = Math.max(0, this.knifeSlashTimer - safeDt);
    }
    if (this.inspectTimer > 0) {
      this.inspectTimer = Math.max(0, this.inspectTimer - safeDt);
    }

    // Idle breathing + walk bob.
    const moveFactor = Math.min(1.25, state.moveSpeed / 5.5);
    const bobRate = state.sprinting ? 12.5 : 8.5;
    if (state.grounded && moveFactor > 0.05) {
      this.bobPhase += safeDt * bobRate * Math.max(0.45, moveFactor);
    }

    const idleX = Math.sin(this.idleTime * 1.45) * 0.003;
    const idleY = Math.cos(this.idleTime * 2.2) * 0.0035;
    const bobX = Math.cos(this.bobPhase) * 0.011 * moveFactor;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.012 * moveFactor;

    const rawSwayX =
      state.swayX !== undefined && Number.isFinite(state.swayX) ? state.swayX : 0;
    const rawSwayY =
      state.swayY !== undefined && Number.isFinite(state.swayY) ? state.swayY : 0;
    const targetSwayX = THREE.MathUtils.clamp(rawSwayX, -0.06, 0.06);
    const targetSwayY = THREE.MathUtils.clamp(rawSwayY, -0.05, 0.05);
    const swayLerp = 1 - Math.exp(-12 * safeDt);
    this.swayPosX = THREE.MathUtils.lerp(this.swayPosX, targetSwayX, swayLerp);
    this.swayPosY = THREE.MathUtils.lerp(this.swayPosY, targetSwayY, swayLerp);

    let offsetX = idleX + bobX - this.swayPosX * 0.75;
    let offsetY = idleY - bobY + this.swayPosY * 0.65;
    let offsetZ = 0;
    let rotX = this.swayPosY * 0.95;
    let rotY = -this.swayPosX * 1.15;
    let rotZ = -this.swayPosX * 0.65;

    // Sprint tilt.
    if (state.sprinting && state.moveSpeed > 2.2) {
      offsetX -= 0.04;
      offsetY -= 0.045;
      rotY += 0.34;
      rotX -= 0.14;
      rotZ += 0.16;
    }

    // Equip raise.
    if (this.equipTimer > 0) {
      const t = this.equipTimer / 0.24;
      offsetY -= t * 0.22;
      rotX -= t * 0.45;
    }

    // Recoil kickback + pitch rise.
    offsetZ += this.fireKick * (this.activeId === "awp" ? 0.11 : this.activeId === "nova" ? 0.095 : 0.052);
    offsetY += this.fireKick * 0.012;
    rotX += this.firePitch * (this.activeId === "deagle" ? 0.22 : this.activeId === "awp" ? 0.24 : 0.09);

    if (state.recoilPitch) rotX += state.recoilPitch * 0.4;
    if (state.recoilYaw) rotY += state.recoilYaw * 0.4;

    // Reload dip & roll.
    if (this.reloadTimer > 0) {
      const progress = 1 - this.reloadTimer / this.reloadDuration;
      const curve = Math.sin(progress * Math.PI);
      offsetY -= curve * 0.18;
      offsetX -= curve * 0.04;
      rotX -= curve * 0.55;
      rotZ += curve * 0.38;
    }

    // Knife slash arc.
    if (this.knifeSlashTimer > 0) {
      const p = 1 - this.knifeSlashTimer / 0.34;
      const arc = Math.sin(p * Math.PI);
      offsetX -= arc * 0.28;
      offsetY += Math.sin(p * Math.PI * 2) * 0.06;
      offsetZ -= arc * 0.12;
      rotY += arc * 0.95;
      rotZ += arc * 0.85;
    }

    // Inspect spin.
    if (this.inspectTimer > 0) {
      const total = this.activeId === "knife" ? 1.1 : 1.35;
      const p = 1 - this.inspectTimer / total;
      const s = Math.sin(p * Math.PI);
      if (this.activeId === "knife") {
        rotZ += p * Math.PI * 2;
        offsetY += s * 0.04;
      } else {
        rotY -= s * 0.72;
        rotZ += s * 0.52;
        offsetX -= s * 0.06;
        offsetY += s * 0.05;
      }
    }

    activeRig.root.position.set(
      activeRig.basePos.x + offsetX,
      activeRig.basePos.y + offsetY,
      activeRig.basePos.z + offsetZ,
    );
    activeRig.root.rotation.set(
      activeRig.baseRot.x + rotX,
      activeRig.baseRot.y + rotY,
      activeRig.baseRot.z + rotZ,
    );

    // Subtle Pack-a-Punch pulse.
    if (this.papTier >= 1) {
      const pulse =
        (this.papTier >= 2 ? 1.9 : 1.3) + Math.sin(this.idleTime * 6.5) * 0.45;
      for (const mat of activeRig.papMaterials) {
        mat.emissiveIntensity = pulse;
      }
    }
  }

  public getMuzzleWorldPos(out: THREE.Vector3): THREE.Vector3 {
    const activeRig = this.rigs.get(this.activeId);
    if (!activeRig) {
      return this.camera.getWorldPosition(out);
    }
    if (this.scoped && this.activeId === "awp") {
      this.camera.getWorldPosition(out);
      this.camera.getWorldDirection(this.tmpWorld);
      out.addScaledVector(this.tmpWorld, 0.7);
      return out;
    }
    if (this.depthClearMode) {
      this.viewScene.updateMatrixWorld(true);
      activeRig.muzzle.getWorldPosition(out);
      this.camera.updateMatrixWorld(true);
      return out.applyMatrix4(this.camera.matrixWorld);
    }
    activeRig.root.updateMatrixWorld(true);
    return activeRig.muzzle.getWorldPosition(out);
  }

  public dispose(): void {
    this.disposed = true;
    this.camera.remove(this.pivot);
    this.viewScene.remove(this.pivot);
    disposeObjectSubtree(this.pivot);
    this.rimLight.dispose();
    for (const light of this.viewLights) {
      this.viewScene.remove(light);
      light.dispose();
    }
    this.viewLights.length = 0;
    this.rigs.clear();
  }
}
