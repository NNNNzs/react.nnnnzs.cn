'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sampleRoomLaser } from './roomEntranceMotion';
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

type ClipState = {
  plane: THREE.Plane;
  elapsed: number;
  started: boolean;
  showParts: () => void;
  updateMaterials: () => void;
  restore: () => void;
};

function prepareClipping(scene: THREE.Group, minY: number, maxY: number): ClipState {
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), sampleRoomLaser(0, minY, maxY).y);
  const wasVisible = scene.visible;
  scene.visible = false;
  const prior = new Map<THREE.Material, { planes: THREE.Plane[] | null; clipShadows: boolean }>();
  function clip(material: THREE.Material) {
    if (!material.colorWrite || prior.has(material)) return;
    prior.set(material, { planes: material.clippingPlanes, clipShadows: material.clipShadows });
    material.clippingPlanes = [...(material.clippingPlanes ?? []), plane];
    material.clipShadows = true;
    material.needsUpdate = true;
  }
  function updateMaterials() {
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      if (Array.isArray(object.material)) object.material.forEach(clip);
      else clip(object.material);
    });
  }
  function showParts() {
    scene.visible = wasVisible;
  }
  function restore() {
    for (const [material, original] of prior) {
      material.clippingPlanes = original.planes;
      material.clipShadows = original.clipShadows;
      material.needsUpdate = true;
    }
    prior.clear();
    showParts();
  }
  return { elapsed: 0, started: false, plane, showParts, updateMaterials, restore };
}

export default function RoomLaserScan({ part, night, reduced, canStart, onSettled }: {
  part: AssemblyPart;
  night: boolean;
  reduced: boolean;
  canStart: boolean;
  onSettled: (scene: THREE.Group) => void;
}) {
  const sweep = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.ShaderMaterial>(null);
  const state = useRef<ClipState | null>(null);
  const { center, minY, height, width, depth } = part.bounds;
  const maxY = minY + height;
  const uniforms = useMemo(() => ({
    dimensions: { value: new THREE.Vector2(width + 0.08, depth + 0.08) },
    strength: { value: 0 },
    beamColor: { value: new THREE.Color(night ? '#68f8ff' : '#14748d') },
    fill: { value: night ? 0.075 : 0.045 },
  }), [depth, night, width]);

  useLayoutEffect(() => {
    if (reduced) {
      onSettled(part.scene);
      return;
    }
    const scan = prepareClipping(part.scene, minY, maxY);
    state.current = scan;
    if (sweep.current) sweep.current.visible = false;
    return () => { scan.restore(); state.current = null; };
  }, [maxY, minY, onSettled, part, reduced]);

  useFrame((_, delta) => {
    const scan = state.current;
    if (!scan || !sweep.current || !beam.current) return;
    if (!scan.started && !canStart) return;
    // 昼夜或数据更新可能在显影期间替换屏幕和状态灯材质。
    scan.updateMaterials();
    if (!scan.started) {
      scan.started = true;
      scan.showParts();
      sweep.current.visible = true;
    }
    scan.elapsed += Math.min(delta, 0.065);
    const frame = sampleRoomLaser(scan.elapsed, minY, maxY);
    scan.plane.constant = frame.y;
    sweep.current.position.y = frame.y + 0.004;
    beam.current.uniforms.strength.value = frame.opacity;
    if (frame.complete) {
      scan.restore();
      state.current = null;
      sweep.current.visible = false;
      onSettled(part.scene);
    }
  });

  if (reduced) return null;
  return (
    <mesh ref={sweep} name={`room-laser-${part.id}`} position={[center[0], minY, center[2]]}
      rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}>
      <planeGeometry args={[width + 0.08, depth + 0.08]} />
      <shaderMaterial ref={beam} uniforms={uniforms} vertexShader={LASER_VERTEX} fragmentShader={LASER_FRAGMENT}
        transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false}
        blending={night ? THREE.AdditiveBlending : THREE.NormalBlending} />
    </mesh>
  );
}
