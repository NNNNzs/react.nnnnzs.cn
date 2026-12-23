'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AssemblyPart } from './roomPilot';

/** 分片就绪后，真实网格沿世界 Y 轴被扫描显影；不移动任何业务节点或碰撞盒。 */
export default function RoomTransferPortal({ part, night, reduced }: {
  part: AssemblyPart; night: boolean; reduced: boolean;
}) {
  const gl = useThree(s => s.gl);
  const group = useRef<THREE.Group>(null);
  const sweep = useRef<THREE.Mesh>(null);
  const dial = useRef<THREE.Group>(null);
  const pulse = useRef<THREE.MeshBasicMaterial>(null);
  const state = useRef<{ elapsed: number; plane: THREE.Plane; restore: () => void } | null>(null);
  const [finished, finish] = useState(false);
  const { center, radius, minY, height } = part.bounds;
  useLayoutEffect(() => {
    if (reduced || finished) return;
    gl.localClippingEnabled = true;
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), minY - 0.012);
    const prior = new Map<THREE.Material, THREE.Plane[] | null>();
    part.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (prior.has(material)) continue;
        prior.set(material, material.clippingPlanes);
        material.clippingPlanes = [...(material.clippingPlanes ?? []), plane];
        material.needsUpdate = true;
      }
    });
    function restore() {
      for (const [material, original] of prior) {
        material.clippingPlanes = original;
        material.needsUpdate = true;
      }
      prior.clear();
    }
    state.current = { elapsed: 0, plane, restore };
    return () => { restore(); state.current = null; };
  }, [finished, gl, height, minY, part, reduced]);
  useFrame((_, dt) => {
    const fx = state.current;
    if (!fx || finished || reduced) return;
    fx.elapsed += Math.min(dt, 0.08); // 着色器首编译或标签页切换后，不一帧跳过整段显影
    const t = Math.min(1, fx.elapsed / 0.75);
    const eased = t * (2 - t);
    fx.plane.constant = minY - 0.012 + (height + 0.04) * eased;
    if (sweep.current) sweep.current.position.y = (height + 0.025) * eased;
    if (dial.current) dial.current.rotation.y = 1.2 * t;
    if (pulse.current) pulse.current.opacity = (1 - t) * .72;
    if (t >= 1) {
      fx.restore();
      state.current = null;
      if (group.current) group.current.visible = false;
      finish(true);
    }
  });
  if (finished || reduced) return null;
  const color = night ? '#4bfff2' : '#178ca7';
  return <group ref={group} position={[center[0], minY + 0.008, center[2]]}>
    <group ref={dial}>
      {[0, 1, 2].map(i => <mesh key={i} rotation={[-Math.PI / 2, 0, i * Math.PI * 2 / 3]} raycast={() => {}}>
        <ringGeometry args={[radius * .89, radius * .92, 48, 1, 0, Math.PI * .53]} />
        <meshBasicMaterial color={color} transparent opacity={.74} toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>)}
    </group>
    <mesh ref={sweep} rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}>
      <ringGeometry args={[radius * .96, radius, 64]} />
      <meshBasicMaterial ref={pulse} color={night ? '#b7fdff' : '#e9a64e'} transparent opacity={.7} toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  </group>;
}
