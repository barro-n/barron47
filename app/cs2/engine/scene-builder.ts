import * as THREE from "three";
import { createProceduralTextureLibrary, createSiteDecalTexture } from "./textures.ts";
import type { Dust2MapData, MapBlock, MapProp, MaterialId, SlopeRamp } from "./types.ts";

export interface Dust2SceneHandle {
  dispose(): void;
  sunLight: THREE.DirectionalLight;
  updateSunTarget(x: number, z: number): void;
  spawnGateMaterials: THREE.MeshBasicMaterial[];
  setProceduralVisible(visible: boolean): void;
}

// World meters per single texture tile repeat for each material
const TILE_METERS: Record<MaterialId, number> = {
  sandstone_wall: 4.5,
  sandstone_plaster: 4.5,
  dust_ground: 4.0,
  crate_wood: 1.6,
  metal_door: 3.2,
  tile_floor: 3.0,
  terracotta_roof: 3.5,
  concrete_trim: 3.5,
  asphalt_dark: 4.0,
  spawn_gate: 3.0,
};

/**
 * Scales BoxGeometry UVs so each face tiles in world meters without stretching.
 * Three.js BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 vertices each).
 */
function applyBoxWorldUVs(
  geo: THREE.BoxGeometry,
  w: number,
  h: number,
  d: number,
  tileW: number,
  tileH: number,
  fitSingleFace: boolean,
): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const faceDims: Array<[number, number]> = [
    [d, h], // +X
    [d, h], // -X
    [w, d], // +Y
    [w, d], // -Y
    [w, h], // +Z
    [w, h], // -Z
  ];

  for (let f = 0; f < 6; f++) {
    const [fw, fh] = faceDims[f];
    const rx = fitSingleFace ? 1 : Math.max(0.25, fw / tileW);
    const ry = fitSingleFace ? 1 : Math.max(0.25, fh / tileH);
    const base = f * 4;
    for (let v = 0; v < 4; v++) {
      const u0 = uv.getX(base + v);
      const v0 = uv.getY(base + v);
      uv.setXY(base + v, u0 * rx, v0 * ry);
    }
  }
  uv.needsUpdate = true;
}

/**
 * Builds a solid triangular wedge geometry for a SlopeRamp with outward normals and world UVs.
 */
function createRampGeometry(ramp: SlopeRamp): THREE.BufferGeometry {
  const minX = ramp.minX;
  const maxX = ramp.maxX;
  const minZ = ramp.minZ;
  const maxZ = ramp.maxZ;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const baseY = Math.min(ramp.startY, ramp.endY) - 0.15;
  const tile = TILE_METERS[ramp.materialId] ?? 4.0;

  let y00: number;
  let y10: number;
  let y01: number;
  let y11: number;

  if (ramp.axis === "x") {
    y00 = ramp.startY;
    y01 = ramp.startY;
    y10 = ramp.endY;
    y11 = ramp.endY;
  } else {
    y00 = ramp.startY;
    y10 = ramp.startY;
    y01 = ramp.endY;
    y11 = ramp.endY;
  }

  // Top corners: a=(minX,y00,minZ), b=(maxX,y10,minZ), c=(maxX,y11,maxZ), d=(minX,y01,maxZ)
  // Base corners: a0, b0, c0, d0
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
  ) => {
    positions.push(...p0, ...p1, ...p2);
    uvs.push(...uv0, ...uv1, ...uv2);
  };

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
    uv3: [number, number],
  ) => {
    pushTri(p0, p1, p2, uv0, uv1, uv2);
    pushTri(p0, p2, p3, uv0, uv2, uv3);
  };

  const a: [number, number, number] = [minX, y00, minZ];
  const b: [number, number, number] = [maxX, y10, minZ];
  const c: [number, number, number] = [maxX, y11, maxZ];
  const dd: [number, number, number] = [minX, y01, maxZ];

  const a0: [number, number, number] = [minX, baseY, minZ];
  const b0: [number, number, number] = [maxX, baseY, minZ];
  const c0: [number, number, number] = [maxX, baseY, maxZ];
  const d0: [number, number, number] = [minX, baseY, maxZ];

  // Top sloped surface (winding CCW when viewed from above -> +Y normal)
  pushQuad(a, dd, c, b, [0, 0], [0, d / tile], [w / tile, d / tile], [w / tile, 0]);
  // North side (-Z)
  pushQuad(b, b0, a0, a, [w / tile, 0.2], [w / tile, 0], [0, 0], [0, 0.2]);
  // South side (+Z)
  pushQuad(dd, d0, c0, c, [0, 0.2], [0, 0], [w / tile, 0], [w / tile, 0.2]);
  // West side (-X)
  pushQuad(a, a0, d0, dd, [0, 0.2], [0, 0], [d / tile, 0], [d / tile, 0.2]);
  // East side (+X)
  pushQuad(c, c0, b0, b, [d / tile, 0.2], [d / tile, 0], [0, 0], [0, 0.2]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildBlockMesh(
  block: MapBlock,
  materials: Record<MaterialId, THREE.MeshStandardMaterial>,
  geometriesToDispose: THREE.BufferGeometry[],
): THREE.Mesh {
  const { minX, minY, minZ, maxX, maxY, maxZ } = block.aabb;
  const w = Math.max(0.05, maxX - minX);
  const h = Math.max(0.05, maxY - minY);
  const d = Math.max(0.05, maxZ - minZ);

  const geo = new THREE.BoxGeometry(w, h, d);
  const baseTile = TILE_METERS[block.materialId] ?? 4.0;
  const tileW = block.uvScale ? baseTile / block.uvScale[0] : baseTile;
  const tileH = block.uvScale ? baseTile / block.uvScale[1] : baseTile;
  const fitSingleFace = Boolean(block.isCrate || block.isDoor);
  applyBoxWorldUVs(geo, w, h, d, tileW, tileH, fitSingleFace);
  geometriesToDispose.push(geo);

  const mat = materials[block.materialId] ?? materials.sandstone_wall;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = block.id;
  mesh.position.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);

  if (block.isFloor) {
    mesh.castShadow = block.castShadow ?? false;
    mesh.receiveShadow = block.receiveShadow ?? true;
  } else {
    mesh.castShadow = block.castShadow ?? true;
    mesh.receiveShadow = block.receiveShadow ?? true;
  }

  return mesh;
}

