/** Public state never includes the bearer token used by the external writer. */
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
  /** One UI session, rather than the process or workspace handle. */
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
