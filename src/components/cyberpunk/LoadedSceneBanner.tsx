'use client';

import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { DownOutlined } from '@ant-design/icons';
import { Html } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { bannerCopy, homepageSeoCopy } from '@/config/site-copy/home';
import { resolveCollectionVisual } from '@/lib/collection-visual';
import { selectStyleText } from '@/lib/site-style/copy';
import type { Post } from '@/types';
import type { BookshelfCollection, BookshelfCollectionArticle } from './furniture/types';
import type { HomepageSceneVariant } from './theme';
import { HOMEPAGE_THEME_PRESETS } from './theme';
import { isStaticShelfBook, measureShelfPlanes, resolveEffectiveArticles, showMountedShelfBooks } from './bookshelfVisibility';
import { RoomAssemblyBlueprint } from './RoomAssemblyBlueprint';
import RoomTransferPortal from './RoomTransferPortal';
import OutdoorRain from './OutdoorRain';
import MossCameraRig from './MossCameraRig';
import SceneLights from './SceneLights';
import ExteriorEnvironment from './ExteriorEnvironment';
import { applyPilotLighting, useRoomPilot } from './roomPilot';
import type { PilotLightingOverrides, RoomPilot } from './roomPilot';
import { computeSolarState, createRealtimeSunConfig, shouldUseRealtimeSun } from './sunLab';
import type { SunLabConfig } from './sunLab';
import {
  DEFAULT_FOCUS,
  FOCUS_KEYS,
  FOCUS_PRESETS,
  resolveResponsiveCameraPose,
  shouldUseCompactHotspotDock,
} from './roomCamera';
import type { FocusKey, FocusPreset } from './roomCamera';
import {
  bindTexturesToScene,
  createSceneContentTextures,
  useMonitorScreenData,
  useSceneActivityData,
} from './loadedSceneBindings';

// Invisible camera boundaries: keep the free camera inside the east wall and north/back wall.
// Leave a small breathing gap so the lens does not clip into the GLB wall geometry.
const CAMERA_BOUNDS = {
  eastX: 3.25,
  backZ: -3.25,
  floorY: 0.35,
} as const;

const REQUIRED_CONTENT_NODES = [
  'monitor_left_screen',
  'monitor_center_screen',
  'monitor_right_screen',
  'article_terminal_screen',
] as const;

const DAY_MATERIAL_COLORS: Record<string, string> = {
  M_Wall_Matte: '#d9dde2',
  M_Wall_Panel: '#cbd1d9',
  M_Floor_DarkMetal: '#8b6845',
  M_Floor_Groove: '#6e5139',
  M_Floor_Inlay: '#a47a50',
  M_GraphiteMetal: '#3d424b',
  M_BlackMetal: '#181b22',
  M_DarkWood: '#c89b6a',
  M_Fabric_Charcoal: '#b9ad9d',
  M_Fabric_Secondary: '#d8cdbc',
  M_Bedding_Navy: '#d9c7b4',
  M_Bedding_Light: '#f5ede0',
  M_Ceramic: '#e3e0d8',
  M_Plant_Green: '#4f7657',
  M_Plant_Dark: '#335640',
};

const NIGHT_MATERIAL_COLORS: Record<string, string> = {
  M_Wall_Matte: '#171d29',
  M_Wall_Panel: '#202938',
  M_Floor_DarkMetal: '#1b2734',
  M_Floor_Groove: '#0d141d',
  M_Floor_Inlay: '#33485b',
  M_GraphiteMetal: '#303b49',
  M_BlackMetal: '#151d28',
  M_DarkWood: '#493238',
  M_Fabric_Charcoal: '#38404e',
  M_Fabric_Secondary: '#4a5262',
  M_Bedding_Navy: '#303c5d',
  M_Bedding_Light: '#a6a3b2',
  M_Ceramic: '#8e91a0',
  M_Plant_Green: '#245d42',
  M_Plant_Dark: '#143e31',
};

function applySceneVariantMaterials(
  scene: THREE.Object3D,
  variant: HomepageSceneVariant,
  pilot: RoomPilot,
  lightingOverrides?: PilotLightingOverrides,
): () => void {
  const materials = new Set<THREE.MeshStandardMaterial>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
    objectMaterials.forEach((material) => {
      if (material instanceof THREE.MeshStandardMaterial) materials.add(material);
    });
  });

  const snapshots = Array.from(materials, (material) => ({
    material,
    color: material.color.clone(),
    emissive: material.emissive.clone(),
    emissiveIntensity: material.emissiveIntensity,
    metalness: material.metalness,
    roughness: material.roughness,
  }));

  snapshots.forEach(({ material }) => {
    if (pilot.receivers.includes(material)) return;
    const color = variant === 'day'
      ? DAY_MATERIAL_COLORS[material.name]
      : NIGHT_MATERIAL_COLORS[material.name];
    if (color) material.color.set(color);
    material.metalness *= variant === 'day' ? 0.48 : 0.72;
    material.roughness = Math.min(1, material.roughness + (variant === 'day' ? 0.12 : 0.06));
    if (material.name.startsWith('M_Emit_')) {
      material.emissiveIntensity *= variant === 'day' ? 0 : 0.38;
    }
    material.needsUpdate = true;
  });
  applyPilotLighting(pilot, lightingOverrides);

  return () => snapshots.forEach((snapshot) => {
    snapshot.material.color.copy(snapshot.color);
    snapshot.material.emissive.copy(snapshot.emissive);
    snapshot.material.emissiveIntensity = snapshot.emissiveIntensity;
    snapshot.material.metalness = snapshot.metalness;
    snapshot.material.roughness = snapshot.roughness;
    snapshot.material.needsUpdate = true;
  });
}

class SceneErrorBoundary extends Component<{
  children: ReactNode;
  onFailure: () => void;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onFailure();
    if (process.env.NODE_ENV === 'development') {
      console.error('[LoadedSceneBanner] scene render failed', error, info.componentStack);
    }
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function collectFocusPresets(scene: THREE.Object3D): Record<FocusKey, FocusPreset> {
  const presets = { default: DEFAULT_FOCUS } as Record<FocusKey, FocusPreset>;
  (Object.entries(FOCUS_PRESETS) as Array<[Exclude<FocusKey, 'default'>, FocusPreset]>).forEach(([key, preset]) => {
    if (scene.getObjectByName(preset.rootName)) presets[key] = preset;
  });
  return presets;
}

interface SceneModelProps {
  variant: HomepageSceneVariant;
  sunLab?: SunLabConfig;
  realtimeSunActive: boolean;
  posts: Post[];
  collections: BookshelfCollection[];
  deployHistory: ReturnType<typeof useSceneActivityData>['deployHistory'];
  screenData: ReturnType<typeof useMonitorScreenData>;
  articleIndex: number;
  hoveredBookNode: string | null;
  selectedBookNode: string | null;
  onHoverBookNode: (name: string | null) => void;
  onSelectBookNode: (name: string | null) => void;
  hoveredServerNode: string | null;
  selectedServerNode: string | null;
  onHoverServerNode: (name: string | null) => void;
  onSelectServerNode: (name: string | null) => void;
  onFocusReady: (presets: Record<FocusKey, FocusPreset>) => void;
}

interface InteractiveHitbox {
  name: string;
  center: [number, number, number];
  size: [number, number, number];
}

// 书架 5 层（0=最底层, 4=最顶层），按文章数量从中间层向上下正态分布
const SHELF_NORMAL_ORDER = [2, 3, 1, 4, 0] as const;
// HUD 物理从上到下展示顺序（顶层 -> 上层 -> 中层 -> 下层 -> 底层）
const SHELF_TOP_DOWN_ORDER = [4, 3, 2, 1, 0] as const;
const SHELF_LABELS = ['L1 底层', 'L2 下层', 'L3 中层', 'L4 上层', 'L5 顶层'] as const;

interface PlacedArticleBook {
  id: string;
  shelfIndex: number;
  articleIndex: number;
  collection: BookshelfCollection;
  article: BookshelfCollectionArticle;
  accentColor: string;
  coverColor: string;
  position: [number, number, number]; // [centerX, bottomY, centerZ]
  size: [number, number, number];     // [depth, height, thickness]
}

interface ShelfBookend {
  shelfIndex: number;
  position: [number, number, number]; // [centerX, bottomY, centerZ]
}

function sortCollectionsForShelf(collections: BookshelfCollection[]): BookshelfCollection[] {
  return [...collections].sort((a, b) => b.articleCount - a.articleCount);
}

function getCollectionForShelfIndex(
  shelfIndex: number,
  sortedCollections: BookshelfCollection[],
): BookshelfCollection | undefined {
  const rank = SHELF_NORMAL_ORDER.indexOf(shelfIndex as (typeof SHELF_NORMAL_ORDER)[number]);
  return rank >= 0 ? sortedCollections[rank] : undefined;
}

function makeDynamicBookId(shelfIndex: number, articleIndex: number): string {
  return `dyn_book_${shelfIndex}_${articleIndex}`;
}

function parseDynamicBookId(nodeId: string | null): { shelfIndex: number; articleIndex: number } | null {
  if (!nodeId) return null;
  const match = /^dyn_book_(\d)_(\d+)$/.exec(nodeId);
  if (!match) return null;
  return { shelfIndex: Number(match[1]), articleIndex: Number(match[2]) };
}

function deriveBookCoverColor(accentHex: string, seed: number): string {
  const base = new THREE.Color();
  try {
    base.set(accentHex || '#22d3ee');
  } catch {
    base.set('#22d3ee');
  }
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const hueShift = (((seed * 19) % 11) - 5) * 0.012;
  const sat = THREE.MathUtils.clamp(hsl.s * 0.72 + 0.12, 0.22, 0.68);
  const lightBase = 0.24 + ((seed * 29) % 7) * 0.028;
  const out = new THREE.Color().setHSL((hsl.h + hueShift + 1) % 1, sat, lightBase);
  return `#${out.getHexString()}`;
}

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

function DynamicArticleBookMesh({
  book,
  isActive,
  isSelected,
  onEnter,
  onLeave,
  onSelect,
}: {
  book: PlacedArticleBook;
  isActive: boolean;
  isSelected: boolean;
  onEnter: (id: string) => void;
  onLeave: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const [depth, height, thickness] = book.size;
  const [cx, bottomY, cz] = book.position;
  const centerY = bottomY + height * 0.5;

  useFrame(() => {
    if (!groupRef.current) return;
    const targetX = cx + (isActive ? -0.18 : 0);
    const targetRotY = isSelected ? -0.06 : 0;
    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, targetX, 0.14);
    groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, targetRotY, 0.12);
  });

  const coverT = 0.0038;
  const spineT = 0.0055;
  const pageDepth = Math.max(0.12, depth - spineT - 0.0045);
  const pageHeight = Math.max(0.16, height - 0.009);
  const pageThickness = Math.max(0.014, thickness - coverT * 2.15);

