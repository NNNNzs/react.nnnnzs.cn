import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MOSS_MOUNT_CONFIG,
  computeMossRedEyePulse,
  formatMossHudTimestamp,
  solveMossJointTargets,
  stepMossJointState,
  type MossJointState,
} from './mossTracker';

test('MOSS 倒挂于天花板东北角，靠近时产生明显伸脖子前探与下探伸缩', () => {
  assert.ok(MOSS_MOUNT_CONFIG.position[1] >= 4.8, 'MOSS 应紧贴天花板安装');
  const far = solveMossJointTargets({ x: 0, y: -2.5, z: 7.5 }, 0, true);
  const near = solveMossJointTargets({ x: 0, y: -2.5, z: 2.5 }, 0, true);

  assert.ok(near.armLeanX < far.armLeanX, '观察者靠近时上臂应更明显向前探出（负 X 倾角）');
  assert.ok(near.railSlideZ > far.railSlideZ, '观察者靠近时顶部滑轨应更靠前滑动');
  assert.ok(near.columnCounterX > 0, '二级竖杆应同步反向折展补偿');
  assert.ok(near.columnExtendY < far.columnExtendY, '观察者靠近时竖杆应更明显下探');
  assert.ok(near.headPitch > 0.45, '俯视下方观察者时应保持低头锁死视线');
});

test('MOSS 水平偏航按比例分配给悬臂与竖杆，并受墙角安全限位约束', () => {
  const left = solveMossJointTargets({ x: 2.0, y: -1.0, z: 4.0 }, 0, true);
  const totalYaw = left.yawArm + left.columnYaw;
  assert.ok(Math.abs(left.yawArm - totalYaw * MOSS_MOUNT_CONFIG.yawSplit.upperArm) < 1e-6);
  assert.ok(Math.abs(left.columnYaw - totalYaw * MOSS_MOUNT_CONFIG.yawSplit.foreArm) < 1e-6);

  const extreme = solveMossJointTargets({ x: 5.0, y: -8.0, z: -2.0 }, 0, true);
  assert.ok(extreme.yawArm + extreme.columnYaw <= MOSS_MOUNT_CONFIG.limits.totalYawMax + 1e-6);
  assert.ok(extreme.columnExtendY >= MOSS_MOUNT_CONFIG.limits.extendMin - 1e-6);
  assert.ok(extreme.railSlideZ <= MOSS_MOUNT_CONFIG.limits.railSlideMax + 1e-6);
});

test('分级阻尼插值首次直接对齐，后续平滑逼近目标且机身响应快于大悬臂', () => {
  const init: MossJointState = {
    yawArm: 0,
    armLeanX: 0,
    railSlideZ: 0,
    columnYaw: 0,
    columnCounterX: 0,
    columnExtendY: 0,
    headPitch: 0,
    initialized: false,
  };
  const start = stepMossJointState(
    init,
    { yawArm: 0, armLeanX: 0, railSlideZ: 0, columnYaw: 0, columnCounterX: 0, columnExtendY: 0, headPitch: 0 },
    0.016,
  );
  assert.equal(start.initialized, true);

  const target = {
    yawArm: 0.6,
    armLeanX: -0.2,
    railSlideZ: 0.06,
    columnYaw: 0.28,
    columnCounterX: 0.11,
    columnExtendY: -0.05,
    headPitch: 0.6,
  };
  const afterOneFrame = stepMossJointState(start, target, 0.05);
  assert.ok(afterOneFrame.headPitch / target.headPitch > afterOneFrame.yawArm / target.yawArm);
  assert.ok(afterOneFrame.armLeanX < 0);
  assert.ok(afterOneFrame.railSlideZ > 0);
});

test('红眼保持高亮度深邃闪烁且近距点光严格收敛不扩散', () => {
  const reducedA = computeMossRedEyePulse(1.0, 'night', true);
  const reducedB = computeMossRedEyePulse(6.9, 'night', true);
  assert.equal(reducedA.emissiveIntensity, reducedB.emissiveIntensity);

  const nightStable = computeMossRedEyePulse(1.0, 'night', true);
  const dayStable = computeMossRedEyePulse(1.0, 'day', true);
  assert.ok(nightStable.emissiveIntensity > dayStable.emissiveIntensity);
  assert.ok(nightStable.lightIntensity <= 0.8, '近距红光强度应收敛，避免把墙面染红');

  const trough = computeMossRedEyePulse(3.15, 'night', false);
  const dip = computeMossRedEyePulse(6.75, 'night', false);
  const spike = computeMossRedEyePulse(6.88, 'night', false);
  assert.ok(spike.emissiveIntensity > trough.emissiveIntensity * 1.6, '扫描双闪峰值应显著高于呼吸低谷');
  assert.ok(dip.lightIntensity < spike.lightIntensity * 0.4, '双闪之间应有短暂暗停');
});

test('监控 HUD 时间戳按东八区北京时间格式化', () => {
  const formatted = formatMossHudTimestamp(new Date('2026-12-25T02:50:03.000Z'));
  assert.equal(formatted, '2026-12-25 10:50:03 UTC+8');
});
