import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { it, expect, vi } from 'vitest';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rename, rm, writeFile, readFile } from 'node:fs/promises';
import { createFsWorkspaceHost } from './workspace-host-fs';
import { createSharing } from './sharing';
import { contentRequest, FileOwners, visible } from './sharing-protocol';
import type { WorkspaceHostSnapshot } from '@w-sue/verd-board-app/headless';

it('limits remote files and coordinates writers across windows', () => {
  for (const path of [
    '.git/a.md',
    '../a.md',
    'AGENTS.md',
    'a/.env',
    'skills/test/SKILL.md',
    'a.ts',
  ])
    expect(visible(path)).toBe(false);
  expect(() =>
    contentRequest({ transactionId: 'a', purge: ['1'] }, 'device'),
  ).toThrow();
  const locks = new FileOwners();
  const req = {
    transactionId: 'one',
    writes: [{ path: 'a.md', content: 'text', expectedVersion: null }],
  };
  expect(locks.acquire('a', req, 0)).toBe(true);
  expect(locks.acquire('b', req, 500)).toBe(false);
  expect(locks.acquire('b', req, 45001)).toBe(true);
});
it('pairs Desktop instances over TLS, filters snapshots, saves, revokes and retains drafts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'verd-share-'));
  const dir = join(root, 'docs');
  const host = createFsWorkspaceHost({ defaultRoot: () => dir });
  const opts = {
    approve: async () => true,
    encrypt: (s: string) => s,
    decrypt: (s: string) => s,
    exportDraft: async () => {},
  };
  const server = createSharing(host, join(root, 'server'), opts);
  const desktop = createSharing(host, join(root, 'client'), opts);
  const h = (await host.openWorkspace({ create: true, path: dir }))!;
  try {
    const git = async (...args: string[]) =>
      promisify(execFile)('git', ['-C', dir, ...args]);
    await git('init', '-b', 'writing');
    await writeFile(join(dir, 'note.md'), 'original');
    await writeFile(join(dir, 'private.ts'), 'secret');
    const hidden = 'assets/' + 'b'.repeat(64) + '.png';
    await host.commit(h, {
      transactionId: 'hidden-resource',
      resourceWrites: [
        { path: hidden, content: new Uint8Array([1]), expectedVersion: null },
      ],
    });
    let admissions = 0;
    await expect(
      host.commitGuarded(
        h,
        {
          transactionId: 'late-revocation',
          writes: [
            { path: 'blocked.md', content: 'blocked', expectedVersion: null },
          ],
        },
        async () => {
          if (++admissions === 2) throw new Error('authorization changed');
        },
      ),
    ).rejects.toThrow('authorization changed');
    await expect(readFile(join(dir, 'blocked.md'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const invite = await server.management(h.key, {
      op: 'invite',
      editable: true,
      ip: '127.0.0.1',
    });
    const connect = () =>
      desktop.management(undefined, {
        op: 'connect',
        invitation: invite.invitation,
        code: invite.code,
      });
    await connect();
    await expect(connect()).rejects.toThrow();
    const key = desktop.open((await desktop.history())[0].id).key;
    const snapshot = (await desktop.remote(
      'snapshot',
      key,
      null,
    )) as WorkspaceHostSnapshot;
    expect(snapshot.context).toBeUndefined();
    expect(snapshot.resources?.some((r) => r.key === hidden)).toBe(false);
    await expect(
      desktop.remote('read-resource', key, hidden),
    ).rejects.toThrow();
    expect(JSON.stringify(snapshot)).not.toContain('private.ts');
    await expect(
      desktop.remote('read-file', key, 'private.ts'),
    ).rejects.toThrow();
    const req = {
      transactionId: 'save',
      writes: [
        {
          path: 'note.md',
          expectedVersion: snapshot.entries.find((e) => e.path === 'note.md')!
            .version!,
          content: 'changed',
        },
      ],
    };
    expect(await desktop.remote('commit', key, req)).toMatchObject({
      outcome: 'applied',
    });
    expect(await readFile(join(dir, 'note.md'), 'utf8')).toBe('changed');
    expect(await desktop.remote('commit', key, req)).toMatchObject({
      outcome: 'applied',
    });
    const path = 'note.md';
    const owners = server.rooms.get(h.key)!.owners;
    expect(
      owners.presence('local', { action: 'request', path }, true),
    ).toMatchObject({ blocked: true, waiting: true });
    const { ticket } = (await desktop.remote('presence', key, {
      action: 'poll',
      path,
    })) as { ticket: string };
    expect(ticket).toBeTruthy();
    await desktop.remote('presence', key, { action: 'publish', path });
    expect(owners.presence('local', { action: 'poll' }, true).target).toBe(
      path,
    );
    await desktop.remote('presence', key, { action: 'accept', path, ticket });
    expect(
      await desktop.remote('presence', key, { action: 'poll', path }),
    ).toMatchObject({ blocked: true });
    expect(
      owners.presence('local', { action: 'poll', path }, true).blocked,
    ).toBe(false);
    server.stop();
    await server.management(h.key, { op: 'resume' });
    expect(await desktop.remote('read-file', key, 'note.md')).toMatchObject({
      path: 'note.md',
    });
    await git('symbolic-ref', 'HEAD', 'refs/heads/other');
    await expect(desktop.remote('snapshot', key, null)).rejects.toThrow();
    await git('symbolic-ref', 'HEAD', 'refs/heads/writing');
    const status = await server.management(h.key, { op: 'status' });
    await server.management(h.key, { op: 'revoke', id: status.devices[0].id });
    await expect(desktop.remote('commit', key, req)).rejects.toThrow();
    const readInvite = await server.management(h.key, {
      op: 'invite',
      editable: false,
    });
    await desktop.management(undefined, {
      op: 'connect',
      invitation: readInvite.invitation,
      code: readInvite.code,
    });
    const viewer = desktop.open((await desktop.history())[1].id);
    const edit = vi.spyOn(host, 'editLock');
    await desktop.remote('edit-lock', viewer.key, {
      type: 'register',
      clientId: 'viewer',
    });
    expect(edit).toHaveBeenLastCalledWith(expect.anything(), {
      type: 'status',
    });
    edit.mockRestore();
    await rename(join(dir, '.git'), join(root, 'old-git'));
    await expect(
      desktop.remote('snapshot', viewer.key, null),
    ).rejects.toThrow();
    server.stop();
    const plain = await server.management(h.key, {
      op: 'invite',
      editable: false,
      ip: '127.0.0.1',
    });
    await desktop.management(undefined, {
      op: 'connect',
      invitation: plain.invitation,
      code: plain.code,
    });
    const plainKey = desktop.open((await desktop.history())[2].id).key;
    await desktop.remote('snapshot', plainKey, null);
    await git('init', '-b', 'new');
    await expect(desktop.remote('snapshot', plainKey, null)).rejects.toThrow();
    const restarted = createSharing(host, join(root, 'client'), opts);
    expect(
      (await restarted.management(undefined, { op: 'status' })).drafts,
    ).toHaveLength(1);
  } finally {
    server.stop();
    await host.closeWorkspace(h);
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

it('expires requests, rejects stale approvals, isolates files and excludes read-only requesters', () => {
  const owners = new FileOwners(),
    path = 'A.md';
  const write = {
    transactionId: 'id',
    writes: [{ path, expectedVersion: null, content: 'x' }],
  };
  owners.acquire('a', write, 0);
  expect(
    owners.presence('b', { path, action: 'request' }, false, 1).waiting,
  ).toBeUndefined();
  owners.presence('b', { path, action: 'request' }, true, 2);
  const old = owners.presence('a', { path, action: 'poll' }, true, 3).ticket;
  owners.presence('a', { path, action: 'decline', ticket: old }, true, 4);
  owners.presence('c', { path, action: 'request' }, true, 5);
  expect(() =>
    owners.presence('a', { path, action: 'accept', ticket: old }, true, 6),
  ).toThrow();
  expect(
    owners.presence('b', { path: 'B.md', action: 'poll' }, true, 7).blocked,
  ).toBe(false);
  expect(
    owners.presence('c', { path, action: 'poll' }, true, 50000).blocked,
  ).toBe(false);
});
