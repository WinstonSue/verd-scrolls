import { ArrowUp } from 'lucide-react';
import {
  isNodeCell,
  resolveBoardTheme,
  readableThemeText,
  type CellRegistry,
  type NodeCell,
} from '@w-sue/board-core';
import {
  resolveFrameAppearance,
  type FrameRenderContext,
  type FrameRenderExtension,
} from '@w-sue/board-react';
import {
  layoutUmlCells,
  layoutUmlEdges,
  layoutUmlSequence,
  moveUmlEvent,
  sequenceEventLocations,
  umlClassHeaderHeight,
  umlClassMetrics,
  type UmlClassData,
  type UmlFragmentData,
  type UmlParticipantData,
} from '@w-sue/board-uml';
import { useEffect, useId, useRef } from 'react';
import {
  resolveUmlPartAppearance,
  umlThemeAppearance,
} from './theme-appearance';

function UmlShape(context: FrameRenderContext) {
  const { cell, geometry: b, store, frameId } = context;
  const clipScope = `uml-${useId().replace(/:/g, '')}`;
  if (!isNodeCell(cell) || !b) return null;
  const theme = context.theme ?? resolveBoardTheme();
  const appearanceContext = {
    cell,
    store,
    frameId,
    theme,
    background: context.resolvedAppearance?.background,
  };
  const visual =
    context.resolvedAppearance ??
    resolveFrameAppearance(
      appearanceContext,
      umlThemeAppearance(appearanceContext),
    );
  const stroke = theme.adaptive
      ? visual.strokeColor
      : (cell.appearance?.strokeColor ?? '#475569'),
    fill = theme.adaptive ? visual.fill : (cell.appearance?.fill ?? '#ffffff');
  const textColor = theme.adaptive
    ? (visual.textColor ??
      readableThemeText(
        fill === 'none' || fill === 'transparent'
          ? theme.background
          : (fill ?? theme.background),
        theme.text,
      ))
    : stroke;
  if (cell.kind === 'uml-class') {
    const title = theme.adaptive
      ? resolveUmlPartAppearance(appearanceContext, 'title')
      : visual;
    const data = cell.data as UmlClassData,
      headerHeight = umlClassHeaderHeight(data.classifier),
      metrics = umlClassMetrics({
        ...cell,
        geometry: b,
      } as NodeCell<UmlClassData>),
      divider = b.y + metrics.divider;
    const radius = 8;
    const rw = Math.max(0, b.width - 2 * radius);
    const rh = Math.max(0, b.height - 2 * radius);
    const borderPath = `M ${b.x + radius} ${b.y} h ${rw} a ${radius} ${radius} 0 0 1 ${radius} ${radius} v ${rh} a ${radius} ${radius} 0 0 1 ${-radius} ${radius} h ${-rw} a ${radius} ${radius} 0 0 1 ${-radius} ${-radius} v ${-rh} a ${radius} ${radius} 0 0 1 ${radius} ${-radius} Z`;
    return (
      <g data-uml-class>
        <rect
          data-uml-class-body
          data-frame-export-fill={visual.exportFill}
          x={b.x}
          y={b.y}
          width={b.width}
          height={b.height}
          rx={radius}
          ry={radius}
          fill={fill}
          stroke={stroke}
        />
        {theme.adaptive && (
          <>
            <defs>
              <clipPath id={`${clipScope}-class`}>
                <path d={borderPath} />
              </clipPath>
            </defs>
            <g
              clipPath={`url(#${clipScope}-class)`}
              data-frame-interaction-ignore
            >
              <rect
                data-uml-class-header
                data-frame-export-fill={title.exportFill}
                x={b.x}
                y={b.y}
                width={b.width}
                height={headerHeight}
                fill={title.fill}
                stroke="none"
              />
            </g>
          </>
        )}
        <path
          data-frame-interaction-ignore
          d={`M ${b.x} ${b.y + headerHeight} H ${b.x + b.width} M ${b.x} ${divider} H ${b.x + b.width}`}
          stroke={stroke}
        />
        {data.classifier !== 'class' && (
          <text
            x={b.x + b.width / 2}
            y={b.y + 17}
            fontSize={11}
            fontStyle="italic"
            letterSpacing="0.02em"
            textAnchor="middle"
            stroke="none"
            fill={theme.adaptive ? title.textColor : textColor}
          >{`«${data.classifier}»`}</text>
        )}
        {[...metrics.attributes, ...metrics.methods].map((row, i) => (
          <foreignObject
            key={i}
            x={b.x + 10}
            y={b.y + row.y}
            width={Math.max(1, b.width - 20)}
            height={row.height}
            stroke="none"
          >
            <div
              style={{
                fontSize: 13,
                lineHeight: '22px',
                color: textColor,
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}
            >
              {row.text}
            </div>
          </foreignObject>
        ))}
      </g>
    );
  }
  if (cell.kind === 'uml-participant') {
    const actor = (cell.data as UmlParticipantData).actorType === 'actor',
      cx = b.x + b.width / 2;
    const layout = layoutUmlSequence(store, frameId);
    const lifeline = theme.adaptive
      ? resolveUmlPartAppearance(appearanceContext, 'lifeline')
      : visual;
    const activation = resolveUmlPartAppearance(
      appearanceContext,
      'activation',
    );
    return (
      <g data-uml-lifeline>
        <line
          data-frame-interaction-ignore
          x1={cx}
          x2={cx}
          y1={b.y + (actor ? 84 : 52)}
          y2={b.y + b.height}
          stroke={theme.adaptive ? lifeline.strokeColor : stroke}
          strokeDasharray="6 5"
          strokeLinecap="round"
        />
        {actor ? (
          <g
            fill="none"
            stroke={stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx={cx} cy={b.y + 10} r={8} fill={fill} />
            <path
              d={`M ${cx} ${b.y + 18} v 18 m -20 -10 h 40 m -20 10 l -15 14 m 15 -14 l 15 14`}
            />
          </g>
        ) : (
          <rect
            x={b.x}
            y={b.y}
            width={b.width}
            height={52}
            rx={6}
            ry={6}
            fill={fill}
            stroke={stroke}
          />
        )}{' '}
        {layout.activations
          .filter((a) => a.participantId === cell.id)
          .map((a) => (
            <rect
              key={a.startId}
              data-frame-interaction-ignore
              data-uml-activation={a.startId}
              data-frame-export-fill={activation.exportFill}
              x={a.x}
              y={a.y}
              width={a.width}
              height={a.height}
              rx={3}
              ry={3}
              fill={activation.fill}
              stroke={theme.adaptive ? activation.strokeColor : stroke}
              onPointerDown={(e) => {
                e.stopPropagation();
                context.select();
              }}
            >
              <title>Activation</title>
            </rect>
          ))}
      </g>
    );
  }
  if (cell.kind === 'uml-fragment') {
    const data = cell.data as UmlFragmentData,
      layout = layoutUmlSequence(store, frameId);
    const label = theme.adaptive
      ? resolveUmlPartAppearance(appearanceContext, 'fragment-label')
      : visual;
    const fragmentFill = theme.adaptive
      ? fill
      : (cell.appearance?.fill ?? 'none');
    const tabWidth = Math.min(
      Math.max(68, data.operator.length * 9 + 34),
      Math.max(68, b.width - 16),
    );
    const bevel = 12;
    return (
      <g
        data-uml-fragment
        fill={fragmentFill}
        stroke={stroke}
        pointerEvents="visiblePainted"
      >
        <defs>
          <clipPath id={`${clipScope}-fragment`}>
            <rect
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              rx={6}
              ry={6}
            />
          </clipPath>
        </defs>
        <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={6} ry={6} />
        <g
          clipPath={`url(#${clipScope}-fragment)`}
          data-frame-interaction-ignore
        >
          <path
            data-uml-fragment-label
            data-uml-fragment-tab
            d={`M ${b.x} ${b.y + 28} h ${tabWidth - bevel} l ${bevel} -12 v -16${theme.adaptive ? ` h ${-tabWidth} Z` : ''}`}
            fill={theme.adaptive ? label.fill : undefined}
            stroke={theme.adaptive ? label.strokeColor : stroke}
          />
        </g>
        <text
          x={b.x + 10}
          y={b.y + 19}
          fill={theme.adaptive ? label.textColor : textColor}
          stroke="none"
          fontSize={13}
          fontWeight={600}
        >
          {data.operator}
        </text>
        {data.operands.map((operand, i) => {
          const row = layout.branches.get(operand.id);
          return (
            row && (
              <g key={operand.id}>
                {i > 0 && (
                  <line
                    data-frame-interaction-ignore
                    x1={b.x}
                    x2={b.x + b.width}
                    y1={row.y}
                    y2={row.y}
                    strokeDasharray="5 4"
                  />
                )}
                <text
                  x={b.x + 14}
                  y={row.y + 20}
                  fill={textColor}
                  stroke="none"
                  fontSize={13}
                >{`[${operand.guard}]`}</text>
              </g>
            )
          );
        })}
      </g>
    );
  }
  const fold = Math.min(14, b.width / 4, b.height / 4);
  return (
    <g strokeLinejoin="round">
      <path
        data-uml-note
        d={`M ${b.x} ${b.y} H ${b.x + b.width - fold} L ${b.x + b.width} ${b.y + fold} V ${b.y + b.height} H ${b.x} Z`}
        fill={theme.adaptive ? fill : (cell.appearance?.fill ?? theme.note)}
        stroke={stroke}
      />
      <path
        data-frame-interaction-ignore
        d={`M ${b.x + b.width - fold} ${b.y} V ${b.y + fold} H ${b.x + b.width}`}
        fill="none"
        stroke={stroke}
      />
    </g>
  );
}
function MessageDrag(context: FrameRenderContext) {
  const cleanup = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cleanup.current?.(), []);
  if (
    (!context.selected && !context.hovered) ||
    context.readonly ||
    context.pending
  )
    return null;
  const layout = layoutUmlSequence(context.store, context.frameId),
    edge = layout.edges.get(context.cell.id);
  if (!edge || !('points' in edge.route) || !edge.route.points?.length)
    return null;
  const points = edge.route.points,
    x = (points[0][0] + points.at(-1)![0]) / 2,
    y = points[0][1];
  return (
    <g
      data-uml-message-drag
      role="button"
      aria-label="Reorder message"
      style={{ cursor: 'ns-resize' }}
      onPointerDown={(event) => {
        event.stopPropagation();
        context.select();
        if (event.button !== 0) return;
        const start = event.clientY;
        const up = (e: PointerEvent) => {
          cleanup.current?.();
          if (Math.abs(e.clientY - start) < 3) return;
          const targetY = y + (e.clientY - start) / context.scale;
          const locations = sequenceEventLocations(
            context.store,
            context.frameId,
          ).filter((location) => location.cellId !== context.cell.id);
          const next = locations.find(
            (location) =>
              (layout.rows.get(location.cellId) ?? Infinity) > targetY,
          );
          const branch = [...layout.branches]
            .filter(([, b]) => targetY >= b.y && targetY <= b.y + b.height)
            .sort((a, b) => a[1].height - b[1].height)[0];
          const operandId = branch?.[0] ?? next?.operandId;
          const current = sequenceEventLocations(
            context.store,
            context.frameId,
          ).find((location) => location.cellId === context.cell.id);
          const at =
            next && next.operandId === operandId
              ? next.at -
                (current &&
                current.operandId === operandId &&
                current.at < next.at
                  ? 1
                  : 0)
              : undefined;
          void context.dispatch({
            id: crypto.randomUUID(),
            operations: moveUmlEvent(
              context.store,
              context.frameId,
              context.cell.id,
              operandId,
              at,
            ),
          });
        };
        const cancel = () => {
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', cancel);
        };
        cleanup.current?.();
        cleanup.current = cancel;
        window.addEventListener('pointerup', up, { once: true });
        window.addEventListener('pointercancel', cancel, { once: true });
      }}
    >
      <circle
        cx={x}
        cy={y}
        r={9 / context.scale}
        fill="var(--board-surface, #fff)"
        stroke="var(--board-primary, #6366f1)"
        strokeWidth={1.5 / Math.max(0.02, context.scale)}
      />
      <ArrowUp
        x={x - 7 / context.scale}
        y={y - 7 / context.scale}
        width={14 / context.scale}
        height={14 / context.scale}
        strokeWidth={1.75}
        color="var(--board-primary, #6366f1)"
        aria-hidden="true"
      />
    </g>
  );
}
export function createUmlFrameExtensions(
  registry: CellRegistry,
): FrameRenderExtension[] {
  if (!registry.plugins.some((plugin) => plugin.id === 'uml'))
    throw new Error(
      'Install createUmlPlugin() through createCellRegistry before creating render extensions',
    );
  return [
    { layout: layoutUmlCells, layoutEdges: layoutUmlEdges },
    ...['uml-class', 'uml-participant', 'uml-note', 'uml-fragment'].map(
      (kind) => ({
        kind,
        themeAppearance: umlThemeAppearance,
        presentation:
          kind === 'uml-class' || kind === 'uml-fragment'
            ? (context: FrameRenderContext) => {
                const theme = context.theme ?? resolveBoardTheme();
                const base =
                  kind === 'uml-class'
                    ? {
                        fontWeight: 600,
                        fontStyle:
                          'data' in context.cell &&
                          (context.cell.data as UmlClassData | undefined)
                            ?.classifier === 'abstract'
                            ? ('italic' as const)
                            : undefined,
                      }
                    : {};
                if (!theme.adaptive)
                  return Object.keys(base).length ? base : undefined;
                return {
                  ...base,
                  color: resolveUmlPartAppearance(
                    { ...context, theme },
                    kind === 'uml-fragment' ? 'fragment-label' : 'title',
                  ).textColor,
                };
              }
            : undefined,
        renderShape: (context: FrameRenderContext) => <UmlShape {...context} />,
        textBounds: ({ cell, geometry }: FrameRenderContext) => {
          const b = geometry ?? (cell as NodeCell).geometry;
          if (kind === 'uml-fragment')
            return { x: b.x, y: b.y, width: 0, height: 0 };
          if (kind === 'uml-class') {
            const isPlainClass =
              (cell as NodeCell<UmlClassData>).data!.classifier === 'class';
            return {
              x: b.x,
              y: b.y + (isPlainClass ? 4 : 20),
              width: b.width,
              height: isPlainClass ? 32 : 30,
            };
          }
          if (kind === 'uml-participant')
            return {
              x: b.x,
              y:
                b.y +
                ((cell as NodeCell<UmlParticipantData>).data!.actorType ===
                'actor'
                  ? 52
                  : 8),
              width: b.width,
              height:
                (cell as NodeCell<UmlParticipantData>).data!.actorType ===
                'actor'
                  ? 32
                  : 36,
            };
          if (kind === 'uml-note')
            return {
              x: b.x,
              y: b.y,
              width: Math.max(24, b.width - 16),
              height: b.height,
            };
          return b;
        },
      }),
    ),
    {
      kind: 'uml-relation',
      themeAppearance: umlThemeAppearance,
    },
    {
      kind: 'uml-message',
      themeAppearance: umlThemeAppearance,
      renderControls: (context) => <MessageDrag {...context} />,
    },
  ];
}
