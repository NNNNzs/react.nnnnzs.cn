'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sampleRoomLaser } from './roomEntranceMotion';
import { hideRoomPartTargets } from './roomPartVisibility';
import type { AssemblyPart } from './roomPilot';

const LASER_VERTEX = /* glsl */ `
  varying vec2 beamUv;
  void main() {
    beamUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LASER_FRAGMENT = /* glsl */ `
  uniform vec2 dimensions;
  uniform float strength;
  uniform vec3 beamColor;
  uniform float fill;
  varying vec2 beamUv;
  void main() {
    vec2 edge = min(beamUv, 1.0 - beamUv) * dimensions;
    float distanceToEdge = min(edge.x, edge.y);
    float aa = max(fwidth(distanceToEdge), 0.001);
    float rim = 1.0 - smoothstep(0.008, 0.018 + aa, distanceToEdge);
    float halo = exp(-distanceToEdge * 27.0);
    vec2 cells = (beamUv * dimensions) / 0.34;
    vec2 grid = abs(fract(cells + 0.5) - 0.5) / max(fwidth(cells), vec2(0.001));
    float line = 1.0 - smoothstep(0.35, 1.35, min(grid.x, grid.y));
    gl_FragColor = vec4(beamColor, strength * (0.76 * rim + 0.15 * halo + fill * (1.0 + line)));
    #include <colorspace_fragment>
  }
