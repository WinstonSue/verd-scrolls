import { randomBytes, randomInt } from 'node:crypto';
import { hostname } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import {
  mkdir,
  realpath,
  lstat,
  readFile,
  readdir,
  unlink,
  stat,
} from 'node:fs/promises';
import {
  encodeServiceValue,
  decodeServiceValue,
  type WorkspaceHandle,
  type WorkspaceHostSnapshot,
  type WorkspaceSessionState,
  type WorkspaceEditLockRequest,
  type CommitRequest,
  type CommitReceipt,
  type ConflictResolution,
  type ChangeHint,
} from '@w-sue/verd-board-app/headless';

import type { createFsWorkspaceHost } from './workspace-host-fs';
import {
  check,
  hash,
  newId,
  contentRequest,
  project,
  FileOwners,
  type PresenceRequest,
} from './sharing-protocol';
import { listen, send, addresses, save } from './sharing-network';

type Host = ReturnType<typeof createFsWorkspaceHost>;
type Grant = { id: string; name: string; editable: boolean; key: string };
type Peer = {
  id: string;
  token: string;
  invitation: string;
  name: string;
  editable: boolean;
  pinned?: boolean;
};
type Room = {
  clients: Map<string, Set<string>>;
  writing: Set<Promise<CommitReceipt>>;
  identity: string;
  handle: WorkspaceHandle;
  owners: FileOwners;
  revision: number;
  dispose: () => void;
};
type Packet = { op: string; name?: string; input?: unknown; client: string };
type Connection = {
  peer: Peer;
  revision?: number;
  offline: boolean;
  draft?: Promise<void>;
  listeners: Set<(hint: ChangeHint) => void>;
};
type Network = Awaited<ReturnType<typeof listen>>;
type Invite = {
  code: string;
  key: string;
  editable: boolean;
  until: number;
  remaining: number;
};
export interface SharingCommand {
  op:
    | 'status'
    | 'resume'
    | 'invite'
    | 'connect'
    | 'revoke'
    | 'stop'
    | 'export'
    | 'recover';
  ip?: string;
  editable?: boolean;
  id?: string;
  code?: string;
  invitation?: string;
}
export function createSharing(
  host: Host,
  root: string,
  options: {
    approve: (
      name: string,
      workspace: string,
      editable: boolean,
    ) => Promise<boolean>;
    encrypt: (value: string) => string;
    decrypt: (value: string) => string;
    exportDraft: (req: CommitRequest) => Promise<void>;
  },
) {
  const rooms = new Map<string, Room>();
  const grants = new Map<string, Grant>();
  const connections = new Map<string, Connection>();
  let peers: Peer[] = [];
  let server: Network | undefined,
    invite: Invite | undefined,
    ip = '';
  type Saved = { ip: string; port: number; grants: [string, Grant][] };
  async function repository(root: string) {
    let dir = await realpath(root);
    for (;;) {
      const marker = join(dir, '.git');
      const meta = await lstat(marker).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (meta?.isDirectory()) return marker;
      if (meta) {
        check(meta.isFile());
        const link = /^gitdir: (.+)$/.exec(
          (await readFile(marker, 'utf8')).trimEnd(),
        );
        check(link);
        return realpath(resolve(dir, link[1]));
      }
      if (dirname(dir) === dir) return undefined;
      dir = dirname(dir);
    }
  }
  const identity = async (key: string) => {
    const ws = host.workspaces.get(key);
    check(ws);
    const gitDirectory = await repository(ws.root);
    const meta = await stat(ws.root, { bigint: true });
    return hash(
      JSON.stringify([
        ws.root,
        String(meta.dev),
        String(meta.ino),
        String(meta.birthtimeNs),
        ws.generation,
        gitDirectory,
        gitDirectory
          ? await readFile(join(gitDirectory, 'HEAD'), 'utf8')
          : null,
      ]),
    );
  };
  const savedPath = (id: string) => join(root, id + '.grants');
  async function previous(id: string): Promise<Saved | undefined> {
    try {
      return JSON.parse(options.decrypt(await readFile(savedPath(id), 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return undefined;
    }
  }
  let persistence = Promise.resolve();
  function remember(room: Room) {
    check(server);
    const value = options.encrypt(
      JSON.stringify({
        ip,
        port: server.port,
        grants: [...grants].filter(([, g]) => g.key === room.handle.key),
      }),
    );
    persistence = persistence
      .catch(() => {})
      .then(() => save(savedPath(room.identity), value));
    return persistence;
  }
  const peerFile = join(root, 'peers');
  const ready = async () => {
    await mkdir(root, { recursive: true, mode: 0o700 });
    try {
      peers = JSON.parse(options.decrypt(await readFile(peerFile, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  };
  let init: Promise<void> | undefined;
  const load = () => (init ??= ready());
  const persist = () => save(peerFile, options.encrypt(JSON.stringify(peers)));
  const shared = (key: string) => rooms.has(key);
  function stop() {
    invite = undefined;
    server?.close();
    server = undefined;
    grants.clear();
    for (const r of rooms.values()) r.dispose();
    rooms.clear();
  }
  function allowance(token: string) {
    if (grants.has(hash(token))) return 64 * 1024 * 1024;
    if (!invite || invite.until <= Date.now() || invite.remaining <= 0)
      return 0;
    if (invite.code !== token) {
      invite.remaining--;
      return 0;
    }
    return 4096;
  }
  async function processPacket(value: unknown, token: string) {
    const { op, name, input, client } = value as Packet;
    check(typeof client === 'string' && client.length < 128);
    if (op === 'pair') {
      const pending = invite;
      check(
        pending &&
          pending.until > Date.now() &&
          pending.remaining > 0 &&
          pending.code === token,
      );
      invite = undefined;
      const room = rooms.get(pending.key);
      check(
        room &&
          typeof name === 'string' &&
          name.length > 0 &&
          name.length <= 100 &&
          Array.from(name).every((c) => c.charCodeAt(0) >= 32),
      );
      const editable = pending.editable;
      check(await options.approve(name, room.handle.name, editable));
      check((await identity(pending.key)) === room.identity);
      check(rooms.get(pending.key) === room);
      const secret = randomBytes(32).toString('hex'),
        id = newId();
      grants.set(hash(secret), { id, name, key: pending.key, editable });
      try {
        await remember(room);
      } catch (e) {
        grants.delete(hash(secret));
        throw e;
      }
      return {
        id,
        token: secret,
        editable,
        name: room.handle.name + ' · ' + hostname(),
      };
    }
    const grant = grants.get(hash(token));
    check(grant);
    const room = rooms.get(grant.key);
    check(room);
    const h = room.handle,
      owner = hash(grant.id + client);
    const allowed = () => check(grants.get(hash(token)) === grant);
    const revalidate = async () => {
      check((await identity(h.key)) === room.identity);
      allowed();
    };
    await revalidate();
    const clients = room.clients.get(grant.id) ?? new Set<string>();
    if (grant.editable && !clients.has(owner)) {
      check(clients.size < 64);
      clients.add(owner);
      room.clients.set(grant.id, clients);
    }
    if (op === 'presence') {
      const req = input as PresenceRequest;
      if (req.action === 'publish') {
        const visible = project(await host.readSnapshot(h)).entries;
        await revalidate();
        check(visible.some((e) => e.path === req.path && e.kind === 'file'));
      }
      return room.owners.presence(owner, req, grant.editable);
    }
    if (op === 'poll') {
      const lock: WorkspaceEditLockRequest = grant.editable
        ? (input as WorkspaceEditLockRequest)
        : { type: 'status' };
      check(
        ['register', 'heartbeat', 'ack', 'unregister', 'status'].includes(
          lock.type,
        ),
      );
      if (lock.type === 'unregister') {
        room.owners.release(owner);
        clients.delete(owner);
      }
      const result = await host.editLock!(
        h,
        lock.type === 'status'
          ? { type: 'status' }
          : lock.type === 'ack'
            ? {
                type: 'ack',
                clientId: owner,
                requestId: lock.requestId,
                outcome: lock.outcome === 'ready' ? 'ready' : 'blocked',
              }
            : {
                type: lock.type as 'register' | 'heartbeat' | 'unregister',
                clientId: owner,
              },
      ).catch((e) => {
        if (
          lock.type === 'heartbeat' &&
          String(e).includes('EDIT_UI_NOT_REGISTERED')
        )
          return host.editLock!(h, { type: 'register', clientId: owner });
        throw e;
      });
      if (grants.get(hash(token)) !== grant && grant.editable) {
        await host.editLock!(h, { type: 'unregister', clientId: owner });
      }
      await revalidate();
      const {
        phase,
        fence,
        requestId,
        coordinationGeneration,
        workspaceGeneration,
      } = result.state;
      return {
        state: {
          phase,
          fence,
          requestId,
          coordinationGeneration,
          workspaceGeneration,
        },
        revision: room.revision,
      };
    }
    const snapshot = project(await host.readSnapshot(h));
    await revalidate();
    if (op === 'snapshot') return snapshot;
    if (op === 'file' || op === 'resource') {
      check(typeof input === 'string');
      if (op === 'file')
        check(
          snapshot.entries.some((e) => e.kind === 'file' && e.path === input),
        );
      else check(snapshot.resources?.some((r) => r.key === input));
      const raw = await (op === 'file'
        ? host.readFile(h, input)
        : host.readResource(h, input));
      await revalidate();
      check(
        raw.version ===
          (op === 'file'
            ? snapshot.entries.find((e) => e.path === input)?.version
            : snapshot.resources?.find((r) => r.key === input)?.version),
      );
      return raw;
    }
    check(op === 'commit' && grant.editable);
    const req = contentRequest(input as CommitRequest, grant.id);
    const listed = (path: string) =>
      snapshot.entries.some((e) => e.path === path && e.kind === 'file');
    for (const w of req.writes ?? [])
      check(w.expectedVersion === null || listed(w.path));
    for (const m of req.moves ?? []) check(listed(m.from));
    for (const t of req.trash ?? []) check(listed(t.path));
    if (!room.owners.acquire(owner, req))
      return { outcome: 'rejected', reason: 'edit-locked' };
    req.editLease = { clientId: owner };
    req.authoringPlanIntegrity = hash(
      JSON.stringify(encodeServiceValue({ ...req, editLease: undefined })),
    );
    const writing = host.commitGuarded(h, req, revalidate);
    room.writing.add(writing);
    try {
      const receipt = await writing;
      await revalidate();
      return receipt;
    } finally {
      room.writing.delete(writing);
    }
  }
  async function management(active: string | undefined, cmd: SharingCommand) {
    await load();
    const ws = active && host.workspaces.get(active);
    const currentIdentity = ws && active ? await identity(active) : undefined;
    const prior =
      currentIdentity && active && !rooms.has(active)
        ? await previous(currentIdentity)
        : undefined;
    if (cmd.op === 'invite' || cmd.op === 'resume') {
      check(currentIdentity);
      const restore = cmd.op === 'resume' ? prior : undefined;
      if (cmd.op === 'resume')
        check(
          restore &&
            (!server || (server.port === restore.port && ip === restore.ip)),
        );
      check(ws && active);
      if (!server) {
        const address = restore?.ip ?? cmd.ip ?? '';
        check(addresses().includes(address) || address === '127.0.0.1');
        ip = address;
        server = await listen(
          root,
          ip,
          processPacket,
          allowance,
          restore?.port,
        );
      }
      if (!rooms.has(active)) {
        const handle = { key: active, name: ws.name, readonly: ws.readonly };
        const room: Room = {
          identity: currentIdentity,
          clients: new Map(),
          writing: new Set(),
          handle,
          owners: new FileOwners(),
          revision: 0,
          dispose: () => {},
        };
        room.dispose = host.subscribe(handle, () => room.revision++);
        rooms.set(active, room);
      }
      check(rooms.get(active)?.identity === currentIdentity);
      if (restore) {
        for (const [token, g] of restore.grants)
          grants.set(token, {
            ...g,
            key: active,
            editable: g.editable && !ws.readonly,
          });
      } else
        invite = {
          code: String(randomInt(10000000, 100000000)),
          key: active,
          editable: !!cmd.editable && !ws.readonly,
          until: Date.now() + 300000,
          remaining: 5,
        };
    }
    if (cmd.op === 'connect') {
      const invitation = cmd.invitation?.trim();
      check(invitation && cmd.code && /^\d{8}$/.test(cmd.code));
      const result = (await send(invitation, cmd.code, {
        op: 'pair',
        name: hostname(),
        client: newId(),
      })) as Peer;
      check(
        typeof result.name === 'string' &&
          typeof result.token === 'string' &&
          /^[a-f0-9-]{36}$/.test(result.id),
      );
      peers.push({
        id: 'remote:' + result.id,
        name: result.name,
        editable: result.editable === true,
        token: result.token,
        invitation,
      });
      await persist();
    }
    if (cmd.op === 'revoke')
      for (const [key, g] of grants)
        if (g.id === cmd.id) {
          grants.delete(key);
          const room = rooms.get(g.key);
          if (room) {
            const sessions = room.clients.get(g.id) ?? new Set<string>();
            for (const client of sessions) room.owners.release(client);
            room.clients.delete(g.id);
            await remember(room);
            await Promise.allSettled([...room.writing]);
            await Promise.all(
              [...sessions].map((clientId) =>
                host.editLock!(room.handle, { type: 'unregister', clientId }),
              ),
            );
          }
        }
    if (cmd.op === 'stop') {
      const activeWrites = [...rooms.values()].flatMap((r) => [...r.writing]);
      const clients = [...rooms.values()].flatMap((room) =>
        [...room.clients.values()].flatMap((ids) =>
          [...ids].map((clientId) => ({ handle: room.handle, clientId })),
        ),
      );
      stop();
      await Promise.allSettled(activeWrites);
      await Promise.all(
        clients.map(({ handle, clientId }) =>
          host.editLock!(handle, { type: 'unregister', clientId }),
        ),
      );
    }
    const drafts = (await readdir(root)).filter((p) =>
      /^[0-9a-f]{64}\.draft$/.test(p),
    );
    if (cmd.op === 'export' || cmd.op === 'recover') {
      check(cmd.id && drafts.includes(cmd.id));
      const path = join(root, cmd.id);
      const draft = decodeServiceValue(
        JSON.parse(await readFile(path, 'utf8')),
      ) as { id: string; req: CommitRequest };
      if (cmd.op === 'export') await options.exportDraft(draft.req);
      else {
        const peer = peers.find((p) => p.id === draft.id);
        check(peer);
        const receipt = (await send(peer.invitation, peer.token, {
          op: 'commit',
          input: draft.req,
          client: newId(),
        })) as CommitReceipt;
        if (receipt.outcome !== 'applied')
          throw new Error('文件已变化或被占用，已保留草稿，请另存或稍后重试');
        await unlink(path);
      }
    }
    return {
      resume: prior?.grants
        .map(([, g]) => g.name + (g.editable ? ' · 编辑' : ' · 只读'))
        .join('、'),
      addresses: [...addresses(), '127.0.0.1'],
      ip: server ? ip : '',
      workspace: ws ? ws.name : '',
      invitation:
        invite && invite.until > Date.now() ? server?.invitation : undefined,
      code: invite?.code,
      rooms: [...rooms.values()].map((r) => r.handle.name),
      devices: [...grants.values()].map((g) => ({
        id: g.id,
        name: g.name,
        editable: g.editable,
        workspace: rooms.get(g.key)?.handle.name,
      })),
      drafts: drafts.filter((d) => cmd.op !== 'recover' || cmd.id !== d),
    };
  }
  async function history() {
    await load();
    return peers.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.editable ? '远程 · 可编辑' : '远程 · 只读',
      pinned: p.pinned,
      lastOpenedAt: 0,
    }));
  }
  async function update(req: {
    id: string;
    pinned?: boolean;
    remove?: boolean;
  }) {
    const p = peers.find((p) => p.id === req.id);
    check(p);
    if (req.remove) peers = peers.filter((v) => v !== p);
    else p.pinned = req.pinned;
    await persist();
  }
  function open(id: string) {
    const peer = peers.find((p) => p.id === id);
    check(peer);
    const key = 'remote:' + newId();
    connections.set(key, { peer, offline: false, listeners: new Set() });
    return {
      key,
      isDefault: false,
      historyId: id,
      name: peer.name,
      readonly: !peer.editable,
    };
  }
  async function remote(
    channel: string,
    key: string,
    input: unknown,
  ): Promise<unknown> {
    const c = connections.get(key);
    check(c);
    const { peer } = c;
    const rpc = (op: string, value?: unknown) =>
      send(peer.invitation, peer.token, { op, input: value, client: key });
    const nav = join(root, hash(peer.id) + '.navigation');
    switch (channel) {
      case 'presence':
        return rpc('presence', input);
      case 'activate':
        return;
      case 'close':
        connections.delete(key);
        return;
      case 'builtin-info':
        return null;
      case 'snapshot': {
        const s = (await rpc('snapshot')) as WorkspaceHostSnapshot;
        try {
          s.session = JSON.parse(
            await readFile(nav, 'utf8'),
          ) as WorkspaceSessionState;
        } catch {
          s.session = null;
        }
        return s;
      }
      case 'read-file':
        return rpc('file', input);
      case 'read-resource':
        return rpc('resource', input);
      case 'edit-lock': {
        try {
          const lock = (await rpc('poll', input)) as { revision: number };
          if (
            c.offline ||
            (c.revision !== undefined && lock.revision !== c.revision)
          )
            c.listeners.forEach((f) => f({}));
          c.revision = lock.revision;
          c.offline = false;
          return lock;
        } catch (e) {
          c.offline = true;
          throw e;
        }
      }
      case 'resolve-conflict': {
        const action = input as ConflictResolution;
        if (action.action === 'load-disk')
          return { transactionId: action.transactionId, outcome: 'applied' };
        check(action.action === 'keep-local' && action.content !== undefined);
        const disk = (await rpc('file', action.path)) as { version: string };
        return remote('commit', key, {
          transactionId: action.transactionId,
          writes: [
            {
              path: action.path,
              content: action.content,
              expectedVersion: disk.version,
            },
          ],
        });
      }
      case 'draft': {
        check(peer.editable);
        const path = join(root, hash(key) + '.draft');
        const writes = input as CommitRequest['writes'];
        const data = writes?.length
          ? JSON.stringify(
              encodeServiceValue({
                id: peer.id,
                req: { transactionId: newId(), writes },
              }),
            )
          : null;
        c.draft = (c.draft ?? Promise.resolve())
          .catch(() => {})
          .then(async () => {
            if (data) await save(path, data);
            else
              await unlink(path).catch((e) => {
                if (e.code !== 'ENOENT') throw e;
              });
          });
        return c.draft;
      }
      case 'commit': {
        const { session, ...req } = input as CommitRequest;
        delete req.editLease;
        if (session) await save(nav, JSON.stringify(session));
        if (
          !Object.entries(req).some(
            ([k, v]) => k !== 'transactionId' && v !== undefined,
          )
        )
          return { outcome: 'applied', transactionId: req.transactionId };
        check(peer.editable);
        const path = join(root, hash(peer.id + req.transactionId) + '.draft');
        await save(
          path,
          JSON.stringify(encodeServiceValue({ id: peer.id, req })),
        );
        const receipt = (await rpc('commit', req)) as CommitReceipt;
        if (receipt.outcome === 'applied') await unlink(path).catch(() => {});
        return { ...receipt, transactionId: req.transactionId };
      }
      default:
        throw new Error('远程工作区不支持此操作');
    }
  }
  return {
    management,
    open,
    history,
    update,
    remote,
    shared,
    stop,
    rooms,
    connections,
  };
}
export type SharingStatus = Awaited<
  ReturnType<ReturnType<typeof createSharing>['management']>
>;
