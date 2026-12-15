import {
  isWorkspaceFile,
  workspaceFileId,
  type LocalAgentTask,
  type WorkspaceFile,
} from '@w-sue/verd-board-workspace';
import { parseOperations } from './schema';
import { selectedComments } from './comment-context';
import type { NativeSnapshot } from './node/workspace-lock';
import type { PreparedBatch } from './types';

/** A comment action is restricted to the file and threads the user selected. */
export function checkedCommentOperations(
  snapshot: NativeSnapshot,
  task: LocalAgentTask,
  value: unknown,
) {
  const operations = parseOperations(value);
  const target = task.target;
  if (!target || !('fileId' in target) || !target.commentIds)
    return { operations, commentIds: [] };
  const file = snapshot.entries.find(
    (entry) =>
      isWorkspaceFile(entry.file) &&
      workspaceFileId(entry.file) === target.fileId,
  )?.file;
  if (!isWorkspaceFile(file)) throw new Error('TARGET_UNAVAILABLE');
  selectedComments(file, target.commentIds);
  const forbidden = new Set([
    'file.create',
    'file.copy',
    'file.move',
    'file.remove',
    'file.import',
    'pattern.instantiate',
    'mermaid.import',
    'elements.move',
    'comment.create',
    'comment.setStatus',
    'comment.setKind',
    'comment.setAnchor',
  ]);
  for (const operation of operations) {
    if (
      forbidden.has(operation.type) ||
      !('fileId' in operation) ||
      operation.fileId !== target.fileId
    )
      throw new Error(
        'COMMENT_SCOPE_VIOLATION: change only the selected file and preserve review metadata',
      );
    if (
      operation.type === 'comment.reply' &&
      !target.commentIds.includes(operation.commentId)
    )
      throw new Error(
        'COMMENT_SCOPE_VIOLATION: reply only to selected threads',
      );
    if (
      operation.type === 'file.replace' &&
      operation.file.format !== 'verd-markdown' &&
      file.format !== 'verd-markdown' &&
      operation.file.comments !== undefined &&
      JSON.stringify(operation.file.comments) !== JSON.stringify(file.comments)
    )
      throw new Error(
        'COMMENT_SCOPE_VIOLATION: preserve threads and use comment.reply',
      );
  }
  return { operations, commentIds: target.commentIds };
}

/** Only replies surviving in the final candidate can satisfy the user's review requirement. */
export function unhandledCommentReplies(
  snapshot: NativeSnapshot,
  task: LocalAgentTask,
  plan: Pick<PreparedBatch, 'files' | 'removeIds'>,
): string[] {
  const target = task.target;
  if (!target || !('fileId' in target) || !target.commentIds) return [];
  const before = snapshot.entries.find(
    (entry) =>
      isWorkspaceFile(entry.file) &&
      workspaceFileId(entry.file) === target.fileId,
  )?.file;
  if (!isWorkspaceFile(before)) throw new Error('TARGET_UNAVAILABLE');
  const threads = selectedComments(before, target.commentIds);
  const after: WorkspaceFile | undefined = plan.removeIds.includes(
    target.fileId,
  )
    ? undefined
    : (plan.files.find((entry) => workspaceFileId(entry.file) === target.fileId)
        ?.file ?? before);
  return threads
    .filter((thread) => {
      const afterComments =
        after && after.format !== 'verd-markdown' ? after.comments : undefined;
      const finalThread = afterComments?.find(
        (candidate) => candidate.id === thread.id,
      );
      if (
        !finalThread ||
        finalThread.status !== thread.status ||
        finalThread.kind !== thread.kind
      )
        return true;
      const previousIds = new Set(thread.messages.map((message) => message.id));
      return !finalThread.messages.some(
        (message) =>
          !previousIds.has(message.id) &&
          message.role === 'agent' &&
          !!message.body.trim(),
      );
    })
    .map((thread) => thread.id);
}
