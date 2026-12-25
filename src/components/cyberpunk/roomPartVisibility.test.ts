import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hideRoomPartTargets, stageRoomPart } from './roomPartVisibility';

function visibleObjects(scene: THREE.Group) {
  const names: string[] = [];
  scene.traverseVisible(object => {
    if (object.name) names.push(object.name);
  });
  return names;
}

test('已渲染场景插入新分片的同一时刻不会闪现，逐件显影不影响已搭建物件', () => {
  const scene = new THREE.Group();
  const floor = new THREE.Group();
  floor.name = 'floor';
  scene.add(floor);
  const part = new THREE.Group();
  const desk = new THREE.Group();
  desk.name = 'desk';
  const chair = new THREE.Group();
  chair.name = 'chair';
  const hidden = new THREE.Group();
  hidden.name = 'hidden';
  hidden.visible = false;
  part.add(desk, chair, hidden);

  // 同步观察分片进入活跃场景的时刻，模拟 React 尚未提交动画组件时的渲染。
  scene.addEventListener('childadded', () => {
    assert.deepEqual(visibleObjects(scene), ['floor']);
  });
  const gate = stageRoomPart(scene, part);
  assert.deepEqual(visibleObjects(scene), ['floor']);
  assert.equal(part.visible, true);
  assert.equal(desk.visible, true);

  const showDesk = hideRoomPartTargets([desk]);
  const showChair = hideRoomPartTargets([chair, hidden]);
  gate.open();
  assert.deepEqual(visibleObjects(scene), ['floor']);
  showDesk();
  assert.deepEqual(visibleObjects(scene), ['floor', 'desk']);
  showChair();
  assert.deepEqual(visibleObjects(scene), ['floor', 'desk', 'chair']);
  assert.equal(hidden.visible, false);
});

test('地板、墙体和家具整组回退可正常显影，取消时恢复原始状态但不闪现', () => {
  const scene = new THREE.Group();
  for (const name of ['floor', 'walls', 'fallback']) {
    const part = new THREE.Group();
    part.name = name;
    const gate = stageRoomPart(scene, part);
    const show = hideRoomPartTargets([part]);
    gate.open();
    assert(!visibleObjects(scene).includes(name));
    gate.close();
    show();
    assert(!visibleObjects(scene).includes(name));
    const showAgain = hideRoomPartTargets([part]);
    gate.open();
    assert(!visibleObjects(scene).includes(name));
    showAgain();
    assert(visibleObjects(scene).includes(name));
  }
});

test('减少动态效果直接打开暂存容器，不改变资源已有的隐藏状态', () => {
  const scene = new THREE.Group();
  const part = new THREE.Group();
  const visible = new THREE.Group();
  visible.name = 'visible';
  const hidden = new THREE.Group();
  hidden.name = 'hidden';
  hidden.visible = false;
  part.add(visible, hidden);
  const gate = stageRoomPart(scene, part);
  assert.deepEqual(visibleObjects(scene), []);
  gate.open();
  assert.deepEqual(visibleObjects(scene), ['visible']);
});