  return (
    <>
      {/* 视觉网格禁用 raycast，交互完全交给下方静止碰撞热区，避免抽出位移引发二次 pointerout/over 抖动 */}
      <group name={book.id} ref={groupRef} position={[cx, centerY, cz]}>
        {/* 圆润书脊 (-X 朝室内) */}
        <mesh raycast={NOOP_RAYCAST} position={[-depth * 0.5 + spineT * 0.5, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[spineT, height, thickness]} />
          <meshStandardMaterial
            color={book.coverColor}
            roughness={0.58}
            metalness={0.12}
            emissive={book.accentColor}
            emissiveIntensity={isActive ? 0.22 : 0.03}
          />
        </mesh>
        {/* 左右硬壳封面与封底 */}
        {([-1, 1] as const).map((sign) => (
          <mesh
            key={sign}
            raycast={NOOP_RAYCAST}
            position={[spineT * 0.4, 0, sign * (thickness * 0.5 - coverT * 0.5)]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[depth - spineT * 0.8, height, coverT]} />
            <meshStandardMaterial color={book.coverColor} roughness={0.62} metalness={0.1} />
          </mesh>
        ))}
        {/* 内缩高密度冷灰白内页 */}
        <mesh raycast={NOOP_RAYCAST} position={[-depth * 0.5 + spineT + pageDepth * 0.5, 0, 0]} receiveShadow>
          <boxGeometry args={[pageDepth, pageHeight, pageThickness]} />
          <meshStandardMaterial color="#d8e0e8" roughness={0.78} metalness={0.05} />
        </mesh>
        {/* 书脊上下科技导光刻线（跟随合集主题色） */}
        {([-0.36, 0.36] as const).map((ratio) => (
          <mesh key={ratio} raycast={NOOP_RAYCAST} position={[-depth * 0.5 - 0.0006, height * ratio, 0]}>
            <boxGeometry args={[0.0015, 0.0024, thickness * 0.72]} />
            <meshStandardMaterial
              color={book.accentColor}
              emissive={book.accentColor}
              emissiveIntensity={isActive ? 1.6 : 0.55}
              roughness={0.25}
              metalness={0.5}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>
      {/* 静止透明碰撞热区：覆盖抽出前后范围且绝不随书本位移 */}
      <mesh
        position={[cx - 0.08, centerY, cz]}
        onPointerOver={(event) => {
          event.stopPropagation();
          onEnter(book.id);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(event) => {
          event.stopPropagation();
          onLeave(book.id);
          document.body.style.cursor = 'default';
        }}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(book.id);
        }}
      >
        <boxGeometry args={[depth + 0.2, height + 0.02, thickness + 0.0025]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </>
  );
}

function SceneModel({
  scene, pilot, variant, sunLab, realtimeSunActive, posts, collections, deployHistory, screenData, articleIndex,
  hoveredBookNode, selectedBookNode, onHoverBookNode, onSelectBookNode,
  hoveredServerNode, selectedServerNode, onHoverServerNode, onSelectServerNode, onFocusReady,
}: SceneModelProps & { scene: THREE.Group; pilot: RoomPilot }) {
  const revision = pilot.parts.length;
  const size = useThree((state) => state.size);
  const compactCards = shouldUseCompactHotspotDock(size.width, size.height);
  const deployRecords = useMemo(() => deployHistory ?? [], [deployHistory]);
  const sortedCollections = useMemo(() => sortCollectionsForShelf(collections), [collections]);
  const library = pilot.parts.find(part => part.id === 'library')?.scene;
  const shelfMetrics = useMemo(() => measureShelfPlanes(library), [library]);
  const renderedBooks = useRef<THREE.Group>(null);
  const initialPositions = useRef(new Map<string, { position: THREE.Vector3; yaw: number }>());
  const serverHoverTimerRef = useRef<number | null>(null);
  const bookHoverTimerRef = useRef<number | null>(null);
  const textures = useMemo(
    () => createSceneContentTextures(screenData, posts, articleIndex, variant),
    [articleIndex, posts, screenData, variant],
  );

  const serverHitboxes = useMemo<InteractiveHitbox[]>(() => {
    // 根组引用不变，但每个完成的网络分片都会增加节点。
    void revision;
    scene.updateMatrixWorld(true);
    const servers: InteractiveHitbox[] = [];
    const box = new THREE.Box3();
    const boxCenter = new THREE.Vector3();
    const boxSize = new THREE.Vector3();

    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (/^server_drawer_\d{2}$/.test(object.name)) {
        box.setFromObject(object);
        if (!box.isEmpty()) {
          box.getCenter(boxCenter);
          box.getSize(boxSize);
          servers.push({
            name: object.name,
            center: [boxCenter.x, boxCenter.y, boxCenter.z + 0.08],
            size: [
              Math.max(boxSize.x + 0.08, 0.56),
              Math.max(boxSize.y * 1.45, 0.14),
              Math.max(boxSize.z + 0.28, 0.44),
            ],
          });
        }
      }
    });

    servers.sort((a, b) => a.name.localeCompare(b.name));
    return servers;
  }, [scene, revision]);

  const { placedBooks, placedBookMap, shelfBookends } = useMemo(() => {
    const books: PlacedArticleBook[] = [];
    const map = new Map<string, PlacedArticleBook>();
    const bookends: ShelfBookend[] = [];
    if (!sortedCollections.length || !shelfMetrics.length) {
      return { placedBooks: books, placedBookMap: map, shelfBookends: bookends };
    }

    const gap = 0.0025;
    const bookendReserve = 0.05;

    for (const shelf of shelfMetrics) {
      const collection = getCollectionForShelfIndex(shelf.shelfIndex, sortedCollections);
      if (!collection) continue;
      const articles = resolveEffectiveArticles(collection);
      if (articles.length === 0) continue;

      const visual = resolveCollectionVisual(collection, variant);
      const availableWidth = Math.max(0.2, shelf.maxZ - shelf.minZ - bookendReserve);
      let usedWidth = 0;
      let cursorZ = shelf.maxZ - 0.015;

      for (let aIdx = 0; aIdx < articles.length; aIdx += 1) {
        const article = articles[aIdx];
        const seed = article.id + aIdx * 7 + shelf.shelfIndex * 13;
        const thickness = 0.042 + ((seed * 17) % 15) * 0.001;
        const nextWidth = usedWidth + (aIdx > 0 ? gap : 0) + thickness;
        // 超出当前层板可容纳宽度的文章不再显示
        if (nextWidth > availableWidth) break;

        const height = 0.255 + ((seed * 31) % 15) * 0.0044;
        const depth = 0.236 + ((seed * 13) % 6) * 0.004;
        if (aIdx > 0) cursorZ -= gap;
        const centerZ = cursorZ - thickness * 0.5;
        cursorZ -= thickness;
        usedWidth = nextWidth;

        const id = makeDynamicBookId(shelf.shelfIndex, aIdx);
        const item: PlacedArticleBook = {
          id,
          shelfIndex: shelf.shelfIndex,
          articleIndex: aIdx,
          collection,
          article,
          accentColor: visual.accentColor || '#22d3ee',
          coverColor: deriveBookCoverColor(visual.accentColor || '#22d3ee', seed),
          position: [shelf.frontX + depth * 0.5, shelf.topY, centerZ],
          size: [depth, height, thickness],
        };
        books.push(item);
        map.set(id, item);
      }

      if (usedWidth > 0) {
        bookends.push({
          shelfIndex: shelf.shelfIndex,
          position: [shelf.frontX + 0.12, shelf.topY, cursorZ - 0.018],
        });
      }
    }

    return { placedBooks: books, placedBookMap: map, shelfBookends: bookends };
  }, [shelfMetrics, sortedCollections, variant]);

  const scheduleServerHover = useCallback((name: string | null) => {
    if (serverHoverTimerRef.current !== null) {
      window.clearTimeout(serverHoverTimerRef.current);
      serverHoverTimerRef.current = null;
    }
    if (name) {
      onHoverServerNode(name);
      return;
    }
    serverHoverTimerRef.current = window.setTimeout(() => {
      serverHoverTimerRef.current = null;
      onHoverServerNode(null);
    }, 90);
  }, [onHoverServerNode]);

  const activeBookHoverRef = useRef<string | null>(null);
  const scheduleBookHover = useCallback((name: string | null, leavingId?: string) => {
    if (name) {
      if (bookHoverTimerRef.current !== null) {
        window.clearTimeout(bookHoverTimerRef.current);
        bookHoverTimerRef.current = null;
      }
      activeBookHoverRef.current = name;
      onHoverBookNode(name);
      return;
    }
    // 鼠标已切到另一本书时，忽略旧书延迟到达的 pointerOut，防止闪烁
    if (leavingId && activeBookHoverRef.current && activeBookHoverRef.current !== leavingId) {
      return;
    }
    if (bookHoverTimerRef.current !== null) {
      window.clearTimeout(bookHoverTimerRef.current);
    }
    bookHoverTimerRef.current = window.setTimeout(() => {
      bookHoverTimerRef.current = null;
      if (!leavingId || activeBookHoverRef.current === leavingId) {
        activeBookHoverRef.current = null;
        onHoverBookNode(null);
      }
    }, 120);
  }, [onHoverBookNode]);

  useEffect(() => () => {
    if (serverHoverTimerRef.current !== null) {
      window.clearTimeout(serverHoverTimerRef.current);
    }
    if (bookHoverTimerRef.current !== null) {
      window.clearTimeout(bookHoverTimerRef.current);
    }
  }, []);

  useEffect(() => {
    scene.traverse((object) => {
      if ((isStaticShelfBook(object.name) || /^server_drawer_\d+$/.test(object.name)) && !initialPositions.current.has(object.name)) {
        initialPositions.current.set(object.name, { position: object.position.clone(), yaw: object.rotation.y });
      }
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = false;
      object.receiveShadow = true;
    });

    if (process.env.NODE_ENV === 'development' && revision === pilot.total) {
      const missingNodes = REQUIRED_CONTENT_NODES.filter((name) => !scene.getObjectByName(name));
      const missingRoots = Object.values(FOCUS_PRESETS).filter(({ rootName }) => !scene.getObjectByName(rootName));
      if (missingNodes.length > 0 || missingRoots.length > 0) {
        console.error('[LoadedSceneBanner] GLB node contract mismatch', {
          missingNodes,
          missingRoots: missingRoots.map(({ rootName }) => rootName),
        });
      }
    }
    onFocusReady(collectFocusPresets(scene));
  }, [onFocusReady, scene, revision, pilot.total]);

  useLayoutEffect(() => showMountedShelfBooks(library, renderedBooks.current, shelfMetrics, placedBookMap),
    [library, shelfMetrics, placedBookMap]);

  useEffect(() => {
    const hiddenArchitecture: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (object.name === 'north_wall' || object.name === 'east_wall' || object.name.startsWith('north_wall_panel_trim_') || object.name.startsWith('east_wall_panel_trim_')) {
        if (object.visible) hiddenArchitecture.push(object);
        object.visible = false;
      }
    });
    return () => hiddenArchitecture.forEach((object) => { object.visible = true; });
  }, [scene, revision]);

  const bakedAmbientScale = sunLab?.bakedAmbientScale ?? 1;

