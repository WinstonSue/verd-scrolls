import { ArrowUp, MoreHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  commentKind,
  originalCommentQuote,
  type CommentAnchor,
  type CommentKind,
  type CommentStatus,
  type CommentThread,
} from '@w-sue/board-common';
import { WorkspaceActionConfirmation } from '../workspace/workspace-action-confirmation';
import { WorkspaceButton } from './workspace-design';

export type CommentLocation = 'attached' | 'partial' | 'stale' | 'detached';
export type CommentNavigation =
  { id: string; anchor: CommentAnchor } | { id: string; threadId: string };

export interface CommentSurfaceProps {
  threads: readonly CommentThread[];
  readonly?: boolean;
  request?: CommentNavigation;
  onRequestHandled?(id: string): void;
  captureAnchor?(): CommentAnchor | null;
  onCreate(anchor: CommentAnchor, body: string): Promise<string>;
  onReply(threadId: string, body: string): Promise<void>;
  onDelete?(threadId: string): Promise<void>;
  onStatus(threadId: string, status: CommentStatus): Promise<void>;
  onKind(threadId: string, kind: CommentKind): Promise<void>;
  onAnchor(threadId: string, anchor: CommentAnchor): Promise<void>;
  onAgent?(threadIds: string[]): void;
  reveal?(thread: CommentThread): void;
  location?(thread: CommentThread): CommentLocation;
  summarize?(anchor: CommentAnchor): string;
}

type Locale = 'zh' | 'en';

export function commentAnchorSummary(
  anchor: CommentAnchor,
  locale: Locale,
  summarize?: CommentSurfaceProps['summarize'],
) {
  if (anchor.kind === 'file')
    return locale === 'zh' ? '整份文件' : 'Whole file';
  if (anchor.kind === 'text') return anchor.quote;
  return summarize?.(anchor) || anchor.cellIds.join('、');
}

function commentStatus(thread: CommentThread, locale: Locale) {
  const todo = commentKind(thread) === 'todo';
  if (thread.status === 'open')
    return todo
      ? locale === 'zh'
        ? '待完成'
        : 'To do'
      : locale === 'zh'
        ? '讨论中'
        : 'Discussion';
  return todo
    ? locale === 'zh'
      ? '已完成'
      : 'Completed'
    : locale === 'zh'
      ? '已归档'
      : 'Archived';
}

function commentError(cause: unknown, locale: Locale) {
  const message = String(cause);
  return /TARGET_CHANGED|TARGET_UNAVAILABLE|INVALID_COMMENT_TARGET/.test(
    message,
  )
    ? locale === 'zh'
      ? '关联内容已变化或无法定位。请选择目标后重新关联。'
      : 'The target changed or is unavailable. Select a target and reattach.'
    : message;
}

function locationLabel(location: CommentLocation, locale: Locale) {
  if (location === 'partial')
    return locale === 'zh'
      ? '部分元素无法定位'
      : 'Some elements are unavailable';
  if (location === 'stale')
    return locale === 'zh' ? '原文已变化' : 'Original text changed';
  if (location === 'detached')
    return locale === 'zh'
      ? '原内容已删除或无法定位'
      : 'Original content is unavailable';
  return undefined;
}

function sendShortcut(
  event: KeyboardEvent<HTMLTextAreaElement>,
  send: () => void,
) {
  if (
    event.key !== 'Enter' ||
    !(event.metaKey || event.ctrlKey) ||
    event.nativeEvent.isComposing
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) send();
}

function Quote({
  text,
  zh,
  draft = false,
}: {
  text: string;
  zh: boolean;
  draft?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || expanded) return;
    const check = () => setOverflow(node.scrollHeight > node.clientHeight + 1);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, expanded]);
  return (
    <blockquote className="comment-quote">
      <span
        ref={ref}
        data-testid={draft ? 'comment-draft-target' : undefined}
        className={expanded ? undefined : 'is-clamped'}
      >
        {text}
      </span>
      {overflow && (
        <WorkspaceButton
          intent="ghost"
          size="small"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? (zh ? '收起' : 'Collapse') : zh ? '展开' : 'Expand'}
        </WorkspaceButton>
      )}
    </blockquote>
  );
}

