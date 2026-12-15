import {
  commentKind,
  originalCommentQuote,
  type CommentThread,
} from '@w-sue/board-common';
import {
  CommentCard,
  commentAnchorSummary,
  WorkspaceButton,
  WorkspaceInput,
  type CommentSurfaceProps,
} from '@w-sue/verd-board-ui';
import { useMemo, useState } from 'react';

interface CommentFile {
  id: string;
  path: string;
  title: string;
  file: { comments?: readonly CommentThread[] };
}

export function WorkspaceComments({
  files,
  locale,
  readonly,
  commentsFor,
  onOpen,
}: {
  files: readonly CommentFile[];
  locale: 'zh' | 'en';
  readonly: boolean;
  commentsFor(fileId: string): CommentSurfaceProps | undefined;
  onOpen(fileId: string, threadId: string): void;
}) {
  const t = (cn: string, en: string) => (locale === 'zh' ? cn : en);
  const [query, setQuery] = useState('');
  const [fileId, setFileId] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [location, setLocation] = useState('');
  const [limit, setLimit] = useState(40);
  const ordered = useMemo(
    () =>
      files
        .flatMap((file) =>
          (file.file.comments ?? []).map((thread) => ({
            file,
            thread,
            activity: thread.messages.reduce(
              (latest, { createdAt }) =>
                Math.max(latest, Date.parse(createdAt)),
              0,
            ),
          })),
        )
        .sort(
          (a, b) =>
            b.activity - a.activity ||
            a.file.path.localeCompare(b.file.path) ||
            a.thread.id.localeCompare(b.thread.id),
        ),
    [files],
  );
  const search = query.trim().toLocaleLowerCase();
  const surfaces = new Map<string, CommentSurfaceProps>();
  const filtered = ordered.flatMap((row) => {
    const { file, thread } = row;
    if (
      (fileId && file.id !== fileId) ||
      (kind && commentKind(thread) !== kind) ||
      (status && thread.status !== status) ||
      (role && !thread.messages.some((message) => message.role === role))
    )
      return [];
    let surface = surfaces.get(file.id);
    if (!surface) {
      surface = commentsFor(file.id);
      if (!surface) return [];
      surfaces.set(file.id, surface);
    }
    if (location && surface.location?.(thread) !== location) return [];
    if (
      search &&
      ![
        file.path,
        file.title,
        commentAnchorSummary(thread.anchor, locale, surface.summarize),
        originalCommentQuote(thread),
        ...thread.messages.map(({ body }) => body),
      ].some((value) => value?.toLocaleLowerCase().includes(search))
    )
      return [];
    return [{ ...row, surface }];
  });
  const filters = [
    [
      t('文件', 'File'),
      fileId,
      setFileId,
      files
        .filter(({ file }) => file.comments?.length)
        .map(({ id, path }) => [id, path]),
    ],
    [
      t('类型', 'Type'),
      kind,
      setKind,
      [
        ['comment', t('评论', 'Comments')],
        ['todo', t('待办', 'Todos')],
      ],
    ],
    [
      t('状态', 'Status'),
      status,
      setStatus,
      [
        ['open', t('讨论中／待完成', 'Discussion / To do')],
        ['resolved', t('已归档／已完成', 'Archived / Completed')],
      ],
    ],
    [
      t('消息作者', 'Message author'),
      role,
      setRole,
      [
        ['user', t('用户', 'User')],
        ['agent', 'Agent'],
      ],
    ],
    [
      t('定位状态', 'Location'),
      location,
      setLocation,
      [
        ['attached', t('可定位', 'Available')],
        ['partial', t('部分可定位', 'Partially available')],
        ['stale', t('原文已变化', 'Changed')],
        ['detached', t('无法定位', 'Unavailable')],
      ],
    ],
  ] as const;
  return (
    <section className="management-page" data-testid="workspace-comments-page">
      <h1 tabIndex={-1}>{t('工作区评论', 'Workspace comments')}</h1>
      <WorkspaceInput
        type="search"
        aria-label={t('搜索评论', 'Search comments')}
        placeholder={t(
          '搜索评论、回复或引用…',
          'Search comments, replies or quotes…',
        )}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setLimit(40);
        }}
      />
      <div className="management-toolbar">
        {filters.map(([label, value, setValue, options]) => (
          <select
            className="management-native-field"
            key={label}
            aria-label={label}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setLimit(40);
            }}
          >
            <option value="">
              {label} · {t('全部', 'All')}
            </option>
            {options.map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        ))}
      </div>
      <p className="content-result-count" role="status">
        {filtered.length
          ? t(`${filtered.length} 条讨论`, `${filtered.length} discussions`)
          : t('没有匹配的评论', 'No matching comments')}
      </p>
      {filtered.slice(0, limit).map(({ file, thread, surface }) => (
        <CommentCard
          key={JSON.stringify([file.id, thread.id])}
          thread={thread}
          fileLabel={file.path}
          surface={surface}
          locale={locale}
          readonly={readonly || surface.readonly === true}
          onLocate={() => onOpen(file.id, thread.id)}
        />
      ))}
      {filtered.length > limit && (
        <WorkspaceButton onClick={() => setLimit((count) => count + 40)}>
          {t('加载更多', 'Load more')}
        </WorkspaceButton>
      )}
    </section>
  );
}
