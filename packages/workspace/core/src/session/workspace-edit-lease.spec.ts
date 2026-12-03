import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDocumentFile,
  type DocumentFileV1,
} from '../documents/document-files';
import { createMemoryWorkspaceHost } from '../host/memory-workspace-host';
import type {
  WorkspaceEditLeaseSnapshot,
  WorkspaceEditLockRequest,
} from '../host/edit-lease';
import type {
  ChangeHint,
  CommitRequest,
  WorkspaceHost,
} from '../host/workspace-host';
import {
  openWorkspaceSession,
  type WorkspaceSession,
} from './workspace-session';

const sessions: WorkspaceSession[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  vi.useRealTimers();
});
const until = async (condition: () => boolean) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error('Session did not settle');
};

async function fixture(
  options: {
    initial?: WorkspaceEditLeaseSnapshot;
    prepare?: () => Promise<boolean>;
  } = {},
) {
  const inner = createMemoryWorkspaceHost();
  const handle = (await inner.openWorkspace({ path: 'lease-test' }))!;
  const document = createDocumentFile('document', 'Original');
  await inner.commit(handle, {
    transactionId: 'seed',
    writes: [
      {
        path: 'Document.verd-doc.json',
        content: JSON.stringify(document),
        expectedVersion: null,
      },
    ],
  });
  const hints = new Set<(hint: ChangeHint) => void>();
  const requests: WorkspaceEditLockRequest[] = [];
  const commits: CommitRequest[] = [];
  const order: string[] = [];
  let state: WorkspaceEditLeaseSnapshot = options.initial ?? {
    phase: 'idle',
    fence: 0,
  };
  let holdRead: Promise<void> | undefined;
  let failSave: 'io-error' | 'edit-locked' | undefined;
  const host: WorkspaceHost = {
    ...inner,
    readSnapshot: async (h) => {
      order.push('read');
      await holdRead;
      return { ...(await inner.readSnapshot(h)), editLease: state };
    },
    subscribe: (_h, listener) => {
      hints.add(listener);
      return () => hints.delete(listener);
    },
    commit: async (h, request) => {
      commits.push(request);
      order.push('commit');
      if (failSave && request.writes?.length)
        return {
          transactionId: request.transactionId,
          outcome: 'rejected',
          reason: failSave,
        };
      return inner.commit(h, request);
    },
    editLock: async (_h, request) => {
      requests.push(request);
      order.push(request.type);
      if (request.type === 'ack') {
        if (request.outcome === 'blocked')
          state = { phase: 'idle', fence: state.fence + 1 };
        else if (state.phase === 'preparing')
          state = { ...state, phase: 'active' };
        else if (state.phase === 'recovering')
          state = { phase: 'idle', fence: state.fence };
      }
      return { state };
    },
  };
  const prepare = vi.fn(options.prepare ?? (async () => true));
  const session = await openWorkspaceSession(host, handle, {
    delayMs: 60_000,
    editLockClient: { prepare },
  });
  sessions.push(session);
  await until(() => requests.some((request) => request.type === 'register'));
  await until(
    () => session.getState().contentLocked === (state.phase !== 'idle'),
  );
  return {
    session,
    inner,
    host,
    handle,
    requests,
    commits,
    order,
    prepare,
    emit(next: WorkspaceEditLeaseSnapshot) {
      state = next;
      for (const listener of hints) listener({ editLease: next });
    },
    holdRead(next: Promise<void> | undefined) {
      holdRead = next;
    },
    failSave(reason: 'io-error' | 'edit-locked' = 'io-error') {
      failSave = reason;
    },
  };
}
const textOf = (session: WorkspaceSession) =>
  session.getState().documents.get('document')!.file;
const changeTitle = (file: DocumentFileV1, title: string) => ({
  ...file,
  title,
});

