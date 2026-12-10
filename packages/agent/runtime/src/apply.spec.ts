import { afterEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyPreparedBatch } from './apply';
import { planIntegrity, prepareAuthoringBatch } from './authoring';
import { digest, readNativeSnapshot } from './node/workspace-lock';
import { initializeWorkspaceProject } from './node/test-workspace-init';
import { editWorkspaceLease } from './node/authoring-lease';
import type { WorkspaceEditCredential } from '@w-sue/verd-board-workspace';

const staged = vi.hoisted(() => ({
  failure: undefined as 'version-conflict' | 'lost-response' | undefined,
  commits: 0,
  afterLeaseCheck: undefined as (() => Promise<void>) | undefined,
}));
vi.mock('./node/authoring-lease', async (load) => {
  const leases = await load<typeof import('./node/authoring-lease')>();
  return {
    ...leases,
    checkedAuthoringLease: async (
      ...args: Parameters<typeof leases.checkedAuthoringLease>
    ) => {
      const binding = await leases.checkedAuthoringLease(...args);
      const after = staged.afterLeaseCheck;
      staged.afterLeaseCheck = undefined;
      await after?.();
      return binding;
    },
  };
});
vi.mock('./node/workspace-host-fs', async (load) => {
  const runtime = await load<typeof import('./node/workspace-host-fs')>();
  return {
    ...runtime,
    createFsWorkspaceHost(
      ...args: Parameters<typeof runtime.createFsWorkspaceHost>
    ) {
      const host = runtime.createFsWorkspaceHost(...args);
      const commit = host.commit.bind(host);
      host.commit = async (handle, request) => {
        if (!request.expectedWorkspaceVersion) return commit(handle, request);
        ++staged.commits;
        if (staged.failure === 'version-conflict') {
          return {
            outcome: 'rejected',
            transactionId: request.transactionId,
            reason: 'version-conflict',
            path: '.verdscrolls/shared',
          };
        }
        const receipt = await commit(handle, request);
        if (staged.failure === 'lost-response')
          throw new Error('Lost response');
        return receipt;
      };
      return host;
    },
  };
});

