import { getSchema } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import {
  type BoardTextNode,
  type CommentThread,
  type TextCommentAnchor,
  type TextCommentPoint,
} from '@w-sue/board-common';
import { createDocumentExtensions } from './constants/editor-config';

let schema: ReturnType<typeof getSchema> | undefined;
const documentNode = (content: BoardTextNode) =>
  (schema ??= getSchema(createDocumentExtensions())).nodeFromJSON(content);

function blocks(doc: Node) {
  const found = new Map<string, { node: Node; pos: number } | null>();
  doc.descendants((node, pos) => {
    const id: unknown = node.attrs['blockId'];
    if (typeof id === 'string' && id)
      found.set(id, found.has(id) ? null : { node, pos });
  });
  return found;
}

const blockSignature = (node: Node) => JSON.stringify(node.toJSON());

function pointAt(doc: Node, pos: number): TextCommentPoint | null {
  const resolved = doc.resolve(pos);
  if (!resolved.parent.inlineContent) return null;
  const indexed = blocks(doc);
  for (let depth = resolved.depth; depth > 0; depth--) {
    const blockId: unknown = resolved.node(depth).attrs['blockId'];
    if (typeof blockId !== 'string' || !blockId) continue;
    if (!indexed.get(blockId)) return null;
    return { blockId, offset: pos - resolved.start(depth) };
  }
  return null;
}

/** Captures only explicit text ranges; never snaps to a nearby selection. */
export function captureTextCommentAnchorFromNode(
  doc: Node,
  range: { from: number; to: number },
): TextCommentAnchor | null {
  if (
    !Number.isSafeInteger(range.from) ||
    !Number.isSafeInteger(range.to) ||
    range.from < 0 ||
    range.to > doc.content.size ||
    range.from >= range.to
  )
    return null;
  const from = pointAt(doc, range.from);
  const to = pointAt(doc, range.to);
  if (!from || !to) return null;
  const quote = doc.textBetween(range.from, range.to, '\n', '\uFFFC');
  if (!quote) return null;
  const indexed = blocks(doc);
  const hashes: [string, string][] = [];
  let ambiguous = false;
  doc.nodesBetween(range.from, range.to, (node) => {
    const id: unknown = node.attrs['blockId'];
    if (typeof id !== 'string' || !id) return;
    if (!indexed.get(id)) ambiguous = true;
    else hashes.push([id, blockSignature(node)]);
  });
  for (const point of [from, to]) {
    const block = indexed.get(point.blockId);
    if (!block) return null;
    hashes.push([point.blockId, blockSignature(block.node)]);
  }
  return ambiguous
    ? null
    : {
        kind: 'text',
        from,
        to,
        quote,
        originalQuote: quote,
        blockHashes: Object.fromEntries(hashes),
        state: 'attached',
      };
}

export function captureTextCommentAnchor(
  content: BoardTextNode,
  range: { from: number; to: number },
): TextCommentAnchor | null {
  try {
    return captureTextCommentAnchorFromNode(documentNode(content), range);
  } catch {
    return null;
  }
}

function rawRange(doc: Node, anchor: TextCommentAnchor) {
  const indexed = blocks(doc);
  const locate = (point: TextCommentPoint) => {
    const block = indexed.get(point.blockId);
    if (!block || point.offset > block.node.content.size) return null;
    const pos = block.pos + 1 + point.offset;
    return doc.resolve(pos).parent.inlineContent ? pos : null;
  };
  const from = locate(anchor.from);
  const to = locate(anchor.to);
  return from !== null && to !== null && from < to ? { from, to } : null;
}

export function resolveTextCommentAnchorFromNode(
  doc: Node,
  anchor: TextCommentAnchor,
): { from: number; to: number } | null {
  if (anchor.state !== 'attached') return null;
  const range = rawRange(doc, anchor);
  if (!range) return null;
  const indexed = blocks(doc);
  if (
    !Object.keys(anchor.blockHashes).length ||
    Object.entries(anchor.blockHashes).some(([id, signature]) => {
      const block = indexed.get(id);
      return !block || blockSignature(block.node) !== signature;
    }) ||
    doc.textBetween(range.from, range.to, '\n', '\uFFFC') !== anchor.quote
  )
    return null;
  return range;
}

export function resolveTextCommentAnchor(
  content: BoardTextNode,
  anchor: TextCommentAnchor,
): { from: number; to: number } | null {
  try {
    return resolveTextCommentAnchorFromNode(documentNode(content), anchor);
  } catch {
    return null;
  }
}

/** External writers have no trusted transaction mapping: keep uncertain targets inert. */
export function reconcileTextComments(
  content: BoardTextNode,
  comments: readonly CommentThread[],
): CommentThread[] {
  let doc: Node;
  try {
    doc = documentNode(content);
  } catch {
    return comments.map((thread): CommentThread =>
      thread.anchor.kind === 'text'
        ? { ...thread, anchor: { ...thread.anchor, state: 'detached' } }
        : thread,
    );
  }
  const indexed = blocks(doc);
  return comments.map((thread): CommentThread => {
    const anchor = thread.anchor;
    if (anchor.kind !== 'text' || anchor.state !== 'attached') return thread;
    if (resolveTextCommentAnchorFromNode(doc, anchor)) return thread;
    const state =
      indexed.get(anchor.from.blockId) && indexed.get(anchor.to.blockId)
        ? 'stale'
        : 'detached';
    return { ...thread, anchor: { ...anchor, state } };
  });
}
