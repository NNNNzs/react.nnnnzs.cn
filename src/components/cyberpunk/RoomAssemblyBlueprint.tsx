'use client';

import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { projectRoomBlueprint } from './roomBlueprint';
import type { RoomStructure } from './roomEntranceMotion';

export interface RoomAssemblyBlueprintHandle {
  setExtent: (part: RoomStructure, extent: number) => void;
}

/** 用场景的响应式机位投影房间轮廓，无需等待 WebGL 或模型。 */
export function RoomAssemblyBlueprint({ ref, loading = true, showFloor = true, showWalls = true }: {
  ref?: Ref<RoomAssemblyBlueprintHandle>;
  loading?: boolean;
  showFloor?: boolean;
  showWalls?: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const floorGuide = useRef<SVGGElement>(null);
  const wallGuide = useRef<SVGGElement>(null);
  const movingFloor = useRef<SVGPathElement>(null);
  const movingWalls = useRef<SVGPathElement>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const { width, height } = viewport;
  const geometry = useMemo(() => projectRoomBlueprint(width, height), [width, height]);

  useImperativeHandle(ref, () => ({
    setExtent(part, extent) {
      const active = projectRoomBlueprint(width, height, { [part]: extent });
      const fade = 1 - extent;
      if (part === 'floor') {
        floorGuide.current?.setAttribute('opacity', String(fade * 0.55));
        movingFloor.current?.setAttribute('d', active.floor);
        movingFloor.current?.setAttribute('opacity', String(fade * 0.8));
      } else {
        wallGuide.current?.setAttribute('opacity', String(fade * 0.43));
        movingWalls.current?.setAttribute('d', `${active.frame} ${active.northwest}`);
        movingWalls.current?.setAttribute('opacity', String(fade * 0.64));
      }
    },
  }), [width, height]);

  useLayoutEffect(() => {
    const element = layer.current;
    if (!element) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) setViewport({ width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={layer} data-room-blueprint data-room-startup={loading ? '' : undefined}
      role={loading ? 'status' : undefined} aria-label={loading ? '正在加载三维房间' : undefined}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden text-sky-700 dark:text-cyan-200">
      <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full" fill="none" stroke="currentColor" strokeLinejoin="round">
        {showFloor && <>
          <g ref={floorGuide} opacity=".68">
            <path data-blueprint-floor d={geometry.floor} strokeWidth="1.6" />
            <path d={geometry.joints} strokeWidth="1" opacity=".38" />
          </g>
          <path ref={movingFloor} data-blueprint-unfold="floor" strokeWidth="1.6" opacity="0" />
        </>}
        {showWalls && <>
          <g ref={wallGuide} opacity=".42">
            <path d={geometry.northwest} strokeWidth="1.15" strokeDasharray="5 6" />
            <path d={geometry.frame} strokeWidth="1.1" />
          </g>
          <path ref={movingWalls} data-blueprint-unfold="walls" strokeWidth="1.1" opacity="0" />
        </>}
      </svg>
    </div>
  );
}
