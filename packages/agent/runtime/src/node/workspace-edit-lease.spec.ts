import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  editWorkspaceLease,
  digest,
  workspaceCoordinationPath,
  type WorkspaceEditCredential,
} from '@w-sue/verd-board-file-workspace';
import { createFsWorkspaceHost } from './workspace-host-fs';

const roots: string[] = [];
const opened: {
  host: ReturnType<typeof createFsWorkspaceHost>;
  handle: { key: string; name: string };
}[] = [];
afterEach(async () => {
  for (const { host, handle } of opened.splice(0))
    await host.closeWorkspace(handle);
  for (const root of roots.splice(0)) {
    await fs.rm(path.dirname(await workspaceCoordinationPath(root)), {
      recursive: true,
      force: true,
    });
    await fs.rm(root, { recursive: true, force: true });
  }
});
const open = async (
  root: string,
  actor: 'ui' | 'agent',
  credential?: () => WorkspaceEditCredential | undefined,
) => {
  const host = createFsWorkspaceHost({
    defaultRoot: () => root,
    editActor: actor,
    editLease: credential,
  });
  const handle = (await host.openWorkspace({ path: root }))!;
  opened.push({ host, handle });
  return { host, handle };
};
const nativeFile = (id: string) =>
  JSON.stringify({
    format: 'verd-frame',
    version: 2,
    frame: {
      id,
      kind: 'frame',
      cellType: 'frame',
      geometry: { x: 0, y: 0, width: 100, height: 100 },
      children: [],
      groups: [],
    },
    cells: {},
  });

describe('filesystem host authoring lease', () => {
  it('keeps external reads side-effect free and guards all content writers', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-host-lease-'));
    roots.push(root);
    const ui = await open(root, 'ui');
    await fs.writeFile(
      path.join(root, 'AGENTS.md'),
      'Keep exactly this user draft\n',
    );
    const before = await fs.stat(path.join(root, 'AGENTS.md'));
    let credential: WorkspaceEditCredential | undefined;
    const agent = await open(root, 'agent', () => credential);
    expect(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8')).toBe(
      'Keep exactly this user draft\n',
    );
    expect((await fs.stat(path.join(root, 'AGENTS.md'))).mtimeMs).toBe(
      before.mtimeMs,
    );
    const request = {
      transactionId: 'agent-create',
      writes: [
        {
          path: 'Board.verd.json',
          content: nativeFile('board'),
          expectedVersion: null,
        },
      ],
    };
    expect(await agent.host.commit(agent.handle, request)).toMatchObject({
      outcome: 'rejected',
      reason: 'edit-locked',
      path: 'EDIT_LEASE_REQUIRED',
    });
    await expect(agent.host.initializeAgent!(agent.handle)).rejects.toThrow(
      'EDIT_LEASE_REQUIRED',
    );
    credential = (
      await editWorkspaceLease(root, { type: 'acquire', ownerId: 'test-agent' })
    ).credential!;
    expect(
      await ui.host.commit(ui.handle, {
        ...request,
        transactionId: 'user-create',
      }),
    ).toMatchObject({
      outcome: 'rejected',
      reason: 'edit-locked',
      path: 'WORKSPACE_EDIT_LOCKED',
    });
    const committed = await agent.host.commit(agent.handle, {
      ...request,
      authoringPlanIntegrity: 'plan-1',
    });
    expect(committed).toMatchObject({
      outcome: 'applied',
      authoringPlanIntegrity: 'plan-1',
    });
    expect(
      await agent.host.commit(agent.handle, {
        ...request,
        authoringPlanIntegrity: 'different-plan',
      }),
    ).toMatchObject({ outcome: 'rejected', reason: 'invalid' });
    // Navigation remains writable; shared workspace settings are content inputs.
    const snapshot = await ui.host.readSnapshot(ui.handle);
    expect(
      (
        await ui.host.commit(ui.handle, {
          transactionId: 'settings',
          config: {
            expectedVersion: snapshot.config.version,
            value: { ...snapshot.config.value, name: 'Renamed preference' },
          },
        })
      ).reason,
    ).toBe('edit-locked');
    expect(
      (
        await ui.host.commit(ui.handle, {
          transactionId: 'navigation',
          session: { tabs: [], activeTabId: null, expandedDirs: [] },
        })
      ).outcome,
    ).toBe('applied');
    await editWorkspaceLease(root, { type: 'release', credential });
    credential = undefined;
    expect(
      await agent.host.commit(agent.handle, {
        ...request,
        transactionId: 'agent-without-lock',
      }),
    ).toMatchObject({
      outcome: 'rejected',
      reason: 'edit-locked',
      path: 'EDIT_LEASE_REQUIRED',
    });
  });

  it('replays an interrupted transaction before recovery is acknowledged and editing resumes', async () => {
    const root = await fs.mkdtemp(
      path.join(os.tmpdir(), 'verd-recovery-lease-'),
    );
    roots.push(root);
    const ui = await open(root, 'ui');
    const lease = await editWorkspaceLease(root, {
      type: 'acquire',
      ownerId: 'agent',
    });
    await ui.host.editLock!(ui.handle, {
      type: 'register',
      clientId: 'window',
    });
    const released = await editWorkspaceLease(root, {
      type: 'release',
      credential: lease.credential!,
    });
    expect(released.state.phase).toBe('recovering');
    const content = nativeFile('recovered');
    const stage = path.join(
      root,
      '.verdscrolls/transactions/interrupted.staging',
    );
    await fs.mkdir(stage, { recursive: true });
    await fs.writeFile(path.join(stage, 'incoming'), content);
    await fs.writeFile(
      path.join(root, '.verdscrolls/transactions/interrupted.json'),
      JSON.stringify({
        transactionId: 'interrupted',
        phase: 'applying',
        createdAt: Date.now(),
        ops: [
          {
            kind: 'write',
            path: 'Recovered.verd.json',
            before: null,
            after: digest(content),
            staged: 'transactions/interrupted.staging/incoming',
          },
        ],
      }),
    );
    // An early ACK cannot unlock around an unresolved journal. It triggers
    // recovery, then requires the client to read its result before re-ACKing.
    await expect(
      ui.host.editLock!(ui.handle, {
        type: 'ack',
        clientId: 'window',
        requestId: released.state.requestId!,
        outcome: 'ready',
      }),
    ).rejects.toThrow('EDIT_RECOVERY_RELOAD_REQUIRED');
    expect(
      (await editWorkspaceLease(root, { type: 'status' })).state.phase,
    ).toBe('recovering');
    const snapshot = await ui.host.readSnapshot(ui.handle);
    expect(
      snapshot.canvases.some(({ file }) => file?.frame.id === 'recovered'),
    ).toBe(true);
    const settled = await ui.host.editLock!(ui.handle, {
      type: 'ack',
      clientId: 'window',
      requestId: released.state.requestId!,
      outcome: 'ready',
    });
    expect(settled.state.phase).toBe('idle');
    expect(
      JSON.parse(
        await fs.readFile(
          path.join(root, '.verdscrolls/receipts/interrupted.json'),
          'utf8',
        ),
      ).outcome,
    ).toBe('applied');
  });
});
