import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createWorkspaceEditCoordinator } from './edit-lease.js';
import { withWorkspaceLock, workspaceCoordinationPath } from './file-lock.js';

describe('workspace edit lease', () => {
  let directory: string;
  let root: string;
  let coordinationDirectory: string;
  let defaultCoordinationUsed: boolean;
  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-edit-lease-'));
    root = path.join(directory, 'workspace');
    coordinationDirectory = path.join(directory, 'coordination');
    defaultCoordinationUsed = false;
    await fs.mkdir(root);
  });
  afterEach(async () => {
    if (defaultCoordinationUsed)
      await fs.rm(path.dirname(await workspaceCoordinationPath(root)), {
        recursive: true,
        force: true,
      });
    await fs.rm(directory, { recursive: true, force: true });
  });
  const waitFor = async (condition: () => Promise<boolean>) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('Condition did not settle');
  };

  it('drains every UI session before activation and fences stale writers after takeover', async () => {
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
      pollMs: 5,
    });
    await coordinator.edit(root, { type: 'register', clientId: 'window-a' });
    await coordinator.edit(root, { type: 'register', clientId: 'window-b' });
    let active = false;
    let recovered = false;
    const acquisition = coordinator
      .edit(
        root,
        { type: 'acquire', ownerId: 'agent' },
        {
          beforeActivate: async () => {
            recovered = true;
          },
        },
      )
      .then((result) => {
        active = true;
        return result;
      });
    await waitFor(
      async () =>
        (await coordinator.edit(root, { type: 'status' })).state.phase ===
        'preparing',
    );
    const preparing = (await coordinator.edit(root, { type: 'status' })).state;
    await withWorkspaceLock(
      root,
      () => coordinator.assertWriteUnlocked(root, { clientId: 'window-a' }),
      { coordinationDirectory },
    );
    await coordinator.edit(root, {
      type: 'ack',
      clientId: 'window-a',
      requestId: preparing.requestId!,
      outcome: 'ready',
    });
    expect(active).toBe(false);
    await expect(
      withWorkspaceLock(
        root,
        () => coordinator.assertWriteUnlocked(root, { clientId: 'window-a' }),
        { coordinationDirectory },
      ),
    ).rejects.toThrow('WORKSPACE_EDIT_LOCKED');
    await coordinator.edit(root, {
      type: 'ack',
      clientId: 'window-b',
      requestId: preparing.requestId!,
      outcome: 'ready',
    });
    const lease = await acquisition;
    expect(recovered).toBe(true);
    expect(lease.state.phase).toBe('active');
    expect(
      JSON.stringify(await coordinator.edit(root, { type: 'status' })),
    ).not.toContain(lease.credential!.token);
    const taken = await coordinator.edit(root, {
      type: 'takeover',
      clientId: 'window-a',
    });
    expect(taken.state.phase).toBe('recovering');
    expect(taken.state.fence).toBeGreaterThan(lease.credential!.fence);
    await expect(
      coordinator.edit(root, { type: 'renew', credential: lease.credential! }),
    ).rejects.toThrow('EDIT_LEASE_STALE');
    for (const clientId of ['window-a', 'window-b'])
      await coordinator.edit(root, {
        type: 'ack',
        clientId,
        requestId: taken.state.requestId!,
        outcome: 'ready',
      });
    expect((await coordinator.edit(root, { type: 'status' })).state.phase).toBe(
      'idle',
    );
    await expect(
      withWorkspaceLock(
        root,
        () =>
          coordinator.assertWriteUnlocked(root, {
            credential: lease.credential!,
          }),
        { coordinationDirectory },
      ),
    ).rejects.toThrow('EDIT_LEASE_STALE');
  });

  it('requires external credentials even while idle, and expiry never silently unlocks', async () => {
    let now = 1000;
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
      now: () => now,
      leaseMs: 300,
    });
    await expect(
      withWorkspaceLock(
        root,
        () => coordinator.assertWriteUnlocked(root, undefined, 'agent'),
        { coordinationDirectory },
      ),
    ).rejects.toThrow('EDIT_LEASE_REQUIRED');
    const lease = await coordinator.edit(root, {
      type: 'acquire',
      ownerId: 'agent',
    });
    await withWorkspaceLock(
      root,
      () =>
        coordinator.assertWriteUnlocked(
          root,
          { credential: lease.credential },
          'agent',
        ),
      { coordinationDirectory },
    );
    now += 301;
    const expired = await coordinator.edit(root, { type: 'status' });
    expect(expired.state.phase).toBe('recovering');
    await expect(
      coordinator.edit(root, { type: 'acquire', ownerId: 'other' }),
    ).rejects.toThrow('EDIT_LEASE_BUSY');
  });

  it('recovers an expired standalone writer before granting a fresh lease without reviving old credentials', async () => {
    let now = 1000;
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
      now: () => now,
      leaseMs: 300,
    });
    const original = await coordinator.edit(root, {
      type: 'acquire',
      ownerId: 'expired-process',
    });
    now += 301;
    expect((await coordinator.edit(root, { type: 'status' })).state.phase).toBe(
      'recovering',
    );
    const recoveryPhases: string[] = [];
    const next = await coordinator.edit(
      root,
      { type: 'acquire', ownerId: 'new-process' },
      {
        beforeActivate: async () => {
          recoveryPhases.push(
            (await coordinator.readStateUnlocked(root)).phase,
          );
        },
      },
    );
    expect(recoveryPhases).toEqual(['recovering', 'preparing']);
    expect(next.state.phase).toBe('active');
    expect(next.credential!.leaseId).not.toBe(original.credential!.leaseId);
    expect(next.credential!.fence).toBeGreaterThan(original.credential!.fence);
    for (const type of ['renew', 'release'] as const)
      await expect(
        coordinator.edit(root, { type, credential: original.credential! }),
      ).rejects.toThrow('EDIT_LEASE_STALE');
    await expect(
      withWorkspaceLock(
        root,
        () =>
          coordinator.assertWriteUnlocked(
            root,
            { credential: original.credential! },
            'agent',
          ),
        { coordinationDirectory },
      ),
    ).rejects.toThrow('EDIT_LEASE_STALE');
  });

  it('keeps an expired standalone lease fenced when authoritative recovery fails', async () => {
    let now = 1000;
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
      now: () => now,
      leaseMs: 300,
    });
    const original = await coordinator.edit(root, {
      type: 'acquire',
      ownerId: 'expired-process',
    });
    now += 301;
    await expect(
      coordinator.edit(
        root,
        { type: 'acquire', ownerId: 'new-process' },
        {
          beforeActivate: async () => {
            throw new Error('RECOVERY_REQUIRED');
          },
        },
      ),
    ).rejects.toThrow('RECOVERY_REQUIRED');
    expect((await coordinator.edit(root, { type: 'status' })).state.phase).toBe(
      'recovering',
    );
    await expect(
      coordinator.edit(root, {
        type: 'renew',
        credential: original.credential!,
      }),
    ).rejects.toThrow('EDIT_LEASE_STALE');
  });

  it('includes windows opened during preparation and refuses blocked drafts', async () => {
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
      pollMs: 5,
    });
    await coordinator.edit(root, { type: 'register', clientId: 'a' });
    const acquisition = coordinator.edit(root, {
      type: 'acquire',
      ownerId: 'agent',
    });
    const failure = expect(acquisition).rejects.toThrow('IME_ACTIVE');
    await waitFor(
      async () =>
        (await coordinator.edit(root, { type: 'status' })).state.phase ===
        'preparing',
    );
    await coordinator.edit(root, { type: 'register', clientId: 'b' });
    const state = (await coordinator.edit(root, { type: 'status' })).state;
    await coordinator.edit(root, {
      type: 'ack',
      clientId: 'a',
      requestId: state.requestId!,
      outcome: 'ready',
    });
    await coordinator.edit(root, {
      type: 'ack',
      clientId: 'b',
      requestId: state.requestId!,
      outcome: 'blocked',
      message: 'IME_ACTIVE',
    });
    await failure;
    expect((await coordinator.edit(root, { type: 'status' })).state.phase).toBe(
      'idle',
    );
  });

  it('uses canonical roots and a fixed directory outside the workspace', async () => {
    const alias = path.join(directory, 'alias');
    await fs.symlink(root, alias);
    expect(await workspaceCoordinationPath(root, coordinationDirectory)).toBe(
      await workspaceCoordinationPath(alias, coordinationDirectory),
    );
    expect(
      await workspaceCoordinationPath(root, coordinationDirectory),
    ).not.toContain(root + path.sep);
  });

  it('confirms an admitted idle replacement without clearing an unrelated generation fence', async () => {
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
    });
    await fs.mkdir(path.join(root, '.verdscrolls'));
    const instance = path.join(root, '.verdscrolls/instance.json');
    await fs.writeFile(instance, JSON.stringify({ generation: 'original' }));
    const admission = await withWorkspaceLock(
      root,
      async () => {
        const admitted = await coordinator.assertWriteUnlocked(
          root,
          undefined,
          'ui',
        );
        await fs.writeFile(
          instance,
          JSON.stringify({ generation: 'maintained' }),
        );
        const next = await coordinator.adoptGenerationUnlocked(root, admitted);
        expect(next).toMatchObject({
          phase: 'idle',
          workspaceGeneration: 'maintained',
        });
        expect(next.fence).toBeGreaterThan(admitted.fence);
        return admitted;
      },
      { coordinationDirectory },
    );
    await fs.writeFile(
      instance,
      JSON.stringify({ generation: 'uncontrolled' }),
    );
    expect(
      (await coordinator.edit(root, { type: 'status' })).state,
    ).toMatchObject({ phase: 'recovering', message: 'WORKSPACE_REPLACED' });
    await expect(
      withWorkspaceLock(
        root,
        () => coordinator.adoptGenerationUnlocked(root, admission),
        { coordinationDirectory },
      ),
    ).rejects.toThrow('EDIT_LEASE_STALE');
  });

  it('cancels an ungranted preparation without entering recovery or requiring draft synchronization', async () => {
    const coordinator = createWorkspaceEditCoordinator({
      coordinationDirectory,
      pollMs: 5,
    });
    await coordinator.edit(root, {
      type: 'register',
      clientId: 'editing-window',
    });
    let activated = false;
    const acquisition = coordinator.edit(
      root,
      { type: 'acquire', ownerId: 'waiting-agent' },
      {
        beforeActivate: async () => {
          activated = true;
        },
      },
    );
    const cancelled = expect(acquisition).rejects.toThrow(
      'EDIT_PREPARE_CANCELLED',
    );
    await waitFor(
      async () =>
        (await coordinator.edit(root, { type: 'status' })).state.phase ===
        'preparing',
    );
    const preparing = (await coordinator.edit(root, { type: 'status' })).state;
    const taken = await coordinator.edit(root, {
      type: 'takeover',
      clientId: 'editing-window',
    });
    expect(taken.state.phase).toBe('idle');
    expect(taken.state.fence).toBeGreaterThan(preparing.fence);
    expect(taken.state.requestId).toBeUndefined();
    expect(activated).toBe(false);
    await cancelled;
    await expect(
      withWorkspaceLock(
        root,
        () =>
          coordinator.assertWriteUnlocked(root, { clientId: 'editing-window' }),
        { coordinationDirectory },
      ),
    ).resolves.toMatchObject({ phase: 'idle' });
  });

  it('shares durable leases across independent Node processes with different temporary directories', async () => {
    const distribution = new URL('../dist/index.js', import.meta.url);
    await fs.access(distribution);
    const firstTmp = path.join(directory, 'process-a-tmp');
    const secondTmp = path.join(directory, 'process-b-tmp');
    await fs.mkdir(firstTmp);
    await fs.mkdir(secondTmp);
    defaultCoordinationUsed = true;
    const childMain = `
      import os from 'node:os';
      import {
        editWorkspaceLease, workspaceCoordinationPath,
        withWorkspaceLock, assertWorkspaceEditWriteUnlocked,
      } from ${JSON.stringify(distribution.href)};
      const [root, operation, encoded] = process.argv.slice(1);
      const original = JSON.parse(encoded);
      const failure = async (action) => {
        try { await action(); return null; }
        catch (error) { return error.message; }
      };
      const identity = {
        pid: process.pid, temporaryDirectory: os.tmpdir(),
        coordinationPath: await workspaceCoordinationPath(root),
      };
      if (operation === 'owner') {
        const lease = await editWorkspaceLease(root, { type: 'acquire', ownerId: 'process-a' });
        console.log(JSON.stringify({ ...identity, lease }));
      } else {
        const observed = await editWorkspaceLease(root, { type: 'status' });
        const busy = await failure(() => editWorkspaceLease(root, { type: 'acquire', ownerId: 'process-b' }));
        const renewed = await editWorkspaceLease(root, { type: 'renew', credential: original });
        const released = await editWorkspaceLease(root, { type: 'release', credential: original });
        const replacement = await editWorkspaceLease(root, { type: 'acquire', ownerId: 'process-b' });
        const originalFenced = await failure(() => editWorkspaceLease(root, { type: 'renew', credential: original }));
        await editWorkspaceLease(root, { type: 'register', clientId: 'takeover-window' });
        const taken = await editWorkspaceLease(root, { type: 'takeover', clientId: 'takeover-window' });
        const replacementFenced = await failure(() => withWorkspaceLock(root, () =>
          assertWorkspaceEditWriteUnlocked(root, { credential: replacement.credential }, 'agent')));
        await editWorkspaceLease(root, {
          type: 'ack', clientId: 'takeover-window', requestId: taken.state.requestId, outcome: 'ready',
        });
        await editWorkspaceLease(root, { type: 'unregister', clientId: 'takeover-window' });
        const next = await editWorkspaceLease(root, { type: 'acquire', ownerId: 'process-b-next' });
        const staleRelease = await failure(() => editWorkspaceLease(root, { type: 'release', credential: replacement.credential }));
        const finished = await editWorkspaceLease(root, { type: 'release', credential: next.credential });
        console.log(JSON.stringify({
          ...identity, observed: observed.state, busy, renewed: renewed.state,
          released: released.state, replacement: replacement.state, originalFenced,
          taken: taken.state, replacementFenced, next: next.state, staleRelease,
          finished: finished.state,
        }));
      }
    `;
    const run = async (
      temporaryDirectory: string,
      operation: string,
      input: unknown,
    ) => {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          childMain,
          root,
          operation,
          JSON.stringify(input),
        ],
        {
          env: {
            ...process.env,
            TMPDIR: temporaryDirectory,
            TMP: temporaryDirectory,
            TEMP: temporaryDirectory,
          },
          timeout: 15_000,
        },
      );
      return JSON.parse(stdout);
    };
    // execFile has completed: process A is gone, but ownership is still durable.
    const owner = await run(firstTmp, 'owner', null);
    const peer = await run(secondTmp, 'peer', owner.lease.credential);
    expect(peer.pid).not.toBe(owner.pid);
    expect(owner.temporaryDirectory).toBe(firstTmp);
    expect(peer.temporaryDirectory).toBe(secondTmp);
    expect(owner.coordinationPath).toBe(peer.coordinationPath);
    expect(peer.coordinationPath).toBe(await workspaceCoordinationPath(root));
    expect(peer.observed).toMatchObject({
      phase: 'active',
      leaseId: owner.lease.state.leaseId,
    });
    expect(peer.busy).toBe('EDIT_LEASE_BUSY');
    expect(peer.renewed.leaseId).toBe(owner.lease.state.leaseId);
    expect(peer.renewed.expiresAt).toBeGreaterThanOrEqual(
      owner.lease.state.expiresAt,
    );
    expect(peer.released.phase).toBe('idle');
    expect(peer.replacement.leaseId).not.toBe(owner.lease.state.leaseId);
    expect(peer.originalFenced).toBe('EDIT_LEASE_STALE');
    expect(peer.taken.fence).toBeGreaterThan(peer.replacement.fence);
    expect(peer.replacementFenced).toBe('EDIT_LEASE_STALE');
    expect(peer.next.fence).toBeGreaterThan(peer.taken.fence);
    expect(peer.staleRelease).toBe('EDIT_LEASE_STALE');
    expect(peer.finished.phase).toBe('idle');
  }, 35_000);
});
