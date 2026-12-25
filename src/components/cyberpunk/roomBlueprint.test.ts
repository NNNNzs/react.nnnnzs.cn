import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { projectBlueprintEdge, projectRoomBlueprint } from './roomBlueprint';
import { DEFAULT_FOCUS, ROOM_CAMERA_NEAR, resolveResponsiveCameraPose } from './roomCamera';
import type { CameraPose } from './roomCamera';
import { roomFloorOffset } from './roomEntranceMotion';

test('桌面和竖屏蓝图沿实际首个 GLB 的北侧地板边对齐', async () => {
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
    const face = [bounds.max.x, 0].map(x => {
      const point = new Vector3(x, bounds.max.y, bounds.min.z).project(camera);
      return `${((point.x + 1) * width / 2).toFixed(1)} ${((1 - point.y) * height / 2).toFixed(1)}`;
    });
    const outline = projectRoomBlueprint(width, height);
    assert(outline.floor.includes(`M${face[0]}L${face[1]}`));
    assert(outline.northwest && outline.frame);

    const extent = 0.48;
    const southJoin = [[0, 0], [bounds.min.x, 0]].map(([x, z]) => {
      const p = new Vector3(x, bounds.max.y, z * extent + roomFloorOffset(extent)).project(camera);
      return `${((p.x + 1) * width / 2).toFixed(1)} ${((1 - p.y) * height / 2).toFixed(1)}`;
    });
    assert(projectRoomBlueprint(width, height, { floor: extent }).floor.includes(`M${southJoin[0]}L${southJoin[1]}`));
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
