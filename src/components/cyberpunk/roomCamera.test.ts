import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_FOCUS,
  FOCUS_KEYS,
  FOCUS_PRESETS,
  getPortraitBlendFactor,
  projectWorldToViewport,
  resolveResponsiveCameraPose,
  shouldUseCompactHotspotDock,
} from './roomCamera';
import type { Vec3Tuple } from './roomCamera';

test('desktop landscape viewports preserve baseline camera poses and 3D hotspot projection inside screen', () => {
  for (const [width, height] of [
    [1680, 759],
    [1440, 900],
    [1280, 800],
    [1280, 720],
    [1024, 768],
  ] as const) {
    assert.equal(shouldUseCompactHotspotDock(width, height), false);
    assert.equal(getPortraitBlendFactor(width, height), 0);

    const overviewPose = resolveResponsiveCameraPose(DEFAULT_FOCUS, width, height);
    assert.deepEqual(overviewPose.position, DEFAULT_FOCUS.position);
    assert.deepEqual(overviewPose.target, DEFAULT_FOCUS.target);
    assert.equal(overviewPose.fov, DEFAULT_FOCUS.fov);

    for (const key of FOCUS_KEYS) {
      const preset = FOCUS_PRESETS[key];
      const projected = projectWorldToViewport(preset.marker, overviewPose, width, height);
      assert.ok(projected.depth > 0, `${key} should be in front of camera on ${width}x${height}`);
      assert.ok(
        projected.x >= 80 && projected.x <= width - 80,
        `${key} marker x=${projected.x} should stay comfortably inside ${width}px width`,
      );
      assert.ok(
        projected.y >= 80 && projected.y <= height - 80,
        `${key} marker y=${projected.y} should stay comfortably inside ${height}px height`,
      );
    }
  }
});

test('mobile and portrait viewports switch to compact hotspot dock and stay inside room bounds', () => {
  for (const [width, height] of [
    [390, 844],
    [375, 667],
    [430, 932],
    [768, 1024],
    [820, 1180],
  ] as const) {
    assert.equal(
      shouldUseCompactHotspotDock(width, height),
      true,
      `${width}x${height} should activate compact bottom hotspot dock`,
    );

    for (const preset of [DEFAULT_FOCUS, ...FOCUS_KEYS.map((key) => FOCUS_PRESETS[key])]) {
      const pose = resolveResponsiveCameraPose(preset, width, height);
      // Camera stays inside room architecture [-3.6..3.6, 0.35..4.85, -3.65..3.65]
      assert.ok(pose.position[0] > -3.5 && pose.position[0] < 3.5);
      assert.ok(pose.position[1] >= 0.35 && pose.position[1] < 4.5);
      assert.ok(pose.position[2] > -3.5 && pose.position[2] < 3.6);
      assert.ok(pose.fov >= preset.fov && pose.fov <= 86);
    }

    // Bookshelf camera must stay east of server_rack_root (maxX = -0.12) to avoid occlusion
    const bookshelfPose = resolveResponsiveCameraPose(FOCUS_PRESETS.bookshelf, width, height);
    assert.ok(bookshelfPose.position[0] > 0);
  }
});

test('mobile 390x844 workstation focus frames all three monitors horizontally', () => {
  const width = 390;
  const height = 844;
  const deskPose = resolveResponsiveCameraPose(FOCUS_PRESETS.desk, width, height);

  // Monitor group bounding corners from baseline.json: x in [-3.38, -0.94], y in [0.77, 1.55], z in [-2.45, -2.15]
  const monitorCorners: Vec3Tuple[] = [
    [-3.38, 0.77, -2.45],
    [-3.38, 1.55, -2.15],
    [-0.94, 0.77, -2.45],
    [-0.94, 1.55, -2.15],
  ];

    for (const corner of monitorCorners) {
    const projected = projectWorldToViewport(corner, deskPose, width, height);
    assert.ok(projected.depth > 0);
    assert.ok(
      projected.x >= 0 && projected.x <= width,
      `monitor corner ${corner.join(',')} projected x=${projected.x} should fit inside ${width}px`,
    );
    assert.ok(
      projected.y >= 120 && projected.y <= height - 160,
      `monitor corner ${corner.join(',')} projected y=${projected.y} should stay clear of top/bottom toolbars`,
    );
  }
});

test('1440x900 and 1280x720 default hero view keeps 3D hotspots clear of hero copy, terminal screen, and each other', () => {
  const pillHalfW = 54;
  const pillHalfH = 18;

  for (const [width, height, heroRight, heroBottom] of [
    [1440, 900, 520, 350],
    [1280, 720, 500, 285],
  ] as const) {
    const pose = resolveResponsiveCameraPose(DEFAULT_FOCUS, width, height);
    const placed: Array<{ key: string; left: number; right: number; top: number; bottom: number }> = [];

    const termTopLeft = projectWorldToViewport([-0.59, 1.41, 0.31], pose, width, height);
    const termBotRight = projectWorldToViewport([0.03, 0.71, 0.31], pose, width, height);

    for (const key of FOCUS_KEYS) {
      const p = projectWorldToViewport(FOCUS_PRESETS[key].marker, pose, width, height);
      const box = {
        key,
        left: p.x - pillHalfW,
        right: p.x + pillHalfW,
        top: p.y - pillHalfH,
        bottom: p.y + pillHalfH,
      };

      const overlapsHero = box.left < heroRight && box.top < heroBottom;
      assert.equal(
        overlapsHero,
        false,
        `${key} hotspot (${Math.round(p.x)},${Math.round(p.y)}) must not overlap left hero copy on ${width}x${height}`,
      );

      if (key === 'living') {
        const overlapsTerminal =
          box.right > termTopLeft.x &&
          box.left < termBotRight.x &&
          box.bottom > termTopLeft.y &&
          box.top < termBotRight.y;
        assert.equal(
          overlapsTerminal,
          false,
          `living hotspot must not occlude article_terminal_screen on ${width}x${height}`,
        );
      }

      for (const prev of placed) {
        const overlapsPrev =
          box.left < prev.right &&
          box.right > prev.left &&
          box.top < prev.bottom &&
          box.bottom > prev.top;
        assert.equal(
          overlapsPrev,
          false,
          `${key} and ${prev.key} hotspots must not overlap on ${width}x${height}`,
        );
      }
      placed.push(box);
    }
  }
});