export function CommentCard({
  thread,
  surface,
  locale,
  readonly,
  active,
  hidden,
  onLocate,
  onReattach,
  onDeleted,
  selection,
  fileLabel,
}: {
  thread: CommentThread;
  surface: CommentSurfaceProps;
  locale: Locale;
  readonly: boolean;
  active?: boolean;
  hidden?: boolean;
  onLocate?: () => void;
  onReattach?: () => Promise<void>;
  onDeleted?: () => void;
  selection?: { checked: boolean; onChange(value: boolean): void };
  fileLabel?: string;
}) {
  const zh = locale === 'zh';
  const [replying, setReplying] = useState(false);
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (replying) replyInput.current?.focus();
  }, [replying]);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteThread = surface.onDelete;
  const todo = commentKind(thread) === 'todo';
  const closed = thread.status === 'resolved';
  const location = surface.location?.(thread) ?? 'attached';
  const quote = originalCommentQuote(thread);
  const summary = commentAnchorSummary(
    thread.anchor,
    locale,
    surface.summarize,
  );
  const perform = async (action: () => Promise<void>) => {
    if (readonly || busy) return;
    setMore(false);
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(commentError(cause, locale));
    } finally {
      setBusy(false);
    }
  };

  const sendReply = () => {
    if (!reply.trim()) return;
    void perform(async () => {
      await surface.onReply(thread.id, reply.trim());
      setReply('');
      setReplying(false);
    });
  };
  return (
    <article
      className="comment-card"
      data-comment-id={thread.id}
      data-closed={closed}
      aria-current={active || undefined}
      hidden={hidden}
    >
      <div className="comments-panel__thread-heading">
        {selection && (
          <input
            type="checkbox"
            aria-label={zh ? '选择评论' : 'Select comment'}
            checked={selection.checked}
            onChange={(event) => selection.onChange(event.target.checked)}
          />
        )}
        {fileLabel && <strong>{fileLabel}</strong>}
        <small>{commentStatus(thread, locale)}</small>
        {onLocate && (
          <WorkspaceButton
            intent="ghost"
            size="small"
            disabled={
              !fileLabel && (location === 'stale' || location === 'detached')
            }
            onClick={onLocate}
          >
            {fileLabel
              ? zh
                ? '打开评论'
                : 'Open comment'
              : zh
                ? '定位内容'
                : 'Show content'}
          </WorkspaceButton>
        )}
      </div>
      {thread.anchor.kind === 'text' ? (
        <Quote text={summary} zh={zh} />
      ) : (
        <small>{summary}</small>
      )}
      {quote !== undefined &&
        (quote !== summary || location !== 'attached') && (
          <>
            <small>{zh ? '原文引用' : 'Original quote'}</small>
            <Quote text={quote} zh={zh} />
          </>
        )}
      {locationLabel(location, locale) && (
        <p role="status">{locationLabel(location, locale)}</p>
      )}
      {thread.messages.map((message) => (
        <div className="comments-panel__message" key={message.id}>
          <small>
            {message.role === 'agent' ? 'Agent' : zh ? '用户' : 'User'} ·{' '}
            <time dateTime={message.createdAt}>
              {new Date(message.createdAt).toLocaleString(
                zh ? 'zh-CN' : 'en-US',
              )}
            </time>
          </small>
          <p>{message.body}</p>
        </div>
      ))}
      {replying && (
        <textarea
          ref={replyInput}
          aria-label={zh ? '回复评论' : 'Reply to comment'}
          placeholder={zh ? '写下回复…' : 'Write a reply…'}
          value={reply}
          disabled={readonly || busy}
          onKeyDown={(event) => sendShortcut(event, sendReply)}
          onChange={(event) => setReply(event.target.value)}
        />
      )}
      <div className="comment-card__actions">
        {replying ? (
          <>
            <WorkspaceButton
              size="small"
              intent="primary"
              disabled={readonly || busy || !reply.trim()}
              onClick={sendReply}
            >
              {zh ? '回复' : 'Reply'}
            </WorkspaceButton>
            <WorkspaceButton
              intent="ghost"
              size="small"
              disabled={busy}
              onClick={() => setReplying(false)}
            >
              {zh ? '收起' : 'Collapse'}
            </WorkspaceButton>
          </>
        ) : (
          <WorkspaceButton
            intent="ghost"
            size="small"
            disabled={readonly || busy}
            onClick={() => setReplying(true)}
          >
            {reply ? (zh ? '继续回复' : 'Resume reply') : zh ? '回复' : 'Reply'}
          </WorkspaceButton>
        )}
        <WorkspaceButton
          intent="ghost"
          size="small"
          disabled={readonly || busy}
          onClick={() =>
            void perform(() =>
              surface.onStatus(thread.id, closed ? 'open' : 'resolved'),
            )
          }
        >
          {closed
            ? todo
              ? zh
                ? '标为待完成'
                : 'Mark as to do'
              : zh
                ? '取消归档'
                : 'Unarchive'
            : todo
              ? zh
                ? '标为完成'
                : 'Complete'
              : zh
                ? '归档'
                : 'Archive'}
        </WorkspaceButton>
        {surface.onAgent && (
          <WorkspaceButton
            intent="ghost"
            size="small"
            disabled={readonly || busy}
            onClick={() => surface.onAgent?.([thread.id])}
          >
            {zh ? '交给 Agent 修改' : 'Ask Agent to edit'}
          </WorkspaceButton>
        )}
        <div
          className="comment-card__more"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setMore(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && more) {
              event.stopPropagation();
              setMore(false);
              moreButton.current?.focus();
            }
          }}
        >
          <WorkspaceButton
            ref={moreButton}
            disabled={readonly || busy}
            intent="ghost"
            size="small"
            aria-label={zh ? '更多操作' : 'More actions'}
            aria-expanded={more}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              moreButton.current?.focus({ preventScroll: true });
              setMore(!more);
            }}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </WorkspaceButton>
          {more && (
            <div className="comment-card__options">
              <WorkspaceButton
                intent="ghost"
                size="small"
                disabled={readonly || busy}
                onClick={() =>
                  void perform(() =>
                    surface.onKind(thread.id, todo ? 'comment' : 'todo'),
                  )
                }
              >
                {todo
                  ? zh
                    ? '转为评论'
                    : 'Convert to comment'
                  : zh
                    ? '转为待办'
                    : 'Convert to todo'}
              </WorkspaceButton>
              {onReattach && (
                <WorkspaceButton
                  intent="ghost"
                  size="small"
                  disabled={readonly || busy}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void perform(onReattach)}
                >
                  {zh ? '重新关联目标' : 'Reattach target'}
                </WorkspaceButton>
              )}
              {deleteThread && (
                <WorkspaceButton
                  intent="ghost"
                  size="small"
                  danger
                  disabled={readonly || busy}
                  onClick={() => {
                    setError('');
                    setMore(false);
                    setConfirmDelete(true);
                  }}
                >
                  {zh ? '删除评论' : 'Delete comment'}
                </WorkspaceButton>
              )}
            </div>
          )}
        </div>
      </div>
      {confirmDelete && deleteThread ? (
        <WorkspaceActionConfirmation
          title={zh ? '删除这条评论？' : 'Delete this comment?'}
          message={
            zh
              ? '这条评论及其全部回复将被删除。'
              : 'The comment and all its replies will be deleted.'
          }
          confirm={zh ? '确认删除' : 'Confirm deletion'}
          cancel={zh ? '取消' : 'Cancel'}
          busy={busy}
          confirmDisabled={readonly}
          error={error}
          onConfirm={() =>
            void perform(async () => {
              await deleteThread(thread.id);
              setConfirmDelete(false);
              onDeleted?.();
            })
          }
          onClose={() => {
            setError('');
            setConfirmDelete(false);
          }}
        />
      ) : (
        error && <p role="alert">{error}</p>
      )}
    </article>
  );
}

