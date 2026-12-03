import {
  isNodeCell,
  resolveBoardTheme,
  type CellRegistry,
  type NodeCell,
} from '@sue/board-core';
import {
  frameThemeAppearance,
  resolveFrameAppearance,
  type FrameRenderContext,
  type FrameRenderExtension,
  type FrameThemeAppearanceContext,
} from '@sue/board-react';
import { createElement } from 'react';

const workflowNodeTone = (context: FrameThemeAppearanceContext) => ({
  ...frameThemeAppearance(
    context,
    context.cell.kind === 'workflow-start'
      ? 'series-2'
      : context.cell.kind === 'workflow-decision'
        ? 'series-3'
        : 'series-1',
    context.cell.kind === 'workflow-task' ? 'node' : 'emphasis',
  ),
  shadow: 'sm' as const,
});

const workflowThemeAppearance = (context: FrameThemeAppearanceContext) => {
  const { cell, theme } = context;
  if (cell.cellType !== 'edge') return workflowNodeTone(context);
  return { fill: 'none', strokeColor: theme.stroke };
};

const roundedDiamondPath = (
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const hw = width / 2;
  const hh = height / 2;
  const edgeLength = Math.hypot(hw, hh);
  const t = Math.min(0.14, 5 / Math.max(1, edgeLength));
  const dx = hw * t;
  const dy = hh * t;
  return [
    `M ${cx - dx} ${y + dy}`,
    `Q ${cx} ${y} ${cx + dx} ${y + dy}`,
    `L ${x + width - dx} ${cy - dy}`,
    `Q ${x + width} ${cy} ${x + width - dx} ${cy + dy}`,
    `L ${cx + dx} ${y + height - dy}`,
    `Q ${cx} ${y + height} ${cx - dx} ${y + height - dy}`,
    `L ${x + dx} ${cy + dy}`,
    `Q ${x} ${cy} ${x + dx} ${cy - dy}`,
    'Z',
  ].join(' ');
};

const renderWorkflowShape = (context: FrameRenderContext) => {
  const { cell, geometry } = context;
  if (!isNodeCell(cell) || !geometry) return undefined;
  const b = geometry;
  const theme = context.theme ?? resolveBoardTheme();
  const visual =
    context.resolvedAppearance ??
    resolveFrameAppearance(
      {
        cell,
        store: context.store,
        frameId: context.frameId,
        theme,
      },
      workflowNodeTone({
        cell,
        store: context.store,
        frameId: context.frameId,
        theme,
      }),
    );
  const clipId = `wf-shape-${cell.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  if (cell.kind === 'workflow-start') {
    const r = Math.min(b.width, b.height) / 2;
    const showGlyph = b.width >= 76 && b.height >= 28;
    const gx = b.x + Math.min(18, b.height * 0.36);
    const gy = b.y + b.height / 2;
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
      }),
      showGlyph
        ? createElement('path', {
            'data-frame-interaction-ignore': '',
            d: `M ${gx} ${gy - 4.5} L ${gx + 7.5} ${gy} L ${gx} ${gy + 4.5} Z`,
            fill: visual.strokeColor ?? visual.textColor ?? theme.text,
            fillOpacity: 0.78,
            stroke: 'none',
          })
        : null,
    );
  }

  if (cell.kind === 'workflow-task') {
    const r = Math.min(10, b.width / 2, b.height / 2);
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
      }),
      createElement(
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
      ),
      createElement(
        'g',
        {
          clipPath: `url(#${clipId})`,
          'data-frame-interaction-ignore': '',
        },
        createElement('rect', {
          x: b.x,
          y: b.y,
          width: 4,
          height: b.height,
          fill: visual.strokeColor ?? theme.stroke,
          fillOpacity: 0.85,
          stroke: 'none',
        }),
      ),
    );
  }

  if (cell.kind === 'workflow-decision') {
    return createElement('path', {
      d: roundedDiamondPath(b.x, b.y, b.width, b.height),
    });
  }

  return undefined;
};

export const createWorkflowFrameExtensions = (
  registry: CellRegistry,
): FrameRenderExtension[] => {
  if (!registry.plugins.some((plugin) => plugin.id === 'workflow'))
    throw new Error(
      'Install createWorkflowPlugin() through createCellRegistry before creating render extensions',
    );
  return [
    {
      kind: 'workflow-start',
      themeAppearance: workflowThemeAppearance,
      renderShape: renderWorkflowShape,
      textBounds: ({ cell, geometry }) => {
        const b = geometry ?? (cell as NodeCell).geometry;
        if (b.width < 76) return b;
        return {
          x: b.x + 14,
          y: b.y,
          width: Math.max(24, b.width - 18),
          height: b.height,
        };
      },
    },
    {
      kind: 'workflow-task',
      themeAppearance: workflowThemeAppearance,
      renderShape: renderWorkflowShape,
      textBounds: ({ cell, geometry }) => {
        const b = geometry ?? (cell as NodeCell).geometry;
        return {
          x: b.x + 4,
          y: b.y,
          width: Math.max(20, b.width - 4),
          height: b.height,
        };
      },
    },
    {
      kind: 'workflow-decision',
      themeAppearance: workflowThemeAppearance,
      renderShape: renderWorkflowShape,
    },
    {
      kind: 'workflow-edge',
      themeAppearance: workflowThemeAppearance,
    },
  ];
};