  useEffect(() => {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = realtimeSunActive && !object.name.startsWith('article_terminal_ui_');
      object.receiveShadow = true;
    });
  }, [scene, revision, realtimeSunActive]);

  useLayoutEffect(() => {
    const lightmapMatched = pilot.variant === variant;
    const overrides = !lightmapMatched
      ? {
          directDiffuseMix: 0.78,
          bakedScale: variant === 'night' ? 0.12 : 0.45,
          themeVariant: variant,
        }
      : realtimeSunActive
        ? { directDiffuseMix: 1, bakedScale: bakedAmbientScale, themeVariant: variant }
        : { themeVariant: variant };
    return applySceneVariantMaterials(scene, variant, pilot, overrides);
  }, [scene, variant, pilot, realtimeSunActive, bakedAmbientScale]);

  useLayoutEffect(() => {
    const restorers: Array<() => void> = [];
    for (let row = 1; row <= 8; row += 1) {
      const record = deployRecords.at(row - 1);
      const color = record?.status === 'failure' ? '#ff2a9a' : record?.status === 'deploying' ? '#ffb347' : '#00f0ff';
      for (let led = 1; led <= 2; led += 1) {
        const object = scene.getObjectByName(`server_led_${String(row).padStart(2, '0')}_${String(led).padStart(2, '0')}`);
        if (!(object instanceof THREE.Mesh)) continue;
        const originalMaterial = object.material;
        const source = Array.isArray(originalMaterial) ? originalMaterial.at(0) : originalMaterial;
        const material = source instanceof THREE.MeshStandardMaterial ? source.clone() : new THREE.MeshStandardMaterial();
        material.color.set(color);
        material.emissive.set(color);
        material.emissiveIntensity = record?.status === 'deploying' ? 2.6 : 1.8;
        object.material = material;
        restorers.push(() => {
          object.material = originalMaterial;
          material.dispose();
        });
      }
    }
    return () => restorers.forEach((restore) => restore());
  }, [deployRecords, scene, revision, variant]);

  useLayoutEffect(() => {
    return bindTexturesToScene(scene, textures);
  }, [scene, revision, textures]);
  useEffect(() => () => {
    Object.values(textures).forEach(texture => texture.dispose());
  }, [textures]);

  useFrame(({ clock }) => {
    initialPositions.current.forEach((initial, name) => {
      const object = scene.getObjectByName(name);
      if (!object) return;
      const isBook = name.startsWith('book_unit_');
      const active = isBook
        ? hoveredBookNode === name || selectedBookNode === name
        : hoveredServerNode === name || selectedServerNode === name;
      if (isBook) {
        object.position.x = THREE.MathUtils.lerp(object.position.x, initial.position.x + (active ? -0.22 : 0), 0.12);
        object.rotation.y = THREE.MathUtils.lerp(object.rotation.y, initial.yaw + (selectedBookNode === name ? -0.08 : 0), 0.1);
      } else {
        object.position.z = THREE.MathUtils.lerp(object.position.z, initial.position.z + (active ? 0.2 : 0), 0.12);
      }
    });

    for (let row = 1; row <= 8; row += 1) {
      const drawerName = `server_drawer_${String(row).padStart(2, '0')}`;
      const isNodeActive = hoveredServerNode === drawerName || selectedServerNode === drawerName;
      const isDeploying = deployRecords.at(row - 1)?.status === 'deploying';
      for (let led = 1; led <= 2; led += 1) {
        const object = scene.getObjectByName(`server_led_${String(row).padStart(2, '0')}_${String(led).padStart(2, '0')}`);
        if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) continue;
        if (isDeploying) {
          object.material.emissiveIntensity = (isNodeActive ? 2.6 : 1.8) + Math.sin(clock.elapsedTime * 4 + row) * 0.8;
        } else {
          object.material.emissiveIntensity = isNodeActive ? 3.2 : 1.8;
        }
      }
    }
  });

  const findInteractiveNode = useCallback((object: THREE.Object3D): string | null => {
    let current: THREE.Object3D | null = object;
    while (current) {
      if (current.name.startsWith('server_drawer_')) return current.name;
      if (isStaticShelfBook(current.name) && current.visible) return current.name;
      const ledMatch = /^server_led_(\d{2})_\d{2}$/.exec(current.name);
      if (ledMatch) return `server_drawer_${ledMatch[1]}`;
      current = current.parent;
    }
    return null;
  }, []);

  const handlePointerOver = useCallback((event: ThreeEvent<PointerEvent>) => {
    const name = findInteractiveNode(event.object);
    if (!name) return;
    event.stopPropagation();
    if (name.startsWith('server_drawer_')) {
      scheduleServerHover(name);
    } else {
      scheduleBookHover(name);
    }
    document.body.style.cursor = 'pointer';
  }, [findInteractiveNode, scheduleBookHover, scheduleServerHover]);

  const handlePointerOut = useCallback((event: ThreeEvent<PointerEvent>) => {
    const name = findInteractiveNode(event.object);
    if (!name) return;
    event.stopPropagation();
    if (name.startsWith('server_drawer_')) {
      scheduleServerHover(null);
    } else {
      scheduleBookHover(null);
    }
    document.body.style.cursor = 'default';
  }, [findInteractiveNode, scheduleBookHover, scheduleServerHover]);

  const activePostPath = posts[articleIndex]?.path;
  const handleClick = useCallback((event: ThreeEvent<MouseEvent>) => {
    const name = findInteractiveNode(event.object);
    if (name?.startsWith('book_unit_')) {
      event.stopPropagation();
      onSelectServerNode(null);
      onSelectBookNode(selectedBookNode === name ? null : name);
      return;
    }
    if (name?.startsWith('server_drawer_')) {
      event.stopPropagation();
      onSelectBookNode(null);
      onSelectServerNode(selectedServerNode === name ? null : name);
      return;
    }
    const clickedScreenName = event.object.name.endsWith('_runtime_content')
      ? event.object.parent?.name
      : event.object.name;
    if (clickedScreenName === 'article_terminal_screen' && activePostPath) {
      event.stopPropagation();
      window.location.href = activePostPath;
      return;
    }
    onSelectBookNode(null);
    onSelectServerNode(null);
  }, [activePostPath, findInteractiveNode, onSelectBookNode, onSelectServerNode, selectedBookNode, selectedServerNode]);

  const activeBookNode = hoveredBookNode ?? selectedBookNode;
  const activePlacedBook = activeBookNode ? placedBookMap.get(activeBookNode) : undefined;
  const activeCollection = activePlacedBook?.collection;
  const activeArticle = activePlacedBook?.article;
  const activeVisual = activeCollection ? resolveCollectionVisual(activeCollection, variant) : null;
  const activeBookPosition = activePlacedBook
    ? new THREE.Vector3(
        activePlacedBook.position[0] - 0.12,
        activePlacedBook.position[1] + activePlacedBook.size[1] + 0.22,
        activePlacedBook.position[2],
      )
    : undefined;
  const isBookPinned = Boolean(activePlacedBook && selectedBookNode === activePlacedBook.id && !hoveredBookNode);
  const activeServerNode = hoveredServerNode ?? selectedServerNode;
  const activeServerIndex = activeServerNode ? Number(activeServerNode.slice(-2)) - 1 : -1;
  const activeDeploy = activeServerIndex >= 0 ? deployRecords.at(activeServerIndex) : undefined;
  const activeServerPosition = activeServerNode ? scene.getObjectByName(activeServerNode)?.getWorldPosition(new THREE.Vector3()) : undefined;
  const isServerPinned = Boolean(activeServerNode && selectedServerNode === activeServerNode && !hoveredServerNode);

  return (
    <>
      <primitive object={scene} onClick={handleClick} onPointerOver={handlePointerOver} onPointerOut={handlePointerOut} />
      <group ref={renderedBooks}>
        {placedBooks.map((book) => (
          <DynamicArticleBookMesh
            key={book.id}
            book={book}
            isActive={hoveredBookNode === book.id || selectedBookNode === book.id}
            isSelected={selectedBookNode === book.id}
            onEnter={(id) => scheduleBookHover(id)}
            onLeave={(id) => scheduleBookHover(null, id)}
            onSelect={(id) => {
              onSelectServerNode(null);
              onSelectBookNode(selectedBookNode === id ? null : id);
            }}
          />
        ))}
      </group>
      {shelfBookends.map((be) => (
        <group key={`bookend-${be.shelfIndex}`} position={be.position}>
          <mesh position={[0, 0.085, 0.012]} castShadow receiveShadow>
            <boxGeometry args={[0.14, 0.17, 0.005]} />
            <meshStandardMaterial color="#1c222d" metalness={0.78} roughness={0.32} />
          </mesh>
          <mesh position={[0, 0.0025, -0.018]} receiveShadow>
            <boxGeometry args={[0.14, 0.005, 0.065]} />
            <meshStandardMaterial color="#1c222d" metalness={0.78} roughness={0.32} />
          </mesh>
        </group>
      ))}
      {serverHitboxes.map((hitbox) => (
        <mesh
          key={hitbox.name}
          position={hitbox.center}
          onPointerOver={(event) => {
            event.stopPropagation();
            scheduleServerHover(hitbox.name);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={(event) => {
            event.stopPropagation();
            scheduleServerHover(null);
            document.body.style.cursor = 'default';
          }}
          onClick={(event) => {
            event.stopPropagation();
            onSelectBookNode(null);
            onSelectServerNode(selectedServerNode === hitbox.name ? null : hitbox.name);
          }}
        >
          <boxGeometry args={hitbox.size} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
      {activePlacedBook && activeCollection && activeArticle && activeBookPosition ? (
        <Html
          position={[activeBookPosition.x - (compactCards ? 0 : 0.24), activeBookPosition.y, activeBookPosition.z]}
          center
          distanceFactor={6}
          zIndexRange={[40, 20]}
          wrapperClass="pointer-events-none"
          style={{ pointerEvents: 'none' }}
        >
          <div
            data-collection-book-card
            className={`${isBookPinned ? 'pointer-events-auto' : 'pointer-events-none'} flex w-64 gap-2.5 overflow-hidden rounded border bg-[#050611]/95 p-2.5 text-xs leading-relaxed text-cyan-100 shadow-[0_0_30px_rgba(0,240,255,0.22)] backdrop-blur`}
            style={{ borderColor: activeVisual?.accentColor ? `${activeVisual.accentColor}88` : 'rgba(103, 232, 249, 0.4)' }}
          >
            {activeVisual?.coverVideoUrl ? (
              <video
                src={activeVisual.coverVideoUrl}
                poster={activeVisual.coverImageUrl}
                autoPlay
                loop
                muted
                playsInline
                className="h-24 w-16 shrink-0 rounded border border-white/10 object-cover"
              />
            ) : activeVisual?.coverImageUrl ? (
              <img
                src={activeVisual.coverImageUrl}
                alt={activeCollection.title}
                className="h-24 w-16 shrink-0 rounded border border-white/10 object-cover"
              />
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-wider">
                  <span className="truncate text-cyan-300/85">
                    {SHELF_LABELS[activePlacedBook.shelfIndex]} · 第 {activePlacedBook.articleIndex + 1} 篇
                  </span>
                  <span className={`shrink-0 rounded px-1 ${isBookPinned ? 'bg-cyan-400/20 text-cyan-200' : 'bg-white/10 text-cyan-200/70'}`}>
                    {isBookPinned ? 'PINNED' : 'PREVIEW'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: activeVisual?.accentColor || '#22d3ee' }}
                  />
                  <span className="truncate font-semibold text-cyan-50">{activeCollection.title}</span>
                </div>
                <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-cyan-100/85">
                  《{activeArticle.title}》
                </div>
              </div>
              {isBookPinned ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-[11px]">
                  <a className="font-medium text-cyan-200 underline underline-offset-4 hover:text-white" href={activeArticle.path}>阅读文章 →</a>
                  <a className="text-cyan-100/75 underline underline-offset-4 hover:text-white" href={`/collections/${activeCollection.slug}`}>进入合集</a>
                </div>
              ) : (
                <div className="mt-1 font-mono text-[10px] text-cyan-200/45">点击锁定并阅读</div>
              )}
            </div>
          </div>
        </Html>
      ) : null}
      {activeServerNode && activeServerPosition ? (
        <Html
          position={[activeServerPosition.x - (compactCards ? 0 : 0.45), activeServerPosition.y + 0.3, activeServerPosition.z]}
          center
          distanceFactor={6}
          zIndexRange={[40, 20]}
          wrapperClass="pointer-events-none"
          style={{ pointerEvents: 'none' }}
        >
          <div data-server-unit-card className="pointer-events-none whitespace-nowrap rounded border border-cyan-300/40 bg-[#050611]/94 px-3 py-2 font-mono text-[10px] leading-relaxed text-cyan-100 shadow-[0_0_28px_rgba(0,240,255,0.22)] backdrop-blur">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-cyan-50">NODE {String(activeServerIndex + 1).padStart(2, '0')}</span>
              <span className={`rounded px-1 py-0.2 text-[9px] uppercase tracking-wider ${isServerPinned ? 'bg-cyan-400/20 text-cyan-200' : 'bg-white/10 text-cyan-200/70'}`}>
                {isServerPinned ? 'PINNED' : 'PREVIEW'}
              </span>
            </div>
            <div className={activeDeploy?.status === 'failure' ? 'text-pink-400' : activeDeploy?.status === 'deploying' ? 'text-amber-300' : 'text-cyan-300'}>{activeDeploy?.status.toUpperCase() ?? 'STANDBY'}</div>
            <div className="max-w-52 truncate text-cyan-200/65">{activeDeploy?.message ?? '暂无部署记录'}</div>
            {activeDeploy ? <div className="text-cyan-200/40">{activeDeploy.commit} · {activeDeploy.version}</div> : null}
          </div>
        </Html>
      ) : null}
    </>
  );
}

function CameraRig({ reducedMotion }: { reducedMotion: boolean }) {
  const pointer = useRef(new THREE.Vector2());
  const size = useThree((state) => state.size);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      pointer.current.set(
        (event.clientX / window.innerWidth) * 2 - 1,
        (event.clientY / window.innerHeight) * 2 - 1,
      );
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  useFrame(({ camera }) => {
    const pose = resolveResponsiveCameraPose(DEFAULT_FOCUS, size.width, size.height);
    const parallax = !reducedMotion && size.width >= 768;
    const targetX = pose.position[0] + (parallax ? pointer.current.x * 0.2 : 0);
    const targetY = pose.position[1] + (parallax ? pointer.current.y * 0.1 : 0);
    camera.position.x += (targetX - camera.position.x) * 0.06;
    camera.position.y += (targetY - camera.position.y) * 0.06;
    camera.position.z += (pose.position[2] - camera.position.z) * 0.08;
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov += (pose.fov - camera.fov) * 0.06;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
  });

  return null;
}

function LoadingModel({ variant }: { variant: HomepageSceneVariant }) {
  return (
    <Html center>
      <div className={`whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.34em] ${variant === 'day' ? 'text-sky-900/55' : 'text-cyan-100/55'}`}>
        Loading room / 载入场景
      </div>
    </Html>
  );
}

function CameraFlight({ focus }: { focus: FocusPreset }) {
  const size = useThree((state) => state.size);
  const target = useMemo(() => new THREE.Vector3(), []);
  const position = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    const pose = resolveResponsiveCameraPose(focus, size.width, size.height);
    target.set(pose.target[0], pose.target[1], pose.target[2]);
    position.set(pose.position[0], pose.position[1], pose.position[2]);
    camera.position.lerp(position, 0.075);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov += (pose.fov - camera.fov) * 0.075;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(target);
  });
  return null;
}

function RendererStatsLogger({ onFpsUpdate }: { onFpsUpdate?: (fps: number) => void }) {
  const frameTimes = useRef<number[]>([]);
  const lastUpdateRef = useRef(0);

  useFrame(() => {
    const now = performance.now();
    frameTimes.current.push(now);
    while (frameTimes.current.length > 0 && frameTimes.current[0] < now - 1000) {
      frameTimes.current.shift();
    }

    if (onFpsUpdate && now - lastUpdateRef.current >= 250) {
      lastUpdateRef.current = now;
      onFpsUpdate(frameTimes.current.length);
    }
  });

  return null;
}

function CursorSteeredCameraControls({
  enabled,
  onActivate,
  onRightDragMark,
}: {
  enabled: boolean;
  onActivate: () => void;
  onRightDragMark?: () => void;
}) {
  const { camera, gl } = useThree();
  const pressedKeys = useRef(new Set<string>());
  const dragState = useRef<{ active: boolean; button: number; lastX: number; lastY: number; moved: number }>({
    active: false,
    button: 0,
    lastX: 0,
    lastY: 0,
    moved: 0,
  });
  const movementRef = useRef(new THREE.Vector3());
  const forwardRef = useRef(new THREE.Vector3());
  const rightRef = useRef(new THREE.Vector3());
  const upRef = useRef(new THREE.Vector3(0, 1, 0));
  const eulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));

  // 退出自由探索时自动释放 Pointer Lock，避免鼠标卡死在锁定态
  useEffect(() => {
    if (!enabled && document.pointerLockElement === gl.domElement) {
      document.exitPointerLock?.();
    }
  }, [enabled, gl]);

  useEffect(() => {
    const applyLookDelta = (dx: number, dy: number, yawScale: number, pitchScale: number) => {
      // 过滤偶发的异常大跳变，避免解锁或触控板切换瞬间镜头猛甩
      if (Math.abs(dx) > 260 || Math.abs(dy) > 260) return;
      const euler = eulerRef.current;
      euler.setFromQuaternion(camera.quaternion, 'YXZ');
      euler.y -= dx * yawScale;
      euler.x = THREE.MathUtils.clamp(euler.x - dy * pitchScale, -Math.PI * 0.44, Math.PI * 0.44);
      euler.z = 0;
      camera.quaternion.setFromEuler(euler);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!enabled) return;
      if (event.button !== 0 && event.button !== 2) return;
      const target = event.target;
      if (target instanceof Element && target.closest('button, a, input, textarea, select, [role="button"]')) return;

      // 左键点击 3D 画布时请求 Pointer Lock，进入标准第一人称 FPS 视角控制
      if (event.button === 0 && target === gl.domElement && document.pointerLockElement !== gl.domElement) {
        try {
          gl.domElement.requestPointerLock?.();
        } catch {
          // 忽略浏览器拒绝锁定时的异常，自动回退拖拽转向
        }
      }

      dragState.current = {
        active: true,
        button: event.button,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: 0,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!enabled) return;

      // 第一人称鼠标锁定态：直接用 movementX / movementY 控制镜头朝向
      if (document.pointerLockElement === gl.domElement) {
        applyLookDelta(event.movementX, event.movementY, 0.0022, 0.002);
        return;
      }

      // 未锁定态：保留拖拽画面转向作为无感兜底
      if (!dragState.current.active) return;
      const dx = event.clientX - dragState.current.lastX;
      const dy = event.clientY - dragState.current.lastY;
      dragState.current.lastX = event.clientX;
      dragState.current.lastY = event.clientY;
      dragState.current.moved += Math.hypot(dx, dy);
      if (dragState.current.moved < 4) return;
      if (dragState.current.button === 2) onRightDragMark?.();
      applyLookDelta(dx, dy, 0.0032, 0.0026);
    };

    const onPointerUp = () => {
      dragState.current.active = false;
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [camera, enabled, gl, onRightDragMark]);

  useEffect(() => {
    const isInputTarget = (event: KeyboardEvent) => {
      const targetElement = event.target;
      return targetElement instanceof Element
        && Boolean(targetElement.closest('button, a, input, textarea, select, [contenteditable="true"]'));
    };
    const supportedKeys = new Set(['w', 'a', 's', 'd', 'q', 'e', ' ', 'control', 'shift']);
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!supportedKeys.has(key) || isInputTarget(event)) return;
      event.preventDefault();
      pressedKeys.current.add(key);
      if (!enabled) onActivate();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      pressedKeys.current.delete(event.key.toLowerCase());
    };
    const clearKeys = () => pressedKeys.current.clear();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
    };
  }, [enabled, onActivate]);

  useFrame((_, delta) => {
    if (!enabled) return;
    const dt = Math.min(delta, 0.05);
    const movement = movementRef.current;
    const forward = forwardRef.current;
    const right = rightRef.current;
    const up = upRef.current;
    const euler = eulerRef.current;

    if (pressedKeys.current.size > 0) {
      // 标准第一人称 FPS 移动：W/S 严格沿相机当前水平正前方前进/后退，不受屏幕光标位置影响
      const camDir = camera.getWorldDirection(forward);
      const hLen = Math.hypot(camDir.x, camDir.z);
      if (hLen > 1e-4) {
        forward.set(camDir.x / hLen, 0, camDir.z / hLen);
      } else {
        forward.set(0, 0, -1);
      }
      right.crossVectors(forward, up).normalize();

      const moveSpeed = 2.4 * (pressedKeys.current.has('shift') ? 2.4 : 1) * dt;
      movement.set(0, 0, 0);
      if (pressedKeys.current.has('w')) movement.add(forward);
      if (pressedKeys.current.has('s')) movement.sub(forward);
      if (pressedKeys.current.has('d')) movement.add(right);
      if (pressedKeys.current.has('a')) movement.sub(right);
      movement.set(
        movement.x,
        movement.y + (pressedKeys.current.has(' ') ? 1 : 0) - (pressedKeys.current.has('control') ? 1 : 0),
        movement.z,
      );
      if (movement.lengthSq() > 0) {
        movement.normalize().multiplyScalar(moveSpeed);
        camera.position.add(movement);
      }

      const keyYaw = (pressedKeys.current.has('q') ? 1 : 0) - (pressedKeys.current.has('e') ? 1 : 0);
      if (keyYaw !== 0) {
        euler.setFromQuaternion(camera.quaternion, 'YXZ');
        euler.y += keyYaw * 1.35 * dt;
        euler.z = 0;
        camera.quaternion.setFromEuler(euler);
      }
    }

    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    if (euler.z !== 0) {
      euler.z = 0;
      camera.quaternion.setFromEuler(euler);
    }
  });

  return null;
}

