export type FocusKey = 'default' | 'desk' | 'living' | 'bookshelf' | 'server' | 'sleep';
export type ZoneFocusKey = Exclude<FocusKey, 'default'>;
export type Vec3Tuple = [number, number, number];

export interface CameraPose {
  position: Vec3Tuple;
  target: Vec3Tuple;
  fov: number;
}

export interface FocusPreset extends CameraPose {
  key: FocusKey;
  label: string;
  rootName: string;
  marker: Vec3Tuple;
}

export const DEFAULT_FOCUS: FocusPreset = {
  key: 'default',
  label: '全景',
  rootName: 'room_root',
  position: [-2.85, 2.2, 2.9],
  target: [0.25, 1.02, -1.35],
  marker: [0, 1.45, 2.2],
  fov: 68,
};

export const FOCUS_KEYS: readonly ZoneFocusKey[] = [
  'desk',
  'living',
  'bookshelf',
  'server',
  'sleep',
] as const;

export const FOCUS_PRESETS: Record<ZoneFocusKey, FocusPreset> = {
  // 聚焦镜头从各家具的可交互正面取位，避免从侧后方看模型导致内容和命中面被遮挡。
  desk: {
    key: 'desk',
    label: '工作区',
    rootName: 'desk_root',
    position: [-2.16, 2.08, -0.1],
    target: [-2.16, 1.24, -2.38],
    marker: [-1.85, 1.4, -1.9],
    fov: 40,
  },
  living: {
    key: 'living',
    label: '文章终端',
    rootName: 'article_terminal_root',
    position: [-0.28, 1.72, 2.62],
    target: [-0.28, 0.96, 0.3],
    marker: [-0.28, 1.4, 0.72],
    fov: 38,
  },
  bookshelf: {
    key: 'bookshelf',
    label: '书架',
    rootName: 'bookshelf_root',
    position: [0.82, 1.56, -2.05],
    target: [3.08, 1.36, -2.05],
    marker: [3.15, 2.22, -2.52],
    fov: 46,
  },
  server: {
    key: 'server',
    label: '服务器',
    rootName: 'server_rack_root',
    position: [-0.42, 1.48, 0.22],
    target: [-0.42, 1.02, -1.78],
    marker: [-0.42, 1.68, -2.04],
    fov: 44,
  },
  sleep: {
    key: 'sleep',
    label: '睡眠区',
    rootName: 'bed_root',
    position: [-0.55, 1.75, 2.65],
    target: [2.56, 0.72, 0.66],
    marker: [2.56, 1.05, 0.66],
    fov: 44,
  },
};

/**
 * 窄竖屏（aspect <= 0.46，如 390×844）下的目标机位：
 * - 保持全部相机位于房间边界内，避免露出切面地板外侧空白或被机柜遮挡；
 * - 适度放宽垂直 FOV 并后移机位，使三联屏、书架、机柜、文章终端与床铺在竖屏下完整入画。
 */
const PORTRAIT_CAMERA_OVERRIDES: Record<FocusKey, CameraPose> = {
  default: {
    position: [-1.85, 2.32, 3.45],
    target: [0.35, 0.98, -1.05],
    fov: 84,
  },
  desk: {
    position: [-2.16, 2.42, 1.48],
    target: [-2.16, 1.18, -2.38],
    fov: 74,
  },
  living: {
    position: [-0.28, 1.92, 3.25],
    target: [-0.28, 0.96, 0.3],
    fov: 62,
  },
  bookshelf: {
    position: [0.18, 1.56, -2.05],
    target: [3.08, 1.36, -2.05],
    fov: 84,
  },
  server: {
    position: [-0.42, 1.58, 1.15],
    target: [-0.42, 1.02, -1.78],
    fov: 64,
  },
  sleep: {
    position: [-1.35, 2.15, 3.35],
    target: [2.56, 0.72, 0.66],
    fov: 68,
  },
};

const LANDSCAPE_REF_ASPECT = 1.25;
const PORTRAIT_REF_ASPECT = 0.46;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function getPortraitBlendFactor(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 0;
  const aspect = width / height;
  if (aspect >= LANDSCAPE_REF_ASPECT) return 0;
  return clamp01((LANDSCAPE_REF_ASPECT - aspect) / (LANDSCAPE_REF_ASPECT - PORTRAIT_REF_ASPECT));
}

/**
 * 窄屏或竖屏视口下使用底部紧凑热点栏替代三维投影浮动按钮，
 * 避免竖屏水平视场收窄后工作区/睡眠区热点飞出屏幕或遮挡首屏标题文案。
 */
export function shouldUseCompactHotspotDock(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  return width < 768 || width / height < 1;
}

