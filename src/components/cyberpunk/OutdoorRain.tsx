'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seedOutdoorRain, writeOutdoorRain } from './outdoorRainField';

const noRaycast = () => {};

/** World-space rain outside the room, not a screen overlay or a plane on the glass. */
export default function OutdoorRain({ enabled }: { enabled: boolean }) {
  const elapsed = useRef(0);
  const lines = useRef<THREE.LineSegments>(null);
  const { seeds, geometry } = useMemo(() => {
    const seeds = seedOutdoorRain();
    const count = seeds.length / 5;
    const positions = new Float32Array(count * 6);
    const attribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    const colors = new Float32Array(count * 8);
    for (let i = 0; i < colors.length; i += 8) {
      colors.set([1, 1, 1, 0.72, 1, 1, 1, 0.06], i);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', attribute);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    geometry.setDrawRange(0, 0);
    return { seeds, geometry };
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ camera }, delta) => {
    const mesh = lines.current;
    if (!enabled || !mesh) return;
    const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    elapsed.current += Math.min(delta, 0.1);
    const vertices = writeOutdoorRain(seeds, position.array as Float32Array, elapsed.current, camera.position);
    mesh.geometry.setDrawRange(0, vertices);
    position.needsUpdate = true;
  });

  return (
    <lineSegments ref={lines} name="room-outdoor-rain" geometry={geometry} visible={enabled}
      raycast={noRaycast} frustumCulled={false}>
      <lineBasicMaterial color="#adc9ef" vertexColors transparent opacity={0.54}
        depthTest depthWrite={false} />
    </lineSegments>
  );
}