// ---------------------------------------------------------------------------
// Stylized Props Builder
// ---------------------------------------------------------------------------

interface SharedPropAssets {
  barrelBodyGeo: THREE.CylinderGeometry;
  barrelRimGeo: THREE.TorusGeometry;
  barrelRedMat: THREE.MeshStandardMaterial;
  barrelOliveMat: THREE.MeshStandardMaterial;
  barrelRimMat: THREE.MeshStandardMaterial;
  palletSlatGeo: THREE.BoxGeometry;
  palletStringerGeo: THREE.BoxGeometry;
  palletMat: THREE.MeshStandardMaterial;
  bollardBodyGeo: THREE.CylinderGeometry;
  bollardBandGeo: THREE.CylinderGeometry;
  bollardMat: THREE.MeshStandardMaterial;
  bollardBandMat: THREE.MeshStandardMaterial;
  palmTrunkMat: THREE.MeshStandardMaterial;
  palmFrondMat: THREE.MeshStandardMaterial;
  palmTrunkSegGeo: THREE.CylinderGeometry;
  palmFrondGeo: THREE.ConeGeometry;
  lampPostGeo: THREE.CylinderGeometry;
  lampFrameGeo: THREE.BoxGeometry;
  lampBulbGeo: THREE.BoxGeometry;
  lampIronMat: THREE.MeshStandardMaterial;
  lampGlowMat: THREE.MeshBasicMaterial;
  decalGeo: THREE.PlaneGeometry;
  siteAMat: THREE.MeshBasicMaterial;
  siteBMat: THREE.MeshBasicMaterial;
  dispose(): void;
}

