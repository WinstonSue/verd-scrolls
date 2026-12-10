import { useActionSource, type ActionSource } from '@w-sue/board-react-actions';
import { bindWorkspaceAction } from './workspace-action-bindings';
import { useMemo, useState } from 'react';
import { ArrowLeft, Search, TriangleAlert } from 'lucide-react';
import { workspaceDiagramIcons as diagramIcons } from './workspace-file-icons';

export interface ChartLibraryRow {
  frameId: string;
  name: string;
  path: string;
  diagram: keyof typeof diagramIcons;
  referenceLabel: string;
  dirty?: boolean;
  conflicted?: boolean;
}
export interface ChartLibraryProps {
  actionSource?: ActionSource;
  rows: ChartLibraryRow[];
  readonly?: boolean;
  locale?: 'zh' | 'en';
  onOpen(frameId: string): void;
  onBack?(): void;
  query?: string;
  diagram?: 'all' | ChartLibraryRow['diagram'];
  scrollTop?: number;
  onQueryChange?(value: string): void;
  onDiagramChange?(value: 'all' | ChartLibraryRow['diagram']): void;
  onScroll?(scrollTop: number): void;
  picker?: 'chart' | 'preview' | null;
  onPickerMode?(mode: 'chart' | 'preview'): void;
  onPick?(frameId: string): void;
}
const diagramLabel = (kind: ChartLibraryRow['diagram'], zh: boolean) =>
  (zh
    ? {
        canvas: '画布',
        mind: '思维导图',
        workflow: '流程图',
        architecture: '架构图',
        'uml-class': 'UML 类图',
        'uml-sequence': 'UML 时序图',
      }
    : {
        canvas: 'Canvas',
        mind: 'Mind',
        workflow: 'Flowchart',
        architecture: 'Architecture',
        'uml-class': 'UML Class Diagram',
        'uml-sequence': 'UML Sequence Diagram',
      })[kind];

