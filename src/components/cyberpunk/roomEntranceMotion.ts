import { ROOM } from './room/shared';

export type RoomStructure = 'floor' | 'walls';

/** 地板沿 +Z 从北沿铺展到南沿的裁剪面坐标。 */
export function roomFloorClipZ(extent: number) {
  return -ROOM.depth / 2 + ROOM.depth * extent;
}

/** 西北象限木地板沿 +Z 从北沿铺展到房间中线的裁剪面坐标。 */
export function roomNorthwestClipZ(extent: number) {
  return (-ROOM.depth / 2) * (1 - extent) || 0;
}

/** 墙体沿 +Y 从地面升至房顶的裁剪面坐标。 */
export function roomWallClipY(extent: number) {
  return ROOM.height * extent;
}

export function sampleRoomUnfold(part: RoomStructure, elapsed: number) {
  const duration = part === 'floor' ? 0.85 : 1.08;
  const t = Math.min(1, Math.max(0, elapsed / duration));
  const extent = t * t * (3 - 2 * t);
  return { extent, complete: t === 1 };
}

export const FURNITURE_STAGGER_STEP = 0.18;

/** 为陆续就绪或同时就绪的家具物件分配错位启动时刻，避免同时弹出。 */
export function reserveLaserStartTime(now: number, nextSlot: number, step = FURNITURE_STAGGER_STEP) {
  const startAt = Math.max(now, nextSlot);
  return { startAt, nextSlot: startAt + step };
}

export function sampleRoomLaser(elapsed: number, minY: number, maxY: number) {
  const duration = Math.min(1.45, 0.52 + (maxY - minY) * 0.21);
  const t = Math.min(1, Math.max(0, elapsed / duration));
  return {
    y: minY - 0.025 + (maxY - minY + 0.06) * t * (2 - t),
    opacity: Math.min(1, t * 12, (1 - t) * 5),
    complete: t === 1,
  };
}

const MOSS_DESCENT_END = 0.94;
const MOSS_SEAT_END = 1.23;
const MOSS_LOCK_END = 1.49;
const MOSS_POWER_END = 1.78;
const MOSS_START_OFFSET = 1.16;
const MOSS_SEAT_TRAVEL = 0.115;
export const MOSS_LATCH_TRAVEL = 0.09;

function phase(elapsed: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (elapsed - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** 导向下放、回提到安装面、合拢锁扣，最后给光学模块供电。 */
export function sampleMossHoist(elapsed: number) {
  const descend = phase(elapsed, 0, MOSS_DESCENT_END);
  const seat = phase(elapsed, MOSS_DESCENT_END, MOSS_SEAT_END);
  const lock = phase(elapsed, MOSS_SEAT_END, MOSS_LOCK_END);
  return {
    offset: (1 - descend) * MOSS_START_OFFSET - (descend - seat) * MOSS_SEAT_TRAVEL,
    latchGap: (1 - lock) * MOSS_LATCH_TRAVEL,
    power: phase(elapsed, MOSS_LOCK_END, MOSS_POWER_END),
    complete: elapsed >= MOSS_POWER_END,
  };
}