function CameraBounds({ enabled }: { enabled: boolean }) {
  const { camera } = useThree();

  useFrame(() => {
    if (!enabled) return;

    camera.position.set(
      Math.min(camera.position.x, CAMERA_BOUNDS.eastX),
      Math.max(camera.position.y, CAMERA_BOUNDS.floorY),
      Math.max(camera.position.z, CAMERA_BOUNDS.backZ),
    );
  });

  return null;
}

function SceneHotspots({ presets, onSelect }: { presets: Record<FocusKey, FocusPreset>; onSelect: (key: FocusKey) => void }) {
  return (
    <>
      {FOCUS_KEYS.map((key) => {
        const preset = presets[key];
        if (!preset) return null;
        return (
          <Html key={key} position={preset.marker} center distanceFactor={7} zIndexRange={[30, 10]}>
            <button data-room-hotspot={key} type="button" onClick={(event) => { event.stopPropagation(); onSelect(key); }} className="flex cursor-pointer items-center gap-2 whitespace-nowrap border border-cyan-200/55 bg-[#050611]/72 px-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-50/90 shadow-[0_0_24px_rgba(34,211,238,0.22)] backdrop-blur transition hover:border-cyan-100 hover:bg-cyan-200/16">
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-200 shadow-[0_0_18px_rgba(34,211,238,0.95)]" />
              {preset.label}
            </button>
          </Html>
        );
      })}
    </>
  );
}

function RoomEnvelope({
  variant,
  realtimeSunActive,
}: {
  variant: HomepageSceneVariant;
  realtimeSunActive: boolean;
}) {
  const wallColor = variant === 'day' ? '#f1f5f9' : '#171d29';
  const ceilingColor = variant === 'day' ? '#e8eef5' : '#111622';
  const castShadows = realtimeSunActive;
  const westBaseboardRef = useRef<THREE.Mesh>(null);
  const southBaseboardRef = useRef<THREE.Mesh>(null);

  // 与单面西墙、南墙保持一致：相机越出对应墙体外部时同步隐藏踢脚线，避免遮挡外部视角
  useFrame(({ camera }) => {
    if (westBaseboardRef.current) {
      westBaseboardRef.current.visible = camera.position.x > -3.6;
    }
    if (southBaseboardRef.current) {
      southBaseboardRef.current.visible = camera.position.z < 3.65;
    }
  });

  return (
    <>
      {/* 日间与夜间保持完全一致的墙体与踢脚线：西/南踢脚线复刻 walls.glb 中 east_baseboard 的 M_BlackMetal 材质与 9cm×18cm 截面，并在四角直角对齐无重叠 */}
      <mesh position={[-3.6, 2.425, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow={castShadows}>
        <planeGeometry args={[7.3, 4.85]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh ref={westBaseboardRef} position={[-3.555, 0.09, 0.0725]} receiveShadow={castShadows}>
        <boxGeometry args={[0.09, 0.18, 7.155]} />
        <meshStandardMaterial color="#0b0e14" metalness={0.75} roughness={0.38} />
      </mesh>
      <mesh position={[3.6, 2.425, 0]} rotation={[0, -Math.PI / 2, 0]} receiveShadow={castShadows}>
        <planeGeometry args={[7.3, 4.85]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.425, 3.65]} rotation={[0, Math.PI, 0]} receiveShadow={castShadows}>
        <planeGeometry args={[7.2, 4.85]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh ref={southBaseboardRef} position={[-0.0275, 0.09, 3.605]} receiveShadow={castShadows}>
        <boxGeometry args={[6.965, 0.18, 0.09]} />
        <meshStandardMaterial color="#0b0e14" metalness={0.75} roughness={0.38} />
      </mesh>
      <mesh position={[0, 4.85, 0]} rotation={[Math.PI / 2, 0, 0]} receiveShadow={castShadows}>
        <planeGeometry args={[7.2, 7.3]} />
        <meshStandardMaterial color={ceilingColor} roughness={0.92} />
      </mesh>

      {/* 实时日光启用时，使用完全隐形的厚实体遮光壳写入 Shadow Map（colorWrite=false 不参与画面绘制，无外伸穿帮与光栅叠加） */}
      {castShadows ? (
        <>
          <mesh position={[-3.74, 2.425, 0]} castShadow>
            <boxGeometry args={[0.32, 5.4, 8.0]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} shadowSide={THREE.DoubleSide} />
          </mesh>
          <mesh position={[3.74, 2.425, 0]} castShadow>
            <boxGeometry args={[0.32, 5.4, 8.0]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} shadowSide={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 2.425, 3.79]} castShadow>
            <boxGeometry args={[8.0, 5.4, 0.32]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} shadowSide={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 4.99, 0]} castShadow>
            <boxGeometry args={[8.0, 0.32, 8.0]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} shadowSide={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, -0.15, 0]} castShadow>
            <boxGeometry args={[8.0, 0.32, 8.0]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} shadowSide={THREE.DoubleSide} />
          </mesh>
        </>
      ) : null}
    </>
  );
}

