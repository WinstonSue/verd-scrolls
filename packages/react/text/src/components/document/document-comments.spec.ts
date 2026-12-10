// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import type { CommentThread, TextCommentAnchor } from '@w-sue/board-common';
import { createDocumentExtensions } from '../../constants/editor-config';
import {
  captureTextCommentAnchorFromNode,
  resolveTextCommentAnchorFromNode,
} from '../../comment-anchors';
import {
  activeDocumentComment,
  documentCommentsForState,
  syncDocumentComments,
} from './document-comments';
import { blockOrderMapping, planBlockOrder } from './document-block-order';

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()));
const makeEditor = () => {
  const editor = new Editor({
    extensions: createDocumentExtensions(),
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'a' },
          content: [{ type: 'text', text: 'abcdef' }],
        },
        {
          type: 'paragraph',
          attrs: { blockId: 'b' },
          content: [{ type: 'text', text: 'other' }],
        },
      ],
    },
  });
  editors.push(editor);
  const anchor = captureTextCommentAnchorFromNode(editor.state.doc, {
    from: 2,
    to: 5,
  })!;
  const comments: CommentThread[] = [
    {
      id: 'review',
      anchor,
      status: 'open',
      messages: [
        {
          id: 'm',
          role: 'user',
          body: '请修改',
          createdAt: '2026-12-03T00:00:00Z',
        },
      ],
    },
  ];
  editor.view.dispatch(editor.state.tr.setMeta(syncDocumentComments, comments));
  return editor;
};
const current = (editor: Editor) =>
  documentCommentsForState(editor.state)[0].anchor as TextCommentAnchor;

describe('comment transaction mapping', () => {
  it('keeps a completed todo visible and highlights its exact range when activated', () => {
    const editor = makeEditor();
    const [thread] = documentCommentsForState(editor.state);
    editor.view.dispatch(
      editor.state.tr
        .setMeta(syncDocumentComments, [
          { ...thread, kind: 'todo', status: 'resolved' },
        ])
        .setMeta(activeDocumentComment, thread.id),
    );
    expect(
      editor.view.dom.querySelector('.document-comment-range.is-active')
        ?.textContent,
    ).toBe('bcd');
    editor.view.dispatch(editor.state.tr.setMeta(activeDocumentComment, null));
    const mark = editor.view.dom.querySelector('.document-comment-range');
    expect(mark?.getAttribute('data-comment-id')).toBe(thread.id);
    expect(mark?.classList.contains('is-active')).toBe(false);
    expect(documentCommentsForState(editor.state)[0]).toMatchObject({
      kind: 'todo',
      status: 'resolved',
    });
  });

  it('detaches an entirely replaced range instead of attaching the replacement text', () => {
    const editor = makeEditor();
    editor.view.dispatch(editor.state.tr.insertText('Replacement', 2, 5));
    expect(current(editor)).toMatchObject({
      state: 'detached',
      quote: 'bcd',
      originalQuote: 'bcd',
    });
    expect(
      resolveTextCommentAnchorFromNode(editor.state.doc, current(editor)),
    ).toBeNull();
    expect(editor.view.dom.querySelector('.document-comment-range')).toBeNull();
  });

  it('retains a range when separate boundary edits leave some of its original text', () => {
    const editor = makeEditor();
    editor.view.dispatch(
      editor.state.tr.insertText('B', 2, 3).insertText('D', 4, 5),
    );
    expect(current(editor)).toMatchObject({
      state: 'attached',
      quote: 'BcD',
      originalQuote: 'bcd',
    });
  });

  it('does not treat newly inserted text as surviving original content in a multi-step replacement', () => {
    const editor = makeEditor();
    editor.view.dispatch(
      editor.state.tr.insertText('X', 3).delete(2, 3).delete(3, 5),
    );
    expect(editor.state.doc.firstChild?.textContent).toBe('aXef');
    expect(current(editor)).toMatchObject({
      state: 'detached',
      quote: 'bcd',
      originalQuote: 'bcd',
    });
  });

  it('keeps the creation quote after editing and deleting the selected content', () => {
    const editor = makeEditor();
    // Old comments without originalQuote acquire their baseline before editing.
    const legacy = documentCommentsForState(editor.state).map((thread) => {
      if (thread.anchor.kind !== 'text') return thread;
      const { originalQuote: _originalQuote, ...anchor } = thread.anchor;
      return { ...thread, anchor };
    });
    editor.view.dispatch(editor.state.tr.setMeta(syncDocumentComments, legacy));
    editor.view.dispatch(editor.state.tr.insertText('Y', 3, 4));
    const changed = current(editor);
    expect(changed).toMatchObject({
      state: 'attached',
      quote: 'bYd',
      originalQuote: 'bcd',
    });
    const range = resolveTextCommentAnchorFromNode(editor.state.doc, changed)!;
    editor.view.dispatch(editor.state.tr.delete(range.from, range.to));
    expect(current(editor)).toMatchObject({
      state: 'detached',
      quote: 'bYd',
      originalQuote: 'bcd',
    });
  });

  it('tracks typing inside the range and excludes insertions at either boundary', () => {
    const editor = makeEditor();
    editor.view.dispatch(editor.state.tr.insertText('X', 2));
    expect(current(editor).quote).toBe('bcd');
    expect(
      resolveTextCommentAnchorFromNode(editor.state.doc, current(editor)),
    ).toEqual({ from: 3, to: 6 });
    editor.view.dispatch(editor.state.tr.insertText('Z', 6));
    expect(current(editor).quote).toBe('bcd');
    editor.view.dispatch(editor.state.tr.insertText('Y', 4));
    expect(current(editor).quote).toBe('bYcd');
  });

  it('survives split and join after appended transactions repair duplicate block IDs', () => {
    const editor = makeEditor();
    editor.view.dispatch(editor.state.tr.split(3));
    const split = current(editor);
    expect(split.state).toBe('attached');
    expect(split.quote).toBe('b\ncd');
    expect(split.from.blockId).not.toBe(split.to.blockId);
    editor.view.dispatch(editor.state.tr.join(4));
    expect(current(editor)).toMatchObject({ state: 'attached', quote: 'bcd' });
    expect(current(editor).from.blockId).toBe(current(editor).to.blockId);
  });

  it('follows explicit block-order mappings and keeps deleted targets readable without relocating', () => {
    const editor = makeEditor();
    const plan = planBlockOrder(editor.state.doc, 0, 1)!;
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(plan.from, plan.to, plan.content)
        .setMeta(blockOrderMapping, plan.positionsAfter),
    );
    const moved = current(editor);
    expect(moved).toMatchObject({
      state: 'attached',
      quote: 'bcd',
      from: { blockId: 'a' },
    });
    const range = resolveTextCommentAnchorFromNode(editor.state.doc, moved)!;
    editor.view.dispatch(editor.state.tr.delete(range.from, range.to));
    expect(current(editor)).toMatchObject({ state: 'detached', quote: 'bcd' });
    expect(
      resolveTextCommentAnchorFromNode(editor.state.doc, current(editor)),
    ).toBeNull();
    expect(documentCommentsForState(editor.state)[0].messages[0].body).toBe(
      '请修改',
    );
  });
});
