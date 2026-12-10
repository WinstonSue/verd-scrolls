import {
  isNodeCell,
  polylinePath,
  type NodeCell,
  type NodeGeometry,
  type Point,
} from '@w-sue/board-core';
import { drawCellShapePaths } from '@w-sue/board-draw';
import type {
  FrameRenderContext,
  FrameRenderExtension,
  ResolvedFrameCellAppearance,
} from '@w-sue/board-react';
import { memo, type ReactElement } from 'react';
import { FrameTable } from './frame-table';
import { FrameVectorLine } from './frame-vector-line';
import {
  drawThemeAppearance,
  drawThemeBackground,
  resolveDrawAppearance,
} from './frame-draw-theme';
// These leaves only use immutable content inputs. Reusing their elements also
// lets the camera selector skip JSX allocation and repeated props comparisons.
const freehandElements = new WeakMap<
  NodeCell,
  WeakMap<NodeGeometry, ReactElement>
>();
const roughElements = new WeakMap<
  NodeCell,
  WeakMap<
    NodeGeometry,
    Map<string, { normal?: ReactElement; selected?: ReactElement }>
  >
>();
const freehandElement = (cell: NodeCell, geometry: NodeGeometry) => {
  let geometries = freehandElements.get(cell);
  if (!geometries) {
    geometries = new WeakMap();
    freehandElements.set(cell, geometries);
  }
  let element = geometries.get(geometry);
  if (!element) {
    element = <FreehandPath cell={cell} geometry={geometry} />;
    geometries.set(geometry, element);
  }
  return element;
};
const roughElement = (
  cell: NodeCell,
  geometry: NodeGeometry,
  selected: boolean,
  visual: ResolvedFrameCellAppearance,
) => {
  let geometries = roughElements.get(cell);
  if (!geometries) {
    geometries = new WeakMap();
    roughElements.set(cell, geometries);
  }
  let variants = geometries.get(geometry);
  if (!variants) geometries.set(geometry, (variants = new Map()));
  const colors = JSON.stringify([visual.fill, visual.strokeColor]);
  let elements = variants.get(colors);
  if (!elements) variants.set(colors, (elements = {}));
  const key = selected ? 'selected' : 'normal';
  return (elements[key] ??= (
    <RoughShape
      cell={cell}
      geometry={geometry}
      selected={selected}
      fill={visual.fill}
      stroke={visual.strokeColor}
    />
  ));
};
const path: FrameRenderExtension = {
  render: ({ cell, geometry }) =>
    isNodeCell(cell) && geometry ? freehandElement(cell, geometry) : null,
};
const table: FrameRenderExtension = {
  render: (context) => <FrameTable {...context} />,
};
export const frameDrawExtensions: FrameRenderExtension[] = [
  { themeBackground: drawThemeBackground },
  {
    kind: 'card',
    themeAppearance: drawThemeAppearance,
    textBounds: ({ cell, geometry }) => geometry ?? (cell as NodeCell).geometry,
  },
  {
    kind: 'image',
    render: ({ cell, geometry }) =>
      isNodeCell(cell) && geometry ? (
        <g>
          <image
            href={(cell.data as { url: string })?.url}
            x={geometry.x}
            y={geometry.y}
            width={geometry.width}
            height={geometry.height}
          />
          <rect
            data-frame-node-outline
            x={geometry.x}
            y={geometry.y}
            width={geometry.width}
            height={geometry.height}
            fill="none"
            stroke="none"
            pointerEvents="none"
          />
        </g>
      ) : null,
  },
  {
    kind: 'geometry',
    themeAppearance: drawThemeAppearance,
    renderShapeCacheKey: ({
      cell,
      geometry,
      selected,
      theme,
      resolvedAppearance,
    }) => [
      theme,
      resolvedAppearance?.fill,
      resolvedAppearance?.strokeColor,
      cell,
      geometry,
      selected,
    ],
    renderShape: (context: FrameRenderContext) =>
      isNodeCell(context.cell) && context.geometry
        ? roughElement(
            context.cell,
            context.geometry,
            context.selected,
            resolveDrawAppearance(context),
          )
        : null,
  },
  { ...path, kind: 'freehand', themeAppearance: drawThemeAppearance },
  {
    kind: 'vector-line',
    themeAppearance: drawThemeAppearance,
    render: (context) => <FrameVectorLine {...context} />,
  },
  { ...table, kind: 'table', themeAppearance: drawThemeAppearance },
  { ...table, kind: 'swimlane', themeAppearance: drawThemeAppearance },
  { kind: 'arrow', themeAppearance: drawThemeAppearance },
];

const FreehandPath = memo(function FreehandPath({
  cell,
  geometry,
}: {
  cell: NodeCell;
  geometry: NodeGeometry;
}) {
  const points = (cell.data as { points?: Point[] })?.points ?? [];
  const sx = cell.geometry.width ? geometry.width / cell.geometry.width : 1,
    sy = cell.geometry.height ? geometry.height / cell.geometry.height : 1;
  return (
    <path
      data-frame-node-outline
      d={polylinePath(
        points.map(([x, y]) => [geometry.x + x * sx, geometry.y + y * sy]),
      )}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
});

/** Stable cells retain their generated Rough paths while only the camera moves. */
const RoughShape = memo(function RoughShape({
  cell,
  geometry,
  fill,
  stroke,
}: {
  cell: NodeCell;
  geometry: NodeGeometry;
  selected: boolean;
  fill?: string;
  stroke?: string;
}) {
  return (
    <g data-shape-renderer="rough">
      {drawCellShapePaths(
        { ...cell, appearance: { ...cell.appearance, fill } },
        geometry,
        stroke,
      ).map(({ divider, ...path }, index) => (
        <path
          key={index}
          {...path}
          data-frame-interaction-ignore={divider ? '' : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
});
