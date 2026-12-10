import {
  resizeHandleDirection,
  resizeHandlePoint,
  resizeHandles,
  type NodeGeometry,
  type ResizeHandle,
} from '@w-sue/board-core';
import type { PointerEvent } from 'react';
import { FrameInteractionStroke } from './frame-interaction-stroke';
import { frameInteractiveColors, useFrameTheme } from './frame-theme';

type SelectionHandle = {
  key: string;
  cursor: string;
  down: (event: PointerEvent<SVGElement>) => void;
};

export const selectionHandlesByElement = new WeakMap<
  Element,
  SelectionHandle
>();

export function FrameSelectionHandles({
  id,
  geometry,
  scale,
  resize,
  rotate,
  inset = false,
  outline = true,
  baseWidth = 1.5,
  onStart,
}: {
  id: string;
  geometry: NodeGeometry;
  scale: number;
  resize: boolean;
  rotate: boolean;
  /** Keep Frame handles inside their outer container. */
  inset?: boolean;
  outline?: boolean;
  baseWidth?: number;
  onStart(
    event: PointerEvent<SVGElement>,
    mode: 'resize' | 'rotate',
    handle?: ResizeHandle,
  ): void;
}) {
  const colors = frameInteractiveColors(useFrameTheme());
  const factor = Math.max(0.02, scale);
  const size = 8 / factor,
    offset = 28 / factor,
    stemStart = 4 / factor;
  return (
    <g
      data-selection-handles={id}
      fill={colors.controlFill}
      stroke={colors.stroke}
      strokeWidth={1}
    >
      {outline && (
        <FrameInteractionStroke
          bounds={geometry}
          scale={scale}
          selected
          baseWidth={baseWidth}
        >
          {(paint) => (
            <rect
              {...paint}
              x={geometry.x}
              y={geometry.y}
              width={geometry.width}
              height={geometry.height}
            />
          )}
        </FrameInteractionStroke>
      )}
      {resize &&
        resizeHandles.map((handle) => {
          const point = resizeHandlePoint(geometry, handle);
          const direction = resizeHandleDirection(handle);
          if (inset) {
            point[0] -= (direction[0] * size) / 2;
            point[1] -= (direction[1] * size) / 2;
          } else if (!direction[0] || !direction[1]) {
            point[0] += direction[0] * size * 1.5;
            point[1] += direction[1] * size * 1.5;
          }
          const cursor = `${handle}-resize`;
          const down = (event: PointerEvent<SVGElement>) =>
            onStart(event, 'resize', handle);
          return (
            <rect
              key={handle}
              ref={(element) => {
                if (element)
                  selectionHandlesByElement.set(element, {
                    key: JSON.stringify([id, 'resize', handle]),
                    cursor,
                    down,
                  });
              }}
              data-resize-handle={handle}
              data-handle-cell={id}
              x={point[0] - size / 2}
              y={point[1] - size / 2}
              width={size}
              height={size}
              vectorEffect="non-scaling-stroke"
              style={{ cursor }}
              onPointerDown={down}
            />
          );
        })}
      {rotate && (
        <>
          <path
            d={`M${geometry.x + geometry.width / 2} ${geometry.y - stemStart} L${geometry.x + geometry.width / 2} ${geometry.y - offset}`}
            fill="none"
            pointerEvents="none"
            vectorEffect="non-scaling-stroke"
          />
          <circle
            ref={(element) => {
              if (element)
                selectionHandlesByElement.set(element, {
                  key: JSON.stringify([id, 'rotate']),
                  cursor: 'grab',
                  down: (event) => onStart(event, 'rotate'),
                });
            }}
            data-rotate-handle={id}
            cx={geometry.x + geometry.width / 2}
            cy={geometry.y - offset}
            r={size / 2}
            vectorEffect="non-scaling-stroke"
            style={{ cursor: 'grab' }}
            onPointerDown={(event) => onStart(event, 'rotate')}
          />
        </>
      )}
    </g>
  );
}
