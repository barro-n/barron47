import * as THREE from "three";

/** Clones own their skeletons but share geometry and textures with their template. */
export function disposeSkeletons(root: THREE.Object3D): void {
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) skeletons.add(object.skeleton);
  });
  for (const skeleton of skeletons) skeleton.dispose();
}

export function disposeMeshResources(
  geometries: Iterable<THREE.BufferGeometry>,
  materials: Iterable<THREE.Material>,
): void {
  const textures = new Set<THREE.Texture>();
  for (const geometry of new Set(geometries)) geometry.dispose();
  for (const material of new Set(materials)) {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) textures.add(value);
    }
    material.dispose();
  }
  const images = new Set<ImageBitmap>();
  for (const texture of textures) {
    const source: unknown = texture.source?.data;
    if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) images.add(source);
    texture.dispose();
  }
  for (const image of images) image.close();
}

export function disposeModel(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
    }
  });
  disposeSkeletons(root);
  disposeMeshResources(geometries, materials);
}
