import * as THREE from 'three';

/** 网络分片可能在 React 提交前就进入持续渲染的场景，必须先在不可见容器中暂存。 */
export interface RoomPartVisibilityGate {
  open: () => void;
  close: () => void;
}

export function stageRoomPart(scene: THREE.Group, part: THREE.Group): RoomPartVisibilityGate {
  const gate = new THREE.Group();
  gate.visible = false;
  gate.add(part);
  scene.add(gate);
  return {
    open: () => { gate.visible = true; },
    close: () => { gate.visible = false; },
  };
}

/** 隐藏待显影目标，保留 GLB 自身的可见性（包括原本隐藏的物件）。 */
export function hideRoomPartTargets(objects: readonly THREE.Object3D[]): () => void {
  const visibility = objects.map(object => ({ object, visible: object.visible }));
  for (const { object } of visibility) object.visible = false;
  return () => {
    for (const { object, visible } of visibility) object.visible = visible;
  };
}
