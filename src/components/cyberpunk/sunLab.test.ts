import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SUN_LAB_CONFIG,
  NANJING_LATITUDE,
  WINTER_SOLSTICE_DECLINATION,
  computeSolarState,
  computeWinterToEquinoxDeclination,
  formatSolarHour,
  getChinaSolarClock,
  shouldUseRealtimeSun,
} from './sunLab';

test('defaults to Nanjing 32N facing south with winter-to-equinox range', () => {
  assert.equal(DEFAULT_SUN_LAB_CONFIG.latitude, NANJING_LATITUDE);
  assert.equal(DEFAULT_SUN_LAB_CONFIG.windowFacingDeg, 180);

  const winterNoon = computeSolarState({
    ...DEFAULT_SUN_LAB_CONFIG,
    solarHour: 12,
    declination: WINTER_SOLSTICE_DECLINATION,
  });
  // 南京冬至正午高度角 = 90 - (32 + 23.44) = 34.56°
  assert.ok(Math.abs(winterNoon.altitudeDeg - 34.56) < 0.05);
  assert.equal(winterNoon.facingWindow, true);
  assert.ok(winterNoon.direction[2] < -0.5);

  const equinoxNoon = computeSolarState({
    ...DEFAULT_SUN_LAB_CONFIG,
    solarHour: 12,
    declination: 0,
  });
  // 南京春分正午高度角 = 90 - 32 = 58°
  assert.ok(Math.abs(equinoxNoon.altitudeDeg - 58) < 0.05);
  assert.equal(equinoxNoon.facingWindow, true);
});

test('clamps annual seasonal declination cycle strictly between winter solstice and equinox', () => {
  for (let day = 1; day <= 366; day += 1) {
    const decl = computeWinterToEquinoxDeclination(day);
    assert.ok(decl >= WINTER_SOLSTICE_DECLINATION - 1e-6 && decl <= 1e-6);
  }
  // 12月21日前后 (day 355) 接近冬至 -23.44°
  assert.ok(Math.abs(computeWinterToEquinoxDeclination(355) - WINTER_SOLSTICE_DECLINATION) < 0.1);
  // 6月21日前后 (day 172) 封顶于春分 0°，不进入夏至正赤纬
  assert.ok(Math.abs(computeWinterToEquinoxDeclination(172)) < 0.1);
});

test('computes UTC+8 solar clock regardless of host timezone', () => {
  // 2026-12-21T04:30:00Z === 北京时间 12:30
  const clock = getChinaSolarClock(new Date('2026-12-21T04:30:00Z'));
  assert.ok(Math.abs(clock.solarHour - 12.5) < 0.001);
  assert.ok(Math.abs(clock.declination - WINTER_SOLSTICE_DECLINATION) < 0.1);
  assert.equal(formatSolarHour(clock.solarHour), '12:30');
});

test('disables realtime sun in night mode or when sun is below horizon in day mode', () => {
  const daytimeSun = { ...DEFAULT_SUN_LAB_CONFIG, solarHour: 12, enabled: true };
  const afterSunset = { ...DEFAULT_SUN_LAB_CONFIG, solarHour: 20, enabled: true };
  const manualOff = { ...DEFAULT_SUN_LAB_CONFIG, solarHour: 12, enabled: false };

  assert.equal(shouldUseRealtimeSun('day', daytimeSun), true);
  assert.equal(shouldUseRealtimeSun('night', daytimeSun), false);
  assert.equal(shouldUseRealtimeSun('day', afterSunset), false);
  assert.equal(shouldUseRealtimeSun('day', manualOff), false);
});