function SunLabLights({ config }: { config: SunLabConfig }) {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const targetRef = useRef<THREE.Object3D>(null);
  const solar = useMemo(() => computeSolarState(config), [config]);

  useEffect(() => {
    if (!lightRef.current || !targetRef.current) return;
    lightRef.current.target = targetRef.current;
    lightRef.current.target.updateMatrixWorld();
  }, [solar.position]);

  return (
    <>
      <object3D ref={targetRef} position={[0, 1.1, 0]} />
      <hemisphereLight
        color={solar.aboveHorizon ? '#c8e0ff' : '#31446b'}
        groundColor="#3d332c"
        intensity={solar.aboveHorizon ? 0.32 : 0.12}
      />
      <directionalLight
        ref={lightRef}
        position={solar.position}
        color={solar.sunColor}
        intensity={solar.effectiveIntensity}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.00015}
        shadow-normalBias={0.004}
        shadow-camera-left={-7.8}
        shadow-camera-right={7.8}
        shadow-camera-top={7.8}
        shadow-camera-bottom={-7.8}
        shadow-camera-near={1}
        shadow-camera-far={30}
      />
    </>
  );
}

function configureRenderer(renderer: THREE.WebGLRenderer, variant: HomepageSceneVariant) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = variant === 'night' ? 1.62 : 1.05;
}

function RendererTuning({ variant }: { variant: HomepageSceneVariant }) {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    configureRenderer(gl, variant);
  }, [gl, variant]);

  return null;
}

function LoadedSceneFillLights({ variant }: { variant: HomepageSceneVariant }) {
  if (variant === 'day') return null;

  return (
    <>
      <ambientLight color="#8aa8c6" intensity={0.52} />
      <hemisphereLight color="#a8d8ff" groundColor="#29213d" intensity={1.38} />
      <directionalLight position={[-4.5, 6.2, 3.8]} color="#b6dbff" intensity={1.42} />
      <pointLight position={[-1.8, 2.4, 1.8]} color="#6fd1f4" intensity={2.35} distance={10} decay={1.55} />
      <pointLight position={[2.5, 2.1, 1.1]} color="#f092c7" intensity={1.2} distance={8.5} decay={1.65} />
    </>
  );
}

function Scene({
  pilot,
  variant,
  sunLab,
  realtimeSunActive,
  reducedMotion,
  compactHotspots,
  posts,
  collections,
  deployHistory,
  screenData,
  articleIndex,
  activeFocus,
  interactive,
  focusPresets,
  hoveredBookNode,
  selectedBookNode,
  onHoverBookNode,
  onSelectBookNode,
  hoveredServerNode,
  selectedServerNode,
  onHoverServerNode,
  onSelectServerNode,
  onFocusReady,
  onFocusSelect,
  onFreeExplore,
  onRightDragMark,
  onFpsUpdate,
  heroVisible,
}: {
  pilot: RoomPilot | null | undefined;
  variant: HomepageSceneVariant;
  sunLab?: SunLabConfig;
  realtimeSunActive: boolean;
  reducedMotion: boolean;
  compactHotspots: boolean;
  posts: Post[];
  collections: BookshelfCollection[];
  deployHistory: ReturnType<typeof useSceneActivityData>['deployHistory'];
  screenData: ReturnType<typeof useMonitorScreenData>;
  articleIndex: number;
  activeFocus: FocusKey;
  interactive: boolean;
  focusPresets: Record<FocusKey, FocusPreset>;
  hoveredBookNode: string | null;
  selectedBookNode: string | null;
  onHoverBookNode: (name: string | null) => void;
  onSelectBookNode: (name: string | null) => void;
  hoveredServerNode: string | null;
  selectedServerNode: string | null;
  onHoverServerNode: (name: string | null) => void;
  onSelectServerNode: (name: string | null) => void;
  onFocusReady: (presets: Record<FocusKey, FocusPreset>) => void;
  onFocusSelect: (key: FocusKey) => void;
  onFreeExplore: () => void;
  onRightDragMark?: () => void;
  onFpsUpdate?: (fps: number) => void;
  heroVisible: boolean;
}) {
  const night = variant === 'night';
  const preset = HOMEPAGE_THEME_PRESETS[variant];
  // MOSS 放到最后加载：等全部房间分片和烘焙光照都就绪后再触发请求
  const roomFullyLoaded = Boolean(
    pilot && pilot.total > 0 && pilot.parts.length >= pilot.total && !pilot.loading,
  );
  const modelProps = {
    variant,
    sunLab,
    realtimeSunActive,
    posts,
    collections,
    deployHistory,
    screenData,
    articleIndex,
    hoveredBookNode,
    selectedBookNode,
    onHoverBookNode,
    onSelectBookNode,
    hoveredServerNode,
    selectedServerNode,
    onHoverServerNode,
    onSelectServerNode,
    onFocusReady,
  };

  return (
    <>
      <color attach="background" args={[preset.background]} />
      <ExteriorEnvironment variant={variant} />
      <fog attach="fog" args={[preset.scene.fogColor, preset.scene.fogNear, preset.scene.fogFar]} />
      <RendererTuning variant={variant} />
      {realtimeSunActive && sunLab ? (
        <SunLabLights config={sunLab} />
      ) : (
        <>
          <SceneLights variant={variant} />
          <LoadedSceneFillLights variant={variant} />
        </>
      )}
      {pilot?.parts.some(p => p.id === 'walls') ? (
        <RoomEnvelope variant={variant} realtimeSunActive={realtimeSunActive} />
      ) : null}
      <MossCameraRig variant={variant} reducedMotion={reducedMotion} enabled={heroVisible} readyToLoad={roomFullyLoaded} />
      <Suspense fallback={<LoadingModel variant={variant} />}>
        {pilot === undefined ? (
          <LoadingModel variant={variant} />
        ) : pilot?.parts.length ? (
          <SceneModel {...modelProps} scene={pilot.scene} pilot={pilot} />
        ) : null}
      </Suspense>
      {pilot?.parts.map(part => <RoomTransferPortal key={part.id} part={part} night={night} reduced={reducedMotion} />)}
      {activeFocus === 'default' && !interactive ? <CameraRig reducedMotion={reducedMotion} /> : null}
      {activeFocus !== 'default' && !interactive ? <CameraFlight focus={focusPresets[activeFocus]} /> : null}
      {activeFocus === 'default' && !interactive && !compactHotspots ? <SceneHotspots presets={focusPresets} onSelect={onFocusSelect} /> : null}
      <CursorSteeredCameraControls enabled={interactive} onActivate={onFreeExplore} onRightDragMark={onRightDragMark} />
      <CameraBounds enabled={interactive} />
      <RendererStatsLogger onFpsUpdate={onFpsUpdate} />
      {night && !reducedMotion ? <OutdoorRain enabled={heroVisible} /> : null}
      <EffectComposer multisampling={8}>
        <Bloom intensity={preset.postProcessing.bloomIntensity} luminanceThreshold={preset.postProcessing.bloomThreshold} luminanceSmoothing={preset.postProcessing.bloomSmoothing} mipmapBlur />
        <Vignette darkness={preset.postProcessing.vignetteDarkness} offset={0.1} />
      </EffectComposer>
    </>
  );
}

