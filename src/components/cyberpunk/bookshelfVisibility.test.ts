import assert from 'node:assert/strict';
import test from 'node:test';
import { isStaticShelfBook, replacedShelfForBook, resolveEffectiveArticles } from './bookshelfVisibility';

test('empty rows, missing shelf metrics and the first progressive frame retain the original books', () => {
  const shelves = [{ shelfIndex: 1, topY: .605 }, { shelfIndex: 0, topY: .125 }];
  assert.equal(replacedShelfForBook(.29, [], new Set([0])), false);
  assert.equal(replacedShelfForBook(.29, shelves, new Set()), false);
  assert.equal(replacedShelfForBook(.29, shelves, new Set([1])), false);
  assert.equal(replacedShelfForBook(.79, shelves, new Set([1])), true);
  assert.equal(replacedShelfForBook(.29, shelves, new Set([0])), true);
  assert.equal(replacedShelfForBook(.01, shelves, new Set([0])), false);
});

test('static matching selects the whole exported book, not a primitive or a runtime book', () => {
  assert(isStaticShelfBook('book_unit_08'));
  assert(!isStaticShelfBook('book_unit_08_1'));
  assert(!isStaticShelfBook('dyn_book_2_4'));
});

test('count-only collections do not hide Blender books with fabricated article entries', () => {
  const collection = { id: 1, title: '书架', slug: 'books', articleCount: 21 };
  assert.deepEqual(resolveEffectiveArticles(collection), []);
  const article = { id: 7, title: '真实文章', path: '/post/seven' };
  assert.deepEqual(resolveEffectiveArticles({ ...collection, articles: [article] }), [article]);
});

test('real split GLB: wait for mounted article geometry, replace only its shelf, restore on cleanup', async () => {
  const { readFileSync } = await import('node:fs');
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { measureShelfPlanes, showMountedShelfBooks } = await import('./bookshelfVisibility');
  const bytes = new Uint8Array(readFileSync('public/models/room-pilot/v1/assembly/library.glb'));
  // Keep the real scene and mesh hierarchy. Supply a texture object because Node has no image decoder.
  const loader = new GLTFLoader().register(() => ({
    name: 'OfflineShelfTextures',
    loadTexture: async () => new THREE.Texture(),
  }));
  const { scene } = await loader.parseAsync(bytes.buffer, '');
  const shelves = measureShelfPlanes(scene);
  assert.deepEqual(shelves.map(s => s.shelfIndex), [0, 1, 2, 3, 4]);
  assert.equal(measureShelfPlanes(undefined).length, 0);
  const originals: import('three').Object3D[] = [];
  scene.traverse(o => { if (isStaticShelfBook(o.name)) originals.push(o); });
  const visible = () => originals.filter(book => book.visible).length;
  assert.equal(visible(), 35);
  const rendered = new THREE.Group(), book = new THREE.Group();
  book.name = 'dyn_book_2_0';
  rendered.add(book);
  const plan = new Map([[book.name, { shelfIndex: 2 }], ['dyn_book_3_0', { shelfIndex: 3 }]]);
  // A real collection plan can precede React's commit on a cold visit. Neither a
  // plan nor an empty R3F group is a visible replacement for the original shelf.
  showMountedShelfBooks(scene, null, shelves, plan)();
  showMountedShelfBooks(scene, rendered, shelves, plan)();
  assert.equal(visible(), 35);
  book.add(new THREE.Mesh());
  const restore = showMountedShelfBooks(scene, rendered, shelves, plan);
  assert.equal(visible(), 28, 'only the seven originals on the ready shelf disappear');
  restore();
  assert.equal(visible(), 35);
  const repeat = showMountedShelfBooks(scene, rendered, shelves, plan);
  assert.equal(visible(), 28, 'StrictMode-style unmount/remount is idempotent');
  repeat();
  assert.equal(visible(), 35);
});
