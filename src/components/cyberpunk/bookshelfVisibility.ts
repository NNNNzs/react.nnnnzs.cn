import * as THREE from 'three';
import type { BookshelfCollection } from './furniture/types';

/** 模型中的每个 book_unit 是一整本书（可能是含多材质子网格的 Group）。 */
export function isStaticShelfBook(name: string) {
  return /^book_unit_\d+$/.test(name);
}

/** 只替换已经生成文章书的那一层；没有公开数据、未就绪层板保留 Blender 原书。 */
export function replacedShelfForBook(
  centerY: number,
  shelves: ReadonlyArray<{ shelfIndex: number; topY: number }>,
  filledShelves: ReadonlySet<number>,
) {
  let floor: { shelfIndex: number; topY: number } | undefined;
  for (const shelf of shelves) {
    if (shelf.topY <= centerY && (!floor || shelf.topY > floor.topY)) floor = shelf;
  }
  return floor !== undefined && filledShelves.has(floor.shelfIndex);
}

/** 计数不是文章明细；无明细时保留模型书，不编造文章标题或路径。 */
export function resolveEffectiveArticles(collection: BookshelfCollection) {
  return collection.articles ?? [];
}

export interface ShelfPlaneMetric {
  shelfIndex: number;
  topY: number;
  frontX: number;
  minZ: number;
  maxZ: number;
}

/** Read once from the completed shelf chunk, not from a shared scene mutated during rendering. */
export function measureShelfPlanes(library?: THREE.Object3D): ShelfPlaneMetric[] {
  if (!library) return [];
  library.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const shelves: ShelfPlaneMetric[] = [];
  for (let i = 0; i < 5; i++) {
    const shelf = library.getObjectByName(`bookshelf_shelf_0${i + 1}`);
    if (!shelf || box.setFromObject(shelf).isEmpty()) continue;
    shelves.push({ shelfIndex: i, topY: box.max.y, frontX: box.min.x + .036,
      minZ: box.min.z + .08, maxZ: box.max.z - .08 });
  }
  return shelves;
}

/** Commit a row-level handoff only after its actual R3F book meshes have mounted. */
export function showMountedShelfBooks(
  library: THREE.Object3D | undefined, renderedBooks: THREE.Object3D | null,
  shelves: readonly ShelfPlaneMetric[], planned: ReadonlyMap<string, { shelfIndex: number }>,
) {
  const hidden: THREE.Object3D[] = [];
  if (library && renderedBooks) {
    const filled = new Set<number>();
    for (const book of renderedBooks.children) {
      const data = planned.get(book.name);
      if (book.visible && data && book.children.some(child => 'isMesh' in child && child.isMesh === true)) filled.add(data.shelfIndex);
    }
    if (filled.size) {
      const center = new THREE.Vector3();
      library.traverse(object => {
        if (!object.visible || !isStaticShelfBook(object.name)) return;
        if (!replacedShelfForBook(object.getWorldPosition(center).y, shelves, filled)) return;
        hidden.push(object);
        object.visible = false;
      });
    }
  }
  return () => { for (const object of hidden) object.visible = true; };
}
