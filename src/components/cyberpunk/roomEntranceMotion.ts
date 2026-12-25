import { ROOM } from './room/shared';

export type RoomStructure = 'floor' | 'walls';

/** 地板北沿的世界坐标在铺展期间不动。 */
export function roomFloorOffset(extent: number) {
  return -ROOM.depth / 2 * (1 - extent);
}

export function sampleRoomUnfold(part: RoomStructure, elapsed: number) {
  const duration = part === 'floor' ? 0.85 : 1.08;
  const t = Math.min(1, Math.max(0, elapsed / duration));
  const extent = Math.max(0.015, t * t * (3 - 2 * t));
  return { extent, complete: t === 1 };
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
