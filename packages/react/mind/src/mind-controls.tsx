import { Minus } from 'lucide-react';
import { isNodeCell } from '@w-sue/board-core';
import {
  mindChildIds,
  mindDescendantCount,
  mindGrowthSide,
} from '@w-sue/board-mind';
import type { FrameRenderContext } from '@w-sue/board-react';

export const renderMindControls = (context: FrameRenderContext) => {
  const { cell, geometry, store } = context;
  if (
    !isNodeCell(cell) ||
    !geometry ||
    context.readonly ||
    !['mind-root', 'mind-child'].includes(cell.kind)
  )
    return null;
  const children = mindChildIds(store, cell.id);
  const canonicalCollapsed = !!(
    cell.data as { collapsed?: boolean } | undefined
  )?.collapsed;
  const collapsed =
    canonicalCollapsed && !context.viewProjection.expandedCellIds.has(cell.id);
  if (!children.length || (!collapsed && !context.hovered && !context.selected))
    return null;
  const side = mindGrowthSide(store, cell.id);
  const factor = Math.max(0.02, context.scale);
  const pad = 20 / factor;
  const point =
    side === 'left'
      ? [geometry.x - pad, geometry.y + geometry.height / 2]
      : side === 'right'
        ? [geometry.x + geometry.width + pad, geometry.y + geometry.height / 2]
        : side === 'top'
          ? [geometry.x + geometry.width / 2, geometry.y - pad]
          : [
              geometry.x + geometry.width / 2,
              geometry.y + geometry.height + pad,
            ];
  const radius = 10 / factor;
  const descendantCount = collapsed ? mindDescendantCount(store, cell.id) : 0;
  const label = collapsed ? 'Expand child topics' : 'Collapse child topics';
  const toggle = () => {
    if (context.pending) return;
    const latest = store.cells[cell.id];
    if (!isNodeCell(latest)) return;
    context.select();
    const nextCollapsed = !collapsed;
    const latestCollapsed = !!(
      latest.data as { collapsed?: boolean } | undefined
    )?.collapsed;
    if (nextCollapsed === latestCollapsed) {
      context.clearRevealOverrides?.([cell.id]);
      return;
    }
    void context
      .dispatch({
        id: crypto.randomUUID(),
        operations: [
          {
            type: 'replace_cell',
            cell: {
              ...latest,
              data: { ...(latest.data as object), collapsed: nextCollapsed },
            },
          },
        ],
      })
      .then((result) => {
        if (result.status === 'accepted')
          context.clearRevealOverrides?.([cell.id]);
      });
  };
  return (
    <g data-mind-controls={cell.id}>
      <g
        data-mind-fold={cell.id}
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-expanded={!collapsed}
        aria-disabled={context.pending}
        style={{ cursor: 'pointer' }}
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.ownerSVGElement?.focus();
          toggle();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          toggle();
        }}
      >
        <title>{collapsed ? `${label} (${descendantCount})` : label}</title>
        <circle
          cx={point[0]}
          cy={point[1]}
          r={radius}
          fill={
            collapsed
              ? 'var(--board-primary, #4f46e5)'
              : 'var(--board-surface, #fff)'
          }
          stroke="var(--board-primary, #4f46e5)"
          strokeWidth={1.5 / factor}
        />
        {collapsed ? (
          <text
            x={point[0]}
            y={point[1]}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10 / factor}
            fontWeight={600}
            fill="var(--board-surface, #fff)"
            stroke="none"
            pointerEvents="none"
          >
            {descendantCount > 99 ? '99+' : descendantCount}
          </text>
        ) : (
          (() => {
            const size = 12 / factor;
            return (
              <Minus
                x={point[0] - size / 2}
                y={point[1] - size / 2}
                width={size}
                height={size}
                strokeWidth={2}
                color="var(--board-primary, #4f46e5)"
                aria-hidden="true"
              />
            );
          })()
        )}
      </g>
    </g>
  );
};
