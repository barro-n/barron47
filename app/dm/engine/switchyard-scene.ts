import * as THREE from "three";
import { disposeModel } from "./scene-resources";
import { RELAYS, RELAY_RADIUS, SWITCHYARD, containerRoofTrimCenterY, type YardSurface } from "./switchyard";

// Grounded industrial shipyard / switchyard palette:
// weathered concrete, cool slate blue, dusty ochre-rust, olive-sage exterior stacks,
// galvanized steel, crisp hazard yellow markings, warm sodium-amber floodlights,
// and maroon (#6d1a2c) reserved strictly for tiny beacon / ID accents.
const BASE_COLORS: Record<YardSurface, string> = {
  asphalt: "#3b4048",  // Weathered charcoal tarmac
  concrete: "#828890", // Precast architectural concrete
  teal: "#3b5b6d",     // Coastal slate-blue freight container
  rust: "#945638",     // Dusty ochre-rust freight container
  steel: "#5b6571",    // Galvanized steel stacks & rails
  grating: "#3b424c",  // Industrial steel deck grating
};

interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

function makeCanvas(w: number, h: number) {
  const surface = document.createElement("canvas");
  surface.width = w;
  surface.height = h;
  const ctx = surface.getContext("2d");
  if (!ctx) throw new Error("Switchyard needs a 2D canvas to build its textures.");
  return { surface, ctx };
}

