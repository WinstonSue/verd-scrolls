import {
  architectureLayerIds,
  layoutArchitectureCells,
  layoutArchitectureEdges,
  type ArchitectureLayerData,
} from '@w-sue/board-architecture';
import {
  isNodeCell,
  compositeThemeFill,
  resolveBoardTheme,
  translateCellSelection,
  type CellRegistry,
  type CellStore,
} from '@w-sue/board-core';
import {
  frameThemeAppearance,
  resolveFrameAppearance,
  type FrameRenderContext,
  type FrameRenderExtension,
  type FrameThemeAppearanceContext,
} from '@w-sue/board-react';
import { createElement } from 'react';

const seriesCache = new WeakMap<CellStore, Map<string, Map<string, number>>>();

const architectureSeries = (store: CellStore, frameId: string) => {
  let frames = seriesCache.get(store);
  if (!frames) seriesCache.set(store, (frames = new Map()));
  let indices = frames.get(frameId);
  if (!indices) {
    indices = new Map();
    architectureLayerIds(store, frameId).forEach((id, ordinal) => {
      indices!.set(id, ordinal);
      const layer = store.cells[id];
      if (!isNodeCell(layer)) return;
      const members = (layer.data as ArchitectureLayerData)?.memberIds ?? [];
      members.forEach((memberId) => indices!.set(memberId, ordinal));
    });
    frames.set(frameId, indices);
  }
  return indices;
};

const architectureThemeAppearance = (context: FrameThemeAppearanceContext) => {
  const { cell, store, frameId, theme } = context;
  if (cell.cellType === 'edge')
    return { fill: 'none', strokeColor: theme.stroke };
  const indices = architectureSeries(store, frameId);
  const ordinal = indices.get(cell.id);
  const family =
    `series-${((ordinal ?? 0) % 6) + 1}` as import('@w-sue/board-core').BoardStyleColor;
  let background: string | undefined;
  if (cell.kind === 'architecture-module') {
    const layer = architectureLayerIds(store, frameId)
      .map((id) => store.cells[id])
      .find(
        (candidate) =>
          isNodeCell(candidate) &&
          (candidate.data as ArchitectureLayerData)?.memberIds?.includes(
            cell.id,
          ),
      );
    if (layer) {
      const layerContext = { ...context, cell: layer };
      const visual = resolveFrameAppearance(
        layerContext,
        frameThemeAppearance(layerContext, family, 'container', 'opaque'),
      );
      background = compositeThemeFill(
        visual.fill ?? theme.canvas,
        theme.canvas,
      );
    }
  }
  return {
    ...frameThemeAppearance(
      context,
      family,
      cell.kind === 'architecture-layer' ? 'container' : 'node',
      'opaque',
      background,
    ),
    ...(cell.kind === 'architecture-module' ? { shadow: 'sm' as const } : {}),
  };
};

export const createArchitectureFrameExtensions = (
  registry: CellRegistry,
): FrameRenderExtension[] => {
  if (!registry.plugins.some((plugin) => plugin.id === 'architecture'))
    throw new Error(
      'Install createArchitecturePlugin() through createCellRegistry before creating render extensions',
    );
  return [
    {
      kind: 'architecture-layer',
      previewMove: ({ store, cell, frameId, preview }) => {
        if (!isNodeCell(cell)) return;
        const original = layoutArchitectureCells(store, frameId).get(cell.id)!;
        const ids = [
          cell.id,
          ...((cell.data as ArchitectureLayerData)?.memberIds ?? []),
        ];
        return {
          operations: translateCellSelection(
            store,
            [cell.id],
            [preview.x - original.x, preview.y - original.y],
            registry,
          ),
          ghost: { parentId: frameId, cellIds: ids },
        };
      },
      themeAppearance: architectureThemeAppearance,
      renderShape: (context: FrameRenderContext) => {
        const { cell, geometry } = context;
        if (!isNodeCell(cell) || !geometry) return undefined;
        const b = geometry;
        const theme = context.theme ?? resolveBoardTheme();
        const visual =
          context.resolvedAppearance ??
          resolveFrameAppearance(
            { cell, store: context.store, frameId: context.frameId, theme },
            architectureThemeAppearance({
              cell,
              store: context.store,
              frameId: context.frameId,
              theme,
            }),
          );
        const r = Math.min(12, b.width / 2, b.height / 2);
        const headerHeight = Math.min(36, Math.max(0, b.height - 2));
        const clipId = `arch-layer-${cell.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const hasCustomStrokeStyle =
          cell.appearance?.strokeStyle !== undefined &&
          cell.appearance.strokeStyle !== 'solid';
        const dashArray =
          cell.appearance?.strokeStyle === undefined && !hasCustomStrokeStyle
            ? '6 4'
            : undefined;
        const accentStroke = visual.strokeColor ?? theme.stroke;
        return createElement(
          'g',
          null,
          createElement('rect', {
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            rx: r,
            ry: r,
            strokeDasharray: dashArray,
            strokeWidth: cell.appearance?.strokeWidth ?? 1.25,
          }),
          headerHeight >= 24
            ? createElement(
                'defs',
                null,
                createElement(
                  'clipPath',
                  { id: clipId },
                  createElement('rect', {
                    x: b.x,
                    y: b.y,
                    width: b.width,
                    height: b.height,
                    rx: r,
                    ry: r,
                  }),
                ),
              )
            : null,
          headerHeight >= 24
            ? createElement(
                'g',
                {
                  clipPath: `url(#${clipId})`,
                  'data-frame-interaction-ignore': '',
                },
                createElement('rect', {
                  x: b.x,
                  y: b.y,
                  width: b.width,
                  height: headerHeight,
                  fill: accentStroke,
                  fillOpacity: theme.appearance === 'dark' ? 0.14 : 0.08,
                  stroke: 'none',
                }),
                createElement('line', {
                  x1: b.x,
                  y1: b.y + headerHeight,
                  x2: b.x + b.width,
                  y2: b.y + headerHeight,
                  stroke: accentStroke,
                  strokeOpacity: 0.22,
                  strokeWidth: 1,
                }),
              )
            : null,
        );
      },
      textBounds: ({ cell, geometry }) => {
        const node = isNodeCell(cell) ? cell : undefined;
        const bounds = geometry ?? node?.geometry;
        const fontSize = (node?.data as { fontSize?: number })?.fontSize ?? 16;
        // Keep the title at the start of the header, clear of the central
        // connection corridor used by single-module layers.
        // FrameCanvas reserves another 16px inside these bounds. Leave room
        // for that padding and proportional bold glyphs in short Latin titles.
        const titleWidth =
          36 +
          [...(node?.content?.label ?? '')].reduce(
            (width, char) =>
              width +
              (char.charCodeAt(0) > 255 ? fontSize * 1.05 : fontSize * 0.62),
            0,
          );
        return {
          x: (bounds?.x ?? 0) + 12,
          y: (bounds?.y ?? 0) + 2,
          width: Math.max(
            0,
            Math.min((bounds?.width ?? 0) - 24, Math.max(96, titleWidth)),
          ),
          height: 32,
        };
      },
    },
    ...['architecture-module', 'architecture-edge'].map((kind) => ({
      kind,
      themeAppearance: architectureThemeAppearance,
    })),
    {
      layoutEdges: layoutArchitectureEdges,
      layout: (store, frameId) =>
        new Map(
          [...layoutArchitectureCells(store, frameId)].filter(
            ([id]) => store.cells[id]?.kind === 'architecture-layer',
          ),
        ),
    },
  ];
};
