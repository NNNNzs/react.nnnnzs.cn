export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface MossJointTargets {
  /** 顶部一级悬臂水平偏航角（rad，绕局部 Y 轴） */
  yawArm: number;
  /** 上悬臂前探倾角（rad，绕局部 X 轴，负值带动下方机械臂与机身向 +Z 观察者方向探出） */
  armLeanX: number;
  /** 顶部滑轨沿前向 +Z 的前后滑动偏移（局部米，正值前探） */
  railSlideZ: number;
  /** 二级竖杆水平偏航角（rad，绕局部 Y 轴） */
  columnYaw: number;
  /** 二级竖杆反向折展补偿倾角（rad，绕局部 X 轴，与上臂形成机械“伸脖子”折展） */
  columnCounterX: number;
  /** 竖杆沿波纹管轴向的伸缩偏移（局部米，负值下探、正值上收） */
  columnExtendY: number;
  /** 机身俯仰角（rad，绕局部 X 轴，已扣除臂与杆的前倾偏移以精准锁死观察者） */
  headPitch: number;
}

export interface MossJointState extends MossJointTargets {
  initialized: boolean;
}

export interface MossRedEyePulse {
  /** 模型自发光材质的 emissiveIntensity */
  emissiveIntensity: number;
  /** 镜头红眼近距点光源强度（严格收紧范围，不扩散染红墙面） */
  lightIntensity: number;
  /** 红眼锐利核心亮度倍率（0~1） */
  coreBrightness: number;
}

export const MOSS_MOUNT_CONFIG = {
  /** 直接倒挂在东北角天花板（Y=4.85）下方，进门即呈现高处俯视压迫感 */
  position: [2.68, 4.845, -2.72] as const,
  /** 绕 Y 轴 -45°，默认朝向西南房间中心与默认全景相机 */
  rotationY: -Math.PI / 4,
  /** 按房间尺度缩放：原模型高 1.41m -> 约 1.20m，垂挂至 Y≈3.65 */
  scale: 0.85,
  /** 局部坐标系下机身红眼大约高度（用于计算俯仰向量） */
  headLocalY: -0.96,
  /** 红眼在 MOSS_HeadPitchJoint 局部空间中的位置（Three.js Y-up，紧贴镜头深处） */
  eyeLocalOffset: [-0.186, 0.155, 0.168] as const,
  /** 关节机械限位（防止臂杆穿入东墙或北墙） */
  limits: {
    totalYawMin: -1.18,
    totalYawMax: 1.18,
    pitchMin: -0.36,
    pitchMax: 0.95,
    extendMin: -0.075,
    extendMax: 0.015,
    leanMax: 0.28,
    railSlideMax: 0.09,
  },
  /** 一级悬臂与二级竖杆的偏航分配比例 */
  yawSplit: {
    upperArm: 0.68,
    foreArm: 0.32,
  },
} as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * 将观察者在 MOSS_Root 局部坐标系下的位置，解算为机械臂 + 竖杆 + 机身多自由度目标值。
 * 包含：左右两级偏航 + 顶部滑轨前滑 + 上臂前探 + 竖杆折展伸缩（「伸脖子」效果）+ 机身俯仰补偿。
 */
export function solveMossJointTargets(
  localTarget: Vec3Like,
  idleTimeSec = 0,
  reducedMotion = false,
): MossJointTargets {
  const dx = localTarget.x;
  const dy = localTarget.y - MOSS_MOUNT_CONFIG.headLocalY;
  const dz = localTarget.z;
  const horizDist = Math.hypot(dx, dz);

  const rawYaw = horizDist > 1e-4 ? Math.atan2(dx, dz) : 0;
  const rawPitch = horizDist > 1e-4 ? -Math.atan2(dy, horizDist) : 0;

  // 待机巡检微动：包含轻微的“前探审视 -> 缓缓收回”呼吸节拍
  const idleYaw = reducedMotion ? 0 : Math.sin(idleTimeSec * 0.55) * 0.02;
  const idlePitch = reducedMotion ? 0 : Math.cos(idleTimeSec * 0.42) * 0.012;
  const idleNeck = reducedMotion ? 0 : 0.5 + 0.5 * Math.sin(idleTimeSec * 0.62 - 0.8);

  const { limits, yawSplit } = MOSS_MOUNT_CONFIG;
  const clampedYaw = clamp(rawYaw + idleYaw, limits.totalYawMin, limits.totalYawMax);
  const clampedPitch = clamp(rawPitch + idlePitch, limits.pitchMin, limits.pitchMax);

  // 「伸脖子」强度（0 ~ 1）：观察者越靠近、或处于低处被俯视时，探身越明显；并叠加缓慢审视伸缩
  const proximity = clamp((8.5 - horizDist) / 6.5, 0, 1);
  const lookDownFactor = clamp(clampedPitch / limits.pitchMax, 0, 1);
  const neckReach = clamp(
    0.18 + proximity * 0.46 + lookDownFactor * 0.22 + (reducedMotion ? 0 : (idleNeck - 0.5) * 0.28),
    0,
    1,
  );

  // 上臂绕 X 轴负向转动带动下方机身向 +Z 探出；竖杆反向折回 55% 保持机械臂折展姿态
  const leanForward = neckReach * limits.leanMax;
  const armLeanX = -leanForward;
  const columnCounterX = leanForward * 0.55;
  const railSlideZ = neckReach * limits.railSlideMax;

  // 竖杆沿波纹管轴向明显下探（安全留在 13cm 内插活塞柱行程内）
  const columnExtendY = clamp(
    0.01 - neckReach * 0.075,
    limits.extendMin,
    limits.extendMax,
  );

  // 机身俯仰角扣除上臂和竖杆的净倾角，确保红眼始终精准锁死观察者
  const netArmPitch = armLeanX + columnCounterX;
  const headPitch = clamp(clampedPitch - netArmPitch, limits.pitchMin, limits.pitchMax + 0.25);

  return {
    yawArm: clampedYaw * yawSplit.upperArm,
    armLeanX,
    railSlideZ,
    columnYaw: clampedYaw * yawSplit.foreArm,
    columnCounterX,
    columnExtendY,
    headPitch,
  };
}

