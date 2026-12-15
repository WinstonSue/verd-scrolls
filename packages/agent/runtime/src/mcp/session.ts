import path from 'node:path';
import type {
  WorkspaceEditCredential,
  WorkspaceEditLeaseSnapshot,
} from '@w-sue/verd-board-workspace';
import { canonicalRoot } from '@w-sue/verd-board-file-workspace';
import type { PreparedBatch } from '../types';
import { editWorkspaceLease } from '../node/authoring-lease';
import { discoverWorkspace } from '../node/workspace-metadata';

const MAX_CACHED_PLANS = 16;
const AUTO_RENEW_INTERVAL_MS = 60_000;

interface HeldLease {
  root: string;
  credential: WorkspaceEditCredential;
  timer?: ReturnType<typeof setInterval>;
}

interface CachedPlan {
  root: string;
  batch: PreparedBatch;
}

export interface PublicLeaseResult {
  workspace: string;
  state: WorkspaceEditLeaseSnapshot;
  heldBySession: boolean;
}

export class McpSessionState {
  private readonly defaultWorkspace?: string;
  private readonly leases = new Map<string, HeldLease>();
  private readonly plans = new Map<string, CachedPlan>();
  private closed = false;

  constructor(options: { defaultWorkspace?: string } = {}) {
    this.defaultWorkspace = options.defaultWorkspace
      ? path.resolve(options.defaultWorkspace)
      : undefined;
  }

  async resolveWorkspace(explicit?: string): Promise<string> {
    const candidate = explicit?.trim() || this.defaultWorkspace;
    if (candidate) {
      return await canonicalRoot(path.resolve(candidate));
    }
    const discovered = await discoverWorkspace(process.cwd());
    return await canonicalRoot(discovered);
  }

  getCredential(
    canonicalWorkspace: string,
  ): WorkspaceEditCredential | undefined {
    return this.leases.get(canonicalWorkspace)?.credential;
  }

  hasLease(canonicalWorkspace: string): boolean {
    return this.leases.has(canonicalWorkspace);
  }

  async statusLease(canonicalWorkspace: string): Promise<PublicLeaseResult> {
    const result = await editWorkspaceLease(canonicalWorkspace, {
      type: 'status',
    });
    const held = this.leases.get(canonicalWorkspace);
    if (
      held &&
      (result.state.phase !== 'active' ||
        result.state.leaseId !== held.credential.leaseId)
    ) {
      this.clearHeld(canonicalWorkspace);
    }
    return {
      workspace: canonicalWorkspace,
      state: result.state,
      heldBySession: this.leases.has(canonicalWorkspace),
    };
  }

  async acquireLease(
    canonicalWorkspace: string,
    options: { ownerId?: string; label?: string; autoRenew?: boolean } = {},
  ): Promise<PublicLeaseResult> {
    if (this.closed) throw new Error('MCP_SESSION_CLOSED');
    const existing = this.leases.get(canonicalWorkspace);
    if (existing) {
      try {
        const renewed = await editWorkspaceLease(canonicalWorkspace, {
          type: 'renew',
          credential: existing.credential,
        });
        return {
          workspace: canonicalWorkspace,
          state: renewed.state,
          heldBySession: true,
        };
      } catch {
        this.clearHeld(canonicalWorkspace);
      }
    }
    const ownerId = options.ownerId?.trim() || `mcp:${crypto.randomUUID()}`;
    const result = await editWorkspaceLease(canonicalWorkspace, {
      type: 'acquire',
      ownerId,
      label: options.label?.trim() || 'VerdBoard MCP',
    });
    if (!result.credential) throw new Error('EDIT_LEASE_REQUIRED');
    const held: HeldLease = {
      root: canonicalWorkspace,
      credential: result.credential,
    };
    if (options.autoRenew !== false) {
      held.timer = setInterval(() => {
        const current = this.leases.get(canonicalWorkspace);
        if (!current || current.credential !== held.credential) return;
        void editWorkspaceLease(canonicalWorkspace, {
          type: 'renew',
          credential: held.credential,
        }).catch(() => {
          if (
            this.leases.get(canonicalWorkspace)?.credential === held.credential
          ) {
            this.clearHeld(canonicalWorkspace);
          }
        });
      }, AUTO_RENEW_INTERVAL_MS);
      held.timer.unref();
    }
    this.leases.set(canonicalWorkspace, held);
    return {
      workspace: canonicalWorkspace,
      state: result.state,
      heldBySession: true,
    };
  }

  async renewLease(canonicalWorkspace: string): Promise<PublicLeaseResult> {
    const held = this.leases.get(canonicalWorkspace);
    if (!held) {
      throw new Error(
        'EDIT_LEASE_REQUIRED: no active edit lock held by this MCP session for this workspace',
      );
    }
    try {
      const result = await editWorkspaceLease(canonicalWorkspace, {
        type: 'renew',
        credential: held.credential,
      });
      return {
        workspace: canonicalWorkspace,
        state: result.state,
        heldBySession: true,
      };
    } catch (error) {
      this.clearHeld(canonicalWorkspace);
      throw error;
    }
  }

  async releaseLease(canonicalWorkspace: string): Promise<PublicLeaseResult> {
    const held = this.leases.get(canonicalWorkspace);
    this.clearHeld(canonicalWorkspace);
    if (!held) {
      return await this.statusLease(canonicalWorkspace);
    }
    const result = await editWorkspaceLease(canonicalWorkspace, {
      type: 'release',
      credential: held.credential,
    });
    return {
      workspace: canonicalWorkspace,
      state: result.state,
      heldBySession: false,
    };
  }

  rememberPlan(canonicalWorkspace: string, batch: PreparedBatch): string {
    const id = batch.transactionId;
    this.plans.delete(id);
    this.plans.set(id, { root: canonicalWorkspace, batch });
    while (this.plans.size > MAX_CACHED_PLANS) {
      const oldest = this.plans.keys().next().value;
      if (oldest === undefined) break;
      this.plans.delete(oldest);
    }
    return id;
  }

  getPlan(canonicalWorkspace: string, planId: string): PreparedBatch {
    const entry = this.plans.get(planId);
    if (!entry || entry.root !== canonicalWorkspace) {
      throw new Error(
        `UNKNOWN_PLAN: plan ${planId} is not cached in this MCP session`,
      );
    }
    return entry.batch;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const heldLeases = [...this.leases.values()];
    this.leases.clear();
    this.plans.clear();
    await Promise.all(
      heldLeases.map(async (held) => {
        if (held.timer) clearInterval(held.timer);
        await editWorkspaceLease(held.root, {
          type: 'release',
          credential: held.credential,
        }).catch(() => {});
      }),
    );
  }

  private clearHeld(canonicalWorkspace: string) {
    const held = this.leases.get(canonicalWorkspace);
    if (!held) return;
    if (held.timer) clearInterval(held.timer);
    this.leases.delete(canonicalWorkspace);
  }
}
