import {
  WorkspaceButton,
  WorkspaceInput,
  VmDialog,
} from '@w-sue/verd-board-ui';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import type { SearchHit, WorkspaceSearchScope } from './search';

interface PathResult {
  path: string;
  kind: 'resource' | 'failed';
}

const maxResults = 60;

function searchExcerpt(hit: SearchHit) {
  const text = hit.fragment.text;
  const index = text.toLowerCase().indexOf(hit.term);
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + hit.term.length)}</mark>
      {text.slice(index + hit.term.length)}
    </>
  );
}

export function WorkspaceSearchDialog({
  zh,
  activation,
  scope,
  query,
  hits,
  paths,
  loading,
  onQuery,
  onScope,
  onClose,
  onOpenHit,
  onOpenFile,
  onOpenPath,
}: {
  zh: boolean;
  activation: 'pointer' | 'keyboard';
  scope: WorkspaceSearchScope;
  query: string;
  hits: SearchHit[];
  paths: PathResult[];
  loading: boolean;
  onQuery(query: string): void;
  onScope(scope: WorkspaceSearchScope): void;
  onClose(): void;
  onOpenHit(hit: SearchHit): Promise<boolean>;
  onOpenFile(id: string): Promise<boolean>;
  onOpenPath(result: PathResult): void;
}) {
  const t = (a: string, b: string) => (zh ? a : b);
  const [active, setActive] = useState<number | null>(null);
  const [limit, setLimit] = useState(maxResults);
  const [opening, setOpening] = useState(false);
  const selecting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const listId = useId();
  const matches = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    const fileHits = matches.get(hit.id);
    if (fileHits) fileHits.push(hit);
    else matches.set(hit.id, [hit]);
  }
  type Result = {
    key: string;
    hit?: SearchHit;
    title?: string;
    path?: string;
    metadata?: boolean;
    open(): Promise<boolean>;
  };
  const groups: { key: string; title: string; rows: Result[] }[] = [
    ...Array.from(matches, ([id, fileHits]) => {
      const first = fileHits[0];
      const title = first.title || first.path.split('/').pop()!;
      const group: Result[] = [
        {
          key: `file:${id}`,
          title,
          path: first.path,
          metadata: fileHits.some((hit) => hit.source !== 'content'),
          open: () => onOpenFile(id),
        },
        ...fileHits
          .filter((hit) => hit.source === 'content')
          .map((hit, position) => ({
            key: `file:${id}:content:${position}`,
            hit,
            open: () => onOpenHit(hit),
          })),
      ];
      return { key: `file:${id}`, title, rows: group };
    }),
    ...paths.map((item) => {
      const title = item.path.split('/').pop()!;
      const key = `${item.kind}:${item.path}`;
      return {
        key,
        title,
        rows: [
          {
            key,
            title,
            path: item.path,
            metadata: true,
            open: async () => {
              onOpenPath(item);
              return true;
            },
          },
        ] satisfies Result[],
      };
    }),
  ];
  const rows = groups.flatMap((group) => group.rows);
  const visibleRows = rows.slice(0, limit);
  const preferred = visibleRows[0]?.metadata
    ? 0
    : Math.min(1, visibleRows.length - 1);
  const index = Math.min(active ?? preferred, visibleRows.length - 1);
  const optionId = (key: string) => `${listId}-${encodeURIComponent(key)}`;
  useLayoutEffect(() => {
    results.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [index, scope, query]);
  useLayoutEffect(() => {
    setActive(null);
    setLimit(maxResults);
  }, [scope]);
  const select = async (position: number) => {
    const row = visibleRows[position];
    if (!row || selecting.current) return;
    selecting.current = true;
    setOpening(true);
    try {
      if (await row.open()) onClose();
    } finally {
      selecting.current = false;
      setOpening(false);
    }
  };

  return (
    <VmDialog
      title={t('搜索当前工作区', 'Search current workspace')}
      activation={activation}
      className="workspace-search-dialog"
      data-testid="workspace-search-dialog"
      closeLabel={t('关闭', 'Close')}
      busy={opening}
      onClose={onClose}
    >
      <WorkspaceInput
        ref={input}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={visibleRows.length > 0}
        aria-activedescendant={
          visibleRows[index] ? optionId(visibleRows[index].key) : undefined
        }
        aria-label={t('搜索当前工作区', 'Search current workspace')}
        prefix={<Search strokeWidth={1.75} size={16} aria-hidden />}
        value={query}
        placeholder={t(
          '输入标题、路径或正文关键词…',
          'Enter a title, path or text…',
        )}
        onChange={(event) => {
          onQuery(event.target.value);
          setActive(null);
          setLimit(maxResults);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape' && !selecting.current) {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setActive(
              Math.max(
                0,
                Math.min(
                  visibleRows.length - 1,
                  index + (event.key === 'ArrowDown' ? 1 : -1),
                ),
              ),
            );
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            void select(index);
          }
        }}
      />
      <div
        className="workspace-search-scopes"
        role="group"
        aria-label={t('搜索范围', 'Search scope')}
      >
        {(
          [
            ['all', t('全部', 'All')],
            ['names', t('标题与路径', 'Title and path')],
            ['body', t('正文', 'Content')],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={scope === key}
            onClick={() => onScope(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        ref={results}
        id={listId}
        role="listbox"
        aria-label={t('搜索结果', 'Search results')}
        aria-busy={loading}
      >
        {groups.map((group) => {
          const shown = group.rows.filter((row) => visibleRows.includes(row));
          if (!shown.length) return null;
          return (
            <div key={group.key} role="group" aria-label={group.title}>
              {shown.map((row) => {
                const position = visibleRows.indexOf(row);
                return (
                  <button
                    type="button"
                    role="option"
                    className={
                      row.hit ? 'workspace-search-fragment' : undefined
                    }
                    tabIndex={-1}
                    id={optionId(row.key)}
                    key={row.key}
                    aria-selected={position === index}
                    aria-disabled={opening || undefined}
                    onClick={() => void select(position)}
                  >
                    {row.title && (
                      <FileText strokeWidth={1.75} size={16} aria-hidden />
                    )}
                    <span className="workspace-search-result">
                      {row.title && <span>{row.title}</span>}
                      {row.path && <small>{row.path}</small>}
                      {row.hit && (
                        <span className="workspace-search-excerpt">
                          {searchExcerpt(row.hit)}
                        </span>
                      )}
                    </span>
                    <span className="vm-badge">
                      {row.hit
                        ? t('正文', 'Content')
                        : row.metadata
                          ? t('标题与路径', 'Title and path')
                          : t('打开文件', 'Open file')}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="vm-empty" role="status">
        {loading
          ? t('正在搜索…', 'Searching…')
          : groups.length
            ? t(`${groups.length} 个文件`, `${groups.length} matching files`)
            : query.trim()
              ? t('没有匹配的内容', 'No matching content')
              : t(
                  '输入关键词搜索当前工作区',
                  'Enter a query to search this workspace',
                )}
      </p>
      {rows.length > limit && (
        <WorkspaceButton
          type="button"
          onClick={() => setLimit(limit + maxResults)}
        >
          {t('显示更多', 'Show more')}
        </WorkspaceButton>
      )}
    </VmDialog>
  );
}

export const ManagementDialog = VmDialog;