/**
 * 计算 MOSS 红眼「深邃锐利智械」呼吸 + 定期扫描双闪脉冲：
 * - 核心保持高亮度猩红，但近距点光严格收敛，不扩散成大面积红雾；
 * - 慢节奏深呼吸（周期 ~4.2s）+ 每 7.6s 一次短促双闪脉冲；
 * - 减少动态效果模式下保持稳定锐利高亮。
 */
export function computeMossRedEyePulse(
  timeSec: number,
  variant: 'day' | 'night',
  reducedMotion: boolean,
): MossRedEyePulse {
  const isNight = variant === 'night';
  const baseEmissive = isNight ? 3.2 : 1.7;
  // 收紧点光强度，只微弱映亮镜头边缘，不把天花板和墙面染红
  const baseLight = isNight ? 0.52 : 0.22;

  if (reducedMotion) {
    return {
      emissiveIntensity: baseEmissive,
      lightIntensity: baseLight,
      coreBrightness: isNight ? 0.92 : 0.72,
    };
  }

  const breathRaw = 0.5 + 0.5 * Math.sin(timeSec * ((Math.PI * 2) / 4.2));
  const breath = Math.pow(breathRaw, 1.5);

  const cycle = ((timeSec % 7.6) + 7.6) % 7.6;
  let glitchBoost = 0;
  let glitchDip = 1;
  if (cycle > 6.55 && cycle < 6.7) {
    glitchBoost = 0.85;
  } else if (cycle >= 6.7 && cycle < 6.8) {
    glitchDip = 0.2;
  } else if (cycle >= 6.8 && cycle < 6.96) {
    glitchBoost = 1.1;
  }

  const envelope = clamp((0.35 + 0.7 * breath + glitchBoost) * glitchDip, 0.16, 2.05);

  return {
    emissiveIntensity: baseEmissive * envelope,
    lightIntensity: baseLight * Math.min(envelope, 1.6),
    coreBrightness: clamp((isNight ? 0.58 : 0.42) + 0.4 * Math.min(envelope, 1.6), 0.18, 1.0),
  };
}

/** 格式化 MOSS 监控 HUD 时间戳（固定东八区北京时间 YYYY-MM-DD HH:mm:ss） */
export function formatMossHudTimestamp(now: Date): string {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const cst = new Date(utcMs + 8 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = cst.getFullYear();
  const m = pad(cst.getMonth() + 1);
  const d = pad(cst.getDate());
  const hh = pad(cst.getHours());
  const mm = pad(cst.getMinutes());
  const ss = pad(cst.getSeconds());
  return `${y}-${m}-${d} ${hh}:${mm}:${ss} UTC+8`;
}

/** 帧率无关的指数阻尼插值 */
export function dampValue(current: number, target: number, lambda: number, deltaSec: number): number {
  const dt = Math.min(Math.max(deltaSec, 0), 0.1);
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

/**
 * 分级阻尼步进：机身俯仰最敏捷，二级竖杆次之，顶部大悬臂与滑轨带轻微机械惯性。
 */
export function stepMossJointState(
  state: MossJointState,
  target: MossJointTargets,
  deltaSec: number,
  snap = false,
): MossJointState {
  if (snap || !state.initialized) {
    return {
      ...target,
      initialized: true,
    };
  }
  return {
    yawArm: dampValue(state.yawArm, target.yawArm, 3.2, deltaSec),
    armLeanX: dampValue(state.armLeanX, target.armLeanX, 2.6, deltaSec),
    railSlideZ: dampValue(state.railSlideZ, target.railSlideZ, 2.8, deltaSec),
    columnYaw: dampValue(state.columnYaw, target.columnYaw, 4.6, deltaSec),
    columnCounterX: dampValue(state.columnCounterX, target.columnCounterX, 3.6, deltaSec),
    columnExtendY: dampValue(state.columnExtendY, target.columnExtendY, 3.4, deltaSec),
    headPitch: dampValue(state.headPitch, target.headPitch, 6.4, deltaSec),
    initialized: true,
  };
}
