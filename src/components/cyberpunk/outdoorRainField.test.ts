import assert from 'node:assert/strict';
import test from 'node:test';
import { ROOM, WINDOW } from './room/shared';
import { seedOutdoorRain, writeOutdoorRain } from './outdoorRainField';
import { DEFAULT_FOCUS, resolveResponsiveCameraPose, projectWorldToViewport } from './roomCamera';

test('moving rain surrounds all four sides, but no streak crosses the floor or enters the room', () => {
  const seeds = seedOutdoorRain();
  const positions = new Float32Array(seeds.length / 5 * 6);
  for (const camera of [{x: 0, y: 2, z: 0}, {x: -32, y: 3, z: 28}, {x: 4, y: 12, z: 0}]) {
    for (const time of [0, 0.25, 13.9, 371]) {
      const heads = writeOutdoorRain(seeds, positions, time, camera);
      assert.ok(heads > 0 && heads <= positions.length / 3 && heads % 2 === 0);
      const sides = new Set<string>();
      for (let i = 0; i < heads * 3; i += 6) {
        const [x, y, z, tx, ty, tz] = positions.subarray(i, i + 6);
        assert.ok(y > 0 && ty > y);
        // For every entire segment, at least one AABB axis is strictly outside.
        assert.ok(y > ROOM.height || Math.max(x,tx) < -ROOM.width/2 ||
          Math.min(x,tx) > ROOM.width/2 || Math.max(z,tz) < -ROOM.depth/2 ||
          Math.min(z,tz) > ROOM.depth/2);
        if (x < camera.x - 5) sides.add('W'); if (x > camera.x + 5) sides.add('E');
        if (z < camera.z - 5) sides.add('N'); if (z > camera.z + 5) sides.add('S');
      }
      assert.equal(sides.size, 4);
    }
  }
});

test('rain falls in world space and stays aligned when the viewer moves', () => {
  const one = new Float32Array([5, -5, 3, 4, 0.2]);
  const out = new Float32Array(6);
  const camera = {x: 0, y: 2, z: 0};
  writeOutdoorRain(one,out,0,camera);
  const before = out.slice();
  writeOutdoorRain(one,out,0.25,{x: 1, y: 2, z: 1});
  assert.equal(out[0], before[0]); assert.equal(out[2], before[2]);
  assert.equal(out[1], before[1] - 1);
  assert.deepEqual(seedOutdoorRain(10), seedOutdoorRain(10));
});

test('original desktop and phone views have moving drops behind the model window, not on its plane', () => {
  const seeds = seedOutdoorRain();
  const out = new Float32Array(seeds.length / 5 * 6);
  for (const [w,h] of [[1440,900],[390,844]]) {
    const pose = resolveResponsiveCameraPose(DEFAULT_FOCUS,w,h);
    const [cx,cy,cz] = pose.position;
    for (const time of [0, 1]) {
      const n = writeOutdoorRain(seeds,out,time,{x:cx,y:cy,z:cz});
      const distances = new Set<number>();
      for (let i = 0; i < n * 3; i += 6) {
        const [x,y,z] = out.subarray(i,i+3);
        if (z >= -ROOM.depth/2 - 0.1) continue;
        const t = (-ROOM.depth/2 - cz) / (z - cz);
        const wx = cx + t*(x-cx), wy = cy + t*(y-cy);
        const { ndcX, ndcY, depth } = projectWorldToViewport([x,y,z],pose,w,h);
        if (Math.abs(wx-WINDOW.centerX) < WINDOW.width/2 && wy > WINDOW.bottomY &&
          wy < WINDOW.bottomY+WINDOW.height && depth > 0 && Math.abs(ndcX) < 1 && Math.abs(ndcY) < 1) {
          distances.add(Math.floor(-z));
        }
      }
      assert.ok(distances.size >= 3, `rain at multiple depths through ${w}×${h} window`);
    }
  }
});
