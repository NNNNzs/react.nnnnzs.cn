import { ROOM, WINDOW } from './room/shared';
import { DEFAULT_FOCUS, ROOM_CAMERA_NEAR, projectWorldToViewport, resolveResponsiveCameraPose } from './roomCamera';
import type { CameraPose, Vec3Tuple } from './roomCamera';
import { roomFloorClipZ, roomWallClipY, type RoomStructure } from './roomEntranceMotion';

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

// 地板底层整体铺满全屋，西北象限木地板作为上层随 walls.glb 铺设。
const floor = trace([[left, 0, south], [right, 0, south], [right, 0, north], [left, 0, north], [left, 0, south]]);
const floorJoints: Edge[] = [
  ...[-2, -0.4, 1.2, 2.8].map((x): Edge => [[x, 0, north], [x, 0, south]]),
  ...[-5, -1, 3, 7].map((row): Edge => {
    const z = row * ROOM.depth / 18;
    return [[left, 0, z], [right, 0, z]];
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

function clipEdgeByMax(edge: Edge, axis: 1 | 2, limit: number): Edge | null {
  const [from, to] = edge;
  const a = from[axis];
  const b = to[axis];
  if (a > limit && b > limit) return null;
  if (a <= limit && b <= limit) return edge;
  const t = (limit - a) / (b - a);
  const cut: Vec3Tuple = [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
  return a > limit ? [cut, to] : [from, cut];
}

export function projectRoomBlueprint(width: number, height: number, extents: Partial<Record<RoomStructure, number>> = {}) {
  const pose = resolveResponsiveCameraPose(DEFAULT_FOCUS, width, height);
  const floorExtent = extents.floor ?? 1;
  const wallExtent = extents.walls ?? 1;
  function path(edges: readonly Edge[], clip?: (edge: Edge) => Edge | null) {
    return edges.flatMap((edge) => {
      const visible = clip ? clip(edge) : edge;
      if (!visible) return [];
      const points = projectBlueprintEdge(visible, pose, width, height);
      if (!points) return [];
      const [from, to] = points;
      return [`M${from.x.toFixed(1)} ${from.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`];
    }).join(' ');
  }
  const floorLimit = roomFloorClipZ(floorExtent);
  const wallLimit = roomWallClipY(wallExtent);
  const clipFloor = floorExtent < 1 ? (edge: Edge) => clipEdgeByMax(edge, 2, floorLimit) : undefined;
  const clipWalls = wallExtent < 1 ? (edge: Edge) => clipEdgeByMax(edge, 1, wallLimit) : undefined;
  return {
    floor: path(floor, clipFloor),
    joints: path(floorJoints, clipFloor),
    frame: path(frame, clipWalls),
  };
}
