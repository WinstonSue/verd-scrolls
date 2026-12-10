import {
  ArrowDownUp,
  ChevronDown,
  Rows3,
  Columns3,
  Plus,
  Trash2,
} from 'lucide-react';
import { createBlockText } from '@w-sue/board-common';
import {
  resolveBoardTheme,
  resolveThemeColor,
  readableThemeText,
  isNodeCell,
  roundNodeDimensions,
  type NodeCell,
} from '@w-sue/board-core';
import {
  entriesInRange,
  entryAt,
  insertTableTrack,
  mergeTableRange,
  removeTableTrack,
  resizeTableTrack,
  setSwimlaneCount,
  setSwimlaneHeader,
  splitTableEntry,
  tableGrid,
  tableOperations,
  tableResizeSegments,
  tableSelectionRange,
  transposeSwimlane,
  updateTableEntries,
  updateTableText,
  type TableCellData,
  type TableTrack,
} from '@w-sue/board-draw';
import {
  frameInteractiveColors,
  useFrameI18n,
  FrameRichText,
  FrameTextEditor,
  resolveFrameAppearance,
  type FrameRenderContext,
} from '@w-sue/board-react';
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import {
  drawThemeAppearance,
  resolveTableEntryAppearance,
} from './frame-draw-theme';
const allocate = () => crypto.randomUUID();
type FrameTableProps = Pick<
  FrameRenderContext,
  | 'theme'
  | 'resolvedAppearance'
  | 'store'
  | 'frameId'
  | 'cell'
  | 'geometry'
  | 'selected'
  | 'readonly'
  | 'pending'
  | 'dispatch'
  | 'commitEditing'
  | 'preview'
  | 'select'
  | 'history'
