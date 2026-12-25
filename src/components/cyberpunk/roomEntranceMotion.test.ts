import assert from 'node:assert/strict';
import test from 'node:test';
import { MOSS_LATCH_TRAVEL, roomFloorOffset, sampleMossHoist, sampleRoomLaser, sampleRoomUnfold } from './roomEntranceMotion';
import { ROOM } from './room/shared';

test('地板铺展固定北沿，墙体从墙脚展开并还原完整尺度', () => {
  for (const part of ['floor', 'walls'] as const) {
    const start = sampleRoomUnfold(part, 0);
    const middle = sampleRoomUnfold(part, 0.4);
    const end = sampleRoomUnfold(part, 2);
    assert(0 < start.extent && start.extent < middle.extent && middle.extent < 1);
    assert(!middle.complete);
    assert.deepEqual(end, { extent: 1, complete: true });
    const north = -ROOM.depth / 2;
    for (const extent of [start.extent, middle.extent, end.extent]) {
      assert(Math.abs(north * extent + roomFloorOffset(extent) - north) < 1e-9);
    }
  }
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
