/**
 * 赛博朋克灯光系统 - 以窗外城市霓虹光为主要光源
 * 所有参数从 Zustand store 读取
 */

'use client';

import { forwardRef, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore, PRODUCTION_DEFAULTS } from './useSceneStore';
import type { HomepageSceneVariant } from './theme';
import { ROOM_BOUNDS, ROOM_OBJECTS } from './sceneLayout';

const PD = PRODUCTION_DEFAULTS.lights;
const isDev = process.env.NODE_ENV === 'development';

function CeilingBarFixture({
  position,
  width,
  color,
  intensity,
  distance,
  decay,
  variant,
}: {
  position: [number, number, number];
  width: number;
  color: string;
  intensity: number;
  distance: number;
  decay: number;
  variant: HomepageSceneVariant;
}) {
  const bodyColor = variant === 'day' ? '#f8fafc' : '#061522';
  const fixtureGroupRef = useRef<THREE.Group>(null);

  // 视角高度超过天花板时与单面天花板同步隐藏，避免从屋顶上方俯视时灯条遮挡视线
  useFrame(({ camera }) => {
    if (!fixtureGroupRef.current) return;
    fixtureGroupRef.current.visible = camera.position.y < ROOM_BOUNDS.ceiling;
  });

  return (
    <group position={position}>
      <group ref={fixtureGroupRef}>
        <mesh>
          <boxGeometry args={[width, 0.06, 0.06]} />
          <meshStandardMaterial color={bodyColor} emissive={color} emissiveIntensity={variant === 'day' ? 0.12 : 0.68} toneMapped={false} />
        </mesh>
        <mesh position={[0, -0.03, 0]}>
          <boxGeometry args={[Math.min(width * 0.78, 0.65), 0.016, 0.016]} />
          <meshStandardMaterial color={variant === 'day' ? '#dbeafe' : '#050611'} emissive={color} emissiveIntensity={variant === 'day' ? 0.05 : 0.26} toneMapped={false} />
        </mesh>
      </group>
      <pointLight position={[0, -0.12, 0]} intensity={intensity} color={color} distance={distance} decay={decay} />
    </group>
  );
}

const PointFixture = forwardRef<THREE.PointLight, {
  position: [number, number, number];
  color: string;
  intensity: number;
  distance: number;
  decay: number;
  bodyColor: string;
  size?: number;
  emissiveIntensity: number;
  visibleFixture?: boolean;
}>(
  (
    {
      position,
      color,
      intensity,
      distance,
      decay,
      bodyColor,
      size = 0.08,
      emissiveIntensity,
      visibleFixture = true,
    },
    ref,
  ) => {
    return (
      <group position={position}>
        {visibleFixture && (
          <>
            <mesh>
              <sphereGeometry args={[size, 18, 18]} />
              <meshStandardMaterial color={bodyColor} emissive={color} emissiveIntensity={emissiveIntensity} toneMapped={false} />
            </mesh>
            <mesh position={[0, -size - 0.02, 0]}>
              <cylinderGeometry args={[size * 0.35, size * 0.55, size * 1.3, 12]} />
              <meshStandardMaterial color={bodyColor} metalness={0.55} roughness={0.3} />
            </mesh>
          </>
        )}
        <pointLight ref={ref} position={[0, 0, 0]} intensity={intensity} color={color} distance={distance} decay={decay} />
      </group>
    );
  },
);
PointFixture.displayName = 'PointFixture';