let root: string | undefined;
let credential: WorkspaceEditCredential | undefined;
afterEach(async () => {
  staged.failure = undefined;
  staged.commits = 0;
  staged.afterLeaseCheck = undefined;
  if (root && credential)
    await editWorkspaceLease(root, { type: 'release', credential });
  credential = undefined;
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

async function twoFilePlan() {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-batch-'));
  await initializeWorkspaceProject(root);
  credential = (
    await editWorkspaceLease(root, { type: 'acquire', ownerId: 'batch-test' })
  ).credential;
  const snapshot = await readNativeSnapshot(root);
  const files = ['one', 'two'];
  const plan = await prepareAuthoringBatch(
    snapshot,
    files.map((name) => ({
      type: 'file.create',
      kind: 'document',
      id: name,
      title: name,
      path: name + '.verd-doc.json',
    })),
  );
  return { root, snapshot, plan };
}

it('stops a reviewed batch after a path-specific conditional commit rejection', async () => {
  const { root, snapshot, plan } = await twoFilePlan();
  staged.failure = 'version-conflict';
  await expect(applyPreparedBatch(root, plan, credential)).rejects.toThrow(
    'VERSION_CONFLICT',
  );
  expect(staged.commits).toBe(1);
  expect((await readNativeSnapshot(root)).entries).toEqual(snapshot.entries);
});

it('confirms a written multi-file batch from its original receipt after a lost response', async () => {
  const { root, plan } = await twoFilePlan();
  staged.failure = 'lost-response';
  await expect(applyPreparedBatch(root, plan, credential)).rejects.toThrow(
    'COMMIT_UNCONFIRMED',
  );
  const after = await readNativeSnapshot(root);
  expect(after.entries.map((entry) => entry.path).sort()).toEqual([
    'one.verd-doc.json',
    'two.verd-doc.json',
  ]);
  expect(await applyPreparedBatch(root, plan)).toMatchObject({
    outcome: 'applied',
    transactionId: plan.transactionId,
  });
  expect(staged.commits).toBe(1);
  expect(await readNativeSnapshot(root)).toEqual(after);
});

it('requires the current lease and rejects a new holder applying an old holder plan', async () => {
  const { root, plan } = await twoFilePlan();
  await expect(applyPreparedBatch(root, plan)).rejects.toThrow(
    'EDIT_LEASE_REQUIRED',
  );
  if (!credential) throw new Error('Missing test lease');
  await editWorkspaceLease(root, { type: 'release', credential });
  credential = (
    await editWorkspaceLease(root, { type: 'acquire', ownerId: 'next-holder' })
  ).credential;
  await expect(applyPreparedBatch(root, plan, credential)).rejects.toThrow(
    'EDIT_LEASE_STALE',
  );
  expect((await readNativeSnapshot(root)).entries).toEqual([]);
});

it('does not execute a legacy plan without a confirmed receipt', async () => {
  const { root, plan } = await twoFilePlan();
  const legacy = { ...plan, version: 1 as const, editLease: undefined };
  legacy.integrity = planIntegrity(legacy);
  await expect(applyPreparedBatch(root, legacy, credential)).rejects.toThrow(
    'EDIT_LEASE_REQUIRED',
  );
  expect((await readNativeSnapshot(root)).entries).toEqual([]);
});

it('does not migrate legacy metadata when ownership is revoked after the initial lease check', async () => {
  const { root, plan } = await twoFilePlan();
  const oldCredential = credential;
  if (!oldCredential) throw new Error('Missing test lease');
  await fs.rename(
    path.join(root, '.verdscrolls'),
    path.join(root, '.verdboard'),
  );
  staged.afterLeaseCheck = async () => {
    await editWorkspaceLease(root, {
      type: 'release',
      credential: oldCredential,
    });
    credential = undefined;
  };
  await expect(applyPreparedBatch(root, plan, oldCredential)).rejects.toThrow(
    'EDIT_LEASE_STALE',
  );
  await expect(fs.stat(path.join(root, '.verdscrolls'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
  expect(
    (await fs.stat(path.join(root, '.verdboard/config.json'))).isFile(),
  ).toBe(true);
  expect(staged.commits).toBe(0);
});

it.each(['prepared', 'applying'] as const)(
  'never starts an old %s journal with a revoked credential, and confirms only recovery that already began publishing',
  async (phase) => {
    const { root, plan } = await twoFilePlan();
    const oldCredential = credential;
    if (!oldCredential) throw new Error('Missing test lease');
    const stagedDirectory = `transactions/${plan.transactionId}.staging`;
    await fs.mkdir(path.join(root, '.verdscrolls', stagedDirectory), {
      recursive: true,
    });
    const ops = [];
    for (const [index, entry] of plan.files.entries()) {
      const source = JSON.stringify(entry.file);
      const staged = `${stagedDirectory}/${index}.json`;
      await fs.writeFile(path.join(root, '.verdscrolls', staged), source);
      ops.push({
        kind: 'write',
        path: entry.path,
        before: null,
        after: digest(source),
        staged,
      });
    }
    const journal = path.join(
      root,
      '.verdscrolls/transactions',
      plan.transactionId + '.json',
    );
    await fs.writeFile(
      journal,
      JSON.stringify({
        transactionId: plan.transactionId,
        authoringPlanIntegrity: plan.integrity,
        phase,
        createdAt: Date.now(),
        ops,
      }),
    );
    await editWorkspaceLease(root, {
      type: 'release',
      credential: oldCredential,
    });
    credential = undefined;
    await expect(applyPreparedBatch(root, plan, oldCredential)).rejects.toThrow(
      'EDIT_LEASE_STALE',
    );
    expect((await readNativeSnapshot(root)).entries).toEqual([]);
    credential = (
      await editWorkspaceLease(root, {
        type: 'acquire',
        ownerId: 'recovery-holder',
      })
    ).credential;
    await expect(fs.stat(journal)).rejects.toMatchObject({ code: 'ENOENT' });
    if (phase === 'applying') {
      expect((await readNativeSnapshot(root)).entries).toHaveLength(2);
      expect(await applyPreparedBatch(root, plan)).toMatchObject({
        outcome: 'applied',
        transactionId: plan.transactionId,
        authoringPlanIntegrity: plan.integrity,
      });
    } else {
      expect((await readNativeSnapshot(root)).entries).toEqual([]);
      await expect(applyPreparedBatch(root, plan, credential)).rejects.toThrow(
        'EDIT_LEASE_STALE',
      );
    }
    expect(staged.commits).toBe(0);
  },
);