function HeroInterfaceOverlay({
  sceneReady,
  variant,
  hideHeroText,
  compactHotspots,
  showScrollCue,
  focusPresets,
  interactiveMode,
  pointerLocked,
  activeFocusKey,
  isDefaultMode,
  onHotspotActivate,
  onReturnOverview,
  onFreeExplore,
}: {
  sceneReady: boolean;
  variant: HomepageSceneVariant;
  hideHeroText: boolean;
  compactHotspots: boolean;
  showScrollCue: boolean;
  focusPresets: Record<FocusKey, FocusPreset>;
  interactiveMode: boolean;
  pointerLocked: boolean;
  activeFocusKey: FocusKey;
  isDefaultMode: boolean;
  onHotspotActivate: (key: FocusKey) => void;
  onReturnOverview: () => void;
  onFreeExplore: () => void;
}) {
  const isDay = variant === 'day';
  const statuses = isDay
    ? ['DAY ROOM', 'CLEAR WINDOW', 'NOTES READY', 'LOW BLOOM']
    : ['ROOM ONLINE', 'RAIN 73%', 'POST ARCHIVE LINKED', 'BLOOM ACTIVE'];

  const renderTone = (active: boolean) => (isDay
    ? active
      ? 'border-sky-500/75 bg-sky-100/88 text-sky-950 shadow-[0_0_20px_rgba(14,165,233,0.2)]'
      : 'border-sky-500/32 bg-white/80 text-sky-950/82 hover:border-sky-500/60 hover:bg-sky-50/92 hover:text-sky-950'
    : active
      ? 'border-cyan-300/85 bg-cyan-200/22 text-cyan-50 shadow-[0_0_22px_rgba(34,211,238,0.26)]'
      : 'border-cyan-200/42 bg-[#050611]/74 text-cyan-50/88 hover:border-cyan-200/75 hover:bg-cyan-200/14');

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {!hideHeroText ? (
        <div className="absolute inset-0 transition-transform duration-700 ease-in-out" style={{ transform: isDefaultMode ? 'none' : 'translateX(-100%)' }}>
          <div className="cyberpunk-hero-atmosphere" />
          {!isDay ? <div className="cyberpunk-scanline" /> : null}
          <div className={`absolute left-4 right-4 top-16 max-w-5xl transition-all duration-700 sm:top-[12vh] md:left-10 md:top-[14vh] lg:left-16 translate-y-0 opacity-100`}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.32em] text-sky-900/65 dark:text-cyan-100/65 md:mb-4">
              <span className="cyberpunk-kicker">{isDay ? 'NEON NOMAD / DAYLIGHT NOTES' : 'NEON NOMAD / NIGHT ZONES'}</span>
              <span className="h-px w-10 bg-sky-500/40 dark:bg-cyan-300/40" />
              <span>{isDay ? 'SUNLIT SESSION' : '2147 RAIN SESSION'}</span>
            </div>
            <h1 className="cyberpunk-hero-title">
              <span className="block">{homepageSeoCopy.siteName}</span>
              <span className="mt-3 block max-w-2xl font-sans text-base font-semibold leading-7 tracking-normal text-sky-950/75 dark:text-cyan-100/80 md:mt-4 md:text-xl">
                {homepageSeoCopy.heading}
              </span>
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-700/78 dark:text-slate-200/74 md:mt-4 md:text-base md:leading-7">
              {selectStyleText(bannerCopy.subtitle, variant)}
            </p>
            <div className="mt-4 flex flex-wrap gap-2 md:mt-6">
              {statuses.map((status) => <span key={status} className="cyberpunk-status-chip">{status}</span>)}
            </div>
          </div>
        </div>
      ) : null}

      {compactHotspots && sceneReady && !interactiveMode ? (
        <nav
          aria-label="房间分区导航"
          data-mobile-hotspot-dock
          className={`absolute left-3 right-3 z-20 mx-auto max-w-md transition-all duration-500 ${
            showScrollCue ? 'bottom-20' : 'bottom-6'
          }`}
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            {!isDefaultMode ? (
              <button
                type="button"
                aria-label="返回全景"
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={onReturnOverview}
                className={`pointer-events-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] backdrop-blur transition ${renderTone(false)}`}
              >
                <span className={`h-2 w-2 rounded-full ${isDay ? 'bg-sky-500/70' : 'bg-cyan-300/70'}`} />
                <span>全景</span>
              </button>
            ) : null}
            {FOCUS_KEYS.map((key) => {
              const preset = focusPresets[key];
              if (!preset) return null;
              const active = !isDefaultMode && activeFocusKey === key;
              return (
                <button
                  key={key}
                  data-room-hotspot={key}
                  type="button"
                  onDoubleClick={(event) => event.stopPropagation()}
                  onClick={() => onHotspotActivate(key)}
                  className={`pointer-events-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] backdrop-blur transition ${renderTone(active)}`}
                >
                  <span className={`h-2 w-2 rounded-full ${
                    active
                      ? isDay ? 'bg-sky-600' : 'bg-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.95)]'
                      : isDay ? 'bg-sky-500/65' : 'bg-cyan-200/80 shadow-[0_0_10px_rgba(34,211,238,0.75)]'
                  }`} />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}

      {!compactHotspots && !isDefaultMode ? (
        <div className={`absolute bottom-24 right-4 z-20 w-40 transition-all duration-500 md:bottom-auto md:right-8 md:top-1/2 md:-translate-y-1/2 ${sceneReady ? 'translate-x-0 opacity-100' : 'translate-x-4 opacity-0'}`}>
          <div className="mb-2 border border-cyan-300/25 bg-white/42 px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-sky-950/62 backdrop-blur dark:bg-[#050611]/72 dark:text-cyan-100/72">热点区</div>
          <div className="flex flex-col gap-2">
            {FOCUS_KEYS.map((key) => {
              if (!focusPresets[key]) return null;
              const active = !interactiveMode && activeFocusKey === key;
              const tone = isDay
                ? active
                  ? 'border-sky-500/70 bg-sky-100/82 text-sky-950 shadow-[0_0_24px_rgba(14,165,233,0.18)]'
                  : 'border-sky-500/24 bg-white/72 text-sky-950/72 hover:border-sky-500/55 hover:bg-sky-50/86 hover:text-sky-950'
                : active
                  ? 'border-cyan-300/80 bg-cyan-200/20 text-cyan-50 shadow-[0_0_24px_rgba(34,211,238,0.24)]'
                  : 'border-white/18 bg-[#050611]/50 text-slate-100/76 hover:border-cyan-300/55 hover:text-cyan-50';
              return (
                <button key={key} data-room-hotspot={key} type="button" onDoubleClick={(event) => event.stopPropagation()} onClick={() => onHotspotActivate(key)} className={`pointer-events-auto flex cursor-pointer items-center justify-between gap-2 border px-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] backdrop-blur transition ${tone}`}>
                  <span>{FOCUS_PRESETS[key].label}</span>
                  <span className={`h-1.5 w-1.5 rounded-full ${active ? isDay ? 'bg-sky-600' : 'bg-cyan-200' : isDay ? 'bg-sky-400/45' : 'bg-white/45'}`} />
                </button>
              );
            })}
            <button type="button" onDoubleClick={(event) => event.stopPropagation()} onClick={onFreeExplore} className={`pointer-events-auto flex cursor-pointer items-center justify-between gap-2 border px-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] backdrop-blur transition ${interactiveMode ? isDay ? 'border-sky-500/70 bg-sky-100/82 text-sky-950' : 'border-cyan-300/80 bg-cyan-200/20 text-cyan-50' : isDay ? 'border-sky-500/24 bg-white/72 text-sky-950/72 hover:border-sky-500/55' : 'border-white/18 bg-[#050611]/50 text-slate-100/76 hover:border-cyan-300/55'}`}>
              <span>自由探索</span>
              <span className={`h-1.5 w-1.5 rounded-full ${interactiveMode ? isDay ? 'bg-sky-600' : 'bg-cyan-200' : isDay ? 'bg-sky-400/45' : 'bg-white/45'}`} />
            </button>
            <button type="button" onDoubleClick={(event) => event.stopPropagation()} onClick={onReturnOverview} className={`pointer-events-auto flex cursor-pointer items-center justify-between gap-2 border px-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] backdrop-blur transition ${isDay ? 'border-sky-500/24 bg-white/72 text-sky-950/72 hover:border-sky-500/55 hover:text-sky-950' : 'border-white/18 bg-[#050611]/50 text-slate-100/76 hover:border-cyan-300/55 hover:text-cyan-50'}`}>
              <span>返回全景</span>
              <span className={`h-1.5 w-1.5 rounded-full ${isDay ? 'bg-sky-400/45' : 'bg-white/45'}`} />
            </button>
          </div>
        </div>
      ) : null}

      {interactiveMode ? (
        <>
          {/* 仅在鼠标已锁定（无系统光标）时显示屏幕中央 FPS 准星，避免系统光标与准星同时出现 */}
          {pointerLocked ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
            >
              <div className={`relative flex h-7 w-7 items-center justify-center rounded-full border ${
                isDay
                  ? 'border-sky-500/55 bg-white/20 shadow-[0_0_12px_rgba(14,165,233,0.28)]'
                  : 'border-cyan-300/55 bg-cyan-300/5 shadow-[0_0_14px_rgba(34,211,238,0.35)]'
              }`}>
                <span className={`h-1.5 w-1.5 rounded-full ${isDay ? 'bg-sky-600' : 'bg-cyan-200 shadow-[0_0_8px_rgba(34,211,238,0.95)]'}`} />
              </div>
            </div>
          ) : null}
          <div className={`absolute bottom-24 left-4 right-4 z-20 mx-auto max-w-md border px-4 py-2.5 text-center text-xs tracking-[0.14em] backdrop-blur md:bottom-8 ${
            isDay
              ? 'border-sky-500/35 bg-white/84 text-sky-950/85 shadow-[0_6px_24px_rgba(14,165,233,0.14)]'
              : 'border-cyan-300/35 bg-[#050611]/78 text-cyan-100/82 shadow-[0_0_34px_rgba(34,211,238,0.16)]'
          }`}>
            {pointerLocked
              ? '移动鼠标环视，WASD 移动，QE 旋转，Shift 加速，Space/Ctrl 升降，按 Esc 恢复鼠标。'
              : '点击画面锁定鼠标进入第一人称视角（或拖拽转向），WASD 移动，Esc 退出探索。'}
          </div>
        </>
      ) : null}
    </div>
  );
}

function BookshelfHud({
  variant,
  compact,
  collections,
  hoveredNode,
  selectedNode,
  onHoverNode,
  onSelectNode,
}: {
  variant: HomepageSceneVariant;
  compact: boolean;
  collections: BookshelfCollection[];
  hoveredNode: string | null;
  selectedNode: string | null;
  onHoverNode: (name: string | null) => void;
  onSelectNode: (name: string | null) => void;
}) {
  const isDay = variant === 'day';
  const sortedCollections = useMemo(() => sortCollectionsForShelf(collections), [collections]);
  const parsedActive = useMemo(() => parseDynamicBookId(hoveredNode ?? selectedNode), [hoveredNode, selectedNode]);
  const parsedPinned = useMemo(() => parseDynamicBookId(selectedNode), [selectedNode]);
  const activeCollection = useMemo(() => {
    if (parsedActive) {
      return getCollectionForShelfIndex(parsedActive.shelfIndex, sortedCollections) ?? sortedCollections[0];
    }
    return sortedCollections[0];
  }, [parsedActive, sortedCollections]);
  const activeArticle = parsedActive && activeCollection
    ? resolveEffectiveArticles(activeCollection)[parsedActive.articleIndex]
    : undefined;
  const featuredVisual = useMemo(
    () => (activeCollection ? resolveCollectionVisual(activeCollection, variant) : null),
    [activeCollection, variant],
  );
  const extraCollections = sortedCollections.slice(5);

  return (
    <aside
      aria-label="书架合集列表"
      data-bookshelf-hud
      onDoubleClick={(event) => event.stopPropagation()}
      className={`pointer-events-auto absolute z-20 font-mono backdrop-blur transition-all duration-300 ${
        compact
          ? 'left-3 right-3 top-14'
          : 'left-4 top-1/2 w-72 -translate-y-1/2 md:left-8'
      }`}
    >
      <div className={`border p-2.5 ${
        isDay
          ? 'border-sky-500/30 bg-white/82 text-sky-950 shadow-[0_8px_28px_rgba(14,165,233,0.12)]'
          : 'border-cyan-300/30 bg-[#050611]/80 text-cyan-100 shadow-[0_0_32px_rgba(0,240,255,0.14)]'
      }`}>
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.22em]">BOOKSHELF / 05 TIERS</span>
          <span className={`text-[9px] ${isDay ? 'text-sky-900/55' : 'text-cyan-200/55'}`}>顶→底对齐 · 中层最多</span>
        </div>

        {!compact && activeCollection ? (
          <div className={`mb-2.5 flex gap-2.5 border p-2 ${
            isDay ? 'border-sky-500/20 bg-sky-50/65' : 'border-cyan-300/20 bg-white/[0.03]'
          }`}>
            {featuredVisual?.coverVideoUrl ? (
              <video
                key={featuredVisual.coverVideoUrl}
                src={featuredVisual.coverVideoUrl}
                poster={featuredVisual.coverImageUrl}
                autoPlay
                loop
                muted
                playsInline
                className="h-24 w-16 shrink-0 rounded border border-white/10 object-cover"
              />
            ) : featuredVisual?.coverImageUrl ? (
              <img
                src={featuredVisual.coverImageUrl}
                alt={activeCollection.title}
                className="h-24 w-16 shrink-0 rounded border border-white/10 object-cover"
              />
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: featuredVisual?.accentColor || '#0ea5e9' }}
                  />
                  <span className="truncate font-sans text-xs font-semibold">{activeCollection.title}</span>
                </div>
                <div className={`mt-1 text-[10px] ${isDay ? 'text-sky-900/65' : 'text-cyan-200/65'}`}>
                  共 {activeCollection.articleCount} 篇文章
                </div>
                {activeArticle ? (
                  <div className={`mt-1 line-clamp-2 font-sans text-[11px] leading-snug ${isDay ? 'text-sky-950/85' : 'text-cyan-50/85'}`}>
                    《{activeArticle.title}》
                  </div>
                ) : null}
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-[10px]">
                {activeArticle ? (
                  <a
                    href={activeArticle.path}
                    className={`underline underline-offset-2 ${isDay ? 'text-sky-700 hover:text-sky-950' : 'text-cyan-200 hover:text-white'}`}
                  >
                    阅读文章
                  </a>
                ) : null}
                <a
                  href={`/collections/${activeCollection.slug}`}
                  className={`underline underline-offset-2 ${isDay ? 'text-sky-700/80 hover:text-sky-950' : 'text-cyan-200/75 hover:text-white'}`}
                >
                  合集主页 →
                </a>
              </div>
            </div>
          </div>
        ) : null}

        {sortedCollections.length > 0 ? (
          <div className={compact ? 'grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto' : 'flex max-h-64 flex-col gap-1 overflow-y-auto'}>
            {/* 严格按物理从顶到底（L5 顶层 -> L4 上层 -> L3 中层 -> L2 下层 -> L1 底层）排列，中层正好在第 3 行正中 */}
            {SHELF_TOP_DOWN_ORDER.map((shelfIndex) => {
              const collection = getCollectionForShelfIndex(shelfIndex, sortedCollections);
              if (!collection) return null;
              const effectiveArticles = resolveEffectiveArticles(collection);
              const firstBookId = effectiveArticles.length > 0 ? makeDynamicBookId(shelfIndex, 0) : null;
              const isActive = parsedActive?.shelfIndex === shelfIndex;
              const isPinned = parsedPinned?.shelfIndex === shelfIndex;
              const visual = resolveCollectionVisual(collection, variant);

              return (
                <div
                  key={`shelf-${shelfIndex}-${collection.id}`}
                  onMouseEnter={() => { if (firstBookId) onHoverNode(firstBookId); }}
                  onMouseLeave={() => { if (firstBookId) onHoverNode(null); }}
                  className={`flex items-center justify-between gap-2 border px-2 py-1.5 transition ${
                    isActive
                      ? isDay
                        ? 'border-sky-500/75 bg-sky-100/90 text-sky-950 shadow-[0_0_16px_rgba(14,165,233,0.18)]'
                        : 'border-cyan-300/80 bg-cyan-300/16 text-cyan-50 shadow-[0_0_18px_rgba(34,211,238,0.22)]'
                      : isDay
                        ? 'border-sky-500/15 bg-white/55 text-sky-950/75 hover:border-sky-500/45 hover:bg-sky-50/85'
                        : 'border-white/10 bg-white/[0.03] text-cyan-100/75 hover:border-cyan-300/45 hover:bg-cyan-200/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!firstBookId) {
                        window.location.href = `/collections/${collection.slug}`;
                        return;
                      }
                      onSelectNode(isPinned ? null : firstBookId);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                  >
                    <span className={`shrink-0 rounded px-1 text-[9px] ${isDay ? 'bg-sky-500/12 text-sky-800' : 'bg-white/10 text-cyan-200/80'}`}>
                      {SHELF_LABELS[shelfIndex]}
                    </span>
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: visual.accentColor }}
                    />
                    <span className="truncate font-sans text-[11px] font-medium">{collection.title}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className={`text-[9px] ${isDay ? 'text-sky-900/55' : 'text-cyan-200/55'}`}>
                      {collection.articleCount}篇
                    </span>
                    <a
                      href={`/collections/${collection.slug}`}
                      className={`rounded border px-1 py-0.5 text-[9px] transition ${
                        isDay
                          ? 'border-sky-500/30 text-sky-800 hover:bg-sky-500 hover:text-white'
                          : 'border-cyan-300/35 text-cyan-200 hover:bg-cyan-300 hover:text-[#050611]'
                      }`}
                    >
                      进入
                    </a>
                  </div>
                </div>
              );
            })}

            {!compact && extraCollections.length > 0 ? (
              <>
                <div className={`mt-1.5 px-1 text-[9px] uppercase tracking-wider ${isDay ? 'text-sky-900/45' : 'text-cyan-200/45'}`}>
                  更多合集 ({extraCollections.length})
                </div>
                {extraCollections.map((collection) => {
                  const visual = resolveCollectionVisual(collection, variant);
                  return (
                    <a
                      key={collection.id}
                      href={`/collections/${collection.slug}`}
                      className={`flex items-center justify-between gap-2 border px-2 py-1 text-[11px] transition ${
                        isDay
                          ? 'border-sky-500/12 bg-white/45 text-sky-950/70 hover:border-sky-500/45 hover:bg-sky-50/85'
                          : 'border-white/8 bg-white/[0.02] text-cyan-100/70 hover:border-cyan-300/45 hover:bg-cyan-200/10'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: visual.accentColor }} />
                        <span className="truncate font-sans">{collection.title}</span>
                      </div>
                      <span className={`shrink-0 text-[9px] ${isDay ? 'text-sky-900/50' : 'text-cyan-200/50'}`}>
                        {collection.articleCount}篇 →
                      </span>
                    </a>
                  );
                })}
              </>
            ) : null}
          </div>
        ) : (
          <div className={`px-1 py-2 text-[11px] ${isDay ? 'text-sky-900/60' : 'text-cyan-200/55'}`}>
            暂无合集数据
          </div>
        )}
      </div>
    </aside>
  );
}