const SpotFixture = forwardRef<THREE.SpotLight, {
  position: [number, number, number];
  color: string;
  intensity: number;
  distance: number;
  angle: number;
  penumbra: number;
  decay: number;
  bodyColor: string;
  emissiveColor: string;
  targetPosition: [number, number, number];
  visibleFixture?: boolean;
}>(
  (
    {
      position,
      color,
      intensity,
      distance,
      angle,
      penumbra,
      decay,
      bodyColor,
      emissiveColor,
      targetPosition,
      visibleFixture = true,
    },
    ref,
  ) => {
    const target = useMemo(() => {
      const object = new THREE.Object3D();
      object.position.set(targetPosition[0], targetPosition[1], targetPosition[2]);
      return object;
    }, [targetPosition]);

    return (
      <group position={position}>
        <primitive object={target} />
        {visibleFixture && (
          <>
            <mesh>
              <boxGeometry args={[0.48, 0.12, 0.2]} />
              <meshStandardMaterial color={bodyColor} emissive={emissiveColor} emissiveIntensity={0.18} toneMapped={false} />
            </mesh>
            <mesh position={[0, -0.06, 0.05]}>
              <coneGeometry args={[0.08, 0.22, 12]} />
              <meshStandardMaterial color={bodyColor} metalness={0.42} roughness={0.28} />
            </mesh>
          </>
        )}
        <spotLight
          ref={ref}
          position={[0, 0, 0]}
          angle={angle}
          penumbra={penumbra}
          intensity={intensity}
          color={color}
          distance={distance}
          decay={decay}
          target={target}
        />
      </group>
    );
  },
);
SpotFixture.displayName = 'SpotFixture';

