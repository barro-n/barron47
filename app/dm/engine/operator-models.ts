import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { DmBotModelKind } from "./types";

type Part = [number, number, number];
type Shape = "shell" | "oval" | "fabric";

const COLORS = {
  idf: { fabric: 0x536777, panel: 0x3e5263, armor: 0x29343d, trim: 0x8ba0ad, badge: 0x57b6e7, skin: 0xa97759, lens: 0x487b9c },
  terrorist: { fabric: 0x87765a, panel: 0x554e3d, armor: 0x3f4237, trim: 0xb6a080, badge: 0xefae4d, skin: 0xb78358, lens: 0x6a5736 },
  brute: { fabric: 0x42474d, panel: 0x2e343a, armor: 0x20252d, trim: 0x76808c, badge: 0xe95b50, skin: 0x986b53, lens: 0x7d2f29 },
};

export interface OperatorRig {
  hipPivot: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  lLegPivot: THREE.Group;
  rLegPivot: THREE.Group;
  lKnee: THREE.Group;
  rKnee: THREE.Group;
  lAnkle: THREE.Group;
  rAnkle: THREE.Group;
}

function pivot(parent: THREE.Group, name: string, at: Part): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...at);
  parent.add(group);
  return group;
}

function fabricGeometry(): THREE.BufferGeometry {
  const profiles = [
    [0, -0.5], [0.31, -0.5], [0.44, -0.4], [0.45, -0.2],
    [0.49, 0.04], [0.5, 0.26], [0.43, 0.43], [0.26, 0.5], [0, 0.5],
  ];
  return new THREE.LatheGeometry(profiles.map(([x, y]) => new THREE.Vector2(x, y)), 12);
}