function ServerRackHud({
  variant,
  compact,
  deployHistory,
  hoveredNode,
  selectedNode,
  onHoverNode,
  onSelectNode,
}: {
  variant: HomepageSceneVariant;
  compact: boolean;
  deployHistory: ReturnType<typeof useSceneActivityData>['deployHistory'];
  hoveredNode: string | null;
  selectedNode: string | null;
  onHoverNode: (name: string | null) => void;
  onSelectNode: (name: string | null) => void;
}) {
  const isDay = variant === 'day';
  // GLB 中 server_drawer_01 在最底层 (y=0.19)，server_drawer_08 在最顶层 (y=1.59)，HUD 倒序排列以与 3D 机柜上下位置对齐
  const nodes = Array.from({ length: 8 }, (_, offset) => {
    const index = 7 - offset;
    const nodeName = `server_drawer_${String(index + 1).padStart(2, '0')}`;
    const record = deployHistory.at(index);
    return { index, nodeName, record };
  });

  const getStatusDotClass = (status?: string) => {
    if (status === 'failure') return 'bg-pink-500 shadow-[0_0_8px_rgba(236,72,153,0.85)]';
    if (status === 'deploying') return 'animate-pulse bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]';
    if (status === 'success') return isDay ? 'bg-sky-500 shadow-[0_0_6px_rgba(14,165,233,0.65)]' : 'bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.85)]';
    return isDay ? 'bg-slate-400/60' : 'bg-slate-500/50';
  };

  return (
    <aside
      aria-label="服务器节点列表"
      data-server-rack-hud
      onDoubleClick={(event) => event.stopPropagation()}
      className={`pointer-events-auto absolute z-20 font-mono backdrop-blur transition-all duration-300 ${
        compact
          ? 'left-3 right-3 top-14'
          : 'left-4 top-1/2 w-60 -translate-y-1/2 md:left-8'
      }`}
    >
      <div className={`border p-2.5 ${
        isDay
          ? 'border-sky-500/30 bg-white/80 text-sky-950 shadow-[0_8px_28px_rgba(14,165,233,0.12)]'
          : 'border-cyan-300/30 bg-[#050611]/78 text-cyan-100 shadow-[0_0_32px_rgba(0,240,255,0.14)]'
      }`}>
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.22em]">SERVER RACK / 08</span>
          <span className={`text-[9px] ${isDay ? 'text-sky-900/55' : 'text-cyan-200/55'}`}>悬停预览 · 点击锁定</span>
        </div>
        <div className={compact ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col gap-1'}>
          {nodes.map(({ index, nodeName, record }) => {
            const isHovered = hoveredNode === nodeName;
            const isPinned = selectedNode === nodeName;
            const isActive = isHovered || isPinned;

            return (
              <button
                key={nodeName}
                type="button"
                onMouseEnter={() => onHoverNode(nodeName)}
                onMouseLeave={() => onHoverNode(null)}
                onClick={() => onSelectNode(isPinned ? null : nodeName)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 border px-2 py-1.5 text-left transition ${
                  isActive
                    ? isDay
                      ? 'border-sky-500/75 bg-sky-100/90 text-sky-950 shadow-[0_0_16px_rgba(14,165,233,0.18)]'
                      : 'border-cyan-300/80 bg-cyan-300/16 text-cyan-50 shadow-[0_0_18px_rgba(34,211,238,0.22)]'
                    : isDay
                      ? 'border-sky-500/15 bg-white/55 text-sky-950/75 hover:border-sky-500/45 hover:bg-sky-50/85'
                      : 'border-white/10 bg-white/[0.03] text-cyan-100/75 hover:border-cyan-300/45 hover:bg-cyan-200/10'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${getStatusDotClass(record?.status)}`} />
                  <span className="shrink-0 text-[10px] font-semibold">N{String(index + 1).padStart(2, '0')}</span>
                  <span className={`truncate text-[10px] ${isDay ? 'text-sky-900/65' : 'text-cyan-100/65'}`}>
                    {record ? record.version : 'STANDBY'}
                  </span>
                </div>
                <span className={`shrink-0 text-[9px] uppercase ${
                  isPinned
                    ? isDay ? 'text-sky-700 font-semibold' : 'text-cyan-200 font-semibold'
                    : isDay ? 'text-sky-900/45' : 'text-cyan-200/40'
                }`}>
                  {isPinned ? 'PIN' : record?.commit?.slice(0, 6) ?? '--'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

export interface LoadedSceneBannerProps {
  variant?: HomepageSceneVariant;
  posts?: Post[];
  collections?: BookshelfCollection[];
  showScrollCue?: boolean;
  hideHeroText?: boolean;
  sunLab?: SunLabConfig;
  /** 首页默认启用东八区实时日光及日间切换按钮（传入自定义 sunLab 时以 sunLab 为准） */
  enableRealtimeSun?: boolean;
  topToolbar?: ReactNode;
  overlayPanel?: ReactNode;
}

export default function LoadedSceneBanner({
  variant: requested = 'night',
  posts = [],
  collections = [],
  showScrollCue = true,
  hideHeroText = false,
  sunLab,
  enableRealtimeSun = true,
  topToolbar,
  overlayPanel,
}: LoadedSceneBannerProps) {
  const { pilot, retry } = useRoomPilot(requested);
  const [canvasFailed, setCanvasFailed] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  // 立即响应用户切换的昼夜主题（不再被尚未完成拉取的旧 pilot.variant 锁死）
  const variant = requested;
  const [realtimeSunEnabled, setRealtimeSunEnabled] = useState(true);
  const [clockTick, setClockTick] = useState<Date>(() => new Date());

  // 仅在使用内置东八区实时日光（首页）且日间模式开启时，每 30 秒刷新太阳位置
  useEffect(() => {
    if (sunLab || !enableRealtimeSun || variant !== 'day' || !realtimeSunEnabled) return;
    const immediateTimer = window.setTimeout(() => {
      setClockTick(new Date());
    }, 0);
    const timer = window.setInterval(() => {
      setClockTick(new Date());
    }, 30_000);
    return () => {
      window.clearTimeout(immediateTimer);
      window.clearInterval(timer);
    };
  }, [sunLab, enableRealtimeSun, variant, realtimeSunEnabled]);

  const effectiveSunLab = useMemo<SunLabConfig | undefined>(() => {
    if (sunLab) return sunLab;
    if (!enableRealtimeSun) return undefined;
    return createRealtimeSunConfig(realtimeSunEnabled, clockTick);
  }, [sunLab, enableRealtimeSun, realtimeSunEnabled, clockTick]);

  const realtimeSunActive = useMemo(
    () => shouldUseRealtimeSun(variant, effectiveSunLab),
    [variant, effectiveSunLab],
  );
  const sunBelowHorizon = Boolean(effectiveSunLab?.enabled && variant === 'day' && !realtimeSunActive);
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => (
    typeof window === 'undefined'
      ? { width: 1280, height: 800 }
      : { width: window.innerWidth, height: window.innerHeight }
  ));
  const [sceneReady, setSceneReady] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [articleIndex, setArticleIndex] = useState(0);
  const [fps, setFps] = useState(0);
  const [activeFocus, setActiveFocus] = useState<FocusKey>('default');
  const [interactive, setInteractive] = useState(false);
  const [hoveredBookNode, setHoveredBookNode] = useState<string | null>(null);
  const [selectedBookNode, setSelectedBookNode] = useState<string | null>(null);
  const [hoveredServerNode, setHoveredServerNode] = useState<string | null>(null);
  const [selectedServerNode, setSelectedServerNode] = useState<string | null>(null);
  const rightDraggedRef = useRef(false);
  const [focusPresets, setFocusPresets] = useState<Record<FocusKey, FocusPreset>>({ default: DEFAULT_FOCUS } as Record<FocusKey, FocusPreset>);
  const { commits, deployHistory } = useSceneActivityData();
  const screenData = useMonitorScreenData(posts, commits, deployHistory);
  const compactHotspots = shouldUseCompactHotspotDock(viewport.width, viewport.height);

  useEffect(() => {
    const syncViewport = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport, { passive: true });
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mediaQuery.matches);
    sync();
    mediaQuery.addEventListener('change', sync);
    return () => mediaQuery.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    let frame = 0;
    const updateScrollProgress = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setScrollProgress(Math.max(0, window.scrollY / Math.max(window.innerHeight, 1)));
      });
    };
    updateScrollProgress();
    window.addEventListener('scroll', updateScrollProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScrollProgress);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    if (posts.length < 2 || reducedMotion) return;
    const timer = window.setInterval(() => {
      setArticleIndex((current) => (current + 1) % Math.min(posts.length, 5));
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [posts.length, reducedMotion]);

  const handleFocusReady = useCallback((presets: Record<FocusKey, FocusPreset>) => {
    setFocusPresets(presets);
    setSceneReady(true);
  }, []);

  const handleFocusSelect = useCallback((key: FocusKey) => {
    setInteractive(false);
    setActiveFocus(key);
    setHoveredServerNode(null);
    setHoveredBookNode(null);
    if (key === 'server') {
      setSelectedBookNode(null);
      setSelectedServerNode((current) => {
        if (current) return current;
        const priorityIndex = deployHistory.findIndex((item) => item.status === 'deploying' || item.status === 'failure');
        const targetIndex = priorityIndex >= 0 && priorityIndex < 8 ? priorityIndex : 0;
        return `server_drawer_${String(targetIndex + 1).padStart(2, '0')}`;
      });
    } else if (key === 'bookshelf') {
      setSelectedServerNode(null);
      setSelectedBookNode((current) => {
        if (current) return current;
        const sorted = sortCollectionsForShelf(collections);
        const topCol = sorted[0];
        return topCol && resolveEffectiveArticles(topCol).length > 0
          ? makeDynamicBookId(SHELF_NORMAL_ORDER[0], 0)
          : null;
      });
    } else {
      setSelectedServerNode(null);
      setSelectedBookNode(null);
    }
  }, [collections, deployHistory]);

  const returnToOverview = useCallback(() => {
    setInteractive(false);
    setActiveFocus('default');
    setHoveredServerNode(null);
    setSelectedServerNode(null);
    setHoveredBookNode(null);
    setSelectedBookNode(null);
  }, []);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);

  useEffect(() => {
    const syncLock = () => {
      setPointerLocked(Boolean(canvasRef.current && document.pointerLockElement === canvasRef.current));
    };
    document.addEventListener('pointerlockchange', syncLock);
    return () => document.removeEventListener('pointerlockchange', syncLock);
  }, []);

  const enterFreeExplore = useCallback(() => {
    setInteractive(true);
    setHoveredServerNode(null);
    setSelectedServerNode(null);
    setHoveredBookNode(null);
    setSelectedBookNode(null);
    // 点击「自由探索」或双击画面时一步锁定鼠标，直接进入无系统光标的第一人称视角
    if (canvasRef.current && document.pointerLockElement !== canvasRef.current) {
      try {
        canvasRef.current.requestPointerLock?.();
      } catch {
        // 键盘触发等非点击手势被浏览器拒绝时静默保持未锁定态
      }
    }
  }, []);

  const handleSceneDoubleClick = useCallback(() => {
    if (interactive) {
      returnToOverview();
      return;
    }
    if (compactHotspots) return;
    enterFreeExplore();
  }, [compactHotspots, enterFreeExplore, interactive, returnToOverview]);

  const isDefaultMode = !interactive && activeFocus === 'default';

  useEffect(() => {
    const handleWindowDoubleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('button, a, input, textarea, select, [role="button"]')) return;
      handleSceneDoubleClick();
    };
    window.addEventListener('dblclick', handleWindowDoubleClick);
    return () => window.removeEventListener('dblclick', handleWindowDoubleClick);
  }, [handleSceneDoubleClick]);

  useEffect(() => {
    if (isDefaultMode) return;
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      if (rightDraggedRef.current) {
        rightDraggedRef.current = false;
        return;
      }
      returnToOverview();
    };
    window.addEventListener('contextmenu', handleContextMenu);
    return () => window.removeEventListener('contextmenu', handleContextMenu);
  }, [isDefaultMode, returnToOverview]);

  useEffect(() => {
    if (isDefaultMode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      returnToOverview();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDefaultMode, returnToOverview]);

  const scrollToPosts = useCallback(() => {
    window.scrollTo({ top: window.innerHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [reducedMotion]);
  const night = variant === 'night';
  const heroVisible = scrollProgress < 1.05;
  const initialPose = resolveResponsiveCameraPose(DEFAULT_FOCUS, viewport.width, viewport.height);

  return (
    <section className={`relative h-screen overflow-hidden ${night ? 'bg-[#050611]' : 'bg-[#f8fafc]'}`} aria-label="首页三维房间"
      data-room-parts={pilot?.parts.map(p => p.id).join(',') ?? ''} data-room-lit={Boolean(pilot?.light)}>
      {(!sceneReady || canvasFailed) && <RoomAssemblyBlueprint />}
      <div data-fps-canvas className="absolute inset-0 cursor-default transition-opacity duration-300" style={{ opacity: canvasReady && !canvasFailed ? 1 : 0, touchAction: interactive ? 'none' : 'pan-y' }}>
        <SceneErrorBoundary onFailure={() => setCanvasFailed(true)}>
          <Canvas onCreated={({ gl }) => { canvasRef.current = gl.domElement; gl.localClippingEnabled = true; setCanvasReady(true); }} shadows={effectiveSunLab ? 'percentage' : false} camera={{ position: initialPose.position, fov: initialPose.fov, near: 0.1, far: 200 }} dpr={[1, 3]} gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}>
            <Scene
              pilot={pilot}
              variant={variant}
              sunLab={effectiveSunLab}
              realtimeSunActive={realtimeSunActive}
              reducedMotion={reducedMotion}
              compactHotspots={compactHotspots}
              posts={posts}
              collections={collections}
              deployHistory={deployHistory}
              screenData={screenData}
              articleIndex={articleIndex}
              activeFocus={activeFocus}
              interactive={interactive}
              focusPresets={focusPresets}
              hoveredBookNode={hoveredBookNode}
              selectedBookNode={selectedBookNode}
              onHoverBookNode={setHoveredBookNode}
              onSelectBookNode={setSelectedBookNode}
              hoveredServerNode={hoveredServerNode}
              selectedServerNode={selectedServerNode}
              onHoverServerNode={setHoveredServerNode}
              onSelectServerNode={setSelectedServerNode}
              onFocusReady={handleFocusReady}
              onFocusSelect={handleFocusSelect}
              onFreeExplore={enterFreeExplore}
              onRightDragMark={() => { rightDraggedRef.current = true; }}
              onFpsUpdate={setFps}
              heroVisible={heroVisible}
            />
          </Canvas>
        </SceneErrorBoundary>
      </div>

      {(!pilot || pilot.loading || pilot.failed.length > 0 || canvasFailed) && (
        <div className="absolute bottom-[18%] left-4 z-20 max-w-[90vw] font-mono text-xs text-sky-950 dark:text-cyan-100 md:left-10 lg:left-16">
          <span role="status" className="rounded bg-white/85 px-2 py-1 dark:bg-[#071424]/85">
            {canvasFailed ? '当前设备无法显示 3D，可向下阅读文章' : pilot?.failed.length && !pilot.loading
              ? `部分资源未就绪 · ${pilot.parts.length}/${pilot.total}`
              : `${night ? '传送阵重构' : '书房搭建中'} · ${pilot?.parts.length ?? 0}/${pilot?.total ?? '…'}`}
          </span>
          {!canvasFailed && !!pilot?.failed.length && !pilot.loading &&
            <button type="button" onClick={retry} className="ml-2 rounded border px-2 py-1">重试未完成部分</button>}
        </div>
      )}

      {topToolbar ? (
        <div className="pointer-events-auto absolute left-3 top-3 z-30 md:left-4 md:top-4">
          {topToolbar}
        </div>
      ) : null}

      {sceneReady ? (
        <div className="pointer-events-none absolute right-4 top-4 z-20 flex flex-col items-end gap-2 font-mono text-[11px] tabular-nums">
          <span className={`inline-block rounded border px-2 py-0.5 ${
            variant === 'day'
              ? 'border-sky-500/30 bg-sky-50/70 text-sky-800/80'
              : 'border-cyan-400/25 bg-[#050611]/60 text-cyan-300/80'
          }`}>
            {fps} FPS
          </span>
          {!sunLab && enableRealtimeSun && variant === 'day' ? (
            <button
              type="button"
              data-realtime-sun-toggle
              onDoubleClick={(event) => event.stopPropagation()}
              onClick={() => setRealtimeSunEnabled((enabled) => !enabled)}
              className={`pointer-events-auto flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] backdrop-blur transition ${
                realtimeSunEnabled
                  ? 'border-amber-500/45 bg-white/82 text-sky-950 shadow-[0_4px_14px_rgba(245,158,11,0.14)] hover:bg-amber-50/90'
                  : 'border-sky-500/30 bg-white/75 text-sky-900/72 hover:border-sky-500/55 hover:text-sky-950'
              }`}
            >
              <span aria-hidden="true">{realtimeSunEnabled ? '☀' : '○'}</span>
              <span>
                {!realtimeSunEnabled
                  ? '实时日光: 关'
                  : sunBelowHorizon
                    ? '实时日光: 日落后静光'
                    : '实时日光: 开'}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {overlayPanel ? (
        <div className="pointer-events-auto absolute bottom-3 left-3 z-30 max-h-[calc(100vh-5rem)] overflow-y-auto md:bottom-4 md:left-4">
          {overlayPanel}
        </div>
      ) : null}

      <HeroInterfaceOverlay
        sceneReady={sceneReady}
        variant={variant}
        hideHeroText={hideHeroText}
        compactHotspots={compactHotspots}
        showScrollCue={showScrollCue}
        focusPresets={focusPresets}
        interactiveMode={interactive}
        pointerLocked={pointerLocked}
        activeFocusKey={activeFocus}
        isDefaultMode={isDefaultMode}
        onHotspotActivate={handleFocusSelect}
        onReturnOverview={returnToOverview}
        onFreeExplore={enterFreeExplore}
      />

      {sceneReady && activeFocus === 'bookshelf' && !interactive ? (
        <BookshelfHud
          variant={variant}
          compact={compactHotspots}
          collections={collections}
          hoveredNode={hoveredBookNode}
          selectedNode={selectedBookNode}
          onHoverNode={setHoveredBookNode}
          onSelectNode={setSelectedBookNode}
        />
      ) : null}

      {sceneReady && activeFocus === 'server' && !interactive ? (
        <ServerRackHud
          variant={variant}
          compact={compactHotspots}
          deployHistory={deployHistory}
          hoveredNode={hoveredServerNode}
          selectedNode={selectedServerNode}
          onHoverNode={setHoveredServerNode}
          onSelectNode={setSelectedServerNode}
        />
      ) : null}

      {showScrollCue ? (
        <button type="button" onClick={scrollToPosts} className={`absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer flex-col items-center gap-2 bg-transparent text-center transition-colors ${night ? 'text-cyan-100/65 hover:text-cyan-50' : 'text-sky-950/60 hover:text-sky-950'}`} aria-label="查看文章列表">
          <span className="font-mono text-[10px] uppercase tracking-[0.36em]">logs</span>
          <DownOutlined className={reducedMotion ? 'text-3xl' : 'animate-bounce text-3xl'} />
        </button>
      ) : null}
      <div data-scene-scroll-fade className={`pointer-events-none absolute inset-0 z-30 ${night ? 'bg-[#050611]' : 'bg-[#f8fafc]'}`} style={{ opacity: Math.min(scrollProgress * 1.65, 1) }} />
    </section>
  );
}
