import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { Node } from '@tiptap/pm/model';
import type { Mapping } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { CommentThread } from '@w-sue/board-common';
import {
  captureTextCommentAnchorFromNode,
  resolveTextCommentAnchorFromNode,
} from '../../comment-anchors';
import {
  blockOrderMapping,
  mappedBlockOrderPosition,
  type BlockOrderMapping,
} from './document-block-order';

interface CommentState {
  comments: readonly CommentThread[];
  activeId?: string;
  ranges: ReadonlyMap<string, { from: number; to: number }>;
}

export const documentCommentsKey = new PluginKey<CommentState>(
  'document-comments',
);
export const activeDocumentComment = 'verd-active-document-comment';
export const syncDocumentComments = 'verd-document-comments-sync';

/** Replacements own their new text; map boundaries alone cannot prove an old target survived. */
function retainsCommentContent(
  doc: Node,
  range: { from: number; to: number },
  mapping: Mapping,
) {
  let survivors: { from: number; to: number }[] = [];
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (node.isLeaf)
      survivors.push({
        from: Math.max(range.from, pos),
        to: Math.min(range.to, pos + node.nodeSize),
      });
  });
  for (const map of mapping.maps) {
    const changes: { from: number; to: number }[] = [];
    map.forEach((from, to) => changes.push({ from, to }));
    survivors = survivors.flatMap((segment) => {
      const unchanged: { from: number; to: number }[] = [];
      let cursor = segment.from;
      for (const change of changes) {
        if (change.to < cursor || change.from > segment.to) continue;
        if (change.from > cursor)
          unchanged.push({
            from: cursor,
            to: Math.min(change.from, segment.to),
          });
        cursor = Math.max(cursor, change.to);
        if (cursor >= segment.to) break;
      }
      if (cursor < segment.to) unchanged.push({ from: cursor, to: segment.to });
      return unchanged
        .map((part) => ({
          from: map.map(part.from, 1),
          to: map.map(part.to, -1),
        }))
        .filter((part) => part.from < part.to);
    });
    if (!survivors.length) return false;
  }
  return survivors.length > 0;
}

/** Called after appendTransaction has normalized split/pasted block identities. */
export function documentCommentsForState(
  state: EditorState,
): readonly CommentThread[] {
  const current = documentCommentsKey.getState(state);
  return (current?.comments ?? []).map((thread): CommentThread => {
    if (thread.anchor.kind !== 'text' || thread.anchor.state !== 'attached')
      return thread;
    const range = current?.ranges.get(thread.id);
    const anchor = range && captureTextCommentAnchorFromNode(state.doc, range);
    return {
      ...thread,
      anchor: anchor
        ? {
            ...anchor,
            originalQuote: thread.anchor.originalQuote ?? thread.anchor.quote,
          }
        : { ...thread.anchor, state: 'detached' },
    };
  });
}

/** Map metadata with every editor transaction, including appended stable block IDs. */
export const DocumentComments = Extension.create<{
  comments(): readonly CommentThread[];
}>({
  name: 'documentComments',
  addOptions: () => ({ comments: () => [] }),
  addProseMirrorPlugins() {
    const initial = this.options.comments;
    return [
      new Plugin<CommentState>({
        key: documentCommentsKey,
        state: {
          init: (_, state) => {
            const comments = initial();
            const ranges = new Map<string, { from: number; to: number }>();
            for (const thread of comments) {
              if (thread.anchor.kind !== 'text') continue;
              const range = resolveTextCommentAnchorFromNode(
                state.doc,
                thread.anchor,
              );
              if (range) ranges.set(thread.id, range);
            }
            return { comments, ranges };
          },
          apply(tr, previous, old) {
            const sync = tr.getMeta(syncDocumentComments) as
              readonly CommentThread[] | undefined;
            const active = tr.getMeta(activeDocumentComment) as
              string | null | undefined;
            const activeId =
              active === undefined ? previous.activeId : (active ?? undefined);
            if (sync !== undefined) {
              const ranges = new Map<string, { from: number; to: number }>();
              for (const thread of sync) {
                if (thread.anchor.kind !== 'text') continue;
                const range = resolveTextCommentAnchorFromNode(
                  tr.doc,
                  thread.anchor,
                );
                if (range) ranges.set(thread.id, range);
              }
              return { comments: sync, ranges, activeId };
            }
            if (!tr.docChanged)
              return active === undefined
                ? previous
                : { ...previous, activeId };
            const order = tr.getMeta(blockOrderMapping) as
              BlockOrderMapping | undefined;
            const ranges = new Map<string, { from: number; to: number }>();
            const comments = previous.comments.map((thread): CommentThread => {
              const anchor = thread.anchor;
              if (anchor.kind !== 'text' || anchor.state !== 'attached')
                return thread;
              const range = previous.ranges.get(thread.id);
              if (!range)
                return {
                  ...thread,
                  anchor: { ...anchor, state: 'stale' },
                };
              if (!order && !retainsCommentContent(old.doc, range, tr.mapping))
                return { ...thread, anchor: { ...anchor, state: 'detached' } };
              const from = order
                ? mappedBlockOrderPosition(order, range.from)
                : tr.mapping.map(range.from, 1);
              const to = order
                ? mappedBlockOrderPosition(order, range.to)
                : tr.mapping.map(range.to, -1);
              const next = captureTextCommentAnchorFromNode(tr.doc, {
                from,
                to,
              });
              if (from < to && from >= 0 && to <= tr.doc.content.size)
                ranges.set(thread.id, { from, to });
              return {
                ...thread,
                anchor: next
                  ? {
                      ...next,
                      originalQuote: anchor.originalQuote ?? anchor.quote,
                    }
                  : ranges.has(thread.id)
                    ? anchor
                    : { ...anchor, state: 'detached' },
              };
            });
            return { comments, ranges, activeId };
          },
        },
        props: {
          decorations(state) {
            const marks: Decoration[] = [];
            for (const thread of documentCommentsForState(state)) {
              if (thread.anchor.kind !== 'text') continue;
              const range = resolveTextCommentAnchorFromNode(
                state.doc,
                thread.anchor,
              );
              if (range)
                marks.push(
                  Decoration.inline(range.from, range.to, {
                    class:
                      documentCommentsKey.getState(state)?.activeId ===
                      thread.id
                        ? 'document-comment-range is-active'
                        : 'document-comment-range',
                    'data-comment-id': thread.id,
                  }),
                );
            }
            return DecorationSet.create(state.doc, marks);
          },
        },
      }),
    ];
  },
});
