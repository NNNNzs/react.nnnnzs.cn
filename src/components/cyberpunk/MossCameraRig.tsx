'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { HomepageSceneVariant } from './theme';
import { MOSS_LATCH_TRAVEL, sampleMossHoist } from './roomEntranceMotion';
import {
  MOSS_MOUNT_CONFIG,
  computeMossRedEyePulse,
  formatMossHudTimestamp,
  solveMossJointTargets,
  stepMossJointState,
  type MossJointState,
} from './mossTracker';

const MOSS_GLB_URL = '/models/moss/moss-550w.glb';
const RIGHT_MONITOR_NODE_NAME = 'monitor_right_screen';
/** 聚焦工作区时保持 ~15 FPS 流畅监控，全景远眺时降为 6 FPS，大幅降低离屏整场景渲染开销 */
const FEED_ACTIVE_INTERVAL_SEC = 1 / 15;
const FEED_OVERVIEW_INTERVAL_SEC = 1 / 6;
const FEED_WIDTH = 384;
const FEED_HEIGHT = 240;
const LATCH_X = 0.249;
const HOIST_START = sampleMossHoist(0);

interface RedEyeOverlay {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  pointLight: THREE.PointLight;
}

interface MossJointHandles {
  root: THREE.Object3D;
  yawJoint: THREE.Object3D | null;
  columnJoint: THREE.Object3D | null;
  headPitchJoint: THREE.Object3D | null;
  yawBaseZ: number;
  columnBaseY: number;
  emissiveMaterials: THREE.MeshStandardMaterial[];
  redEye: RedEyeOverlay | null;
}

interface MonitorFeedOverlay {
  parent: THREE.Mesh;
  group: THREE.Group;
  feedGeo: THREE.PlaneGeometry;
  feedMat: THREE.MeshBasicMaterial;
  hudGeo: THREE.PlaneGeometry;
  hudMat: THREE.MeshBasicMaterial;
  hudCanvas: HTMLCanvasElement;
  hudTexture: THREE.CanvasTexture;
  lastTimestampSec: number;
  aspect: number;
}

function createRedEyeOverlay(): RedEyeOverlay {
  const group = new THREE.Group();
  group.name = 'MOSS_RedEye_Beacon';
  const [ex, ey, ez] = MOSS_MOUNT_CONFIG.eyeLocalOffset;
  group.position.set(ex, ey, ez);

  // 紧致锐利的深邃猩红瞳孔内核：极亮但体积小，避免 Bloom 扩散成大团红雾
  const coreGeo = new THREE.SphereGeometry(0.011, 16, 16);
  const coreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.2, 0.03, 0.06),
    toneMapped: false,
    transparent: true,
    opacity: 0,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  // 极短距高衰减猩红微光：仅勾勒镜头玻璃与眼眶金属边缘，不染红周围墙体和天花板
  const pointLight = new THREE.PointLight('#ff0f22', 0, 0.68, 2.6);
  pointLight.position.set(0, 0, 0.045);
  group.add(pointLight);

  return { group, coreMat, pointLight };
}

