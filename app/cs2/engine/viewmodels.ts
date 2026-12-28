import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { WeaponId } from "./types.ts";

export interface ViewModelState {
  moveSpeed: number;
  sprinting: boolean;
  tacticalSprint?: boolean;
  grounded: boolean;
  aimBlend?: number;
  recoilPitch?: number;
  recoilYaw?: number;
  papTier?: number;
  swayX?: number;
  swayY?: number;
}

interface WeaponRig {
  root: THREE.Group;
  muzzle: THREE.Object3D;
  papTrimMeshes: THREE.Mesh[];
  papMaterials: THREE.MeshStandardMaterial[];
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  sightHeight: number;
}

const SIGHT_HEIGHT: Record<WeaponId, number> = {
  usp: 0.056,
  deagle: 0.075,
  p90: 0.132,
  nova: 0.065,
  m4a4: 0.076,
  ak47: 0.074,
  awp: 0.106,
  knife: 0,
};

interface SharedWeaponAssets {
  boxGeo: THREE.BoxGeometry;
  roundedBoxGeo: THREE.BufferGeometry;
  cylGeo: THREE.CylinderGeometry;
  cylLowGeo: THREE.CylinderGeometry;
  ringGeo: THREE.TorusGeometry;
  gunmetal: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  brushedSteel: THREE.MeshStandardMaterial;
  silver: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  olive: THREE.MeshStandardMaterial;
  tactGrey: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  opticGlass: THREE.MeshStandardMaterial;
  scopeGlass: THREE.MeshStandardMaterial;
  redDot: THREE.MeshBasicMaterial;
  whiteDot: THREE.MeshBasicMaterial;
  glove: THREE.MeshStandardMaterial;
  gloveAccent: THREE.MeshStandardMaterial;
  sleeve: THREE.MeshStandardMaterial;
  sleeveTrim: THREE.MeshStandardMaterial;
}