export default function CyberpunkLights({
  variant = 'night',
  ceilingFixturesReady = true,
}: {
  variant?: HomepageSceneVariant;
  ceilingFixturesReady?: boolean;
}) {
  const windowLight = useRef<THREE.SpotLight>(null);
  const exteriorWindowLight = useRef<THREE.SpotLight>(null);
  const ceilingCyanLight = useRef<THREE.PointLight>(null);
  const ceilingPurpleLight = useRef<THREE.PointLight>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ambientLightRef = useRef<any>(null);
  const staticPropsApplied = useRef(false);

  // Zustand selector 订阅（只在对应值变化时重渲染）
  const ambientIntensity = useSceneStore(st => st.lights.ambientIntensity);
  const ambientColor = useSceneStore(st => st.lights.ambientColor);
  const windowIntensity = useSceneStore(st => st.lights.windowIntensity);
  const windowColor = useSceneStore(st => st.lights.windowColor);
  const windowAngle = useSceneStore(st => st.lights.windowAngle);
  const windowPenumbra = useSceneStore(st => st.lights.windowPenumbra);
  const windowDecay = useSceneStore(st => st.lights.windowDecay);
  const exteriorWindowIntensity = useSceneStore(st => st.lights.exteriorWindowIntensity);
  const exteriorWindowColor = useSceneStore(st => st.lights.exteriorWindowColor);
  const exteriorWindowDistance = useSceneStore(st => st.lights.exteriorWindowDistance);
  const exteriorWindowDecay = useSceneStore(st => st.lights.exteriorWindowDecay);
  const ceilingCyanIntensity = useSceneStore(st => st.lights.ceilingCyanIntensity);
  const ceilingCyanColor = useSceneStore(st => st.lights.ceilingCyanColor);
  const ceilingCyanDistance = useSceneStore(st => st.lights.ceilingCyanDistance);
  const ceilingCyanDecay = useSceneStore(st => st.lights.ceilingCyanDecay);
  const ceilingPurpleIntensity = useSceneStore(st => st.lights.ceilingPurpleIntensity);
  const ceilingPurpleColor = useSceneStore(st => st.lights.ceilingPurpleColor);
  const ceilingPurpleDistance = useSceneStore(st => st.lights.ceilingPurpleDistance);
  const ceilingPurpleDecay = useSceneStore(st => st.lights.ceilingPurpleDecay);

  // 当前生效值：开发环境用 selector 值，生产环境用默认常量
  const nightValues = isDev
    ? { ambientIntensity, ambientColor, windowIntensity, windowColor, windowAngle, windowPenumbra, windowDecay,
        exteriorWindowIntensity, exteriorWindowColor, exteriorWindowDistance, exteriorWindowDecay,
        ceilingCyanIntensity, ceilingCyanColor, ceilingCyanDistance, ceilingCyanDecay,
        ceilingPurpleIntensity, ceilingPurpleColor, ceilingPurpleDistance, ceilingPurpleDecay }
    : PD;

  const v = variant === 'day'
    ? {
        ambientIntensity: 0.46, ambientColor: '#e6f0ff',
        windowIntensity: 4.2, windowColor: '#ffe2b0', windowAngle: 0.84, windowPenumbra: 0.86, windowDecay: 1.15,
        exteriorWindowIntensity: 0.55, exteriorWindowColor: '#d8eeff', exteriorWindowDistance: 9.5, exteriorWindowDecay: 1.3,
        ceilingCyanIntensity: 0.05, ceilingCyanColor: '#dbeafe', ceilingCyanDistance: 3.4, ceilingCyanDecay: 2,
        ceilingPurpleIntensity: 0.025, ceilingPurpleColor: '#fde2e4', ceilingPurpleDistance: 2.8, ceilingPurpleDecay: 2,
      }
    : nightValues;
  const nightBoost = variant === 'night' ? 1 : 0;

  useEffect(() => {
    staticPropsApplied.current = false;
  }, [variant]);

  useFrame(() => {
    // 静态属性只设置一次
    if (!staticPropsApplied.current) {
      staticPropsApplied.current = true;

      if (ambientLightRef.current) {
        ambientLightRef.current.color.set(v.ambientColor);
      }
      if (windowLight.current) {
        windowLight.current.color.set(v.windowColor);
        windowLight.current.angle = v.windowAngle;
        windowLight.current.penumbra = v.windowPenumbra;
        windowLight.current.decay = v.windowDecay;
      }
      if (exteriorWindowLight.current) {
        exteriorWindowLight.current.color.set(v.exteriorWindowColor);
        exteriorWindowLight.current.distance = v.exteriorWindowDistance;
        exteriorWindowLight.current.decay = v.exteriorWindowDecay;
        exteriorWindowLight.current.angle = 0.52;
        exteriorWindowLight.current.penumbra = 0.82;
      }
      if (ceilingCyanLight.current) {
        ceilingCyanLight.current.color.set(v.ceilingCyanColor);
        ceilingCyanLight.current.distance = v.ceilingCyanDistance;
        ceilingCyanLight.current.decay = v.ceilingCyanDecay;
      }
      if (ceilingPurpleLight.current) {
        ceilingPurpleLight.current.color.set(v.ceilingPurpleColor);
        ceilingPurpleLight.current.distance = v.ceilingPurpleDistance;
        ceilingPurpleLight.current.decay = v.ceilingPurpleDecay;
      }
    }

    const t = performance.now() * 0.001;

    if (ambientLightRef.current) {
      ambientLightRef.current.intensity = v.ambientIntensity;
    }

    if (windowLight.current) {
      const daylightPulse = variant === 'day' ? 0.06 : 0.2;
      windowLight.current.intensity = v.windowIntensity + Math.sin(t * 0.3) * daylightPulse + Math.sin(t * 0.7) * daylightPulse * 0.5;
    }

    if (exteriorWindowLight.current) {
      exteriorWindowLight.current.intensity = v.exteriorWindowIntensity + nightBoost * 1.1 + Math.sin(t * 0.45) * 0.12;
    }

    if (ceilingCyanLight.current) {
      ceilingCyanLight.current.intensity = v.ceilingCyanIntensity + nightBoost * 0.9;
    }
    if (ceilingPurpleLight.current) {
      ceilingPurpleLight.current.intensity = v.ceilingPurpleIntensity + nightBoost * 0.9;
    }
  });

  return (
    <>
      <ambientLight ref={ambientLightRef} intensity={v.ambientIntensity} color={v.ambientColor} />

      {/* 日间：从北窗斜射进来的暖色阳光 + 冷天光漫射反弹，建立清晰冷暖对比与投影锚点。夜间不渲染。 */}
      {variant === 'day' && (
        <>
          <hemisphereLight color="#c4e0ff" groundColor="#6b5139" intensity={0.48} />
          <directionalLight
            position={[1.4, 4.8, -5.6]}
            intensity={2.35}
            color="#ffe8c2"
            target-position={[-0.2, 0.6, 0.8]}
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
          <directionalLight
            position={[-1.8, 3.6, -4.2]}
            intensity={0.62}
            color="#b8dcff"
          />
        </>
      )}

      <SpotFixture
        ref={windowLight}
        position={[0, 3.0, -6]}
        color={v.windowColor}
        intensity={v.windowIntensity}
        distance={15}
        angle={v.windowAngle}
        penumbra={v.windowPenumbra}
        decay={v.windowDecay}
        bodyColor={variant === 'day' ? '#f8fafc' : '#0b1020'}
        emissiveColor={v.windowColor}
        targetPosition={[0, 0, 2]}
        visibleFixture={false}
      />
      <SpotFixture
        ref={exteriorWindowLight}
        position={[-0.6, 2.85, -5.4]}
        color={v.exteriorWindowColor}
        intensity={v.exteriorWindowIntensity + nightBoost * 1.1}
        distance={v.exteriorWindowDistance}
        angle={0.52}
        penumbra={0.82}
        decay={v.exteriorWindowDecay}
        bodyColor={variant === 'day' ? '#f8fafc' : '#0b1020'}
        emissiveColor={v.exteriorWindowColor}
        targetPosition={[0.15, 1.1, -0.85]}
        visibleFixture={false}
      />

      {/* 不可见环境补光：只负责可读性，不代表房间里的具体物体。 */}
      <PointFixture
        position={[-1, 2.5, -5]}
        color={variant === 'day' ? '#fff0c4' : '#334488'}
        intensity={variant === 'day' ? 0.9 : 0.8}
        distance={10}
        decay={2}
        bodyColor={variant === 'day' ? '#f8fafc' : '#0b1020'}
        emissiveIntensity={variant === 'day' ? 0.08 : 0.22}
        visibleFixture={false}
      />
      <PointFixture
        position={[1.5, 2, -5]}
        color={variant === 'day' ? '#dbeafe' : '#662244'}
        intensity={variant === 'day' ? 0.16 : 0.4}
        distance={8}
        decay={2}
        bodyColor={variant === 'day' ? '#f8fafc' : '#12081f'}
        emissiveIntensity={variant === 'day' ? 0.06 : 0.2}
        size={0.065}
        visibleFixture={false}
      />
      <PointFixture
        position={[0, 3.3, -3.5]}
        color={variant === 'day' ? '#bae6fd' : '#00aacc'}
        intensity={variant === 'day' ? 0.12 : 2.2}
        distance={5.5}
        decay={2}
        bodyColor={variant === 'day' ? '#f8fafc' : '#061522'}
        emissiveIntensity={variant === 'day' ? 0.08 : 0.34}
        size={0.08}
        visibleFixture={false}
      />

      {ceilingFixturesReady && ROOM_OBJECTS.ceilingLightBars.map((bar) => (
        <CeilingBarFixture
          key={`ceiling-light-${bar.style}-${bar.position.join('-')}`}
          position={[bar.position[0], ROOM_BOUNDS.ceiling - 0.03, bar.position[2]]}
          width={bar.bounds.width}
          color={
            bar.style === 'cool-purple'
              ? (variant === 'day' ? '#bae6fd' : '#8844ff')
              : bar.style === 'alert-pink'
                ? (variant === 'day' ? '#fde68a' : '#ff0066')
                : (variant === 'day' ? '#ffe8bf' : '#00f0ff')
          }
          intensity={variant === 'day' ? 0.045 : 1.6}
          distance={variant === 'day' ? 2.4 : 4.8}
          decay={1.7}
          variant={variant}
        />
      ))}

      <PointFixture
        ref={ceilingCyanLight}
        position={[-1.2, 3.5, -2]}
        color={v.ceilingCyanColor}
        intensity={v.ceilingCyanIntensity}
        distance={v.ceilingCyanDistance}
        decay={v.ceilingCyanDecay}
        bodyColor={variant === 'day' ? '#f8fafc' : '#061522'}
        emissiveIntensity={variant === 'day' ? 0.1 : 0.42}
        size={0.075}
        visibleFixture={false}
      />
      <PointFixture
        ref={ceilingPurpleLight}
        position={[1.5, 3.55, 0.5]}
        color={v.ceilingPurpleColor}
        intensity={v.ceilingPurpleIntensity}
        distance={v.ceilingPurpleDistance}
        decay={v.ceilingPurpleDecay}
        bodyColor={variant === 'day' ? '#f8fafc' : '#12081f'}
        emissiveIntensity={variant === 'day' ? 0.1 : 0.42}
        size={0.075}
        visibleFixture={false}
      />
    </>
  );
}
