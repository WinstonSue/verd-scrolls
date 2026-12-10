import {
  editWorkspaceLease as coordinateLease,
  assertWorkspaceEditWriteUnlocked,
  withWorkspaceLock,
} from '@w-sue/verd-board-file-workspace';
import type {
  WorkspaceEditCredential,
  WorkspaceEditLeaseSnapshot,
  WorkspaceEditLockRequest,
} from '@w-sue/verd-board-workspace';
import type { PreparedBatch } from '../types';
import { recoverWorkspaceForEditLeaseUnlocked } from './workspace-host-fs';

/** Acquiring a new writer first finishes any transaction that already began publishing. */
export const editWorkspaceLease = (
  root: string,
  request: WorkspaceEditLockRequest,
) =>
  coordinateLease(
    root,
    request,
    request.type === 'acquire'
      ? { beforeActivate: () => recoverWorkspaceForEditLeaseUnlocked(root) }
      : undefined,
  );

export function authoringLeaseBinding(
  state: WorkspaceEditLeaseSnapshot,
): PreparedBatch['editLease'] {
  if (state.phase !== 'active' || !state.leaseId) return undefined;
  return {
    leaseId: state.leaseId,
    epoch: state.fence,
    coordinationGeneration: state.coordinationGeneration,
    workspaceGeneration: state.workspaceGeneration,
  };
}

export async function checkedAuthoringLease(
  root: string,
  credential: WorkspaceEditCredential | undefined,
  expected?: PreparedBatch['editLease'],
) {
  if (!credential)
    throw new Error('EDIT_LEASE_REQUIRED: acquire an editing lease first');
  const state = await withWorkspaceLock(root, () =>
    assertWorkspaceEditWriteUnlocked(root, { credential }, 'agent'),
  );
  const binding = authoringLeaseBinding(state);
  if (
    !binding ||
    binding.leaseId !== credential.leaseId ||
    binding.epoch !== credential.fence ||
    (expected && JSON.stringify(binding) !== JSON.stringify(expected))
  )
    throw new Error('EDIT_LEASE_STALE: acquire a new lease and prepare again');
  return binding;
}
