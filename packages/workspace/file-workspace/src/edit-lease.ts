import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { withWorkspaceLock, workspaceCoordinationPath } from './file-lock.js';

// Structural counterparts of workspace/core's browser-safe host contract.
export interface WorkspaceEditLeaseSnapshot {
  phase: 'idle' | 'preparing' | 'active' | 'recovering';
  fence: number;
  coordinationGeneration?: string;
  workspaceGeneration?: string | null;
  requestId?: string;
  leaseId?: string;
  ownerId?: string;
  label?: string;
  expiresAt?: number;
  message?: string;
}
export interface WorkspaceEditCredential {
  leaseId: string;
  token: string;
  fence: number;
}
export interface WorkspaceEditAccess {
  credential?: WorkspaceEditCredential;
  clientId?: string;
}
export type WorkspaceEditLockRequest =
  | { type: 'status' }
  | { type: 'acquire'; ownerId: string; label?: string }
  | { type: 'renew' | 'release'; credential: WorkspaceEditCredential }
  | { type: 'register' | 'heartbeat' | 'unregister'; clientId: string }
  | {
      type: 'ack';
      clientId: string;
      requestId: string;
      outcome: 'ready' | 'blocked';
      message?: string;
    }
  | { type: 'takeover'; clientId: string };
export interface WorkspaceEditLockResult {
  state: WorkspaceEditLeaseSnapshot;
  credential?: WorkspaceEditCredential;
}

