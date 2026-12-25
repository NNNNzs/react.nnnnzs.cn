import { ROOM, WINDOW } from './room/shared';
import { DEFAULT_FOCUS, ROOM_CAMERA_NEAR, projectWorldToViewport, resolveResponsiveCameraPose } from './roomCamera';
import type { CameraPose, Vec3Tuple } from './roomCamera';
import { roomFloorOffset, type RoomStructure } from './roomEntranceMotion';

type Edge = readonly [Vec3Tuple, Vec3Tuple];

const left = -ROOM.width / 2;
const right = ROOM.width / 2;
const north = -ROOM.depth / 2;
const south = ROOM.depth / 2;
const windowLeft = WINDOW.centerX - WINDOW.width / 2;
const windowRight = WINDOW.centerX + WINDOW.width / 2;
const windowTop = WINDOW.bottomY + WINDOW.height;
const windowZ = north + 0.04;

function trace(points: Vec3Tuple[]): Edge[] {
  return points.slice(1).map((point, index) => [points[index], point]);
}

// floor.glb 的顶面留出西北象限，木地板随 walls.glb 到达。
const floor = trace([[left, 0, south], [right, 0, south], [right, 0, north], [0, 0, north],
  [0, 0, 0], [left, 0, 0], [left, 0, south]]);
const northwest = trace([[left, 0, 0], [left, 0, north], [0, 0, north]]);
const floorJoints: Edge[] = [
  ...[-2, -0.4, 1.2, 2.8].map((x): Edge => [[x, 0, x < 0 ? 0 : north], [x, 0, south]]),
  ...[-5, -1, 3, 7].map((row): Edge => {
    const z = row * ROOM.depth / 18;
    return [[z < 0 ? 0 : left, 0, z], [right, 0, z]];
  }),
];
const frame: Edge[] = [
  ...trace([[left, 0, north], [left, ROOM.height, north], [right, ROOM.height, north], [right, 0, north]]),
  [[right, ROOM.height, north], [right, ROOM.height, south]],
  ...trace([[windowLeft, WINDOW.bottomY, windowZ], [windowRight, WINDOW.bottomY, windowZ],
    [windowRight, windowTop, windowZ], [windowLeft, windowTop, windowZ], [windowLeft, WINDOW.bottomY, windowZ]]),
  ...Array.from({ length: WINDOW.panels - 1 }, (_, i): Edge => {
    const x = windowLeft + (i + 1) * WINDOW.width / WINDOW.panels;
    return [[x, WINDOW.bottomY, windowZ], [x, windowTop, windowZ]];
  }),
];

/** 相机在房间内，靠近观察者的轮廓先裁到相机近面再投影。 */
export function projectBlueprintEdge(edge: Edge, pose: CameraPose, width: number, height: number) {
  const [from, to] = edge;
  const a = projectWorldToViewport(from, pose, width, height);
  const b = projectWorldToViewport(to, pose, width, height);
  if (a.depth < ROOM_CAMERA_NEAR && b.depth < ROOM_CAMERA_NEAR) return null;
  if (a.depth >= ROOM_CAMERA_NEAR && b.depth >= ROOM_CAMERA_NEAR) return [a, b] as const;

  const t = (ROOM_CAMERA_NEAR - a.depth) / (b.depth - a.depth);
  const cut: Vec3Tuple = [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
  const endpoint = projectWorldToViewport(cut, pose, width, height);
  return a.depth < ROOM_CAMERA_NEAR ? [endpoint, b] as const : [a, endpoint] as const;
}

export function projectRoomBlueprint(width: number, height: number, extents: Partial<Record<RoomStructure, number>> = {}) {
  const pose = resolveResponsiveCameraPose(DEFAULT_FOCUS, width, height);
  const floorExtent = extents.floor ?? 1;
  const wallExtent = extents.walls ?? 1;
  function path(edges: readonly Edge[], transform: (point: Vec3Tuple) => Vec3Tuple) {
    return edges.flatMap(([a, b]) => {
      const points = projectBlueprintEdge([transform(a), transform(b)], pose, width, height);
      if (!points) return [];
      const [from, to] = points;
      return [`M${from.x.toFixed(1)} ${from.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`];
    }).join(' ');
  }
  const spreadFloor = ([x, y, z]: Vec3Tuple): Vec3Tuple => [x, y, z * floorExtent + roomFloorOffset(floorExtent)];
  return {
    floor: path(floor, spreadFloor),
    joints: path(floorJoints, spreadFloor),
    northwest: path(northwest, ([x, y, z]) => [x, y, z * wallExtent + roomFloorOffset(wallExtent)]),
    frame: path(frame, ([x, y, z]) => [x, y * wallExtent, z]),
  };
}
