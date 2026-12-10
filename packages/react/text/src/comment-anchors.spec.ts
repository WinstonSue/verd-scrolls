import { describe, expect, it } from 'vitest';
import type { BoardTextNode, CommentThread } from '@w-sue/board-common';
import {
  captureTextCommentAnchor,
  reconcileTextComments,
  resolveTextCommentAnchor,
} from './comment-anchors';

const body = (): BoardTextNode => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'a' },
      content: [{ type: 'text', text: 'alpha' }],
    },
    {
      type: 'paragraph',
      attrs: { blockId: 'b' },
      content: [{ type: 'text', text: 'beta' }],
    },
  ],
});
const thread = (
  anchor: NonNullable<ReturnType<typeof captureTextCommentAnchor>>,
): CommentThread => ({
  id: 'review',
  anchor,
  status: 'open',
  messages: [
    {
      id: 'm',
      role: 'user',
      body: '修改此处',
      createdAt: '2026-12-03T00:00:00Z',
    },
  ],
});

describe('document comment anchors', () => {
  it('roundtrips a text range across stable paragraphs and preserves UTF-16 offsets', () => {
    const value = body();
    const anchor = captureTextCommentAnchor(value, { from: 3, to: 10 })!;
    expect(anchor).toMatchObject({
      from: { blockId: 'a', offset: 2 },
      to: { blockId: 'b', offset: 2 },
      quote: 'pha\nbe',
    });
    expect(resolveTextCommentAnchor(value, anchor)).toEqual({
      from: 3,
      to: 10,
    });
    const emoji: BoardTextNode = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'emoji' },
          content: [{ type: 'text', text: '😀ok' }],
        },
      ],
    };
    expect(captureTextCommentAnchor(emoji, { from: 1, to: 3 })?.quote).toBe(
      '😀',
    );
  });

  it('keeps the original thread inert after an external rewrite even when selected text repeats', () => {
    const value = body();
    const anchor = captureTextCommentAnchor(value, { from: 1, to: 6 })!;
    const rewritten = body();
    rewritten.content![0].content![0].text = 'alpha alpha';
    const result = reconcileTextComments(rewritten, [thread(anchor)])[0];
    expect(result.anchor).toMatchObject({ state: 'stale', quote: 'alpha' });
    expect(resolveTextCommentAnchor(rewritten, anchor)).toBeNull();
    expect(result.messages[0].body).toBe('修改此处');
  });

  it('never picks a missing or ambiguous stable identity and never reattaches stale comments', () => {
    const value = body();
    const anchor = captureTextCommentAnchor(value, { from: 1, to: 6 })!;
    const duplicate = body();
    duplicate.content![1].attrs = { blockId: 'a' };
    expect(captureTextCommentAnchor(duplicate, { from: 1, to: 6 })).toBeNull();
    expect(
      reconcileTextComments(duplicate, [thread(anchor)])[0].anchor,
    ).toMatchObject({ state: 'detached' });
    const missing = body();
    delete missing.content![0].attrs;
    expect(
      reconcileTextComments(missing, [thread(anchor)])[0].anchor,
    ).toMatchObject({ state: 'detached' });
    expect(
      reconcileTextComments(value, [thread({ ...anchor, state: 'stale' })])[0]
        .anchor,
    ).toMatchObject({ state: 'stale' });
  });
});
