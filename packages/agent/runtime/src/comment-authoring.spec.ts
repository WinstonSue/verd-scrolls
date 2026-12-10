import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDocumentFile } from '@w-sue/verd-board-workspace';
import { captureTextCommentAnchor } from '@w-sue/board-react-text/schema';
import { runOperations } from './operations';
import {
  checkedCommentOperations,
  unhandledCommentReplies,
} from './comment-task';
import { prepareAuthoringBatch } from './authoring';
import { inspectComments } from './comment-context';
import { runCli } from './cli';
import { readNativeSnapshot } from './node/workspace-lock';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots
      .splice(0)
      .map((root) => fs.rm(root, { recursive: true, force: true })),
  );
});
const document = () => {
  const file = createDocumentFile('doc', 'Review');
  file.text.content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'first' },
        content: [{ type: 'text', text: 'Draft wording' }],
      },
    ],
  };
  file.text.plainText = 'Draft wording';
  return file;
};

it('keeps text feedback and its original quote when Agent block replacement invalidates the anchor', () => {
  const file = document();
  const anchor = captureTextCommentAnchor(file.text.content, {
    from: 1,
    to: 6,
  });
  if (!anchor) throw new Error('Missing test anchor');
  const result = runOperations(
    [{ path: 'doc.verd-doc.json', file }],
    [
      {
        type: 'comment.create',
        fileId: 'doc',
        id: 'feedback',
        anchor,
        body: 'Clarify this',
      },
      {
        type: 'document.splice',
        fileId: 'doc',
        index: 0,
        deleteCount: 1,
        blocks: [
          {
            type: 'paragraph',
            attrs: { blockId: 'first' },
            content: [{ type: 'text', text: 'Clear wording' }],
          },
        ],
      },
      {
        type: 'comment.reply',
        fileId: 'doc',
        commentId: 'feedback',
        body: 'Clarified the first sentence.',
      },
    ],
  ).entries[0].file;
  expect(result.comments?.[0]).toMatchObject({
    status: 'open',
    anchor: { state: 'stale', quote: 'Draft' },
    messages: [
      { role: 'agent', body: 'Clarify this' },
      { role: 'agent', body: 'Clarified the first sentence.' },
    ],
  });
  expect(file.comments).toBeUndefined();
});

it('preserves canvas threads through layout and element removal and reports detached targets', () => {
  const result = runOperations(
    [],
    [
      {
        type: 'file.create',
        id: 'board',
        kind: 'whiteboard',
        title: 'Board',
        path: 'board.verd',
      },
      {
        type: 'node.upsert',
        fileId: 'board',
        id: 'a',
        kind: 'text',
        label: 'Draft',
      },
      {
        type: 'comment.create',
        fileId: 'board',
        id: 'feedback',
        anchor: { kind: 'cells', cellIds: ['a'] },
        body: 'Rename this',
      },
      {
        type: 'node.upsert',
        fileId: 'board',
        id: 'a',
        kind: 'text',
        label: 'Reviewed',
      },
      { type: 'element.remove', fileId: 'board', ids: ['a'] },
      {
        type: 'comment.setStatus',
        fileId: 'board',
        commentId: 'feedback',
        status: 'resolved',
      },
      {
        type: 'comment.setStatus',
        fileId: 'board',
        commentId: 'feedback',
        status: 'open',
      },
    ],
  ).entries[0].file;
  expect(inspectComments(result)).toMatchObject([
    {
      id: 'feedback',
      status: 'open',
      anchorState: 'detached',
      cells: [{ id: 'a', missing: true }],
    },
  ]);
});

it('exposes feedback in directory/file inspection and reports missing per-thread Agent replies', async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'verd-comment-inspect-'),
  );
  roots.push(root);
  const file = runOperations(
    [{ path: 'doc.verd-doc.json', file: document() }],
    [
      {
        type: 'comment.create',
        fileId: 'doc',
        id: 'first',
        anchor: { kind: 'file' },
        body: 'Clarify this',
      },
      {
        type: 'comment.create',
        fileId: 'doc',
        id: 'second',
        anchor: { kind: 'file' },
        body: 'Add detail',
      },
    ],
  ).entries[0].file;
  await fs.writeFile(
    path.join(root, 'doc.verd-doc.json'),
    JSON.stringify(file),
  );
  expect((await runCli(['inspect', '--workspace', root])).result).toMatchObject(
    { entries: [{ openCommentCount: 2 }] },
  );
  expect(
    (await runCli(['inspect', 'doc', '--workspace', root])).result,
  ).toMatchObject({
    entries: [
      {
        comments: [{ id: 'first', anchorState: 'attached' }, { id: 'second' }],
      },
    ],
  });
  const snapshot = await readNativeSnapshot(root);
  const task = {
    task: 'Apply feedback',
    target: { fileId: 'doc', commentIds: ['first', 'second'] },
  };
  const checked = checkedCommentOperations(snapshot, task, [
    {
      type: 'comment.reply',
      fileId: 'doc',
      commentId: 'first',
      body: 'Clarified.',
    },
  ]);
  const plan = await prepareAuthoringBatch(snapshot, checked.operations);
  expect(unhandledCommentReplies(snapshot, task, plan)).toEqual(['second']);
  expect(() =>
    checkedCommentOperations(snapshot, task, [
      {
        type: 'comment.setStatus',
        fileId: 'doc',
        commentId: 'first',
        status: 'resolved',
      },
    ]),
  ).toThrow('COMMENT_SCOPE_VIOLATION');
  expect(() =>
    checkedCommentOperations(snapshot, task, [
      { type: 'file.remove', fileId: 'doc' },
    ]),
  ).toThrow('COMMENT_SCOPE_VIOLATION');
});