function buildSurfaceTexture(kind: YardSurface, anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const { surface, ctx } = makeCanvas(size, size);
  ctx.fillStyle = BASE_COLORS[kind];
  ctx.fillRect(0, 0, size, size);

  let seed = kind.charCodeAt(0) * 131 + kind.charCodeAt(1) * 17;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 1100; i++) {
    const shade = rand() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${rand() * 0.14})`;
    const w = 1 + rand() * 2.2;
    ctx.fillRect(rand() * size, rand() * size, w, w * 0.8);
  }

  if (kind === "teal" || kind === "rust" || kind === "steel") {
    // Corrugated vertical freight ribs + rain streaks + chipped edges
    for (let x = 0; x < size; x += 16) {
      ctx.fillStyle = "rgba(0,0,0,0.30)";
      ctx.fillRect(x + 11, 0, 5, size);
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.fillRect(x + 2, 0, 2, size);
      ctx.fillStyle = "rgba(28,20,16,0.20)";
      ctx.fillRect(x + 9, 0, 1, 10 + rand() * 98);
    }
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(0, 0, size, 3);
    ctx.fillRect(0, size - 3, size, 3);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = "rgba(42,30,22,0.32)";
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 5, 1.4);
    }
  } else if (kind === "grating") {
    for (let z = 0; z < size; z += 16) {
      for (let x = 0; x < size; x += 16) {
        ctx.fillStyle = "rgba(8,10,14,0.58)";
        ctx.fillRect(x + 2, z + 3, 11, 8);
        ctx.fillStyle = "rgba(205,216,228,0.20)";
        ctx.fillRect(x + 2, z + 11, 11, 1);
      }
    }
  } else if (kind === "concrete") {
    ctx.fillStyle = "rgba(24,26,30,0.26)";
    ctx.fillRect(0, 0, 3, size);
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, size / 2, size, 1);
    // Subtle precast formwork tie-holes
    ctx.fillStyle = "rgba(18,20,24,0.38)";
    for (const tx of [24, 104]) {
      for (const ty of [28, 96]) {
        ctx.fillRect(tx, ty, 3, 3);
      }
    }
    for (let i = 0; i < 36; i++) {
      ctx.fillStyle = "rgba(28,28,30,0.16)";
      ctx.fillRect(rand() * size, rand() * size, 2, 2 + rand() * 3);
    }
  } else {
    // Weathered tarmac seams + faint tire wear line
    ctx.strokeStyle = "rgba(12,14,18,0.32)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(1, 1, size - 2, size - 2);
    ctx.beginPath();
    ctx.moveTo(0, 58);
    ctx.lineTo(30, 64);
    ctx.lineTo(64, 52);
    ctx.lineTo(98, 66);
    ctx.lineTo(128, 59);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(4, anisotropy);
  return map;
}

function buildSignTexture(
  label: string,
  sublabel: string,
  accent: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const { surface, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = "#181c22";
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 12, 64);
  ctx.strokeStyle = "rgba(220,226,235,0.25)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 62);

  ctx.fillStyle = "#f2f4f7";
  ctx.font = "800 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 24, 28);

  ctx.fillStyle = "#a3adb9";
  ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(sublabel, 24, 50);

  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(4, anisotropy);
  return map;
}

function createWorldBoxGeometry(w: number, h: number, d: number, tileScale = 2): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < 6; i++) {
    const [u, v] = dims[i];
    for (let j = i * 4; j < i * 4 + 4; j++) {
      uv.setXY(j, (uv.getX(j) * u) / tileScale, (uv.getY(j) * v) / tileScale);
    }
  }
  return geo;
}

function createRampGeometry(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  startY: number,
  endY: number,
): THREE.BufferGeometry {
  const x0 = minX;
  const x1 = maxX;
  const z0 = minZ;
  const z1 = maxZ;
  const y0 = startY;
  const y1 = endY;

  const positions = new Float32Array([
    // Top sloped face
    x0, y0, z1,  x1, y1, z1,  x1, y1, z0,
    x0, y0, z1,  x1, y1, z0,  x0, y0, z0,
    // South (+Z)
    x0, 0, z1,   x1, 0, z1,   x1, y1, z1,
    x0, 0, z1,   x1, y1, z1,  x0, y0, z1,
    // North (-Z)
    x1, 0, z0,   x0, 0, z0,   x0, y0, z0,
    x1, 0, z0,   x0, y0, z0,  x1, y1, z0,
    // West (-X)
    x0, 0, z0,   x0, 0, z1,   x0, y0, z1,
    x0, 0, z0,   x0, y0, z1,  x0, y0, z0,
    // East (+X)
    x1, 0, z1,   x1, 0, z0,   x1, y1, z0,
    x1, 0, z1,   x1, y1, z0,  x1, y1, z1,
  ]);

  const len = Math.max(0.01, x1 - x0);
  const dep = Math.max(0.01, z1 - z0);
  const uvs = new Float32Array([
    0, 0,  len / 2, 0,  len / 2, dep / 2,
    0, 0,  len / 2, dep / 2,  0, dep / 2,
    0, 0,  len / 2, 0,  len / 2, y1 / 2,
    0, 0,  len / 2, y1 / 2,  0, y0 / 2,
    0, 0,  len / 2, 0,  len / 2, y0 / 2,
    0, 0,  len / 2, y0 / 2,  0, y1 / 2,
    0, 0,  dep / 2, 0,  dep / 2, y0 / 2,
    0, 0,  dep / 2, y0 / 2,  0, y0 / 2,
    0, 0,  dep / 2, 0,  dep / 2, y1 / 2,
    0, 0,  dep / 2, y1 / 2,  0, y1 / 2,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildInstancedBatch(
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  items: InstanceTransform[],
  receiveShadow = false,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = receiveShadow;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/** Pushes a beam connecting two 3D points into an InstanceTransform list. */
function pushStrut(
  list: InstanceTransform[],
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  thickness: number,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return;
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const euler = new THREE.Euler().setFromQuaternion(quat);
  list.push({
    x: (x1 + x2) / 2,
    y: (y1 + y2) / 2,
    z: (z1 + z2) / 2,
    sx: thickness,
    sy: len,
    sz: thickness,
    rx: euler.x,
    ry: euler.y,
    rz: euler.z,
  });
}

export function buildSwitchyardScene(scene: THREE.Scene, anisotropy: number) {
  const root = new THREE.Group();
  root.name = "Switchyard";
  scene.add(root);

  // Coastal industrial golden-dusk atmosphere
  scene.background = new THREE.Color("#2b384a");
  scene.fog = new THREE.FogExp2("#465568", 0.011);

  const skyGeo = new THREE.SphereGeometry(185, 24, 14);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      horizon: { value: new THREE.Color("#8894a4") },
      zenith: { value: new THREE.Color("#1f304b") },
      glow: { value: new THREE.Color("#e09b68") },
      haze: { value: new THREE.Color("#5b697c") },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 glow;
      uniform vec3 haze;
      void main() {
        vec3 ray = normalize(vDir);
        float h = smoothstep(-0.06, 0.58, ray.y);
        float sunDot = max(0.0, dot(ray, normalize(vec3(-0.74, 0.12, -0.66))));
        float sunGlow = pow(sunDot, 8.0);
        float band = exp(-abs(ray.y - 0.03) * 10.0);
        vec3 col = mix(horizon, zenith, h);
        col = mix(col, haze, band * 0.28);
        col = mix(col, glow, sunGlow * (1.0 - h) * 0.78);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const backdrop = new THREE.Mesh(skyGeo, skyMat);
  backdrop.renderOrder = -1;
  root.add(backdrop);

  // Balanced outdoor lighting with ONE tight 1024x1024 sun shadow map
  const hemi = new THREE.HemisphereLight("#c2daf2", "#474c52", 2.05);
  const sun = new THREE.DirectionalLight("#ffe0b8", 2.35);
  sun.position.set(-24, 27, -16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -27,
    right: 27,
    bottom: -24,
    top: 24,
    near: 4,
    far: 88,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;

  const fill = new THREE.DirectionalLight("#95b4d9", 0.7);
  fill.position.set(22, 16, 18);
  fill.castShadow = false;
  root.add(hemi, sun, sun.target, fill);

  // Core textured materials for playable blocks
  const materials = Object.fromEntries(
    (Object.keys(BASE_COLORS) as YardSurface[]).map((kind) => [
      kind,
      new THREE.MeshStandardMaterial({
        map: buildSurfaceTexture(kind, anisotropy),
        roughness: kind === "asphalt" ? 0.92 : kind === "concrete" ? 0.93 : kind === "grating" ? 0.65 : 0.72,
        metalness: kind === "grating" ? 0.38 : kind === "steel" ? 0.32 : 0.06,
      }),
    ]),
  ) as Record<YardSurface, THREE.MeshStandardMaterial>;

  // Varied grounded industrial secondary materials (instanced batches)
  const trimMat = new THREE.MeshStandardMaterial({ color: "#232830", roughness: 0.72, metalness: 0.36 });
  const pipeMat = new THREE.MeshStandardMaterial({ color: "#7f8894", roughness: 0.45, metalness: 0.58 });
  const hazardMat = new THREE.MeshStandardMaterial({ color: "#cf9d30", roughness: 0.76, metalness: 0.06 });
  const laneMat = new THREE.MeshStandardMaterial({ color: "#bac1ca", roughness: 0.92, metalness: 0 });
  const concreteDetailMat = new THREE.MeshStandardMaterial({ color: "#6c727a", roughness: 0.92, metalness: 0.04 });
  const oliveMat = new THREE.MeshStandardMaterial({ color: "#4e5e4b", roughness: 0.76, metalness: 0.1 });
  const ochreMat = new THREE.MeshStandardMaterial({ color: "#916f3b", roughness: 0.76, metalness: 0.08 });
  const slateMat = new THREE.MeshStandardMaterial({ color: "#3b5266", roughness: 0.74, metalness: 0.14 });
  const rustExtMat = new THREE.MeshStandardMaterial({ color: "#8c5136", roughness: 0.78, metalness: 0.08 });
  const amberMat = new THREE.MeshBasicMaterial({ color: "#ffd58c" });
  // Rare maroon accent — tiny aviation beacons & subtle nameplate pins only
  const maroonMat = new THREE.MeshBasicMaterial({ color: "#9e2742" });
  const skylineMat = new THREE.MeshStandardMaterial({ color: "#252f3d", roughness: 0.96, metalness: 0.05 });

  // Instance queues
  const trimList: InstanceTransform[] = [];
  const pipeList: InstanceTransform[] = [];
  const hazardList: InstanceTransform[] = [];
  const laneList: InstanceTransform[] = [];
  const concreteList: InstanceTransform[] = [];
  const oliveList: InstanceTransform[] = [];
  const ochreList: InstanceTransform[] = [];
  const slateList: InstanceTransform[] = [];
  const rustExtList: InstanceTransform[] = [];
  const amberList: InstanceTransform[] = [];
  const maroonList: InstanceTransform[] = [];
  const skylineList: InstanceTransform[] = [];

  // Subtle harbor basin water plane beyond the pier deck
  const waterGeo = new THREE.PlaneGeometry(340, 340);
  const waterMat = new THREE.MeshStandardMaterial({
    color: "#1e2f40",
    roughness: 0.28,
    metalness: 0.45,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -2.2;
  water.receiveShadow = false;
  root.add(water);

  // Build main playable blocks with world-space UVs
  for (const { id, aabb: a, surface } of SWITCHYARD.blocks) {
    const w = a.maxX - a.minX;
    const h = a.maxY - a.minY;
    const d = a.maxZ - a.minZ;
    const x = (a.minX + a.maxX) / 2;
    const y = (a.minY + a.maxY) / 2;
    const z = (a.minZ + a.maxZ) / 2;

    const geo = createWorldBoxGeometry(w, h, d, surface === "asphalt" ? 4 : 2);
    const mesh = new THREE.Mesh(geo, materials[surface]);
    mesh.name = id;
    mesh.position.set(x, y, z);
    mesh.castShadow = surface !== "asphalt" && !id.endsWith("-rail");
    mesh.receiveShadow = true;
    root.add(mesh);

    if (surface === "teal" || surface === "rust") {
      // Dark steel container corner castings & perimeter frames
      for (const cx of [a.minX, a.maxX]) {
        for (const cz of [a.minZ, a.maxZ]) {
          trimList.push({ x: cx, y, z: cz, sx: 0.14, sy: h + 0.05, sz: 0.14 });
        }
      }
      trimList.push({ x, y: a.minY + 0.1, z, sx: w + 0.16, sy: 0.15, sz: d + 0.14 });
      trimList.push({ x, y: containerRoofTrimCenterY(a.maxY, 0.15), z, sx: w + 0.16, sy: 0.15, sz: d + 0.14 });

      // Crisp pale stencil stripe & container roof detail (HVAC / vent hatch)
      laneList.push({ x, y: a.minY + h * 0.62, z, sx: w + 0.03, sy: 0.12, sz: d + 0.03 });
      if (h > 2.2) {
        // Rooftop AC/vent unit & steel conduit run to kill flat top silhouettes
        pipeList.push({ x: x - w * 0.18, y: a.maxY + 0.14, z, sx: Math.min(1.4, w * 0.3), sy: 0.28, sz: Math.min(1.1, d * 0.45) });
        trimList.push({ x: x + w * 0.2, y: a.maxY + 0.07, z, sx: 0.65, sy: 0.14, sz: 0.65 });
      }
    } else if (surface === "concrete" && h >= 1.1) {
      // Recessed precast coping cap on parapets & baffles
      concreteList.push({ x, y: a.maxY + 0.04, z, sx: w + 0.08, sy: 0.09, sz: d + 0.08 });
      trimList.push({ x, y: a.minY + 0.08, z, sx: w + 0.06, sy: 0.16, sz: d + 0.06 });
    } else if (surface === "steel" && h >= 2.0) {
      trimList.push({ x, y: containerRoofTrimCenterY(a.maxY, 0.14), z, sx: w + 0.1, sy: 0.14, sz: d + 0.1 });
      hazardList.push({ x, y: a.minY + h * 0.52, z, sx: w + 0.04, sy: 0.12, sz: d + 0.04 });
      pipeList.push({ x, y: a.maxY + 0.12, z, sx: 0.75, sy: 0.24, sz: 0.75 });
    }
  }

  // Smooth sloped industrial ramps matching SWITCHYARD.ramps exactly
  for (const r of SWITCHYARD.ramps) {
    const geo = createRampGeometry(r.minX, r.maxX, r.minZ, r.maxZ, r.startY, r.endY);
    const mesh = new THREE.Mesh(geo, materials.grating);
    mesh.name = r.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);

    const len = r.maxX - r.minX;
    const dy = r.endY - r.startY;
    const slopeLen = Math.hypot(len, dy);
    const slopeAngle = Math.atan2(dy, len);
    const cx = (r.minX + r.maxX) / 2;
    const cy = (r.startY + r.endY) / 2;

    for (const edgeZ of [r.minZ, r.maxZ]) {
      trimList.push({ x: cx, y: cy + 0.08, z: edgeZ, sx: slopeLen, sy: 0.18, sz: 0.14, rz: slopeAngle });
      hazardList.push({ x: cx, y: cy + 0.23, z: edgeZ, sx: slopeLen, sy: 0.06, sz: 0.07, rz: slopeAngle });
    }
  }

  // Raised Transfer Deck base plinth skirt, edge nosing, & overhead landmark gantry
  for (const side of [-1, 1]) {
    hazardList.push({ x: 0, y: 1.815, z: side * 3.92, sx: 10.04, sy: 0.035, sz: 0.14 });
    trimList.push({ x: side * 4.92, y: 1.815, z: 2.9, sx: 0.14, sy: 0.05, sz: 2.2 });
    trimList.push({ x: side * 4.92, y: 1.815, z: -2.9, sx: 0.14, sy: 0.05, sz: 2.2 });

    // Central gantry portal columns with diagonal gussets
    for (const colX of [-4.65, 4.65]) {
      trimList.push({ x: colX, y: 4.1, z: side * 3.85, sx: 0.24, sy: 4.6, sz: 0.24 });
      hazardList.push({ x: colX, y: 2.1, z: side * 3.85, sx: 0.28, sy: 0.34, sz: 0.28 });
    }
    trimList.push({ x: 0, y: 6.3, z: side * 3.85, sx: 9.6, sy: 0.24, sz: 0.26 });
    trimList.push({ x: 0, y: 6.95, z: side * 3.85, sx: 9.6, sy: 0.16, sz: 0.2 });
    // Lattice bracing along central truss
    for (let bx = -4.2; bx < 4.2; bx += 1.4) {
      pushStrut(trimList, bx, 6.32, side * 3.85, bx + 1.4, 6.92, side * 3.85, 0.08);
      pushStrut(trimList, bx + 1.4, 6.32, side * 3.85, bx, 6.92, side * 3.85, 0.08);
    }
    // Warm amber overhead task lamps under central portal
    for (const lx of [-2.8, 0, 2.8]) {
      amberList.push({ x: lx, y: 6.14, z: side * 3.85, sx: 0.9, sy: 0.06, sz: 0.18 });
    }
  }
  for (const crossX of [-4.65, 0, 4.65]) {
    trimList.push({ x: crossX, y: 6.3, z: 0, sx: 0.2, sy: 0.2, sz: 7.7 });
  }
  // Galvanized conduit pipes running over the central portal
  for (const pz of [-1.2, 1.2]) {
    pipeList.push({ x: 0, y: 6.52, z: pz, sx: 9.8, sy: 0.14, sz: 0.14 });
  }

  // Two high overhead pipe-bridge trusses spanning north & south approaches (outside walk path)
  for (const bz of [-13.2, 13.2]) {
    // Support columns just outside west/east parapets
    for (const sx of [-24.8, 24.8]) {
      trimList.push({ x: sx, y: 3.4, z: bz, sx: 0.36, sy: 6.8, sz: 0.36 });
      trimList.push({ x: sx, y: 3.4, z: bz + 1.1, sx: 0.36, sy: 6.8, sz: 0.36 });
      pushStrut(trimList, sx, 2.2, bz, sx, 4.4, bz + 1.1, 0.11);
      pushStrut(trimList, sx, 4.4, bz, sx, 6.4, bz + 1.1, 0.11);
    }
    // Span beams & bundled industrial pipes
    trimList.push({ x: 0, y: 6.6, z: bz, sx: 50, sy: 0.22, sz: 0.22 });
    trimList.push({ x: 0, y: 6.6, z: bz + 1.1, sx: 50, sy: 0.22, sz: 0.22 });
    pipeList.push({ x: 0, y: 6.88, z: bz + 0.32, sx: 50.4, sy: 0.18, sz: 0.18 });
    pipeList.push({ x: 0, y: 6.88, z: bz + 0.72, sx: 50.4, sy: 0.14, sz: 0.14 });
    // Truss cross-members & hanging sodium-amber yard lamps
    for (let tx = -21; tx <= 21; tx += 6) {
      trimList.push({ x: tx, y: 6.6, z: bz + 0.55, sx: 0.14, sy: 0.14, sz: 1.1 });
      if (Math.abs(tx) === 9 || Math.abs(tx) === 21) {
        trimList.push({ x: tx, y: 6.32, z: bz + 0.55, sx: 0.08, sy: 0.4, sz: 0.08 });
        amberList.push({ x: tx, y: 6.08, z: bz + 0.55, sx: 0.72, sy: 0.09, sz: 0.34 });
      }
    }
  }

  // Painted floor lane dashes, rail tracks, perimeter curbs, & light masts
  for (const side of [-1, 1]) {
    // Embedded twin steel rail tracks running E-W along the yard approaches
    const railCenterZ = side * 16.9;
    for (const rOff of [-0.62, 0.62]) {
      pipeList.push({ x: 0, y: 0.012, z: railCenterZ + rOff, sx: 46.6, sy: 0.024, sz: 0.08 });
    }
    for (let rx = -22; rx <= 22; rx += 1.6) {
      trimList.push({ x: rx, y: 0.005, z: railCenterZ, sx: 0.22, sy: 0.01, sz: 1.62 });
    }
    // Subtle ramp approach lane ticks
    for (let i = 0; i < 3; i++) {
      hazardList.push({ x: side * (11.5 + i * 2.0), y: 0.01, z: 0, sx: 0.9, sy: 0.012, sz: 0.12 });
    }
    // Recessed concrete apron curb just inside parapets
    concreteList.push({ x: 0, y: 0.05, z: side * 19.2, sx: 46.8, sy: 0.1, sz: 0.45 });
    // Muted hazard-yellow corner chevron strips near parapet bases
    for (let hx = -18; hx <= 18; hx += 12) {
      hazardList.push({ x: hx, y: 0.14, z: side * 19.38, sx: 2.2, sy: 0.12, sz: 0.04 });
    }
    // Floodlight masts on perimeter corners
    for (const z of [-13.5, 13.5]) {
      trimList.push({ x: side * 22.1, y: 2.9, z, sx: 0.18, sy: 5.8, sz: 0.18 });
      trimList.push({ x: side * 21.3, y: 5.7, z, sx: 1.6, sy: 0.14, sz: 0.26 });
      amberList.push({ x: side * 20.6, y: 5.58, z, sx: 0.62, sy: 0.1, sz: 0.42 });
    }
  }

  // Tall Harbor / Ship-to-Shore Gantry Crane framing the West-Northwest flank
  {
    const cx = -32.5;
    const cz = -4.0;
    const legSpanX = 4.6;
    const legSpanZ = 6.5;
    const portalH = 12.5;
    const apexH = 21.5;

    // Concrete crane rail piers
    for (const dx of [-legSpanX, legSpanX]) {
      concreteList.push({ x: cx + dx, y: -0.6, z: cz, sx: 1.6, sy: 1.4, sz: 19.0 });
      pipeList.push({ x: cx + dx, y: 0.16, z: cz, sx: 0.18, sy: 0.14, sz: 18.8 });
    }
    // 4 tapered A-frame legs rising to portal beam
    const corners: Array<[number, number]> = [
      [-legSpanX, -legSpanZ],
      [legSpanX, -legSpanZ],
      [-legSpanX, legSpanZ],
      [legSpanX, legSpanZ],
    ];
    for (const [lx, lz] of corners) {
      pushStrut(trimList, cx + lx, 0, cz + lz, cx + lx * 0.65, portalH, cz + lz * 0.6, 0.56);
    }
    // Portal cross-ties & X-bracing
    pushStrut(trimList, cx - legSpanX, 6.2, cz - legSpanZ, cx + legSpanX, 6.2, cz - legSpanZ, 0.34);
    pushStrut(trimList, cx - legSpanX, 6.2, cz + legSpanZ, cx + legSpanX, 6.2, cz + legSpanZ, 0.34);
    pushStrut(trimList, cx - legSpanX * 0.65, portalH, cz - legSpanZ * 0.6, cx + legSpanX * 0.65, portalH, cz - legSpanZ * 0.6, 0.52);
    pushStrut(trimList, cx - legSpanX * 0.65, portalH, cz + legSpanZ * 0.6, cx + legSpanX * 0.65, portalH, cz + legSpanZ * 0.6, 0.52);
    pushStrut(trimList, cx - legSpanX * 0.65, portalH, cz - legSpanZ * 0.6, cx - legSpanX * 0.65, portalH, cz + legSpanZ * 0.6, 0.44);
    pushStrut(trimList, cx + legSpanX * 0.65, portalH, cz - legSpanZ * 0.6, cx + legSpanX * 0.65, portalH, cz + legSpanZ * 0.6, 0.44);
    // Diagonal bracing between legs
    pushStrut(trimList, cx - legSpanX, 0.4, cz - legSpanZ, cx + legSpanX * 0.65, portalH, cz - legSpanZ * 0.6, 0.18);
    pushStrut(trimList, cx + legSpanX, 0.4, cz - legSpanZ, cx - legSpanX * 0.65, portalH, cz - legSpanZ * 0.6, 0.18);
    pushStrut(trimList, cx - legSpanX, 0.4, cz + legSpanZ, cx + legSpanX * 0.65, portalH, cz + legSpanZ * 0.6, 0.18);
    pushStrut(trimList, cx + legSpanX, 0.4, cz + legSpanZ, cx - legSpanX * 0.65, portalH, cz + legSpanZ * 0.6, 0.18);

    // Upper A-frame apex tower
    for (const tz of [-2.4, 2.4]) {
      pushStrut(trimList, cx - legSpanX * 0.65, portalH, cz + tz, cx, apexH, cz + tz * 0.35, 0.38);
      pushStrut(trimList, cx + legSpanX * 0.65, portalH, cz + tz, cx, apexH, cz + tz * 0.35, 0.38);
    }
    pushStrut(trimList, cx, apexH, cz - 1.0, cx, apexH, cz + 1.0, 0.42);
    // Tiny rare maroon aviation beacon at crane peak
    maroonList.push({ x: cx, y: apexH + 0.45, z: cz, sx: 0.32, sy: 0.32, sz: 0.32 });

    // Long cantilevered truss boom extending East over the yard edge
    const boomY = portalH + 0.6;
    const boomStartX = cx - 10.5;
    const boomEndX = cx + 19.0;
    for (const bz of [-1.4, 1.4]) {
      pushStrut(trimList, boomStartX, boomY, cz + bz, boomEndX, boomY, cz + bz, 0.42);
      pushStrut(trimList, boomStartX + 1.2, boomY + 1.5, cz + bz, boomEndX - 1.5, boomY + 1.2, cz + bz, 0.24);
      // Forestay & backstay steel cables to apex
      pushStrut(pipeList, cx, apexH, cz + bz * 0.5, boomEndX - 2.0, boomY + 1.0, cz + bz, 0.1);
      pushStrut(pipeList, cx, apexH, cz + bz * 0.5, boomStartX + 1.5, boomY + 1.0, cz + bz, 0.1);
    }
    // Hazard yellow boom tip
    hazardList.push({ x: boomEndX, y: boomY, z: cz, sx: 1.0, sy: 0.52, sz: 3.1 });
    // Crane machinery house / trolley cab
    slateList.push({ x: cx - 2.0, y: boomY + 1.35, z: cz, sx: 4.8, sy: 2.3, sz: 3.4 });
    amberList.push({ x: cx + 0.45, y: boomY + 1.3, z: cz, sx: 0.14, sy: 0.65, sz: 2.4 });

    // Hanging hoist cables, spreader bar & suspended shipping container
    const hookX = cx + 11.5;
    const containerY = 7.4;
    for (const hx of [-1.9, 1.9]) {
      for (const hz of [-0.9, 0.9]) {
        pushStrut(pipeList, hookX + hx * 0.35, boomY, cz + hz * 0.5, hookX + hx, containerY + 1.35, cz + hz, 0.06);
      }
    }
    hazardList.push({ x: hookX, y: containerY + 1.38, z: cz, sx: 6.4, sy: 0.26, sz: 2.5 });
    oliveList.push({ x: hookX, y: containerY, z: cz, sx: 6.2, sy: 2.45, sz: 2.45 });
  }

  // Multi-tiered exterior shipping container stacks (varied muted industrial colors)
  const extStacks: Array<{ x: number; z: number; tiers: number; rotY?: number; palette: InstanceTransform[][] }> = [
    // East pier stack cluster
    { x: 30.5, z: -12, tiers: 3, palette: [slateList, ochreList, rustExtList] },
    { x: 30.5, z: -5, tiers: 2, palette: [oliveList, slateList] },
    { x: 30.5, z: 4, tiers: 3, palette: [rustExtList, oliveList, ochreList] },
    { x: 30.5, z: 11.5, tiers: 2, palette: [ochreList, slateList] },
    // North warehouse yard stacks
    { x: -12, z: -27, tiers: 2, rotY: Math.PI / 2, palette: [oliveList, rustExtList] },
    { x: 2, z: -27, tiers: 3, rotY: Math.PI / 2, palette: [slateList, ochreList, oliveList] },
    { x: 16, z: -27, tiers: 2, rotY: Math.PI / 2, palette: [rustExtList, slateList] },
    // South flank stacks
    { x: -14, z: 27, tiers: 2, rotY: Math.PI / 2, palette: [ochreList, slateList] },
    { x: 1, z: 27, tiers: 2, rotY: Math.PI / 2, palette: [oliveList, ochreList] },
    { x: 15, z: 27, tiers: 3, rotY: Math.PI / 2, palette: [slateList, rustExtList, oliveList] },
  ];
  for (const s of extStacks) {
    const ry = s.rotY ?? 0;
    const isTurned = Math.abs(ry) > 0.1;
    const cw = isTurned ? 6.4 : 2.6;
    const cd = isTurned ? 2.6 : 6.4;
    for (let t = 0; t < s.tiers; t++) {
      const cy = 1.3 + t * 2.62;
      s.palette[t % s.palette.length].push({ x: s.x, y: cy, z: s.z, sx: cw, sy: 2.55, sz: cd });
      // Thin dark trim rim at roof level for crisp stacked readability
      trimList.push({ x: s.x, y: cy + 1.28, z: s.z, sx: cw + 0.08, sy: 0.09, sz: cd + 0.08 });
    }
  }

  // Exterior Jersey-style concrete barriers along the pier access lane
  for (let bx = -20; bx <= 20; bx += 5) {
    concreteList.push({ x: bx, y: 0.45, z: -22.2, sx: 2.8, sy: 0.9, sz: 0.65 });
    concreteList.push({ x: bx, y: 0.45, z: 22.2, sx: 2.8, sy: 0.9, sz: 0.65 });
  }

  // Concrete pier deck slab & distant multi-tiered harbor warehouse skyline
  concreteList.push({ x: 0, y: -1.1, z: 0, sx: 78, sy: 1.8, sz: 68 });
  for (let i = 0; i < 24; i++) {
    const angle = (i * Math.PI * 2) / 24;
    const radius = 64 + (i % 4) * 7;
    const height = 5 + ((i * 11) % 15) * 0.85;
    const bw = 7 + (i % 4) * 2.4;
    const bd = 7 + (i % 3) * 2;
    const sx = Math.cos(angle) * radius;
    const sz = Math.sin(angle) * radius;
    skylineList.push({ x: sx, y: height / 2 - 2, z: sz, sx: bw, sy: height, sz: bd, ry: -angle });
    // Rooftop penthouse / vent block for skyline dimensionality
    if (i % 2 === 0) {
      skylineList.push({ x: sx, y: height - 1.3, z: sz, sx: bw * 0.42, sy: 1.8, sz: bd * 0.42, ry: -angle });
    }
    if (i % 6 === 0) {
      maroonList.push({ x: sx, y: height - 0.1, z: sz, sx: 0.34, sy: 0.34, sz: 0.34 });
    }
  }

  // Commit all instanced batches using ONE shared unit BoxGeometry
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  root.add(buildInstancedBatch("sy_trim", unitBox, trimMat, trimList, false));
  root.add(buildInstancedBatch("sy_pipes", unitBox, pipeMat, pipeList, false));
  root.add(buildInstancedBatch("sy_hazard", unitBox, hazardMat, hazardList, false));
  root.add(buildInstancedBatch("sy_lanes", unitBox, laneMat, laneList, false));
  root.add(buildInstancedBatch("sy_concrete_detail", unitBox, concreteDetailMat, concreteList, true));
  root.add(buildInstancedBatch("sy_olive", unitBox, oliveMat, oliveList, false));
  root.add(buildInstancedBatch("sy_ochre", unitBox, ochreMat, ochreList, false));
  root.add(buildInstancedBatch("sy_slate", unitBox, slateMat, slateList, false));
  root.add(buildInstancedBatch("sy_rust_ext", unitBox, rustExtMat, rustExtList, false));
  root.add(buildInstancedBatch("sy_amber", unitBox, amberMat, amberList, false));
  root.add(buildInstancedBatch("sy_maroon_beacons", unitBox, maroonMat, maroonList, false));
  root.add(buildInstancedBatch("sy_skyline", unitBox, skylineMat, skylineList, false));

  // Crisp industrial callout signs mounted on parapets & central gantry
  const signGeo = new THREE.PlaneGeometry(3.2, 0.8);
  const signs: Array<{ label: string; sub: string; accent: string; x: number; y: number; z: number; ry: number }> = [
    { label: "NORTH", sub: "RELAY 01 // FREIGHT", accent: "#cf9d30", x: -12, y: 1.55, z: -19.34, ry: 0 },
    { label: "SOUTH", sub: "RELAY 03 // LOADING", accent: "#cf9d30", x: 12, y: 1.55, z: 19.34, ry: Math.PI },
    { label: "DECK", sub: "RELAY 02 // CENTER", accent: "#64f5e2", x: 0, y: 6.3, z: 4.02, ry: 0 },
    { label: "DECK", sub: "RELAY 02 // CENTER", accent: "#64f5e2", x: 0, y: 6.3, z: -4.02, ry: Math.PI },
  ];
  for (const s of signs) {
    const mat = new THREE.MeshBasicMaterial({
      map: buildSignTexture(s.label, s.sub, s.accent, anisotropy),
    });
    const sign = new THREE.Mesh(signGeo, mat);
    sign.position.set(s.x, s.y, s.z);
    sign.rotation.y = s.ry;
    root.add(sign);
  }

  // Relay markers — shared geometries, zero per-frame allocations
  const floorRingGeo = new THREE.RingGeometry(RELAY_RADIUS - 0.11, RELAY_RADIUS, 48);
  const innerRingGeo = new THREE.RingGeometry(RELAY_RADIUS - 0.5, RELAY_RADIUS - 0.44, 48);
  const haloGeo = new THREE.CylinderGeometry(0.1, 0.24, 4.1, 10, 1, true);
  const diamondGeo = new THREE.OctahedronGeometry(0.32);

  const relayMeshes = RELAYS.map((relay) => {
    const color = new THREE.MeshBasicMaterial({ color: "#64f5e2", side: THREE.DoubleSide });
    const innerMat = new THREE.MeshBasicMaterial({
      color: "#64f5e2",
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const floor = new THREE.Mesh(floorRingGeo, color);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(relay.x, relay.y + 0.025, relay.z);
    root.add(floor);

    const inner = new THREE.Mesh(innerRingGeo, innerMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(relay.x, relay.y + 0.022, relay.z);
    root.add(inner);

    const haloMat = new THREE.MeshBasicMaterial({
      color: "#55fce3",
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.set(relay.x, relay.y + 2.05, relay.z);
    root.add(halo);

    const diamond = new THREE.Mesh(diamondGeo, color);
    diamond.position.set(relay.x, relay.y + 4.15, relay.z);
    root.add(diamond);
    return { color, innerMat, inner, halo, haloMat, diamond, relay };
  });

  const colOpen = new THREE.Color("#64f5e2");
  const colContested = new THREE.Color("#ffb04c");
  const colInactive = new THREE.Color("#525c68");

  return {
    updateRelay(index: number, contested: boolean, elapsed: number) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.5);
      for (let i = 0; i < relayMeshes.length; i++) {
        const marker = relayMeshes[i];
        const active = i === index;
        const target = active ? (contested ? colContested : colOpen) : colInactive;
        marker.color.color.copy(target);
        marker.inner.visible = active;
        marker.halo.visible = active;
        marker.diamond.visible = active;
        if (active) {
          marker.innerMat.color.copy(target);
          marker.innerMat.opacity = 0.2 + pulse * 0.28;
          marker.haloMat.color.copy(target);
          marker.haloMat.opacity = contested ? 0.22 + pulse * 0.14 : 0.18 + pulse * 0.08;
          marker.diamond.rotation.y = elapsed * 2.1;
          marker.diamond.position.y = marker.relay.y + 4.15 + Math.sin(elapsed * 3.0) * 0.16;
        }
      }
    },
    dispose() {
      sun.shadow.dispose();
      root.removeFromParent();
      disposeModel(root);
    },
  };
}