interface Presence {
  seenAt: number;
  acknowledged?: string;
}
interface LeaseRecord {
  version: 1;
  state: WorkspaceEditLeaseSnapshot;
  token?: string;
  clients: Record<string, Presence>;
  required: string[];
  blocked?: string;
}
export interface WorkspaceEditCoordinatorOptions {
  /** Dependency injection for isolated tests; production always uses the user directory. */
  coordinationDirectory?: string;
  now?: () => number;
  leaseMs?: number;
  prepareMs?: number;
  presenceMs?: number;
  pollMs?: number;
}
export interface WorkspaceEditAcquireOptions {
  /** Runs after every UI has drained, inside the common short I/O lock. */
  beforeActivate?: () => Promise<void>;
}
const identifier = (value: string) => {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 256 ||
    ['__proto__', 'constructor', 'prototype'].includes(value)
  )
    throw new Error('EDIT_LEASE_INVALID_ID');
  return value;
};
const generation = async (root: string): Promise<string | null> => {
  try {
    const target = path.join(root, '.verdscrolls', 'instance.json');
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error('EDIT_LEASE_INVALID_WORKSPACE_GENERATION');
    const value = JSON.parse(await fs.readFile(target, 'utf8'));
    if (typeof value.generation !== 'string' || !value.generation)
      throw new Error('EDIT_LEASE_INVALID_WORKSPACE_GENERATION');
    return value.generation;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};

/** Long ownership uses a durable record. The ordinary workspace lock is only held for I/O. */
export function createWorkspaceEditCoordinator(
  options: WorkspaceEditCoordinatorOptions = {},
) {
  const now = options.now ?? Date.now;
  const leaseMs = options.leaseMs ?? 300_000;
  const prepareMs = options.prepareMs ?? 30_000;
  const presenceMs = options.presenceMs ?? 45_000;
  const lockOptions = { coordinationDirectory: options.coordinationDirectory };
  const recordPath = async (root: string) =>
    (await workspaceCoordinationPath(root, options.coordinationDirectory)) +
    '.edit-lease.json';
  const idle = (record: LeaseRecord) => {
    record.state = {
      phase: 'idle',
      fence: record.state.fence,
      coordinationGeneration: record.state.coordinationGeneration,
      workspaceGeneration: record.state.workspaceGeneration,
    };
    delete record.token;
    delete record.blocked;
    record.required = [];
  };
  const recovering = (record: LeaseRecord, message: string) => {
    record.state = {
      ...record.state,
      phase: 'recovering',
      fence: record.state.fence + 1,
      requestId: randomUUID(),
      message,
    };
    delete record.state.expiresAt;
    delete record.token;
    record.required = Object.keys(record.clients);
  };
  const abortPreparing = (record: LeaseRecord, message: string) => {
    record.state.fence += 1;
    idle(record);
    record.state.message = message;
  };
  const read = async (root: string): Promise<LeaseRecord> => {
    let record: LeaseRecord;
    try {
      const target = await recordPath(root);
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink())
        throw new Error('EDIT_LEASE_INVALID_COORDINATION_RECORD');
      record = JSON.parse(await fs.readFile(target, 'utf8'));
      if (
        record.version !== 1 ||
        !record.state ||
        !['idle', 'preparing', 'active', 'recovering'].includes(
          record.state.phase,
        ) ||
        !Number.isSafeInteger(record.state.fence) ||
        record.state.fence < 0 ||
        typeof record.state.coordinationGeneration !== 'string' ||
        !record.clients ||
        typeof record.clients !== 'object' ||
        !Array.isArray(record.required)
      )
        throw new Error('EDIT_LEASE_INVALID_COORDINATION_RECORD');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      record = {
        version: 1,
        state: {
          phase: 'idle',
          fence: 0,
          coordinationGeneration: randomUUID(),
        },
        clients: {},
        required: [],
      };
    }
    const current = await generation(root);
    if (
      record.state.workspaceGeneration !== undefined &&
      record.state.workspaceGeneration !== current &&
      record.state.workspaceGeneration !== null
    )
      recovering(record, 'WORKSPACE_REPLACED');
    record.state.workspaceGeneration = current;
    if (
      record.state.phase === 'active' &&
      (!record.state.expiresAt || record.state.expiresAt <= now())
    )
      recovering(record, 'EDIT_LEASE_EXPIRED');
    if (
      record.state.phase === 'preparing' &&
      (!record.state.expiresAt || record.state.expiresAt <= now())
    ) {
      abortPreparing(record, 'EDIT_PREPARE_TIMEOUT');
    }
    return record;
  };
  const save = async (root: string, record: LeaseRecord) => {
    const target = await recordPath(root);
    const temp = `${target}.${randomUUID()}.tmp`;
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(temp, JSON.stringify(record), {
        flag: 'wx',
        mode: 0o600,
      });
      const handle = await fs.open(temp, 'r');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temp, target);
      const directory = await fs.open(path.dirname(target), 'r');
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  };
  const matches = (record: LeaseRecord, credential?: WorkspaceEditCredential) =>
    !!credential &&
    record.state.phase === 'active' &&
    record.state.leaseId === credential.leaseId &&
    record.state.fence === credential.fence &&
    record.token === credential.token &&
    !!record.state.expiresAt &&
    record.state.expiresAt > now();
  const publicResult = (record: LeaseRecord): WorkspaceEditLockResult => ({
    state: { ...record.state },
  });
  const settle = (record: LeaseRecord) => {
    if (
      record.state.phase === 'recovering' &&
      record.required.every(
        (id) => record.clients[id]?.acknowledged === record.state.requestId,
      )
    )
      idle(record);
  };
  const update = async <T>(
    root: string,
    work: (record: LeaseRecord) => Promise<T> | T,
  ) =>
    withWorkspaceLock(
      root,
      async () => {
        const record = await read(root);
        try {
          return await work(record);
        } finally {
          await save(root, record);
        }
      },
      lockOptions,
    );
  const edit = async (
    root: string,
    request: WorkspaceEditLockRequest,
    acquireOptions?: WorkspaceEditAcquireOptions,
  ): Promise<WorkspaceEditLockResult> => {
    if (request.type === 'acquire') {
      const started = now();
      const ownerId = identifier(request.ownerId);
      const prepared = await update(root, async (record) => {
        if (
          record.state.phase === 'recovering' &&
          Object.keys(record.clients).length === 0 &&
          acquireOptions?.beforeActivate
        ) {
          // With no UI left to acknowledge recovery, a new writer can perform
          // the authoritative recovery barrier. It receives a fresh identity;
          // the expired writer's credentials are never revived.
          await save(root, record);
          await acquireOptions.beforeActivate();
          record.state.workspaceGeneration = await generation(root);
          idle(record);
        }
        if (record.state.phase !== 'idle') throw new Error('EDIT_LEASE_BUSY');
        if (
          Object.values(record.clients).some(
            (client) => client.seenAt + presenceMs <= now(),
          )
        ) {
          record.state.message = 'EDIT_UI_UNAVAILABLE';
          throw new Error(
            'EDIT_UI_UNAVAILABLE: take over in the app before trying again',
          );
        }
        const credential = {
          leaseId: randomUUID(),
          token: randomUUID() + randomUUID(),
          fence: record.state.fence + 1,
        };
        record.state = {
          phase: 'preparing',
          fence: credential.fence,
          coordinationGeneration: record.state.coordinationGeneration,
          workspaceGeneration: record.state.workspaceGeneration,
          requestId: randomUUID(),
          leaseId: credential.leaseId,
          ownerId,
          label: request.label?.slice(0, 256),
          expiresAt: now() + prepareMs,
        };
        record.token = credential.token;
        record.required = Object.keys(record.clients);
        delete record.blocked;
        return { credential, requestId: record.state.requestId };
      });
      for (;;) {
        const result = await update(root, async (record) => {
          if (
            record.state.requestId !== prepared.requestId ||
            record.state.phase !== 'preparing'
          )
            throw new Error(record.state.message ?? 'EDIT_PREPARE_CANCELLED');
          if (record.blocked) {
            const message = record.blocked;
            abortPreparing(record, message);
            throw new Error(message);
          }
          if (
            record.required.every(
              (id) => record.clients[id]?.acknowledged === prepared.requestId,
            )
          ) {
            try {
              await acquireOptions?.beforeActivate?.();
            } catch (error) {
              recovering(record, 'EDIT_RECOVERY_FAILED');
              throw error;
            }
            record.state.workspaceGeneration = await generation(root);
            record.state.phase = 'active';
            record.state.expiresAt = now() + leaseMs;
            return { ...publicResult(record), credential: prepared.credential };
          }
          return null;
        });
        if (result) return result;
        if (now() - started >= prepareMs) {
          await update(root, (record) => {
            if (
              record.state.phase === 'preparing' &&
              record.state.requestId === prepared.requestId
            )
              abortPreparing(record, 'EDIT_PREPARE_TIMEOUT');
          });
          throw new Error('EDIT_PREPARE_TIMEOUT');
        }
        await new Promise((resolve) =>
          setTimeout(resolve, options.pollMs ?? 50),
        );
      }
    }
    return update(root, (record) => {
      if (request.type === 'status') return publicResult(record);
      if (request.type === 'register' || request.type === 'heartbeat') {
        const id = identifier(request.clientId);
        if (request.type === 'heartbeat' && !Object.hasOwn(record.clients, id))
          throw new Error('EDIT_UI_NOT_REGISTERED');
        const client = record.clients[id] ?? { seenAt: now() };
        client.seenAt = now();
        record.clients[id] = client;
        if (
          record.state.phase === 'preparing' ||
          record.state.phase === 'recovering'
        )
          if (!record.required.includes(id)) record.required.push(id);
      } else if (request.type === 'unregister') {
        delete record.clients[identifier(request.clientId)];
        record.required = record.required.filter(
          (id) => id !== request.clientId,
        );
        settle(record);
      } else if (request.type === 'ack') {
        const client = record.clients[identifier(request.clientId)];
        if (!client) throw new Error('EDIT_UI_NOT_REGISTERED');
        if (
          record.state.requestId !== request.requestId ||
          !['preparing', 'recovering'].includes(record.state.phase)
        )
          throw new Error('EDIT_ACK_STALE');
        client.seenAt = now();
        if (request.outcome === 'blocked')
          record.blocked = request.message ?? 'EDIT_UI_BLOCKED';
        else client.acknowledged = request.requestId;
        if (request.outcome === 'ready') settle(record);
      } else if (request.type === 'renew' || request.type === 'release') {
        if (!matches(record, request.credential))
          throw new Error('EDIT_LEASE_STALE');
        if (request.type === 'renew') record.state.expiresAt = now() + leaseMs;
        else {
          recovering(record, 'EDIT_LEASE_RELEASED');
          settle(record);
        }
      } else if (request.type === 'takeover') {
        const id = identifier(request.clientId);
        if (!Object.hasOwn(record.clients, id))
          throw new Error('EDIT_UI_NOT_REGISTERED');
        for (const [clientId, client] of Object.entries(record.clients))
          if (clientId !== id && client.seenAt + presenceMs <= now())
            delete record.clients[clientId];
        if (record.state.phase === 'preparing')
          abortPreparing(record, 'EDIT_PREPARE_CANCELLED');
        else recovering(record, 'EDIT_TAKEOVER');
      }
      return publicResult(record);
    });
  };

  /** Caller MUST already hold withWorkspaceLock(root); validation and publication share that lock. */
  const assertWriteUnlocked = async (
    root: string,
    access: WorkspaceEditAccess | undefined,
    actor: 'ui' | 'agent' = 'ui',
  ): Promise<WorkspaceEditLeaseSnapshot> => {
    const record = await read(root);
    await save(root, record);
    if (matches(record, access?.credential)) return { ...record.state };
    if (access?.credential) throw new Error('EDIT_LEASE_STALE');
    if (actor === 'agent') throw new Error('EDIT_LEASE_REQUIRED');
    if (record.state.phase === 'idle') return { ...record.state };
    if (record.state.phase === 'preparing' && access?.clientId) {
      const client = Object.hasOwn(record.clients, access.clientId)
        ? record.clients[access.clientId]
        : undefined;
      if (client && client.acknowledged !== record.state.requestId)
        return { ...record.state };
    }
    throw new Error('WORKSPACE_EDIT_LOCKED');
  };
  const readStateUnlocked = async (root: string) => {
    const record = await read(root);
    await save(root, record);
    return { ...record.state };
  };
  /** A maintainer admitted while idle may publish a replacement under that same I/O lock. */
  const adoptGenerationUnlocked = async (
    root: string,
    admission: WorkspaceEditLeaseSnapshot,
  ) => {
    const record = await read(root);
    if (
      admission.phase !== 'idle' ||
      admission.coordinationGeneration !== record.state.coordinationGeneration
    )
      throw new Error('EDIT_LEASE_STALE');
    const changed =
      admission.workspaceGeneration !== record.state.workspaceGeneration;
    const unchangedIdle =
      record.state.phase === 'idle' && record.state.fence === admission.fence;
    const replacedIdle =
      changed &&
      record.state.phase === 'recovering' &&
      record.state.message === 'WORKSPACE_REPLACED' &&
      record.state.fence === admission.fence + 1;
    if (!unchangedIdle && !replacedIdle) throw new Error('EDIT_LEASE_STALE');
    if (changed) {
      if (unchangedIdle) record.state.fence += 1;
      idle(record);
    }
    await save(root, record);
    return { ...record.state };
  };
  return {
    edit,
    assertWriteUnlocked,
    readStateUnlocked,
    adoptGenerationUnlocked,
  };
}

const coordinator = createWorkspaceEditCoordinator();
export const editWorkspaceLease = coordinator.edit;
export const assertWorkspaceEditWriteUnlocked = coordinator.assertWriteUnlocked;
export const assertWorkspaceEditAccessUnlocked =
  coordinator.assertWriteUnlocked;
export const readWorkspaceEditLeaseUnlocked = coordinator.readStateUnlocked;
export const adoptWorkspaceEditGenerationUnlocked =
  coordinator.adoptGenerationUnlocked;
