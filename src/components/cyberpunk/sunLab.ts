import type { HomepageSceneVariant } from './theme';

export const NANJING_LATITUDE = 32.0;
export const WINTER_SOLSTICE_DECLINATION = -23.44;
export const EQUINOX_DECLINATION = 0;
export const DEFAULT_WINDOW_FACING_DEG = 180;

export interface SunLabConfig {
  enabled: boolean;
  /** 真太阳时（东八区小时，0 ~ 24） */
  solarHour: number;
  /** 当地纬度（度，北纬为正；固定南京 32.0°N） */
  latitude: number;
  /** 太阳赤纬（度，限定在冬至 -23.44° 到春分 0° 之间） */
  declination: number;
  /** 窗户朝向方位角偏移（度，0=正北，90=正东，180=正南，270=正西） */
  windowFacingDeg: number;
  /** 实时太阳直射光基准强度 */
  sunIntensity: number;
  /** 烘焙环境底光保留比例（0 ~ 1） */
  bakedAmbientScale: number;
  /** 是否添加屋顶遮挡 */
  showRoof: boolean;
  /** 是否添加南墙遮挡 */
  showSouthWall: boolean;
}

export interface SolarState {
  altitudeDeg: number;
  azimuthDeg: number;
  /** 相对窗外法线的水平夹角（-180 ~ 180，0 表示正对窗户，绝对值 < 90 表示在窗外侧） */
  relativeAzimuthDeg: number;
  /** 太阳是否位于地平线上方 */
  aboveHorizon: boolean;
  /** 太阳光线是否处于窗外半球、可直接照向窗户 */
  facingWindow: boolean;
  /** Three.js 世界坐标系下从房间中心指向太阳的单位向量（+X 东, +Y 上, -Z 北） */
  direction: [number, number, number];
  /** 供 DirectionalLight 使用的光源位置 */
  position: [number, number, number];
  /** 随高度角变化的太阳光色（Hex） */
  sunColor: string;
  /** 考虑地平线衰减后的实时直射光强度 */
  effectiveIntensity: number;
}