function drawMossHudCanvas(
  canvas: HTMLCanvasElement,
  timestampText: string,
  recBlinkOn: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, FEED_WIDTH, FEED_HEIGHT);

  // 极细暗色扫描线，营造监控画面质感
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let y = 0; y < FEED_HEIGHT; y += 4) {
    ctx.fillRect(0, y, FEED_WIDTH, 1);
  }

  // 四周暗角边框
  const grad = ctx.createRadialGradient(
    FEED_WIDTH / 2,
    FEED_HEIGHT / 2,
    FEED_HEIGHT * 0.3,
    FEED_WIDTH / 2,
    FEED_HEIGHT / 2,
    FEED_WIDTH * 0.64,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1, 'rgba(10, 2, 4, 0.48)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, FEED_WIDTH, FEED_HEIGHT);

  // 四角红色取景框
  const pad = 16;
  const arm = 22;
  ctx.strokeStyle = 'rgba(255, 58, 72, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, pad + arm);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + arm, pad);
  ctx.moveTo(FEED_WIDTH - pad - arm, pad);
  ctx.lineTo(FEED_WIDTH - pad, pad);
  ctx.lineTo(FEED_WIDTH - pad, pad + arm);
  ctx.moveTo(pad, FEED_HEIGHT - pad - arm);
  ctx.lineTo(pad, FEED_HEIGHT - pad);
  ctx.lineTo(pad + arm, FEED_HEIGHT - pad);
  ctx.moveTo(FEED_WIDTH - pad - arm, FEED_HEIGHT - pad);
  ctx.lineTo(FEED_WIDTH - pad, FEED_HEIGHT - pad);
  ctx.lineTo(FEED_WIDTH - pad, FEED_HEIGHT - pad - arm);
  ctx.stroke();

  // 中央细十字准星
  const cx = FEED_WIDTH / 2;
  const cy = FEED_HEIGHT / 2;
  ctx.strokeStyle = 'rgba(255, 72, 86, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.moveTo(cx - 28, cy);
  ctx.lineTo(cx - 10, cy);
  ctx.moveTo(cx + 10, cy);
  ctx.lineTo(cx + 28, cy);
  ctx.moveTo(cx, cy - 28);
  ctx.lineTo(cx, cy - 10);
  ctx.moveTo(cx, cy + 10);
  ctx.lineTo(cx, cy + 28);
  ctx.stroke();

  // 左上角 REC 红点与通道标识
  ctx.fillStyle = recBlinkOn ? '#ff2436' : 'rgba(255, 36, 54, 0.28)';
  ctx.beginPath();
  ctx.arc(32, 32, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(255, 224, 226, 0.92)';
  ctx.fillText('REC  MOSS // 550W-NE', 44, 37);

  // 左下角实时滚动时间戳
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(255, 232, 234, 0.92)';
  ctx.fillText(timestampText, 24, FEED_HEIGHT - 24);

  // 右下角追踪状态
  ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(255, 110, 122, 0.88)';
  ctx.textAlign = 'right';
  ctx.fillText('OPTICAL LOCK · LIVE FEED', FEED_WIDTH - 24, FEED_HEIGHT - 24);
  ctx.textAlign = 'left';
}

function createMossHudResources(): { hudCanvas: HTMLCanvasElement; hudTexture: THREE.CanvasTexture } {
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = FEED_WIDTH;
  hudCanvas.height = FEED_HEIGHT;
  drawMossHudCanvas(hudCanvas, formatMossHudTimestamp(new Date()), true);

  const hudTexture = new THREE.CanvasTexture(hudCanvas);
  hudTexture.colorSpace = THREE.SRGBColorSpace;
  hudTexture.needsUpdate = true;
  return { hudCanvas, hudTexture };
}

function attachFeedToRightMonitor(
  scene: THREE.Scene,
  renderTarget: THREE.WebGLRenderTarget,
): MonitorFeedOverlay | null {
  const monitor = scene.getObjectByName(RIGHT_MONITOR_NODE_NAME);
  if (!(monitor instanceof THREE.Mesh)) return null;
  monitor.geometry.computeBoundingBox();
  const bounds = monitor.geometry.boundingBox;
  if (!bounds) return null;

  const size = bounds.getSize(new THREE.Vector3());
  const width = size.x * 0.94;
  const height = size.y * 0.92;
  const aspect = height > 1e-4 ? width / height : FEED_WIDTH / FEED_HEIGHT;
  const baseZ = bounds.max.z + Math.max(size.z * 0.08, 0.002) + 0.0025;

  const group = new THREE.Group();
  group.name = 'moss_live_monitor_feed';
  group.position.set(0, 0, baseZ);

  const feedGeo = new THREE.PlaneGeometry(width, height);
  const feedMat = new THREE.MeshBasicMaterial({
    map: renderTarget.texture,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const feedMesh = new THREE.Mesh(feedGeo, feedMat);
  feedMesh.renderOrder = 3;
  group.add(feedMesh);

  const { hudCanvas, hudTexture } = createMossHudResources();
  const hudGeo = new THREE.PlaneGeometry(width, height);
  const hudMat = new THREE.MeshBasicMaterial({
    map: hudTexture,
    transparent: true,
    toneMapped: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hudMesh = new THREE.Mesh(hudGeo, hudMat);
  hudMesh.position.z = 0.0015;
  hudMesh.renderOrder = 4;
  group.add(hudMesh);

  monitor.add(group);
  return {
    parent: monitor,
    group,
    feedGeo,
    feedMat,
    hudGeo,
    hudMat,
    hudCanvas,
    hudTexture,
    lastTimestampSec: Math.floor(Date.now() / 1000),
    aspect,
  };
}

function disposeMonitorFeedOverlay(overlay: MonitorFeedOverlay): void {
  overlay.parent.remove(overlay.group);
  overlay.feedGeo.dispose();
  overlay.feedMat.dispose();
  overlay.hudGeo.dispose();
  overlay.hudMat.dispose();
  overlay.hudTexture.dispose();
}

function disposeObjectResources(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) geometries.add(obj.geometry);
    const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of matList) {
      if (!mat) continue;
      materials.add(mat);
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) textures.add(std.map);
      if (std.normalMap) textures.add(std.normalMap);
      if (std.roughnessMap) textures.add(std.roughnessMap);
      if (std.metalnessMap) textures.add(std.metalnessMap);
      if (std.emissiveMap) textures.add(std.emissiveMap);
      if (std.aoMap) textures.add(std.aoMap);
    }
  });

  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
}

