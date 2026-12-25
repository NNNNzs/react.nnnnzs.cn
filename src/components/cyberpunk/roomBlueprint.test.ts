import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { projectBlueprintEdge, projectRoomBlueprint } from './roomBlueprint';
import { DEFAULT_FOCUS, ROOM_CAMERA_NEAR, resolveResponsiveCameraPose } from './roomCamera';
import type { CameraPose } from './roomCamera';
import { roomFloorClipZ, roomWallClipY } from './roomEntranceMotion';

test('桌面和竖屏蓝图沿实际首个 GLB 的北侧地板边对齐并按裁剪面截断', async () => {
  const bytes = new Uint8Array(readFileSync('public/models/room-pilot/v1/assembly/floor.glb'));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  const slab = scene.getObjectByName('floor_base');
  assert(slab);
  const bounds = new Box3().setFromObject(slab);

  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const pose = resolveResponsiveCameraPose(DEFAULT_FOCUS, width, height);
    const camera = new PerspectiveCamera(pose.fov, width / height, ROOM_CAMERA_NEAR, 200);
    camera.position.set(...pose.position);
    camera.lookAt(...pose.target);
    camera.updateMatrixWorld(true);
    const project = (x: number, y: number, z: number) => {
      const point = new Vector3(x, y, z).project(camera);
      return `${((point.x + 1) * width / 2).toFixed(1)} ${((1 - point.y) * height / 2).toFixed(1)}`;
    };

    const face = [project(bounds.max.x, bounds.max.y, bounds.min.z), project(bounds.min.x, bounds.max.y, bounds.min.z)];
    const outline = projectRoomBlueprint(width, height);
    assert(outline.floor.includes(`M${face[0]}L${face[1]}`));
    assert(outline.frame);

    // 地板展开到 48% 时，沿东侧地板边（x = max.x）应在 z = roomFloorClipZ(0.48) 处截断，而不是缩放整体。
    const extent = 0.48;
    const clipZ = roomFloorClipZ(extent);
    const clippedEastEdge = `M${project(bounds.max.x, bounds.max.y, clipZ)}L${project(bounds.max.x, bounds.max.y, bounds.min.z)}`;
    assert(projectRoomBlueprint(width, height, { floor: extent }).floor.includes(clippedEastEdge));

    // 墙体展开到 50% 时，北墙东侧竖边应在 y = roomWallClipY(0.5) 处截断。
    const wallExtent = 0.5;
    const clipY = roomWallClipY(wallExtent);
    const clippedWallEdge = `M${project(bounds.max.x, clipY, bounds.min.z)}L${project(bounds.max.x, 0, bounds.min.z)}`;
    assert(projectRoomBlueprint(width, height, { walls: wallExtent }).frame.includes(clippedWallEdge));
  }
});

test('背后的轮廓消失，穿过近面的线从截点向前投影', () => {
  const pose: CameraPose = { position: [0, 0, 0], target: [0, 0, -1], fov: 60 };
  assert.equal(projectBlueprintEdge([[0, 0, 1], [0, 0, 2]], pose, 1440, 900), null);
  const edge = projectBlueprintEdge([[0.1, 0, 1], [0.1, 0, -1]], pose, 1440, 900);
  assert(edge);
  assert(Math.abs(edge[0].depth - ROOM_CAMERA_NEAR) < 1e-9);
  assert.equal(edge[1].depth, 1);
  assert(edge.every(point => Number.isFinite(point.x) && point.y === 450));
});
