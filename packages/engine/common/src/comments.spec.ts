import { describe, expect, it } from 'vitest';
import {
  isCommentThreads,
  isCommentAnchor,
  remapCommentThreads,
  type CommentThread,
} from './comments';

const thread = (): CommentThread => ({
  id: 'thread',
  anchor: { kind: 'cells', cellIds: ['shape'] },
  status: 'open',
  messages: [
    {
      id: 'message',
      role: 'user',
      body: '调整这里',
      createdAt: '2026-12-03T00:00:00.000Z',
    },
  ],
});

describe('file comments', () => {
  it('accepts legacy text quotes and validates the optional creation-time quote', () => {
    const anchor = {
      kind: 'text',
      from: { blockId: 'paragraph', offset: 0 },
      to: { blockId: 'paragraph', offset: 4 },
      quote: 'text',
      blockHashes: { paragraph: '{}' },
      state: 'attached',
    };
    expect(isCommentAnchor(anchor)).toBe(true);
    expect(isCommentAnchor({ ...anchor, originalQuote: 'original text' })).toBe(
      true,
    );
    expect(isCommentAnchor({ ...anchor, originalQuote: 17 })).toBe(false);
  });

  it('rejects duplicate identities, blank messages, invalid roles and malformed ranges', () => {
    const value = thread();
    expect(isCommentThreads([value])).toBe(true);
    expect(isCommentThreads([value, value])).toBe(false);
    expect(
      isCommentThreads([
        { ...value, messages: [...value.messages, ...value.messages] },
      ]),
    ).toBe(false);
    expect(
      isCommentThreads([
        { ...value, messages: [{ ...value.messages[0], body: '  ' }] },
      ]),
    ).toBe(false);
    expect(
      isCommentThreads([
        { ...value, messages: [{ ...value.messages[0], role: 'system' }] },
      ]),
    ).toBe(false);
    expect(
      isCommentThreads([
        {
          ...value,
          anchor: { kind: 'text', from: { blockId: 'p', offset: -1 } },
        },
      ]),
    ).toBe(false);
  });

  it('copies messages independently and remaps cell targets without changing the source', () => {
    const original = thread();
    let next = 0;
    const copied = remapCommentThreads(
      [original],
      new Map([['shape', 'copied-shape']]),
      () => `copy-${++next}`,
    )[0];
    expect(copied).toMatchObject({
      id: 'copy-1',
      anchor: { cellIds: ['copied-shape'] },
      messages: [{ id: 'copy-2', body: '调整这里' }],
    });
    expect(original.anchor).toEqual({ kind: 'cells', cellIds: ['shape'] });
    expect(copied.messages[0]).not.toBe(original.messages[0]);
  });
});
