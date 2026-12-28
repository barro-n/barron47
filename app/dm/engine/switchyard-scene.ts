import * as THREE from "three";
import { disposeModel } from "./scene-resources";
import { RELAYS, RELAY_RADIUS, SWITCHYARD, type YardSurface } from "./switchyard";

const BASE_COLORS: Record<YardSurface, string> = {
  asphalt: "#404956",
  concrete: "#77858c",
  teal: "#287f81",
  rust: "#a3492f",
  steel: "#526775",
  grating: "#536274",
};

function canvas(size: number) {
  const surface = document.createElement("canvas");
  surface.width = surface.height = size;
  const ctx = surface.getContext("2d");
  if (!ctx) throw new Error("Switchyard needs a 2D canvas to build its textures.");
  return { surface, ctx };
}

function textureFor(kind: YardSurface, anisotropy: number) {
  const size = 256;
  const { surface, ctx } = canvas(size);
  ctx.fillStyle = BASE_COLORS[kind];
  ctx.fillRect(0, 0, size, size);
  let seed = 21;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 8500; i++) {
    const shade = random() < 0.52 ? 0 : 255;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${random() * 0.24})`;
    const w = random() * 3 + 0.6;
    ctx.fillRect(random() * size, random() * size, w, w * 0.7);
  }

  if (kind === "teal" || kind === "rust" || kind === "steel") {
    // Rolled ribs, chip marks, and rain streaks on painted freight panels.
    for (let x = 0; x < size; x += 32) {
      ctx.fillStyle = "rgba(0,0,0,.28)";
      ctx.fillRect(x + 23, 0, 9, size);
      ctx.fillStyle = "rgba(255,255,255,.17)";
      ctx.fillRect(x + 3, 0, 4, size);
      ctx.fillStyle = "rgba(35,23,22,.27)";
      ctx.fillRect(x + 19, 0, 2, 11 + random() * 188);
    }
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = "rgba(42,26,22,.47)";
      ctx.fillRect(random() * size, random() * size, 1 + random() * 7, 1.5);
    }
  } else if (kind === "grating") {
    for (let z = 0; z < size; z += 16) {
      for (let x = 0; x < size; x += 16) {
        ctx.fillStyle = "rgba(7,15,26,.6)";
        ctx.fillRect(x + 3, z + 5, 11, 6);
        ctx.fillStyle = "rgba(200,219,235,.2)";
        ctx.fillRect(x + 3, z + 11, 11, 1);
      }
    }
  } else if (kind === "concrete") {
    ctx.fillStyle = "rgba(33,42,46,.24)";
    ctx.fillRect(0, 0, 4, size);
    ctx.fillRect(0, 0, size, 3);
    for (let i = 0; i < 160; i++) {
      ctx.fillRect(random() * size, random() * size, 2, 2 + random() * 3);
    }
  } else {
    ctx.strokeStyle = "rgba(13,21,29,.36)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 110);
    ctx.lineTo(51, 120);
    ctx.lineTo(91, 109);
    ctx.lineTo(157, 123);
    ctx.lineTo(224, 104);
    ctx.lineTo(256, 110);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  return map;
}

export function buildSwitchyardScene(scene: THREE.Scene, anisotropy: number) {
  const root = new THREE.Group();
  root.name = "Switchyard";
  scene.add(root);
  scene.background = new THREE.Color("#394e70");
  scene.fog = new THREE.FogExp2("#556780", 0.013);
  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(190, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      horizon: { value: new THREE.Color("#79859a") },
      zenith: { value: new THREE.Color("#263b66") },
      glow: { value: new THREE.Color("#d1895f") },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 glow;
      void main() {
        vec3 ray = normalize(direction);
        float height = smoothstep(-0.08, 0.60, ray.y);
        float sunset = pow(max(0.0, dot(ray, normalize(vec3(-0.65, 0.02, -0.76)))), 9.0);
        vec3 color = mix(horizon, zenith, height);
        color = mix(color, glow, sunset * (1.0 - height) * 0.79);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  backdrop.renderOrder = -1;
  root.add(backdrop);

  const sky = new THREE.HemisphereLight("#b0dcff", "#54617c", 2.1);
  const sun = new THREE.DirectionalLight("#ffd6a4", 2.15);
  sun.position.set(-21, 25, -14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -31, right: 31, bottom: -29, top: 29, near: 1, far: 100 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.03;
  root.add(sky, sun, sun.target);

  const materials = Object.fromEntries(
    (Object.keys(BASE_COLORS) as YardSurface[]).map((kind) => [kind, new THREE.MeshStandardMaterial({
      map: textureFor(kind, anisotropy),
      roughness: kind === "asphalt" || kind === "concrete" ? 0.95 : 0.75,
      metalness: kind === "grating" ? 0.25 : 0,
    })]),
  ) as Record<YardSurface, THREE.MeshStandardMaterial>;

  function box(x: number, y: number, z: number, w: number, h: number, d: number, material: THREE.Material) {
    const geometry = new THREE.BoxGeometry(w, h, d);
    const uv = geometry.attributes.uv;
    const dimensions = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 6; i++) {
      const [u, v] = dimensions[i];
      for (let j = i * 4; j < i * 4 + 4; j++) uv.setXY(j, uv.getX(j) * u / 2, uv.getY(j) * v / 2);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }

  const trim = new THREE.MeshStandardMaterial({ color: "#263841", roughness: 0.76 });
  const yellow = new THREE.MeshStandardMaterial({ color: "#e8a63b", roughness: 0.88 });
  const lane = new THREE.MeshStandardMaterial({ color: "#98adbb", roughness: 0.95 });
  const amber = new THREE.MeshBasicMaterial({ color: "#ffd897" });
  const skyline = new THREE.MeshStandardMaterial({ color: "#26354d", roughness: 1 });

  for (const { aabb: a, surface } of SWITCHYARD.blocks) {
    const w = a.maxX - a.minX;
    const h = a.maxY - a.minY;
    const d = a.maxZ - a.minZ;
    const x = (a.minX + a.maxX) / 2;
    const z = (a.minZ + a.maxZ) / 2;
    const mesh = box(x, (a.minY + a.maxY) / 2, z, w, h, d, materials[surface]);
    mesh.castShadow = surface !== "asphalt";
    mesh.receiveShadow = true;

    if (surface === "teal" || surface === "rust") {
      for (const cornerX of [a.minX, a.maxX]) {
        for (const cornerZ of [a.minZ, a.maxZ]) {
          box(cornerX, a.minY + h / 2, cornerZ, 0.14, h + 0.04, 0.14, trim);
        }
      }
      for (const edgeY of [a.minY + 0.12, a.maxY - 0.08]) {
        box(x, edgeY, z, w + 0.16, 0.14, d + 0.12, trim);
      }
    }
    if (surface === "grating" && w < 1) {
      box(x, a.maxY + 0.008, z, 0.075, 0.016, d - 0.12, yellow);
    }
  }

  for (const side of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      box(i * 5.6, 0.009, side * 16.9, 2.8, 0.012, 0.085, lane);
    }
    for (const z of [-14, 14]) {
      box(side * 22, 2.5, z, 0.19, 5, 0.19, trim);
      box(side * 21.2, 4.9, z, 1.6, 0.16, 0.26, trim);
      box(side * 20.5, 4.8, z, 0.45, 0.12, 0.42, amber);
    }
    // Gantry silhouettes beyond the parapets.
    for (const x of [side * 28, side * 37]) box(x, 3.2, side * 18, 0.55, 10, 0.64, trim);
    box(side * 32.5, 8.2, side * 18, 11, 0.5, 0.76, trim);
    box(side * 32.5, 6.3, side * 18, 0.08, 3.6, 0.08, trim);
    box(side * 32.5, 4.25, side * 18, 1.8, 0.5, 0.85, skyline);
  }

  box(0, -1.45, 0, 48, 1.8, 40, trim);
  box(0, -2.58, 0, 240, 0.45, 240, skyline);
  for (let i = 0; i < 28; i++) {
    const angle = i * Math.PI * 2 / 28;
    const radius = 56 + (i % 5) * 4;
    const height = 3.5 + ((i * 13) % 16) * 0.65;
    box(Math.cos(angle) * radius, height / 2 - 2, Math.sin(angle) * radius, 4 + i % 4, height, 5, skyline);
  }

  const relayMeshes = RELAYS.map((relay) => {
    const color = new THREE.MeshBasicMaterial({ color: "#64f5e2", side: THREE.DoubleSide });
    const floor = new THREE.Mesh(new THREE.RingGeometry(RELAY_RADIUS - 0.095, RELAY_RADIUS, 64), color);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(relay.x, relay.y + 0.026, relay.z);
    root.add(floor);

    const halo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.26, 4.2, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: "#55fce3", transparent: true, opacity: 0.28,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
    );
    halo.position.set(relay.x, relay.y + 2.1, relay.z);
    root.add(halo);

    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.34), color);
    diamond.position.set(relay.x, relay.y + 4.2, relay.z);
    root.add(diamond);
    return { color, halo, diamond, relay };
  });

  return {
    updateRelay(index: number, contested: boolean, elapsed: number) {
      for (const [i, marker] of relayMeshes.entries()) {
        const active = i === index;
        marker.color.color.set(active ? (contested ? "#ffb04c" : "#64f5e2") : "#4e646b");
        marker.halo.visible = active;
        marker.halo.material.color.set(contested ? "#ffb04c" : "#55fce3");
        marker.diamond.visible = active;
        marker.diamond.rotation.y = elapsed * 2.2;
        marker.diamond.position.y = marker.relay.y + 4.2 + Math.sin(elapsed * 3) * 0.18;
      }
    },
    dispose() {
      sun.shadow.dispose();
      root.removeFromParent();
      disposeModel(root);
    },
  };
}
