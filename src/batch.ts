import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const materials = new Map<string, THREE.MeshStandardMaterial>();

/** Shared standard material, so identical colours batch together. */
export function standard(color: number, roughness = 0.9, metalness = 0): THREE.MeshStandardMaterial {
  const key = `${color}/${roughness}/${metalness}`;
  let m = materials.get(key);
  if (!m) materials.set(key, (m = new THREE.MeshStandardMaterial({ color, roughness, metalness })));
  return m;
}

const CELL = 20; // metres

/**
 * Collects static meshes and merges them into one mesh per (material, shadow
 * flags). A scene of parked cars and walls becomes a dozen draw calls instead
 * of hundreds. Buckets are also split by a coarse grid cell so off-screen
 * parts can still be frustum-culled. Only position and normal are kept
 * (materials use no textures).
 */
export class StaticBatch {
  private buckets = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4, cast = false, receive = false): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.clearGroups();
    g.applyMatrix4(matrix);
    const cell = `${Math.floor(matrix.elements[12] / CELL)},${Math.floor(matrix.elements[14] / CELL)}`;
    const key = `${mat.uuid}/${+cast}${+receive}/${cell}`;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { mat, cast, receive, geos: [] }));
    b.geos.push(g);
  }

  /** Add every visible mesh under `o`, baked with `parent` (default: `o`'s own world matrix). */
  addObject(o: THREE.Object3D, parent?: THREE.Matrix4): void {
    o.updateMatrixWorld(true);
    const m = new THREE.Matrix4();
    o.traverseVisible((c) => {
      if (!(c instanceof THREE.Mesh)) return;
      m.copy(c.matrixWorld);
      if (parent) m.premultiply(parent);
      this.add(c.geometry, c.material as THREE.Material, m, c.castShadow, c.receiveShadow);
    });
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    for (const { mat, cast, receive, geos } of this.buckets.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      for (const g of geos) g.dispose();
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    this.buckets.clear();
    return group;
  }
}