>;
export function FrameTable(context: FrameRenderContext) {
  return (
    <FrameTableBody
      theme={context.theme}
      resolvedAppearance={context.resolvedAppearance}
      store={context.store}
      frameId={context.frameId}
      cell={context.cell}
      geometry={context.geometry}
      selected={context.selected}
      readonly={context.readonly}
      pending={context.pending}
      dispatch={context.dispatch}
      commitEditing={context.commitEditing}
      preview={context.preview || context.viewProjection?.purpose === 'preview'}
      select={context.select}
      history={context.history}
    />
  );
}
const FrameTableBody = memo(function FrameTableBody(context: FrameTableProps) {
  const { cell, geometry, selected, readonly, pending, dispatch } = context;
  const { language } = useFrameI18n();
  const theme = context.theme ?? resolveBoardTheme();
  const themeContext = {
    cell,
    store: context.store,
    frameId: context.frameId,
    theme,
  };
  const visual =
    context.resolvedAppearance ??
    resolveFrameAppearance(themeContext, drawThemeAppearance(themeContext));
  const [anchor, setAnchor] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [preview, setPreview] = useState<NodeCell<TableCellData>>();
  const selecting = useRef(false);
  useEffect(() => {
    if (context.preview) return;
    const end = () => {
      selecting.current = false;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [context.preview]);
  const root = useRef<SVGGElement>(null);
  const resize = useRef<
    | {
        axis: TableTrack;
        index: number;
        start: number;
        size: number;
        cell: NodeCell<TableCellData>;
        matrix: DOMMatrix;
        sx: number;
        sy: number;
      }
    | undefined
  >(undefined);
  const live = useRef(context);
  live.current = context;
  const bounds = useMemo(
    () =>
      isNodeCell(cell) && geometry
        ? preview
          ? {
              ...geometry,
              width:
                (geometry.width * preview.geometry.width) / cell.geometry.width,
              height:
                (geometry.height * preview.geometry.height) /
                cell.geometry.height,
            }
          : geometry
        : undefined,
    [cell, geometry, preview],
  );
  const stableGrid = useMemo(
    () =>
      isNodeCell(cell) && bounds
        ? tableGrid((preview ?? cell) as NodeCell<TableCellData>, bounds)
        : undefined,
    [cell, bounds, preview],
  );
  if (!isNodeCell(cell) || !geometry || !bounds || !stableGrid) return null;
  const table = (preview ?? cell) as NodeCell<TableCellData>,
    data = table.data;
  if (!data?.rows?.length || !data.columns.length || !data.cells.length)
    return null;
  const grid = stableGrid;
  const active =
    data.cells.find((entry) => entry.id === focus) ?? data.cells[0];
  const range = tableSelectionRange(
    data,
    anchor ?? active.id,
    focus ?? active.id,
  );
  const ids = entriesInRange(data, range).map((entry) => entry.id);
  const writable = !readonly && !pending && !cell.locked;
  const activeFill = theme.adaptive
    ? resolveTableEntryAppearance({ ...themeContext, cell: table }, active).fill
    : resolveThemeColor(
        active.fill,
        active.fillSource,
        visual.fill ?? '#fff',
        theme,
      );
  const authored = (next: NodeCell<TableCellData> | undefined) => {
    if (
      !next ||
      !isNodeCell(cell) ||
      (next.geometry.width === cell.geometry.width &&
        next.geometry.height === cell.geometry.height)
    )
      return next;
    return { ...next, geometry: roundNodeDimensions(next.geometry) };
  };
  const commit = (next: NodeCell<TableCellData> | undefined) => {
    if (writable)
      void dispatch({
        id: allocate(),
        operations: tableOperations(authored(next), cell.id),
      });
  };
  const choose = (id: string, extend = false) => {
    if (context.preview) return;
    context.select();
    if (!extend || !anchor) setAnchor(id);
    setFocus(id);
    root.current?.focus();
  };
  const beginResize = (
    event: PointerEvent<SVGLineElement>,
    axis: TableTrack,
    index: number,
  ) => {
    if (!writable) return;
    const matrix = root.current?.getScreenCTM()?.inverse();
    if (!matrix) return;
    event.stopPropagation();
    event.preventDefault();
    context.select();
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix,
    );
    resize.current = {
      axis,
      index,
      start: axis === 'row' ? point.y : point.x,
      size: (axis === 'row' ? grid.rows : grid.columns)[index],
      cell: cell as NodeCell<TableCellData>,
      matrix,
      sx: geometry.width / cell.geometry.width,
      sy: geometry.height / cell.geometry.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const copy = (event: React.ClipboardEvent<SVGGElement>) => {
    if (editing) return;
    event.stopPropagation();
    event.preventDefault();
    const text = Array.from({ length: range.bottom - range.top + 1 }, (_, y) =>
      Array.from({ length: range.right - range.left + 1 }, (_, x) => {
        const entry = entryAt(data, y + range.top, x + range.left);
        return entry?.rowId === data.rows[y + range.top].id &&
          entry.columnId === data.columns[x + range.left].id
          ? (entry.text?.plainText ?? '')
          : '';
      }).join('\t'),
    ).join('\n');
    event.clipboardData.setData('text/plain', text);
  };
  return (
    <g
      ref={root}
      role="grid"
      aria-label={cell.kind === 'swimlane' ? 'Swimlane' : 'Table'}
      tabIndex={context.preview ? undefined : 0}
      data-table-id={cell.id}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerUp={() => {
        selecting.current = false;
      }}
      onPointerCancel={() => {
        selecting.current = false;
        resize.current = undefined;
        setPreview(undefined);
      }}
      onKeyDown={(event) => {
        if (editing) return;
        const key = event.key;
        if (
          (event.ctrlKey || event.metaKey) &&
          ['c', 'v', 'x'].includes(key.toLowerCase())
        ) {
          event.stopPropagation();
          return;
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          ['z', 'y'].includes(key.toLowerCase())
        ) {
          event.preventDefault();
          event.stopPropagation();
          context.history(
            event.shiftKey || key.toLowerCase() === 'y' ? 'redo' : 'undo',
          );
          return;
        }
        let r = data.rows.findIndex((row) => row.id === active.rowId),
          c = data.columns.findIndex((column) => column.id === active.columnId);
        if (
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(
            key,
          )
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (key === 'Tab') {
            const position = Math.max(
              0,
              Math.min(
                data.rows.length * data.columns.length - 1,
                r * data.columns.length +
                  c +
                  (event.shiftKey ? -1 : (active.colspan ?? 1)),
              ),
            );
            r = Math.floor(position / data.columns.length);
            c = position % data.columns.length;
          } else if (key === 'ArrowUp') r--;
          else if (key === 'ArrowDown') r += active.rowspan ?? 1;
          else if (key === 'ArrowLeft') c--;
          else c += active.colspan ?? 1;
          const next = entryAt(
            data,
            Math.max(0, Math.min(data.rows.length - 1, r)),
            Math.max(0, Math.min(data.columns.length - 1, c)),
          );
          if (next) choose(next.id, key !== 'Tab' && event.shiftKey);
        } else if (
          writable &&
          (key === 'Enter' || key === 'F2') &&
          (cell.kind !== 'swimlane' || active.role !== 'body')
        ) {
          event.preventDefault();
          event.stopPropagation();
          setEditing(active.id);
        } else if (writable && (key === 'Delete' || key === 'Backspace')) {
          event.preventDefault();
          event.stopPropagation();
          commit({
            ...table,
            data: {
              ...data,
              cells: data.cells.map((entry) =>
                ids.includes(entry.id) && entry.text
                  ? { ...entry, text: createBlockText('') }
                  : entry,
              ),
            },
          });
        } else if (
          writable &&
          key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          (cell.kind !== 'swimlane' || active.role !== 'body')
        ) {
          event.preventDefault();
          event.stopPropagation();
          commit(updateTableText(table, active.id, createBlockText(key)));
          setEditing(active.id);
        }
      }}
      onCopy={copy}
      onCut={(event) => {
        copy(event);
        if (!editing && writable)
          commit({
            ...table,
            data: {
              ...data,
              cells: data.cells.map((entry) =>
                ids.includes(entry.id) && entry.text
                  ? { ...entry, text: createBlockText('') }
                  : entry,
              ),
            },
          });
      }}
      onPaste={(event) => {
        if (editing || !writable) return;
        event.stopPropagation();
        event.preventDefault();
        const rows = event.clipboardData
          .getData('text/plain')
          .replace(/\r/g, '')
          .split('\n');
        let next = table;
        const applied = new Set<string>();
        rows.forEach((row, y) =>
          row.split('\t').forEach((value, x) => {
            const entry = entryAt(data, range.top + y, range.left + x);
            if (
              entry &&
              !applied.has(entry.id) &&
              (cell.kind !== 'swimlane' || entry.role !== 'body')
            ) {
              applied.add(entry.id);
              next = updateTableText(next, entry.id, createBlockText(value));
            }
          }),
        );
        commit(next);
      }}
    >
      {grid.entries.map(({ entry, x, y, width, height }) => {
        const vertical = entry.textDirection === 'vertical',
          edit = editing === entry.id && writable;
        const textWidth = Math.max(1, (vertical ? height : width) - 8),
          textHeight = Math.max(1, (vertical ? width : height) - 8);
        const entryVisual = theme.adaptive
          ? resolveTableEntryAppearance({ ...themeContext, cell: table }, entry)
          : undefined;
        const fill =
          entryVisual?.fill ??
          resolveThemeColor(
            entry.fill,
            entry.fillSource,
            visual.fill ?? '#fff',
            theme,
          );
        const textBackground =
          fill === 'none' || fill === 'transparent' ? theme.background : fill;
        const textColor = theme.adaptive
          ? (entryVisual?.textColor ??
            readableThemeText(textBackground, theme.text))
          : '#0f172a';
        return (
          <g
            key={entry.id}
            role="gridcell"
            aria-selected={selected && ids.includes(entry.id)}
            data-table-entry={entry.id}
            data-table-role={entry.role}
            pointerEvents={
              data.laneMembers && entry.role === 'body' ? 'none' : undefined
            }
            onPointerDown={(event) => {
              if (event.button !== 0 || editing === entry.id) return;
              event.stopPropagation();
              event.preventDefault();
              choose(entry.id, event.shiftKey);
              selecting.current = true;
            }}
            onPointerEnter={() => {
              if (selecting.current) setFocus(entry.id);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              if (
                writable &&
                (cell.kind !== 'swimlane' || entry.role !== 'body')
              ) {
                choose(entry.id);
                setEditing(entry.id);
              }
            }}
          >
            <rect
              data-frame-interaction-ignore
              x={x}
              y={y}
              width={width}
              height={height}
              fill={fill}
              stroke={entryVisual?.strokeColor}
            />
            {entry.text && (
              <g
                transform={
                  vertical
                    ? `translate(${x + width - 4} ${y + 4}) rotate(90)`
                    : `translate(${x + 4} ${y + 4})`
                }
              >
                <foreignObject
                  x={0}
                  y={0}
                  width={textWidth}
                  height={textHeight}
                  stroke="none"
                  style={{
                    overflow: edit ? 'visible' : 'hidden',
                    pointerEvents: edit ? 'auto' : 'none',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      color: textColor,
                      overflow: edit ? 'visible' : 'hidden',
                    }}
                  >
                    {edit ? (
                      <FrameTextEditor
                        style={{
                          color: textColor,
                        }}
                        text={entry.text}
                        mode="block"
                        readonly={false}
                        onHistory={context.history}
                        onClose={() => setEditing(undefined)}
                        onChange={({ newText, width, height }) => {
                          const current = live.current
                            .cell as NodeCell<TableCellData>;
                          if (live.current.pending || live.current.readonly)
                            return Promise.resolve({
                              status: 'rejected' as const,
                            });
                          return (
                            live.current.commitEditing ?? live.current.dispatch
                          )({
                            id: allocate(),
                            operations: tableOperations(
                              updateTableText(
                                current,
                                entry.id,
                                newText,
                                width !== undefined && height !== undefined
                                  ? { width, height }
                                  : undefined,
                              ),
                              cell.id,
                            ),
                          });
                        }}
                      />
                    ) : (
                      <FrameRichText
                        text={entry.text}
                        style={{
                          color: textColor,
                        }}
                      />
                    )}
                  </div>
                </foreignObject>
              </g>
            )}
            {selected &&
              ids.includes(entry.id) &&
              !editing &&
              (() => {
                const interactive = frameInteractiveColors(theme);
                return (
                  <rect
                    x={x + 1}
                    y={y + 1}
                    width={Math.max(1, width - 2)}
                    height={Math.max(1, height - 2)}
                    fill={interactive.stroke}
                    fillOpacity={0.14}
                    stroke={interactive.stroke}
                    pointerEvents="none"
                  />
                );
              })()}
          </g>
        );
      })}
      <rect
        data-frame-node-outline
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
        rx={6}
        ry={6}
        fill="none"
        stroke={
          visual.strokeColor ?? (theme.adaptive ? theme.stroke : '#94a3b8')
        }
        pointerEvents="none"
      />
      {selected && writable && !editing && (
        <>
          <rect
            aria-label="Move table"
            data-table-move="true"
            x={bounds.x}
            y={bounds.y - 14}
            width={bounds.width}
            height={8}
            rx={4}
            ry={4}
            fill={theme.adaptive ? theme.stroke : '#cbd5e1'}
            fillOpacity={theme.adaptive ? 0.36 : 0.72}
            stroke="none"
            style={{ cursor: 'move' }}
          />
          {(['row', 'column'] as const).flatMap((axis) =>
            (axis === 'row' ? grid.rows : grid.columns).flatMap(
              (_, index, tracks) => {
                const offset = tracks
                  .slice(0, index + 1)
                  .reduce((a, b) => a + b, 0);
                return tableResizeSegments(table, axis, index, bounds).map(
                  (segment, segmentIndex) => (
                    <line
                      key={`${axis}-${index}-${segmentIndex}`}
                      data-table-resize={`${axis}-${index}`}
                      x1={
                        axis === 'row'
                          ? bounds.x + segment.start
                          : bounds.x + offset
                      }
                      y1={
                        axis === 'row'
                          ? bounds.y + offset
                          : bounds.y + segment.start
                      }
                      x2={
                        axis === 'row'
                          ? bounds.x + segment.end
                          : bounds.x + offset
                      }
                      y2={
                        axis === 'row'
                          ? bounds.y + offset
                          : bounds.y + segment.end
                      }
                      stroke="transparent"
                      strokeWidth={8}
                      style={{
                        cursor: axis === 'row' ? 'row-resize' : 'col-resize',
                      }}
                      onPointerDown={(event) => beginResize(event, axis, index)}
                      onPointerMove={(event) => {
                        const drag = resize.current;
                        if (!drag) return;
                        event.stopPropagation();
                        const point = new DOMPoint(
                          event.clientX,
                          event.clientY,
                        ).matrixTransform(drag.matrix);
                        setPreview(
                          authored(
                            resizeTableTrack(
                              drag.cell,
                              drag.axis,
                              drag.index,
                              (drag.size +
                                (drag.axis === 'row' ? point.y : point.x) -
                                drag.start) /
                                (drag.axis === 'row' ? drag.sy : drag.sx),
                            ),
                          ),
                        );
                      }}
                      onPointerUp={(event) => {
                        if (!resize.current) return;
                        event.stopPropagation();
                        const drag = resize.current,
                          point = new DOMPoint(
                            event.clientX,
                            event.clientY,
                          ).matrixTransform(drag.matrix);
                        resize.current = undefined;
                        setPreview(undefined);
                        commit(
                          resizeTableTrack(
                            drag.cell,
                            drag.axis,
                            drag.index,
                            (drag.size +
                              (drag.axis === 'row' ? point.y : point.x) -
                              drag.start) /
                              (drag.axis === 'row' ? drag.sy : drag.sx),
                          ),
                        );
                      }}
                    />
                  ),
                );
              },
            ),
          )}
          <foreignObject
            x={bounds.x}
            y={bounds.y - 58}
            width={760}
            height={40}
            stroke="none"
            data-frame-export-exclude=""
            style={{ overflow: 'visible', pointerEvents: 'none' }}
          >
            <div
              role="toolbar"
              aria-label="Table controls"
              className="frame-table-toolbar"
              style={
                {
                  '--frame-table-surface': theme.surface,
                  '--frame-table-border': theme.adaptive
                    ? theme.stroke
                    : '#cbd5e1',
                  '--frame-table-text': theme.adaptive ? theme.text : '#0f172a',
                  '--table-fill-preview':
                    activeFill && /^#[\da-f]{6}$/i.test(activeFill)
                      ? activeFill
                      : '#ffffff',
                } as CSSProperties
              }
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <span
                className="frame-table-toolbar__color"
                title={language === 'zh' ? '单元格填充色' : 'Cell fill'}
              >
                <input
                  type="color"
                  aria-label="Cell fill"
                  value={
                    activeFill && /^#[\da-f]{6}$/i.test(activeFill)
                      ? activeFill
                      : '#ffffff'
                  }
                  onChange={(event) =>
                    commit(
                      updateTableEntries(table, ids, {
                        fill: event.target.value,
                      }),
                    )
                  }
                />
              </span>
              <button
                type="button"
                className="frame-table-toolbar__btn"
                aria-label="Reset cell fill"
                aria-pressed={
                  active.fillSource === 'theme' ||
                  (!active.fill && active.fillSource !== 'custom')
                }
                title={
                  language === 'zh' ? '恢复主题颜色' : 'Reset to theme color'
                }
                onClick={() =>
                  commit(
                    updateTableEntries(table, ids, {
                      fill: undefined,
                      fillSource: 'theme',
                    }),
                  )
                }
              >
                {language === 'zh' ? '主题色' : 'Theme'}
              </button>
              <span className="frame-table-toolbar__divider" aria-hidden />
              <button
                type="button"
                className="frame-table-toolbar__btn"
                aria-label="Cell text direction"
                aria-pressed={active.textDirection === 'vertical'}
                title={
                  language === 'zh'
                    ? '切换横排 / 竖排文字'
                    : 'Toggle vertical text'
                }
                onClick={() =>
                  commit(
                    updateTableEntries(table, ids, {
                      textDirection:
                        active.textDirection === 'vertical'
                          ? 'horizontal'
                          : 'vertical',
                    }),
                  )
                }
              >
                <ArrowDownUp size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{language === 'zh' ? '竖排' : 'Vertical'}</span>
              </button>
              <span className="frame-table-toolbar__divider" aria-hidden />
              {cell.kind === 'swimlane' ? (
                <>
                  <span className="frame-table-toolbar__select-wrap">
                    <select
                      className="frame-table-toolbar__select"
                      aria-label="Swimlane direction"
                      value={data.direction}
                      onChange={(event) => {
                        if (event.target.value !== data.direction)
                          commit(transposeSwimlane(table));
                      }}
                    >
                      <option value="horizontal">
                        {language === 'zh' ? '水平' : 'Horizontal'}
                      </option>
                      <option value="vertical">
                        {language === 'zh' ? '垂直' : 'Vertical'}
                      </option>
                    </select>
                    <ChevronDown
                      className="frame-table-toolbar__select-icon"
                      size={13}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </span>
                  <label className="frame-table-toolbar__toggle">
                    <input
                      type="checkbox"
                      aria-label="Swimlane title"
                      checked={!!data.header}
                      onChange={(event) =>
                        commit(
                          setSwimlaneHeader(
                            table,
                            event.target.checked,
                            allocate,
                          ),
                        )
                      }
                    />
                    <span>{language === 'zh' ? '标题' : 'Header'}</span>
                  </label>
                  <label className="frame-table-toolbar__count">
                    <span>{language === 'zh' ? '泳道' : 'Lanes'}</span>
                    <input
                      type="number"
                      aria-label="Lane count"
                      min={1}
                      max={100}
                      value={
                        data.direction === 'vertical'
                          ? data.columns.length
                          : data.rows.length
                      }
                      onChange={(event) => {
                        const count = Number(event.target.value);
                        if (
                          Number.isInteger(count) &&
                          count >= 1 &&
                          count <= 100
                        )
                          commit(setSwimlaneCount(table, count, allocate));
                      }}
                    />
                  </label>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="frame-table-toolbar__btn"
                    aria-label="Insert row"
                    onClick={() =>
                      commit(
                        insertTableTrack(
                          table,
                          'row',
                          range.bottom + 1,
                          allocate,
                        ),
                      )
                    }
                  >
                    <Rows3 strokeWidth={1.75} size={14} aria-hidden="true" />
                    <Plus strokeWidth={1.75} size={12} aria-hidden="true" />
                    <span>{language === 'zh' ? '行' : 'Row'}</span>
                  </button>
                  <button
                    type="button"
                    className="frame-table-toolbar__btn"
                    aria-label="Delete row"
                    onClick={() =>
                      commit(removeTableTrack(table, 'row', range.top))
                    }
                  >
                    <Rows3 strokeWidth={1.75} size={14} aria-hidden="true" />
                    <Trash2 strokeWidth={1.75} size={12} aria-hidden="true" />
                    <span>{language === 'zh' ? '行' : 'Row'}</span>
                  </button>
                  <span className="frame-table-toolbar__divider" aria-hidden />
                  <button
                    type="button"
                    className="frame-table-toolbar__btn"
                    aria-label="Insert column"
                    onClick={() =>
                      commit(
                        insertTableTrack(
                          table,
                          'column',
                          range.right + 1,
                          allocate,
                        ),
                      )
                    }
                  >
                    <Columns3 strokeWidth={1.75} size={14} aria-hidden="true" />
                    <Plus strokeWidth={1.75} size={12} aria-hidden="true" />
                    <span>{language === 'zh' ? '列' : 'Col'}</span>
                  </button>
                  <button
                    type="button"
                    className="frame-table-toolbar__btn"
                    aria-label="Delete column"
                    onClick={() =>
                      commit(removeTableTrack(table, 'column', range.left))
                    }
                  >
                    <Columns3 strokeWidth={1.75} size={14} aria-hidden="true" />
                    <Trash2 strokeWidth={1.75} size={12} aria-hidden="true" />
                    <span>{language === 'zh' ? '列' : 'Col'}</span>
                  </button>
                  <span className="frame-table-toolbar__divider" aria-hidden />
                  <button
                    type="button"
                    className="frame-table-toolbar__btn"
                    aria-label="Merge cells"
                    disabled={ids.length < 2}
                    onClick={() => commit(mergeTableRange(table, range))}
                  >
                    <span>{language === 'zh' ? '合并' : 'Merge'}</span>
                  </button>
                  <button
                    type="button"
                    className="frame-table-toolbar__btn"
                    aria-label="Split cell"
                    disabled={!(active.rowspan! > 1 || active.colspan! > 1)}
                    onClick={() =>
                      commit(splitTableEntry(table, active.id, allocate))
                    }
                  >
                    <span>{language === 'zh' ? '拆分' : 'Split'}</span>
                  </button>
                </>
              )}
            </div>
          </foreignObject>
        </>
      )}
    </g>
  );
});