/** Every row is one independent source file; relationships come from references. */
export function ChartLibrary({
  actionSource,
  rows,
  locale = 'zh',
  onOpen,
  onBack,
  query: queryProp,
  diagram: diagramProp,
  scrollTop = 0,
  onQueryChange,
  onDiagramChange,
  onScroll,
  picker = null,
  onPickerMode,
  onPick,
}: ChartLibraryProps) {
  useActionSource(actionSource);
  const zh = locale === 'zh';
  const [localQuery, setLocalQuery] = useState('');
  const [localDiagram, setLocalDiagram] = useState<
    'all' | ChartLibraryRow['diagram']
  >('all');
  const query = queryProp ?? localQuery;
  const diagram = diagramProp ?? localDiagram;
  const effectiveDiagram =
    picker === 'preview'
      ? 'all'
      : picker === 'chart' && diagram === 'canvas'
        ? 'all'
        : diagram;
  const diagramKinds = (
    Object.keys(diagramIcons) as ChartLibraryRow['diagram'][]
  ).filter((kind) => picker !== 'chart' || kind !== 'canvas');
  const filtered = useMemo(
    () =>
      rows
        .filter(
          (row) =>
            (!picker ||
              (picker === 'chart'
                ? row.diagram !== 'canvas'
                : row.diagram === 'canvas')) &&
            (effectiveDiagram === 'all' || row.diagram === effectiveDiagram) &&
            `${row.name} ${row.path}`
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [rows, picker, effectiveDiagram, query],
  );
  const back = bindWorkspaceAction(actionSource, 'workspace.library.back', {
    present: onBack,
  });
  return (
    <section
      className="chart-library"
      aria-label={zh ? '图表库' : 'Chart library'}
    >
      <header className="chart-library-header">
        {onBack && (
          <button
            type="button"
            className="workspace-button-ghost"
            disabled={back ? !back.getState().enabled : !!actionSource}
            onClick={() => {
              if (back) void back.execute();
              else if (!actionSource) onBack();
            }}
          >
            <ArrowLeft size={16} aria-hidden />
            {back?.label(locale) ?? (zh ? '返回编辑' : 'Back to editor')}
          </button>
        )}
        <h2>
          {picker
            ? zh
              ? '引用已有'
              : 'Reference existing'
            : zh
              ? '图表库'
              : 'Chart library'}
        </h2>
        <span>
          {zh ? `共 ${filtered.length} 个` : `${filtered.length} charts`}
        </span>
        {picker && onPickerMode && (
          <div
            className="chart-library-modes"
            role="group"
            aria-label={zh ? '选用模式' : 'Picker mode'}
          >
            <button
              type="button"
              aria-pressed={picker === 'chart'}
              onClick={() => onPickerMode('chart')}
            >
              {zh ? '图表' : 'Charts'}
            </button>
            <button
              type="button"
              aria-pressed={picker === 'preview'}
              onClick={() => onPickerMode('preview')}
            >
              {zh ? '画布预览' : 'Canvas preview'}
            </button>
          </div>
        )}
      </header>
      <div className="chart-library-filters">
        <label className="chart-library-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label={zh ? '搜索名称' : 'Search name'}
            placeholder={zh ? '搜索名称' : 'Search name'}
            value={query}
            onChange={(event) =>
              (onQueryChange ?? setLocalQuery)(event.target.value)
            }
          />
        </label>
        {picker !== 'preview' && (
          <select
            aria-label={zh ? '类型' : 'Type'}
            value={effectiveDiagram}
            onChange={(event) =>
              (onDiagramChange ?? setLocalDiagram)(
                event.target.value as typeof diagram,
              )
            }
          >
            <option value="all">{zh ? '全部类型' : 'All types'}</option>
            {diagramKinds.map((kind) => (
              <option key={kind} value={kind}>
                {diagramLabel(kind, zh)}
              </option>
            ))}
          </select>
        )}
      </div>
      {!filtered.length ? (
        <p>
          {rows.length
            ? zh
              ? '没有符合筛选的图表'
              : 'No charts match the filter'
            : zh
              ? '还没有图表'
              : 'No charts yet'}
        </p>
      ) : (
        <div
          className="chart-library-scroll"
          role="region"
          aria-label={zh ? '图表列表' : 'Chart table'}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users must be able to scroll this region.
          tabIndex={0}
          ref={(node) => {
            if (node && node.scrollTop !== scrollTop)
              node.scrollTop = scrollTop;
          }}
          onScroll={(event) => onScroll?.(event.currentTarget.scrollTop)}
        >
          <table className="chart-library-table">
            <thead>
              <tr>
                <th scope="col">{zh ? '名称' : 'Name'}</th>
                <th scope="col">{zh ? '类型' : 'Type'}</th>
                <th scope="col">{zh ? '引用' : 'References'}</th>
                {picker && <th scope="col">{zh ? '操作' : 'Action'}</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const Icon = diagramIcons[row.diagram];
                const open = bindWorkspaceAction(
                  actionSource,
                  picker ? 'workspace.library.pick' : 'workspace.file.open',
                  {
                    fileId: row.frameId,
                    ...(picker ? { present: () => onPick?.(row.frameId) } : {}),
                  },
                );
                const enabled = open ? open.getState().enabled : !actionSource;
                const activate = () => {
                  if (open) void open.execute();
                  else if (!actionSource) {
                    if (picker && onPick) onPick(row.frameId);
                    else onOpen(row.frameId);
                  }
                };
                return (
                  <tr
                    key={row.frameId}
                    data-conflict={row.conflicted ? 'true' : undefined}
                  >
                    <td>
                      <div className="chart-library-name">
                        {picker ? (
                          <span>{row.name}</span>
                        ) : (
                          <button
                            type="button"
                            className="chart-library-open"
                            disabled={!enabled}
                            onClick={activate}
                            title={row.name}
                          >
                            {row.name}
                          </button>
                        )}
                        {row.conflicted ? (
                          <TriangleAlert
                            size={13}
                            className="file-tree-conflict"
                            aria-label={zh ? '存在冲突' : 'Conflicted'}
                          />
                        ) : row.dirty ? (
                          <span
                            className="file-tree-dirty"
                            aria-label={zh ? '未保存' : 'Unsaved'}
                          />
                        ) : null}
                      </div>
                      <div className="chart-library-path" title={row.path}>
                        {row.path}
                      </div>
                    </td>
                    <td>
                      <span className="chart-library-type">
                        <Icon size={15} aria-hidden />
                        {diagramLabel(row.diagram, zh)}
                      </span>
                    </td>
                    <td>{row.referenceLabel}</td>
                    {picker && (
                      <td>
                        <button
                          type="button"
                          className="workspace-button-primary"
                          disabled={!enabled}
                          onClick={activate}
                        >
                          {open?.label(locale) ?? (zh ? '选用' : 'Use')}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
