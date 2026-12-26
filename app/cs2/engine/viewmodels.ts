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
  private readonly camera: THREE.Camera;
  private readonly pivot: THREE.Group;
  private readonly rigs: Map<WeaponId, WeaponRig> = new Map();
  private activeId: WeaponId = "usp";
  private papTier = 0;
  private scoped = false;

  private bobPhase = 0;
  private idleTime = 0;
  private fireKick = 0;
  private firePitch = 0;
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

  private async loadWeaponsPackGlb(): Promise<void> {
    const mapping: Array<{
      weaponId: WeaponId;
      nodeName: string;
      targetLength: number;
      pos: [number, number, number];
      rotYOffset?: number;
      rotZOffset?: number;
    }> = [
      { weaponId: "ak47", nodeName: "ThirdPersonAK47", targetLength: 1.02, pos: [0.2, -0.17, -0.44] },
      { weaponId: "awp", nodeName: "ThirdPersonAWP", targetLength: 1.18, pos: [0.19, -0.16, -0.46] },
      { weaponId: "deagle", nodeName: "ThirdPersonDesertEagle", targetLength: 0.48, pos: [0.2, -0.18, -0.38] },
      { weaponId: "nova", nodeName: "ThirdPersonM1014", targetLength: 1.04, pos: [0.2, -0.17, -0.44] },
      { weaponId: "p90", nodeName: "ThirdPersonMiniUzi", targetLength: 0.58, pos: [0.2, -0.17, -0.38] },
      { weaponId: "usp", nodeName: "ThirdPersonM9", targetLength: 0.44, pos: [0.2, -0.18, -0.38] },
      { weaponId: "knife", nodeName: "ThirdPersonKnife_01", targetLength: 0.46, pos: [0.21, -0.17, -0.32], rotZOffset: -0.35 },
    ];

    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync("/models/weapons_pack.glb");
      gltf.scene.updateMatrixWorld(true);

      for (const spec of mapping) {
        const rig = this.rigs.get(spec.weaponId);
        if (!rig) continue;
        const srcNode = gltf.scene.getObjectByName(spec.nodeName);
        if (!srcNode) continue;

        const cloned = srcNode.clone(true);
        // Reset local transform so each weapon centers cleanly regardless of pack layout position
        cloned.position.set(0, 0, 0);
        cloned.rotation.set(0, 0, 0);
        cloned.scale.set(1, 1, 1);
        cloned.updateMatrixWorld(true);

        const rawBox = new THREE.Box3().setFromObject(cloned);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
        const scale = spec.targetLength / maxDim;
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
        // Orient longest horizontal axis down -Z (barrel forward — pack meshes face opposite of default)
        const baseRotY =
          scaledSize.x > scaledSize.z ? -Math.PI / 2 : Math.PI;
        holder.rotation.set(
          0.02,
          baseRotY + (spec.rotYOffset ?? 0),
          spec.rotZOffset ?? 0,
        );
        holder.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        holder.renderOrder = 20;

        cloned.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.renderOrder = 20;
          obj.frustumCulled = false;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
              mat.side = THREE.DoubleSide;
              mat.needsUpdate = true;
            }
          }
        });

        const keep = new Set<THREE.Object3D>([rig.muzzle, ...rig.papTrimMeshes]);
        const toRemove = rig.root.children.filter((c) => !keep.has(c));
        for (const child of toRemove) {
          rig.root.remove(child);
        }
        rig.root.add(holder);
        rig.muzzle.position.set(
          spec.pos[0] - 0.02,
          spec.pos[1] + 0.05,
          spec.pos[2] - spec.targetLength * 0.48,
        );
      }
    } catch {
      // Keep procedural fallbacks if GLB fails to load
    }
  }

  private async loadM4A1SGlb(): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync("/models/m4a1s.glb");
      const rig = this.rigs.get("m4a4");
      if (!rig) return;

      const model = gltf.scene;
      // Scale raw FBX/Sketchfab centimeters into crisp CS2 FPS viewmodel framing
      model.scale.setScalar(0.88);
      model.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);

      // Center pivot and orient barrel forward (-Z) for CS2 first-person view
      model.position.set(-center.x, -center.y, -center.z);
      const holder = new THREE.Group();
      holder.add(model);
      holder.rotation.set(0.03, Math.PI - 0.04, 0);
      holder.position.set(0.21, -0.17, -0.45);
      holder.renderOrder = 20;

      model.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.renderOrder = 20;
        obj.frustumCulled = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
            mat.envMapIntensity = 1.2;
            mat.needsUpdate = true;
          }
        }
      });

      // Clear procedural boxes inside m4a4 rig (keep muzzle marker & PaP trim)
      const keep = new Set<THREE.Object3D>([rig.muzzle, ...rig.papTrimMeshes]);
      const toRemove = rig.root.children.filter((c) => !keep.has(c));
      for (const child of toRemove) {
        rig.root.remove(child);
      }
      rig.root.add(holder);
      rig.muzzle.position.set(0.19, -0.1, -0.45 - size.z * 0.5);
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

    let offsetX = idleX + bobX;
    let offsetY = idleY - bobY;
    let offsetZ = 0;
    let rotX = 0;
    let rotY = 0;
    let rotZ = 0;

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
    activeRig.root.updateMatrixWorld(true);
    return activeRig.muzzle.getWorldPosition(out);
  }

  public dispose(): void {
    this.camera.remove(this.pivot);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.pivot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => materials.add(m));
        } else {
          materials.add(obj.material);
        }
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    this.rigs.clear();
  }
}
