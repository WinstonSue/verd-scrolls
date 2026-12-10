/** Comments are file metadata, never part of the visible document body. */
export type CommentRole = 'user' | 'agent';
export type CommentKind = 'comment' | 'todo';
export type CommentStatus = 'open' | 'resolved';

export interface CommentMessage {
  id: string;
  role: CommentRole;
  body: string;
  createdAt: string;
}

export interface TextCommentPoint {
  blockId: string;
  /** UTF-16 ProseMirror content offset inside the addressed block. */
  offset: number;
}

export interface TextCommentAnchor {
  kind: 'text';
  from: TextCommentPoint;
  to: TextCommentPoint;
  /** Current selected text, used with block baselines to validate the location. */
  quote: string;
  /** Creation-time quote; older files fall back to quote until their next edit. */
  originalQuote?: string;
  /** Serialized block content baselines; no DOM or editor dependency. */
  blockHashes: Record<string, string>;
  state: 'attached' | 'stale' | 'detached';
}

export type CommentAnchor =
  { kind: 'file' } | { kind: 'cells'; cellIds: string[] } | TextCommentAnchor;

export interface CommentThread {
  id: string;
  anchor: CommentAnchor;
  status: CommentStatus;
  kind?: CommentKind;
  /** Creation-time quote retained when a user explicitly replaces the target. */
  originalQuote?: string;
  messages: CommentMessage[];
}

export const commentKind = (thread: CommentThread): CommentKind =>
  thread.kind ?? 'comment';

export const originalCommentQuote = (thread: CommentThread) =>
  thread.originalQuote ??
  (thread.anchor.kind === 'text'
    ? (thread.anchor.originalQuote ?? thread.anchor.quote)
    : undefined);

export function withCommentAnchor(
  thread: CommentThread,
  anchor: CommentAnchor,
): CommentThread {
  const originalQuote = originalCommentQuote(thread);
  return {
    ...thread,
    anchor: structuredClone(anchor),
    ...(originalQuote === undefined ? {} : { originalQuote }),
  };
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const point = (value: unknown): value is TextCommentPoint =>
  record(value) &&
  id(value['blockId']) &&
  typeof value['offset'] === 'number' &&
  Number.isSafeInteger(value['offset']) &&
  value['offset'] >= 0;

export const isCommentAnchor = (value: unknown): value is CommentAnchor => {
  if (!record(value)) return false;
  if (value['kind'] === 'file') return true;
  if (value['kind'] === 'cells')
    return (
      Array.isArray(value['cellIds']) &&
      value['cellIds'].length > 0 &&
      value['cellIds'].every(id) &&
      new Set(value['cellIds']).size === value['cellIds'].length
    );
  return (
    value['kind'] === 'text' &&
    point(value['from']) &&
    point(value['to']) &&
    typeof value['quote'] === 'string' &&
    (value['originalQuote'] === undefined ||
      typeof value['originalQuote'] === 'string') &&
    record(value['blockHashes']) &&
    Object.entries(value['blockHashes']).every(
      ([key, hash]) => id(key) && typeof hash === 'string',
    ) &&
    ['attached', 'stale', 'detached'].includes(String(value['state']))
  );
};

export const isCommentMessage = (value: unknown): value is CommentMessage =>
  record(value) &&
  id(value['id']) &&
  (value['role'] === 'user' || value['role'] === 'agent') &&
  typeof value['body'] === 'string' &&
  !!value['body'].trim() &&
  typeof value['createdAt'] === 'string' &&
  Number.isFinite(Date.parse(value['createdAt']));

export const isCommentThread = (value: unknown): value is CommentThread =>
  record(value) &&
  id(value['id']) &&
  isCommentAnchor(value['anchor']) &&
  (value['kind'] === undefined ||
    value['kind'] === 'comment' ||
    value['kind'] === 'todo') &&
  (value['originalQuote'] === undefined ||
    typeof value['originalQuote'] === 'string') &&
  (value['status'] === 'open' || value['status'] === 'resolved') &&
  Array.isArray(value['messages']) &&
  value['messages'].length > 0 &&
  value['messages'].every(isCommentMessage) &&
  new Set(value['messages'].map((message) => message.id)).size ===
    value['messages'].length;

export const isCommentThreads = (value: unknown): value is CommentThread[] =>
  Array.isArray(value) &&
  value.every(isCommentThread) &&
  new Set(value.map((thread) => thread.id)).size === value.length;

/** File/block identities are local; copied cell targets follow the cell remap. */
export function remapCommentThreads(
  comments: readonly CommentThread[],
  ids: ReadonlyMap<string, string>,
  createId?: () => string,
): CommentThread[] {
  return comments.map((thread) => ({
    ...thread,
    id: createId?.() ?? thread.id,
    anchor:
      thread.anchor.kind === 'cells'
        ? {
            kind: 'cells',
            cellIds: thread.anchor.cellIds.map(
              (cellId) => ids.get(cellId) ?? cellId,
            ),
          }
        : structuredClone(thread.anchor),
    messages: thread.messages.map((message) => ({
      ...message,
      id: createId?.() ?? message.id,
    })),
  }));
}