export interface CommentActivation {
  threadIds: readonly string[];
}

/** Stays mounted when closed. A draft's target changes only on explicit reattachment. */
export function CommentsPanel({
  surface,
  locale = 'zh',
  readonly: editorReadonly = false,
  open,
  compose,
  activation,
  activeId,
  onActivate,
  onClose,
}: {
  surface: CommentSurfaceProps;
  locale?: Locale;
  readonly?: boolean;
  open: boolean;
  compose?: { anchor: CommentAnchor };
  activation?: CommentActivation;
  activeId?: string;
  onActivate(id: string | undefined): void;
  onClose(): void;
}) {
  const zh = locale === 'zh';
  const readonly = editorReadonly || surface.readonly === true;
  const [filter, setFilter] = useState<'all' | CommentStatus>('all');
  const [draft, setDraft] = useState('');
  const [draftAnchor, setDraftAnchor] = useState<CommentAnchor | null>(null);
  const [candidates, setCandidates] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusedAnchor = useRef<CommentAnchor | null | undefined>(undefined);
  const capture = () => surface.captureAnchor?.() ?? null;
  const begin = (anchor: CommentAnchor | null) => {
    if (readonly || busy) return;
    if (draft) return;
    if (!anchor) {
      setError(
        zh ? '当前选区无法关联。' : 'The current selection cannot be attached.',
      );
      return;
    }
    if (input.current !== document.activeElement)
      focusedAnchor.current = anchor;
    setDraftAnchor(anchor);
    setError('');
    input.current?.focus();
  };
  useEffect(() => {
    if (open && compose) begin(compose.anchor);
    // An explicit request is consumed once; a draft edit never retriggers it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compose]);
  useEffect(() => {
    if (!activation) return;
    setFilter('all');
    setCandidates(activation.threadIds.length > 1 ? activation.threadIds : []);
    onActivate(
      activation.threadIds.length === 1 ? activation.threadIds[0] : undefined,
    );
    if (list.current) list.current.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activation]);
  useEffect(() => {
    if (!open || !activeId || !list.current) return;
    const item = [
      ...list.current.querySelectorAll<HTMLElement>('[data-comment-id]'),
    ].find((node) => node.dataset['commentId'] === activeId);
    item?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId, open, filter, candidates]);

  const hasCandidates =
    candidates.length > 0 &&
    surface.threads.some(({ id }) => candidates.includes(id));
  const visible = (thread: CommentThread) =>
    (filter === 'all' || thread.status === filter) &&
    (!hasCandidates || candidates.includes(thread.id));
  const explicitlySelected = surface.threads.filter(
    (thread) => selected.includes(thread.id) && visible(thread),
  );
  const submit = async () => {
    const anchor = draftAnchor;
    if (!anchor || readonly || busy || !draft.trim()) return;
    setBusy(true);
    setError('');
    try {
      const id = await surface.onCreate(anchor, draft.trim());
      setDraft('');
      setDraftAnchor(null);
      focusedAnchor.current = undefined;
      setFilter('all');
      setCandidates([]);
      onActivate(id);
    } catch (cause) {
      setError(commentError(cause, locale));
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside
      className="comments-panel"
      aria-label={zh ? '评论' : 'Comments'}
      hidden={!open}
      data-testid="comments-panel"
    >
      <header>
        <strong>{zh ? '评论' : 'Comments'}</strong>
        <WorkspaceButton
          intent="ghost"
          size="small"
          aria-label={zh ? '关闭' : 'Close'}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </WorkspaceButton>
      </header>
      <nav aria-label={zh ? '评论状态' : 'Comment status'}>
        {(
          [
            ['all', '全部', 'All'],
            ['open', '进行中', 'Open'],
            ['resolved', '已结束', 'Closed'],
          ] as const
        ).map(([status, cn, en]) => (
          <WorkspaceButton
            intent="ghost"
            size="small"
            key={status}
            aria-pressed={filter === status && !hasCandidates}
            onClick={() => {
              setFilter(status);
              setCandidates([]);
            }}
          >
            {zh ? cn : en}
          </WorkspaceButton>
        ))}
      </nav>
      <div className="comments-panel__compose">
        {draftAnchor && (
          <Quote
            key={JSON.stringify(draftAnchor)}
            draft
            text={commentAnchorSummary(draftAnchor, locale, surface.summarize)}
            zh={zh}
          />
        )}
        <textarea
          ref={input}
          placeholder={zh ? '添加评论…' : 'Add a comment…'}
          onKeyDown={(event) => sendShortcut(event, () => void submit())}
          aria-label={zh ? '新评论' : 'New comment'}
          value={draft}
          disabled={readonly || busy}
          onPointerDown={() => {
            if (!draft && input.current !== document.activeElement)
              focusedAnchor.current = capture();
          }}
          onFocus={() => {
            if (!draft)
              setDraftAnchor(
                focusedAnchor.current === undefined
                  ? capture()
                  : focusedAnchor.current,
              );
            focusedAnchor.current = undefined;
          }}
          onChange={(event) => {
            if (!draft && !draftAnchor) setDraftAnchor(capture());
            setDraft(event.target.value);
            if (!event.target.value) setDraftAnchor(null);
          }}
        />
        <div className="comments-panel__send">
          {!!draft.trim() && (
            <WorkspaceButton
              intent="ghost"
              size="small"
              disabled={readonly || busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const anchor = capture();
                if (!anchor) {
                  setError(
                    zh
                      ? '当前选区无法关联。'
                      : 'The current selection cannot be attached.',
                  );
                  return;
                }
                setDraftAnchor(anchor);
                setError('');
              }}
            >
              {zh ? '关联当前选区' : 'Attach current selection'}
            </WorkspaceButton>
          )}
          <WorkspaceButton
            intent="primary"
            size="small"
            aria-label={zh ? '提交评论' : 'Submit comment'}
            title={zh ? '发送 (⌘/Ctrl + Enter)' : 'Send (⌘/Ctrl + Enter)'}
            disabled={readonly || busy || !draft.trim() || !draftAnchor}
            onClick={() => void submit()}
          >
            {zh ? '发送' : 'Send'}
            <ArrowUp size={14} aria-hidden="true" />
          </WorkspaceButton>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      {hasCandidates && (
        <small>{zh ? '此处的评论' : 'Comments at this location'}</small>
      )}
      {!readonly && surface.onAgent && explicitlySelected.length > 0 && (
        <WorkspaceButton
          onClick={() => {
            surface.onAgent?.(explicitlySelected.map(({ id }) => id));
            setSelected([]);
          }}
        >
          {zh
            ? '将所选评论交给 Agent'
            : 'Ask Agent to edit from selected comments'}
        </WorkspaceButton>
      )}
      <div className="comments-panel__threads" ref={list}>
        {surface.threads.map((thread) => (
          <CommentCard
            key={thread.id}
            thread={thread}
            surface={surface}
            readonly={readonly}
            locale={locale}
            active={thread.id === activeId}
            hidden={!visible(thread)}
            onLocate={() => {
              onActivate(thread.id);
              surface.reveal?.(thread);
            }}
            onDeleted={() => {
              if (activeId === thread.id) onActivate(undefined);
              setCandidates((ids) => ids.filter((id) => id !== thread.id));
              setSelected((ids) => ids.filter((id) => id !== thread.id));
            }}
            onReattach={
              surface.captureAnchor
                ? async () => {
                    const anchor = capture();
                    if (!anchor) throw new Error('TARGET_UNAVAILABLE');
                    await surface.onAnchor(thread.id, anchor);
                    onActivate(thread.id);
                  }
                : undefined
            }
            selection={
              !readonly && surface.onAgent
                ? {
                    checked: selected.includes(thread.id),
                    onChange: (checked) =>
                      setSelected((ids) =>
                        checked
                          ? [...ids, thread.id]
                          : ids.filter((id) => id !== thread.id),
                      ),
                  }
                : undefined
            }
          />
        ))}
      </div>
    </aside>
  );
}