describe('WorkspaceSession edit lease control', () => {
  it('waits for the first UI registration before returning a writable empty workspace', async () => {
    const inner = createMemoryWorkspaceHost();
    const handle = (await inner.openWorkspace({ path: 'empty-registration' }))!;
    let finish!: () => void;
    let registered!: () => void;
    const reached = new Promise<void>((resolve) => {
      registered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const host: WorkspaceHost = {
      ...inner,
      editLock: async (_h, request) => {
        if (request.type === 'register') {
          registered();
          await gate;
        }
        return { state: { phase: 'idle', fence: 0 } };
      },
    };
    let returned = false;
    const opening = openWorkspaceSession(host, handle, {
      editLockClient: { prepare: async () => true },
    }).then((session) => {
      returned = true;
      sessions.push(session);
      return session;
    });
    await reached;
    expect(returned).toBe(false);
    finish();
    const session = await opening;
    expect(session.getState().contentLocked).toBe(false);
    expect(
      await session.apply({
        type: 'create-file',
        file: createDocumentFile('seed'),
      }),
    ).toMatchObject({ ok: true });
    expect(await session.flush()).toBe(true);
  });

  it('opens with input paused when initial registration fails and refuses empty-workspace seeding', async () => {
    const inner = createMemoryWorkspaceHost();
    const handle = (await inner.openWorkspace({
      path: 'offline-registration',
    }))!;
    const commit = vi.fn(inner.commit);
    const host: WorkspaceHost = {
      ...inner,
      commit,
      editLock: async () => {
        throw new Error('Service unavailable');
      },
    };
    const session = await openWorkspaceSession(host, handle, {
      editLockClient: { prepare: async () => true },
    });
    sessions.push(session);
    expect(session.getState().contentLocked).toBe(true);
    expect(
      await session.apply({
        type: 'create-file',
        file: createDocumentFile('seed'),
      }),
    ).toMatchObject({ ok: false });
    expect(commit).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    're-registers and replays pending saves after a connection restart (external change: %s)',
    async (externalChange) => {
      vi.useFakeTimers();
      const inner = createMemoryWorkspaceHost();
      const handle = (await inner.openWorkspace({
        path: 'restart-registration',
      }))!;
      const original = createDocumentFile('document', 'Original');
      await inner.commit(handle, {
        transactionId: 'seed',
        writes: [
          {
            path: 'Document.verd-doc.json',
            content: JSON.stringify(original),
            expectedVersion: null,
          },
        ],
      });
      const registered = new Set<string>();
      const requests: WorkspaceEditLockRequest[] = [];
      const commits: CommitRequest[] = [];
      const host: WorkspaceHost = {
        ...inner,
        subscribe: () => () => {},
        commit: async (h, request) => {
          commits.push(request);
          if (
            !request.editLease?.clientId ||
            !registered.has(request.editLease.clientId)
          )
            throw new Error('EDIT_UI_NOT_REGISTERED');
          return inner.commit(h, request);
        },
        editLock: async (_h, request) => {
          requests.push(request);
          if (request.type === 'register') registered.add(request.clientId);
          else if (request.type === 'unregister')
            registered.delete(request.clientId);
          else if ('clientId' in request && !registered.has(request.clientId))
            throw new Error('EDIT_UI_NOT_REGISTERED');
          return { state: { phase: 'idle', fence: 0 } };
        },
      };
      const session = await openWorkspaceSession(host, handle, {
        delayMs: 60_000,
        editLockClient: { prepare: async () => true },
      });
      sessions.push(session);
      await session.apply({
        type: 'file',
        file: changeTitle(textOf(session), 'Retained local edit'),
      });
      registered.clear();
      expect(await session.flush()).toBe(false);
      if (externalChange) {
        const disk = await inner.readFile(handle, 'Document.verd-doc.json');
        await inner.commit(handle, {
          transactionId: 'external',
          writes: [
            {
              path: disk.path,
              content: JSON.stringify({
                ...original,
                title: 'External revision',
              }),
              expectedVersion: disk.version,
            },
          ],
        });
      }
      await vi.advanceTimersByTimeAsync(1000);
      expect(
        requests.filter((request) => request.type === 'register'),
      ).toHaveLength(2);
      expect(commits).toHaveLength(2);
      expect(commits[1].transactionId).toBe(commits[0].transactionId);
      expect(commits[1].editLease?.clientId).toBe(
        commits[0].editLease?.clientId,
      );
      expect(commits[1].writes?.[0].expectedVersion).toBe(
        commits[0].writes?.[0].expectedVersion,
      );
      expect(textOf(session).title).toBe('Retained local edit');
      const disk = JSON.parse(
        new TextDecoder().decode(
          (await inner.readFile(handle, 'Document.verd-doc.json')).content,
        ),
      );
      expect(disk.title).toBe(
        externalChange ? 'External revision' : 'Retained local edit',
      );
      expect(
        session.getState().documents.get('document')!.conflicted === true,
      ).toBe(externalChange);
      expect(session.getState().contentLocked).toBe(false);
      if (!externalChange) expect(session.getState().saveStatus).toBe('saved');
    },
  );

  it('drains and saves an editor draft before taking over an idle stale presence', async () => {
    let drain!: () => Promise<boolean>;
    const test = await fixture({ prepare: () => drain() });
    drain = async () => {
      test.order.push('prepare-editor');
      return (
        await test.session.apply({
          type: 'file',
          file: changeTitle(textOf(test.session), 'Current editor draft'),
        })
      ).ok;
    };
    test.emit({ phase: 'idle', fence: 1, message: 'EDIT_UI_UNAVAILABLE' });
    await test.session.takeOverEditing!();
    expect(test.prepare).toHaveBeenCalledOnce();
    expect(test.order.indexOf('prepare-editor')).toBeLessThan(
      test.order.indexOf('commit'),
    );
    expect(test.order.indexOf('commit')).toBeLessThan(
      test.order.indexOf('takeover'),
    );
    const disk = JSON.parse(
      new TextDecoder().decode(
        (await test.inner.readFile(test.handle, 'Document.verd-doc.json'))
          .content,
      ),
    );
    expect(disk.title).toBe('Current editor draft');
    expect(test.session.getState().contentLocked).toBe(false);
  });

  it('retains the local draft and does not request idle takeover when editor preparation fails', async () => {
    const test = await fixture({ prepare: async () => false });
    await test.session.apply({
      type: 'file',
      file: changeTitle(textOf(test.session), 'Unfinished draft'),
    });
    test.emit({ phase: 'idle', fence: 1, message: 'EDIT_UI_UNAVAILABLE' });
    await expect(test.session.takeOverEditing!()).rejects.toThrow(
      'SAVE_FAILED',
    );
    expect(test.requests.some((request) => request.type === 'takeover')).toBe(
      false,
    );
    expect(test.commits).toHaveLength(0);
    expect(textOf(test.session).title).toBe('Unfinished draft');
    expect(test.session.getState()).toMatchObject({
      dirty: true,
      contentLocked: false,
    });
    const disk = JSON.parse(
      new TextDecoder().decode(
        (await test.inner.readFile(test.handle, 'Document.verd-doc.json'))
          .content,
      ),
    );
    expect(disk.title).toBe('Original');
  });

  it('flushes pending and editor-authored content before acknowledging preparation', async () => {
    let editing!: () => Promise<boolean>;
    const test = await fixture({ prepare: () => editing() });
    editing = async () =>
      (
        await test.session.apply({
          type: 'file',
          file: changeTitle(textOf(test.session), 'Latest draft'),
        })
      ).ok;
    await test.session.apply({
      type: 'file',
      file: changeTitle(textOf(test.session), 'Pending'),
    });
    test.emit({
      phase: 'preparing',
      fence: 1,
      requestId: 'prepare-1',
      leaseId: 'lease-1',
    });
    await until(() => test.requests.some((request) => request.type === 'ack'));
    expect(test.prepare).toHaveBeenCalledOnce();
    expect(
      test.requests.find((request) => request.type === 'ack'),
    ).toMatchObject({ outcome: 'ready', requestId: 'prepare-1' });
    expect(test.order.indexOf('commit')).toBeLessThan(
      test.order.indexOf('ack'),
    );
    const disk = JSON.parse(
      new TextDecoder().decode(
        (await test.inner.readFile(test.handle, 'Document.verd-doc.json'))
          .content,
      ),
    );
    expect(disk.title).toBe('Latest draft');
    expect(test.commits[0].editLease?.clientId).toEqual(expect.any(String));
    expect(test.session.getState().contentLocked).toBe(true);
  });

  it('refuses preparation without publishing editor drafts', async () => {
    const test = await fixture({ prepare: async () => false });
    test.emit({
      phase: 'preparing',
      fence: 1,
      requestId: 'ime',
      leaseId: 'lease',
    });
    await until(() => test.requests.some((request) => request.type === 'ack'));
    expect(
      test.requests.find((request) => request.type === 'ack'),
    ).toMatchObject({ outcome: 'blocked' });
    expect(test.commits).toEqual([]);
    expect(test.session.getState().contentLocked).toBe(false);
  });

  it.each(['io-error', 'edit-locked'] as const)(
    'preserves drained edits and refuses acquisition on %s',
    async (reason) => {
      const test = await fixture();
      await test.session.apply({
        type: 'file',
        file: changeTitle(textOf(test.session), 'Unsaved local change'),
      });
      test.failSave(reason);
      test.emit({ phase: 'preparing', fence: 1, requestId: 'save-error' });
      await until(() =>
        test.requests.some((request) => request.type === 'ack'),
      );
      expect(
        test.requests.find((request) => request.type === 'ack'),
      ).toMatchObject({ outcome: 'blocked' });
      expect(textOf(test.session).title).toBe('Unsaved local change');
      expect(test.session.getState().dirty).toBe(true);
      expect(test.session.getState().contentLocked).toBe(false);
      const disk = JSON.parse(
        new TextDecoder().decode(
          (await test.inner.readFile(test.handle, 'Document.verd-doc.json'))
            .content,
        ),
      );
      expect(disk.title).toBe('Original');
    },
  );

  it('keeps content commands, history, resources and Skills blocked while navigation can save', async () => {
    const test = await fixture();
    await test.session.apply({
      type: 'file',
      file: changeTitle(textOf(test.session), 'Before lock'),
    });
    expect(await test.session.flush()).toBe(true);
    const commitsBefore = test.commits.length;
    test.emit({ phase: 'active', fence: 2, leaseId: 'external' });
    expect(
      await test.session.apply({
        type: 'file',
        file: changeTitle(textOf(test.session), 'Blocked'),
      }),
    ).toMatchObject({ ok: false });
    expect(test.session.mkdir('blocked')).toMatchObject({ ok: false });
    expect(await test.session.undo()).toMatchObject({ ok: false });
    expect(await test.session.redo()).toMatchObject({ ok: false });
    await expect(
      test.session.commitWorkspaceSkills({
        transactionId: 'skill',
        writes: [
          {
            path: '.agents/skills/custom/SKILL.md',
            content: 'draft',
            expectedVersion: null,
          },
        ],
      }),
    ).rejects.toThrow();
    await expect(
      test.session.commitResources([
        { path: 'assets/a.txt', content: 'draft', expectedVersion: null },
      ]),
    ).rejects.toThrow();
    test.session.setWorkspaceConfig({ name: 'blocked workspace setting' });
    test.session.setSessionState({
      tabs: [{ fileId: 'document' }],
      activeTabId: 'document',
      expandedDirs: [],
    });
    expect(await test.session.flush()).toBe(true);
    expect(test.commits.slice(commitsBefore)).toEqual([
      expect.objectContaining({
        session: expect.objectContaining({ activeTabId: 'document' }),
      }),
    ]);
    expect(test.commits.at(-1)?.writes).toBeUndefined();
    expect(test.commits.at(-1)?.config).toBeUndefined();
    expect(test.session.getState()).toMatchObject({
      contentLocked: true,
      canUndo: false,
      canRedo: false,
    });
    expect(textOf(test.session).title).toBe('Before lock');
  });

  it('adopts authoritative content before acknowledging recovery and enabling edits', async () => {
    const test = await fixture();
    test.emit({ phase: 'active', fence: 1, leaseId: 'agent' });
    const file = await test.inner.readFile(
      test.handle,
      'Document.verd-doc.json',
    );
    await test.inner.commit(test.handle, {
      transactionId: 'external',
      writes: [
        {
          path: file.path,
          content: JSON.stringify(
            changeTitle(textOf(test.session), 'Agent result'),
          ),
          expectedVersion: file.version,
        },
      ],
    });
    let resume!: () => void;
    test.holdRead(
      new Promise<void>((resolve) => {
        resume = resolve;
      }),
    );
    const orderAtRecovery = test.order.length;
    test.emit({ phase: 'recovering', fence: 2, requestId: 'recover' });
    await until(() => test.order.slice(orderAtRecovery).includes('read'));
    expect(test.requests.some((request) => request.type === 'ack')).toBe(false);
    expect(test.session.getState().contentLocked).toBe(true);
    resume();
    await until(() => test.requests.some((request) => request.type === 'ack'));
    expect(textOf(test.session).title).toBe('Agent result');
    expect(test.session.getState().contentLocked).toBe(false);
    expect(test.order.slice(orderAtRecovery).indexOf('read')).toBeLessThan(
      test.order.slice(orderAtRecovery).indexOf('ack'),
    );
  });

  it('blocks a newly opened window immediately and unregisters the same UI identity on dispose', async () => {
    const test = await fixture({
      initial: { phase: 'active', fence: 4, leaseId: 'existing' },
    });
    expect(test.session.getState().contentLocked).toBe(true);
    expect(
      await test.session.apply({
        type: 'create-file',
        file: createDocumentFile('blocked'),
      }),
    ).toMatchObject({ ok: false });
    const registered = test.requests.find(
      (request) => request.type === 'register',
    ) as Extract<
      WorkspaceEditLockRequest,
      { type: 'register' | 'heartbeat' | 'unregister' }
    >;
    test.session.dispose();
    sessions.splice(sessions.indexOf(test.session), 1);
    await until(() =>
      test.requests.some((request) => request.type === 'unregister'),
    );
    expect(
      test.requests.find((request) => request.type === 'unregister'),
    ).toEqual({ type: 'unregister', clientId: registered.clientId });
  });
});

const documentBody = (file: DocumentFileV1, body: string): DocumentFileV1 => ({
  ...file,
  text: {
    ...file.text,
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }],
    },
    plainText: body,
  },
});
const withUserComment = (file: DocumentFileV1): DocumentFileV1 => ({
  ...file,
  comments: [
    {
      id: 'thread',
      anchor: { kind: 'file' },
      status: 'open',
      messages: [
        {
          id: 'request',
          role: 'user',
          body: 'Adjust this paragraph',
          createdAt: '2026-12-03T00:00:00.000Z',
        },
      ],
    },
  ],
});
const withAgentReply = (file: DocumentFileV1): DocumentFileV1 => ({
  ...file,
  comments: file.comments!.map((thread) => ({
    ...thread,
    messages: [
      ...thread.messages,
      {
        id: 'reply',
        role: 'agent',
        body: 'Updated the paragraph.',
        createdAt: '2026-12-03T00:01:00.000Z',
      },
    ],
  })),
});

