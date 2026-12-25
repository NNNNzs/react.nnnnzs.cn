import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FURNITURE_STAGGER_STEP,
  MOSS_LATCH_TRAVEL,
  reserveLaserStartTime,
  roomFloorClipZ,
  roomNorthwestClipZ,
  roomWallClipY,
  sampleMossHoist,
  sampleRoomLaser,
  sampleRoomUnfold,
} from './roomEntranceMotion';
import { ROOM } from './room/shared';

test('地板与墙体按真实世界坐标裁剪面展开，不压缩比例', () => {
  for (const part of ['floor', 'walls'] as const) {
    const start = sampleRoomUnfold(part, 0);
    const middle = sampleRoomUnfold(part, 0.4);
    const end = sampleRoomUnfold(part, 2);
    assert.equal(start.extent, 0);
    assert(start.extent < middle.extent && middle.extent < 1);
    assert(!middle.complete);
    assert.deepEqual(end, { extent: 1, complete: true });
  }
  assert.equal(roomFloorClipZ(0), -ROOM.depth / 2);
  assert.equal(roomFloorClipZ(1), ROOM.depth / 2);
  assert.equal(roomNorthwestClipZ(0), -ROOM.depth / 2);
  assert.equal(roomNorthwestClipZ(1), 0);
  assert.equal(roomWallClipY(0), 0);
  assert.equal(roomWallClipY(1), ROOM.height);
});

test('同时就绪的家具物件按固定间隔错位启动，晚到物件直接从当前时间启动', () => {
  let nextSlot = 0;
  const first = reserveLaserStartTime(0, nextSlot);
  nextSlot = first.nextSlot;
  const second = reserveLaserStartTime(0, nextSlot);
  nextSlot = second.nextSlot;
  assert.equal(first.startAt, 0);
  assert.equal(second.startAt, FURNITURE_STAGGER_STEP);
  assert.equal(nextSlot, FURNITURE_STAGGER_STEP * 2);

  // 弱网下晚到物件在时钟已超过 nextSlot 时立即启动。
  const late = reserveLaserStartTime(2.5, nextSlot);
  assert.equal(late.startAt, 2.5);
  assert.equal(late.nextSlot, 2.5 + FURNITURE_STAGGER_STEP);
});

test('家具从分片下缘扫描，光束消退后越过完整几何', () => {
  for (const [minY, maxY] of [[-0.12, 0.01], [0, 4.85]]) {
    const start = sampleRoomLaser(0, minY, maxY);
    const first = sampleRoomLaser(0.19, minY, maxY);
    const second = sampleRoomLaser(0.4, minY, maxY);
    const end = sampleRoomLaser(2, minY, maxY);
    assert(start.y < minY && start.opacity === 0);
    assert(start.y < first.y && first.y < second.y);
    assert(first.opacity > 0 && !first.complete);
    assert(end.y > maxY && end.opacity === 0 && end.complete);
  }
});

test('MOSS 先下放、回提到安装面，再合拢锁扣并给红眼通电', () => {
  const start = sampleMossHoist(0);
  const bottom = sampleMossHoist(0.94);
  const seated = sampleMossHoist(1.23);
  const locked = sampleMossHoist(1.49);
  const poweringUp = sampleMossHoist(1.61);
  const finished = sampleMossHoist(1.78);
  assert(start.offset > 1 && start.latchGap === MOSS_LATCH_TRAVEL && start.power === 0);
  assert(bottom.offset < 0 && bottom.latchGap === MOSS_LATCH_TRAVEL && bottom.power === 0);
  assert.equal(seated.offset, 0);
  assert.equal(seated.latchGap, MOSS_LATCH_TRAVEL);
  assert.equal(locked.latchGap, 0);
  assert.equal(locked.power, 0);
  assert(poweringUp.power > 0 && poweringUp.power < 1 && !poweringUp.complete);
  assert.deepEqual(finished, { offset: 0, latchGap: 0, power: 1, complete: true });
  assert.deepEqual(sampleMossHoist(Infinity), finished);
});