export function createOperatorModels() {
  const source: Record<Shape, THREE.BufferGeometry> = {
    shell: new RoundedBoxGeometry(1, 1, 1, 1, 0.19),
    oval: new THREE.SphereGeometry(0.5, 16, 10),
    fabric: fabricGeometry(),
  };
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const templates = new Map<DmBotModelKind, THREE.Group>();
  const rotation = new THREE.Euler();
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  function material(color: number, roughness = 0.87, metalness = 0): THREE.MeshStandardMaterial {
    const result = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    materials.push(result);
    return result;
  }

  const rubber = material(0x202020);
  const hardware = material(0x697278, 0.51, 0.37);
  const patchBorder = material(0x191b1f);
  const light = material(0xcac6ad, 0.52);
  const textile = material(0xffffff);
  textile.vertexColors = true;
  const plated = material(0xffffff, 0.58, 0.18);
  plated.vertexColors = true;

  function build(kind: DmBotModelKind): THREE.Group {
    const colors = COLORS[kind];
    const cloth = material(colors.fabric);
    const panel = material(colors.panel);
    const armor = material(colors.armor, 0.64, 0.13);
    const trim = material(colors.trim);
    const badge = material(colors.badge);
    const skin = material(colors.skin);
    const lens = material(colors.lens, 0.26, 0.26);
    const heavy = kind === "brute";
    const scout = kind === "terrorist";
    const breadth = heavy ? 1.12 : scout ? 0.94 : 1;
    const root = new THREE.Group();
    const batches = new Map<THREE.Group, Map<THREE.Material, THREE.BufferGeometry[]>>();

    function piece(
      node: THREE.Group, mat: THREE.MeshStandardMaterial, shape: Shape, at: Part, size: Part, angles: Part = [0, 0, 0],
    ): void {
      const original = source[shape];
      const geo = original.index ? original.toNonIndexed() : original.clone();
      matrix.compose(position.set(...at), quaternion.setFromEuler(rotation.set(...angles)), scale.set(...size));
      geo.applyMatrix4(matrix);
      const surface = mat === lens ? lens : mat.roughness > 0.7 ? textile : plated;
      if (surface.vertexColors) {
        const color = new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
        for (let i = 0; i < color.count; i++) color.setXYZ(i, mat.color.r, mat.color.g, mat.color.b);
        geo.setAttribute("color", color);
      }
      let byMaterial = batches.get(node);
      if (!byMaterial) {
        byMaterial = new Map();
        batches.set(node, byMaterial);
      }
      const parts = byMaterial.get(surface);
      if (parts) parts.push(geo);
      else byMaterial.set(surface, [geo]);
    }

    function sleeve(node: THREE.Group, mat: THREE.MeshStandardMaterial, start: Part, end: Part, width: number, depth: number): void {
      const direction = new THREE.Vector3(...start).sub(new THREE.Vector3(...end));
      const length = direction.length();
      rotation.setFromQuaternion(quaternion.setFromUnitVectors(up, direction.normalize()));
      piece(node, mat, "fabric", [
        (start[0] + end[0]) * 0.5, (start[1] + end[1]) * 0.5, (start[2] + end[2]) * 0.5,
      ], [width, length + 0.025, depth], [rotation.x, rotation.y, rotation.z]);
    }

    const hips = pivot(root, "hipPivot", [0, 0.5, 0]);
    piece(hips, cloth, "shell", [0, -0.012, -0.004], [0.254 * breadth, 0.105, 0.155]);
    piece(hips, rubber, "shell", [0, 0.033, 0], [0.267 * breadth, 0.031, 0.171]);
    piece(hips, hardware, "shell", [0, 0.033, 0.089], [0.049, 0.027, 0.012]);
    piece(hips, armor, "shell", [-0.111 * breadth, 0.002, -0.067], [0.08, 0.097, 0.085]);
    piece(hips, panel, "shell", [0.084 * breadth, 0.005, -0.084], [0.115, 0.082, 0.074]);

    for (const side of [-1, 1]) {
      const prefix = side < 0 ? "l" : "r";
      const leg = pivot(hips, prefix + "LegPivot", [side * 0.081 * breadth, -0.015, 0]);
      const knee = pivot(leg, prefix + "Knee", [0, -0.218, 0]);
      const ankle = pivot(knee, prefix + "Ankle", [0, -0.213, -0.005]);
      piece(leg, cloth, "fabric", [0, -0.104, -0.002], [0.112 * breadth, 0.238, 0.135]);
      piece(leg, panel, "shell", [side * 0.039, -0.094, 0.006], [0.059, 0.123, 0.093]);
      piece(leg, trim, "shell", [side * 0.068, -0.061, 0.009], [0.007, 0.041, 0.072]);
      piece(leg, panel, "shell", [0, -0.179, 0.06], [0.087, 0.015, 0.012], [0.04, 0, side * 0.1]);
      piece(knee, cloth, "fabric", [0, -0.079, -0.004], [0.094 * breadth, 0.206, 0.111]);
      piece(knee, rubber, "shell", [0, -0.018, 0.006], [0.101 * breadth, 0.067, 0.117]);
      piece(knee, armor, "oval", [0, -0.014, 0.062], [0.089 * breadth, 0.081, 0.051]);
      piece(knee, trim, "shell", [0, -0.005, 0.085], [0.043, 0.015, 0.005]);
      piece(knee, panel, "shell", [0, -0.11, 0.023], [0.066, 0.089, 0.064]);
      piece(ankle, rubber, "shell", [0, 0.016, -0.004], [0.094, 0.061, 0.102]);
      piece(ankle, armor, "shell", [0, -0.006, 0.035], [0.098, 0.055, 0.165]);
      piece(ankle, rubber, "shell", [0, -0.031, 0.038], [0.104, 0.017, 0.177]);
      piece(ankle, trim, "shell", [0, 0.023, 0.045], [0.066, 0.007, 0.055], [0.18, 0, 0]);
    }

    const torso = pivot(hips, "torsoPivot", [0, 0.048, 0]);
    piece(torso, cloth, "fabric", [0, 0.132, 0], [0.306 * breadth, 0.292, 0.193]);
    piece(torso, armor, "shell", [0, 0.146, 0.039], [(heavy ? 0.3 : 0.244) * breadth, 0.218, 0.151]);
    piece(torso, panel, "shell", [0, 0.181, 0.112], [(heavy ? 0.269 : 0.2) * breadth, 0.121, 0.032]);
    piece(torso, patchBorder, "shell", [0, 0.214, 0.132], [0.115, 0.028, 0.008]);
    piece(torso, badge, "shell", [0, 0.216, 0.137], [0.089, 0.011, 0.006]);

    for (const lane of [-1, 0, 1]) {
      const x = lane * 0.059 * breadth;
      piece(torso, heavy ? armor : cloth, "shell", [x, 0.098, 0.119], [0.051, heavy ? 0.093 : 0.065, 0.06]);
      piece(torso, trim, "shell", [x, 0.116, 0.151], [0.032, 0.016, 0.006]);
    }

    piece(torso, armor, "shell", [0, 0.155, -0.112], [0.194 * breadth, 0.186, heavy ? 0.128 : 0.086]);
    piece(torso, panel, "shell", [0, 0.166, heavy ? -0.177 : -0.159], [0.156, 0.142, 0.023]);
    piece(torso, trim, "shell", [0, 0.224, -0.175], [0.105, 0.017, 0.032]);
    piece(torso, badge, "shell", [0, 0.193, heavy ? -0.192 : -0.172], [0.072, 0.011, 0.004]);
    piece(torso, hardware, "shell", [-0.075, 0.252, -0.107], [0.014, 0.102, 0.015], [-0.22, 0, -0.15]);

    for (const side of [-1, 1]) {
      const shoulderX = side * 0.151 * breadth;
      const elbow: Part = [side * (side < 0 ? 0.146 : 0.171) * breadth, 0.118, side < 0 ? 0.124 : 0.012];
      const hand: Part = [(side < 0 ? 0.087 : 0.115) * breadth, 0.18, side < 0 ? 0.28 : 0.125];
      sleeve(torso, cloth, [shoulderX, 0.247, -0.002], elbow, 0.084, 0.09);
      sleeve(torso, panel, elbow, hand, 0.064, 0.069);
      piece(torso, rubber, "oval", hand, [0.053, 0.058, 0.068]);
      piece(torso, armor, "shell", [hand[0], hand[1] + 0.022, hand[2] + 0.003], [0.048, 0.019, 0.044]);
      piece(torso, armor, "oval", [shoulderX, 0.239, -0.002], [heavy ? 0.156 : 0.105, heavy ? 0.133 : 0.105, 0.144]);
      piece(torso, patchBorder, "shell", [side * (heavy ? 0.233 : 0.2), 0.239, 0.004], [0.012, 0.053, 0.077], [0, 0, -side * 0.18]);
      piece(torso, badge, "shell", [side * (heavy ? 0.241 : 0.208), 0.242, 0.005], [0.009, 0.025, 0.059], [0, 0, -side * 0.18]);
      piece(torso, trim, "shell", [side * 0.094, 0.246, 0.081], [0.029, 0.08, 0.025], [0.34, 0, -side * 0.18]);
    }

    const head = pivot(torso, "headPivot", [0, 0.318, 0]);
    piece(head, panel, "oval", [0, -0.008, 0], [0.126, 0.106, 0.116]);
    piece(head, heavy ? rubber : skin, "oval", [0, 0.079, 0.013], [0.132, 0.151, 0.148]);
    piece(head, scout ? cloth : armor, scout ? "fabric" : "oval", [0, 0.113, -0.011], [
      heavy ? 0.204 : scout ? 0.163 : 0.185, 0.152, heavy ? 0.214 : 0.194,
    ]);
    if (scout) {
      piece(head, trim, "oval", [0, 0.05, 0.048], [0.151, 0.063, 0.123], [0.10, 0, -0.11]);
      piece(head, panel, "shell", [0, 0.091, 0.075], [0.148, 0.041, 0.046]);
      for (const side of [-1, 1]) {
        piece(head, lens, "shell", [side * 0.035, 0.091, 0.1], [0.057, 0.031, 0.014], [0, side * 0.18, 0]);
      }
    } else if (heavy) {
      piece(head, armor, "shell", [0, 0.063, 0.056], [0.171, 0.104, 0.104]);
      piece(head, patchBorder, "shell", [0, 0.103, 0.086], [0.174, 0.049, 0.06]);
      piece(head, lens, "shell", [0, 0.102, 0.115], [0.153, 0.026, 0.014]);
      piece(head, badge, "shell", [0, 0.109, 0.125], [0.105, 0.007, 0.006]);
      for (const x of [-0.029, 0, 0.029]) {
        piece(head, rubber, "shell", [x, 0.055, 0.109], [0.011, 0.027, 0.004]);
      }
    } else {
      piece(head, panel, "shell", [0, 0.116, 0.066], [0.177, 0.024, 0.083]);
      piece(head, patchBorder, "shell", [0, 0.089, 0.075], [0.151, 0.039, 0.057]);
      piece(head, lens, "shell", [0, 0.09, 0.104], [0.134, 0.027, 0.012]);
      piece(head, hardware, "shell", [0, 0.139, 0.087], [0.046, 0.038, 0.024]);
      piece(head, rubber, "shell", [-0.048, 0.048, 0.072], [0.041, 0.011, 0.02], [0, -0.36, 0]);
    }
    for (const side of [-1, 1]) {
      const x = side * (heavy ? 0.095 : scout ? 0.075 : 0.083);
      piece(head, rubber, "oval", [x, 0.08, -0.009], [0.046, 0.077, 0.067]);
      piece(head, trim, "shell", [x + side * 0.019, 0.082, -0.01], [0.008, 0.043, 0.037]);
    }
    piece(head, light, "shell", [0.051, 0.144, -0.068], [0.028, 0.018, 0.012], [-0.2, 0.22, 0]);

    // Batch details by material on each joint, then share those buffers between bots.
    for (const [node, byMaterial] of batches) {
      for (const [mat, parts] of byMaterial) {
        const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
        if (parts.length > 1) for (const part of parts) part.dispose();
        geometries.push(geometry);
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.receiveShadow = true;
        node.add(mesh);
      }
    }
    return root;
  }

  for (const kind of ["idf", "terrorist", "brute"] as const) templates.set(kind, build(kind));
  for (const geometry of Object.values(source)) geometry.dispose();

  return {
    create(kind: DmBotModelKind): { root: THREE.Group; rig: OperatorRig } {
      const root = templates.get(kind)!.clone(true);
      const joint = (name: keyof OperatorRig) => root.getObjectByName(name) as THREE.Group;
      return {
        root,
        rig: {
          hipPivot: joint("hipPivot"),
          torsoPivot: joint("torsoPivot"),
          headPivot: joint("headPivot"),
          lLegPivot: joint("lLegPivot"),
          rLegPivot: joint("rLegPivot"),
          lKnee: joint("lKnee"),
          rKnee: joint("rKnee"),
          lAnkle: joint("lAnkle"),
          rAnkle: joint("rAnkle"),
        },
      };
    },
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      for (const mat of materials) mat.dispose();
      templates.clear();
    },
  };
}