// Fit the actual cutaway, not just its centre. Keep separate screen space for the
// hero copy on wide screens and for the title / hotspot dock in portrait.
function exteriorOverview(width: number, height: number): CameraPose {
  const aspect = width > 0 && height > 0 ? width / height : 16 / 9;
  const wide = clamp01((aspect - .72) / .72);
  const left = lerp(-.94, -.24, wide), right = .94;
  const bottom = lerp(-.62, -.78, wide), top = lerp(.18, .79, wide);
  const midX = (left + right) / 2, midY = (bottom + top) / 2;
  const fov = 38;
  const ky = Math.tan(fov * Math.PI / 360), kx = ky * aspect;
  const az = -.57, elevation = .32;
  const outward: Vec3Tuple = [Math.sin(az) * Math.cos(elevation), Math.sin(elevation), Math.cos(az) * Math.cos(elevation)];
  const across: Vec3Tuple = [Math.cos(az), 0, -Math.sin(az)];
  const up: Vec3Tuple = [-Math.sin(az) * Math.sin(elevation), Math.cos(elevation), -Math.cos(az) * Math.sin(elevation)];
  const dot = (a: Vec3Tuple, b: Vec3Tuple) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const center: Vec3Tuple = [0, 1.9, 0];
  let distance = 1;
  for (const x of [-3.7, 3.7]) for (const z of [-3.7, 3.7]) for (const y of [-.19, 4.85]) {
    if (y > 0 && x < 0 && z > 0) continue;
    const p: Vec3Tuple = [x, y-center[1], z];
    const h = dot(p, across) / kx, v = dot(p, up) / ky, depth = dot(p, outward);
    distance = Math.max(distance, (h + right*depth)/(right-midX), (-h-left*depth)/(midX-left),
      (v+top*depth)/(top-midY), (-v-bottom*depth)/(midY-bottom));
  }
  const target = center.map((v,i) => v-distance*(midX*kx*across[i]+midY*ky*up[i])) as Vec3Tuple;
  return { target, position: target.map((v,i) => v+distance*outward[i]) as Vec3Tuple, fov };
}

export function resolveResponsiveCameraPose(
  preset: Pick<FocusPreset, 'key' | 'position' | 'target' | 'fov'>,
  width: number,
  height: number,
): CameraPose {
  if (preset.key === 'default') return exteriorOverview(width, height);
  const blend = getPortraitBlendFactor(width, height);
  if (blend <= 0) {
    return {
      position: preset.position,
      target: preset.target,
      fov: preset.fov,
    };
  }
  const portrait = PORTRAIT_CAMERA_OVERRIDES[preset.key];
  return {
    position: lerpVec3(preset.position, portrait.position, blend),
    target: lerpVec3(preset.target, portrait.target, blend),
    fov: lerp(preset.fov, portrait.fov, blend),
  };
}

export interface ProjectedViewportPoint {
  x: number;
  y: number;
  ndcX: number;
  ndcY: number;
  depth: number;
}

/**
 * 将三维世界坐标投影为视口像素坐标（与 Three.js PerspectiveCamera + lookAt 一致）。
 */
export function projectWorldToViewport(
  point: Vec3Tuple,
  pose: CameraPose,
  width: number,
  height: number,
): ProjectedViewportPoint {
  const fxRaw = pose.target[0] - pose.position[0];
  const fyRaw = pose.target[1] - pose.position[1];
  const fzRaw = pose.target[2] - pose.position[2];
  const fLen = Math.hypot(fxRaw, fyRaw, fzRaw) || 1;
  const fx = fxRaw / fLen;
  const fy = fyRaw / fLen;
  const fz = fzRaw / fLen;

  // Right = normalize(cross(Forward, WorldUp(0, 1, 0)))
  const rxRaw = -fz;
  const rzRaw = fx;
  const rLen = Math.hypot(rxRaw, rzRaw) || 1;
  const rx = rxRaw / rLen;
  const ry = 0;
  const rz = rzRaw / rLen;

  // Up = cross(Right, Forward)
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  const dx = point[0] - pose.position[0];
  const dy = point[1] - pose.position[1];
  const dz = point[2] - pose.position[2];

  const vx = dx * rx + dy * ry + dz * rz;
  const vy = dx * ux + dy * uy + dz * uz;
  const depth = dx * fx + dy * fy + dz * fz;

  const safeDepth = Math.max(depth, 0.0001);
  const tanHalfFov = Math.tan((pose.fov * Math.PI) / 360);
  const aspect = width / Math.max(height, 1);

  const ndcX = vx / (safeDepth * tanHalfFov * aspect);
  const ndcY = vy / (safeDepth * tanHalfFov);

  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (-ndcY * 0.5 + 0.5) * height,
    ndcX,
    ndcY,
    depth,
  };
}
