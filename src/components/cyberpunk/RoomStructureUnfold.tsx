'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { hideRoomPartTargets, type RoomPartVisibilityGate } from './roomPartVisibility';
import * as THREE from 'three';
import {
  roomFloorClipZ,
  roomNorthwestClipZ,
  roomWallClipY,
  sampleRoomUnfold,
  type RoomStructure,
} from './roomEntranceMotion';

type MaterialSnapshot = {
  planes: THREE.Plane[] | null;
  clipShadows: boolean;
};

type UnfoldState = {
  elapsed: number;
  started: boolean;
  updateMaterials: () => void;
  apply: (extent: number) => void;
  show: () => void;
  restore: () => void;
};

export default function RoomStructureUnfold({ kind, part, visibilityGate, envelope, canStart, reduced, onExtent, onSettled }: {
  kind: RoomStructure;
  part: THREE.Group;
  visibilityGate: RoomPartVisibilityGate;
  envelope?: RefObject<THREE.Group | null>;
  canStart: boolean;
  reduced: boolean;
  onExtent: (kind: RoomStructure, extent: number) => void;
  onSettled: (scene: THREE.Group) => void;
}) {
  const animation = useRef<UnfoldState | null>(null);
  useLayoutEffect(() => {
    if (reduced) {
      visibilityGate.open();
      onSettled(part);
      return;
    }

    const roots = envelope?.current ? [part, envelope.current] : [part];
    const timber = kind === 'walls' ? part.getObjectByName('nw_floor') : undefined;
    const show = hideRoomPartTargets(roots);

    const primaryPlane = kind === 'floor'
      ? new THREE.Plane(new THREE.Vector3(0, 0, -1), roomFloorClipZ(0))
      : new THREE.Plane(new THREE.Vector3(0, -1, 0), roomWallClipY(0));
    const northwestPlane = timber
      ? new THREE.Plane(new THREE.Vector3(0, 0, -1), roomNorthwestClipZ(0))
      : null;

    const prior = new Map<THREE.Material, MaterialSnapshot>();

    function attachPlane(material: THREE.Material, plane: THREE.Plane) {
      if (!material.colorWrite || prior.has(material)) return;
      prior.set(material, { planes: material.clippingPlanes, clipShadows: material.clipShadows });
      material.clippingPlanes = [...(material.clippingPlanes ?? []), plane];
      material.clipShadows = true;
      material.needsUpdate = true;
    }

    function applyToObject(object: THREE.Object3D, plane: THREE.Plane, skip?: THREE.Object3D) {
      if (object === skip) return;
      if (object instanceof THREE.Mesh) {
        if (Array.isArray(object.material)) {
          object.material.forEach(mat => attachPlane(mat, plane));
        } else {
          attachPlane(object.material, plane);
        }
      }
      for (const child of object.children) {
        applyToObject(child, plane, skip);
      }
    }

    function updateMaterials() {
      if (timber && northwestPlane) {
        applyToObject(timber, northwestPlane);
      }
      for (const root of roots) {
        applyToObject(root, primaryPlane, timber);
      }
    }

    function apply(extent: number) {
      if (kind === 'floor') {
        primaryPlane.constant = roomFloorClipZ(extent);
      } else {
        primaryPlane.constant = roomWallClipY(extent);
        if (northwestPlane) {
          northwestPlane.constant = roomNorthwestClipZ(extent);
        }
      }
    }

    function restore() {
      for (const [material, original] of prior) {
        material.clippingPlanes = original.planes;
        material.clipShadows = original.clipShadows;
        material.needsUpdate = true;
      }
      prior.clear();
      show();
    }

    updateMaterials();
    animation.current = { elapsed: 0, started: false, updateMaterials, apply, show, restore };
    visibilityGate.open();
    return () => {
      if (animation.current) visibilityGate.close();
      restore();
      animation.current = null;
    };
  }, [envelope, kind, onSettled, part, reduced, visibilityGate]);

  useFrame((_, delta) => {
    const current = animation.current;
    if (!current || (!current.started && !canStart)) return;
    current.updateMaterials();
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