it('requires a new Agent reply to survive in the final plan after file replacement', async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'verd-comment-final-plan-'),
  );
  roots.push(root);
  const file = runOperations(
    [{ path: 'doc.verd-doc.json', file: document() }],
    [
      {
        type: 'comment.create',
        fileId: 'doc',
        id: 'thread',
        anchor: { kind: 'file' },
        body: 'Clarify this',
      },
    ],
  ).entries[0].file;
  await fs.writeFile(
    path.join(root, 'doc.verd-doc.json'),
    JSON.stringify(file),
  );
  const snapshot = await readNativeSnapshot(root);
  const task = {
    task: 'Apply feedback',
    target: { fileId: 'doc', commentIds: ['thread'] },
  };
  const replacement = structuredClone(file);
  if (replacement.format !== 'verd-document')
    throw new Error('Expected document');
  replacement.title = 'Revised';
  const reply = {
    type: 'comment.reply' as const,
    fileId: 'doc',
    commentId: 'thread',
    body: 'Clarified.',
  };
  const replace = {
    type: 'file.replace' as const,
    fileId: 'doc',
    file: replacement,
  };
  const overwritten = checkedCommentOperations(snapshot, task, [
    reply,
    replace,
  ]);
  const overwrittenPlan = await prepareAuthoringBatch(
    snapshot,
    overwritten.operations,
  );
  expect(overwrittenPlan.files[0].file.comments?.[0].messages).toEqual(
    file.comments?.[0].messages,
  );
  expect(unhandledCommentReplies(snapshot, task, overwrittenPlan)).toEqual([
    'thread',
  ]);

  const retained = checkedCommentOperations(snapshot, task, [replace, reply]);
  const retainedPlan = await prepareAuthoringBatch(
    snapshot,
    retained.operations,
  );
  expect(unhandledCommentReplies(snapshot, task, retainedPlan)).toEqual([]);
  const message = retainedPlan.files[0].file.comments?.[0].messages.at(-1);
  if (!message) throw new Error('Missing Agent reply');
  message.role = 'user';
  expect(unhandledCommentReplies(snapshot, task, retainedPlan)).toEqual([
    'thread',
  ]);
  message.role = 'agent';
  message.body = '   ';
  expect(unhandledCommentReplies(snapshot, task, retainedPlan)).toEqual([
    'thread',
  ]);
});

it('keeps old comments as discussions and changes type and target independently of status and replies', () => {
  const file = document();
  const anchor = captureTextCommentAnchor(file.text.content, {
    from: 1,
    to: 6,
  });
  if (!anchor) throw new Error('Missing test anchor');
  const entry = { path: 'doc.verd-doc.json', file };
  const created = runOperations(
    [entry],
    [
      {
        type: 'comment.create',
        fileId: 'doc',
        id: 'first',
        anchor,
        body: 'Discussion',
      },
      {
        type: 'comment.create',
        fileId: 'doc',
        id: 'second',
        anchor: { kind: 'file' },
        body: 'Action',
        kind: 'todo',
      },
    ],
  ).entries;
  expect(inspectComments(created[0].file).map(({ kind }) => kind)).toEqual([
    'comment',
    'todo',
  ]);

  const converted = runOperations(created, [
    {
      type: 'comment.setStatus',
      fileId: 'doc',
      commentId: 'first',
      status: 'resolved',
    },
    {
      type: 'comment.setKind',
      fileId: 'doc',
      commentId: 'first',
      kind: 'todo',
    },
    {
      type: 'comment.setAnchor',
      fileId: 'doc',
      commentId: 'first',
      anchor: { kind: 'file' },
    },
    {
      type: 'comment.reply',
      fileId: 'doc',
      commentId: 'first',
      body: 'Follow-up',
    },
  ]).entries;
  expect(converted[0].file.comments?.[0]).toMatchObject({
    id: 'first',
    kind: 'todo',
    status: 'resolved',
    originalQuote: 'Draft',
    anchor: { kind: 'file' },
    messages: [{ body: 'Discussion' }, { body: 'Follow-up' }],
  });
  const reverted = runOperations(converted, [
    {
      type: 'comment.setKind',
      fileId: 'doc',
      commentId: 'first',
      kind: 'comment',
    },
  ]).entries[0].file;
  expect(reverted.comments?.[0]).toEqual({
    ...converted[0].file.comments?.[0],
    kind: 'comment',
  });
});
