import { ROOM } from './room/shared';

const SPAN = 38;
const HEIGHT = 14;
const DRIFT_X = 0.022;
const DRIFT_Z = -0.009;
const SILL = 0.035;

// A repeatable 3-D field: wrapping moves only far-away drops, not the whole
// shower with the viewer. Five floats/drop: X, Z, initial height, speed, length.
export function seedOutdoorRain(count = 1280) {
  const seeds = new Float32Array(count * 5);
  let state = 31;
  const unit = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < seeds.length; i += 5) {
    seeds[i] = (unit() - 0.5) * SPAN;
    seeds[i + 1] = (unit() - 0.5) * SPAN;
    seeds[i + 2] = unit() * HEIGHT;
    seeds[i + 3] = 3.2 + unit() * 2.8;
    seeds[i + 4] = 0.09 + unit() * 0.15;
  }
  return seeds;
}

function wrap(value: number, min: number, length: number) {
  return value - Math.floor((value - min) / length) * length;
}

/** Fill only visible streaks. The whole segment, not just its centre, stays outside the room. */
export function writeOutdoorRain(
  seeds: Float32Array, positions: Float32Array, seconds: number,
  camera: { x: number; y: number; z: number },
) {
  const minY = Math.max(SILL, camera.y - 5);
  const halfX = ROOM.width / 2 + 0.10;
  const halfZ = ROOM.depth / 2 + 0.10;
  let offset = 0;
  for (let i = 0; i < seeds.length; i += 5) {
    const x = wrap(seeds[i], camera.x - SPAN / 2, SPAN);
    const z = wrap(seeds[i + 1], camera.z - SPAN / 2, SPAN);
    const y = wrap(seeds[i + 2] - seconds * seeds[i + 3], minY, HEIGHT);
    if (y <= ROOM.height + 0.05 && Math.abs(x) <= halfX && Math.abs(z) <= halfZ) continue;
    if ((x - camera.x) ** 2 + (z - camera.z) ** 2 < 0.20) continue;

    positions[offset++] = x;
    positions[offset++] = y;
    positions[offset++] = z;
    positions[offset++] = x + DRIFT_X;
    positions[offset++] = y + seeds[i + 4];
    positions[offset++] = z + DRIFT_Z;
  }
  return offset / 3;
}