export default function MossCameraRig({
  variant,
  reducedMotion,
  enabled = true,
  readyToLoad = true,
  readyToInstall = true,
  highDetail = false,
}: {
  variant: HomepageSceneVariant;
  reducedMotion: boolean;
  enabled?: boolean;
  readyToLoad?: boolean;
  readyToInstall?: boolean;
  highDetail?: boolean;
}) {
  const { scene: rootScene } = useThree();
  const [handles, setHandles] = useState<MossJointHandles | null>(null);
  const [installed, setInstalled] = useState(false);
  const latched = useRef(false);
  const hoistElapsed = useRef(0);
  const groupRef = useRef<THREE.Group>(null);
  const latches = useRef<(THREE.Mesh | null)[]>([]);
  const guides = useRef<(THREE.Mesh | null)[]>([]);
  const loadStartedRef = useRef(false);
  const loadedRootRef = useRef<THREE.Object3D | null>(null);
  const unmountedRef = useRef(false);
  const feedOverlayRef = useRef<MonitorFeedOverlay | null>(null);
  const lastFeedRenderRef = useRef(-1);
  const jointStateRef = useRef<MossJointState>({
    yawArm: 0,
    armLeanX: 0,
    railSlideZ: 0,
    columnYaw: 0,
    columnCounterX: 0,
    columnExtendY: 0,
    headPitch: 0,
    initialized: false,
  });

  const localCamPos = useMemo(() => new THREE.Vector3(), []);
  const eyeWorldPos = useMemo(() => new THREE.Vector3(), []);
  const eyeLookTarget = useMemo(() => new THREE.Vector3(), []);
  const eyeWorldUp = useMemo(() => new THREE.Vector3(), []);
  const eyeLocalPos = useMemo(() => {
    const [ex, ey, ez] = MOSS_MOUNT_CONFIG.eyeLocalOffset;
    return new THREE.Vector3(ex, ey, ez + 0.06);
  }, []);
  const eyeLocalForward = useMemo(() => {
    const [ex, ey, ez] = MOSS_MOUNT_CONFIG.eyeLocalOffset;
    return new THREE.Vector3(ex, ey, ez + 2.0);
  }, []);
  const eyeLocalUp = useMemo(() => {
    const [ex, ey, ez] = MOSS_MOUNT_CONFIG.eyeLocalOffset;
    return new THREE.Vector3(ex, ey + 1.0, ez + 0.06);
  }, []);

  // 离屏监控画面目标与虚拟镜头相机
  const mossCamera = useMemo(() => new THREE.PerspectiveCamera(58, FEED_WIDTH / FEED_HEIGHT, 0.12, 60), []);
  const renderTarget = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(FEED_WIDTH, FEED_HEIGHT, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
    });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    return rt;
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (feedOverlayRef.current) {
        disposeMonitorFeedOverlay(feedOverlayRef.current);
        feedOverlayRef.current = null;
      }
      renderTarget.dispose();
      if (loadedRootRef.current) {
        disposeObjectResources(loadedRootRef.current);
        loadedRootRef.current = null;
      }
    };
  }, [renderTarget]);

  // 锁定并通电后，才接管工作区右屏。
  useEffect(() => {
    if (!installed || !handles) return;
    if (feedOverlayRef.current) return;
    const overlay = attachFeedToRightMonitor(rootScene, renderTarget);
    if (overlay) {
      feedOverlayRef.current = overlay;
      mossCamera.aspect = overlay.aspect;
      mossCamera.updateProjectionMatrix();
    }
    return () => {
      if (feedOverlayRef.current) {
        disposeMonitorFeedOverlay(feedOverlayRef.current);
        feedOverlayRef.current = null;
      }
    };
  }, [handles, installed, mossCamera, renderTarget, rootScene]);

  // 延迟到全部房间分片和烘焙光照就绪后再加载 MOSS GLB，失败时静默降级不阻塞首页场景
  useEffect(() => {
    if (!readyToLoad || loadStartedRef.current) return;
    loadStartedRef.current = true;

    (async () => {
      try {
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(MOSS_GLB_URL);
        if (unmountedRef.current) {
          disposeObjectResources(gltf.scene);
          return;
        }
        const root = gltf.scene;
        loadedRootRef.current = root;

        const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial && mat.emissiveMap) {
              mat.emissive.set('#ff1c28');
              mat.emissiveIntensity = 0;
              emissiveMaterials.push(mat);
            }
          }
        });

        const yawJoint = root.getObjectByName('MOSS_YawJoint') ?? null;
        const columnJoint = root.getObjectByName('MOSS_ColumnJoint') ?? null;
        const headPitchJoint = root.getObjectByName('MOSS_HeadPitchJoint') ?? null;

        // 使用 YXZ 旋转顺序：先绕 Y 对准观察者水平方位，再绕 X 轴沿着观察者方向前探“伸脖子”
        if (yawJoint) yawJoint.rotation.order = 'YXZ';
        if (columnJoint) columnJoint.rotation.order = 'YXZ';
        if (headPitchJoint) headPitchJoint.rotation.order = 'YXZ';

        let redEye: RedEyeOverlay | null = null;
        if (headPitchJoint) {
          redEye = createRedEyeOverlay();
          headPitchJoint.add(redEye.group);
        }

        setHandles({
          root,
          yawJoint,
          columnJoint,
          headPitchJoint,
          yawBaseZ: yawJoint ? yawJoint.position.z : 0,
          columnBaseY: columnJoint ? columnJoint.position.y : 0,
          emissiveMaterials,
          redEye,
        });
      } catch (err) {
        console.warn('[MossCameraRig] failed to load MOSS model:', err);
      }
    })();
  }, [readyToLoad]);

  // 实时追踪观察者相机位置，并将 MOSS 镜头画面节流渲染到工作区右屏
  useFrame((state, delta) => {
    if (!enabled || !handles || !groupRef.current) return;

    const elapsed = state.clock.elapsedTime;
    let power = 1;
    if (!latched.current) {
      hoistElapsed.current += Math.min(delta, 0.065);
      const pose = sampleMossHoist(reducedMotion ? Infinity : hoistElapsed.current);
      groupRef.current.position.y = pose.offset;
      const extension = Math.max(0, -pose.offset);
      for (const [index, side] of [-1, 1].entries()) {
        const latch = latches.current[index];
        if (latch) latch.position.x = side * (LATCH_X + pose.latchGap);
        const guide = guides.current[index];
        if (guide) {
          guide.visible = extension > 0.004;
          guide.position.y = -extension / 2;
          guide.scale.y = extension;
        }
      }
      power = pose.power;
      if (pose.complete) {
        latched.current = true;
        setInstalled(true);
      }
    }

    const pulse = computeMossRedEyePulse(elapsed, variant, reducedMotion);
    for (const mat of handles.emissiveMaterials) {
      mat.emissiveIntensity = pulse.emissiveIntensity * power;
    }
    if (handles.redEye) {
      handles.redEye.pointLight.intensity = pulse.lightIntensity * power;
      const intensityScale = 1.6 + pulse.coreBrightness * 3.4;
      handles.redEye.coreMat.color.setRGB(intensityScale, 0.025 * intensityScale, 0.04 * intensityScale);
      handles.redEye.coreMat.opacity = Math.min(1, 0.45 + pulse.coreBrightness * 0.55) * power;
    }
    if (!latched.current) return;

    localCamPos.copy(state.camera.position);
    groupRef.current.worldToLocal(localCamPos);

    const targets = solveMossJointTargets(localCamPos, elapsed, reducedMotion);
    const next = stepMossJointState(jointStateRef.current, targets, delta);
    jointStateRef.current = next;

    if (handles.yawJoint) {
      handles.yawJoint.rotation.y = next.yawArm;
      handles.yawJoint.rotation.x = next.armLeanX;
      handles.yawJoint.position.z = handles.yawBaseZ + next.railSlideZ;
    }
    if (handles.columnJoint) {
      handles.columnJoint.rotation.y = next.columnYaw;
      handles.columnJoint.rotation.x = next.columnCounterX;
      handles.columnJoint.position.y = handles.columnBaseY + next.columnExtendY;
    }
    if (handles.headPitchJoint) {
      handles.headPitchJoint.rotation.x = next.headPitch;
    }

    // 按 ~18 FPS 节流渲染 MOSS 第一人称实时监控画面到工作区右屏
    const feedOverlay = feedOverlayRef.current;
    if (feedOverlay) {
      const nowSec = Math.floor(Date.now() / 1000);
      if (nowSec !== feedOverlay.lastTimestampSec) {
        feedOverlay.lastTimestampSec = nowSec;
        drawMossHudCanvas(
          feedOverlay.hudCanvas,
          formatMossHudTimestamp(new Date(nowSec * 1000)),
          reducedMotion || nowSec % 2 === 0,
        );
        feedOverlay.hudTexture.needsUpdate = true;
      }
    }
    const feedIntervalSec = highDetail ? FEED_ACTIVE_INTERVAL_SEC : FEED_OVERVIEW_INTERVAL_SEC;
    if (
      feedOverlay &&
      handles.headPitchJoint &&
      (lastFeedRenderRef.current < 0 || elapsed - lastFeedRenderRef.current >= feedIntervalSec)
    ) {
      lastFeedRenderRef.current = elapsed;
      groupRef.current.updateMatrixWorld(true);

      eyeWorldPos.copy(eyeLocalPos);
      handles.headPitchJoint.localToWorld(eyeWorldPos);

      eyeLookTarget.copy(eyeLocalForward);
      handles.headPitchJoint.localToWorld(eyeLookTarget);

      eyeWorldUp.copy(eyeLocalUp);
      handles.headPitchJoint.localToWorld(eyeWorldUp);
      eyeWorldUp.sub(eyeWorldPos).normalize();

      mossCamera.position.copy(eyeWorldPos);
      mossCamera.up.copy(eyeWorldUp);
      mossCamera.lookAt(eyeLookTarget);
      mossCamera.updateMatrixWorld(true);

      // 离屏渲染瞬间隐藏 MOSS 自身与右屏监控层，避免镜头自遮挡与 WebGL 贴图反馈循环
      const prevTarget = state.gl.getRenderTarget();
      const prevXr = state.gl.xr.enabled;
      groupRef.current.visible = false;
      feedOverlay.group.visible = false;
      state.gl.xr.enabled = false;
      state.gl.setRenderTarget(renderTarget);
      state.gl.render(state.scene, mossCamera);
      state.gl.setRenderTarget(prevTarget);
      state.gl.xr.enabled = prevXr;
      feedOverlay.group.visible = true;
      groupRef.current.visible = true;
    }
  });

  if (!handles || !readyToInstall) return null;
  const animate = !reducedMotion && !installed;

  return (
    <group
      name="moss_industrial_dock"
      position={[...MOSS_MOUNT_CONFIG.position]}
      rotation={[0, MOSS_MOUNT_CONFIG.rotationY, 0]}
    >
      {[-1, 1].map((side, index) => (
        <group key={side}>
          <mesh name={`moss_dock_rail_${index}`} position={[side * 0.277, -0.042, 0]} receiveShadow>
            <boxGeometry args={[0.108, 0.084, 0.51]} />
            <meshStandardMaterial color="#2d3640" metalness={0.74} roughness={0.4} />
          </mesh>
          <mesh ref={node => { latches.current[index] = node; }} name={`moss_dock_latch_${index}`}
            position={[side * (LATCH_X + (animate ? MOSS_LATCH_TRAVEL : 0)), -0.098, 0.087]}>
            <boxGeometry args={[0.13, 0.064, 0.22]} />
            <meshStandardMaterial color="#c48224" metalness={0.42} roughness={0.43} />
          </mesh>
          {animate && (
            <mesh ref={node => { guides.current[index] = node; }} name={`moss_dock_guide_${index}`}
              position={[side * 0.23, 0, 0.13]} visible={false}>
              <cylinderGeometry args={[0.015, 0.015, 1, 8]} />
              <meshStandardMaterial color="#798897" metalness={0.83} roughness={0.31} />
            </mesh>
          )}
        </group>
      ))}
      <group ref={groupRef} name="moss_550w_root" position-y={animate ? HOIST_START.offset : 0}
        scale={MOSS_MOUNT_CONFIG.scale}>
        <primitive object={handles.root} />
      </group>
    </group>
  );
}