function createSharedPropAssets(maxAnisotropy: number): SharedPropAssets {
  const siteATex = createSiteDecalTexture("A");
  const siteBTex = createSiteDecalTexture("B");
  siteATex.anisotropy = Math.min(maxAnisotropy, 8);
  siteBTex.anisotropy = Math.min(maxAnisotropy, 8);

  const assets: SharedPropAssets = {
    barrelBodyGeo: new THREE.CylinderGeometry(0.32, 0.32, 0.96, 12),
    barrelRimGeo: new THREE.TorusGeometry(0.32, 0.025, 6, 12),
    barrelRedMat: new THREE.MeshStandardMaterial({
      color: 0x8d3528,
      roughness: 0.58,
      metalness: 0.52,
    }),
    barrelOliveMat: new THREE.MeshStandardMaterial({
      color: 0x525d46,
      roughness: 0.62,
      metalness: 0.48,
    }),
    barrelRimMat: new THREE.MeshStandardMaterial({
      color: 0x3b3d3a,
      roughness: 0.45,
      metalness: 0.72,
    }),
    palletSlatGeo: new THREE.BoxGeometry(1.2, 0.04, 0.14),
    palletStringerGeo: new THREE.BoxGeometry(0.08, 0.1, 1.0),
    palletMat: new THREE.MeshStandardMaterial({
      color: 0x9c784d,
      roughness: 0.88,
      metalness: 0.02,
    }),
    bollardBodyGeo: new THREE.CylinderGeometry(0.14, 0.17, 0.95, 10),
    bollardBandGeo: new THREE.CylinderGeometry(0.155, 0.158, 0.14, 10),
    bollardMat: new THREE.MeshStandardMaterial({
      color: 0xb8aa95,
      roughness: 0.9,
      metalness: 0.02,
    }),
    bollardBandMat: new THREE.MeshStandardMaterial({
      color: 0xb8462c,
      roughness: 0.72,
      metalness: 0.04,
    }),
    palmTrunkMat: new THREE.MeshStandardMaterial({
      color: 0x7b5b3e,
      roughness: 0.92,
      metalness: 0.0,
    }),
    palmFrondMat: new THREE.MeshStandardMaterial({
      color: 0x4f6d34,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
    palmTrunkSegGeo: new THREE.CylinderGeometry(0.2, 0.28, 1.4, 7),
    palmFrondGeo: new THREE.ConeGeometry(0.58, 3.2, 5),
    lampPostGeo: new THREE.CylinderGeometry(0.045, 0.06, 2.8, 8),
    lampFrameGeo: new THREE.BoxGeometry(0.32, 0.38, 0.32),
    lampBulbGeo: new THREE.BoxGeometry(0.22, 0.26, 0.22),
    lampIronMat: new THREE.MeshStandardMaterial({
      color: 0x2c2b29,
      roughness: 0.55,
      metalness: 0.75,
    }),
    lampGlowMat: new THREE.MeshBasicMaterial({
      color: 0xffd27a,
    }),
    decalGeo: new THREE.PlaneGeometry(3.4, 3.4),
    siteAMat: new THREE.MeshBasicMaterial({
      map: siteATex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    siteBMat: new THREE.MeshBasicMaterial({
      map: siteBTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    dispose() {
      this.barrelBodyGeo.dispose();
      this.barrelRimGeo.dispose();
      this.barrelRedMat.dispose();
      this.barrelOliveMat.dispose();
      this.barrelRimMat.dispose();
      this.palletSlatGeo.dispose();
      this.palletStringerGeo.dispose();
      this.palletMat.dispose();
      this.bollardBodyGeo.dispose();
      this.bollardBandGeo.dispose();
      this.bollardMat.dispose();
      this.bollardBandMat.dispose();
      this.palmTrunkMat.dispose();
      this.palmFrondMat.dispose();
      this.palmTrunkSegGeo.dispose();
      this.palmFrondGeo.dispose();
      this.lampPostGeo.dispose();
      this.lampFrameGeo.dispose();
      this.lampBulbGeo.dispose();
      this.lampIronMat.dispose();
      this.lampGlowMat.dispose();
      this.decalGeo.dispose();
      this.siteAMat.dispose();
      this.siteBMat.dispose();
      siteATex.dispose();
      siteBTex.dispose();
    },
  };

  return assets;
}

function buildPropObject(
  prop: MapProp,
  idx: number,
  shared: SharedPropAssets,
  wallMat: THREE.MeshStandardMaterial,
  geometriesToDispose: THREE.BufferGeometry[],
): THREE.Object3D {
  const g = new THREE.Group();
  g.name = prop.id;
  g.position.set(prop.pos.x, prop.pos.y, prop.pos.z);
  if (prop.rotationY) g.rotation.y = prop.rotationY;
  const s = prop.scale ?? 1;
  g.scale.setScalar(s);

  switch (prop.kind) {
    case "barrel": {
      const bodyMat = idx % 2 === 0 ? shared.barrelRedMat : shared.barrelOliveMat;
      const body = new THREE.Mesh(shared.barrelBodyGeo, bodyMat);
      body.position.y = 0.48;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      for (const ry of [0.16, 0.48, 0.88]) {
        const rim = new THREE.Mesh(shared.barrelRimGeo, shared.barrelRimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = ry;
        g.add(rim);
      }
      break;
    }
    case "pallet": {
      for (const sx of [-0.46, 0, 0.46]) {
        const stringer = new THREE.Mesh(shared.palletStringerGeo, shared.palletMat);
        stringer.position.set(sx, 0.05, 0);
        stringer.castShadow = true;
        stringer.receiveShadow = true;
        g.add(stringer);
      }
      for (let i = 0; i < 5; i++) {
        const slat = new THREE.Mesh(shared.palletSlatGeo, shared.palletMat);
        slat.position.set(0, 0.12, -0.4 + i * 0.2);
        slat.castShadow = true;
        slat.receiveShadow = true;
        g.add(slat);
      }
      break;
    }
    case "bollard": {
      const body = new THREE.Mesh(shared.bollardBodyGeo, shared.bollardMat);
      body.position.y = 0.475;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const band = new THREE.Mesh(shared.bollardBandGeo, shared.bollardBandMat);
      band.position.y = 0.72;
      g.add(band);
      break;
    }
    case "palm": {
      // Gently curved segmented trunk
      let curX = 0;
      let curY = 0;
      const segments = 5;
      for (let i = 0; i < segments; i++) {
        const seg = new THREE.Mesh(shared.palmTrunkSegGeo, shared.palmTrunkMat);
        const tilt = 0.06 + i * 0.028;
        const tScale = 1 - i * 0.1;
        seg.scale.set(tScale, 1, tScale);
        seg.position.set(curX, curY + 0.65, 0);
        seg.rotation.z = -tilt;
        seg.castShadow = true;
        seg.receiveShadow = true;
        g.add(seg);
        curX += Math.sin(tilt) * 1.25;
        curY += Math.cos(tilt) * 1.25;
      }
      // Crown of arched palm fronds
      const crown = new THREE.Group();
      crown.position.set(curX, curY + 0.15, 0);
      const frondCount = 7;
      for (let f = 0; f < frondCount; f++) {
        const frond = new THREE.Mesh(shared.palmFrondGeo, shared.palmFrondMat);
        frond.scale.set(0.65, 1, 0.14);
        const pivot = new THREE.Group();
        pivot.rotation.y = (f / frondCount) * Math.PI * 2;
        frond.position.set(0, -0.35, 1.3);
        frond.rotation.x = Math.PI * 0.62;
        frond.castShadow = false;
        pivot.add(frond);
        crown.add(pivot);
      }
      g.add(crown);
      break;
    }
    case "site_a":
    case "site_b": {
      const decal = new THREE.Mesh(
        shared.decalGeo,
        prop.kind === "site_a" ? shared.siteAMat : shared.siteBMat,
      );
      decal.rotation.x = -Math.PI / 2;
      decal.position.y = 0.03;
      g.add(decal);
      break;
    }
    case "lamp": {
      const post = new THREE.Mesh(shared.lampPostGeo, shared.lampIronMat);
      post.position.y = 1.4;
      post.castShadow = true;
      g.add(post);

      const frame = new THREE.Mesh(shared.lampFrameGeo, shared.lampIronMat);
      frame.position.y = 2.9;
      g.add(frame);

      const bulb = new THREE.Mesh(shared.lampBulbGeo, shared.lampGlowMat);
      bulb.position.y = 2.9;
      g.add(bulb);
      break;
    }
    case "arch_marker": {
      const lintelGeo = new THREE.BoxGeometry(1.6, 0.45, 0.55);
      geometriesToDispose.push(lintelGeo);
      const lintel = new THREE.Mesh(lintelGeo, wallMat);
      lintel.position.y = 0.225;
      lintel.castShadow = true;
      lintel.receiveShadow = true;
      g.add(lintel);
      break;
    }
  }

  return g;
}

// ---------------------------------------------------------------------------
// Distant desert skyline silhouettes (buildings, terracotta roofs, domes, minarets)
// ---------------------------------------------------------------------------
function buildDistantSkyline(
  map: Dust2MapData,
  materials: Record<MaterialId, THREE.MeshStandardMaterial>,
  geometriesToDispose: THREE.BufferGeometry[],
): THREE.Group {
  const skyline = new THREE.Group();
  skyline.name = "dust2_skyline";

  const cx = (map.bounds.minX + map.bounds.maxX) * 0.5;
  const cz = (map.bounds.minZ + map.bounds.maxZ) * 0.5;
  const spanX = (map.bounds.maxX - map.bounds.minX) * 0.5;
  const spanZ = (map.bounds.maxZ - map.bounds.minZ) * 0.5;
  const outerRadius = Math.max(spanX, spanZ) + 28;

  // Vast surrounding desert sand apron so ground never ends abruptly
  const apronGeo = new THREE.PlaneGeometry(420, 420);
  geometriesToDispose.push(apronGeo);
  const apronMat = materials.dust_ground;
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(cx, map.bounds.minY - 0.12, cz);
  apron.receiveShadow = false;
  skyline.add(apron);

  const count = 26;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const distJitter = ((i * 37) % 10) * 2.4;
    const r = outerRadius + distJitter;
    const bx = cx + Math.cos(angle) * r;
    const bz = cz + Math.sin(angle) * r;

    const bw = 12 + ((i * 19) % 14);
    const bd = 10 + ((i * 23) % 12);
    const bh = 9 + ((i * 29) % 14);

    const bGeo = new THREE.BoxGeometry(bw, bh, bd);
    applyBoxWorldUVs(bGeo, bw, bh, bd, 6, 6, false);
    geometriesToDispose.push(bGeo);

    const wallMat = i % 3 === 0 ? materials.sandstone_plaster : materials.sandstone_wall;
    const building = new THREE.Mesh(bGeo, wallMat);
    building.position.set(bx, bh * 0.5 - 0.5, bz);
    building.rotation.y = -angle + ((i % 3) - 1) * 0.12;
    building.castShadow = false;
    building.receiveShadow = false;
    skyline.add(building);

    // Terracotta cap roof on alternating buildings
    if (i % 2 === 0) {
      const roofGeo = new THREE.BoxGeometry(bw + 0.8, 0.8, bd + 0.8);
      applyBoxWorldUVs(roofGeo, bw + 0.8, 0.8, bd + 0.8, 4, 4, false);
      geometriesToDispose.push(roofGeo);
      const roof = new THREE.Mesh(roofGeo, materials.terracotta_roof);
      roof.position.set(bx, bh - 0.1, bz);
      roof.rotation.y = building.rotation.y;
      skyline.add(roof);
    }

    // Iconic desert domes & slim minarets
    if (i % 7 === 1) {
      const domeGeo = new THREE.SphereGeometry(bw * 0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      geometriesToDispose.push(domeGeo);
      const dome = new THREE.Mesh(domeGeo, materials.sandstone_plaster);
      dome.position.set(bx, bh - 0.4, bz);
      skyline.add(dome);
    } else if (i % 9 === 3) {
      const towerGeo = new THREE.CylinderGeometry(1.1, 1.5, bh + 13, 8);
      geometriesToDispose.push(towerGeo);
      const tower = new THREE.Mesh(towerGeo, materials.sandstone_plaster);
      tower.position.set(bx + bw * 0.25, (bh + 13) * 0.5 - 0.5, bz);
      skyline.add(tower);

      const spireGeo = new THREE.ConeGeometry(1.35, 4.2, 8);
      geometriesToDispose.push(spireGeo);
      const spire = new THREE.Mesh(spireGeo, materials.terracotta_roof);
      spire.position.set(bx + bw * 0.25, bh + 14.2, bz);
      skyline.add(spire);
    }
  }

  return skyline;
}

// ---------------------------------------------------------------------------
// Public Builder
// ---------------------------------------------------------------------------

export function buildDust2Scene(
  scene: THREE.Scene,
  map: Dust2MapData,
  maxAnisotropy = 4,
): Dust2SceneHandle {
  const root = new THREE.Group();
  root.name = "dust2_root";
  scene.add(root);

  const lib = createProceduralTextureLibrary(maxAnisotropy);
  const propAssets = createSharedPropAssets(maxAnisotropy);
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const spawnGateMaterials: THREE.MeshBasicMaterial[] = [];

  // Atmospheric desert fog (gentle so Long A sightlines stay crisp)
  scene.fog = new THREE.FogExp2(0xe4cfa9, 0.0068);
  scene.background = new THREE.Color(0xebd5b0);

  // Inverted sphere sky dome
  const skyGeo = new THREE.SphereGeometry(260, 32, 16);
  geometriesToDispose.push(skyGeo);
  const skyMat = new THREE.MeshBasicMaterial({
    map: lib.skyTexture,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = "dust2_sky_dome";
  root.add(skyDome);

  // Authentic CS:GO Dust II golden-afternoon lighting rig (warm neutral bounce so tunnels stay dusty, not blue)
  const hemiLight = new THREE.HemisphereLight(0xebe3d5, 0x9b8669, 1.18);
  root.add(hemiLight);

  const sunOffset = new THREE.Vector3(38, 52, -28);
  const sunLight = new THREE.DirectionalLight(0xfff0d0, 2.2);
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const halfFrustum = 35; // 70m frustum
  sunLight.shadow.camera.left = -halfFrustum;
  sunLight.shadow.camera.right = halfFrustum;
  sunLight.shadow.camera.top = halfFrustum;
  sunLight.shadow.camera.bottom = -halfFrustum;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 160;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  root.add(sunLight);
  root.add(sunLight.target);

  const geometryRoot = new THREE.Group();
  geometryRoot.name = "dust2_procedural_geometry";
  root.add(geometryRoot);

  // Static blocks
  const blocksGroup = new THREE.Group();
  blocksGroup.name = "dust2_blocks";
  for (const block of map.blocks) {
    blocksGroup.add(buildBlockMesh(block, lib.materials, geometriesToDispose));
  }
  geometryRoot.add(blocksGroup);

  // Angled ramps
  const rampsGroup = new THREE.Group();
  rampsGroup.name = "dust2_ramps";
  for (const ramp of map.ramps) {
    const geo = createRampGeometry(ramp);
    geometriesToDispose.push(geo);
    const mat = lib.materials[ramp.materialId] ?? lib.materials.dust_ground;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = ramp.id;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    rampsGroup.add(mesh);
  }
  geometryRoot.add(rampsGroup);

  // Props
  const propsGroup = new THREE.Group();
  propsGroup.name = "dust2_props";
  map.props.forEach((prop, idx) => {
    propsGroup.add(
      buildPropObject(prop, idx, propAssets, lib.materials.sandstone_wall, geometriesToDispose),
    );
  });
  geometryRoot.add(propsGroup);

  // Pulsing amber/red accent strips at zombie spawn gates
  const gateStripGeo = new THREE.BoxGeometry(2.8, 0.16, 0.18);
  geometriesToDispose.push(gateStripGeo);
  for (const gate of map.spawnGates) {
    const gateMat = new THREE.MeshBasicMaterial({
      color: 0xff5a28,
      transparent: true,
      opacity: 0.78,
    });
    spawnGateMaterials.push(gateMat);

    const strip = new THREE.Mesh(gateStripGeo, gateMat);
    strip.position.set(gate.pos.x, gate.pos.y + 2.55, gate.pos.z);
    strip.rotation.y = gate.facingYaw;
    geometryRoot.add(strip);
  }

  // Distant desert skyline silhouettes
  geometryRoot.add(buildDistantSkyline(map, lib.materials, geometriesToDispose));

  const updateSunTarget = (x: number, z: number) => {
    // Snap lightly to avoid shadow texel shimmer while moving
    const sx = Math.round(x * 4) * 0.25;
    const sz = Math.round(z * 4) * 0.25;
    sunLight.target.position.set(sx, 0, sz);
    sunLight.position.set(sx + sunOffset.x, sunOffset.y, sz + sunOffset.z);
    sunLight.target.updateMatrixWorld();
  };

  // Initialize sun centered on player spawn
  updateSunTarget(map.playerSpawn.x, map.playerSpawn.z);

  const dispose = () => {
    scene.remove(root);
    for (const geo of geometriesToDispose) {
      geo.dispose();
    }
    for (const mat of spawnGateMaterials) {
      mat.dispose();
    }
    skyMat.dispose();
    propAssets.dispose();
    lib.dispose();
    sunLight.shadow.map?.dispose();
  };

  return {
    dispose,
    sunLight,
    updateSunTarget,
    spawnGateMaterials,
    setProceduralVisible: (visible: boolean) => {
      geometryRoot.visible = visible;
    },
  };
}
