import { describe, expect, it, vi } from 'vitest';
import { createWorkspaceEditClientBindings } from './workspace-edit-clients';

const idle = () =>
  Promise.resolve({ state: { phase: 'idle' as const, fence: 0 } });

describe('trusted UI edit identities', () => {
  it('binds control requests and draining commits to their authenticated scope', async () => {
    const clients = createWorkspaceEditClientBindings();
    await clients.edit(
      'page-a/handle',
      { type: 'register', clientId: 'ui-a' },
      idle,
    );
    await clients.edit(
      'page-b/handle',
      { type: 'register', clientId: 'ui-b' },
      idle,
    );
    const backend = vi.fn(idle);
    for (const type of ['heartbeat', 'unregister', 'takeover'] as const)
      await expect(
        clients.edit('page-b/handle', { type, clientId: 'ui-a' }, backend),
      ).rejects.toThrow('EDIT_UI_NOT_REGISTERED');
    await expect(
      clients.edit(
        'page-b/handle',
        {
          type: 'ack',
          clientId: 'ui-a',
          requestId: 'prepare',
          outcome: 'ready',
        },
        backend,
      ),
    ).rejects.toThrow('EDIT_UI_NOT_REGISTERED');
    expect(backend).not.toHaveBeenCalled();
    expect(() =>
      clients.assertCommit('page-b/handle', {
        transactionId: 'forged',
        editLease: { clientId: 'ui-a' },
      }),
    ).toThrow('EDIT_UI_NOT_REGISTERED');
    expect(() =>
      clients.assertCommit('page-a/handle', {
        transactionId: 'drain',
        editLease: { clientId: 'ui-a' },
      }),
    ).not.toThrow();
  });

  it('never admits external bearer operations through the UI channel', async () => {
    const clients = createWorkspaceEditClientBindings();
    const credential = { leaseId: 'external', token: 'private', fence: 1 };
    const backend = vi.fn(idle);
    await expect(
      clients.edit('page', { type: 'acquire', ownerId: 'ui' }, backend),
    ).rejects.toThrow('EDIT_UI_CREDENTIAL_OPERATION_FORBIDDEN');
    for (const type of ['renew', 'release'] as const)
      await expect(
        clients.edit('page', { type, credential }, backend),
      ).rejects.toThrow('EDIT_UI_CREDENTIAL_OPERATION_FORBIDDEN');
    expect(() =>
      clients.assertCommit('page', {
        transactionId: 'credential',
        editLease: { credential },
      }),
    ).toThrow('EDIT_UI_CREDENTIAL_OPERATION_FORBIDDEN');
    expect(backend).not.toHaveBeenCalled();
  });

  it('reserves identities before awaiting registration and permits rebinding after disconnect', async () => {
    const clients = createWorkspaceEditClientBindings();
    let finish!: () => void;
    const first = clients.edit(
      'old-connection',
      { type: 'register', clientId: 'ui' },
      async () => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return idle();
      },
    );
    await expect(
      clients.edit('other-page', { type: 'register', clientId: 'ui' }, idle),
    ).rejects.toThrow('EDIT_UI_ID_IN_USE');
    finish();
    await first;
    clients.forget('old-connection');
    expect(() =>
      clients.assertCommit('old-connection', {
        transactionId: 'old',
        editLease: { clientId: 'ui' },
      }),
    ).toThrow('EDIT_UI_NOT_REGISTERED');
    await clients.edit(
      'new-connection',
      { type: 'register', clientId: 'ui' },
      idle,
    );
    await expect(
      clients.edit(
        'new-connection',
        { type: 'heartbeat', clientId: 'ui' },
        idle,
      ),
    ).resolves.toEqual({ state: { phase: 'idle', fence: 0 } });
  });

  it('does not retain failed registrations or successful unregister authority', async () => {
    const clients = createWorkspaceEditClientBindings();
    await expect(
      clients.edit('failed', { type: 'register', clientId: 'ui' }, async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    await clients.edit('actual', { type: 'register', clientId: 'ui' }, idle);
    await clients.edit('actual', { type: 'unregister', clientId: 'ui' }, idle);
    await expect(
      clients.edit('actual', { type: 'heartbeat', clientId: 'ui' }, idle),
    ).rejects.toThrow('EDIT_UI_NOT_REGISTERED');
  });
});