function makeStd(
  color: number,
  roughness: number,
  metalness: number,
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

function createSharedAssets(): SharedWeaponAssets {
  return {
    boxGeo: new THREE.BoxGeometry(1, 1, 1),
    roundedBoxGeo: new RoundedBoxGeometry(1, 1, 1, 2, 0.22),
    cylGeo: new THREE.CylinderGeometry(1, 1, 1, 14),
    cylLowGeo: new THREE.CylinderGeometry(1, 1, 1, 8),
    ringGeo: new THREE.TorusGeometry(0.022, 0.006, 8, 18),
    gunmetal: makeStd(0x2c323b, 0.38, 0.78),
    darkMetal: makeStd(0x181c22, 0.44, 0.72),
    brushedSteel: makeStd(0x6d7682, 0.28, 0.86),
    silver: makeStd(0xcfd6df, 0.2, 0.92),
    wood: makeStd(0x8e562f, 0.64, 0.06),
    darkWood: makeStd(0x5c361b, 0.7, 0.06),
    olive: makeStd(0x4b5c42, 0.56, 0.16),
    tactGrey: makeStd(0x434a54, 0.42, 0.52),
    polymer: makeStd(0x20242a, 0.62, 0.14),
    rubber: makeStd(0x17191d, 0.82, 0.06),
    brass: makeStd(0xc8a35a, 0.34, 0.82),
    opticGlass: new THREE.MeshStandardMaterial({
      color: 0x719bb0, roughness: 0.19, transparent: true, opacity: 0.19, depthWrite: false,
    }),
    scopeGlass: makeStd(0x1d4d75, 0.06, 0.94, 0x102c48, 0.35),
    redDot: new THREE.MeshBasicMaterial({ color: 0xff3b4a }),
    whiteDot: new THREE.MeshBasicMaterial({ color: 0xf4f7fb }),
    glove: makeStd(0x23272e, 0.74, 0.08),
    gloveAccent: makeStd(0x3a404a, 0.62, 0.18),
    sleeve: makeStd(0x384148, 0.86, 0.04),
    sleeveTrim: makeStd(0x262d33, 0.8, 0.08),
  };
}

function disposeSharedAssets(assets: SharedWeaponAssets): void {
  for (const val of Object.values(assets)) {
    if (val instanceof THREE.BufferGeometry || val instanceof THREE.Material) {
      val.dispose();
    }
  }
}

function addBox(
  parent: THREE.Group,
  assets: SharedWeaponAssets,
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
  geometry: THREE.BufferGeometry = assets.boxGeo,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Group,
  assets: SharedWeaponAssets,
  r: number,
  len: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  rx = Math.PI / 2,
  ry = 0,
  rz = 0,
  lowPoly = false,
): THREE.Mesh {
  const mesh = new THREE.Mesh(lowPoly ? assets.cylLowGeo : assets.cylGeo, mat);
  mesh.scale.set(r, len, r);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function addPicatinnyRail(
  parent: THREE.Group,
  assets: SharedWeaponAssets,
  x: number,
  y: number,
  zStart: number,
  zEnd: number,
  width: number,
  teethCount: number,
): void {
  const len = Math.abs(zEnd - zStart);
  const zMid = (zStart + zEnd) / 2;
  addBox(parent, assets, width, 0.01, len, x, y, zMid, assets.darkMetal);
  const step = len / Math.max(1, teethCount);
  for (let i = 0; i < teethCount; i++) {
    const tz = Math.min(zStart, zEnd) + (i + 0.5) * step;
    addBox(parent, assets, width * 1.04, 0.005, step * 0.45, x, y + 0.006, tz, assets.gunmetal);
  }
}

function addPapRail(
  parent: THREE.Group,
  assets: SharedWeaponAssets,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  papTrimMeshes: THREE.Mesh[],
  papMaterials: THREE.MeshStandardMaterial[],
): void {
  const mat = makeStd(0x0ea5e9, 0.25, 0.7, 0x00e5ff, 0.0);
  const mesh = addBox(parent, assets, w, h, d, x, y, z, mat);
  mesh.visible = false;
  papTrimMeshes.push(mesh);
  papMaterials.push(mat);
}

/** Articulated gloved tactical hand + wrist cuff + sleeve angled toward the player. */
function addTacticalHand(
  parent: THREE.Group,
  assets: SharedWeaponAssets,
  x: number,
  y: number,
  z: number,
  side: "right" | "left",
): void {
  const dir = side === "right" ? 1 : -1;
  addBox(parent, assets, 0.064, 0.056, 0.088, x, y, z, assets.glove, 0.08, dir * -0.06, 0, assets.roundedBoxGeo);
  for (let finger = 0; finger < 4; finger++) {
    const fingerX = x + (finger - 1.5) * 0.015;
    addBox(parent, assets, 0.013, 0.018, 0.032, fingerX, y + 0.023, z - 0.026, assets.gloveAccent,
      -0.24, 0, 0, assets.roundedBoxGeo);
  }
  // Thumb wrapping inward
  addBox(
    parent,
    assets,
    0.02,
    0.02,
    0.056,
    x - dir * 0.032,
    y + 0.018,
    z - 0.016,
    assets.glove,
    -0.18,
    dir * 0.28,
    0,
    assets.roundedBoxGeo,
  );
  // Wrist cuff strap
  addBox(parent, assets, 0.068, 0.062, 0.034, x + dir * 0.008, y - 0.008, z + 0.056, assets.sleeveTrim,
    0.14, dir * -0.08, 0, assets.roundedBoxGeo);
  // Tactical sleeve extending back toward shoulder
  addBox(
    parent,
    assets,
    0.078,
    0.076,
    0.22,
    x + dir * (side === "left" ? 0.055 : 0.028),
    y - 0.036,
    z + 0.17,
    assets.sleeve,
    0.18,
    dir * (side === "left" ? -0.34 : -0.14),
    0,
    assets.roundedBoxGeo,
  );
}

/** Compact holographic / red-dot optic with tinted glass & glowing center dot. */
function addHoloSight(
  parent: THREE.Group,
  assets: SharedWeaponAssets,
  x: number,
  y: number,
  z: number,
): void {
  // Base mount
  addBox(parent, assets, 0.038, 0.014, 0.074, x, y, z, assets.darkMetal);
  // Protective hood frame
  addBox(parent, assets, 0.038, 0.006, 0.056, x, y + 0.044, z - 0.002, assets.gunmetal);
  addBox(parent, assets, 0.006, 0.036, 0.056, x - 0.016, y + 0.024, z - 0.002, assets.gunmetal);
  addBox(parent, assets, 0.006, 0.036, 0.056, x + 0.016, y + 0.024, z - 0.002, assets.gunmetal);
  // Tinted lens & glowing reticle dot
  addBox(parent, assets, 0.026, 0.028, 0.004, x, y + 0.024, z - 0.008, assets.opticGlass);
  addBox(parent, assets, 0.004, 0.004, 0.005, x, y + 0.024, z - 0.005, assets.redDot);
}

function buildWeaponRig(id: WeaponId, assets: SharedWeaponAssets): WeaponRig {
  const root = new THREE.Group();
  const muzzle = new THREE.Object3D();
  const papTrimMeshes: THREE.Mesh[] = [];
  const papMaterials: THREE.MeshStandardMaterial[] = [];

  const basePos = new THREE.Vector3(0.26, -0.22, -0.44);
  const baseRot = new THREE.Euler(0.01, 0.035, 0);

  if (id === "usp") {
    // CS2 USP-S Suppressed Tactical Pistol
    basePos.set(0.22, -0.2, -0.4);
    baseRot.set(0.015, 0.045, 0);
    // Two-tone slide + beveled top
    addBox(root, assets, 0.042, 0.036, 0.23, 0, 0.022, -0.02, assets.gunmetal);
    addBox(root, assets, 0.032, 0.01, 0.22, 0, 0.042, -0.02, assets.brushedSteel);
    // Slide rear serrations
    for (let i = 0; i < 4; i++) {
      addBox(root, assets, 0.044, 0.022, 0.005, 0, 0.022, 0.046 + i * 0.011, assets.darkMetal);
    }
    // Lower polymer frame + under-rail
    addBox(root, assets, 0.038, 0.026, 0.215, 0, -0.005, -0.01, assets.polymer);
    addBox(root, assets, 0.028, 0.01, 0.08, 0, -0.02, -0.08, assets.darkMetal);
    // Trigger guard & trigger
    addBox(root, assets, 0.026, 0.005, 0.054, 0, -0.038, 0.002, assets.polymer);
    addBox(root, assets, 0.022, 0.024, 0.006, 0, -0.026, -0.022, assets.polymer);
    addBox(root, assets, 0.008, 0.018, 0.007, 0, -0.024, 0.016, assets.darkMetal, 0.35);
    // Contoured grip & mag baseplate
    addBox(root, assets, 0.036, 0.125, 0.054, 0, -0.068, 0.072, assets.rubber, -0.24, 0, 0);
    addBox(root, assets, 0.038, 0.014, 0.058, 0, -0.128, 0.088, assets.darkMetal, -0.24, 0, 0);
    // Threaded collar + matte suppressor
    addCyl(root, assets, 0.019, 0.022, 0, 0.022, -0.145, assets.brushedSteel);
    addCyl(root, assets, 0.0175, 0.21, 0, 0.022, -0.258, assets.darkMetal);
    addCyl(root, assets, 0.014, 0.008, 0, 0.022, -0.365, assets.gunmetal);
    // Raised white-dot suppressor sights
    addBox(root, assets, 0.012, 0.014, 0.012, 0, 0.052, -0.122, assets.darkMetal);
    addBox(root, assets, 0.005, 0.005, 0.004, 0, 0.054, -0.115, assets.whiteDot);
    for (const side of [-1, 1]) {
      addBox(root, assets, 0.009, 0.014, 0.014, side * 0.0095, 0.052, 0.082, assets.darkMetal);
    }
    addBox(root, assets, 0.004, 0.004, 0.004, -0.008, 0.054, 0.09, assets.whiteDot);
    addBox(root, assets, 0.004, 0.004, 0.004, 0.008, 0.054, 0.09, assets.whiteDot);

    addPapRail(root, assets, 0.046, 0.008, 0.18, 0, 0.047, -0.02, papTrimMeshes, papMaterials);
    addPapRail(root, assets, 0.036, 0.006, 0.16, 0, 0.022, -0.258, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, 0.01, -0.095, 0.1, "right");
    addTacticalHand(root, assets, -0.026, -0.1, 0.082, "left");
    muzzle.position.set(0, 0.022, -0.38);
  } else if (id === "deagle") {
    // CS2 Desert Eagle Heavy Brushed Chrome
    basePos.set(0.22, -0.21, -0.41);
    baseRot.set(0.015, 0.045, 0);
    // Heavy beveled silver slide & triangular barrel shroud
    addBox(root, assets, 0.054, 0.048, 0.285, 0, 0.022, -0.05, assets.silver);
    addBox(root, assets, 0.038, 0.02, 0.175, 0, 0.05, -0.1, assets.silver);
    addBox(root, assets, 0.026, 0.008, 0.14, 0, 0.061, -0.105, assets.brushedSteel);
    // Machined side recesses & ejection port
    addBox(root, assets, 0.056, 0.014, 0.075, 0, 0.026, 0.015, assets.darkMetal);
    addBox(root, assets, 0.057, 0.008, 0.09, 0, 0.018, -0.115, assets.brushedSteel);
    // Slide rear serrations
    for (let i = 0; i < 4; i++) {
      addBox(root, assets, 0.056, 0.026, 0.006, 0, 0.02, 0.055 + i * 0.011, assets.darkMetal);
    }
    // Lower frame & heavy recoil underlug
    addBox(root, assets, 0.044, 0.026, 0.22, 0, -0.012, -0.025, assets.gunmetal);
    // Trigger guard & trigger
    addBox(root, assets, 0.03, 0.006, 0.062, 0, -0.046, 0.01, assets.gunmetal);
    addBox(root, assets, 0.026, 0.026, 0.007, 0, -0.032, -0.018, assets.gunmetal);
    addBox(root, assets, 0.009, 0.022, 0.008, 0, -0.03, 0.022, assets.darkMetal, 0.3);
    // Deep rubberized grip + silver mag base
    addBox(root, assets, 0.042, 0.135, 0.068, 0, -0.078, 0.084, assets.rubber, -0.25, 0, 0);
    addBox(root, assets, 0.044, 0.014, 0.072, 0, -0.144, 0.1, assets.brushedSteel, -0.25, 0, 0);
    // Iron sights + muzzle bore hint
    addBox(root, assets, 0.014, 0.016, 0.018, 0, 0.068, -0.175, assets.darkMetal);
    addBox(root, assets, 0.028, 0.01, 0.016, 0, 0.068, 0.078, assets.darkMetal);
    for (const side of [-1, 1]) {
      addBox(root, assets, 0.009, 0.012, 0.016, side * 0.0105, 0.076, 0.078, assets.darkMetal);
    }
    addCyl(root, assets, 0.012, 0.016, 0, 0.026, -0.196, assets.darkMetal);

    addPapRail(root, assets, 0.058, 0.009, 0.22, 0, 0.064, -0.05, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, 0.012, -0.105, 0.115, "right");
    addTacticalHand(root, assets, -0.028, -0.11, 0.095, "left");
    muzzle.position.set(0, 0.026, -0.215);
  } else if (id === "p90") {
    // CS2 P90 Bullpup SMG
    basePos.set(0.24, -0.22, -0.4);
    // Bullpup polymer chassis
    addBox(root, assets, 0.064, 0.11, 0.42, 0, -0.015, 0.02, assets.tactGrey);
    addBox(root, assets, 0.056, 0.045, 0.22, 0, -0.02, 0.18, assets.polymer);
    // Signature top horizontal magazine with brass hint
    addBox(root, assets, 0.056, 0.028, 0.27, 0, 0.052, -0.02, assets.darkMetal);
    addBox(root, assets, 0.042, 0.012, 0.19, 0, 0.052, -0.04, assets.brass);
    // Upper optic arch & holographic reticle
    addBox(root, assets, 0.042, 0.046, 0.095, 0, 0.088, -0.08, assets.polymer);
    addHoloSight(root, assets, 0, 0.108, -0.08);
    // Recessed barrel tip & flash hider
    addCyl(root, assets, 0.014, 0.09, 0, 0.008, -0.225, assets.gunmetal);
    addCyl(root, assets, 0.017, 0.032, 0, 0.008, -0.27, assets.darkMetal);
    // Rear rubber buttpad
    addBox(root, assets, 0.066, 0.116, 0.022, 0, -0.016, 0.235, assets.rubber);

    addPapRail(root, assets, 0.07, 0.009, 0.32, 0, 0.04, -0.01, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, -0.02, -0.085, -0.09, "left");
    addTacticalHand(root, assets, 0.012, -0.088, 0.12, "right");
    muzzle.position.set(0, 0.008, -0.29);
  } else if (id === "nova") {
    // CS2 Nova Tactical Pump Shotgun
    basePos.set(0.24, -0.23, -0.46);
    // Brushed receiver & ejection port
    addBox(root, assets, 0.058, 0.08, 0.25, 0, 0.0, 0.02, assets.gunmetal);
    addBox(root, assets, 0.06, 0.028, 0.085, 0.002, 0.012, -0.02, assets.brushedSteel);
    // Top sight rail & front bead
    addPicatinnyRail(root, assets, 0, 0.044, -0.08, 0.1, 0.032, 6);
    // Classic walnut stock & recoil pad
    addBox(root, assets, 0.052, 0.082, 0.26, 0, -0.038, 0.24, assets.wood, 0.14, 0, 0);
    addBox(root, assets, 0.054, 0.092, 0.022, 0, -0.058, 0.365, assets.rubber, 0.14, 0, 0);
    // Long barrel + under-tube mag + barrel clamp
    addCyl(root, assets, 0.0165, 0.58, 0, 0.026, -0.35, assets.gunmetal);
    addCyl(root, assets, 0.014, 0.44, 0, -0.014, -0.28, assets.darkMetal);
    addBox(root, assets, 0.036, 0.056, 0.022, 0, 0.006, -0.42, assets.darkMetal);
    addBox(root, assets, 0.011, 0.035, 0.016, 0, 0.043, -0.615, assets.darkMetal);
    addBox(root, assets, 0.006, 0.009, 0.009, 0, 0.064, -0.615, assets.whiteDot);
    for (const side of [-1, 1]) {
      addBox(root, assets, 0.007, 0.018, 0.014, side * 0.010, 0.059, 0.076, assets.darkMetal);
    }
    // Ribbed wood pump forend
    addBox(root, assets, 0.056, 0.052, 0.185, 0, -0.016, -0.21, assets.wood);
    for (let i = 0; i < 4; i++) {
      addBox(root, assets, 0.059, 0.042, 0.01, 0, -0.016, -0.275 + i * 0.042, assets.darkWood);
    }

    addPapRail(root, assets, 0.064, 0.008, 0.24, 0, 0.048, 0.02, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, -0.012, -0.066, -0.21, "left");
    addTacticalHand(root, assets, 0.012, -0.068, 0.14, "right");
    muzzle.position.set(0, 0.026, -0.66);
  } else if (id === "m4a4") {
    // CS2 M4A1-S / M4 Tactical Suppressed Carbine
    basePos.set(0.24, -0.22, -0.46);
    baseRot.set(0.015, 0.038, 0);
    // Upper & lower receiver with dust cover / brass deflector
    addBox(root, assets, 0.054, 0.048, 0.26, 0, 0.018, 0.01, assets.gunmetal);
    addBox(root, assets, 0.05, 0.042, 0.23, 0, -0.02, 0.02, assets.darkMetal);
    addBox(root, assets, 0.012, 0.022, 0.075, 0.028, 0.014, -0.01, assets.brushedSteel);
    // Charging handle at rear of upper receiver
    addBox(root, assets, 0.048, 0.012, 0.024, 0, 0.046, 0.12, assets.darkMetal);
    // Full top Picatinny rail + holographic red-dot optic
    addPicatinnyRail(root, assets, 0, 0.046, -0.31, 0.11, 0.032, 14);
    addHoloSight(root, assets, 0, 0.052, 0.01);
    // Shrouded quad-rail handguard + angled foregrip
    addBox(root, assets, 0.05, 0.056, 0.25, 0, 0.008, -0.235, assets.darkMetal);
    addBox(root, assets, 0.056, 0.024, 0.16, 0, 0.008, -0.23, assets.rubber);
    addBox(root, assets, 0.03, 0.048, 0.042, 0, -0.04, -0.25, assets.polymer, 0.35, 0, 0);
    // Free-floating barrel + triangular front sight + long suppressor
    addCyl(root, assets, 0.011, 0.14, 0, 0.012, -0.41, assets.gunmetal);
    addBox(root, assets, 0.014, 0.044, 0.022, 0, 0.046, -0.375, assets.darkMetal);
    addCyl(root, assets, 0.0185, 0.024, 0, 0.012, -0.48, assets.brushedSteel);
    addCyl(root, assets, 0.0175, 0.22, 0, 0.012, -0.595, assets.darkMetal);
    addCyl(root, assets, 0.014, 0.008, 0, 0.012, -0.708, assets.gunmetal);
    // Slightly curved STANAG tactical magazine
    addBox(root, assets, 0.034, 0.11, 0.064, 0, -0.088, -0.055, assets.gunmetal, 0.12, 0, 0);
    addBox(root, assets, 0.032, 0.08, 0.062, 0, -0.155, -0.072, assets.darkMetal, 0.26, 0, 0);
    // Trigger guard, pistol grip & adjustable crane stock
    addBox(root, assets, 0.024, 0.006, 0.052, 0, -0.052, 0.035, assets.darkMetal);
    addBox(root, assets, 0.036, 0.115, 0.05, 0, -0.086, 0.108, assets.rubber, -0.27, 0, 0);
    addCyl(root, assets, 0.016, 0.2, 0, 0.012, 0.21, assets.gunmetal);
    addBox(root, assets, 0.048, 0.095, 0.14, 0, -0.008, 0.275, assets.polymer);
    addBox(root, assets, 0.05, 0.102, 0.02, 0, -0.012, 0.348, assets.rubber);

    addPapRail(root, assets, 0.06, 0.009, 0.42, 0, 0.056, -0.08, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, -0.014, -0.058, -0.24, "left");
    addTacticalHand(root, assets, 0.012, -0.09, 0.12, "right");
    muzzle.position.set(0, 0.012, -0.725);
  } else if (id === "ak47") {
    // CS2 Classic AK-47 Rifle
    basePos.set(0.24, -0.22, -0.46);
    baseRot.set(0.015, 0.038, 0);
    // Stamped steel receiver + ribbed top dust cover + selector lever
    addBox(root, assets, 0.056, 0.068, 0.29, 0, -0.005, 0.0, assets.gunmetal);
    addBox(root, assets, 0.048, 0.028, 0.24, 0, 0.034, 0.015, assets.darkMetal);
    addBox(root, assets, 0.008, 0.016, 0.11, 0.031, 0.002, 0.02, assets.brushedSteel, 0.06);
    // Right-side bolt carrier & charging handle knob
    addBox(root, assets, 0.024, 0.012, 0.014, 0.038, 0.02, -0.045, assets.brushedSteel);
    // Classic warm laminated walnut stock + steel buttplate
    addBox(root, assets, 0.046, 0.088, 0.27, 0, -0.028, 0.27, assets.wood, 0.12, 0, 0);
    addBox(root, assets, 0.048, 0.092, 0.014, 0, -0.044, 0.405, assets.darkMetal, 0.12, 0, 0);
    // Contoured wooden lower & upper handguards
    addBox(root, assets, 0.05, 0.058, 0.225, 0, -0.004, -0.24, assets.wood);
    addBox(root, assets, 0.042, 0.028, 0.19, 0, 0.038, -0.235, assets.darkWood);
    // Handguard cooling vent slots
    for (let i = 0; i < 3; i++) {
      addBox(root, assets, 0.052, 0.014, 0.022, 0, 0.01, -0.285 + i * 0.045, assets.darkMetal);
    }
    // Rear sight leaf + gas tube + barrel + gas block + front sight ears
    addBox(root, assets, 0.026, 0.018, 0.062, 0, 0.052, -0.11, assets.darkMetal);
    addCyl(root, assets, 0.011, 0.34, 0, 0.012, -0.49, assets.gunmetal);
    addCyl(root, assets, 0.0095, 0.22, 0, 0.036, -0.41, assets.darkMetal);
    addBox(root, assets, 0.022, 0.042, 0.03, 0, 0.026, -0.48, assets.darkMetal);
    addBox(root, assets, 0.024, 0.046, 0.02, 0, 0.038, -0.59, assets.darkMetal);
    addBox(root, assets, 0.006, 0.013, 0.007, 0, 0.0665, -0.59, assets.brushedSteel);
    for (const side of [-1, 1]) {
      addBox(root, assets, 0.007, 0.016, 0.012, side * 0.009, 0.068, -0.095, assets.darkMetal);
    }
    // Signature slant muzzle brake
    addCyl(root, assets, 0.0155, 0.046, 0, 0.012, -0.675, assets.darkMetal, Math.PI / 2, 0, 0.16);
    // Iconic curved 3-segment steel banana mag
    addBox(root, assets, 0.038, 0.095, 0.072, 0, -0.075, -0.048, assets.gunmetal, 0.14, 0, 0);
    addBox(root, assets, 0.036, 0.09, 0.068, 0, -0.148, -0.075, assets.darkMetal, 0.34, 0, 0);
    addBox(root, assets, 0.035, 0.075, 0.064, 0, -0.205, -0.118, assets.darkMetal, 0.56, 0, 0);
    // Dark walnut pistol grip & trigger guard
    addBox(root, assets, 0.024, 0.006, 0.054, 0, -0.05, 0.04, assets.darkMetal);
    addBox(root, assets, 0.036, 0.11, 0.05, 0, -0.084, 0.118, assets.darkWood, -0.28, 0, 0);

    addPapRail(root, assets, 0.062, 0.009, 0.28, 0, 0.05, 0.0, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, -0.014, -0.058, -0.23, "left");
    addTacticalHand(root, assets, 0.012, -0.09, 0.125, "right");
    muzzle.position.set(0, 0.012, -0.71);
  } else if (id === "awp") {
    // CS2 AWP Precision Sniper Rifle
    basePos.set(0.25, -0.23, -0.47);
    baseRot.set(0.012, 0.032, 0);
    // Iconic olive-green thumbhole chassis
    addBox(root, assets, 0.058, 0.09, 0.54, 0, -0.018, 0.04, assets.olive);
    addBox(root, assets, 0.052, 0.092, 0.22, 0, -0.022, 0.33, assets.olive);
    addBox(root, assets, 0.054, 0.026, 0.14, 0, 0.028, 0.31, assets.rubber); // cheek riser
    addBox(root, assets, 0.056, 0.105, 0.024, 0, -0.025, 0.445, assets.rubber); // buttpad
    // Heavy matte-black receiver + visible right-side bolt handle
    addBox(root, assets, 0.046, 0.046, 0.26, 0, 0.042, -0.02, assets.darkMetal);
    addBox(root, assets, 0.032, 0.012, 0.014, 0.034, 0.04, 0.072, assets.brushedSteel, 0, 0, -0.35);
    addCyl(root, assets, 0.012, 0.02, 0.052, 0.028, 0.072, assets.darkMetal, 0, 0, 0, true);
    // Long fluted free-floating barrel + twin-chamber muzzle brake
    addCyl(root, assets, 0.0155, 0.64, 0, 0.042, -0.46, assets.gunmetal);
    addBox(root, assets, 0.042, 0.032, 0.072, 0, 0.042, -0.8, assets.darkMetal);
    addBox(root, assets, 0.044, 0.014, 0.012, 0, 0.042, -0.785, assets.gunmetal);
    addBox(root, assets, 0.044, 0.014, 0.012, 0, 0.042, -0.815, assets.gunmetal);
    // Bipod lug tucked beneath forend
    addBox(root, assets, 0.04, 0.024, 0.06, 0, -0.068, -0.18, assets.darkMetal);
    // Elevated dual scope rings + multi-step precision sniper scope
    addBox(root, assets, 0.026, 0.034, 0.022, 0, 0.078, -0.085, assets.darkMetal);
    addBox(root, assets, 0.026, 0.034, 0.022, 0, 0.078, 0.055, assets.darkMetal);
    addCyl(root, assets, 0.023, 0.32, 0, 0.106, -0.02, assets.darkMetal);
    addCyl(root, assets, 0.035, 0.085, 0, 0.106, -0.215, assets.darkMetal); // front objective bell
    addCyl(root, assets, 0.028, 0.065, 0, 0.106, 0.145, assets.darkMetal); // rear ocular bell
    // Elevation & windage adjustment turrets
    addCyl(root, assets, 0.011, 0.024, 0, 0.132, -0.015, assets.gunmetal, 0, 0, 0, true);
    addCyl(root, assets, 0.011, 0.024, 0.028, 0.106, -0.015, assets.gunmetal, 0, 0, Math.PI / 2, true);
    // Reflective dark-blue scope glass
    addCyl(root, assets, 0.025, 0.008, 0, 0.106, 0.178, assets.scopeGlass);
    // Flush box magazine
    addBox(root, assets, 0.038, 0.095, 0.082, 0, -0.082, -0.02, assets.darkMetal);

    addPapRail(root, assets, 0.066, 0.009, 0.48, 0, 0.032, -0.02, papTrimMeshes, papMaterials);
    addTacticalHand(root, assets, -0.014, -0.066, -0.18, "left");
    addTacticalHand(root, assets, 0.012, -0.082, 0.14, "right");
    muzzle.position.set(0, 0.042, -0.855);
  } else {
    // CS2 Karambit Curved Talon Knife
    basePos.set(0.22, -0.23, -0.38);
    baseRot.set(0.22, -0.45, 0.18);
    // Contoured grip handle + steel pivot pin
    addBox(root, assets, 0.026, 0.04, 0.138, 0, -0.02, 0.02, assets.polymer, 0.2, 0, 0);
    addCyl(root, assets, 0.008, 0.03, 0, -0.006, -0.032, assets.brushedSteel, 0, 0, Math.PI / 2, true);
    // Finger retention ring
    const ring = new THREE.Mesh(assets.ringGeo, assets.darkMetal);
    ring.position.set(0, -0.042, 0.096);
    ring.rotation.y = Math.PI / 2;
    ring.renderOrder = 20;
    ring.frustumCulled = false;
    root.add(ring);
    // Sweeping 4-segment curved talon blade with satin-silver hollow edge
    addBox(root, assets, 0.007, 0.034, 0.072, 0, 0.008, -0.068, assets.gunmetal, -0.26, 0, 0);
    addBox(root, assets, 0.006, 0.028, 0.072, 0, -0.012, -0.128, assets.darkMetal, -0.62, 0, 0);
    addBox(root, assets, 0.005, 0.018, 0.056, 0, -0.052, -0.172, assets.brushedSteel, -0.98, 0, 0);
    addBox(root, assets, 0.004, 0.01, 0.038, 0, -0.088, -0.188, assets.silver, -1.28, 0, 0);
    addTacticalHand(root, assets, 0.005, -0.034, 0.032, "right");
    muzzle.position.set(0, -0.06, -0.21);
  }

  root.add(muzzle);
  root.scale.setScalar(0.88);
  root.position.copy(basePos);
  root.rotation.copy(baseRot);

  return { root, muzzle, papTrimMeshes, papMaterials, basePos, baseRot, sightHeight: SIGHT_HEIGHT[id] };
}

export class WeaponViewModelSystem {
  public readonly viewScene: THREE.Scene;
  private readonly viewCamera: THREE.PerspectiveCamera;
  private readonly camera: THREE.Camera;
  private readonly pivot: THREE.Group;
  private readonly rimLight: THREE.PointLight;
  private readonly viewLights: THREE.Light[] = [];
  private readonly assets: SharedWeaponAssets;
  private readonly rigs: Map<WeaponId, WeaponRig> = new Map();
  private readonly ownedPapMaterials: THREE.MeshStandardMaterial[] = [];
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
  private sprintBlend = 0;
  private tacticalBlend = 0;
  private readonly tmpWorld = new THREE.Vector3();

  constructor(camera: THREE.Camera) {
    this.camera = camera;
    this.pivot = new THREE.Group();
    this.pivot.renderOrder = 20;

    // Tight cool-silver rim light scoped strictly to the viewmodel so dark
    // gunmetal reads crisply in shaded areas without lighting surrounding walls.
    this.rimLight = new THREE.PointLight(0xdce8ff, 1.45, 1.55, 2);
    this.rimLight.position.set(-0.22, 0.24, -0.32);
    this.pivot.add(this.rimLight);

    // Dedicated overlay scene + crisp 3-point studio lighting for depth-cleared
    // second pass (zero wall clipping, sharp metallic highlights).
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(70, 16 / 9, 0.01, 10);
    const hemi = new THREE.HemisphereLight(0xf1f5ff, 0x5c524a, 1.25);
    const key = new THREE.DirectionalLight(0xfff4e0, 2.0);
    key.position.set(1.8, 2.8, 2.0);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.25);
    rim.position.set(-2.2, 1.4, -2.5);
    this.viewScene.add(hemi, key, rim);
    this.viewLights.push(hemi, key, rim);

    this.camera.add(this.pivot);
    this.assets = createSharedAssets();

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
      const rig = buildWeaponRig(id, this.assets);
      rig.root.visible = id === this.activeId;
      this.rigs.set(id, rig);
      this.ownedPapMaterials.push(...rig.papMaterials);
      this.pivot.add(rig.root);
    }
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

    const sprinting = state.sprinting && state.moveSpeed > 2.2;
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, sprinting ? 1 : 0, 19, safeDt);
    this.tacticalBlend = THREE.MathUtils.damp(this.tacticalBlend, sprinting && state.tacticalSprint ? 1 : 0, 19, safeDt);
    const normalSprint = Math.max(0, this.sprintBlend - this.tacticalBlend);
    offsetX += -0.04 * normalSprint + 0.09 * this.tacticalBlend;
    offsetY -= 0.045 * normalSprint + 0.035 * this.tacticalBlend;
    rotY += 0.34 * normalSprint - 0.3 * this.tacticalBlend;
    rotX += -0.14 * normalSprint + 0.75 * this.tacticalBlend;
    rotZ += 0.16 * normalSprint - 0.27 * this.tacticalBlend;

    if (this.equipTimer > 0) {
      const t = this.equipTimer / 0.24;
      offsetY -= t * 0.22;
      rotX -= t * 0.45;
    }

    offsetZ += this.fireKick * (this.activeId === "awp" ? 0.11 : this.activeId === "nova" ? 0.095 : 0.052);
    offsetY += this.fireKick * 0.012;
    rotX += this.firePitch * (this.activeId === "deagle" ? 0.22 : this.activeId === "awp" ? 0.24 : 0.09);

    if (state.recoilPitch) rotX += state.recoilPitch * 0.4;
    if (state.recoilYaw) rotY += state.recoilYaw * 0.4;

    if (this.reloadTimer > 0) {
      const progress = 1 - this.reloadTimer / this.reloadDuration;
      const curve = Math.sin(progress * Math.PI);
      offsetY -= curve * 0.18;
      offsetX -= curve * 0.04;
      rotX -= curve * 0.55;
      rotZ += curve * 0.38;
    }

    if (this.knifeSlashTimer > 0) {
      const p = 1 - this.knifeSlashTimer / 0.34;
      const arc = Math.sin(p * Math.PI);
      offsetX -= arc * 0.28;
      offsetY += Math.sin(p * Math.PI * 2) * 0.06;
      offsetZ -= arc * 0.12;
      rotY += arc * 0.95;
      rotZ += arc * 0.85;
    }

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

    const aimBlend = state.aimBlend ?? 0;
    const poseWeight = 1 - aimBlend;
    activeRig.root.position.set(
      (activeRig.basePos.x + offsetX) * poseWeight,
      THREE.MathUtils.lerp(activeRig.basePos.y + offsetY, -activeRig.sightHeight * activeRig.root.scale.y, aimBlend),
      activeRig.basePos.z + offsetZ - aimBlend * 0.07,
    );
    activeRig.root.rotation.set(
      (activeRig.baseRot.x + rotX) * poseWeight + this.firePitch * 0.016 * aimBlend,
      (activeRig.baseRot.y + rotY) * poseWeight,
      (activeRig.baseRot.z + rotZ) * poseWeight,
    );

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
    for (const mat of this.ownedPapMaterials) mat.dispose();
    this.ownedPapMaterials.length = 0;
    disposeSharedAssets(this.assets);
    this.rimLight.dispose();
    for (const light of this.viewLights) {
      this.viewScene.remove(light);
      light.dispose();
    }
    this.viewLights.length = 0;
    this.rigs.clear();
  }
}
