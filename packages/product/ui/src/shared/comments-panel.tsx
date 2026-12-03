import { useState } from 'react';
import type { CommentAnchor, CommentThread } from '@sue/board-common';
import { WorkspaceButton } from './workspace-design';

export interface CommentSurfaceProps {
  threads: readonly CommentThread[];
  request?: { id: string; anchor: CommentAnchor };
  onRequestHandled?(id: string): void;
  captureAnchor?(): CommentAnchor | null;
  onCreate(anchor: CommentAnchor, body: string): Promise<void>;
  onReply(threadId: string, body: string): Promise<void>;
  onStatus(threadId: string, status: 'open' | 'resolved'): Promise<void>;
  onAgent?(threadIds: string[]): void;
  reveal?(thread: CommentThread): void;
  locationAvailable?(thread: CommentThread): boolean;
}

/** Stays mounted when closed so locking, tab changes and blur never publish a draft. */
export function CommentsPanel({
  surface,
  locale = 'zh',
  readonly = false,
  open,
  anchor,
  onClose,
}: {
  surface: CommentSurfaceProps;
  locale?: 'zh' | 'en';
  readonly?: boolean;
  open: boolean;
  anchor: CommentAnchor;
  onClose(): void;
}) {
  const zh = locale === 'zh';
  const [filter, setFilter] = useState<'open' | 'resolved'>('open');
  const [draft, setDraft] = useState('');
  const [draftAnchor, setDraftAnchor] = useState<CommentAnchor | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const perform = async (action: () => Promise<void>) => {
    if (readonly || busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      const message = String(cause);
      setError(
        /TARGET_CHANGED|TARGET_UNAVAILABLE/.test(message)
          ? zh
            ? '原内容已变化或无法定位。请重新选择内容，点击“关联当前选区”后重试。'
            : 'The original content changed or is unavailable. Select the content again, choose “Attach current selection”, and retry.'
          : message,
      );
    } finally {
      setBusy(false);
    }
  };
  const unresolved = surface.threads.filter(
    (thread) => thread.status === 'open',
  );
  const selectedUnresolved = unresolved
    .filter((thread) => selected.includes(thread.id))
    .map(({ id }) => id);
  return (
    <aside
      className="comments-panel"
      aria-label={zh ? '注释' : 'Comments'}
      hidden={!open}
      data-testid="comments-panel"
    >
      <header>
        <strong>{zh ? '注释' : 'Comments'}</strong>
        <WorkspaceButton onClick={onClose}>
          {zh ? '关闭' : 'Close'}
        </WorkspaceButton>
      </header>
      <nav aria-label={zh ? '注释状态' : 'Comment status'}>
        {(['open', 'resolved'] as const).map((status) => (
          <WorkspaceButton
            key={status}
            aria-pressed={filter === status}
            onClick={() => setFilter(status)}
          >
            {status === 'open'
              ? zh
                ? '未解决'
                : 'Open'
              : zh
                ? '已解决'
                : 'Resolved'}
          </WorkspaceButton>
        ))}
      </nav>
      {!readonly && surface.onAgent && unresolved.length > 0 && (
        <WorkspaceButton
          disabled={busy}
          onClick={() =>
            surface.onAgent?.(
              selectedUnresolved.length
                ? selectedUnresolved
                : unresolved.map(({ id }) => id),
            )
          }
        >
          {selectedUnresolved.length
            ? zh
              ? '按所选注释修改'
              : 'Apply selected comments'
            : zh
              ? '按全部未解决注释修改'
              : 'Apply all open comments'}
        </WorkspaceButton>
      )}
      <div className="comments-panel__threads">
        {surface.threads
          .filter((thread) => thread.status === filter)
          .map((thread) => (
            <article key={thread.id} data-comment-id={thread.id}>
              <div className="comments-panel__thread-heading">
                {thread.status === 'open' && surface.onAgent && (
                  <input
                    type="checkbox"
                    aria-label={zh ? '选择注释' : 'Select comment'}
                    checked={selected.includes(thread.id)}
                    onChange={(event) =>
                      setSelected((ids) =>
                        event.target.checked
                          ? [...ids, thread.id]
                          : ids.filter((id) => id !== thread.id),
                      )
                    }
                  />
                )}
                {thread.anchor.kind === 'file' ? (
                  <span>{zh ? '整份文件' : 'Whole file'}</span>
                ) : (
                  <WorkspaceButton
                    disabled={surface.locationAvailable?.(thread) === false}
                    onClick={() => surface.reveal?.(thread)}
                  >
                    {zh ? '定位内容' : 'Show content'}
                  </WorkspaceButton>
                )}
                <WorkspaceButton
                  disabled={readonly || busy}
                  onClick={() =>
                    void perform(() =>
                      surface.onStatus(
                        thread.id,
                        thread.status === 'open' ? 'resolved' : 'open',
                      ),
                    )
                  }
                >
                  {thread.status === 'open'
                    ? zh
                      ? '解决'
                      : 'Resolve'
                    : zh
                      ? '重新打开'
                      : 'Reopen'}
                </WorkspaceButton>
              </div>
              {thread.anchor.kind === 'text' && (
                <blockquote>
                  {thread.anchor.originalQuote ?? thread.anchor.quote}
                </blockquote>
              )}
              {thread.anchor.kind === 'text' &&
                thread.anchor.state !== 'attached' && (
                  <p role="status">
                    {thread.anchor.state === 'stale'
                      ? zh
                        ? '原文已变化'
                        : 'Original text changed'
                      : zh
                        ? '原内容已删除或无法定位'
                        : 'Original content is unavailable'}
                  </p>
                )}
              {thread.anchor.kind === 'cells' &&
                surface.locationAvailable?.(thread) === false && (
                  <p role="status">
                    {zh
                      ? '原内容已删除或已移出此画布'
                      : 'Original content was removed or moved out of this canvas'}
                  </p>
                )}
              {thread.messages.map((message) => (
                <div className="comments-panel__message" key={message.id}>
                  <small>
                    {message.role === 'agent' ? 'Agent' : zh ? '用户' : 'User'}{' '}
                    ·{' '}
                    <time dateTime={message.createdAt}>
                      {new Date(message.createdAt).toLocaleString(
                        locale === 'zh' ? 'zh-CN' : 'en-US',
                      )}
                    </time>
                  </small>
                  <p>{message.body}</p>
                </div>
              ))}
              <textarea
                aria-label={zh ? '回复注释' : 'Reply to comment'}
                value={replies[thread.id] ?? ''}
                disabled={readonly || busy}
                onChange={(event) =>
                  setReplies({ ...replies, [thread.id]: event.target.value })
                }
              />
              <WorkspaceButton
                disabled={readonly || busy || !replies[thread.id]?.trim()}
                onClick={() =>
                  void perform(async () => {
                    await surface.onReply(thread.id, replies[thread.id].trim());
                    setReplies((value) => ({ ...value, [thread.id]: '' }));
                  })
                }
              >
                {zh ? '回复' : 'Reply'}
              </WorkspaceButton>
              {surface.onAgent && thread.status === 'open' && (
                <WorkspaceButton
                  disabled={readonly || busy}
                  onClick={() => surface.onAgent?.([thread.id])}
                >
                  {zh ? '按这条注释修改' : 'Apply this comment'}
                </WorkspaceButton>
              )}
            </article>
          ))}
      </div>
      <div className="comments-panel__compose">
        <label>
          {zh ? '添加注释' : 'Add comment'}
          <textarea
            aria-label={zh ? '新注释' : 'New comment'}
            value={draft}
            disabled={readonly || busy}
            onChange={(event) => {
              if (!draft) setDraftAnchor(anchor);
              setDraft(event.target.value);
            }}
          />
        </label>
        <small>
          {(draftAnchor ?? anchor).kind === 'file'
            ? zh
              ? '整份文件'
              : 'Whole file'
            : zh
              ? '选中内容'
              : 'Selected content'}
        </small>
        {!!draft.trim() && (
          <WorkspaceButton
            disabled={readonly || busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const next = surface.captureAnchor
                ? surface.captureAnchor()
                : anchor;
              if (!next) {
                setError(
                  zh
                    ? '请先选择要关联的内容。'
                    : 'Select the content to attach first.',
                );
                return;
              }
              setDraftAnchor(structuredClone(next));
              setError('');
            }}
          >
            {zh ? '关联当前选区' : 'Attach current selection'}
          </WorkspaceButton>
        )}
        <WorkspaceButton
          disabled={readonly || busy || !draft.trim()}
          onClick={() =>
            void perform(async () => {
              await surface.onCreate(draftAnchor ?? anchor, draft.trim());
              setDraft('');
              setDraftAnchor(null);
            })
          }
        >
          {zh ? '发送注释' : 'Post comment'}
        </WorkspaceButton>
      </div>
      {error && <p role="alert">{error}</p>}
    </aside>
  );
}