describe('reviewed external edit history', () => {
  it('adopts body and Agent reply as one undo step while preserving earlier user history', async () => {
    const test = await fixture();
    const context = createDocumentFile('context', 'Context');
    await test.inner.commit(test.handle, {
      transactionId: 'context-seed',
      writes: [
        {
          path: 'Context.verd-doc.json',
          content: JSON.stringify(context),
          expectedVersion: null,
        },
      ],
    });
    await test.session.syncFromHost();
    const original = structuredClone(textOf(test.session));
    const human = withUserComment(documentBody(original, 'Human draft'));
    expect(
      await test.session.apply({ type: 'file', file: human }),
    ).toMatchObject({ ok: true });
    expect(await test.session.flush()).toBe(true);
    const before = structuredClone(textOf(test.session));
    const after = withAgentReply(documentBody(before, 'Agent revision'));
    const reviewed = {
      transactionId: 'agent-reviewed',
      label: 'Apply comments',
      before: [
        { path: 'Document.verd-doc.json', file: before },
        { path: 'Context.verd-doc.json', file: context },
      ],
      after: [
        { path: 'Document.verd-doc.json', file: after },
        { path: 'Context.verd-doc.json', file: context },
      ],
    };
    const writesBeforeTracking = test.commits.length;
    expect(test.session.trackExternalEdit!(reviewed)).toBe(true);
    expect(test.session.trackExternalEdit!(reviewed)).toBe(true);
    expect(test.commits.length).toBe(writesBeforeTracking);
    const disk = await test.inner.readFile(
      test.handle,
      'Document.verd-doc.json',
    );
    expect(
      (
        await test.inner.commit(test.handle, {
          transactionId: reviewed.transactionId,
          writes: [
            {
              path: disk.path,
              content: JSON.stringify(after),
              expectedVersion: disk.version,
            },
          ],
        })
      ).outcome,
    ).toBe('applied');
    await test.session.syncFromHost();
    await test.session.syncFromHost();
    expect(test.session.trackExternalEdit!(reviewed)).toBe(true);
    expect(test.commits.length).toBe(writesBeforeTracking);
    expect(textOf(test.session)).toEqual(after);
    // Unchanged review context must not become part of the Agent history entry.
    const contextDisk = await test.inner.readFile(
      test.handle,
      'Context.verd-doc.json',
    );
    const changedContext = { ...context, title: 'Changed elsewhere' };
    await test.inner.commit(test.handle, {
      transactionId: 'unrelated-external',
      writes: [
        {
          path: contextDisk.path,
          content: JSON.stringify(changedContext),
          expectedVersion: contextDisk.version,
        },
      ],
    });
    await test.session.syncFromHost();
    expect(await test.session.undo()).toMatchObject({ ok: true });
    expect(textOf(test.session)).toEqual(before);
    expect(textOf(test.session).comments![0].messages).toHaveLength(1);
    expect(test.session.getState().documents.get('context')!.file.title).toBe(
      'Changed elsewhere',
    );
    expect(await test.session.flush()).toBe(true);
    expect(
      JSON.parse(
        new TextDecoder().decode(
          (await test.inner.readFile(test.handle, disk.path)).content,
        ),
      ),
    ).toEqual(before);
    expect(await test.session.redo()).toMatchObject({ ok: true });
    expect(textOf(test.session)).toEqual(after);
    expect(await test.session.flush()).toBe(true);
    expect(await test.session.undo()).toMatchObject({ ok: true });
    expect(textOf(test.session)).toEqual(before);
    expect(await test.session.undo()).toMatchObject({ ok: true });
    expect(textOf(test.session)).toEqual(original);
    expect(test.session.getState().canUndo).toBe(false);
  });

  it('rejects dirty or mismatched registrations and keeps unknown external changes outside undo', async () => {
    const test = await fixture();
    const original = structuredClone(textOf(test.session));
    const human = documentBody(original, 'Human draft');
    await test.session.apply({ type: 'file', file: human });
    const expected = documentBody(human, 'Reviewed proposal');
    const reviewed = {
      transactionId: 'mismatch',
      before: [{ path: 'Document.verd-doc.json', file: human }],
      after: [{ path: 'Document.verd-doc.json', file: expected }],
    };
    expect(test.session.trackExternalEdit!(reviewed)).toBe(false);
    expect(await test.session.flush()).toBe(true);
    expect(
      test.session.trackExternalEdit!({
        ...reviewed,
        before: [{ path: 'Document.verd-doc.json', file: original }],
      }),
    ).toBe(false);
    expect(test.session.trackExternalEdit!(reviewed)).toBe(true);
    expect(
      test.session.trackExternalEdit!({
        ...reviewed,
        after: [
          {
            path: 'Document.verd-doc.json',
            file: documentBody(human, 'Another proposal'),
          },
        ],
      }),
    ).toBe(false);
    const disk = await test.inner.readFile(
      test.handle,
      'Document.verd-doc.json',
    );
    const unexpected = documentBody(human, 'Unreviewed external change');
    await test.inner.commit(test.handle, {
      transactionId: 'different-writer',
      writes: [
        {
          path: disk.path,
          content: JSON.stringify(unexpected),
          expectedVersion: disk.version,
        },
      ],
    });
    await test.session.syncFromHost();
    expect(textOf(test.session)).toEqual(unexpected);
    expect(test.session.getState().canUndo).toBe(false);
    await test.session.undo();
    expect(textOf(test.session)).toEqual(unexpected);
  });

  it('discards an abandoned review without creating history when its proposed bytes later appear', async () => {
    const test = await fixture();
    const before = structuredClone(textOf(test.session));
    const after = documentBody(before, 'Abandoned review');
    expect(
      test.session.trackExternalEdit!({
        transactionId: 'discarded',
        before: [{ path: 'Document.verd-doc.json', file: before }],
        after: [{ path: 'Document.verd-doc.json', file: after }],
      }),
    ).toBe(true);
    test.session.discardExternalEdit!('discarded');
    const disk = await test.inner.readFile(
      test.handle,
      'Document.verd-doc.json',
    );
    await test.inner.commit(test.handle, {
      transactionId: 'other',
      writes: [
        {
          path: disk.path,
          content: JSON.stringify(after),
          expectedVersion: disk.version,
        },
      ],
    });
    await test.session.syncFromHost();
    expect(textOf(test.session)).toEqual(after);
    expect(test.session.getState().canUndo).toBe(false);
  });
});