`;

export interface LaserTarget {
  id: string;
  objectNames: string[];
  objects: THREE.Object3D[];
  center: [number, number, number];
  minY: number;
  maxY: number;
  width: number;
  depth: number;
}

/** 将分片按顶层家具物件拆分，每个物件使用自身精确包围盒尺寸扫描。 */
export function collectLaserTargets(part: AssemblyPart): LaserTarget[] {
  part.scene.updateMatrixWorld(true);
  const children = part.scene.children;
  const groups: Array<{ id: string; objects: THREE.Object3D[] }> = [];

  if (part.id === 'library') {
    const bookshelf = children.find(child => child.name === 'bookshelf_root');
    const fixture = children.find(child => child.name === 'bookshelf_cyan_fixture');
    if (bookshelf) {
      groups.push({
        id: bookshelf.name,
        objects: fixture ? [bookshelf, fixture] : [bookshelf],
      });
    }
    for (const child of children) {
      if (child === bookshelf || child === fixture) continue;
      groups.push({ id: child.name || `${part.id}-${groups.length}`, objects: [child] });
    }
  } else {
    children.forEach((child, index) => {
      groups.push({ id: child.name || `${part.id}-${index}`, objects: [child] });
    });
  }

  const targets: LaserTarget[] = [];
  for (const group of groups) {
    const box = new THREE.Box3();
    for (const object of group.objects) {
      box.expandByObject(object);
    }
    if (box.isEmpty()) continue;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    targets.push({
      id: `${part.id}-${group.id}`,
      objectNames: group.objects.map(object => object.name).filter(Boolean),
      objects: group.objects,
      center: [center.x, center.y, center.z],
      minY: box.min.y,
      maxY: box.max.y,
      width: Math.max(0.12, size.x),
      depth: Math.max(0.12, size.z),
    });
  }

  if (targets.length === 0) {
    const { center, minY, height, width, depth } = part.bounds;
    targets.push({
      id: part.id,
      objectNames: [part.id],
      objects: [part.scene],
      center,
      minY,
      maxY: minY + height,
      width,
      depth,
    });
  }

  return targets;
}

type MeshMaterialRestore = {
  mesh: THREE.Mesh;
  original: THREE.Material | THREE.Material[];
};

type ObjectClipState = {
  target: LaserTarget;
  plane: THREE.Plane;
  startAt: number | null;
  started: boolean;
  complete: boolean;
  showObjects: () => void;
  updateMaterials: () => void;
  restore: () => void;
};

function createObjectClipState(target: LaserTarget): ObjectClipState {
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), sampleRoomLaser(0, target.minY, target.maxY).y);
  const showObjects = hideRoomPartTargets(target.objects);

  const clonedBySource = new Map<THREE.Material, THREE.Material>();
  const clonedSet = new Set<THREE.Material>();
  const meshRestores = new Map<THREE.Mesh, MeshMaterialRestore>();

  function getIsolatedMaterial(material: THREE.Material): THREE.Material {
    if (!material.colorWrite || clonedSet.has(material)) return material;
    let isolated = clonedBySource.get(material);
    if (!isolated) {
      isolated = material.clone();
      // 保留烘焙着色器等自定义 uniform 引用，避免扫描期间丢失光照参数。
      isolated.userData = { ...material.userData };
      isolated.clippingPlanes = [...(material.clippingPlanes ?? []), plane];
      isolated.clipShadows = true;
      isolated.needsUpdate = true;
      clonedBySource.set(material, isolated);
      clonedSet.add(isolated);
    }
    return isolated;
  }

  function updateMaterials() {
    for (const root of target.objects) {
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        if (Array.isArray(object.material)) {
          const hasUnwrapped = object.material.some(mat => mat.colorWrite && !clonedSet.has(mat));
          if (!hasUnwrapped) return;
          if (!meshRestores.has(object)) {
            meshRestores.set(object, { mesh: object, original: object.material });
          } else {
            // 外部若在扫描期间替换了某个槽位材质，同步刷新还原记录。
            const currentRestore = meshRestores.get(object)!;
            const priorMaterials = currentRestore.original;
            if (Array.isArray(priorMaterials)) {
              currentRestore.original = object.material.map((mat, i) => (
                clonedSet.has(mat) ? priorMaterials[i] ?? mat : mat
              ));
            }
          }
          object.material = object.material.map(getIsolatedMaterial);
        } else {
          if (!object.material.colorWrite || clonedSet.has(object.material)) return;
          meshRestores.set(object, { mesh: object, original: object.material });
          object.material = getIsolatedMaterial(object.material);
        }
      });
    }
  }

  function restore() {
    for (const { mesh, original } of meshRestores.values()) {
      mesh.material = original;
    }
    meshRestores.clear();
    for (const isolated of clonedSet) {
      isolated.dispose();
    }
    clonedSet.clear();
    clonedBySource.clear();
    showObjects();
  }

  return {
    target,
    plane,
    startAt: null,
    started: false,
    complete: false,
    showObjects,
    updateMaterials,
    restore,
  };
}

function LaserBeamPlane({
  target,
  night,
  meshRef,
  materialRef,
}: {
  target: LaserTarget;
  night: boolean;
  meshRef: (mesh: THREE.Mesh | null) => void;
  materialRef: (material: THREE.ShaderMaterial | null) => void;
}) {
  const pad = 0.06;
  const uniforms = useMemo(() => ({
    dimensions: { value: new THREE.Vector2(target.width + pad, target.depth + pad) },
    strength: { value: 0 },
    beamColor: { value: new THREE.Color(night ? '#68f8ff' : '#14748d') },
    fill: { value: night ? 0.075 : 0.045 },
  }), [night, target.depth, target.width]);

  return (
    <mesh
      ref={meshRef}
      name={`room-laser-${target.id}`}
      position={[target.center[0], target.minY, target.center[2]]}
      rotation={[-Math.PI / 2, 0, 0]}
      visible={false}
      raycast={() => {}}
    >
      <planeGeometry args={[target.width + pad, target.depth + pad]} />
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={LASER_VERTEX}
        fragmentShader={LASER_FRAGMENT}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        toneMapped={false}
        blending={night ? THREE.AdditiveBlending : THREE.NormalBlending}
      />
    </mesh>
  );
}

export default function RoomLaserScan({ part, night, reduced, canStart, getElapsed, reserveStartTime, onObjectSettled, onSettled }: {
  part: AssemblyPart;
  night: boolean;
  reduced: boolean;
  canStart: boolean;
  getElapsed: () => number;
  reserveStartTime: () => number;
  onObjectSettled?: (names: readonly string[]) => void;
  onSettled: (scene: THREE.Group) => void;
}) {
  const targets = useMemo(() => collectLaserTargets(part), [part]);
  const sweepRefs = useRef<Array<THREE.Mesh | null>>([]);
  const beamRefs = useRef<Array<THREE.ShaderMaterial | null>>([]);
  const statesRef = useRef<ObjectClipState[] | null>(null);
  const settledRef = useRef(false);

  useLayoutEffect(() => {
    settledRef.current = false;
    if (reduced) {
      part.visibilityGate.open();
      settledRef.current = true;
      onObjectSettled?.(targets.flatMap(target => target.objectNames));
      onSettled(part.scene);
      return;
    }
    const states = targets.map(createObjectClipState);
    statesRef.current = states;
    sweepRefs.current.forEach((mesh) => {
      if (mesh) mesh.visible = false;
    });
    // 所有目标均已隐藏后再打开外层容器，逐件扫描决定何时真正可见。
    part.visibilityGate.open();
    return () => {
      if (!settledRef.current) part.visibilityGate.close();
      states.forEach(item => item.restore());
      statesRef.current = null;
    };
  }, [onObjectSettled, onSettled, part, reduced, targets]);

  useFrame(() => {
    const states = statesRef.current;
    if (!states || settledRef.current || !canStart) return;
    const elapsed = getElapsed();
    let allComplete = true;

    for (let i = 0; i < states.length; i += 1) {
      const item = states[i];
      if (item.complete) continue;
      allComplete = false;

      if (item.startAt === null) {
        item.startAt = reserveStartTime();
      }

      if (elapsed < item.startAt) continue;

      const sweep = sweepRefs.current[i];
      const beam = beamRefs.current[i];
      if (!sweep || !beam) continue;

      // 昼夜或数据更新可能在显影期间替换屏幕和状态灯材质。
      item.updateMaterials();
      if (!item.started) {
        item.started = true;
        item.showObjects();
        sweep.visible = true;
      }

      const localElapsed = elapsed - item.startAt;
      const frame = sampleRoomLaser(localElapsed, item.target.minY, item.target.maxY);
      item.plane.constant = frame.y;
      sweep.position.y = frame.y + 0.004;
      beam.uniforms.strength.value = frame.opacity;

      if (frame.complete) {
        item.restore();
        item.complete = true;
        sweep.visible = false;
        onObjectSettled?.(item.target.objectNames);
      }
    }

    if (allComplete) {
      settledRef.current = true;
      statesRef.current = null;
      onSettled(part.scene);
    }
  });

  if (reduced) return null;
  return (
    <>
      {targets.map((target, index) => (
        <LaserBeamPlane
          key={target.id}
          target={target}
          night={night}
          meshRef={(mesh) => { sweepRefs.current[index] = mesh; }}
          materialRef={(material) => { beamRefs.current[index] = material; }}
        />
      ))}
    </>
  );
}