export interface ChinaSolarClock {
  solarHour: number;
  dayOfYear: number;
  declination: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => clamp(c, 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

function resolveSunColor(altitudeDeg: number): string {
  if (altitudeDeg <= 0) return '#ff8b4a';
  if (altitudeDeg < 22) {
    const t = altitudeDeg / 22;
    return toHex(255, lerpChannel(150, 224, t), lerpChannel(82, 168, t));
  }
  const t = clamp((altitudeDeg - 22) / 40, 0, 1);
  return toHex(255, lerpChannel(224, 248, t), lerpChannel(168, 236, t));
}

/**
 * 将全年日期（1 ~ 366）平滑映射到「冬至 (-23.44°) -> 春分 (0°) -> 冬至 (-23.44°)」，
 * 避免夏至太阳高度角过高导致室内光斑过短。
 */
export function computeWinterToEquinoxDeclination(dayOfYear: number): number {
  const phase = (2 * Math.PI * (dayOfYear + 10)) / 365;
  const factor = (1 + Math.cos(phase)) / 2;
  return WINTER_SOLSTICE_DECLINATION * factor;
}

/** 按东八区（UTC+8，北京时间）计算当前太阳时与冬至-春分区间赤纬。 */
export function getChinaSolarClock(now: Date = new Date()): ChinaSolarClock {
  const utc8Ms = now.getTime() + 8 * 60 * 60 * 1000;
  const chinaDate = new Date(utc8Ms);
  const yearStartMs = Date.UTC(chinaDate.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((utc8Ms - yearStartMs) / 86_400_000) + 1;
  const solarHour = chinaDate.getUTCHours()
    + chinaDate.getUTCMinutes() / 60
    + chinaDate.getUTCSeconds() / 3600;

  return {
    solarHour,
    dayOfYear,
    declination: computeWinterToEquinoxDeclination(dayOfYear),
  };
}

export function createRealtimeSunConfig(
  enabled = true,
  now: Date = new Date(),
): SunLabConfig {
  const clock = getChinaSolarClock(now);
  return {
    enabled,
    solarHour: clock.solarHour,
    latitude: NANJING_LATITUDE,
    declination: clock.declination,
    windowFacingDeg: DEFAULT_WINDOW_FACING_DEG,
    sunIntensity: 4.5,
    bakedAmbientScale: 0.35,
    showRoof: true,
    showSouthWall: true,
  };
}

export const DEFAULT_SUN_LAB_CONFIG: SunLabConfig = {
  enabled: true,
  solarHour: 10.5,
  latitude: NANJING_LATITUDE,
  declination: WINTER_SOLSTICE_DECLINATION,
  windowFacingDeg: DEFAULT_WINDOW_FACING_DEG,
  sunIntensity: 4.5,
  bakedAmbientScale: 0.35,
  showRoof: true,
  showSouthWall: true,
};

export function formatSolarHour(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const wholeHours = Math.floor(normalized);
  const minutes = Math.round((normalized - wholeHours) * 60);
  const adjustedHours = (wholeHours + (minutes === 60 ? 1 : 0)) % 24;
  const adjustedMinutes = minutes === 60 ? 0 : minutes;
  return `${String(adjustedHours).padStart(2, '0')}:${String(adjustedMinutes).padStart(2, '0')}`;
}

export function computeSolarState(config: SunLabConfig, distance = 14): SolarState {
  const phi = (config.latitude * Math.PI) / 180;
  const delta = (config.declination * Math.PI) / 180;
  const hourAngle = ((config.solarHour - 12) * 15 * Math.PI) / 180;

  const sinAlt = clamp(
    Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(hourAngle),
    -1,
    1,
  );
  const altRad = Math.asin(sinAlt);
  const altitudeDeg = (altRad * 180) / Math.PI;

  // 方位角：正北=0°，正东=90°，正南=180°，正西=270°
  const yNorth = Math.sin(delta) * Math.cos(phi) - Math.cos(delta) * Math.sin(phi) * Math.cos(hourAngle);
  const xEast = -Math.cos(delta) * Math.sin(hourAngle);
  const azRad = Math.atan2(xEast, yNorth);
  const azimuthDeg = (((azRad * 180) / Math.PI) + 360) % 360;

  // 相对窗户法线的水平角：把房间逻辑朝向旋到“窗户位于 -Z（场景正北）”
  const relDegRaw = ((azimuthDeg - config.windowFacingDeg + 540) % 360) - 180;
  const relRad = (relDegRaw * Math.PI) / 180;

  // Three.js 场景坐标：+X = 东，+Y = 上，-Z = 北（窗户所在墙）
  const cosAlt = Math.cos(altRad);
  const dx = cosAlt * Math.sin(relRad);
  const dy = Math.sin(altRad);
  const dz = -cosAlt * Math.cos(relRad);

  const aboveHorizon = altitudeDeg > 0.2;
  const facingWindow = aboveHorizon && Math.abs(relDegRaw) < 89.5;
  const horizonFade = aboveHorizon ? clamp(altitudeDeg / 8, 0, 1) : 0;

  return {
    altitudeDeg,
    azimuthDeg,
    relativeAzimuthDeg: relDegRaw,
    aboveHorizon,
    facingWindow,
    direction: [dx, dy, dz],
    position: [dx * distance, dy * distance, dz * distance],
    sunColor: resolveSunColor(altitudeDeg),
    effectiveIntensity: config.sunIntensity * horizonFade,
  };
}

/**
 * 判断当前是否真正启用实时太阳光渲染：
 * - 夜间模式永远关闭太阳光
 * - 日间模式若太阳已落至地平线下，自动回退为静态烘焙日间光（避免室内漆黑）
 */
export function shouldUseRealtimeSun(
  variant: HomepageSceneVariant,
  config?: SunLabConfig,
): boolean {
  if (variant !== 'day' || !config?.enabled) return false;
  return computeSolarState(config).aboveHorizon;
}
