import {
  commentKind,
  originalCommentQuote,
  deriveBoardTextPlainText,
  isBoardTextDocument,
  type CommentThread,
} from '@w-sue/board-common';
import { resolveTextCommentAnchor } from '@w-sue/board-react-text/schema';
import type { WorkspaceFile } from '@w-sue/verd-board-workspace';
import { isNodeCell, isEdgeCell, type Cell } from '@w-sue/board-core';

const cellText = (cell: Cell | undefined) => {
  if (isNodeCell(cell)) {
    const text = cell.content?.text;
    return isBoardTextDocument(text)
      ? deriveBoardTextPlainText(text.content)
      : (cell.content?.label ?? cell.name ?? '');
  }
  return isEdgeCell(cell)
    ? (cell.labels?.map((label) => label.text).join('\n') ?? '')
    : '';
};

/** Reference data for both CLI inspection and Agent handoffs. */
export function inspectComments(file: WorkspaceFile, cellId?: string) {
  if (file.format === 'verd-markdown') return [];
  return (file.comments ?? [])
    .filter(
      (thread) =>
        !cellId ||
        thread.anchor.kind === 'file' ||
        (thread.anchor.kind === 'cells' &&
          thread.anchor.cellIds.includes(cellId)),
    )
    .map((stored) => {
      const thread = { ...stored, kind: commentKind(stored) };
      const quote = originalCommentQuote(thread);
      const anchor = thread.anchor;
      if (anchor.kind === 'file')
        return { ...thread, quote, anchorState: 'attached' as const };
      if (anchor.kind === 'text') {
        const range =
          file.format === 'verd-document'
            ? resolveTextCommentAnchor(file.text.content, anchor)
            : null;
        return {
          ...thread,
          anchorState: range
            ? 'attached'
            : anchor.state === 'stale'
              ? 'stale'
              : 'detached',
          range,
          quote,
        };
      }
      const cells = anchor.cellIds.map((id) => {
        const cell =
          file.format === 'verd-frame'
            ? id === file.frame.id
              ? file.frame
              : file.cells[id]
            : undefined;
        return { id, missing: !cell, text: cellText(cell) };
      });
      return {
        ...thread,
        quote,
        anchorState: cells.every((cell) => cell.missing)
          ? 'detached'
          : cells.some((cell) => cell.missing)
            ? 'partial'
            : 'attached',
        cells,
      };
    });
}

export function selectedComments(
  file: WorkspaceFile,
  ids: readonly string[],
): CommentThread[] {
  if (file.format === 'verd-markdown') throw new Error('TARGET_CHANGED');
  if (!ids.length || new Set(ids).size !== ids.length)
    throw new Error('INVALID_TARGET');
  return ids.map((id) => {
    const matches = file.comments?.filter((thread) => thread.id === id) ?? [];
    if (matches.length !== 1) throw new Error('TARGET_CHANGED');
    return matches[0];
  });
}
