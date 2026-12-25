'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Object3D } from 'three';
import { roomFloorOffset, sampleRoomUnfold, type RoomStructure } from './roomEntranceMotion';

type UnfoldState = {
  elapsed: number;
  started: boolean;
  apply: (extent: number) => void;
  show: () => void;
  restore: () => void;
};

export default function RoomStructureUnfold({ kind, part, envelope, canStart, reduced, onExtent, onSettled }: {
  kind: RoomStructure;
  part: Group;
  envelope?: RefObject<Group | null>;
  canStart: boolean;
  reduced: boolean;
  onExtent: (kind: RoomStructure, extent: number) => void;
  onSettled: (scene: Group) => void;
}) {
  const animation = useRef<UnfoldState | null>(null);
  useLayoutEffect(() => {
    if (reduced) {
      onSettled(part);
      return;
    }
    const roots = envelope?.current ? [part, envelope.current] : [part];
    const timber = kind === 'walls' ? part.getObjectByName('nw_floor') : undefined;
    const save = (object: Object3D) => ({
      object, position: object.position.clone(), scale: object.scale.clone(), visible: object.visible,
    });
    const original = roots.map(save);
    const plank = timber && save(timber);
    roots.forEach(root => { root.visible = false; });

    function apply(extent: number) {
      if (kind === 'floor') {
        part.scale.z = original[0].scale.z * extent;
        part.position.z = original[0].position.z + roomFloorOffset(extent);
      } else {
        for (const { object, scale } of original) object.scale.y = scale.y * extent;
        if (plank) {
          plank.object.scale.z = plank.scale.z * extent;
          plank.object.position.z = plank.position.z + roomFloorOffset(extent);
        }
      }
    }

    function show() {
      for (const { object, visible } of original) object.visible = visible;
    }

    function restore() {
      for (const { object, position, scale } of original) {
        object.position.copy(position);
        object.scale.copy(scale);
      }
      if (plank) {
        plank.object.position.copy(plank.position);
        plank.object.scale.copy(plank.scale);
      }
      show();
    }

    animation.current = { elapsed: 0, started: false, apply, show, restore };
    return () => { restore(); animation.current = null; };
  }, [envelope, kind, onSettled, part, reduced]);

  useFrame((_, delta) => {
    const current = animation.current;
    if (!current || (!current.started && !canStart)) return;
    current.elapsed += Math.min(delta, 0.065);
    const frame = sampleRoomUnfold(kind, current.elapsed);
    current.apply(frame.extent);
    if (!current.started) {
      current.started = true;
      current.show();
    }
    onExtent(kind, frame.extent);
    if (frame.complete) {
      current.restore();
      animation.current = null;
      onSettled(part);
    }
  });

  return null;
}
