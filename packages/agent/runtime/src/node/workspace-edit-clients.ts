import type {
  CommitRequest,
  WorkspaceEditLockRequest,
  WorkspaceEditLockResult,
} from '@w-sue/verd-board-workspace';

/** The scope is supplied by the authenticated transport, never by renderer input. */
export function createWorkspaceEditClientBindings() {
  const owners = new Map<string, string>();
  const own = (scope: string, clientId: unknown) => {
    if (typeof clientId !== 'string' || owners.get(clientId) !== scope)
      throw new Error('EDIT_UI_NOT_REGISTERED');
  };
  const edit = async (
    scope: string,
    request: WorkspaceEditLockRequest,
    perform: () => Promise<WorkspaceEditLockResult>,
  ) => {
    if (!request || typeof request !== 'object')
      throw new Error('EDIT_UI_INVALID_REQUEST');
    if (request.type === 'status') return perform();
    if (request.type === 'register') {
      const clientId = request.clientId;
      if (typeof clientId !== 'string' || !clientId || clientId.length > 256)
        throw new Error('EDIT_UI_INVALID_CLIENT');
      const previous = owners.get(clientId);
      if (previous !== undefined && previous !== scope)
        throw new Error('EDIT_UI_ID_IN_USE');
      // Reserve before awaiting so two concurrent registrations cannot both win.
      owners.set(clientId, scope);
      try {
        return await perform();
      } catch (error) {
        if (previous === undefined && owners.get(clientId) === scope)
          owners.delete(clientId);
        throw error;
      }
    }
    if (!['heartbeat', 'ack', 'unregister', 'takeover'].includes(request.type))
      throw new Error('EDIT_UI_CREDENTIAL_OPERATION_FORBIDDEN');
    if (!('clientId' in request)) throw new Error('EDIT_UI_INVALID_REQUEST');
    own(scope, request.clientId);
    const result = await perform();
    if (request.type === 'unregister' && owners.get(request.clientId) === scope)
      owners.delete(request.clientId);
    return result;
  };
  return {
    edit,
    assertCommit(scope: string, request: CommitRequest) {
      const access = request?.editLease;
      if (
        access !== undefined &&
        (!access || typeof access !== 'object' || Array.isArray(access))
      )
        throw new Error('EDIT_UI_INVALID_REQUEST');
      if (access?.credential !== undefined)
        throw new Error('EDIT_UI_CREDENTIAL_OPERATION_FORBIDDEN');
      if (access?.clientId !== undefined) own(scope, access.clientId);
    },
    /** Dropping a connection only drops authority; it never acknowledges unsaved content. */
    forget(scope: string) {
      for (const [clientId, owner] of owners)
        if (owner === scope) owners.delete(clientId);
    },
  };
}
